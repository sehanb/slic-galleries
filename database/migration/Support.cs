using Oracle.ManagedDataAccess.Client;

namespace SLIC.Galleries.Migration;

sealed record Args(string Command, Dictionary<string, string?> Options)
{
    public static Args Parse(string[] a)
    {
        var o = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase);
        for (var i = 1; i < a.Length; i++)
            if (a[i].StartsWith("--")) o[a[i][2..]] = i + 1 < a.Length && !a[i + 1].StartsWith("--") ? a[++i] : null;
        return new(a.Length > 0 ? a[0].ToLowerInvariant() : "info", o);
    }
    public string? Get(string k) => Options.TryGetValue(k, out var v) ? v : null;
    public bool Has(string k) => Options.ContainsKey(k);
}

static class Repo
{
    /// <summary>The repository root (the folder that holds SLIC.Galleries.sln), found from the working directory upwards.</summary>
    public static string Root()
    {
        for (var d = new DirectoryInfo(Directory.GetCurrentDirectory()); d != null; d = d.Parent)
            if (File.Exists(Path.Combine(d.FullName, "SLIC.Galleries.sln"))) return d.FullName;
        throw new InvalidOperationException("Run from inside the repository");
    }
}

static class Db
{
    public sealed record Who(string Database, string Service, string Schema, string User, string Version);

    public static async Task<Who> WhoAsync(OracleConnection db)
    {
        await using var c = db.CreateCommand();
        c.CommandText = "SELECT SYS_CONTEXT('USERENV','DB_NAME'), SYS_CONTEXT('USERENV','SERVICE_NAME'), SYS_CONTEXT('USERENV','CURRENT_SCHEMA'), SYS_CONTEXT('USERENV','SESSION_USER'), (SELECT MAX(product || ' ' || version) FROM product_component_version WHERE product LIKE 'Oracle%') FROM dual";
        await using var r = await c.ExecuteReaderAsync();
        await r.ReadAsync();
        return new(r.GetString(0), r.GetString(1), r.GetString(2), r.GetString(3), r.IsDBNull(4) ? "?" : r.GetString(4));
    }

    public static async Task InfoAsync(OracleConnection db)
    {
        Console.WriteLine("\nSession privileges:"); foreach (var p in await ListAsync(db, "SELECT privilege FROM session_privs ORDER BY 1")) Console.WriteLine("  " + p);
        Console.WriteLine("\nTablespace quota:"); foreach (var p in await ListAsync(db, "SELECT tablespace_name || ' ' || CASE max_bytes WHEN -1 THEN 'UNLIMITED' ELSE ROUND(max_bytes/1048576) || ' MB' END || ' (used ' || ROUND(bytes/1048576,1) || ' MB)' FROM user_ts_quotas")) Console.WriteLine("  " + p);
        Console.WriteLine("\nDefault tablespace: " + string.Join("", await ListAsync(db, "SELECT default_tablespace FROM user_users")));
        Console.WriteLine("\nGALLERY_ objects:"); foreach (var p in await ListAsync(db, "SELECT object_type || ' ' || object_name FROM user_objects WHERE object_name LIKE 'GALLERY%' ORDER BY object_type, object_name")) Console.WriteLine("  " + p);
        Console.WriteLine("\nNLS: " + string.Join(", ", await ListAsync(db, "SELECT parameter || '=' || value FROM nls_database_parameters WHERE parameter IN ('NLS_CHARACTERSET','NLS_NCHAR_CHARACTERSET','NLS_LENGTH_SEMANTICS')")));
        Console.WriteLine("compatible: " + string.Join("", await ListAsync(db, "SELECT value FROM v$parameter WHERE name = 'compatible'", quiet: true)));
    }

    public static async Task<List<string>> ListAsync(OracleConnection db, string sql, bool quiet = false)
    {
        var L = new List<string>();
        try
        {
            await using var c = db.CreateCommand(); c.CommandText = sql;
            await using var r = await c.ExecuteReaderAsync();
            while (await r.ReadAsync()) L.Add(r.IsDBNull(0) ? "" : Convert.ToString(r.GetValue(0))!);
        }
        catch (OracleException e) when (quiet) { L.Add($"(not visible: ORA-{e.Number})"); }
        return L;
    }

    public static async Task<long> ScalarAsync(OracleConnection db, string sql)
    {
        await using var c = db.CreateCommand(); c.CommandText = sql;
        return Convert.ToInt64(await c.ExecuteScalarAsync());
    }
}
