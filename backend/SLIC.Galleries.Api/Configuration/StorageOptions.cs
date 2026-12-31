namespace SLIC.Galleries.Api.Configuration;

/// <summary>appsettings "DataStorage": the Oracle database (the only store of business data).</summary>
public sealed class DataStorageOptions
{
    /// <summary>The application schema; when the runtime account is a different (least-privilege) user the session switches to it.</summary>
    public string OracleSchema { get; set; } = "SLIC_MARKETING";
    /* Oracle connection pool (used when the connection string does not set them; agree the maximum with the DBA) */
    public int OracleMinPoolSize { get; set; } = 1;
    public int OracleMaxPoolSize { get; set; } = 20;
    public int OracleConnectionTimeoutSeconds { get; set; } = 15;
    public int OracleStatementCacheSize { get; set; } = 50;
}

/// <summary>appsettings "ImageStorage": the physical folder that holds images/ (stored paths start with "images/").</summary>
public sealed class ImageStorageOptions
{
    public string RootDirectory { get; set; } = "../../images";
    /* the accepted photograph (frontend policy.js PURPOSE: re-encoded JPEG, ≤ 1600 px, ≤ 500 KB); the API enforces it independently.
       Header banners (event / competition headers, slider headers) may be wider: ≤ HeaderMaxWidth × HeaderMaxHeight. */
    public long MaxUploadBytes { get; set; } = 500 * 1024;
    public int MaxImageSide { get; set; } = 1600;
    public long MaxImagePixels { get; set; } = 1600L * 1600;
    public int HeaderMaxWidth { get; set; } = 2000;
    public int HeaderMaxHeight { get; set; } = 1000;
    public int MaxPhotosPerRequest { get; set; } = 10;
}

/// <summary>appsettings "Authentication": EnableOtp switches every one-time-code feature (employee / admin OTP sign-in, open
/// competition verification). Off by default in every environment; the code is kept for a later release. No admin toggle.</summary>
public sealed class OtpFeatureOptions
{
    public bool EnableOtp { get; set; }
}

/// <summary>appsettings "Auth".</summary>
public sealed class AuthOptions
{
    /// <summary>Development sign-in with the test identities in GALLERY_AUTH_DEV.json. Ignored outside the Development environment.</summary>
    public bool DevelopmentSignIn { get; set; }
    /// <summary>Development / UAT only: the test identities file, relative to the API folder (never deployed to production).</summary>
    public string DevFile { get; set; } = "../../dev/GALLERY_AUTH_DEV.json";
    public int OtpLength { get; set; } = 6;
    public int OtpMinutes { get; set; } = 5;
    public int OtpMaxAttempts { get; set; } = 5;
    public int AdminSessionHours { get; set; } = 24;
    public int EmployeeSessionHours { get; set; } = 24;
    /// <summary>The fixed session length for a portal from sign-in: the configured hours, never more than 24.</summary>
    public TimeSpan SessionLength(string portal) => TimeSpan.FromHours(Math.Clamp(portal == "admin" ? AdminSessionHours : EmployeeSessionHours, 1, 24));

    /// <summary>True when a session issued at <paramref name="issued"/> is past its fixed lifetime (or has no issue time, e.g. an old cookie).</summary>
    public static bool SessionExpired(DateTimeOffset? issued, DateTimeOffset now, TimeSpan life) => issued == null || now - issued.Value > life || issued.Value > now.AddMinutes(5);
}

public static class Paths
{
    /// <summary>Configured relative paths are relative to the application folder (ContentRootPath).</summary>
    public static string Resolve(string contentRoot, string path) => Path.GetFullPath(Path.IsPathRooted(path) ? path : Path.Combine(contentRoot, path));
}

/// <summary>appsettings "ApplicationSettings": Development (common password, OracleConnectionDev) or Production (AD, OracleConnectionProd).</summary>
public sealed class ApplicationSettings
{
    public const string Development = "Development", Production = "Production";
    public string Mode { get; set; } = Development;
    public bool IsProduction => Mode == Production;

    /// <summary>The only check: Mode must be one of the two values. Production = OracleConnectionProd + AD login; everything else is identical.</summary>
    public void Validate(IHostEnvironment env, EmployeeAuthOptions auth)
    {
        if (Mode is not (Development or Production))
            throw new InvalidOperationException($"ApplicationSettings:Mode must be '{Development}' or '{Production}' (found '{Mode}').");
    }
}

/// <summary>appsettings "EmployeeAuthentication": the SLIC AD login and Employee Details APIs. Secrets come from environment-specific
/// configuration (user secrets / environment variables), never from the repository.</summary>
public sealed class EmployeeAuthOptions
{
    public string AdLoginApiUrl { get; set; } = "";
    /// <summary>Lookup URL. "{employeeNumber}" is replaced by the employee number; without it, ?employeeNumber=…&amp;includePhoto=false is added.</summary>
    public string EmployeeDetailsApiUrl { get; set; } = "";
    public string DevelopmentCommonPassword { get; set; } = "";
    public int RequestTimeoutSeconds { get; set; } = 30;
    /// <summary>Employee Details API traffic, shared by every caller: requests at once, spacing between requests, retries.</summary>
    public int EmployeeDetailsMaxConcurrentRequests { get; set; } = 3;
    /// <summary>Minimum time between request STARTS across the whole application.</summary>
    public int EmployeeDetailsRequestIntervalMs { get; set; } = 150;
    public int EmployeeDetailsMaxRetries { get; set; } = 2;
    /// <summary>A failed (temporary) lookup is not retried automatically for this long — only by an explicit Retry.</summary>
    public int EmployeeDetailsFailureCooldownMinutes { get; set; } = 5;
    /// <summary>A successful lookup result is reused in memory for this long (mapping fixes need no new call).</summary>
    public int EmployeeDetailsCacheHours { get; set; } = 24;
    /// <summary>An automatic branch-directory sync is skipped when the last successful one is this recent (persisted; survives restarts).</summary>
    public int BranchDirectoryCacheMinutes { get; set; } = 30;
}
