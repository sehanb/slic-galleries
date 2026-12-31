using System.Text.Json;
using Oracle.ManagedDataAccess.Client;
using SLIC.Galleries.Api.Data;
using SLIC.Galleries.Api.Data.Oracle;

namespace SLIC.Galleries.Migration;

/* Read-only export: the current Oracle rows of each table, written as GALLERY_<TABLE>.json in the archive's format (one JSON
   array, the application's own models and settings). Used to reconcile Oracle with an archive after the cut-over and by the
   regression suites to check results. Contains personal data: write it only to protected folders. */
static class Export
{
    public static async Task<int> RunAsync(OracleConnection db, string outDir, string? tables)
    {
        var only = tables?.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToHashSet(StringComparer.OrdinalIgnoreCase);
        Directory.CreateDirectory(outDir);
        foreach (var t in OracleMap.DependencyOrder)
        {
            var m = OracleMap.Of(t);
            if (only != null && !only.Contains(m.Table)) continue;
            var rows = await Validate.ReadAllAsync(db, m);
            var listType = typeof(List<>).MakeGenericType(m.RowType); var list = (System.Collections.IList)Activator.CreateInstance(listType)!;
            foreach (var r in rows.OrderBy(r => Source.KeyOf(m, r), StringComparer.Ordinal)) list.Add(r);
            await File.WriteAllTextAsync(Path.Combine(outDir, m.Table + ".json"), JsonSerializer.Serialize(list, listType, GalleryTables.Options) + "\n");
            Console.WriteLine($"exported {rows.Count,6} → {m.Table}.json");
        }
        return 0;
    }
}
