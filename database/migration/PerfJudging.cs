using System.Diagnostics;
using Oracle.ManagedDataAccess.Client;

namespace SLIC.Galleries.Migration;

/* READ-ONLY query review for the Judging & Winners screens (dotnet run -- perf-judging --id <competition_id>): the shape of the
   competition's submission data, CLOB volume, the existing indexes, and timings of the statements the API runs (all bound,
   SELECT only — nothing is changed). Used to decide which optimisations are worth making. */
static class PerfJudging
{
    public static async Task<int> RunAsync(OracleConnection db, string id)
    {
        async Task<List<string[]>> Rows(string sql, params (string, object)[] ps)
        {
            await using var c = db.CreateCommand(); c.BindByName = true; c.CommandText = sql;
            foreach (var (n, v) in ps) c.Parameters.Add(new OracleParameter(n, v));
            await using var r = await c.ExecuteReaderAsync(); var L = new List<string[]>();
            while (await r.ReadAsync()) { var a = new string[r.FieldCount]; for (var k = 0; k < a.Length; k++) a[k] = r.IsDBNull(k) ? "" : Convert.ToString(r.GetValue(k))!; L.Add(a); }
            return L;
        }
        async Task<(double ms, long rows, long chars)> Time(string sql, params (string, object)[] ps)
        {
            var sw = Stopwatch.StartNew(); long n = 0, ch = 0;
            await using var c = db.CreateCommand(); c.BindByName = true; c.CommandText = sql; c.InitialLOBFetchSize = -1; c.FetchSize = 8 * 1024 * 1024;
            foreach (var (nm, v) in ps) c.Parameters.Add(new OracleParameter(nm, v));
            await using var r = await c.ExecuteReaderAsync();
            while (await r.ReadAsync()) { n++; for (var k = 0; k < r.FieldCount; k++) if (!r.IsDBNull(k)) ch += Convert.ToString(r.GetValue(k))!.Length; }
            return (sw.Elapsed.TotalMilliseconds, n, ch);
        }

        Console.WriteLine($"\n== data shape: photographs per submission (all statuses), open competitions ==");
        foreach (var r in await Rows(@"SELECT competition_id, COUNT(*),
              SUM(CASE WHEN REGEXP_COUNT(approved_images_json, '""file_name""') + REGEXP_COUNT(pending_images_json, '""file_name""') + REGEXP_COUNT(rejected_images_json, '""file_name""') > 1 THEN 1 ELSE 0 END),
              MAX(REGEXP_COUNT(approved_images_json, '""file_name""') + REGEXP_COUNT(pending_images_json, '""file_name""') + REGEXP_COUNT(rejected_images_json, '""file_name""'))
            FROM GALLERY_OPEN_SUBMISSIONS GROUP BY competition_id ORDER BY competition_id"))
            Console.WriteLine($"  {r[0],-46} submissions {r[1],5}   with >1 photograph {r[2],4}   most photographs in one submission {r[3]}");

        var vol = (await Rows(@"SELECT COUNT(*), SUM(NVL(DBMS_LOB.GETLENGTH(approved_images_json),0) + NVL(DBMS_LOB.GETLENGTH(pending_images_json),0) + NVL(DBMS_LOB.GETLENGTH(rejected_images_json),0)),
              SUM(NVL(DBMS_LOB.GETLENGTH(participant_details_json),0)) FROM GALLERY_OPEN_SUBMISSIONS WHERE competition_id = :id", ("id", id)))[0];
        Console.WriteLine($"\n== {id}: {vol[0]} submissions, photograph CLOBs {long.Parse(vol[1] == "" ? "0" : vol[1]) / 1024} KB, participant details CLOBs {long.Parse(vol[2] == "" ? "0" : vol[2]) / 1024} KB");
        var hist = await Rows("SELECT COUNT(*) FROM GALLERY_REVIEW_HISTORY r JOIN GALLERY_OPEN_SUBMISSIONS s ON s.submission_id = r.submission_id WHERE r.submission_type = 'OPEN' AND s.competition_id = :id", ("id", id));
        Console.WriteLine($"   review history rows for its submissions: {hist[0][0]}");

        Console.WriteLine("\n== indexes ==");
        foreach (var r in await Rows(@"SELECT i.table_name, i.index_name, LISTAGG(c.column_name, ', ') WITHIN GROUP (ORDER BY c.column_position)
            FROM user_indexes i JOIN user_ind_columns c ON c.index_name = i.index_name
            WHERE i.table_name IN ('GALLERY_OPEN_SUBMISSIONS','GALLERY_INTERNAL_SUBMISSIONS','GALLERY_REVIEW_HISTORY','GALLERY_COMPETITIONS')
            GROUP BY i.table_name, i.index_name ORDER BY 1, 2"))
            Console.WriteLine($"  {r[0],-30} {r[1],-34} ({r[2]})");

        Console.WriteLine("\n== timings (ms; 3 runs; LOBs read completely, as the API does) ==");
        var subsSql = "SELECT * FROM GALLERY_OPEN_SUBMISSIONS WHERE competition_id = :id ORDER BY submission_id";
        var histSql = "SELECT r.* FROM GALLERY_REVIEW_HISTORY r JOIN GALLERY_OPEN_SUBMISSIONS s ON s.submission_id = r.submission_id WHERE r.submission_type = 'OPEN' AND s.competition_id = :id ORDER BY r.review_id";
        var compSql = "SELECT * FROM GALLERY_COMPETITIONS WHERE competition_id = :id";
        var lightSql = "SELECT submission_id, participant_name, approved_images_json FROM GALLERY_OPEN_SUBMISSIONS WHERE competition_id = :id ORDER BY submission_id";
        var pageSql = @"SELECT * FROM (SELECT x.*, ROWNUM rn FROM (SELECT submission_id, participant_name, approved_images_json FROM GALLERY_OPEN_SUBMISSIONS
            WHERE competition_id = :id ORDER BY submission_id) x WHERE ROWNUM <= 30) WHERE rn > 0";
        foreach (var (name, sql) in new[] { ("competition row", compSql), ("all submission rows (all columns)", subsSql), ("submission rows, card columns only", lightSql),
                     ("ROWNUM page of 30 submissions (card columns)", pageSql), ("review history, one joined query", histSql) })
        {
            var t = new List<(double ms, long rows, long chars)>(); for (var k = 0; k < 3; k++) t.Add(await Time(sql, ("id", id)));
            Console.WriteLine($"  {name,-46} {string.Join(" / ", t.Select(x => x.ms.ToString("0")))}   rows {t[0].rows}   {t[0].chars / 1024} KB of text");
        }
        // the earlier per-submission history pattern (N+1), for comparison
        var ids = (await Rows("SELECT submission_id FROM GALLERY_OPEN_SUBMISSIONS WHERE competition_id = :id", ("id", id))).Select(r => long.Parse(r[0])).ToList();
        var sw = Stopwatch.StartNew();
        foreach (var s in ids) await Time("SELECT * FROM GALLERY_REVIEW_HISTORY WHERE submission_type = 'OPEN' AND submission_id = :s ORDER BY review_id", ("s", s));
        Console.WriteLine($"  {"review history, one query per submission (old)",-46} {sw.Elapsed.TotalMilliseconds:0}   queries {ids.Count}");
        return 0;
    }
}
