using Oracle.ManagedDataAccess.Client;
using SLIC.Galleries.Api.Helpers;

namespace SLIC.Galleries.Api.Data.Oracle;

/* The Personal Lines branch directory and its branch / regional managers, read from the corporate database (READ ONLY — nothing
   is ever written to BAU.SLIC_BRANCH_LIST or BAU.SM_RSM_EPF). The connection is the configured development / production one
   (OracleConnectionFactory). This is the one place the query lives; Settings → Branches & Regions and the participation
   options of the event / competition wizards all use it through BranchSyncService. */
public sealed class OracleBranchDirectory(OracleConnectionFactory factory, IConfiguration config, IHostEnvironment env, ILogger<OracleBranchDirectory> log)
{
    public sealed record Row(string BranchCode, string BranchName, string? Region, string? BranchManager, string? RegionalManager);

    public const string Query = """
        SELECT DISTINCT
               B.BRANCH_CODE,
               B.BRANCH_NAME,
               B.REGION,
               NULLIF(M.SM_EPF, 99999) AS BRANCH_MANAGER,
               NULLIF(M.RSM_EPF, 99999) AS REGIONAL_MANAGER
        FROM BAU.SLIC_BRANCH_LIST@LIVE B
        LEFT JOIN BAU.SM_RSM_EPF@LIVE M
               ON M.BRANCH_CODE = B.BRANCH_CODE
        WHERE B.CHANNEL = 'Personal Lines'
          AND B.BRANCH_CODE != 100
        ORDER BY B.REGION, B.BRANCH_NAME
        """;

    public async Task<List<Row>> FetchAsync(CancellationToken ct = default)
    {
        // Development / UAT only: BranchDirectory:SampleFile = a JSON array of rows with the query's columns (testing without database access)
        if (config["BranchDirectory:SampleFile"] is { Length: > 0 } sample && (env.IsDevelopment() || env.IsEnvironment("Uat")))
        {
            log.LogWarning("Branch directory read from the development sample file, not the corporate database");
            var arr = System.Text.Json.Nodes.JsonNode.Parse(await File.ReadAllTextAsync(sample, ct)) as System.Text.Json.Nodes.JsonArray ?? new();
            static string? V(System.Text.Json.Nodes.JsonNode? n) => n == null ? null : n.ToString().Trim();
            return arr.OfType<System.Text.Json.Nodes.JsonObject>().Select(o => new Row(V(o["BRANCH_CODE"]) ?? "", V(o["BRANCH_NAME"]) ?? "", V(o["REGION"]), V(o["BRANCH_MANAGER"]), V(o["REGIONAL_MANAGER"]))).ToList();
        }
        await using var c = await factory.OpenAsync(ct);
        try
        {
            await using var cmd = new OracleCommand(Query, c) { CommandTimeout = 60 };
            await using var r = await cmd.ExecuteReaderAsync(ct);
            var rows = new List<Row>();
            static string? S(OracleDataReader r, int i) => r.IsDBNull(i) ? null : Convert.ToString(r.GetValue(i), System.Globalization.CultureInfo.InvariantCulture)?.Trim();
            while (await r.ReadAsync(ct)) rows.Add(new Row(S(r, 0) ?? "", S(r, 1) ?? "", S(r, 2), S(r, 3), S(r, 4)));
            return rows;
        }
        catch (OracleException e)
        {
            log.LogError("Branch directory query failed (Oracle error {Number})", e.Number);
            throw new ApiException(503, "The branch directory could not be read from the corporate database. The last synchronised directory is still in use.", "BRANCH_SOURCE_UNAVAILABLE");
        }
    }
}
