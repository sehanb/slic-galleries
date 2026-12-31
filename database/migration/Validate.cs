using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Oracle.ManagedDataAccess.Client;
using SLIC.Galleries.Api.Data;
using SLIC.Galleries.Api.Data.Oracle;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Migration;

/* Reconciliation JSON ↔ Oracle (read-only on both sides). For every table: counts, identifiers on each side, and a semantic
   comparison of every row (each row serialised by the application's own model; property order and whitespace do not matter).
   The one accepted equivalence: Oracle stores '' as NULL, so an empty optional text equals NULL (counted, not hidden).
   Then business totals (photographs per status, winners, sliders, roles, history) and every image reference on disk.
   Writes database/reports/validation-<UTC time>.md: identifiers and counts only — no personal data. */
static class Validate
{
    public static async Task<int> RunAsync(OracleConnection db, string dataDir, string imagesRoot, string reportDir)
    {
        var md = new StringBuilder(); var problems = 0;
        void L(string s = "") { md.AppendLine(s); Console.WriteLine(s); }
        L($"# Migration validation — {DateTime.UtcNow:yyyy-MM-dd HH:mm} UTC"); L();
        L("| Table | JSON | Oracle | Missing in Oracle | Only in Oracle | Different | ''→NULL |"); L("|---|---:|---:|---:|---:|---:|---:|");
        var oracle = new Dictionary<Type, List<object>>(); var details = new List<string>();
        foreach (var t in OracleMap.DependencyOrder)
        {
            var m = OracleMap.Of(t);
            var src = Source.Load(dataDir, m).Cast<object>().ToDictionary(r => Source.KeyOf(m, r));
            var dst = await ReadAllAsync(db, m); oracle[t] = dst;
            var dmap = dst.ToDictionary(r => Source.KeyOf(m, r));
            int missing = 0, extra = dmap.Keys.Count(k => !src.ContainsKey(k)), diff = 0, empty = 0;
            foreach (var (k, s) in src)
            {
                if (!dmap.TryGetValue(k, out var d)) { missing++; details.Add($"{m.Table} {k}: missing in Oracle"); continue; }
                var (same, emptyNulls, where) = Same(m, s, d); empty += emptyNulls;
                if (!same) { diff++; details.Add($"{m.Table} {k}: differs at {where}"); }
            }
            problems += missing + diff;
            L($"| {m.Table} | {src.Count} | {dst.Count} | {missing} | {extra} | {diff} | {empty} |");
        }
        if (details.Count > 0) { L(); L("## Row differences"); foreach (var d in details.Take(200)) L("- " + d); }

        // business totals from the Oracle side
        L(); L("## Business totals (Oracle)");
        var subs = oracle[typeof(EventSubmission)].Concat(oracle[typeof(InternalSubmission)]).Concat(oracle[typeof(OpenSubmission)]).Cast<Submission>().ToList();
        var comps = oracle[typeof(Competition)].Cast<Competition>().ToList(); var events = oracle[typeof(GalleryEvent)].Cast<GalleryEvent>().ToList();
        var web = oracle[typeof(WebsiteContent)].Cast<WebsiteContent>().ToList();
        L($"- events {events.Count} (published {events.Count(e => e.IsPublished)}), competitions {comps.Count} (open {comps.Count(c => c.Kind == SubmissionKind.Open)}, internal {comps.Count(c => c.Kind == SubmissionKind.Internal)}, published {comps.Count(c => c.IsPublished)})");
        L($"- employees {oracle[typeof(Employee)].Count}, branches {oracle[typeof(RegionBranch)].Count} in {oracle[typeof(RegionBranch)].Cast<RegionBranch>().Select(b => b.RegionName).Where(x => !string.IsNullOrEmpty(x)).Distinct().Count()} regions, departments {oracle[typeof(Department)].Count}");
        L($"- submissions {subs.Count}: photographs pending {subs.Sum(s => s.PendingImagesJson.Count)}, approved {subs.Sum(s => s.ApprovedImagesJson.Count)}, rejected {subs.Sum(s => s.RejectedImagesJson.Count)}");
        L($"- winners {comps.Sum(c => c.WinnersJson.Count)}; slider images {string.Join(", ", web.Select(w => $"{w.PageKey} {w.SliderImagesJson.Count}"))}");
        L($"- administrators {string.Join(", ", oracle[typeof(AdminUser)].Cast<AdminUser>().GroupBy(a => a.Role ?? "-").Select(g => $"{g.Key} {g.Count()}"))}; review history {oracle[typeof(ReviewHistory)].Count}; audit {oracle[typeof(AdminAudit)].Count}");

        // image references
        L(); L("## Image references");
        var imgIssues = new List<string>(); var checkedN = 0;
        bool Has(string rel) { checkedN++; return rel.StartsWith("images/") && File.Exists(Path.Combine(imagesRoot, rel["images/".Length..])); }
        var records = events.Cast<GalleryRecord>().Concat(comps).ToDictionary(r => (r.Kind, r.Id));
        foreach (var s in subs)
        {
            var kind = s switch { EventSubmission => SubmissionKind.Event, OpenSubmission => SubmissionKind.Open, _ => SubmissionKind.Internal };
            if (!records.TryGetValue((kind, s.ParentId), out var r)) { imgIssues.Add($"submission {s.SubmissionId}: parent {s.ParentId} not found"); continue; }
            foreach (var st in Enum.GetValues<PhotoStatus>())
                foreach (var i in s.Images(st))
                    if (!Has(r.FolderOf(st) + "/" + i.FileName)) imgIssues.Add($"{r.Id} submission {s.SubmissionId}: {st.Folder()}/{i.FileName} missing");
        }
        foreach (var c in comps)
            foreach (var w in c.WinnersJson)
                if (!subs.Any(s => s.SubmissionId == w.SubmissionId && s.ApprovedImagesJson.Any(i => i.FileName == w.FileName)))
                    imgIssues.Add($"{c.Id} winner {w.SubmissionId}/{w.FileName}: not an approved photograph");
        foreach (var r in records.Values)
            foreach (var p in new[] { r.CoverImagePath, r.BannerImagePath }.Where(p => !string.IsNullOrEmpty(p)))
                if (!Has(p!)) imgIssues.Add($"{r.Id}: cover/banner {p} missing");
        foreach (var w in web)
            foreach (var x in w.SliderImagesJson)
            {
                var r = records.Values.FirstOrDefault(v => v.Kind.SourceType() == x.SourceType && v.Id == x.SourceId);
                if (r == null || !Has(r.ApprovedFolderPath + "/" + x.FileName)) imgIssues.Add($"{w.PageKey} slider {x.SourceType}/{x.SourceId}/{x.FileName}: not an approved file");
            }
        L($"- {checkedN} references checked, {imgIssues.Count} problem(s)");
        foreach (var i in imgIssues.Take(200)) L("  - " + i);

        L(); L(problems == 0 ? "**Result: every JSON row is in Oracle with equal content.**" : $"**Result: {problems} row problem(s) — see above.**");
        if (imgIssues.Count > 0) L($"Image references: {imgIssues.Count} problem(s) were already present in the source data (reported, not changed).");
        Directory.CreateDirectory(reportDir);
        var file = Path.Combine(reportDir, $"validation-{DateTime.UtcNow:yyyyMMdd-HHmm}.md");
        await File.WriteAllTextAsync(file, md.ToString());
        Console.WriteLine($"\nReport: {file}");
        return problems == 0 ? 0 : 2;
    }

    public static async Task<List<object>> ReadAllAsync(OracleConnection db, OracleMap m)
    {
        var list = new List<object>();
        await using var c = db.CreateCommand();
        c.CommandText = $"SELECT {m.ColumnList} FROM {m.Table}"; c.InitialLOBFetchSize = -1;
        await using var r = await c.ExecuteReaderAsync();
        while (await r.ReadAsync()) list.Add(m.Read(r));
        return list;
    }

    /// <summary>Semantic equality of two rows of one table (as the application would serialise them).</summary>
    private static (bool same, int emptyAsNull, string where) Same(OracleMap m, object a, object b)
    {
        var x = JsonSerializer.SerializeToNode(a, m.RowType, GalleryTables.Options)!.AsObject();
        var y = JsonSerializer.SerializeToNode(b, m.RowType, GalleryTables.Options)!.AsObject();
        var empty = 0;
        foreach (var c in m.Columns)
        {
            JsonNode? u = x[c.Name], v = y[c.Name];
            if (c.Kind == OracleMap.Kind.Text && c.Nullable && u is JsonValue uv && uv.TryGetValue<string>(out var us) && us.Length == 0 && v == null) { empty++; continue; }
            if (!JsonNode.DeepEquals(u, v)) return (false, empty, c.Name);
        }
        return (true, empty, "");
    }
}
