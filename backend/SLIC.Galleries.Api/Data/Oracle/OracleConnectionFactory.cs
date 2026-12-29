using Microsoft.Extensions.Options;
using Oracle.ManagedDataAccess.Client;
using SLIC.Galleries.Api.Configuration;
using SLIC.Galleries.Api.Helpers;

namespace SLIC.Galleries.Api.Data.Oracle;

/* The one place that chooses the Oracle connection: OracleConnectionDev in Development mode, OracleConnectionProd in Production
   mode. There is deliberately no fallback from production to development. Controllers and services never read connection strings. */
public sealed class OracleConnectionFactory(IOptions<ApplicationSettings> app, IConfiguration config, ILogger<OracleConnectionFactory> log)
{
    public string Name => app.Value.IsProduction ? "OracleConnectionProd" : "OracleConnectionDev";

    public async Task<OracleConnection> OpenAsync(CancellationToken ct = default)
    {
        var cs = config.GetConnectionString(Name);
        if (string.IsNullOrWhiteSpace(cs) || !cs.Contains("Data Source=", StringComparison.OrdinalIgnoreCase) || cs.Contains("Data Source=;", StringComparison.OrdinalIgnoreCase))
            throw new ApiException(503, "The database connection is not configured.", "DATABASE_UNAVAILABLE");
        var c = new OracleConnection(cs);
        try { await c.OpenAsync(ct); return c; }
        catch (OracleException e) { log.LogError("Oracle connection ({Name}) failed: ORA-{Number} {Message}", Name, e.Number, e.Message); await c.DisposeAsync(); throw new ApiException(503, "The database is temporarily unavailable. Please try again later.", "DATABASE_UNAVAILABLE"); }
    }
}
