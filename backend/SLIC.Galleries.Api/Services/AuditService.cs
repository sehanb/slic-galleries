using System.Collections.Concurrent;
using System.Globalization;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Services;

/* Admin audit trail (GALLERY_ADMIN_AUDIT): a short, append-only history of administrative actions.
   - Entries are built here and added INSIDE the same unit of work as the business change (w.AddAuditAsync), so the change and
     its audit row are saved together or not at all (JSON: one locked write with rollback; Oracle: one transaction).
   - Identity comes only from the verified session (ClaimsPrincipal); nothing about the actor is taken from the request body.
   - Only allow-listed fields are compared; secrets are recorded as "changed", never their values. Photographs, full records,
     passwords, OTP codes, tokens, API keys and HR details are never stored.
   - Detailed approval / judging history stays in GALLERY_REVIEW_HISTORY; bulk actions get ONE summary row.
   - Reading and exporting is for Super Administrators only (AuditController). There is no edit / delete / clear. */
public static class AuditModules
{
    public const string Auth = "AUTH", Events = "EVENTS", Open = "OPEN_COMPETITIONS", Internal = "INTERNAL_COMPETITIONS", Approvals = "APPROVALS",
        Uploads = "UPLOADS", Judging = "JUDGING", Winners = "WINNERS", Website = "WEBSITE", Users = "USERS", Settings = "SETTINGS", Audit = "AUDIT", Branches = "BRANCH_DIRECTORY";
    public static readonly string[] All = { Auth, Events, Open, Internal, Approvals, Uploads, Judging, Winners, Website, Users, Settings, Branches, Audit };
    public static string Of(SubmissionKind k) => k switch { SubmissionKind.Event => Events, SubmissionKind.Open => Open, _ => Internal };
    public static string Noun(SubmissionKind k) => k switch { SubmissionKind.Event => "event", SubmissionKind.Open => "open competition", _ => "internal competition" };
}

public sealed class AuditService(IGalleryData db, ILogger<AuditService> log)
{
    private static readonly TimeSpan Colombo = TimeSpan.FromHours(5.5);
    public static string UtcNow() => DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ss'Z'", CultureInfo.InvariantCulture);

    /// <summary>A new audit row; the actor is the verified session user (or an explicit EPF for sign-in events).</summary>
    public static AdminAudit Entry(ClaimsPrincipal? user, string module, string action, string? referenceId, string description, JsonObject? changes = null, string? epf = null) => new()
    {
        EpfNo = epf ?? user?.EpfNo(), Module = module, Action = action, ReferenceId = referenceId,
        Description = description.Length > 300 ? description[..300] : description, ChangesJson = changes is { Count: > 0 } ? changes : null, CreatedAt = UtcNow()
    };

    /// <summary>Records one entry in its own unit of work (sign-in, sign-out, export, bulk summaries).</summary>
    public static Task LogAsync(IGalleryData db, ClaimsPrincipal? user, string module, string action, string? referenceId, string description, JsonObject? changes = null, string? epf = null) =>
        db.WriteAsync(async w => { await w.AddAuditAsync(Entry(user, module, action, referenceId, description, changes, epf)); return 0; });

    /* ---------------- changes ---------------- */
    private static string? Short(JsonNode? v) { if (v == null) return null; var s = v is JsonValue jv && jv.TryGetValue<string>(out var str) ? str : v.ToJsonString(); return s.Length > 160 ? s[..160] + "…" : s; }

    /// <summary>{ field: { old, new } } for the allow-listed fields that changed. Fields in <paramref name="nested"/> are compared one
    /// level deep (field.key); fields in <paramref name="opaque"/> only report "changed" (large or secret values).</summary>
    public static JsonObject Diff(JsonObject before, JsonObject after, IEnumerable<string> fields, ICollection<string>? nested = null, ICollection<string>? opaque = null)
    {
        var d = new JsonObject();
        foreach (var f in fields)
        {
            JsonNode? a = before[f], b = after[f];
            if (JsonNode.DeepEquals(a, b)) continue;
            if (opaque?.Contains(f) == true) { d[f] = "changed"; continue; }
            if (nested?.Contains(f) == true && a is JsonObject ao && b is JsonObject bo)
            {
                foreach (var k in ao.Select(x => x.Key).Union(bo.Select(x => x.Key)))
                    if (!JsonNode.DeepEquals(ao[k], bo[k])) d[f + "." + k] = new JsonObject { ["old"] = Short(ao[k]), ["new"] = Short(bo[k]) };
                continue;
            }
            d[f] = new JsonObject { ["old"] = Short(a), ["new"] = Short(b) };
        }
        return d;
    }

    public static JsonObject Change(object? oldValue, object? newValue) =>
        new() { ["old"] = JsonSerializer.SerializeToNode(oldValue), ["new"] = JsonSerializer.SerializeToNode(newValue) };

    /* ---------------- failed sign-in: rate-limited ---------------- */
    private static readonly ConcurrentDictionary<string, (DateTime Start, int Count)> Failed = new();

    /// <summary>A failed admin sign-in (identity not verified → epf_no null; the typed EPF is kept as attempted_epf). At most five
    /// entries per typed EPF per 15 minutes; the next one notes how many further attempts were not recorded individually.</summary>
    public static async Task FailedSignInAsync(IGalleryData db, string? typedEpf, string reasonCode)
    {
        var key = (typedEpf ?? "").Trim().ToUpperInvariant();
        if (key.Length > 20) key = key[..20];
        var now = DateTime.UtcNow; int suppressed = 0;
        var cur = Failed.AddOrUpdate(key, _ => (now, 1), (_, v) => now - v.Start > TimeSpan.FromMinutes(15) ? (now, 1) : (v.Start, v.Count + 1));
        if (cur.Count > 5) return;   // counted, not written
        if (cur.Count == 1 && Failed.TryGetValue(key + "|prev", out var prev)) { suppressed = Math.Max(0, prev.Count - 5); Failed.TryRemove(key + "|prev", out _); }
        if (cur.Count == 5) Failed[key + "|prev"] = cur;
        var changes = new JsonObject { ["attempted_epf"] = key.Length > 0 ? key : null, ["reason"] = reasonCode };
        if (suppressed > 0) changes["earlier_attempts_not_recorded"] = suppressed;
        await LogAsync(db, null, AuditModules.Auth, "ADMIN_LOGIN_FAILED", null, "Failed administration sign-in", changes);
    }

    /* ---------------- reading (Super Administrators) ---------------- */
    public sealed record Filter(string? Q, string? From, string? To, string? Epf, string? Module, string? Action, int Page = 1, int Size = 50);

    private static DateTime? Day(string? d, bool end) => DateTime.TryParseExact(d, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var x)
        ? DateTime.SpecifyKind(x.AddDays(end ? 1 : 0), DateTimeKind.Unspecified) - Colombo : null;   // Colombo calendar day → UTC bounds

    private async Task<(List<AdminAudit> Rows, Dictionary<string, string> Names)> FilteredAsync(Filter f)
    {
        var names = (await db.EmployeesAsync()).ToDictionary(e => e.EpfNo, e => e.EmployeeName, StringComparer.OrdinalIgnoreCase);
        DateTime? from = Day(f.From, false), to = Day(f.To, true);
        var q = f.Q?.Trim();
        var rows = (await db.AuditAsync()).Where(a =>
        {
            if (f.Epf is { Length: > 0 } && !string.Equals(a.EpfNo, f.Epf, StringComparison.OrdinalIgnoreCase)) return false;
            if (f.Module is { Length: > 0 } && a.Module != f.Module) return false;
            if (f.Action is { Length: > 0 } && a.Action != f.Action) return false;
            if (from != null || to != null)
            {
                if (!DateTime.TryParse(a.CreatedAt, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out var t)) return false;
                if (from != null && t < from) return false;
                if (to != null && t >= to) return false;
            }
            if (q is { Length: > 0 })
            {
                var name = a.EpfNo != null ? names.GetValueOrDefault(a.EpfNo) : null;
                if (!(a.Description.Contains(q, StringComparison.OrdinalIgnoreCase) || (a.EpfNo ?? "").Contains(q, StringComparison.OrdinalIgnoreCase)
                      || (name ?? "").Contains(q, StringComparison.OrdinalIgnoreCase) || (a.ReferenceId ?? "").Contains(q, StringComparison.OrdinalIgnoreCase))) return false;
            }
            return true;
        }).OrderByDescending(a => a.AuditId).ToList();
        return (rows, names);
    }

    private static object Shape(AdminAudit a, Dictionary<string, string> names) => new
    {
        audit_id = a.AuditId, epf_no = a.EpfNo, name = a.EpfNo != null ? names.GetValueOrDefault(a.EpfNo) : null, module = a.Module, action = a.Action,
        reference_id = a.ReferenceId, description = a.Description, changes_json = a.ChangesJson, created_at = a.CreatedAt
    };

    public async Task<object> QueryAsync(Filter f)
    {
        var size = f.Size is 25 or 50 or 100 ? f.Size : 50;
        var (rows, names) = await FilteredAsync(f);
        var pages = Math.Max(1, (rows.Count + size - 1) / size); var page = Math.Clamp(f.Page, 1, pages);
        var all = await db.AuditAsync();
        return new
        {
            total = rows.Count, page, size, pages,
            items = rows.Skip((page - 1) * size).Take(size).Select(a => Shape(a, names)),
            admins = all.Where(a => a.EpfNo != null).Select(a => a.EpfNo!).Distinct(StringComparer.OrdinalIgnoreCase).Select(e => new { epf_no = e, name = names.GetValueOrDefault(e) }).OrderBy(x => x.name ?? x.epf_no),
            actions = all.Select(a => a.Action).Distinct().OrderBy(x => x)
        };
    }

    /// <summary>Today's figures (Asia/Colombo calendar day).</summary>
    public async Task<object> SummaryAsync()
    {
        var today = DateTime.UtcNow.Add(Colombo).ToString("yyyy-MM-dd");
        var (rows, _) = await FilteredAsync(new Filter(null, today, today, null, null, null));
        return new
        {
            today = rows.Count, admins_today = rows.Where(a => a.EpfNo != null).Select(a => a.EpfNo).Distinct(StringComparer.OrdinalIgnoreCase).Count(),
            approvals_today = rows.Count(a => a.Module == AuditModules.Approvals || a.Action == "UPLOAD_AND_APPROVE"),
            publishing_today = rows.Count(a => a.Action.Contains("PUBLISH") || a.Action.Contains("HIDE_RESULTS"))
        };
    }

    /// <summary>CSV of every row matching the filter (not just one page); cells that a spreadsheet would treat as a formula are
    /// prefixed with an apostrophe. The export itself is audited.</summary>
    public async Task<byte[]> ExportAsync(Filter f, ClaimsPrincipal user)
    {
        var (rows, names) = await FilteredAsync(f);
        static string Cell(string? v)
        {
            v ??= "";
            if (v.Length > 0 && "=+-@\t\r".Contains(v[0])) v = "'" + v;
            return "\"" + v.Replace("\"", "\"\"") + "\"";
        }
        var sb = new StringBuilder("Date and time (Asia/Colombo),Administrator EPF,Administrator name,Module,Action,Reference ID,Description\r\n");
        foreach (var a in rows)
        {
            var when = DateTime.TryParse(a.CreatedAt, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out var t) ? t.Add(Colombo).ToString("yyyy-MM-dd HH:mm:ss") : a.CreatedAt;
            sb.Append(string.Join(",", Cell(when), Cell(a.EpfNo), Cell(a.EpfNo != null ? names.GetValueOrDefault(a.EpfNo) : "Unverified sign-in"), Cell(a.Module), Cell(a.Action), Cell(a.ReferenceId), Cell(a.Description))).Append("\r\n");
        }
        var filters = new JsonObject { ["rows"] = rows.Count, ["q"] = f.Q, ["from"] = f.From, ["to"] = f.To, ["epf"] = f.Epf, ["module"] = f.Module, ["action"] = f.Action };
        foreach (var k in filters.Where(x => x.Value == null).Select(x => x.Key).ToList()) filters.Remove(k);
        await LogAsync(db, user, AuditModules.Audit, "AUDIT_EXPORT", null, $"Exported {rows.Count} audit record{(rows.Count == 1 ? "" : "s")} (CSV)", filters);
        log.LogInformation("Audit export: {Rows} rows", rows.Count);
        return Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(sb.ToString())).ToArray();
    }
}
