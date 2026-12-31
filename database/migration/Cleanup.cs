using System.Text.Json.Nodes;
using Oracle.ManagedDataAccess.Client;
using Oracle.ManagedDataAccess.Types;

namespace SLIC.Galleries.Migration;

/* DEVELOPMENT ONLY — permanent removal of every event and competition except the one to keep (--keep <competition id>).
   One transaction: review history → submissions → events / competitions → Website Content references, then a count check for
   orphans. Master data (branches, departments, employees, administrators, categories, settings, audit) is not touched; one audit
   row records the cleanup. Dry run unless --apply. Image folders are handled separately (they are not part of the transaction). */
public static class Cleanup
{
    public static async Task<int> RunAsync(OracleConnection db, string keep, bool apply)
    {
        if (await Db.ScalarAsync(db, $"SELECT COUNT(*) FROM GALLERY_COMPETITIONS WHERE competition_id = '{keep.Replace("'", "''")}'") != 1)
        { Console.Error.WriteLine("ERROR: the competition to keep was not found"); return 1; }
        var k = keep.Replace("'", "''");
        var before = await Counts(db, k);
        foreach (var (n, v) in before) Console.WriteLine($"before  {n,-36} {v,6}");

        await using var tx = (OracleTransaction)await db.BeginTransactionAsync();
        var deleted = new List<(string, int)>();
        async Task Del(string label, string sql) { await using var c = db.CreateCommand(); c.Transaction = tx; c.CommandText = sql; deleted.Add((label, await c.ExecuteNonQueryAsync())); }

        await Del("GALLERY_REVIEW_HISTORY", $@"DELETE FROM GALLERY_REVIEW_HISTORY WHERE submission_type IN ('EVENT','INTERNAL')
            OR (submission_type = 'OPEN' AND submission_id NOT IN (SELECT submission_id FROM GALLERY_OPEN_SUBMISSIONS WHERE competition_id = '{k}'))");
        await Del("GALLERY_EVENT_SUBMISSIONS", "DELETE FROM GALLERY_EVENT_SUBMISSIONS");
        await Del("GALLERY_INTERNAL_SUBMISSIONS", "DELETE FROM GALLERY_INTERNAL_SUBMISSIONS");
        await Del("GALLERY_OPEN_SUBMISSIONS", $"DELETE FROM GALLERY_OPEN_SUBMISSIONS WHERE competition_id <> '{k}'");
        await Del("GALLERY_EVENTS", "DELETE FROM GALLERY_EVENTS");
        await Del("GALLERY_COMPETITIONS", $"DELETE FROM GALLERY_COMPETITIONS WHERE competition_id <> '{k}'");

        // Website Content: keep only slides / slider photographs / styles of the kept competition
        var pages = new List<(long id, string key, string[] json)>();
        await using (var c = db.CreateCommand())
        {
            c.Transaction = tx;
            c.CommandText = "SELECT website_content_id, page_key, slider_images_json, featured_content_json, appearance_settings_json FROM GALLERY_WEBSITE_CONTENT FOR UPDATE";
            await using var r = await c.ExecuteReaderAsync();
            while (await r.ReadAsync()) pages.Add((Convert.ToInt64(r.GetValue(0)), r.GetString(1), new[] { r.IsDBNull(2) ? "[]" : r.GetString(2), r.IsDBNull(3) ? "{}" : r.GetString(3), r.IsDBNull(4) ? "{}" : r.GetString(4) }));
        }
        int removedRefs = 0;
        foreach (var (id, key, j) in pages)
        {
            var imgs = JsonNode.Parse(j[0]) as JsonArray ?? new();
            var keptImgs = new JsonArray(imgs.Where(x => x?["source_id"]?.ToString() == keep).Select(x => x!.DeepClone()).ToArray());
            var feat = JsonNode.Parse(j[1]) as JsonObject ?? new();
            var slides = feat["slides"] as JsonArray ?? new();
            var keptSlides = new JsonArray(slides.Where(x => x?["source_id"]?.ToString() == keep).Select(x => x!.DeepClone()).ToArray());
            feat["slides"] = keptSlides;
            var app = JsonNode.Parse(j[2]) as JsonObject ?? new();
            int styles = 0;
            if (app["event_styles"] is JsonObject es) foreach (var n in es.Select(p => p.Key).Where(n => n != keep).ToList()) { es.Remove(n); styles++; }
            removedRefs += imgs.Count - keptImgs.Count + slides.Count - keptSlides.Count + styles;
            Console.WriteLine($"website {key,-24} slider photos {imgs.Count}→{keptImgs.Count}  slides {slides.Count}→{keptSlides.Count}  styles removed {styles}");
            await using var u = db.CreateCommand(); u.Transaction = tx; u.BindByName = true;
            u.CommandText = @"UPDATE GALLERY_WEBSITE_CONTENT SET slider_images_json = :a, featured_content_json = :b, appearance_settings_json = :c,
                publication_version = NVL(publication_version, 0) + 1, updated_by = 'cleanup', updated_at = :t WHERE website_content_id = :id";
            u.Parameters.Add("a", OracleDbType.Clob).Value = keptImgs.ToJsonString();
            u.Parameters.Add("b", OracleDbType.Clob).Value = feat.ToJsonString();
            u.Parameters.Add("c", OracleDbType.Clob).Value = app.ToJsonString();
            u.Parameters.Add("t", DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ"));
            u.Parameters.Add("id", id);
            await u.ExecuteNonQueryAsync();
        }
        deleted.Add(("Website Content references", removedRefs));

        await using (var a = db.CreateCommand())
        {
            a.Transaction = tx; a.BindByName = true;
            a.CommandText = @"INSERT INTO GALLERY_ADMIN_AUDIT (audit_id, epf_no, module, action, reference_id, description, created_at)
                VALUES (SEQ_GALLERY_ADMIN_AUDIT.NEXTVAL, NULL, 'SYSTEM', 'TEST_DATA_CLEANUP', :r, :d, :t)";
            a.Parameters.Add("r", keep);
            a.Parameters.Add("d", "Development cleanup: all test events and competitions permanently deleted except " + keep + ". " + string.Join(", ", deleted.Select(d => $"{d.Item1} {d.Item2}")));
            a.Parameters.Add("t", DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ"));
            await a.ExecuteNonQueryAsync();
        }
        foreach (var (n, v) in deleted) Console.WriteLine($"deleted {n,-36} {v,6}");

        // orphan checks inside the transaction
        var orphans = await Db.ScalarAsync(db, $@"SELECT (SELECT COUNT(*) FROM GALLERY_OPEN_SUBMISSIONS s WHERE NOT EXISTS (SELECT 1 FROM GALLERY_COMPETITIONS c WHERE c.competition_id = s.competition_id))
            + (SELECT COUNT(*) FROM GALLERY_INTERNAL_SUBMISSIONS) + (SELECT COUNT(*) FROM GALLERY_EVENT_SUBMISSIONS)
            + (SELECT COUNT(*) FROM GALLERY_REVIEW_HISTORY h WHERE h.submission_type <> 'OPEN' OR NOT EXISTS (SELECT 1 FROM GALLERY_OPEN_SUBMISSIONS s WHERE s.submission_id = h.submission_id))
            + (SELECT COUNT(*) FROM GALLERY_COMPETITIONS WHERE competition_id <> '{k}') + (SELECT COUNT(*) FROM GALLERY_EVENTS) FROM dual");
        Console.WriteLine($"orphans / leftovers: {orphans}");
        if (!apply || orphans != 0) { await tx.RollbackAsync(); Console.WriteLine(apply ? "ROLLED BACK (leftovers found)" : "DRY RUN — rolled back; pass --apply to commit"); return orphans == 0 ? 0 : 1; }
        await tx.CommitAsync();
        foreach (var (n, v) in await Counts(db, k)) Console.WriteLine($"after   {n,-36} {v,6}");
        Console.WriteLine("COMMITTED");
        return 0;
    }

    static async Task<List<(string, long)>> Counts(OracleConnection db, string k)
    {
        var l = new List<(string, long)>();
        foreach (var t in new[] { "GALLERY_EVENTS", "GALLERY_COMPETITIONS", "GALLERY_EVENT_SUBMISSIONS", "GALLERY_INTERNAL_SUBMISSIONS", "GALLERY_OPEN_SUBMISSIONS",
            "GALLERY_REVIEW_HISTORY", "GALLERY_WEBSITE_CONTENT", "GALLERY_REGION_BRANCH", "GALLERY_DEPARTMENTS", "GALLERY_CATEGORIES", "GALLERY_SETTINGS",
            "GALLERY_EMPLOYEES", "GALLERY_ADMIN_USERS", "GALLERY_ADMIN_AUDIT" })
            l.Add((t, await Db.ScalarAsync(db, "SELECT COUNT(*) FROM " + t)));
        l.Add(("kept competition submissions", await Db.ScalarAsync(db, $"SELECT COUNT(*) FROM GALLERY_OPEN_SUBMISSIONS WHERE competition_id = '{k}'")));
        return l;
    }
}
