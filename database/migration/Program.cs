using Microsoft.Extensions.Configuration;
using Oracle.ManagedDataAccess.Client;
using SLIC.Galleries.Migration;

/* SLIC General Galleries — JSON → Oracle migration utility (one-time, operator-run; never part of application start-up).

   dotnet run -- info                         who / where am I connected (database, service, schema, version, GALLERY_ objects)
   dotnet run -- ddl      [--apply]           show (default) or run database/scripts/01–04 in order
   dotnet run -- migrate --data <archive> [--apply]   dry run (default): read + validate every JSON file, compare with Oracle
                          [--batch 500]       --apply: insert the rows that are not yet in Oracle (never updates / deletes)
   dotnet run -- validate --data <archive>    row-by-row semantic comparison JSON ↔ Oracle + image reference check → report
   dotnet run -- files [--images <root>]       REPORT ONLY: orphaned / missing / temporary / duplicate files, legacy size + EXIF / GPS
   dotnet run -- export --out <folder> [--tables GALLERY_EVENTS,…]   read-only export of the current rows (reconciliation, tests)
   dotnet run -- import-art [--source <legacy folder>] [--apply --backup <folder>] [--remove-source]
                                              one-time import of the legacy children's art gallery (ArtImport.cs; dry run by default)
   dotnet run -- reset --confirm-reset-dev-data   DEVELOPMENT ONLY: deletes all GALLERY_ rows (after destructive tests); refused for prod

   Target: --env dev (default) uses ConnectionStrings:OracleConnectionDev. --env prod uses OracleConnectionProd and additionally
   requires --confirm-production <SERVICE_NAME>, which must equal the service the connection actually reaches.
   Connection strings come from the API's configuration (appsettings.json → appsettings.secrets.local.json → environment
   variables, e.g. ConnectionStrings__OracleConnectionDev); they are never printed. */
var a = Args.Parse(args);
var repo = Repo.Root();
var cfg = new ConfigurationBuilder()
    .AddJsonFile(Path.Combine(repo, "backend/SLIC.Galleries.Api/appsettings.json"), optional: true)
    .AddJsonFile(Path.Combine(repo, "backend/SLIC.Galleries.Api/appsettings.secrets.local.json"), optional: true)
    .AddEnvironmentVariables().Build();
var env = a.Get("env") ?? "dev";
if (env is not ("dev" or "prod")) return Fail("--env must be dev or prod");
var name = env == "prod" ? "OracleConnectionProd" : "OracleConnectionDev";
var cs = cfg.GetConnectionString(name);
if (string.IsNullOrWhiteSpace(cs) || !cs.Contains("Data Source=", StringComparison.OrdinalIgnoreCase)) return Fail($"{name} is not configured");
// the archived JSON source must be named explicitly (it is no longer part of the application)
var dataDir = a.Get("data") is { Length: > 0 } dd ? Path.GetFullPath(dd) : "";
if (dataDir == "" && a.Command is "migrate" or "validate") return Fail("--data <folder with the archived GALLERY_*.json files> is required");
var imagesRoot = Path.GetFullPath(a.Get("images") ?? Path.Combine(repo, "images"));

try
{
    if (a.Command == "import-managers") return await ManagerImport.RunAsync(cfg, a);
    await using var db = new OracleConnection(cs + (cs.TrimEnd().EndsWith(';') ? "" : ";") + "Statement Cache Size=50;");
    await db.OpenAsync();
    var who = await Db.WhoAsync(db);
    Console.WriteLine($"Target: {name}  database={who.Database}  service={who.Service}  schema={who.Schema}  user={who.User}");
    Console.WriteLine($"Oracle: {who.Version}");
    if (env == "prod" && !string.Equals(a.Get("confirm-production"), who.Service, StringComparison.OrdinalIgnoreCase))
        return Fail($"Production target refused: pass --confirm-production {who.Service} after the cut-over has been approved.");
    if (!string.Equals(who.Schema, "SLIC_MARKETING", StringComparison.OrdinalIgnoreCase)) return Fail("The current schema is not SLIC_MARKETING — stopping.");

    switch (a.Command)
    {
        case "info": await Db.InfoAsync(db); return 0;
        case "ddl": return await Ddl.RunAsync(db, Path.Combine(repo, "database/scripts"), a.Has("apply"));
        case "migrate": return await Migrate.RunAsync(db, dataDir, a.Has("apply"), int.TryParse(a.Get("batch"), out var b) ? Math.Clamp(b, 1, 5000) : 500);
        case "validate": return await Validate.RunAsync(db, dataDir, imagesRoot, Path.Combine(repo, "database/reports"));
        case "files":    // REPORT ONLY: orphaned / missing / temporary / duplicate files, legacy sizes and EXIF / GPS
            return await Files.RunAsync(db, imagesRoot, Path.Combine(repo, "database/reports"));
        case "export":   // read-only: current Oracle rows → GALLERY_<TABLE>.json (same format as the archive); --tables A,B to limit
            return await Export.RunAsync(db, a.Get("out") ?? throw new ArgumentException("--out <folder> is required"), a.Get("tables"));
        case "perf-judging":   // READ-ONLY: data shape, indexes and query timings for the judging screens
            return await PerfJudging.RunAsync(db, a.Get("id") ?? "childrens-day-road-safety-art-gallery-2026");
        case "import-art":   // one-time historical import of the legacy children's art gallery (dry run unless --apply)
            return await ArtImport.RunAsync(db, repo, a.Get("source") ?? Path.Combine(imagesRoot, "art_competition_2026"), a.Has("apply"), a.Get("backup"), a.Has("remove-source"));
        case "import-art-winners":   // historical winners of the 2026 art gallery (dry run unless --apply)
            if (env != "dev") return Fail("import-art-winners is development-only");
            return await ArtWinners.RunAsync(db, a.Get("source") ?? throw new ArgumentException("--source <art_competition_2026.json> is required"),
                a.Get("backup") ?? throw new ArgumentException("--backup <folder> is required"), a.Has("apply"));
        case "remove-manager-list":   // DEVELOPMENT ONLY: deletes the approved manager list setting (managerAssignmentsImport)
            if (env != "dev") return Fail("remove-manager-list is development-only");
            {
                await using var tx = (OracleTransaction)await db.BeginTransactionAsync();
                await using var d = db.CreateCommand(); d.Transaction = tx;
                d.CommandText = "DELETE FROM GALLERY_SETTINGS WHERE setting_key = 'managerAssignmentsImport'";
                var n = await d.ExecuteNonQueryAsync();
                await using var au = db.CreateCommand(); au.Transaction = tx;
                au.CommandText = "INSERT INTO GALLERY_ADMIN_AUDIT (audit_id, epf_no, module, action, reference_id, description, created_at) VALUES (SEQ_GALLERY_ADMIN_AUDIT.NEXTVAL, NULL, 'SETTINGS', 'REMOVE_MANAGER_LIST', 'managerAssignmentsImport', 'Removed the imported manager assignment list (no longer needed).', :t)";
                au.Parameters.Add(new OracleParameter("t", DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ")));
                await au.ExecuteNonQueryAsync();
                await tx.CommitAsync(); Console.WriteLine($"deleted {n} setting row(s)"); return 0;
            }
        case "cleanup-test-data":   // DEVELOPMENT ONLY: permanently deletes every event / competition except --keep (dry run unless --apply)
            if (env != "dev") return Fail("cleanup-test-data is development-only");
            return await Cleanup.RunAsync(db, a.Get("keep") ?? throw new ArgumentException("--keep <competition id> is required"), a.Has("apply"));
        case "reset":   // DEVELOPMENT ONLY: empties the GALLERY_ tables (rows, not objects) so a test run can be followed by a clean re-import
            if (env != "dev" || !a.Has("confirm-reset-dev-data")) return Fail("reset is development-only and needs --confirm-reset-dev-data");
            foreach (var t in SLIC.Galleries.Api.Data.Oracle.OracleMap.DependencyOrder.Reverse())
            {
                await using var c = db.CreateCommand(); c.CommandText = "DELETE FROM " + SLIC.Galleries.Api.Data.Oracle.OracleMap.Of(t).Table;
                Console.WriteLine($"deleted {await c.ExecuteNonQueryAsync(),6} rows from {SLIC.Galleries.Api.Data.Oracle.OracleMap.Of(t).Table}");
            }
            return 0;
        default: return Fail("Unknown command. Use info | ddl | migrate | validate");
    }
}
catch (OracleException e) { return Fail($"ORA-{e.Number}: {e.Message.Split('\n')[0]}"); }
catch (Exception e) when (a.Command == "import-managers" && e is InvalidOperationException or ArgumentException or IOException or SLIC.Galleries.Api.Helpers.ApiException)
{ return Fail(e.Message); }

static int Fail(string m) { Console.Error.WriteLine("ERROR: " + m); return 1; }
