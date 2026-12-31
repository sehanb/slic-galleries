using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using SLIC.Galleries.Api.Configuration;
using SLIC.Galleries.Api.Data.Oracle;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;
using SLIC.Galleries.Api.Services;

namespace SLIC.Galleries.Migration;

/// <summary>Operator-run, development-only manager assignment import. Review the dry run before using --apply.</summary>
static class ManagerImport
{
    private static readonly JsonSerializerOptions Json = new() { WriteIndented = true };
    private sealed record Change(string Id, string? Code, string Name, string? Region, bool WorkbookBranch,
        string? OldBm, string? NewBm, string? OldRm, string? NewRm)
    {
        public bool Changed => OldBm != NewBm || OldRm != NewRm;
    }
    private sealed record Conflict(string Code, string? SourceBm, string? ApprovedBm, string? SourceRm, string? ApprovedRm);
    private sealed record Plan(string Target, string Source, string Hash, int SourceBranches, int AssignedBm, int VacantBm, int SourceRm,
        SortedDictionary<string, string> RegionEpfs, List<Change> Branches, string[] UnmatchedBranches, string[] UnmatchedRegions,
        string[] RegionDifferences, List<Conflict> SourceConflicts, string[] MissingEmployees, string[] ExistingEmployees, string[] InactiveEmployees);
    private sealed record Lookup(string Status, string? Reason, Employee? Employee);

    public static async Task<int> RunAsync(IConfiguration cfg, Args args)
    {
        if ((args.Get("env") ?? "dev") != "dev") throw new InvalidOperationException("Manager imports are development-only.");
        var workbookPath = args.Get("source") ?? throw new ArgumentException("--source <workbook.xlsx> is required");
        var output = Path.GetFullPath(args.Get("out") ?? throw new ArgumentException("--out <report folder> is required"));
        if (!string.IsNullOrEmpty(cfg["BranchDirectory:SampleFile"])) throw new InvalidOperationException("Disable sample branch data for the manager import.");
        Directory.CreateDirectory(output);
        var workbook = ManagerWorkbook.Read(workbookPath);
        var hash = Convert.ToHexString(SHA256.HashData(await File.ReadAllBytesAsync(workbookPath)));
        using var logs = LoggerFactory.Create(b => b.AddSimpleConsole().SetMinimumLevel(LogLevel.Warning));
        var options = Options.Create(cfg.GetSection("EmployeeAuthentication").Get<EmployeeAuthOptions>() ?? new());
        var factory = new OracleConnectionFactory(Options.Create(new ApplicationSettings { Mode = ApplicationSettings.Development }), cfg, logs.CreateLogger<OracleConnectionFactory>());
        // BEEGEN/SLIC_MARKETING is the development database identified in database/README.md.
        // The connection factory additionally rejects the configured production identity, if present.
        await using (var connection = await factory.OpenAsync())
        {
            var who = await Db.WhoAsync(connection);
            if (!who.Database.Equals("BEEGEN", StringComparison.OrdinalIgnoreCase) ||
                !who.Service.Equals("BEEGEN", StringComparison.OrdinalIgnoreCase) ||
                !who.Schema.Equals("SLIC_MARKETING", StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("Target is not the documented development database (BEEGEN/SLIC_MARKETING).");
        }
        var env = Host.CreateApplicationBuilder(new HostApplicationBuilderSettings { DisableDefaults = true, EnvironmentName = Environments.Development }).Environment;
        var db = new OracleGalleryData(factory, logs.CreateLogger<OracleGalleryData>());
        var store = new OracleEmployeeStore(factory, logs.CreateLogger<OracleEmployeeStore>(), db);
        var source = new OracleBranchDirectory(factory, cfg, env, logs.CreateLogger<OracleBranchDirectory>());
        var current = (await db.BranchesAsync()).Where(b => b.IsActive).ToList();
        var employees = (await db.EmployeesAsync()).ToDictionary(e => e.EpfNo, StringComparer.OrdinalIgnoreCase);
        var previousSetting = (await db.SettingsAsync()).FirstOrDefault(s => s.SettingKey == ManagerAssignments.SettingKey);
        var previous = ManagerAssignments.Read(await db.SettingsAsync());
        var (plan, approved) = BuildPlan(factory.Identity ?? "BEEGEN", Path.GetFileName(workbookPath), hash, workbook, current, employees, await source.FetchAsync());
        var planPath = Path.Combine(output, "dry-run.json");
        var serialized = JsonSerializer.Serialize(plan, Json);
        if (!args.Has("apply"))
        {
            if (File.Exists(planPath)) throw new InvalidOperationException("Choose a new report folder for a new dry run.");
            await File.WriteAllTextAsync(planPath, serialized);
            await File.WriteAllTextAsync(Path.Combine(output, "dry-run.md"), Report(plan));
            Console.WriteLine($"Dry run: {plan.SourceBranches} source branches, {plan.AssignedBm} assigned BMs, {plan.VacantBm} vacancies, {plan.SourceRm} RMs.");
            Console.WriteLine($"Matched workbook branches: {plan.Branches.Count(b => b.WorkbookBranch)}; regional assignments: {plan.Branches.Count(b => b.NewRm != null)}; changes: {plan.Branches.Count(b => b.Changed)}; missing employees: {plan.MissingEmployees.Length}.");
            Console.WriteLine($"Unmatched branches: {plan.UnmatchedBranches.Length}; unmatched regions: {plan.UnmatchedRegions.Length}; corporate source discrepancies: {plan.SourceConflicts.Count}.");
            Console.WriteLine("Report: " + Path.Combine(output, "dry-run.md"));
            return 0;
        }
        if (!File.Exists(planPath) || !string.Equals(await File.ReadAllTextAsync(planPath), serialized, StringComparison.Ordinal))
            throw new InvalidOperationException("The reviewed dry run is missing or the workbook/directory has changed. Create a new dry run before applying.");

        // Back up every branch in scope and the existing records for the distinct manager EPFs, including the previous override.
        var ids = plan.Branches.Select(b => b.Id).ToHashSet(StringComparer.Ordinal);
        var backup = Path.Combine(output, "backup-" + DateTime.UtcNow.ToString("yyyyMMdd-HHmmss-fff") + ".json");
        await WriteJson(backup, new { target = plan.Target, source = plan.Source, branches = current.Where(b => ids.Contains(b.BranchId)).ToList(),
            employees = plan.ExistingEmployees.Select(e => employees[e]).ToList(), initiallyMissing = plan.MissingEmployees, previousSetting });
        Console.WriteLine("Backup: " + backup);

        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(Math.Max(5, options.Value.RequestTimeoutSeconds)) };
        var details = new EmployeeDetailsService(http, options, store, logs.CreateLogger<EmployeeDetailsService>());
        var sync = new EmployeeSyncService(details, store, logs.CreateLogger<EmployeeSyncService>());
        var progressPath = Path.Combine(output, "lookup-progress.json");
        var lookups = File.Exists(progressPath)
            ? JsonSerializer.Deserialize<Dictionary<string, Lookup>>(await File.ReadAllTextAsync(progressPath), Json) ?? new()
            : new Dictionary<string, Lookup>(StringComparer.OrdinalIgnoreCase);
        if (previous.SourceHash == hash)
        {
            foreach (var epf in plan.MissingEmployees)
                if (!lookups.ContainsKey(epf) && previous.EmployeeFailures.TryGetValue(epf, out var failure))
                    lookups[epf] = new(failure.Status, failure.Reason, null);
        }
        if (args.Has("retry-failures"))
            foreach (var epf in lookups.Where(x => x.Value.Employee == null).Select(x => x.Key).ToList()) lookups.Remove(epf);
        var pending = plan.MissingEmployees.Where(epf => !lookups.ContainsKey(epf)).ToArray();
        var checkedCount = 0;
        foreach (var batch in pending.Chunk(Math.Clamp(options.Value.EmployeeDetailsMaxConcurrentRequests, 1, 5)))
        {
            var results = await Task.WhenAll(batch.Select(async epf =>
            {
                var result = await sync.ResolveAsync(epf);
                return (epf, lookup: result.Employee != null && string.IsNullOrWhiteSpace(result.Name)
                    ? new Lookup("not_found", "The verified response contained no employee name.", null)
                    : new Lookup(result.Status, result.Reason, result.Employee));
            }));
            foreach (var result in results) lookups[result.epf] = result.lookup;
            await WriteJson(progressPath, lookups);
            checkedCount += batch.Length;
            Console.WriteLine($"Employee lookups completed: {checkedCount}/{pending.Length}");
        }
        approved.EmployeeFailures = plan.MissingEmployees.Where(e => lookups[e].Employee == null)
            .ToDictionary(e => e, e => new ManagerAssignments.Failure(lookups[e].Status, lookups[e].Reason));
        foreach (var epf in plan.InactiveEmployees)
            approved.EmployeeFailures[epf] = new("inactive", "Existing employee record is inactive; retained for administrative review.");
        approved.ImportedAt = AuditService.UtcNow();

        var counts = await db.WriteAsync(async writer =>
        {
            var updated = 0;
            var registered = 0;
            var concurrentExisting = 0;
            // Check the reviewed directory snapshot inside the transaction. Conditional updates affect only manager columns.
            var latest = (await writer.BranchesAsync()).ToDictionary(b => b.BranchId, StringComparer.Ordinal);
            foreach (var b in plan.Branches)
            {
                if (!latest.TryGetValue(b.Id, out var row) || !row.IsActive || row.BranchCode != b.Code ||
                    row.BranchName != b.Name || row.RegionName != b.Region || row.BranchManager != b.OldBm || row.RegionalManager != b.OldRm)
                    throw new InvalidOperationException("A reviewed branch changed before update: " + b.Id);
                if (!b.Changed) continue;
                if (!await writer.SetBranchManagersAsync(row, b.NewBm, b.NewRm, Clock.Now()))
                    throw new InvalidOperationException("A branch was modified concurrently: " + b.Id);
                updated++;
            }
            foreach (var epf in plan.MissingEmployees)
            {
                var lookup = lookups[epf];
                if (lookup.Employee == null) continue;
                if (await writer.InsertEmployeeIfMissingAsync(lookup.Employee)) registered++;
                else concurrentExisting++;
            }
            await writer.SaveSettingAsync(new GallerySetting { SettingKey = ManagerAssignments.SettingKey, SettingValue = JsonSerializer.Serialize(approved), UpdatedAt = Clock.Now() });
            await writer.AddAuditAsync(AuditService.Entry(null, AuditModules.Branches, "IMPORT_MANAGER_ASSIGNMENTS", null, "Imported the approved manager workbook into the development directory", new JsonObject
            {
                ["branches_updated"] = updated, ["employees_registered"] = registered, ["failed_lookups"] = plan.MissingEmployees.Count(e => lookups[e].Employee == null),
                ["source_discrepancies"] = plan.SourceConflicts.Count
            }));
            return (updated, registered, concurrentExisting);
        });

        var after = (await db.BranchesAsync()).ToDictionary(b => b.BranchId);
        foreach (var b in plan.Branches)
        {
            var row = after[b.Id];
            if (row.BranchManager != b.NewBm || row.RegionalManager != b.NewRm || row.BranchName != b.Name || row.RegionName != b.Region || row.BranchCode != b.Code)
                throw new InvalidOperationException("Post-import branch verification failed: " + b.Id);
        }
        var managerService = new BranchSyncService(db, source, sync, store, options, logs.CreateLogger<BranchSyncService>());
        var participation = new Dictionary<string, (int Total, int Ready)>();
        foreach (var kind in new[] { "bms", "rms", "brms" })
        {
            var result = JsonSerializer.SerializeToNode(await managerService.ManagersAsync(kind))!;
            var members = result["managers"]!.AsArray();
            var epfs = members.Select(m => m!["epf_no"]!.ToString()).ToArray();
            if (epfs.Distinct(StringComparer.OrdinalIgnoreCase).Count() != epfs.Length) throw new InvalidOperationException("Duplicate participation EPF: " + kind);
            participation[kind] = (members.Count, result["ready"]!.GetValue<int>());
        }
        var failures = plan.MissingEmployees.Where(e => lookups[e].Employee == null).ToArray();
        var final = new StringBuilder(Report(plan));
        final.AppendLine("\n## Applied and verified\n");
        final.AppendLine($"- Branch records updated: {counts.updated}");
        final.AppendLine($"- Regional manager assignments verified: {plan.Branches.Count(b => b.NewRm != null)}");
        final.AppendLine($"- Existing employees reused: {plan.ExistingEmployees.Length + counts.concurrentExisting}");
        final.AppendLine($"- New employees registered: {counts.registered}");
        final.AppendLine($"- Failed employee lookups: {failures.Length}");
        final.AppendLine("- Approved assignments persisted in GALLERY_SETTINGS.");
        final.AppendLine("- No new branches or admin roles created.");
        final.AppendLine("\n| Participation option | Unique managers | Ready to participate |\n|---|---:|---:|");
        foreach (var (kind, value) in participation) final.AppendLine($"| {kind} | {value.Total} | {value.Ready} |");
        final.AppendLine("\n### Employees requiring review\n");
        if (approved.EmployeeFailures.Count == 0) final.AppendLine("None.");
        foreach (var (epf, failure) in approved.EmployeeFailures.OrderBy(x => x.Key))
            final.AppendLine($"- {epf}: {failure.Status} — {failure.Reason}");
        await File.WriteAllTextAsync(Path.Combine(output, "final-report.md"), final.ToString());
        Console.WriteLine($"Applied: {counts.updated} branches, {counts.registered} new employees, {plan.ExistingEmployees.Length + counts.concurrentExisting} reused, {failures.Length} failed lookups.");
        foreach (var (kind, value) in participation) Console.WriteLine($"{kind}: {value.Total} unique, {value.Ready} ready");
        Console.WriteLine("Final report: " + Path.Combine(output, "final-report.md"));
        return 0;
    }

    private static (Plan, ManagerAssignments) BuildPlan(string target, string name, string hash, ManagerWorkbook.Data workbook,
        List<RegionBranch> current, Dictionary<string, Employee> employees, List<OracleBranchDirectory.Row> corporate)
    {
        var sourceBranches = workbook.Branches.ToDictionary(b => b.Code);
        var activeCodes = current.Where(b => !string.IsNullOrWhiteSpace(b.BranchCode)).GroupBy(b => ManagerAssignments.Code(b.BranchCode)).ToDictionary(g => g.Key, g => g.ToList());
        var activeRegions = current.Where(b => !string.IsNullOrWhiteSpace(b.RegionName)).Select(b => ManagerAssignments.Region(b.RegionName)).ToHashSet();
        var approved = new ManagerAssignments { SourceName = name, SourceHash = hash };
        var unmatchedBranches = new List<string>();
        var differences = new List<string>();
        foreach (var b in workbook.Branches)
        {
            if (!activeCodes.TryGetValue(b.Code, out var matches) || matches.Count != 1)
            {
                unmatchedBranches.Add($"{b.Code} — {b.Name}: {(matches == null ? "not found" : "duplicate existing code")}");
                continue;
            }
            approved.BranchManagers[b.Code] = b.Epf;
            var row = matches[0];
            if (ManagerAssignments.Region(b.Region) != ManagerAssignments.Region(row.RegionName))
                differences.Add($"{b.Code} — workbook {b.Region}, existing {row.RegionName}");
        }
        var unmatchedRegions = new List<string>();
        foreach (var r in workbook.Regions)
        {
            if (!activeRegions.Contains(r.Region)) unmatchedRegions.Add(r.Designation);
            else approved.RegionalManagers[r.Region] = r.Epf;
        }
        unmatchedRegions.AddRange(activeRegions.Where(r => !approved.RegionalManagers.ContainsKey(r)).Select(r => "Existing region: " + r));
        var changes = current.Where(b => approved.BranchManagers.ContainsKey(ManagerAssignments.Code(b.BranchCode)) || approved.RegionalManagers.ContainsKey(ManagerAssignments.Region(b.RegionName)))
            .Select(b =>
            {
                var (bm, rm) = approved.Effective(b.BranchCode, b.RegionName, b.BranchManager, b.RegionalManager);
                return new Change(b.BranchId, b.BranchCode, b.BranchName, b.RegionName, approved.BranchManagers.ContainsKey(ManagerAssignments.Code(b.BranchCode)), b.BranchManager, bm, b.RegionalManager, rm);
            }).OrderBy(b => b.Id).ToList();
        var conflicts = corporate.Select(r => r with { BranchManager = ManagerAssignments.Epf(r.BranchManager), RegionalManager = ManagerAssignments.Epf(r.RegionalManager) })
            .Select(r => (Raw: r, Effective: approved.Apply(r))).Where(x => x.Raw.BranchManager != x.Effective.BranchManager || x.Raw.RegionalManager != x.Effective.RegionalManager)
            .Select(x => new Conflict(x.Raw.BranchCode, x.Raw.BranchManager, x.Effective.BranchManager, x.Raw.RegionalManager, x.Effective.RegionalManager))
            .Distinct().OrderBy(x => x.Code).ThenBy(x => x.SourceBm).ThenBy(x => x.SourceRm).ToList();
        var epfs = workbook.Branches.Select(b => b.Epf).OfType<string>().Concat(workbook.Regions.Select(r => r.Epf)).Distinct(StringComparer.OrdinalIgnoreCase).OrderBy(e => e).ToArray();
        return (new Plan(target, name, hash, workbook.Branches.Count, workbook.Branches.Count(b => b.Epf != null),
            workbook.Branches.Count(b => b.Epf == null), workbook.Regions.Count, new(approved.RegionalManagers), changes,
            unmatchedBranches.OrderBy(x => x).ToArray(), unmatchedRegions.OrderBy(x => x).ToArray(), differences.OrderBy(x => x).ToArray(), conflicts,
            epfs.Where(e => !employees.ContainsKey(e)).ToArray(), epfs.Where(employees.ContainsKey).ToArray(),
            epfs.Where(e => employees.TryGetValue(e, out var employee) && employee.EmployeeStatus != "ACTIVE").ToArray()), approved);
    }

    private static async Task WriteJson<T>(string path, T value)
    {
        var temp = path + ".tmp";
        await File.WriteAllTextAsync(temp, JsonSerializer.Serialize(value, Json));
        File.Move(temp, path, true);
    }

    private static string Report(Plan plan)
    {
        var s = new StringBuilder("# November 2026 manager assignment import\n\n");
        s.AppendLine($"Development target: {plan.Target}. Source: {plan.Source}.\n");
        s.AppendLine($"- Source branches: {plan.SourceBranches}\n- Assigned Branch Managers: {plan.AssignedBm}\n- Vacant positions: {plan.VacantBm}\n- Regional Managers: {plan.SourceRm}");
        s.AppendLine($"- Matched workbook branches: {plan.Branches.Count(b => b.WorkbookBranch)}\n- Existing branches with regional manager assignments: {plan.Branches.Count(b => b.NewRm != null)}");
        s.AppendLine($"- Branch records requiring manager changes: {plan.Branches.Count(b => b.Changed)}\n- Existing employees: {plan.ExistingEmployees.Length}\n- Missing employees: {plan.MissingEmployees.Length}");
        s.AppendLine($"- Existing inactive employees: {plan.InactiveEmployees.Length}\n- Corporate source discrepancies: {plan.SourceConflicts.Count}");
        void List(string title, string[] values)
        {
            s.AppendLine($"\n## {title}\n");
            if (values.Length == 0) s.AppendLine("None.");
            else foreach (var value in values) s.AppendLine("- " + value);
        }
        List("Unmatched branches", plan.UnmatchedBranches);
        List("Unmatched regions", plan.UnmatchedRegions);
        List("Workbook and existing region differences", plan.RegionDifferences);
        List("Missing employee EPFs", plan.MissingEmployees);
        List("Existing inactive employee EPFs", plan.InactiveEmployees);
        s.AppendLine("\n## Regional Manager mapping\n\n| Region | EPF |\n|---|---|");
        foreach (var (region, epf) in plan.RegionEpfs) s.AppendLine($"| {region} | {epf} |");
        s.AppendLine("\n## Branch assignments\n\n| Code | Branch | Region | Existing BM | New BM | Existing RM | New RM | Workbook branch |\n|---|---|---|---|---|---|---|---|");
        foreach (var b in plan.Branches) s.AppendLine($"| {b.Code} | {b.Name} | {b.Region} | {b.OldBm ?? "—"} | {b.NewBm ?? "Vacant"} | {b.OldRm ?? "—"} | {b.NewRm ?? "—"} | {(b.WorkbookBranch ? "Yes" : "Region only")} |");
        s.AppendLine("\n## Corporate source discrepancies\n\n| Code | Source BM | Approved BM | Source RM | Approved RM |\n|---|---|---|---|---|");
        foreach (var c in plan.SourceConflicts) s.AppendLine($"| {c.Code} | {c.SourceBm ?? "—"} | {c.ApprovedBm ?? "Vacant"} | {c.SourceRm ?? "—"} | {c.ApprovedRm ?? "—"} |");
        return s.ToString();
    }
}
