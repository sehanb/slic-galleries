using System.Net;
using System.Text.Json;
using Microsoft.Extensions.Options;
using SLIC.Galleries.Api.Configuration;
using SLIC.Galleries.Api.Helpers;

namespace SLIC.Galleries.Api.Services;

/* SLIC General AD Login API (Production mode only): POST AdLoginApiUrl with { "UserName": …, "Password": … }.
   Result: HTTP 2xx = accepted (unless the body says "success": false); 400 / 401 / 403 = wrong credentials; anything else,
   a timeout or a network error = temporarily unavailable. Passwords are never logged or stored. */
public sealed class AdAuthenticationService(HttpClient http, IOptions<EmployeeAuthOptions> opt, ILogger<AdAuthenticationService> log)
{
    private static ApiException Unavailable() => new(503, "Sign-in is temporarily unavailable. Please try again later.", "EMPLOYEE_API_UNAVAILABLE");

    /// <summary>True when AD accepts the employee number and password; false when AD rejects them.</summary>
    public async Task<bool> AuthenticateAsync(string employeeNumber, string password, CancellationToken ct = default)
    {
        var url = opt.Value.AdLoginApiUrl;
        if (string.IsNullOrWhiteSpace(url)) { log.LogError("EmployeeAuthentication:AdLoginApiUrl is not configured"); throw Unavailable(); }
        try
        {
            using var res = await http.PostAsJsonAsync(url, new Dictionary<string, string> { ["UserName"] = employeeNumber, ["Password"] = password }, ct);
            if (res.StatusCode is HttpStatusCode.BadRequest or HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden) return false;
            if (!res.IsSuccessStatusCode) { log.LogWarning("AD Login API answered {Status}", (int)res.StatusCode); throw Unavailable(); }
            var text = await res.Content.ReadAsStringAsync(ct);
            if (text.Length > 0 && text.TrimStart().StartsWith('{'))
            {
                using var doc = JsonDocument.Parse(text);
                foreach (var p in doc.RootElement.EnumerateObject())
                    if (p.Name.Equals("success", StringComparison.OrdinalIgnoreCase) && p.Value.ValueKind == JsonValueKind.False) return false;
            }
            return true;
        }
        catch (ApiException) { throw; }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or JsonException)
        {
            log.LogWarning("AD Login API call failed: {Kind}", e.GetType().Name);
            throw Unavailable();
        }
    }
}
