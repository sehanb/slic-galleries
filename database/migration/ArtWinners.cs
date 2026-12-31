using System.Text.Json;
using System.Text.Json.Nodes;
using Oracle.ManagedDataAccess.Client;
using SLIC.Galleries.Api.Data.Oracle;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Migration;

/* Historical winners of the Children's Day Road Safety Art Gallery 2026 (source records with isWinner = true).
   Each winner is matched to its existing submission by the import mapping (import_ref = art_competition_2026/<age>/<no>)
   AND the participant name AND the age category AND an approved photograph — never by number or name alone. Any missing
   or ambiguous winner stops the run before anything is written. winners_json is replaced as a whole (re-runs never
   duplicate), unranked ("Winner", no award_rank), in source order per age category; the results are confirmed and
   public; one audit row records the import. No scores, reviews or reviewers are created. Dry run unless --apply. */
public static class ArtWinners
{
    const string Id = "childrens-day-road-safety-art-gallery-2026", RefPrefix = "art_competition_2026/";
    static readonly (string id, string name, string[] src)[] Groups =
        { ("a1", "Ages 3–5", new[] { "03-05", "3-5" }), ("a2", "Ages 6–10", new[] { "06-10", "6-10" }), ("a3", "Ages 11–15", new[] { "11-15" }) };
    static string Norm(string? s) => string.Join(' ', (s ?? "").Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)).ToLowerInvariant();

    public static async Task<int> RunAsync(OracleConnection db, string sourceJson, string backupDir, bool apply)
    {
        var src = JsonNode.Parse(await File.ReadAllTextAsync(sourceJson))!.AsArray().OfType<JsonObject>().ToList();
        var winners = src.Where(n => n["isWinner"]?.GetValue<bool>() == true).ToList();
        Console.WriteLine($"source records {src.Count}, winners {winners.Count}");

        var comp = (await Validate.ReadAllAsync(db, OracleMap.Of<Competition>())).OfType<Competition>().Single(c => c.CompetitionId == Id);
        var subs = (await Validate.ReadAllAsync(db, OracleMap.Of<OpenSubmission>())).OfType<OpenSubmission>().Where(s => s.CompetitionId == Id).ToList();
        Console.WriteLine($"competition submissions {subs.Count}; current winners {comp.WinnersJson.Count}, results_status {comp.JudgingSettingsJson["results_status"]}");

        var list = new List<Winner>(); var problems = new List<string>(); int order = 0;
        foreach (var g in Groups)
            foreach (var n in winners.Where(n => g.src.Contains(n["ageCategory"]?.ToString())))
            {
                var no = n["no"]!.GetValue<int>(); var name = n["name"]?.ToString() ?? ""; var age = n["ageCategory"]!.ToString();
                var refId = $"{RefPrefix}{age}/{no}";
                var hits = subs.Where(s => s.ParticipantDetailsJson["import_ref"]?.ToString() == refId).ToList();
                var label = $"{g.name} #{no} \"{name}\"";
                if (hits.Count != 1) { problems.Add($"{label}: {hits.Count} submissions with import_ref {refId}"); continue; }
                var s = hits[0];
                if (Norm(s.ParticipantName) != Norm(name)) { problems.Add($"{label}: participant name differs (\"{s.ParticipantName}\")"); continue; }
                var imgs = s.ApprovedImagesJson;
                if (imgs.Count != 1) { problems.Add($"{label}: {imgs.Count} approved photographs"); continue; }
                if (imgs[0].CategoryId?.ToString() != g.id) { problems.Add($"{label}: category {imgs[0].CategoryId} ≠ {g.id}"); continue; }
                var file = Path.Combine(Repo.Root(), "images/open-competitions", Id, "approved", imgs[0].FileName);
                if (!File.Exists(file)) { problems.Add($"{label}: image {imgs[0].FileName} missing on disk"); continue; }
                var w = new Winner { SubmissionId = s.SubmissionId, FileName = imgs[0].FileName, CategoryId = JsonValue.Create(g.id), AwardName = "Winner" };
                w.Extra = new()
                {
                    ["participant_name"] = JsonSerializer.SerializeToElement(s.ParticipantName),
                    ["category_name"] = JsonSerializer.SerializeToElement(g.name),
                    ["display_order"] = JsonSerializer.SerializeToElement(++order),
                    ["source_ref"] = JsonSerializer.SerializeToElement(refId)
                };
                list.Add(w);
                Console.WriteLine($"  {g.id} #{no,-4} → submission {s.SubmissionId} {imgs[0].FileName}  {s.ParticipantName}");
            }
        foreach (var g in Groups) Console.WriteLine($"{g.name}: {list.Count(w => w.CategoryId!.ToString() == g.id)} winners");
        if (list.Select(w => w.SubmissionId + ":" + w.FileName).Distinct().Count() != list.Count) problems.Add("duplicate winner");
        if (list.Count != 30 || Groups.Any(g => list.Count(w => w.CategoryId!.ToString() == g.id) != 10)) problems.Add($"expected 30 winners (10 per age category), matched {list.Count}");
        if (problems.Count > 0) { foreach (var p in problems) Console.Error.WriteLine("PROBLEM: " + p); Console.Error.WriteLine("STOPPED — nothing written"); return 1; }
        if (!apply) { Console.WriteLine("DRY RUN — pass --apply to write"); return 0; }

        // backup of the current winners / judging settings
        Directory.CreateDirectory(backupDir);
        await File.WriteAllTextAsync(Path.Combine(backupDir, $"winners-before-{DateTime.Now:yyyyMMdd-HHmmss}.json"),
            new JsonObject { ["competition_id"] = Id, ["winners_json"] = JsonSerializer.SerializeToNode(comp.WinnersJson), ["judging_settings_json"] = comp.JudgingSettingsJson.DeepClone(), ["publication_version"] = comp.PublicationVersion }.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));

        var j = (JsonObject)comp.JudgingSettingsJson.DeepClone();
        var now = DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ");
        j["results_status"] = "confirmed"; j["results_public"] = true; j["results_at"] = now; j["results_by"] = null;
        j["results_reason"] = "Authorised historical winner import from the original art gallery source (isWinner = true); unranked.";

        await using var tx = (OracleTransaction)await db.BeginTransactionAsync();
        await using (var u = db.CreateCommand())
        {
            u.Transaction = tx; u.BindByName = true;
            u.CommandText = @"UPDATE GALLERY_COMPETITIONS SET winners_json = :w, judging_settings_json = :j, publication_version = NVL(publication_version,0) + 1,
                updated_at = :t, updated_by = NULL WHERE competition_id = :id";
            u.Parameters.Add("w", OracleDbType.Clob).Value = JsonSerializer.Serialize(list);
            u.Parameters.Add("j", OracleDbType.Clob).Value = j.ToJsonString();
            u.Parameters.Add("t", now); u.Parameters.Add("id", Id);
            if (await u.ExecuteNonQueryAsync() != 1) throw new InvalidOperationException("competition row not updated");
        }
        await using (var a = db.CreateCommand())
        {
            a.Transaction = tx; a.BindByName = true;
            a.CommandText = @"INSERT INTO GALLERY_ADMIN_AUDIT (audit_id, epf_no, module, action, reference_id, description, changes_json, created_at)
                VALUES (SEQ_GALLERY_ADMIN_AUDIT.NEXTVAL, NULL, 'WINNERS', 'IMPORT_HISTORICAL_WINNERS', :r, :d, :c, :t)";
            a.Parameters.Add("r", Id);
            a.Parameters.Add("d", $"Authorised historical winner import: {list.Count} unranked winners (10 per age category) confirmed and published from the original art gallery source; no judging scores created.");
            a.Parameters.Add("c", OracleDbType.Clob).Value = new JsonObject { ["winners_before"] = comp.WinnersJson.Count, ["winners_after"] = list.Count, ["results_status"] = "confirmed" }.ToJsonString();
            a.Parameters.Add("t", now);
            await a.ExecuteNonQueryAsync();
        }
        await tx.CommitAsync();
        Console.WriteLine($"COMMITTED: {list.Count} confirmed winners");
        return 0;
    }
}
