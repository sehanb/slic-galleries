using System.Collections;
using System.Text.Json;
using SLIC.Galleries.Api.Data;
using SLIC.Galleries.Api.Data.Oracle;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Migration;

/* The JSON source, read with the application's own models and serializer settings (read-only: the files are never changed). */
static class Source
{
    public static IList Load(string dataDir, OracleMap m)
    {
        var file = Path.Combine(dataDir, m.Table + ".json");
        if (!File.Exists(file)) throw new FileNotFoundException($"{m.Table}.json not found in {dataDir}");
        var listType = typeof(List<>).MakeGenericType(m.RowType);
        using var fs = File.OpenRead(file);
        return (IList)(JsonSerializer.Deserialize(fs, listType, GalleryTables.Options) ?? Activator.CreateInstance(listType)!);
    }

    public static string KeyOf(OracleMap m, object row) => string.Join("|", m.Key.Select(k => Convert.ToString(m.Col(k).Prop.GetValue(row), System.Globalization.CultureInfo.InvariantCulture)));

    /// <summary>File-level checks before anything is imported: keys, required values, properties the model does not know.</summary>
    public static List<string> Check(OracleMap m, IList rows)
    {
        var issues = new List<string>();
        var keys = rows.Cast<object>().Select(r => KeyOf(m, r)).ToList();
        foreach (var d in keys.GroupBy(k => k).Where(g => g.Count() > 1)) issues.Add($"duplicate key {d.Key} ({d.Count()}×)");
        foreach (var k in keys.Where(k => string.IsNullOrWhiteSpace(k) || k == "0" && m.Key[0] is not ("category_id" or "admin_user_id"))) issues.Add($"empty key '{k}'");
        foreach (var r in rows.Cast<Row>())
            if (r.Extra is { Count: > 0 }) issues.Add($"{KeyOf(m, r)}: properties not in the model would not be migrated: {string.Join(", ", r.Extra.Keys)}");
        foreach (var c in m.Columns.Where(c => c.Kind == OracleMap.Kind.Text && !c.Nullable))
            foreach (var r in rows.Cast<object>().Where(r => string.IsNullOrEmpty(c.Prop.GetValue(r) as string) && !m.Key.Contains(c.Name)))
                issues.Add($"{KeyOf(m, r)}: required {c.Name} is empty");
        return issues;
    }

    /// <summary>Rows that look like development / demonstration data (reported before a production import; never removed).</summary>
    public static IEnumerable<string> DemoSuspects(OracleMap m, IList rows)
    {
        if (m.RowType == typeof(Employee))
            foreach (var e in rows.Cast<Employee>())
                if ((e.Email ?? "").EndsWith(".invalid", StringComparison.OrdinalIgnoreCase) || (e.Email ?? "").EndsWith("@example.com", StringComparison.OrdinalIgnoreCase)
                    || e.EpfNo.StartsWith("SAMPLE", StringComparison.OrdinalIgnoreCase) || e.EmployeeName.Contains("Sample", StringComparison.OrdinalIgnoreCase) || e.EmployeeName.Contains("Demo", StringComparison.OrdinalIgnoreCase))
                    yield return $"employee {e.EpfNo}: looks like a demonstration record";
        if (m.RowType == typeof(AdminUser))
            foreach (var a in rows.Cast<AdminUser>().Where(a => a.EpfNo.StartsWith("SAMPLE", StringComparison.OrdinalIgnoreCase)))
                yield return $"admin user {a.AdminUserId} ({a.EpfNo}): demonstration administrator";
        if (m.RowType == typeof(GallerySetting))
            foreach (var s in rows.Cast<GallerySetting>().Where(s => s.SettingKey.Contains("key", StringComparison.OrdinalIgnoreCase) || s.SettingKey.Contains("secret", StringComparison.OrdinalIgnoreCase) || s.SettingKey.Contains("password", StringComparison.OrdinalIgnoreCase)))
                yield return $"setting {s.SettingKey}: holds a secret value ({(string.IsNullOrEmpty(s.SettingValue) ? "empty" : "set")}) — confirm the production value separately";
    }
}
