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
    private string? _cs;

    /// <summary>The configured connection string plus bounded pool settings (only where the string does not set them).
    /// Connections come from the driver's pool: opened per operation, disposed straight after — never shared or held.</summary>
    private string ConnectionString()
    {
        if (_cs != null) return _cs;
        var cs = config.GetConnectionString(Name);
        if (string.IsNullOrWhiteSpace(cs) || !cs.Contains("Data Source=", StringComparison.OrdinalIgnoreCase) || cs.Contains("Data Source=;", StringComparison.OrdinalIgnoreCase))
            throw new ApiException(503, "The database connection is not configured.", "DATABASE_UNAVAILABLE");
        var o = config.GetSection("DataStorage").Get<DataStorageOptions>() ?? new();
        var b = new OracleConnectionStringBuilder(cs);
        bool Has(string k) => cs.Contains(k + "=", StringComparison.OrdinalIgnoreCase);
        if (!Has("Min Pool Size")) b.MinPoolSize = Math.Max(0, o.OracleMinPoolSize);
        if (!Has("Max Pool Size")) b.MaxPoolSize = Math.Clamp(o.OracleMaxPoolSize, 1, 200);
        if (!Has("Connection Timeout")) b.ConnectionTimeout = Math.Clamp(o.OracleConnectionTimeoutSeconds, 1, 120);
        if (!Has("Statement Cache Size")) b.StatementCacheSize = Math.Clamp(o.OracleStatementCacheSize, 0, 500);
        return _cs = b.ConnectionString;
    }

    public async Task<OracleConnection> OpenAsync(CancellationToken ct = default)
    {
        var c = new OracleConnection(ConnectionString());
        try
        {
            await c.OpenAsync(ct);
            if (!_verified) await VerifyAsync(c, ct);
            if (_schema != null) await ExecAsync(c, "ALTER SESSION SET CURRENT_SCHEMA = " + _schema, ct);
            return c;
        }
        catch (OracleException e) { log.LogError("Oracle connection ({Name}) failed: ORA-{Number}", Name, e.Number); await c.DisposeAsync(); throw new ApiException(503, "The database is temporarily unavailable. Please try again later.", "DATABASE_UNAVAILABLE"); }
        catch { await c.DisposeAsync(); throw; }
    }

    /* ---- once per process, on the first connection: log which database this is and set the application schema ---- */
    private volatile bool _verified; private string? _schema;
    public string? Identity { get; private set; }

    private async Task VerifyAsync(OracleConnection c, CancellationToken ct)
    {
        await using var cmd = c.CreateCommand();
        cmd.CommandText = "SELECT SYS_CONTEXT('USERENV','SERVICE_NAME'), SYS_CONTEXT('USERENV','SERVER_HOST'), SYS_CONTEXT('USERENV','DB_NAME'), SYS_CONTEXT('USERENV','SESSION_USER') FROM dual";
        string service, host, dbName, user;
        await using (var r = await cmd.ExecuteReaderAsync(ct)) { await r.ReadAsync(ct); service = r.GetString(0); host = r.IsDBNull(1) ? "?" : r.GetString(1); dbName = r.GetString(2); user = r.GetString(3); }
        Identity = $"{service}@{host}".ToLowerInvariant();
        var o = config.GetSection("DataStorage").Get<DataStorageOptions>() ?? new();
        // the runtime account may differ from the schema owner (least privilege): point the session at the application schema
        var schema = (o.OracleSchema ?? "").Trim().ToUpperInvariant();
        if (schema.Length > 0 && !string.Equals(schema, user, StringComparison.OrdinalIgnoreCase))
        {
            if (!System.Text.RegularExpressions.Regex.IsMatch(schema, "^[A-Z][A-Z0-9_$#]{0,29}$")) throw new InvalidOperationException("DataStorage:OracleSchema is not a valid schema name");
            _schema = schema;
        }
        log.LogInformation("Oracle ({Name}): database {Db}, service {Identity}, user {User}, schema {Schema}", Name, dbName, Identity, user, _schema ?? user);
        _verified = true;
    }

    private static async Task ExecAsync(OracleConnection c, string sql, CancellationToken ct) { await using var cmd = c.CreateCommand(); cmd.CommandText = sql; await cmd.ExecuteNonQueryAsync(ct); }

    /// <summary>Health check: one pooled connection and a trivial query; true / false only (no details leave the server).</summary>
    public async Task<bool> PingAsync(CancellationToken ct)
    {
        try { await using var c = await OpenAsync(ct); await using var cmd = c.CreateCommand(); cmd.CommandText = "SELECT 1 FROM dual"; cmd.CommandTimeout = 5; await cmd.ExecuteScalarAsync(ct); return true; }
        catch { return false; }
    }
}
