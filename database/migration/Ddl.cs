using Oracle.ManagedDataAccess.Client;

namespace SLIC.Galleries.Migration;

/* Runs database/scripts/01–04 in order (05 is for the DBA, 06 is read-only). Without --apply the statements are only listed.
   Re-running is safe: an object that already exists is reported and skipped — nothing is dropped or replaced.
   DDL commits implicitly in Oracle; there is no rollback of a created table. */
static class Ddl
{
    private static readonly string[] Files = { "01_create_tables.sql", "01a_add_columns.sql", "02_create_constraints.sql", "03_create_indexes.sql", "04_create_sequences.sql" };
    // ORA-00955 name already used · ORA-02260 table has a primary key · ORA-02261 unique key exists · ORA-02264 constraint name
    // used · ORA-02275 referential constraint exists · ORA-01408 column list already indexed · ORA-02443 n/a
    private static readonly HashSet<int> Exists = new() { 955, 1430, 2260, 2261, 2264, 2275, 1408 };   // + ORA-01430 column already exists

    public static IEnumerable<string> Statements(string file) =>
        string.Join("\n", File.ReadAllLines(file).Select(l => { var i = l.IndexOf("--", StringComparison.Ordinal); return i >= 0 ? l[..i] : l; }))
            .Split(';').Select(s => s.Trim()).Where(s => s.Length > 0);

    public static async Task<int> RunAsync(OracleConnection db, string dir, bool apply)
    {
        int done = 0, skipped = 0, failed = 0;
        foreach (var f in Files)
        {
            Console.WriteLine($"\n== {f}");
            foreach (var sql in Statements(Path.Combine(dir, f)))
            {
                var head = string.Join(' ', sql.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).Take(6));
                if (!apply) { Console.WriteLine("  would run: " + head + " …"); continue; }
                try
                {
                    await using var c = db.CreateCommand(); c.CommandText = sql; await c.ExecuteNonQueryAsync();
                    Console.WriteLine("  ok       " + head); done++;
                }
                catch (OracleException e) when (Exists.Contains(e.Number)) { Console.WriteLine($"  exists   {head} (ORA-{e.Number:00000})"); skipped++; }
                catch (OracleException e) { Console.WriteLine($"  FAILED   {head}: ORA-{e.Number:00000} {e.Message.Split('\n')[0]}"); failed++; }
            }
        }
        Console.WriteLine(apply ? $"\n{done} created, {skipped} already present, {failed} failed." : "\nDry run — nothing was changed. Add --apply to run.");
        return failed > 0 ? 1 : 0;
    }
}
