using System.Collections;
using Oracle.ManagedDataAccess.Client;
using SLIC.Galleries.Api.Data.Oracle;

namespace SLIC.Galleries.Migration;

/* Dry run (default): reads and checks every JSON file, compares its keys with what Oracle already holds, and reports what an
   import would do. --apply: inserts ONLY the rows Oracle does not have yet, in dependency order, in bounded array-bound
   batches (one transaction per batch, all values bound — never concatenated). Existing Oracle rows are never updated,
   truncated or deleted; a key present on both sides is reported as already migrated. A failed run can simply be re-run.
   Finally every SEQ_GALLERY_* sequence is moved above the largest identifier now in its table. */
static class Migrate
{
    public static async Task<int> RunAsync(OracleConnection db, string dataDir, bool apply, int batch)
    {
        Console.WriteLine($"\nSource: {dataDir}   mode: {(apply ? "APPLY" : "dry run")}   batch: {batch}");
        if (!File.Exists(Path.Combine(dataDir, "GALLERY_EVENTS.json"))) { Console.Error.WriteLine("ERROR: no GALLERY_ files in the source folder"); return 1; }
        if (File.Exists(Path.Combine(dataDir, "GALLERY_AUTH_DEV.json")))
            Console.WriteLine("Skipped: GALLERY_AUTH_DEV.json is development-only sign-in data — it is never imported.");
        var blocking = false; var plan = new List<(OracleMap m, IList rows, List<object> todo)>();
        Console.WriteLine($"\n{"table",-30}{"json",7}{"oracle",8}{"new",7}{"both",7}  issues");
        foreach (var t in OracleMap.DependencyOrder)
        {
            var m = OracleMap.Of(t); var rows = Source.Load(dataDir, m);
            var issues = Source.Check(m, rows);
            var existing = await KeysAsync(db, m);
            var todo = rows.Cast<object>().Where(r => !existing.Contains(Source.KeyOf(m, r))).ToList();
            var both = rows.Count - todo.Count;
            var extra = existing.Count - both;   // in Oracle but not in the JSON (created after the cut-over, or another source)
            Console.WriteLine($"{m.Table,-30}{rows.Count,7}{existing.Count,8}{todo.Count,7}{both,7}  {(issues.Count == 0 ? "-" : issues.Count + " (see below)")}{(extra > 0 ? $"  {extra} only in Oracle" : "")}");
            foreach (var i in issues.Take(20)) Console.WriteLine("    ! " + i);
            foreach (var d in Source.DemoSuspects(m, rows).Take(50)) Console.WriteLine("    ? " + d);
            if (issues.Any(i => i.StartsWith("duplicate") || i.StartsWith("empty key"))) blocking = true;
            plan.Add((m, rows, todo));
        }
        if (blocking) { Console.Error.WriteLine("\nERROR: duplicate or empty keys — fix the source before importing."); return 1; }
        if (!apply) { Console.WriteLine("\nDry run — nothing was changed. Add --apply to import the new rows."); return 0; }

        foreach (var (m, _, todo) in plan.Where(p => p.todo.Count > 0))
        {
            var n = 0;
            // rows whose CLOB values all fit in a VARCHAR2 bind (≤ 4000 bytes) are inserted in fast batches; the others in small
            // CLOB batches (array-bound CLOBs cost one temporary LOB each)
            var small = todo.Where(r => Fits(m, r)).ToList(); var large = todo.Where(r => !Fits(m, r)).ToList();
            foreach (var (chunk, asText) in small.Chunk(batch).Select(c => (c, true)).Concat(large.Chunk(Math.Max(1, batch / 10)).Select(c => (c, false))))
            {
                await using var tx = await db.BeginTransactionAsync();
                try { await InsertAsync(db, m, chunk, asText); await tx.CommitAsync(); n += chunk.Length; }
                catch (OracleException e) { await tx.RollbackAsync(); Console.Error.WriteLine($"ERROR {m.Table}: ORA-{e.Number:00000} {e.Message.Split('\n')[0]} — {n} rows of this table were imported; re-run to continue."); return 1; }
            }
            Console.WriteLine($"imported {n,6} → {m.Table}");
        }
        await RowOrderAsync(db, plan.Where(p => p.m.Table is "GALLERY_EVENTS" or "GALLERY_COMPETITIONS").Select(p => (p.m, p.rows)));
        await SequencesAsync(db);
        Console.WriteLine("\nDone. Next: dotnet run -- validate");
        return 0;
    }

    /// <summary>row_seq = the record's position in its JSON file (lists keep their order); only rows that have none yet.</summary>
    private static async Task RowOrderAsync(OracleConnection db, IEnumerable<(OracleMap m, IList rows)> tables)
    {
        foreach (var (m, rows) in tables)
        {
            var keys = rows.Cast<object>().Select(r => Source.KeyOf(m, r)).ToArray();
            if (keys.Length == 0) continue;
            await using var c = db.CreateCommand();
            c.BindByName = true; c.ArrayBindCount = keys.Length;
            c.CommandText = $"UPDATE {m.Table} SET row_seq = :seq WHERE {m.Key[0]} = :id AND row_seq IS NULL";
            c.Parameters.Add(new OracleParameter("seq", OracleDbType.Int32) { Value = Enumerable.Range(1, keys.Length).Cast<object>().ToArray() });
            c.Parameters.Add(new OracleParameter("id", OracleDbType.Varchar2) { Value = keys.Cast<object>().ToArray() });
            await c.ExecuteNonQueryAsync();
            Console.WriteLine($"row order   {m.Table,-30} {keys.Length} rows");
        }
    }

    private static async Task<HashSet<string>> KeysAsync(OracleConnection db, OracleMap m)
    {
        var set = new HashSet<string>();
        await using var c = db.CreateCommand();
        c.CommandText = $"SELECT {string.Join(" || '|' || ", m.Key)} FROM {m.Table}";
        await using var r = await c.ExecuteReaderAsync();
        while (await r.ReadAsync()) set.Add(Convert.ToString(r.GetValue(0), System.Globalization.CultureInfo.InvariantCulture)!);
        return set;
    }

    /// <summary>One array-bound INSERT for the whole chunk: one round trip, all values as bind variables.</summary>
    private static async Task InsertAsync(OracleConnection db, OracleMap m, object[] rows, bool clobAsText)
    {
        await using var c = db.CreateCommand();
        c.BindByName = true; c.CommandText = m.InsertSql; c.ArrayBindCount = rows.Length;
        foreach (var col in m.Columns)
            c.Parameters.Add(new OracleParameter(col.Name, clobAsText && col.DbType == OracleDbType.Clob ? OracleDbType.Varchar2 : col.DbType) { Value = rows.Select(r => OracleMap.Value(col, r)).ToArray() });
        await c.ExecuteNonQueryAsync();
    }

    /// <summary>Every CLOB value of the row is at most 4000 bytes (UTF-8) — bindable as VARCHAR2 on 11g.</summary>
    private static bool Fits(OracleMap m, object row) => m.Columns.Where(c => c.DbType == OracleDbType.Clob)
        .All(c => OracleMap.Value(c, row) is not string s || System.Text.Encoding.UTF8.GetByteCount(s) <= 4000);

    /// <summary>Moves each sequence above the largest identifier of its table (ALTER … INCREMENT BY trick; no DROP needed).</summary>
    public static async Task SequencesAsync(OracleConnection db)
    {
        var seqs = new (string seq, string table, string col)[]
        {
            ("SEQ_GALLERY_CATEGORIES", "GALLERY_CATEGORIES", "category_id"), ("SEQ_GALLERY_ADMIN_USERS", "GALLERY_ADMIN_USERS", "admin_user_id"),
            ("SEQ_GALLERY_EVENT_SUBMISSIONS", "GALLERY_EVENT_SUBMISSIONS", "submission_id"), ("SEQ_GALLERY_INTERNAL_SUBS", "GALLERY_INTERNAL_SUBMISSIONS", "submission_id"),
            ("SEQ_GALLERY_OPEN_SUBMISSIONS", "GALLERY_OPEN_SUBMISSIONS", "submission_id"), ("SEQ_GALLERY_REVIEW_HISTORY", "GALLERY_REVIEW_HISTORY", "review_id"),
            ("SEQ_GALLERY_ADMIN_AUDIT", "GALLERY_ADMIN_AUDIT", "audit_id"), ("SEQ_GALLERY_WEBSITE_CONTENT", "GALLERY_WEBSITE_CONTENT", "website_content_id"),
        };
        foreach (var (seq, table, col) in seqs)
        {
            var max = await Db.ScalarAsync(db, $"SELECT NVL(MAX({col}), 0) FROM {table}");
            var next = await Db.ScalarAsync(db, $"SELECT {seq}.NEXTVAL FROM dual");
            if (next <= max)
            {
                await Exec(db, $"ALTER SEQUENCE {seq} INCREMENT BY {max - next + 1}");
                await Db.ScalarAsync(db, $"SELECT {seq}.NEXTVAL FROM dual");
                await Exec(db, $"ALTER SEQUENCE {seq} INCREMENT BY 1");
            }
            Console.WriteLine($"sequence {seq,-34} > {max}");
        }
    }

    private static async Task Exec(OracleConnection db, string sql) { await using var c = db.CreateCommand(); c.CommandText = sql; await c.ExecuteNonQueryAsync(); }
}
