using Oracle.ManagedDataAccess.Client;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Data.Oracle;

/* The Audit Trail page: filtered, counted and paged in SQL (11g: ROWNUM paging; newest first by audit_id). Every filter value
   is a bind variable; LIKE patterns escape % and _ so a search for "50%" finds that text, not everything. created_at is
   ISO-8601 UTC text ("…Z"), so the date bounds are plain text comparisons that use IX_GALLERY_AUDIT_CREATED. */
internal static class OracleAudit
{
    private static string Like(string s) => "%" + s.ToUpperInvariant().Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_") + "%";

    public static async Task<AuditPage> QueryAsync(OracleConnection c, AuditQuery q)
    {
        var where = new List<string>(); var binds = new List<(string, object)>();
        if (!string.IsNullOrEmpty(q.Epf)) { where.Add("UPPER(a.epf_no) = :epf"); binds.Add(("epf", q.Epf.Trim().ToUpperInvariant())); }
        if (!string.IsNullOrEmpty(q.Module)) { where.Add("a.module = :module"); binds.Add(("module", q.Module)); }
        if (!string.IsNullOrEmpty(q.Action)) { where.Add("a.action = :action"); binds.Add(("action", q.Action)); }
        if (q.FromUtc != null) { where.Add("a.created_at >= :fromUtc"); binds.Add(("fromUtc", q.FromUtc)); }
        if (q.ToUtc != null) { where.Add("a.created_at < :toUtc"); binds.Add(("toUtc", q.ToUtc)); }
        if (q.Text?.Trim() is { Length: > 0 } text)
        {
            where.Add("(UPPER(a.description) LIKE :q ESCAPE '\\' OR UPPER(a.epf_no) LIKE :q ESCAPE '\\' OR UPPER(a.reference_id) LIKE :q ESCAPE '\\'"
                + " OR EXISTS (SELECT 1 FROM GALLERY_EMPLOYEES e WHERE e.epf_no = a.epf_no AND UPPER(e.employee_name) LIKE :q ESCAPE '\\'))");
            binds.Add(("q", Like(text)));
        }
        var w = where.Count > 0 ? " WHERE " + string.Join(" AND ", where) : "";
        void Bind(OracleCommand cmd) { foreach (var (n, v) in binds) OracleGalleryData.P(cmd, n, v); }

        int total;
        await using (var cmd = OracleGalleryData.Cmd(c, "SELECT COUNT(*) FROM GALLERY_ADMIN_AUDIT a" + w)) { Bind(cmd); total = Convert.ToInt32(await cmd.ExecuteScalarAsync()); }

        var items = new List<AdminAudit>();
        if (q.Limit != 0 && total > 0)
        {
            var m = OracleMap.Of<AdminAudit>();
            var cols = string.Join(", ", m.Columns.Select(x => "a." + x.Name));
            var inner = $"SELECT {cols} FROM GALLERY_ADMIN_AUDIT a{w} ORDER BY a.audit_id DESC";
            var sql = q.Limit < 0 ? inner
                : $"SELECT {m.ColumnList} FROM (SELECT x.*, ROWNUM rn FROM ({inner}) x WHERE ROWNUM <= :hi) WHERE rn > :lo ORDER BY rn";
            await using var cmd = OracleGalleryData.Cmd(c, sql); Bind(cmd);
            if (q.Limit > 0) { OracleGalleryData.P(cmd, "hi", Math.Max(0, q.Offset) + q.Limit, OracleDbType.Int32); OracleGalleryData.P(cmd, "lo", Math.Max(0, q.Offset), OracleDbType.Int32); }
            await using var r = await cmd.ExecuteReaderAsync();
            while (await r.ReadAsync()) items.Add((AdminAudit)m.Read(r));
        }
        IReadOnlyList<string> actions = Array.Empty<string>(), admins = Array.Empty<string>();
        if (q.Facets)
        {
            actions = await ListAsync(c, "SELECT DISTINCT action FROM GALLERY_ADMIN_AUDIT ORDER BY 1");
            admins = await ListAsync(c, "SELECT DISTINCT epf_no FROM GALLERY_ADMIN_AUDIT WHERE epf_no IS NOT NULL");
        }
        return new AuditPage(items, total, actions, admins);
    }

    private static async Task<List<string>> ListAsync(OracleConnection c, string sql)
    {
        var L = new List<string>();
        await using var cmd = OracleGalleryData.Cmd(c, sql);
        await using var r = await cmd.ExecuteReaderAsync();
        while (await r.ReadAsync()) L.Add(r.GetString(0));
        return L;
    }
}
