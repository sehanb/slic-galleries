using System.Collections.Concurrent;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Options;
using SLIC.Galleries.Api.Configuration;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Helpers;

namespace SLIC.Galleries.Api.Services;

/* Sign-in for the Admin and Employee portals, and verification of open-competition participants.

   Portals: "admin" (any active GALLERY_ADMIN_USERS role) and "employee" (any active employee). Each portal has its own HttpOnly
   cookie (see Program.cs), so signing in to one never signs in to the other, and the OTP route cannot bypass the admin check.

   EPF + password (when the GALLERY_AUTH_DEV.json test identities are off) is one shared workflow for both portals:
   Production mode → AD Login API; Development mode → the configured common development password (never in Production).
   Then EmployeeSyncService verifies the employee with the Employee Details API, maps the cost centre and inserts / updates
   GALLERY_EMPLOYEES; only then is the portal checked (Admin: an active GALLERY_ADMIN_USERS role) and the session created.

   What is real and what is not yet:
   - EPF + password and OTP delivery need the SLIC employee authentication, e-mail and SMS services. They are NOT connected:
     until they are, these calls answer 503, except in the Development environment with Auth:DevelopmentSignIn = true, where
     the made-up test identities in data/GALLERY_AUTH_DEV.json are used and the one-time code is returned in the response
     (dev_code) instead of being sent. That file is never served and must not be deployed.
   - Codes are random, only their hash is kept (in memory, single instance), they expire, and attempts are limited.
   - CAPTCHA: a simple server-checked arithmetic question (the existing prototype provider). A real provider (e.g. Turnstile)
     is a later integration point. */
public sealed class AuthService
{
    private readonly IGalleryData _db;
    private readonly AuthOptions _opt;
    private readonly bool _devSignIn;
    private readonly string _devFile;
    private readonly ILogger<AuthService> _log;
    private readonly ApplicationSettings _app;
    private readonly EmployeeAuthOptions _emp;
    private readonly EmployeeSyncService _sync;
    private readonly AdAuthenticationService _ad;
    private readonly ConcurrentDictionary<string, Challenge> _challenges = new();
    private readonly ConcurrentDictionary<string, Captcha> _captchas = new();
    private readonly ConcurrentDictionary<string, List<DateTime>> _requests = new();

    private sealed record Challenge(string Portal, string Subject, byte[] CodeHash, DateTime Expires, string Channel) { public int Attempts; }
    private sealed record Captcha(int Answer, DateTime Expires);
    public sealed record DevIdentity(string Id, string Epf, string? Email, string? Mobile, string? PasswordHash);

    public AuthService(IGalleryData db, IOptions<AuthOptions> opt, IWebHostEnvironment env, ILogger<AuthService> log,
        IOptions<ApplicationSettings> app, IOptions<EmployeeAuthOptions> emp, EmployeeSyncService sync, AdAuthenticationService ad, IOptions<OtpFeatureOptions> authn)
    {
        OtpEnabled = authn.Value.EnableOtp;
        _db = db; _opt = opt.Value; _log = log; _app = app.Value; _emp = emp.Value; _sync = sync; _ad = ad;
        _devSignIn = (env.IsDevelopment() || env.IsEnvironment("Uat")) && _opt.DevelopmentSignIn;   // test identities: Development and UAT only
        _devFile = Paths.Resolve(env.ContentRootPath, _opt.DevFile);
        if (_devSignIn) log.LogWarning("Development sign-in is ON (test identities from {File}). Never enable this in production.", _opt.DevFile);
    }

    public bool DevelopmentSignIn => _devSignIn;

    /// <summary>Authentication:EnableOtp. While false every one-time-code path (request, resend, verify, CAPTCHA, open competition
    /// entry) answers 404 before doing anything: no code is generated, sent or checked, and no session can be created through it.</summary>
    public bool OtpEnabled { get; }
    public void RequireOtp() { if (!OtpEnabled) throw new ApiException(404, "This option is not available.", "OTP_DISABLED"); }
    public string Mode => _app.Mode;

    private List<DevIdentity> DevIdentities()
    {
        if (!_devSignIn || !File.Exists(_devFile)) return new();
        var root = JsonNode.Parse(File.ReadAllText(_devFile))!;
        return (root["identities"] as JsonArray ?? new()).OfType<JsonObject>().Select(i => new DevIdentity(
            i["id"]!.ToString(), Norm(i["epf"]?.ToString()), i["email"]?.ToString()?.Trim().ToLowerInvariant(), Phone(i["mobile"]?.ToString()), i["passwordHash"]?.ToString())).ToList();
    }

    private static string Norm(string? epf) => (epf ?? "").Trim().ToUpperInvariant();
    private static string? Phone(string? v)
    {
        var d = new string((v ?? "").Where(char.IsDigit).ToArray());
        if (d.StartsWith('0')) d = "94" + d[1..]; else if (d.Length == 9) d = "94" + d;
        return d.Length >= 11 ? "+" + d : null;
    }
    private static string Sha(string s) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(s))).ToLowerInvariant();

    /// <summary>Records a successful Admin / Employee portal sign-in on the employee row (last_login_at).</summary>
    public Task RecordLoginAsync(string epfNo) => _db.WriteAsync(async w =>
    {
        if (await w.EmployeeAsync(epfNo) is { } e) { e.LastLoginAt = Clock.Now(); await w.SaveEmployeeAsync(e); }
        return true;
    });

    /// <summary>The claims of a portal session, or null when the person may not use that portal.</summary>
    public async Task<ClaimsPrincipal?> PrincipalAsync(string portal, string employeeId, string scheme)
    {
        var e = (await _db.EmployeesAsync()).FirstOrDefault(x => x.EpfNo == employeeId);
        if (e == null || e.EmployeeStatus != "ACTIVE") return null;
        var admin = (await _db.AdminUsersAsync()).FirstOrDefault(a => a.EpfNo == e.EpfNo && a.IsActive);
        var roles = admin?.Roles() ?? Array.Empty<string>();
        if (portal == "admin" && roles.Count == 0) return null;
        var claims = new List<Claim> { new(UserClaims.Epf, e.EpfNo), new(UserClaims.Name, e.EmployeeName), new(UserClaims.Portal, portal) };
        if (e.BranchId != null) claims.Add(new(UserClaims.Branch, e.BranchId));
        if (e.DepartmentId != null) claims.Add(new(UserClaims.Department, e.DepartmentId));
        if (portal == "admin") claims.AddRange(roles.Concat(roles.Contains(Permissions.SuperAdmin) ? new[] { Permissions.Admin } : Array.Empty<string>()).Distinct().Select(r => new Claim(UserClaims.Role, r)));
        return new ClaimsPrincipal(new ClaimsIdentity(claims, scheme, UserClaims.Name, UserClaims.Role));
    }

    private void RateLimit(string key, int max = 5, int windowMinutes = 15)
    {
        var list = _requests.GetOrAdd(key, _ => new());
        lock (list)
        {
            list.RemoveAll(t => t < DateTime.UtcNow.AddMinutes(-windowMinutes));
            if (list.Count >= max) throw new ApiException(429, "Too many attempts. Please wait a few minutes and try again.");
            list.Add(DateTime.UtcNow);
        }
    }

    /* ---------------- CAPTCHA ---------------- */
    public object NewCaptcha()
    {
        RequireOtp();   // the CAPTCHA only guards the participant code request
        var a = RandomNumberGenerator.GetInt32(2, 10); var b = RandomNumberGenerator.GetInt32(1, 10);
        var id = Convert.ToHexString(RandomNumberGenerator.GetBytes(12));
        foreach (var old in _captchas.Where(x => x.Value.Expires < DateTime.UtcNow).Select(x => x.Key).ToList()) _captchas.TryRemove(old, out _);
        _captchas[id] = new Captcha(a + b, DateTime.UtcNow.AddMinutes(10));
        return new { captcha_id = id, question = $"What is {a} + {b}?" };
    }

    public void CheckCaptcha(string? id, string? answer)
    {
        if (id == null || !_captchas.TryRemove(id, out var c) || c.Expires < DateTime.UtcNow || !int.TryParse(answer?.Trim(), out var n) || n != c.Answer)
            throw new ApiException(400, "The security check answer is not correct. Please try a new question.");
    }

    /* ---------------- employees: password ---------------- */
    public async Task<string> PasswordAsync(string portal, string epf, string password)
    {
        if (!_devSignIn) return await EmployeePasswordAsync(portal, epf, password);
        RateLimit("pw:" + Norm(epf), 10);
        var id = DevIdentities().FirstOrDefault(i => i.Epf == Norm(epf));
        if (id?.PasswordHash == null || !CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(Sha($"slic-dev:{id.Epf}:{password}")), Encoding.UTF8.GetBytes(id.PasswordHash)))
            throw new ApiException(401, "The EPF number or password is not correct.");
        if (await PrincipalAsync(portal, id.Id, "check") == null) throw new ApiException(403, portal == "admin" ? "This account cannot use the administration portal." : "This account cannot sign in.");
        return id.Id;
    }

    /// <summary>The shared Admin / Employee password workflow: credentials → employee details → mapping → sync → portal check.</summary>
    private async Task<string> EmployeePasswordAsync(string portal, string epf, string password)
    {
        var number = (epf ?? "").Trim();   // a string: leading zeros kept
        if (number.Length == 0 || string.IsNullOrEmpty(password)) throw new ApiException(401, "The EPF number or password is not correct.", "INVALID_CREDENTIALS");
        RateLimit("pw:" + number.ToUpperInvariant(), 10);
        if (_app.IsProduction)
        {
            if (!await _ad.AuthenticateAsync(number, password)) throw new ApiException(401, "The EPF number or password is not correct.", "INVALID_CREDENTIALS");
        }
        else
        {
            if (string.IsNullOrEmpty(_emp.DevelopmentCommonPassword))
            { _log.LogError("EmployeeAuthentication:DevelopmentCommonPassword is not configured"); throw new ApiException(503, "Sign-in is temporarily unavailable. Please try again later.", "EMPLOYEE_API_UNAVAILABLE"); }
            if (!CryptographicOperations.FixedTimeEquals(SHA256.HashData(Encoding.UTF8.GetBytes(password)), SHA256.HashData(Encoding.UTF8.GetBytes(_emp.DevelopmentCommonPassword))))
                throw new ApiException(401, "The EPF number or password is not correct.", "INVALID_CREDENTIALS");
        }
        await _sync.SyncAsync(number);
        var employee = (await _db.EmployeesAsync()).FirstOrDefault(e => string.Equals(e.EpfNo, number, StringComparison.OrdinalIgnoreCase))?.EpfNo ?? number;
        if (await PrincipalAsync(portal, employee, "check") == null)
            throw portal == "admin"
                ? new ApiException(403, "You do not have permission to access the Gallery Administration Portal.", "ADMIN_ACCESS_DENIED")
                : new ApiException(403, "This account cannot sign in.", "EMPLOYEE_INACTIVE");
        _log.LogInformation("{Portal} sign-in completed ({Mode} mode)", portal, _app.Mode);
        return employee;
    }

    /// <summary>Cookie check on every request: a session ends once the employee is INACTIVE (or removed).</summary>
    public async Task<bool> StillActiveAsync(string? epf) =>
        epf != null && (await _db.EmployeesAsync()).Any(e => e.EpfNo == epf && e.EmployeeStatus == "ACTIVE");

    /* ---------------- employees: one-time code ---------------- */
    public async Task<object> RequestEmployeeOtpAsync(string portal, string epf, string contact)
    {
        RequireOtp();
        if (!_devSignIn) throw new ApiException(503, "Sign-in codes need the e-mail / SMS service, which is not connected yet.");
        RateLimit("otp:" + Norm(epf));
        var c = contact.Trim().ToLowerInvariant();
        var id = DevIdentities().FirstOrDefault(i => i.Epf == Norm(epf) && (i.Email == c || (Phone(c) is { } p && p == i.Mobile)));
        // one answer for every failure, so the form never reveals which detail was wrong
        if (id == null || await PrincipalAsync(portal, id.Id, "check") == null) throw new ApiException(401, "These details do not match an active account.");
        var channel = id.Email == c ? "email" : "sms";
        return Issue(portal, id.Id, channel, channel == "email" ? Mask(id.Email!) : MaskPhone(id.Mobile!));
    }

    public async Task<string> VerifyAsync(string portal, string challengeId, string code)
    {
        RequireOtp();
        var subject = Verify(portal, challengeId, code);
        if (portal != "participant" && await PrincipalAsync(portal, subject, "check") == null) throw new ApiException(403, "This account cannot use this portal.");
        return subject;
    }

    /* ---------------- open competition participants ---------------- */
    public object RequestParticipantOtp(string captchaId, string captchaAnswer, string contact)
    {
        RequireOtp();
        CheckCaptcha(captchaId, captchaAnswer);
        var c = contact.Trim().ToLowerInvariant();
        var phone = Phone(c);
        var isEmail = c.Contains('@') && c.Length > 4;
        if (phone == null && !isEmail) throw new ApiException(400, "Enter a mobile number or e-mail address.");
        RateLimit("pt:" + (phone ?? c));
        if (!_devSignIn) throw new ApiException(503, "Verification codes need the e-mail / SMS service, which is not connected yet.");
        return Issue("participant", phone ?? c, phone != null ? "sms" : "email", phone != null ? MaskPhone(phone) : Mask(c));
    }

    private object Issue(string portal, string subject, string channel, string masked)
    {
        RequireOtp();
        var code = string.Concat(Enumerable.Range(0, _opt.OtpLength).Select(_ => RandomNumberGenerator.GetInt32(0, 10)));
        var id = Convert.ToHexString(RandomNumberGenerator.GetBytes(16));
        foreach (var old in _challenges.Where(x => x.Value.Expires < DateTime.UtcNow).Select(x => x.Key).ToList()) _challenges.TryRemove(old, out _);
        _challenges[id] = new Challenge(portal, subject, SHA256.HashData(Encoding.UTF8.GetBytes(id + ":" + code)), DateTime.UtcNow.AddMinutes(_opt.OtpMinutes), channel);
        _log.LogInformation("Sign-in code issued for {Portal} via {Channel}", portal, channel);   // never the code itself
        return new { challenge_id = id, channel, masked, length = _opt.OtpLength, expires_in = _opt.OtpMinutes * 60, dev_code = _devSignIn ? code : null };
    }

    private string Verify(string portal, string challengeId, string code)
    {
        if (!_challenges.TryGetValue(challengeId ?? "", out var ch) || ch.Portal != portal || ch.Expires < DateTime.UtcNow)
            throw new ApiException(400, "This code has expired. Request a new one.");
        if (Interlocked.Increment(ref ch.Attempts) > _opt.OtpMaxAttempts) { _challenges.TryRemove(challengeId!, out _); throw new ApiException(429, "Too many attempts. Request a new code."); }
        if (!CryptographicOperations.FixedTimeEquals(SHA256.HashData(Encoding.UTF8.GetBytes(challengeId + ":" + (code ?? "").Trim())), ch.CodeHash))
            throw new ApiException(400, "The code is not correct.");
        _challenges.TryRemove(challengeId!, out _);
        return ch.Subject;
    }

    private static string Mask(string email) { var at = email.IndexOf('@'); return at <= 0 ? email : email[0] + new string('*', Math.Max(3, at - 1)) + email[at..]; }
    private static string MaskPhone(string p) => p.Length > 6 ? p[..3] + " ••• ••• " + p[^3..] : p;

    public static object Describe(ClaimsPrincipal u) => new
    {
        epf_no = u.EpfNo(), name = u.DisplayName(), roles = u.Roles(), branch_id = u.FindFirstValue(UserClaims.Branch),
        department_id = u.FindFirstValue(UserClaims.Department), portal = u.FindFirstValue(UserClaims.Portal)
    };
}
