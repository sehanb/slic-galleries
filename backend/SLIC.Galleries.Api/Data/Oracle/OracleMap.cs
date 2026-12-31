using System.Data.Common;
using System.Reflection;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;
using Oracle.ManagedDataAccess.Client;
using SLIC.Galleries.Api.Data;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Data.Oracle;

/* How a GALLERY_ row (Models/Tables.cs) maps to its Oracle table — used by the Oracle provider AND the migration utility, so
   both read and write every column the same way. Columns are the model's JsonPropertyName names (= the JSON keys = the
   Oracle column names in database/scripts/01_create_tables.sql):
     string            → VARCHAR2 / CLOB text    (Oracle stores '' as NULL: a NULL read into a non-nullable string gives "")
     int / long / double → NUMBER
     bool              → NUMBER(1) 0 / 1
     JsonObject, JsonNode, List<…> → CLOB holding compact JSON (same serializer settings as the JSON files)
   Dates stay ISO-8601 text exactly as the application writes them (see 01_create_tables.sql). */
public sealed class OracleMap
{
    public enum Kind { Text, Number, Bool, Json }
    public sealed record Column(string Name, PropertyInfo Prop, Kind Kind, bool Nullable, OracleDbType DbType);

    public string Table { get; }
    public Type RowType { get; }
    public string[] Key { get; }
    public IReadOnlyList<Column> Columns { get; }
    /// <summary>"col1, col2, …" — explicit column lists, never SELECT *.</summary>
    public string ColumnList { get; }

    /// <summary>JSON columns stored as VARCHAR2 (small values); every other JSON column is a CLOB.</summary>
    private static readonly HashSet<string> VarcharJson = new() { "location" };
    /// <summary>Text columns that are CLOBs.</summary>
    private static readonly HashSet<string> ClobText = new() { "description", "setting_value", "remarks" };

    public static readonly JsonSerializerOptions Json = new(GalleryTables.Options) { WriteIndented = false };

    private OracleMap(Type t, string table, params string[] key)
    {
        RowType = t; Table = table; Key = key;
        var nic = new NullabilityInfoContext();
        Columns = t.GetProperties(BindingFlags.Public | BindingFlags.Instance)
            .Select(p => (p, n: p.GetCustomAttribute<JsonPropertyNameAttribute>()?.Name))
            .Where(x => x.n != null && x.p.GetCustomAttribute<JsonExtensionDataAttribute>() == null && x.p.CanWrite)
            .Select(x =>
            {
                var pt = Nullable.GetUnderlyingType(x.p.PropertyType) ?? x.p.PropertyType;
                var kind = pt == typeof(string) ? Kind.Text : pt == typeof(bool) ? Kind.Bool
                    : pt == typeof(int) || pt == typeof(long) || pt == typeof(double) || pt == typeof(decimal) ? Kind.Number : Kind.Json;
                var nullable = !x.p.PropertyType.IsValueType ? nic.Create(x.p).WriteState != NullabilityState.NotNull : Nullable.GetUnderlyingType(x.p.PropertyType) != null;
                var db = kind switch
                {
                    Kind.Number or Kind.Bool => OracleDbType.Decimal,
                    Kind.Json => VarcharJson.Contains(x.n!) ? OracleDbType.Varchar2 : OracleDbType.Clob,
                    _ => ClobText.Contains(x.n!) ? OracleDbType.Clob : OracleDbType.Varchar2
                };
                return new Column(x.n!, x.p, kind, nullable, db);
            }).ToList();
        ColumnList = string.Join(", ", Columns.Select(c => c.Name));
    }

    public static readonly IReadOnlyDictionary<Type, OracleMap> ByType = new Dictionary<Type, OracleMap>
    {
        [typeof(RegionBranch)] = new(typeof(RegionBranch), GalleryTables.RegionBranch, "branch_id"),
        [typeof(Department)] = new(typeof(Department), GalleryTables.Departments, "department_id"),
        [typeof(Category)] = new(typeof(Category), GalleryTables.Categories, "category_id"),
        [typeof(GallerySetting)] = new(typeof(GallerySetting), GalleryTables.Settings, "setting_key"),
        [typeof(Employee)] = new(typeof(Employee), GalleryTables.Employees, "epf_no"),
        [typeof(AdminUser)] = new(typeof(AdminUser), GalleryTables.AdminUsers, "admin_user_id"),
        [typeof(GalleryEvent)] = new(typeof(GalleryEvent), GalleryTables.Events, "event_id"),
        [typeof(Competition)] = new(typeof(Competition), GalleryTables.Competitions, "competition_id"),
        [typeof(EventSubmission)] = new(typeof(EventSubmission), GalleryTables.EventSubmissions, "submission_id"),
        [typeof(InternalSubmission)] = new(typeof(InternalSubmission), GalleryTables.InternalSubmissions, "submission_id"),
        [typeof(OpenSubmission)] = new(typeof(OpenSubmission), GalleryTables.OpenSubmissions, "submission_id"),
        [typeof(ReviewHistory)] = new(typeof(ReviewHistory), GalleryTables.ReviewHistory, "review_id"),
        [typeof(AdminAudit)] = new(typeof(AdminAudit), GalleryTables.AdminAudit, "audit_id"),
        [typeof(WebsiteContent)] = new(typeof(WebsiteContent), GalleryTables.WebsiteContent, "website_content_id"),
    };

    /// <summary>Import order: parents before the rows that reference them.</summary>
    public static readonly Type[] DependencyOrder =
    {
        typeof(RegionBranch), typeof(Department), typeof(Category), typeof(GallerySetting), typeof(Employee), typeof(AdminUser),
        typeof(GalleryEvent), typeof(Competition), typeof(EventSubmission), typeof(InternalSubmission), typeof(OpenSubmission),
        typeof(ReviewHistory), typeof(AdminAudit), typeof(WebsiteContent)
    };

    public static OracleMap Of<T>() => ByType[typeof(T)];
    public static OracleMap Of(Type t) => ByType[t];

    /// <summary>The value to bind for a column of <paramref name="row"/>.</summary>
    public static object Value(Column c, object row)
    {
        var v = c.Prop.GetValue(row);
        return v switch
        {
            null => DBNull.Value,
            bool b => b ? 1 : 0,
            string s => s.Length == 0 ? DBNull.Value : s,
            int or long or double or decimal => v,
            _ when c.Kind == Kind.Json => JsonSerializer.Serialize(v, c.Prop.PropertyType, Json),
            _ => v
        };
    }

    /// <summary>A row read from a data reader (columns in <see cref="ColumnList"/> order, starting at <paramref name="offset"/>).</summary>
    public object Read(DbDataReader r, int offset = 0)
    {
        var row = Activator.CreateInstance(RowType)!;
        for (var i = 0; i < Columns.Count; i++)
        {
            var c = Columns[i];
            if (r.IsDBNull(offset + i))
            {
                if (c.Kind == Kind.Text && !c.Nullable) c.Prop.SetValue(row, "");
                else if (c.Kind != Kind.Json || c.Nullable) { if (!c.Prop.PropertyType.IsValueType || Nullable.GetUnderlyingType(c.Prop.PropertyType) != null) c.Prop.SetValue(row, null); }
                // a non-nullable JSON column read as NULL keeps the model's default (empty object / list)
                continue;
            }
            var raw = r.GetValue(offset + i);
            var pt = Nullable.GetUnderlyingType(c.Prop.PropertyType) ?? c.Prop.PropertyType;
            object? v = c.Kind switch
            {
                Kind.Bool => Convert.ToDecimal(raw) != 0,
                Kind.Number => Convert.ChangeType(raw, pt, System.Globalization.CultureInfo.InvariantCulture),
                Kind.Json => JsonSerializer.Deserialize(Convert.ToString(raw)!, c.Prop.PropertyType, Json),
                _ => Convert.ToString(raw)
            };
            if (v != null || c.Nullable) c.Prop.SetValue(row, v);
        }
        return row;
    }

    public OracleParameter Param(Column c, object value) =>
        new(":" + c.Name, c.DbType) { Value = value, Direction = System.Data.ParameterDirection.Input };

    /// <summary>INSERT with every column (bind names = column names).</summary>
    public string InsertSql => $"INSERT INTO {Table} ({ColumnList}) VALUES ({string.Join(", ", Columns.Select(c => ":" + c.Name))})";

    /// <summary>UPDATE of every non-key column by key.</summary>
    public string UpdateSql => $"UPDATE {Table} SET {string.Join(", ", Columns.Where(c => !Key.Contains(c.Name)).Select(c => $"{c.Name} = :{c.Name}"))} WHERE {string.Join(" AND ", Key.Select(k => $"{k} = :{k}"))}";

    public Column Col(string name) => Columns.First(c => c.Name == name);
}
