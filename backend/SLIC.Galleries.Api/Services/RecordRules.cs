using System.Text.Json.Nodes;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Services;

/* Reads the business rules stored in an event / competition's settings columns (snake_case, as saved by the admin screens).
   Missing values fall back to the same defaults the admin screens use.

   participation_settings_json
     aud           all | branches | regions | selbranches | depts | ho | people     who may take part (employees)
     regions       [region_name]        branch_list [branch_id]        dept_list [department name or id]     people [EPF no or name]
     online        false = online submissions switched off
     max           photographs per unit (0 / missing = no limit; general upload mode)
     scope         employee | branch | department | participant        what the limit counts per
     reviewers     [EPF no or name]     judges [EPF no or name]
     approval      { mode: any | all | min, min }
   submission_settings_json
     categories    [{ id, name, max, min, age_min, age_max, archived }]   upload_mode: category | general
   approval_settings_json
     levels        number of approval levels (default 1) */
public static class RecordRules
{
    private static string? Str(JsonObject o, string key) => o[key] is JsonValue v && v.TryGetValue<string>(out var s) ? s : o[key] is JsonValue n ? n.ToString() : null;
    private static int? Int(JsonObject o, string key) =>
        o[key] is JsonValue v && (v.TryGetValue<int>(out var i) || (v.TryGetValue<double>(out var d) && (i = (int)d) == i) || (v.TryGetValue<string>(out var s) && int.TryParse(s, out i))) ? i : null;
    private static List<string> List(JsonObject o, string key) => o[key] is JsonArray a ? a.Where(x => x != null).Select(x => x!.ToString()).ToList() : new();

    public static string Audience(GalleryRecord r) => Str(r.ParticipationSettingsJson, "aud") ?? "all";
    public static List<string> Regions(GalleryRecord r) => List(r.ParticipationSettingsJson, "regions");
    public static List<string> BranchList(GalleryRecord r) => List(r.ParticipationSettingsJson, "branch_list");
    public static List<string> DeptList(GalleryRecord r) => List(r.ParticipationSettingsJson, "dept_list");
    public static List<string> People(GalleryRecord r) => List(r.ParticipationSettingsJson, "people");
    public static List<string> Reviewers(GalleryRecord r) => List(r.ParticipationSettingsJson, "reviewers");
    public static List<string> Judges(GalleryRecord r) => List(r.ParticipationSettingsJson, "judges");
    public static bool OnlineOpen(GalleryRecord r) => r.ParticipationSettingsJson["online"] is not JsonValue v || !v.TryGetValue<bool>(out var b) || b;
    /// <summary>The general upload limit; when a record never set one, the default the admin always showed (events 20, competitions 1).</summary>
    public static int MaxPhotos(GalleryRecord r) => Int(r.ParticipationSettingsJson, "max") ?? Int(r.ParticipationSettingsJson, "max_photos")
        ?? (r.ParticipationSettingsJson.ContainsKey("max") ? 0 : r.Kind == SubmissionKind.Event ? 20 : 1);
    /// <summary>The allowance unit implied by the participation type: all employees / selected employees → each employee;
    /// all or selected branches → each branch; selected regions → each region; selected departments → each department;
    /// Head Office → Head Office as one group. Open competitions: each participant.</summary>
    public static string DerivedScope(GalleryRecord r) => r.Kind == SubmissionKind.Open ? "participant" : Audience(r) switch
    {
        "branches" or "selbranches" => "branch", "regions" => "region", "depts" => "department", "ho" => "headoffice", _ => "employee"
    };
    /// <summary>The unit a limit applies to. The admin saves the derived unit; a different stored value (an older record) is kept
    /// as it is — never silently reinterpreted — until an administrator switches it in the settings.</summary>
    public static string LimitScope(GalleryRecord r) => Str(r.ParticipationSettingsJson, "scope") ?? DerivedScope(r);

    public static int ApprovalLevels(GalleryRecord r) => Math.Max(1, Int(r.ApprovalSettingsJson, "levels") ?? 1);
    public static (string mode, int min) ApprovalRule(GalleryRecord r)
    {
        var a = r.ParticipationSettingsJson["approval"] as JsonObject ?? r.ApprovalSettingsJson;
        return (Str(a, "mode") ?? "any", Math.Max(1, Int(a, "min") ?? 2));
    }

    public sealed record UploadCategory(string Id, string Name, int Max, int? AgeMin, int? AgeMax, bool Required = false, int? Min = null, string? Note = null);

    public static List<UploadCategory> ActiveCategories(GalleryRecord r) =>
        (r.SubmissionSettingsJson["categories"] as JsonArray ?? new JsonArray()).OfType<JsonObject>()
            .Where(c => !(c["archived"] is JsonValue a && a.TryGetValue<bool>(out var x) && x))
            .Select(c => new UploadCategory(c["id"]?.ToString() ?? "", Str(c, "name") ?? "", Int(c, "max") ?? (r.Kind == SubmissionKind.Event ? 10 : 1),
                Int(c, "age_min") ?? Int(c, "ageMin"), Int(c, "age_max") ?? Int(c, "ageMax"),
                c["required"] is JsonValue rq && rq.TryGetValue<bool>(out var req) && req, Int(c, "min"), Str(c, "note")))
            .Where(c => c.Id != "").ToList();

    public static bool CategoryMode(GalleryRecord r) => (Str(r.SubmissionSettingsJson, "upload_mode") ?? (ActiveCategories(r).Count > 0 ? "category" : "general")) == "category";

    /// <summary>The submission window as the admin screens use it: the stored dates, or — when a record has none — the defaults the
    /// admin always assumed (events: from the event date for 30 days; competitions: 45 days before to 5 days before the date;
    /// without any date, the record's year from 1 January). Explicit dates are never changed.</summary>
    public static (string? open, string? close) Window(GalleryRecord r)
    {
        static string? Day(string? d) => d is { Length: >= 10 } ? d[..10] : null;
        static string Add(string day, int n) => DateTime.ParseExact(day, "yyyy-MM-dd", null).AddDays(n).ToString("yyyy-MM-dd");
        // no date at all: 1 January of the record's year (appearance year), as the static admin assumed
        var start = (r is GalleryEvent e ? Day(e.EventStartDate) : Day((r as Competition)?.CompetitionStartDate))
            ?? (Int(r.AppearanceSettingsJson, "year") is int y ? $"{y:0000}-01-01" : null);
        var open = r.SubmissionStartAt is { Length: > 0 } o ? o[..Math.Min(16, o.Length)] : start == null ? null : r is GalleryEvent ? start + "T09:00" : Add(start, -45) + "T09:00";
        var close = r.SubmissionEndAt is { Length: > 0 } c ? c[..Math.Min(16, c.Length)] : start == null ? null : r is GalleryEvent ? Add(start, 30) + "T17:00" : Add(start, -5) + "T17:00";
        return (open, close);
    }

    /// <summary>Upload window: Open, Upcoming or Closed (Sri Lanka time) — the same rule as the admin screens.</summary>
    public static string SubmissionStatus(GalleryRecord r, DateTimeOffset? now = null)
    {
        var t = (now ?? DateTimeOffset.UtcNow).ToOffset(TimeSpan.FromHours(5.5)).ToString("yyyy-MM-ddTHH:mm");
        if (r.IsArchived) return "Closed";   // submissions follow the submission period only (employees always sign in)
        var (open, close) = Window(r);
        if (open == null) return close != null && string.CompareOrdinal(t, close) > 0 ? "Closed" : "Upcoming";
        if (string.CompareOrdinal(t, open) < 0) return "Upcoming";
        if (close != null && string.CompareOrdinal(t, close) > 0) return "Closed";
        return "Open";
    }

    /// <summary>The photo editor settings the upload screens use.</summary>
    public static object EditorSettings(GalleryRecord r)
    {
        bool B(string k, bool d) => r.SubmissionSettingsJson[k] is JsonValue v && v.TryGetValue<bool>(out var b) ? b : d;
        // defaults as the static editor: events enhance automatically; competitions only when the organisers switch it on
        var enabled = B("photo_enhancement_enabled", true);
        return new { enabled, auto = enabled && B("auto_enhance_default", r.Kind == SubmissionKind.Event), manual = enabled && B("manual_editing_enabled", true) };
    }
}
