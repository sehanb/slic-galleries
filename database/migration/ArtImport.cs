using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Oracle.ManagedDataAccess.Client;
using SLIC.Galleries.Api.Data.Oracle;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;
using SLIC.Galleries.Api.Services;

namespace SLIC.Galleries.Migration;

/* One-time historical import: the Children's Day Road Safety Art Gallery 2026 (legacy folder images/art_competition_2026 with
   art_competition_2026.json) → one OPEN competition in GALLERY_COMPETITIONS + one approved GALLERY_OPEN_SUBMISSIONS row per
   artwork, photographs in images/open-competitions/<slug>/approved named <submission_id>_001.jpg (+ -t.jpg thumbnail).

   dotnet run -- import-art --source <legacy folder>                      dry run: validate + report, nothing changed
   dotnet run -- import-art --source <folder> --apply --backup <folder>    back up, create, copy, insert, verify
                            [--remove-source]                             after a verified import: delete the legacy folder
                                                                          (only when the backup's checksums verify)
   Re-runnable: the competition is created once; each artwork carries participant_details_json.import_ref
   ("art_competition_2026/<age>/<no>") and is never imported twice. Artwork bytes are copied unchanged (no re-encoding);
   winner flags are NOT imported (kept in the backup copy of the JSON). Reports never contain participant names. */
static class ArtImport
{
    const string Id = "childrens-day-road-safety-art-gallery-2026";
    const string Name = "Children's Day Road Safety Art Gallery 2026";
    const string Description = "Celebrating the creativity of young artists across Sri Lanka while promoting road safety awareness through art.";
    const string RefPrefix = "art_competition_2026/";
    static readonly (string id, string name, int min, int max, string[] src)[] Groups =
    {
        ("a1", "Ages 3–5", 3, 5, new[] { "03-05", "3-5" }), ("a2", "Ages 6–10", 6, 10, new[] { "06-10", "6-10" }), ("a3", "Ages 11–15", 11, 15, new[] { "11-15" })
    };
    const long MaxBytes = 800 * 1024; const int MaxSide = 2048;

    sealed record Src(int No, string? Name, string AgeRaw, string? Group, string? Image, string? Thumb, bool Winner);
    sealed class Item
    {
        public required Src S; public string Ref = ""; public string? File, ThumbFile; public long Bytes; public int W, H; public string Sha = "";
        public bool Exif, Gps; public List<string> Problems = new();
    }

    public static async Task<int> RunAsync(OracleConnection db, string repo, string source, bool apply, string? backup, bool removeSource)
    {
        source = Path.GetFullPath(source);
        var json = Path.Combine(source, "art_competition_2026.json");
        if (!File.Exists(json)) { Console.Error.WriteLine($"ERROR: {json} not found"); return 1; }
        var imagesRoot = Path.Combine(repo, "images");
        var root = $"images/open-competitions/{Id}";
        var stamp = DateTime.Now.ToString("yyyyMMdd-HHmm");

        // A–C: scan and validate every source record
        var raw = JsonNode.Parse(await File.ReadAllTextAsync(json))!.AsArray();
        var items = new List<Item>();
        foreach (var n in raw.OfType<JsonObject>())
        {
            var age = n["ageCategory"]?.ToString()?.Trim() ?? "";
            var s = new Src(n["no"]?.GetValue<int>() ?? 0, n["name"]?.ToString(), age, Groups.FirstOrDefault(g => g.src.Contains(age)).id,
                n["image"]?.ToString(), n["thumbnail"]?.ToString(), n["isWinner"]?.GetValue<bool>() ?? false);
            var it = new Item { S = s, Ref = $"{RefPrefix}{age}/{s.No}" };
            if (string.IsNullOrWhiteSpace(s.Name)) it.Problems.Add("no participant name");
            if (s.Group == null) it.Problems.Add($"unknown age category '{age}'");
            if (s.No <= 0) it.Problems.Add("no source number");
            it.File = Local(source, s.Image); it.ThumbFile = Local(source, s.Thumb);
            if (s.Image == null) it.Problems.Add("no image in the source record");
            else if (it.File == null || !File.Exists(it.File)) it.Problems.Add("image file missing");
            else
            {
                var b = await File.ReadAllBytesAsync(it.File);
                var info = ImageProbe.Read(b);
                if (info is not { Extension: "jpg" }) it.Problems.Add("image is not a readable JPEG");
                else { it.W = info.Width; it.H = info.Height; }
                it.Bytes = b.Length; it.Sha = Convert.ToHexString(SHA256.HashData(b)); (it.Exif, it.Gps) = Files.ExifOf(b);
            }
            if (it.ThumbFile != null && !File.Exists(it.ThumbFile)) it.ThumbFile = null;
            if (it.ThumbFile != null && ImageProbe.Read(await File.ReadAllBytesAsync(it.ThumbFile)) is not { Extension: "jpg" }) it.ThumbFile = null;
            items.Add(it);
        }
        foreach (var g in items.GroupBy(i => i.Ref).Where(g => g.Count() > 1)) foreach (var i in g) i.Problems.Add("duplicate source identifier (age group + no)");
        foreach (var g in items.Where(i => i.File != null).GroupBy(i => Path.GetFullPath(i.File!).ToLowerInvariant()).Where(g => g.Count() > 1)) foreach (var i in g) i.Problems.Add("image file referenced by more than one record");
        var referenced = items.Where(i => i.File != null).Select(i => Path.GetFullPath(i.File!).ToLowerInvariant()).ToHashSet();
        var unreferenced = Directory.EnumerateFiles(source, "*", SearchOption.AllDirectories)
            .Where(f => !f.Contains(Path.DirectorySeparatorChar + "thumbnails" + Path.DirectorySeparatorChar) && !f.EndsWith(".json"))
            .Where(f => !referenced.Contains(Path.GetFullPath(f).ToLowerInvariant())).Select(f => Path.GetRelativePath(source, f)).ToList();
        var sameContent = items.Where(i => i.Sha != "").GroupBy(i => i.Sha).Where(g => g.Count() > 1).ToList();

        // what Oracle already holds
        var comp = await Read<Competition>(db, "competition_id = :id", Id);
        var subs = await Read<OpenSubmission>(db, "competition_id = :id", Id);
        var done = subs.Select(x => x.ParticipantDetailsJson["import_ref"]?.ToString()).Where(x => x != null).ToHashSet();
        var good = items.Where(i => i.Problems.Count == 0).ToList();
        var todo = good.Where(i => !done.Contains(i.Ref)).ToList();
        var blockers = good.Where(i => i.Gps).ToList();

        var report = new StringBuilder();
        report.AppendLine($"# Art gallery import — {(apply ? "apply" : "dry run")} {stamp}\n");
        report.AppendLine($"Source: `{Path.GetFileName(source)}` ({items.Count} records). Target competition `{Id}` — {(comp.Count == 0 ? "will be created" : "exists (" + comp[0].PublishStatus + ")")}; {subs.Count} submissions already in Oracle, {done.Count} from this import.\n");
        report.AppendLine("Participant names are deliberately not listed in this report; records are identified as `age group / source no`.\n");
        report.AppendLine("| Age group | records | valid | already imported | to import | source bytes | > 800 KB | > 2048 px | EXIF | GPS | winners in source (not imported) |");
        report.AppendLine("|---|---|---|---|---|---|---|---|---|---|---|");
        foreach (var g in Groups)
        {
            var gi = items.Where(i => i.S.Group == g.id).ToList(); var gg = gi.Where(i => i.Problems.Count == 0).ToList();
            report.AppendLine($"| {g.name} | {gi.Count} | {gg.Count} | {gg.Count(i => done.Contains(i.Ref))} | {gg.Count(i => !done.Contains(i.Ref))} | {MB(gg.Sum(i => i.Bytes))} | {gg.Count(i => i.Bytes > MaxBytes)} | {gg.Count(i => Math.Max(i.W, i.H) > MaxSide)} | {gg.Count(i => i.Exif)} | {gg.Count(i => i.Gps)} | {gi.Count(i => i.S.Winner)} |");
        }
        report.AppendLine($"\nAge category values found: {string.Join(", ", items.GroupBy(i => i.S.AgeRaw).Select(g => $"`{g.Key}` ×{g.Count()}"))}.\n");
        report.AppendLine($"Largest artwork: {MB(good.Select(i => i.Bytes).DefaultIfEmpty().Max())}, largest side {good.Select(i => Math.Max(i.W, i.H)).DefaultIfEmpty().Max()} px. Without thumbnail in the source: {good.Count(i => i.ThumbFile == null)}.\n");
        report.AppendLine("## Skipped records\n");
        foreach (var i in items.Where(i => i.Problems.Count > 0)) report.AppendLine($"- `{i.S.AgeRaw}/{i.S.No}`: {string.Join("; ", i.Problems)}");
        if (items.All(i => i.Problems.Count == 0)) report.AppendLine("- none");
        report.AppendLine("\n## Files in the source folder not referenced by any record\n");
        foreach (var f in unreferenced) report.AppendLine($"- `{f}`"); if (unreferenced.Count == 0) report.AppendLine("- none");
        report.AppendLine("\n## Identical artwork files under different records (imported as separate entries; review in the admin workspace)\n");
        foreach (var g in sameContent) report.AppendLine($"- {string.Join(" = ", g.Select(i => $"`{i.S.AgeRaw}/{i.S.No}`"))}{(g.Select(i => i.S.Name?.Trim().ToLowerInvariant()).Distinct().Count() == 1 ? " (same name)" : " (different names)")}");
        if (sameContent.Count == 0) report.AppendLine("- none");
        report.AppendLine("\n## Over the current upload limits (800 KB / 2048 px) — imported unchanged, no lossy conversion\n");
        var over = good.Where(i => i.Bytes > MaxBytes || Math.Max(i.W, i.H) > MaxSide).ToList();
        foreach (var i in over) report.AppendLine($"- `{i.S.AgeRaw}/{i.S.No}`: {MB(i.Bytes)}, {i.W}×{i.H}"); if (over.Count == 0) report.AppendLine("- none");
        Console.WriteLine($"\nrecords {items.Count}  valid {good.Count}  skipped {items.Count - good.Count}  already imported {good.Count - todo.Count}  to import {todo.Count}  identical-content groups {sameContent.Count}  over limits {over.Count}  EXIF {good.Count(i => i.Exif)}  GPS {blockers.Count}");

        var reportDir = Path.Combine(repo, "database/reports");
        if (!apply)
        {
            var p = Path.Combine(reportDir, $"art-import-dryrun-{stamp}.md"); await File.WriteAllTextAsync(p, report.ToString());
            Console.WriteLine($"Dry run — nothing was changed. Report: {p}"); return 0;
        }
        if (blockers.Count > 0) { Console.Error.WriteLine("ERROR: artworks with GPS metadata — stopping (strip the metadata before publishing)."); return 1; }
        if (string.IsNullOrWhiteSpace(backup)) { Console.Error.WriteLine("ERROR: --backup <folder outside the application> is required with --apply"); return 1; }

        // E: back up the legacy folder (with the original JSON, winner flags included) and the current Oracle rows
        backup = Path.GetFullPath(backup);
        if ((backup + Path.DirectorySeparatorChar).StartsWith(Path.GetFullPath(repo).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) { Console.Error.WriteLine("ERROR: the backup must be outside the application folder"); return 1; }
        var srcCopy = Path.Combine(backup, "source");
        if (!Directory.Exists(srcCopy))
        {
            var sums = new StringBuilder();
            foreach (var f in Directory.EnumerateFiles(source, "*", SearchOption.AllDirectories).OrderBy(f => f, StringComparer.Ordinal))
            {
                var rel = Path.GetRelativePath(source, f); var to = Path.Combine(srcCopy, rel);
                Directory.CreateDirectory(Path.GetDirectoryName(to)!); File.Copy(f, to);
                sums.Append(Convert.ToHexString(SHA256.HashData(await File.ReadAllBytesAsync(to))).ToLowerInvariant()).Append("  ").AppendLine(rel.Replace('\\', '/'));
            }
            await File.WriteAllTextAsync(Path.Combine(backup, "SHA256SUMS"), sums.ToString());
            Console.WriteLine($"backup      {srcCopy}");
        }
        else Console.WriteLine($"backup      exists: {srcCopy}");
        if (!await VerifyBackupAsync(backup, source)) { Console.Error.WriteLine("ERROR: the backup does not match the source — stopping."); return 1; }
        await Snapshot(db, Path.Combine(backup, $"oracle-before-{stamp}"));

        // F: the competition (once)
        if (comp.Count == 0)
        {
            var now = SLIC.Galleries.Api.Helpers.Clock.Stamp();
            var c = new Competition
            {
                CompetitionId = Id, CompetitionType = "OPEN", CompetitionName = Name, Slug = Id, Description = Description, CategoryId = 6,   // Arts & Creativity
                PendingFolderPath = root + "/pending", ApprovedFolderPath = root + "/approved", RejectedFolderPath = root + "/rejected",
                PublishStatus = "DRAFT", CreatedAt = now, UpdatedAt = now,
                ParticipationSettingsJson = new JsonObject { ["online"] = false },     // closed: no new public submissions
                SubmissionSettingsJson = new JsonObject
                {
                    ["upload_mode"] = "category",
                    ["categories"] = new JsonArray(Groups.Select((g, i) => (JsonNode)new JsonObject { ["id"] = g.id, ["name"] = g.name, ["type"] = "age", ["age_min"] = g.min, ["age_max"] = g.max, ["order"] = i + 1 }).ToArray())
                },
                AppearanceSettingsJson = new JsonObject
                {
                    ["short"] = "Road Safety Art", ["year"] = 2026, ["presentation"] = "artwork",
                    ["labels"] = new JsonObject { ["entries"] = "All Artworks", ["entry_noun"] = "artworks" },
                    ["show_entries"] = true, ["show_entry_info"] = true, ["historical_import"] = true
                }
            };
            await using var tx = await db.BeginTransactionAsync();
            await Insert(db, new object[] { c });
            await Exec(db, "UPDATE GALLERY_COMPETITIONS SET row_seq = (SELECT NVL(MAX(row_seq), 0) + 1 FROM GALLERY_COMPETITIONS) WHERE competition_id = :id", ("id", Id));
            await Audit(db, "CREATE", $"Created open competition \"{Name}\" (authorised historical import of the legacy art gallery)");
            await tx.CommitAsync();
            Console.WriteLine($"created     competition {Id} (DRAFT)");
        }
        foreach (var f in new[] { "pending", "approved", "rejected" }) Directory.CreateDirectory(Path.Combine(imagesRoot, "open-competitions", Id, f));
        var approved = Path.Combine(imagesRoot, "open-competitions", Id, "approved");

        // leftovers of an interrupted run: <id>_001(.jpg|-t.jpg) files whose submission is not in Oracle (this folder is the import's own)
        var known = subs.SelectMany(s => s.ApprovedImagesJson.Select(i => i.FileName)).SelectMany(n => new[] { n, ImageStorage.Thumb(n) }).ToHashSet();
        foreach (var f in Directory.EnumerateFiles(approved).Where(f => System.Text.RegularExpressions.Regex.IsMatch(Path.GetFileName(f), @"^\d+_\d{3}(-t)?\.jpg$") && !known.Contains(Path.GetFileName(f))))
        { File.Delete(f); Console.WriteLine($"removed     leftover {Path.GetFileName(f)}"); }

        // G + H: in batches — IDs from the sequence, files copied under their final names, rows inserted; a failed batch removes its files
        var imported = 0;
        foreach (var chunk in todo.OrderBy(i => i.S.Group).ThenBy(i => i.S.No).Chunk(100))
        {
            var ids = await Ids(db, chunk.Length);
            var placed = new List<string>(); var rows = new List<object>();
            try
            {
                var now = SLIC.Galleries.Api.Helpers.Clock.Now();
                for (var k = 0; k < chunk.Length; k++)
                {
                    var it = chunk[k]; var file = $"{ids[k]}_001.jpg";
                    var to = Path.Combine(approved, file); File.Copy(it.File!, to); placed.Add(to);
                    if (it.ThumbFile != null) { var t = Path.Combine(approved, ImageStorage.Thumb(file)); File.Copy(it.ThumbFile, t); placed.Add(t); }
                    rows.Add(new OpenSubmission
                    {
                        SubmissionId = ids[k], CompetitionId = Id, ParticipantName = it.S.Name!.Trim(),
                        ParticipantDetailsJson = new JsonObject { ["import_ref"] = it.Ref, ["imported_at"] = now },
                        ApprovedImagesJson = new() { new SubmissionImage { FileName = file, CategoryId = JsonValue.Create(it.S.Group), Width = it.W, Height = it.H } },
                        UpdatedAt = now, IsAdminUpload = true
                    });
                }
                await using var tx = await db.BeginTransactionAsync();
                await Insert(db, rows.ToArray());
                await tx.CommitAsync();
                imported += chunk.Length;
                Console.WriteLine($"imported    {imported,4} / {todo.Count}");
            }
            catch (Exception e)
            {
                foreach (var f in placed) try { File.Delete(f); } catch { /* reported below */ }
                Console.Error.WriteLine($"ERROR: batch failed ({(e is OracleException o ? "ORA-" + o.Number : e.GetType().Name)}); its files were removed, {imported} rows are in Oracle — re-run to continue.");
                return 1;
            }
        }
        if (imported > 0)
        {
            await using var tx = await db.BeginTransactionAsync();
            await Audit(db, "IMPORT", $"Historical import: {imported} approved artworks added to \"{Name}\" from the legacy art gallery (winner flags not imported)");
            await tx.CommitAsync();
        }

        // I: verify every row against its source file and the destination
        subs = await Read<OpenSubmission>(db, "competition_id = :id", Id);
        var byRef = good.ToDictionary(i => i.Ref);
        var issues = new List<string>(); var perGroup = new Dictionary<string, int>(); long destBytes = 0;
        foreach (var s in subs)
        {
            var r = s.ParticipantDetailsJson["import_ref"]?.ToString();
            if (r == null || !byRef.TryGetValue(r, out var it)) continue;
            var img = s.ApprovedImagesJson.SingleOrDefault();
            if (img == null || s.PendingImagesJson.Count + s.RejectedImagesJson.Count > 0) { issues.Add($"{s.SubmissionId}: not exactly one approved artwork"); continue; }
            var path = Path.Combine(approved, img.FileName);
            if (!File.Exists(path)) { issues.Add($"{s.SubmissionId}: file missing"); continue; }
            var b = await File.ReadAllBytesAsync(path); destBytes += b.Length;
            if (Convert.ToHexString(SHA256.HashData(b)) != it.Sha) issues.Add($"{s.SubmissionId}: file differs from source {r}");
            if (img.CategoryId?.ToString() != it.S.Group) issues.Add($"{s.SubmissionId}: wrong age group");
            if (s.ParticipantName != it.S.Name!.Trim()) issues.Add($"{s.SubmissionId}: participant name differs from source {r}");
            if (it.ThumbFile != null) { var t = Path.Combine(approved, ImageStorage.Thumb(img.FileName)); if (File.Exists(t)) destBytes += new FileInfo(t).Length; else issues.Add($"{s.SubmissionId}: thumbnail missing"); }
            perGroup[it.S.Group!] = perGroup.GetValueOrDefault(it.S.Group!) + 1;
        }
        var dupRefs = subs.GroupBy(s => s.ParticipantDetailsJson["import_ref"]?.ToString()).Where(g => g.Key != null && g.Count() > 1).ToList();
        foreach (var g in dupRefs) issues.Add($"{g.Key}: imported {g.Count()}×");
        var missing = good.Where(i => !subs.Any(s => s.ParticipantDetailsJson["import_ref"]?.ToString() == i.Ref)).ToList();
        foreach (var i in missing) issues.Add($"{i.Ref}: not in Oracle");
        var files = Directory.EnumerateFiles(approved, "*.jpg").Select(Path.GetFileName).ToHashSet();
        var refd = subs.SelectMany(s => s.ApprovedImagesJson.Select(i => i.FileName)).SelectMany(n => new[] { n, ImageStorage.Thumb(n) }).ToHashSet();
        foreach (var f in files.Where(f => !refd.Contains(f!))) issues.Add($"orphan file {f}");

        report.AppendLine($"\n## Result\n\nCompetition `{Id}` (DRAFT). Imported in this run: {imported}. Verified submissions: {perGroup.Values.Sum()} " +
            $"({string.Join(", ", Groups.Select(g => $"{g.name} {perGroup.GetValueOrDefault(g.id)}"))}). Destination size (artworks + thumbnails): {MB(destBytes)}; " +
            $"source folder: {MB(Directory.EnumerateFiles(source, "*", SearchOption.AllDirectories).Sum(f => new FileInfo(f).Length))}.\n");
        report.AppendLine(issues.Count == 0 ? "Verification: every record matches its source file (SHA-256), name and age group; no duplicates, no orphan files.\n" : "Verification problems:\n\n" + string.Join("\n", issues.Select(i => "- " + i)) + "\n");
        report.AppendLine($"Backup: `{backup}` (source copy + SHA256SUMS + Oracle snapshot before the run).\n");
        Console.WriteLine(issues.Count == 0 ? $"verified    {perGroup.Values.Sum()} submissions, files identical to the source" : $"VERIFY: {issues.Count} problems (see report)");

        // J: remove the legacy folder only after a clean verification and a verified backup
        if (removeSource)
        {
            if (issues.Count > 0 || missing.Count > 0) Console.Error.WriteLine("Legacy folder kept: verification has problems.");
            else if (!await VerifyBackupAsync(backup, source)) Console.Error.WriteLine("Legacy folder kept: backup verification failed.");
            else { Directory.Delete(source, true); report.AppendLine($"Legacy folder `{Path.GetFileName(source)}` removed from the active image directory after verification.\n"); Console.WriteLine($"removed     legacy folder {source}"); }
        }
        await Snapshot(db, Path.Combine(backup, $"oracle-after-{stamp}"));
        var rp = Path.Combine(reportDir, $"art-import-{stamp}.md"); await File.WriteAllTextAsync(rp, report.ToString());
        Console.WriteLine($"report      {rp}\nRestart the API so its caches load the new competition.");
        return issues.Count == 0 ? 0 : 1;
    }

    static string? Local(string source, string? webPath)
    {
        if (string.IsNullOrWhiteSpace(webPath)) return null;
        var rel = webPath.Replace('\\', '/').TrimStart('/');
        const string prefix = "gallery/art_competition_2026/";
        if (!rel.StartsWith(prefix, StringComparison.OrdinalIgnoreCase) || rel.Contains("..")) return null;
        return Path.Combine(source, rel[prefix.Length..].Replace('/', Path.DirectorySeparatorChar));
    }

    static string MB(long b) => $"{b / 1048576.0:0.0} MB";

    static async Task<bool> VerifyBackupAsync(string backup, string source)
    {
        var sums = Path.Combine(backup, "SHA256SUMS"); if (!File.Exists(sums)) return false;
        var lines = (await File.ReadAllLinesAsync(sums)).Where(l => l.Length > 66).ToList();
        if (lines.Count != Directory.EnumerateFiles(source, "*", SearchOption.AllDirectories).Count()) return false;
        foreach (var l in lines)
        {
            var f = Path.Combine(backup, "source", l[66..].Replace('/', Path.DirectorySeparatorChar));
            if (!File.Exists(f) || Convert.ToHexString(SHA256.HashData(await File.ReadAllBytesAsync(f))).ToLowerInvariant() != l[..64]) return false;
        }
        return true;
    }

    static async Task Snapshot(OracleConnection db, string dir)
    {
        Directory.CreateDirectory(dir);
        await File.WriteAllTextAsync(Path.Combine(dir, "GALLERY_COMPETITIONS.json"), JsonSerializer.Serialize(await Read<Competition>(db, "competition_id = :id", Id), SLIC.Galleries.Api.Data.GalleryTables.Options));
        await File.WriteAllTextAsync(Path.Combine(dir, "GALLERY_OPEN_SUBMISSIONS.json"), JsonSerializer.Serialize(await Read<OpenSubmission>(db, "competition_id = :id", Id), SLIC.Galleries.Api.Data.GalleryTables.Options));
    }

    static async Task<List<T>> Read<T>(OracleConnection db, string where, string id)
    {
        var all = await Validate.ReadAllAsync(db, OracleMap.Of<T>());
        return all.OfType<T>().Where(r => r switch { Competition c => c.CompetitionId == id, OpenSubmission s => s.CompetitionId == id, _ => false }).ToList();
    }

    static async Task<long[]> Ids(OracleConnection db, int n)
    {
        await using var c = db.CreateCommand(); c.BindByName = true;
        c.CommandText = "SELECT SEQ_GALLERY_OPEN_SUBMISSIONS.NEXTVAL FROM dual CONNECT BY LEVEL <= :n";
        c.Parameters.Add(new OracleParameter("n", n));
        var list = new List<long>(); await using var r = await c.ExecuteReaderAsync();
        while (await r.ReadAsync()) list.Add(Convert.ToInt64(r.GetValue(0)));
        return list.ToArray();
    }

    static async Task Insert(OracleConnection db, object[] rows)
    {
        var m = OracleMap.Of(rows[0].GetType());
        await using var c = db.CreateCommand(); c.BindByName = true; c.CommandText = m.InsertSql; c.ArrayBindCount = rows.Length;
        foreach (var col in m.Columns) c.Parameters.Add(new OracleParameter(col.Name, col.DbType) { Value = rows.Select(r => OracleMap.Value(col, r)).ToArray() });
        await c.ExecuteNonQueryAsync();
    }

    static async Task Exec(OracleConnection db, string sql, params (string n, object v)[] ps)
    {
        await using var c = db.CreateCommand(); c.BindByName = true; c.CommandText = sql;
        foreach (var (n, v) in ps) c.Parameters.Add(new OracleParameter(n, v));
        await c.ExecuteNonQueryAsync();
    }

    static async Task Audit(OracleConnection db, string action, string text)
    {
        var id = await Db.ScalarAsync(db, "SELECT SEQ_GALLERY_ADMIN_AUDIT.NEXTVAL FROM dual");
        await Insert(db, new object[] { new AdminAudit { AuditId = id, Module = "OPEN_COMPETITIONS", Action = action, ReferenceId = Id, Description = text, CreatedAt = DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ") } });
    }
}
