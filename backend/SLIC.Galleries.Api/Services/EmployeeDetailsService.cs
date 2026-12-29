using System.Net;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.Options;
using SLIC.Galleries.Api.Configuration;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Services;

/* Server-side call to the SLIC Employee Details API (X-Api-Key from GALLERY_SETTINGS, never sent to the browser). Only the
   fields the gallery needs are read; the response itself is never stored or logged. Confirmed answers (not found, not
   verified, inactive) are told apart from temporary failures (timeout, network, bad key, 5xx, unreadable response), which
   throw EMPLOYEE_API_UNAVAILABLE and never mark anyone inactive. */
public sealed class EmployeeDetailsService(HttpClient http, IOptions<EmployeeAuthOptions> opt, IEmployeeStore store, ILogger<EmployeeDetailsService> log)
{
    public enum Outcome { Found, NotFound, NotVerified, Inactive }
    public sealed record Details(string EmployeeNumber, string? DisplayName, string? Telephone, string? Email, string? CostCenter);
    public sealed record Result(Outcome Outcome, Details? Employee = null);

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    public static ApiException Unavailable() => new(503, "The employee verification service is temporarily unavailable. Please try again later.", "EMPLOYEE_API_UNAVAILABLE");

    /// <summary>The employee's details. Simultaneous lookups of the same EPF (any caller) share one request.</summary>
    public async Task<Result> LookupAsync(string employeeNumber, CancellationToken ct = default)
    {
        var lazy = Pending.GetOrAdd(employeeNumber.Trim(), k => new Lazy<Task<Result>>(() => LookupOnceAsync(k, CancellationToken.None)));
        try { return await lazy.Value.WaitAsync(ct); }
        finally { if (lazy.Value.IsCompleted) Pending.TryRemove(new KeyValuePair<string, Lazy<Task<Result>>>(employeeNumber.Trim(), lazy)); }
    }

    private async Task<Result> LookupOnceAsync(string employeeNumber, CancellationToken ct)
    {
        var url = opt.Value.EmployeeDetailsApiUrl;
        if (string.IsNullOrWhiteSpace(url)) { log.LogError("EmployeeAuthentication:EmployeeDetailsApiUrl is not configured"); throw Unavailable(); }
        var key = await store.SettingAsync(SettingKeys.EmployeeDetailsApiKey, ct);
        if (string.IsNullOrWhiteSpace(key)) { log.LogError("The employee details API key ({Key}) is not set in GALLERY_SETTINGS", SettingKeys.EmployeeDetailsApiKey); throw Unavailable(); }

        var n = Uri.EscapeDataString(employeeNumber);
        // GET …/people/{entered EPF}: the number goes after the configured URL (or replaces {employeeNumber} in it)
        var target = url.Contains("{employeeNumber}") ? url.Replace("{employeeNumber}", n) : url.TrimEnd('/') + "/" + n;
        target += (target.Contains('?') ? "&" : "?") + "includePhoto=false";
        Response? body;
        try
        {
            using var res = await SendLimitedAsync(target, key, ct);
            if (res.StatusCode == HttpStatusCode.NotFound) return new(Outcome.NotFound);
            if (!res.IsSuccessStatusCode)
            {
                log.LogWarning("Employee details API answered {Status}{Hint}", (int)res.StatusCode,
                    res.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden ? " (check the API key)" : "");
                throw Unavailable();
            }
            body = await res.Content.ReadFromJsonAsync<Response>(Json, ct);
        }
        catch (ApiException) { throw; }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or JsonException or NotSupportedException)
        {
            log.LogWarning("Employee details API call failed: {Kind}", e.GetType().Name);
            throw Unavailable();
        }

        if (body == null) throw Unavailable();
        // the live API puts account / employment / directory directly under "data"; a "data.person" wrapper is also accepted
        var p = body.Data?.Person ?? body.Data;
        if (body.Success == true && body.Data?.Verified == false) return new(Outcome.NotVerified);   // the live API sends no "verified" flag
        if (body.Success != true || p?.Employment == null) return new(Outcome.NotFound);
        var number = p.Employment?.EmployeeNumber?.Trim();
        if (string.IsNullOrEmpty(number)) { log.LogWarning("Employee details API response has no employment.employeeNumber"); throw Unavailable(); }
        if (!string.Equals(number, employeeNumber, StringComparison.OrdinalIgnoreCase)) { log.LogWarning("Employee details API returned a different employee number"); throw Unavailable(); }
        if (p.Employment!.IsActive != true || p.Directory?.IsActive == false || p.Account?.IsActive == false) return new(Outcome.Inactive);
        return new(Outcome.Found, new Details(number, p.Directory?.DisplayName, p.Directory?.Telephone, p.Directory?.UserPrincipalName, p.Employment.CostCenter));
    }

    /* ---------------- shared request limiter ----------------
       Every Employee Details API request in this process — sign-in, Add employee, Add administrator, manager registration —
       goes through ONE limiter: at most EmployeeDetailsMaxConcurrentRequests in flight (default 3) and request STARTS at least
       EmployeeDetailsRequestIntervalMs apart (default 150 ms) across all callers. HTTP 429 pauses every caller until Retry-After
       and doubles the spacing for a while (eased back after successes); timeouts / network errors / 5xx are retried with short
       growing delays (EmployeeDetailsMaxRetries). Async waits only. Concurrent lookups of the same EPF share one request. */
    private static SemaphoreSlim? _gate;
    private static readonly object GateLock = new();
    private static DateTime _nextStart = DateTime.MinValue, _pausedUntil = DateTime.MinValue;
    private static double _penalty = 1;   // spacing multiplier after 429s
    private static int _inflight, _maxInflight;
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, Lazy<Task<Result>>> Pending = new(StringComparer.OrdinalIgnoreCase);
    public static DateTime PausedUntil => _pausedUntil;
    /// <summary>Diagnostics: the highest number of simultaneous requests seen.</summary>
    public static int MaxInflightSeen => _maxInflight;

    private async Task<HttpResponseMessage> SendLimitedAsync(string target, string key, CancellationToken ct)
    {
        var o = opt.Value;
        lock (GateLock) _gate ??= new SemaphoreSlim(Math.Max(1, o.EmployeeDetailsMaxConcurrentRequests));
        for (var attempt = 0; ; attempt++)
        {
            HttpResponseMessage? res = null; Exception? err = null;
            await _gate.WaitAsync(ct);
            try
            {
                DateTime start;
                lock (GateLock)
                {   // reserve the next start slot (global spacing between starts)
                    var interval = TimeSpan.FromMilliseconds(Math.Max(0, o.EmployeeDetailsRequestIntervalMs) * _penalty);
                    start = new[] { DateTime.UtcNow, _nextStart, _pausedUntil }.Max();
                    _nextStart = start + interval;
                }
                var wait = start - DateTime.UtcNow;
                if (wait > TimeSpan.Zero) await Task.Delay(wait, ct);
                var now = Interlocked.Increment(ref _inflight); if (now > _maxInflight) _maxInflight = now;
                using var req = new HttpRequestMessage(HttpMethod.Get, target);
                req.Headers.Add("X-Api-Key", key);
                try { res = await http.SendAsync(req, ct); }
                catch (Exception e) when (e is HttpRequestException or TaskCanceledException && !ct.IsCancellationRequested) { err = e; }
                finally { Interlocked.Decrement(ref _inflight); }
                lock (GateLock)
                {
                    if (res?.StatusCode == (HttpStatusCode)429)
                    {
                        var ra = res.Headers.RetryAfter?.Delta ?? (res.Headers.RetryAfter?.Date is { } d ? d - DateTimeOffset.UtcNow : (TimeSpan?)null);
                        var until = DateTime.UtcNow + (ra is { } x && x > TimeSpan.Zero ? x : TimeSpan.FromSeconds(Math.Pow(2, attempt + 1)));
                        if (until > _pausedUntil) _pausedUntil = until;
                        _penalty = Math.Min(8, _penalty * 2);   // reduce pressure after rate limiting
                        log.LogWarning("Employee details API rate limit (429); pausing until {Until:HH:mm:ss}Z, spacing x{Penalty}", _pausedUntil, _penalty);
                    }
                    else if (res?.IsSuccessStatusCode == true && _penalty > 1) _penalty = Math.Max(1, _penalty * 0.9);
                }
            }
            finally { _gate.Release(); }
            var transient = err != null || res!.StatusCode == (HttpStatusCode)429 || (int)res.StatusCode >= 500;
            if (!transient) return res!;
            res?.Dispose();
            if (attempt >= o.EmployeeDetailsMaxRetries) { log.LogWarning("Employee details API: giving up after {N} attempts", attempt + 1); throw Unavailable(); }
            if (err != null || (int)(res?.StatusCode ?? 0) >= 500) await Task.Delay(TimeSpan.FromMilliseconds(300 * (attempt + 1)), ct);   // short growing back-off
        }
    }

    /* lightweight response model: only what the gallery uses */
    private sealed class Response { public bool? Success { get; set; } public Data? Data { get; set; } }
    private sealed class Data : Person { public bool? Verified { get; set; } public Person? Person { get; set; } }
    private class Person { public Active? Account { get; set; } public Employment? Employment { get; set; } public Directory? Directory { get; set; } }
    private class Active { [JsonPropertyName("isActive")] public bool? IsActive { get; set; } }
    private sealed class Employment : Active { public string? EmployeeNumber { get; set; } public string? CostCenter { get; set; } }
    private sealed class Directory : Active { public string? DisplayName { get; set; } public string? Telephone { get; set; } public string? UserPrincipalName { get; set; } }
}
