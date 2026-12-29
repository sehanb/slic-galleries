using System.Text.Json;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.Extensions.Options;
using SLIC.Galleries.Api.Configuration;
using SLIC.Galleries.Api.Controllers;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Data.Json;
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
builder.Services.Configure<ApplicationSettings>(config.GetSection("ApplicationSettings"));
builder.Services.Configure<EmployeeAuthOptions>(config.GetSection("EmployeeAuthentication"));
var appSettings = config.GetSection("ApplicationSettings").Get<ApplicationSettings>() ?? new();
var employeeAuth = config.GetSection("EmployeeAuthentication").Get<EmployeeAuthOptions>() ?? new();
appSettings.Validate(builder.Environment, employeeAuth);   // mode vs environment: refuses to start on a mismatch
builder.Services.AddSingleton<OracleConnectionFactory>();   // the only place that picks OracleConnectionDev / OracleConnectionProd

/* ---- data provider: Json now; Oracle once Data/Oracle is implemented (see docs/architecture.md) ---- */
var storage = config.GetSection("DataStorage").Get<DataStorageOptions>() ?? new();
switch (storage.Provider)
{
    case "Json":
        builder.Services.AddSingleton<IGalleryData>(sp => new JsonGalleryData(
            Paths.Resolve(sp.GetRequiredService<IWebHostEnvironment>().ContentRootPath, storage.JsonDirectory), sp.GetRequiredService<ILogger<JsonGalleryData>>()));
        builder.Services.AddSingleton<IEmployeeStore, JsonEmployeeStore>();
        break;
    case "Oracle":
        // employee sign-in synchronization is ready for Oracle (OracleEmployeeStore); the gallery tables (events, competitions,
        // submissions, …) are not, so the whole application cannot run on Oracle yet
        throw new InvalidOperationException("DataStorage:Provider 'Oracle' is not implemented yet for the gallery tables. Use 'Json' (see docs/architecture.md → Future Oracle integration).");
    default:
        throw new InvalidOperationException($"Unknown DataStorage:Provider '{storage.Provider}'. Use 'Json'.");
}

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
    if (name != "slic.participant")   // employee / admin sessions end when the employee becomes INACTIVE
        o.Events.OnValidatePrincipal = async c =>
        {
            if (!await c.HttpContext.RequestServices.GetRequiredService<AuthService>().StillActiveAsync(c.Principal?.FindFirst(UserClaims.Epf)?.Value))
            { c.RejectPrincipal(); await c.HttpContext.SignOutAsync(c.Scheme.Name); }
        };
}
var auth = config.GetSection("Auth").Get<AuthOptions>() ?? new();
builder.Services.AddAuthentication(AuthSchemes.Employee)
    .AddCookie(AuthSchemes.Admin, o => Cookie(o, "slic.admin", TimeSpan.FromHours(auth.AdminSessionHours)))
    .AddCookie(AuthSchemes.Employee, o => Cookie(o, "slic.employee", TimeSpan.FromDays(30)))
    .AddCookie(AuthSchemes.Participant, o => Cookie(o, "slic.participant", TimeSpan.FromHours(2)));
builder.Services.AddAuthorization();

builder.Services.AddControllers().AddJsonOptions(o =>
{
    o.JsonSerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower;   // the API speaks snake_case, like the tables
    o.JsonSerializerOptions.Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping;
});

var app = builder.Build();
// test sign-in (GALLERY_AUTH_DEV.json identities, codes shown on screen) is for Development and UAT only: anywhere else the API
// refuses to start, so it can never be switched on by mistake in a public / production environment
if (config.GetValue<bool>("Auth:DevelopmentSignIn") && !(app.Environment.IsDevelopment() || app.Environment.IsEnvironment("Uat")))
    throw new InvalidOperationException("Auth:DevelopmentSignIn is only allowed in the Development or Uat environment.");
if (app.Environment.IsEnvironment("Uat"))
    app.Logger.LogWarning("UAT environment ({Mode} mode): JSON data at {Data}, images at {Images}. Test sign-in {State}; no e-mail or SMS is sent.",
        appSettings.Mode, config["DataStorage:JsonDirectory"], config["ImageStorage:RootDirectory"], config.GetValue<bool>("Auth:DevelopmentSignIn") ? "ON" : "off");

/* ---- one error shape: { "error": "message" } ---- */
app.Use(async (ctx, next) =>
{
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
        app.Logger.LogError(e, "Unhandled error on {Path}", ctx.Request.Path);
        ctx.Response.StatusCode = 500;
        await ctx.Response.WriteAsJsonAsync(new { error = "Something went wrong. Please try again." });
    }
});

/* ---- the React build (wwwroot). The data and images folders are NOT static folders: photographs go through /media ---- */
app.UseDefaultFiles();
var types = new Microsoft.AspNetCore.StaticFiles.FileExtensionContentTypeProvider();
app.UseStaticFiles(new StaticFileOptions { ContentTypeProvider = types });
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
app.MapGet("/api/health", (IOptions<DataStorageOptions> o) => new { status = "ok", provider = o.Value.Provider });
app.MapFallback("/api/{**rest}", (HttpContext c) => Results.Json(new { error = "Not found" }, statusCode: 404));
app.MapFallback("/media/{**rest}", () => Results.NotFound());
app.MapFallbackToFile("index.html");   // React routes (refresh / direct links) — after the API and media routes
// the old static pages: printed QR codes and shared links (portal.html#/upload?event=…, submit.html#/open-competition/…) open the
// React app, which redirects them (frontend/src/routes/legacy.js)
app.MapFallbackToFile("/{page:regex(^(portal|admin|submit)\\.html$)}", "index.html");

app.Run();

public partial class Program;   // for the integration tests
