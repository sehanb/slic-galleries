namespace SLIC.Galleries.Api.Configuration;

/// <summary>appsettings "DataStorage": which data provider runs, and where the JSON tables are.</summary>
public sealed class DataStorageOptions
{
    public string Provider { get; set; } = "Json";            // Json | Oracle
    public string JsonDirectory { get; set; } = "../../data";
}

/// <summary>appsettings "ImageStorage": the physical folder that holds images/ (stored paths start with "images/").</summary>
public sealed class ImageStorageOptions
{
    public string RootDirectory { get; set; } = "../../images";
    public long MaxUploadBytes { get; set; } = 15 * 1024 * 1024;
    public int MaxImageSide { get; set; } = 8000;
}

/// <summary>appsettings "Auth".</summary>
public sealed class AuthOptions
{
    /// <summary>Development sign-in with the test identities in GALLERY_AUTH_DEV.json. Ignored outside the Development environment.</summary>
    public bool DevelopmentSignIn { get; set; }
    public string DevFile { get; set; } = "GALLERY_AUTH_DEV.json";
    public int OtpLength { get; set; } = 6;
    public int OtpMinutes { get; set; } = 5;
    public int OtpMaxAttempts { get; set; } = 5;
    public int AdminSessionHours { get; set; } = 24;
    public int EmployeeSessionHours { get; set; } = 24;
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

    /// <summary>Refuses to start on a mode / environment mismatch, so development sign-in can never run in production.</summary>
    public void Validate(IHostEnvironment env, EmployeeAuthOptions auth)
    {
        if (Mode is not (Development or Production))
            throw new InvalidOperationException($"ApplicationSettings:Mode must be '{Development}' or '{Production}' (found '{Mode}').");
        if (env.IsProduction() && !IsProduction)
            throw new InvalidOperationException("ApplicationSettings:Mode must be 'Production' in the Production environment.");
        if (!IsProduction && !(env.IsDevelopment() || env.IsEnvironment("Uat")))
            throw new InvalidOperationException("ApplicationSettings:Mode 'Development' is only allowed in the Development or Uat environment.");
        // Production mode: DevelopmentCommonPassword is ignored (never read at sign-in); only AD checks passwords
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
