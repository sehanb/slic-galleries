using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Data;

/// <summary>The 14 GALLERY_ tables (Oracle schema SLIC_MARKETING) and the row type of each; Options = the JSON settings used for the
/// JSON columns (CLOBs) and for reading the archived migration source files.</summary>
public static class GalleryTables
{
    public const string AdminUsers = "GALLERY_ADMIN_USERS", Categories = "GALLERY_CATEGORIES", Competitions = "GALLERY_COMPETITIONS",
        Departments = "GALLERY_DEPARTMENTS", Employees = "GALLERY_EMPLOYEES", Events = "GALLERY_EVENTS", EventSubmissions = "GALLERY_EVENT_SUBMISSIONS",
        InternalSubmissions = "GALLERY_INTERNAL_SUBMISSIONS", OpenSubmissions = "GALLERY_OPEN_SUBMISSIONS", RegionBranch = "GALLERY_REGION_BRANCH",
        ReviewHistory = "GALLERY_REVIEW_HISTORY", Settings = "GALLERY_SETTINGS", WebsiteContent = "GALLERY_WEBSITE_CONTENT", AdminAudit = "GALLERY_ADMIN_AUDIT";

    public static readonly IReadOnlyDictionary<Type, string> ByType = new Dictionary<Type, string>
    {
        [typeof(AdminUser)] = AdminUsers, [typeof(Category)] = Categories, [typeof(Competition)] = Competitions, [typeof(Department)] = Departments,
        [typeof(Employee)] = Employees, [typeof(GalleryEvent)] = Events, [typeof(EventSubmission)] = EventSubmissions,
        [typeof(InternalSubmission)] = InternalSubmissions, [typeof(OpenSubmission)] = OpenSubmissions, [typeof(RegionBranch)] = RegionBranch,
        [typeof(ReviewHistory)] = ReviewHistory, [typeof(GallerySetting)] = Settings, [typeof(WebsiteContent)] = WebsiteContent, [typeof(Models.AdminAudit)] = AdminAudit
    };

    public static string SubmissionTable(SubmissionKind k) => k switch
    {
        SubmissionKind.Event => EventSubmissions, SubmissionKind.Open => OpenSubmissions, _ => InternalSubmissions
    };

    public static Type SubmissionType(SubmissionKind k) => k switch
    {
        SubmissionKind.Event => typeof(EventSubmission), SubmissionKind.Open => typeof(OpenSubmission), _ => typeof(InternalSubmission)
    };

    /// <summary>Same layout as the existing files: 2-space indent, readable non-ASCII text (·, –, …), nulls kept.</summary>
    public static readonly JsonSerializerOptions Options = new()
    {
        WriteIndented = true,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        DefaultIgnoreCondition = JsonIgnoreCondition.Never,
        NumberHandling = JsonNumberHandling.Strict
    };
}
