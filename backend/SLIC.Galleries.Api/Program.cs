using System.Text.Json;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.Extensions.Options;
using SLIC.Galleries.Api.Configuration;
using SLIC.Galleries.Api.Controllers;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Data;
using SLIC.Galleries.Api.Data.Oracle;
using Microsoft.AspNetCore.Authentication;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Services;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;
if (builder.Environment.IsDevelopment())
{
    config.AddJsonFile("appsettings.secrets.local.json", optional: true, reloadOnChange: true);
    config.AddEnvironmentVariables();
    config.AddCommandLine(args);
}

builder.Services.Configure<DataStorageOptions>(config.GetSection("DataStorage"));
builder.Services.Configure<ImageStorageOptions>(config.GetSection("ImageStorage"));
builder.Services.Configure<AuthOptions>(config.GetSection("Auth"));
builder.Services.Configure<OtpFeatureOptions>(config.GetSection("Authentication"));
builder.Services.Configure<ApplicationSettings>(config.GetSection("ApplicationSettings"));
builder.Services.Configure<EmployeeAuthOptions>(config.GetSection("EmployeeAuthentication"));
var appSettings = config.GetSection("ApplicationSettings").Get<ApplicationSettings>() ?? new();
var employeeAuth = config.GetSection("EmployeeAuthentication").Get<EmployeeAuthOptions>() ?? new();
appSettings.Validate(builder.Environment, employeeAuth);   // mode vs environment: refuses to start on a mismatch
builder.Services.AddSingleton<OracleConnectionFactory>();   // the only place that picks OracleConnectionDev / OracleConnectionProd

/* ---- data: all business data is in Oracle (database/README.md); no other store and no fallback ---- */
builder.Services.AddSingleton<OracleGalleryData>();
builder.Services.AddSingleton<IGalleryData>(sp => sp.GetRequiredService<OracleGalleryData>());
builder.Services.AddSingleton<IEmployeeStore, OracleEmployeeStore>();

builder.Services.AddSingleton<ImageStorage>();
builder.Services.AddSingleton<OrganisationService>();
builder.Services.AddSingleton<PublicService>();
builder.Services.AddSingleton<SubmissionService>();
builder.Services.AddSingleton<ReviewService>();
builder.Services.AddSingleton<JudgingService>();
builder.Services.AddSingleton<RecordService>();
builder.Services.AddSingleton<ContentService>();
builder.Services.AddSingleton<AuthService>();
builder.Services.AddSingleton<EmployeeSyncService>();
builder.Services.AddSingleton<AdminUsersService>();
builder.Services.AddSingleton<AuditService>();
builder.Services.AddSingleton<OracleBranchDirectory>();
builder.Services.AddSingleton<BranchSyncService>();
builder.Services.AddSingleton<DepartmentService>();
builder.Services.AddHttpClient<EmployeeDetailsService>(c => c.Timeout = TimeSpan.FromSeconds(Math.Max(5, employeeAuth.RequestTimeoutSeconds)));
builder.Services.AddHttpClient<AdAuthenticationService>(c => c.Timeout = TimeSpan.FromSeconds(Math.Max(5, employeeAuth.RequestTimeoutSeconds)));

/* ---- sessions: one HttpOnly cookie per portal; API calls get 401 / 403, never a redirect ---- */
void Cookie(CookieAuthenticationOptions o, string name, TimeSpan life)
{
    o.Cookie.Name = name; o.Cookie.HttpOnly = true; o.Cookie.SameSite = SameSiteMode.Strict;
    o.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest; o.ExpireTimeSpan = life; o.SlidingExpiration = false;
    o.Events.OnRedirectToLogin = c => { c.Response.StatusCode = 401; return Task.CompletedTask; };
    o.Events.OnRedirectToAccessDenied = c => { c.Response.StatusCode = 403; return Task.CompletedTask; };
    if (name != "slic.participant")
        o.Events.OnValidatePrincipal = async c =>
        {
            // fixed lifetime from sign-in, enforced here as well as by the ticket's expiry: a cookie issued earlier with a longer
            // lifetime (e.g. a former 30-day "keep me signed in") or without an issue time is refused once it is older than the limit
            var tooOld = AuthOptions.SessionExpired(c.Properties.IssuedUtc, DateTimeOffset.UtcNow, life);
            // ... and the session ends when the employee becomes INACTIVE (or removed)
            if (tooOld || !await c.HttpContext.RequestServices.GetRequiredService<AuthService>().StillActiveAsync(c.Principal?.FindFirst(UserClaims.Epf)?.Value))
            { c.RejectPrincipal(); await c.HttpContext.SignOutAsync(c.Scheme.Name); }
        };
}
var auth = config.GetSection("Auth").Get<AuthOptions>() ?? new();
builder.Services.AddAuthentication(AuthSchemes.Employee)
    .AddCookie(AuthSchemes.Admin, o => Cookie(o, "slic.admin", auth.SessionLength("admin")))
    .AddCookie(AuthSchemes.Employee, o => Cookie(o, "slic.employee", auth.SessionLength("employee")))
    .AddCookie(AuthSchemes.Participant, o => Cookie(o, "slic.participant", TimeSpan.FromHours(2)));
builder.Services.AddAuthorization();

builder.Services.AddControllers().AddJsonOptions(o =>
{
    o.JsonSerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower;   // the API speaks snake_case, like the tables
    o.JsonSerializerOptions.Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping;
});

/* ---- sign-in endpoints: at most 60 requests per minute per client address (shared NAT addresses: raise if needed) (in addition to the per-account attempt limits) ---- */
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.OnRejected = async (c, ct) => await c.HttpContext.Response.WriteAsJsonAsync(new { error = "Too many requests. Please wait a minute and try again." }, ct);
    o.GlobalLimiter = System.Threading.RateLimiting.PartitionedRateLimiter.Create<HttpContext, string>(ctx =>
        ctx.Request.Path.StartsWithSegments("/api/auth")
            ? System.Threading.RateLimiting.RateLimitPartition.GetFixedWindowLimiter(ctx.Connection.RemoteIpAddress?.ToString() ?? "-",
                _ => new System.Threading.RateLimiting.FixedWindowRateLimiterOptions { PermitLimit = 60, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 })
            : System.Threading.RateLimiting.RateLimitPartition.GetNoLimiter("other"));
});

var app = builder.Build();
if (app.Environment.IsEnvironment("Uat"))
    app.Logger.LogWarning("UAT environment ({Mode} mode): images at {Images}. Test sign-in {State}; no e-mail or SMS is sent.",
        appSettings.Mode, config["ImageStorage:RootDirectory"], config.GetValue<bool>("Auth:DevelopmentSignIn") ? "ON" : "off");

/* ---- security headers on every response; HSTS in Production (TLS ends at IIS) ---- */
if (!app.Environment.IsDevelopment()) app.UseHsts();
app.Use(async (ctx, next) =>
{
    var h = ctx.Response.Headers;
    h["X-Content-Type-Options"] = "nosniff";
    h["X-Frame-Options"] = "SAMEORIGIN";
    h["Referrer-Policy"] = "strict-origin-when-cross-origin";
    h["Permissions-Policy"] = "geolocation=(), microphone=(), payment=()";
    await next();
});
app.UseRateLimiter();

/* ---- one error shape: { "error": "message" }; every request has an id (response header X-Request-Id, log scope) ---- */
app.Use(async (ctx, next) =>
{
    var rid = ctx.TraceIdentifier;
    ctx.Response.Headers["X-Request-Id"] = rid;
    using var scope = app.Logger.BeginScope(new Dictionary<string, object> { ["RequestId"] = rid });
    try { await next(); }
    catch (ApiException e) when (!ctx.Response.HasStarted)
    {
        ctx.Response.StatusCode = e.Status;
        var body = new System.Text.Json.Nodes.JsonObject { ["error"] = e.Message, ["code"] = e.Code };
        if (e.Details != null) foreach (var (k, v) in e.Details) body[k] = v?.DeepClone();
        await ctx.Response.WriteAsJsonAsync(body);
    }
    catch (BadHttpRequestException e) when (!ctx.Response.HasStarted)
    {
        ctx.Response.StatusCode = e.StatusCode;
        await ctx.Response.WriteAsJsonAsync(new { error = "The request could not be read (too large or malformed)." });
    }
    catch (Exception e) when (!ctx.Response.HasStarted && e is not OperationCanceledException)
    {
        app.Logger.LogError(e, "Unhandled error on {Method} {Path} (request {RequestId})", ctx.Request.Method, ctx.Request.Path, rid);
        ctx.Response.StatusCode = 500;
        await ctx.Response.WriteAsJsonAsync(new { error = "Something went wrong. Please try again.", request_id = rid });
    }
});

/* ---- the React build (wwwroot). The data and images folders are NOT static folders: photographs go through /media ---- */
app.UseDefaultFiles();
var types = new Microsoft.AspNetCore.StaticFiles.FileExtensionContentTypeProvider();
app.UseStaticFiles(new StaticFileOptions
{
    ContentTypeProvider = types,
    // Vite bundles (/assets/<name>-<hash>.js|css) never change under the same name: cache them for a year. index.html and every
    // other file revalidate, so a new deployment is picked up at once. Photographs are served by /media (see MediaController).
    OnPrepareResponse = c => c.Context.Response.Headers.CacheControl =
        c.Context.Request.Path.StartsWithSegments("/assets") ? "public, max-age=31536000, immutable" : "no-cache"
});
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
app.MapGet("/api/health", async (OracleConnectionFactory db, HttpContext c) =>   // for IIS / monitoring: no details
{
    var ok = await db.PingAsync(c.RequestAborted);
    c.Response.Headers.CacheControl = "no-store";
    return Results.Json(new { status = ok ? "ok" : "degraded", database = ok ? "ok" : "unavailable" }, statusCode: ok ? 200 : 503);
});
app.MapFallback("/api/{**rest}", (HttpContext c) => Results.Json(new { error = "Not found" }, statusCode: 404));
app.MapFallback("/media/{**rest}", () => Results.NotFound());
app.MapFallbackToFile("index.html");   // React routes (refresh / direct links) — after the API and media routes
// the old static pages: printed QR codes and shared links (portal.html#/upload?event=…, submit.html#/open-competition/…) open the
// React app, which redirects them (frontend/src/routes/legacy.js)
app.MapFallbackToFile("/{page:regex(^(portal|admin|submit)\\.html$)}", "index.html");

app.Run();

public partial class Program;   // for the integration tests
