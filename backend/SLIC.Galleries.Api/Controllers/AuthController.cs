using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Services;

namespace SLIC.Galleries.Api.Controllers;

/// <summary>Sign-in for the admin and employee portals and verification of open-competition participants (see AuthService).</summary>
[ApiController, Route("api/auth")]
public sealed class AuthController(AuthService auth) : ControllerBase
{
    public sealed record PasswordRequest(string Portal, string Epf, string Password);   // no "remember": every session is at most 24 hours
    public sealed record OtpRequest(string Portal, string Epf, string Contact);
    public sealed record VerifyRequest(string Portal, string ChallengeId, string Code);
    public sealed record ParticipantOtpRequest(string CaptchaId, string CaptchaAnswer, string Contact);

    private Data.Contracts.IGalleryData Db => HttpContext.RequestServices.GetRequiredService<Data.Contracts.IGalleryData>();

    private static string Scheme(string portal) => portal switch
    {
        "admin" => AuthSchemes.Admin, "employee" => AuthSchemes.Employee, "participant" => AuthSchemes.Participant,
        _ => throw new ApiException(400, "Unknown portal")
    };

    [HttpGet("captcha")] public object Captcha() => auth.NewCaptcha();

    [HttpPost("password")]
    public async Task<object> Password(PasswordRequest r)
    {
        string id;
        try { id = await auth.PasswordAsync(r.Portal, r.Epf, r.Password); }
        catch (ApiException e) when (r.Portal == "admin" && e.Status is 401 or 403)
        {   // a refused admin sign-in (never the password); rate-limited per typed EPF
            await AuditService.FailedSignInAsync(Db, r.Epf, e.Code ?? (e.Status == 401 ? "INVALID_CREDENTIALS" : "ACCESS_DENIED"));
            throw;
        }
        return await SignIn(r.Portal, id);
    }

    [HttpPost("otp/request")] public Task<object> RequestOtp(OtpRequest r) => auth.RequestEmployeeOtpAsync(r.Portal, r.Epf, r.Contact);

    [HttpPost("otp/verify")]
    public async Task<object> Verify(VerifyRequest r)
    {
        if (r.Portal == "participant") throw new ApiException(400, "Use participant/verify");
        var id = await auth.VerifyAsync(r.Portal, r.ChallengeId, r.Code);
        return await SignIn(r.Portal, id);
    }

    [HttpPost("participant/otp/request")] public object ParticipantOtp(ParticipantOtpRequest r) => auth.RequestParticipantOtp(r.CaptchaId, r.CaptchaAnswer, r.Contact);

    /// <summary>A verified participant: a short session holding the verified contact (the details form follows).</summary>
    [HttpPost("participant/verify")]
    public async Task<object> ParticipantVerify(VerifyRequest r)
    {
        var contact = await auth.VerifyAsync("participant", r.ChallengeId, r.Code);
        var identity = new System.Security.Claims.ClaimsIdentity(new[] { new System.Security.Claims.Claim("contact", contact), new System.Security.Claims.Claim(UserClaims.Portal, "participant") }, AuthSchemes.Participant);
        await HttpContext.SignInAsync(AuthSchemes.Participant, new(identity), new AuthenticationProperties { ExpiresUtc = DateTimeOffset.UtcNow.AddHours(2) });
        return new { verified = true, contact };
    }

    [HttpGet("session")]
    public async Task<IActionResult> Session([FromQuery] string portal)
    {
        var result = await HttpContext.AuthenticateAsync(Scheme(portal));
        if (!result.Succeeded) return Unauthorized(new { error = "Not signed in" });
        if (portal == "participant") return Ok(new { contact = result.Principal!.FindFirst("contact")?.Value });
        return Ok(AuthService.Describe(result.Principal!));
    }

    [HttpPost("logout")]
    public async Task<object> Logout([FromQuery] string portal)
    {
        if (portal == "admin" && (await HttpContext.AuthenticateAsync(AuthSchemes.Admin)).Principal is { } who && who.EpfNo() != null)
            await AuditService.LogAsync(Db, who, AuditModules.Auth, "ADMIN_LOGOUT", null, "Signed out of the administration portal");
        await HttpContext.SignOutAsync(Scheme(portal));
        return new { signed_out = true };
    }

    [HttpGet("config")] public object Config() => new { development_sign_in = auth.DevelopmentSignIn, mode = auth.Mode, otp = auth.OtpEnabled };

    private async Task<object> SignIn(string portal, string employeeId)
    {
        var scheme = Scheme(portal);
        var principal = await auth.PrincipalAsync(portal, employeeId, scheme) ?? throw new ApiException(403, "This account cannot use this portal.");
        var opt = HttpContext.RequestServices.GetRequiredService<Microsoft.Extensions.Options.IOptions<Configuration.AuthOptions>>().Value;
        var now = DateTimeOffset.UtcNow;
        // a fixed session from this sign-in (at most 24 hours, no sliding, no persistent "remember me"); Program.cs re-checks the age on every request
        var props = new AuthenticationProperties { IsPersistent = false, AllowRefresh = false, IssuedUtc = now, ExpiresUtc = now.Add(opt.SessionLength(portal)) };
        await HttpContext.SignInAsync(scheme, principal, props);
        await auth.RecordLoginAsync(employeeId);
        if (portal == "admin") await AuditService.LogAsync(Db, principal, AuditModules.Auth, "ADMIN_LOGIN_SUCCESS", null, "Signed in to the administration portal");
        return AuthService.Describe(principal);
    }
}

public static class AuthSchemes
{
    public const string Admin = "admin", Employee = "employee", Participant = "participant";
}
