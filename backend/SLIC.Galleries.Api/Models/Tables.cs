using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace SLIC.Galleries.Api.Models;

/* One class per GALLERY_ table. Property names are the stored snake_case column names (JsonPropertyName), so the JSON files and
   the future Oracle columns stay exactly as documented in docs/database-schema.md. Settings columns (*_settings_json, *_json
   objects) are kept as JsonObject: their content is owned by the screens that edit them and is stored unchanged.
   Every row keeps properties this code does not know about (Extra), so nothing is lost on a read-modify-write. */

public abstract class Row
{
    [JsonExtensionData] public Dictionary<string, JsonElement>? Extra { get; set; }
}

public sealed class AdminUser : Row
{
    [JsonPropertyName("admin_user_id")] public int AdminUserId { get; set; }
    [JsonPropertyName("epf_no")] public string EpfNo { get; set; } = "";
    [JsonPropertyName("role")] public string? Role { get; set; }
    [JsonPropertyName("permissions_json")] public JsonObject? PermissionsJson { get; set; }
    [JsonPropertyName("is_active")] public bool IsActive { get; set; } = true;
    [JsonPropertyName("created_at")] public string? CreatedAt { get; set; }
    [JsonPropertyName("updated_at")] public string? UpdatedAt { get; set; }

    /// <summary>Roles from permissions_json.roles, falling back to the single role column.</summary>
    public IReadOnlyList<string> Roles() =>
        PermissionsJson?["roles"] is JsonArray a ? a.Select(x => x?.GetValue<string>() ?? "").Where(x => x != "").ToList()
        : Role is { Length: > 0 } ? new[] { Role } : Array.Empty<string>();
}

public sealed class Category : Row
{
    [JsonPropertyName("category_id")] public int CategoryId { get; set; }
    [JsonPropertyName("category_name")] public string CategoryName { get; set; } = "";
    [JsonPropertyName("category_color")] public string? CategoryColor { get; set; }
    [JsonPropertyName("category_icon")] public string? CategoryIcon { get; set; }
    [JsonPropertyName("display_order")] public int DisplayOrder { get; set; }
    [JsonPropertyName("is_active")] public bool IsActive { get; set; } = true;
}

public sealed class Department : Row
{
    [JsonPropertyName("department_id")] public string DepartmentId { get; set; } = "";
    [JsonPropertyName("department_name")] public string DepartmentName { get; set; } = "";
    [JsonPropertyName("is_active")] public bool IsActive { get; set; } = true;
}

public sealed class Employee : Row
{
    [JsonPropertyName("epf_no")] public string EpfNo { get; set; } = "";
    [JsonPropertyName("employee_name")] public string EmployeeName { get; set; } = "";
    [JsonPropertyName("email")] public string? Email { get; set; }
    [JsonPropertyName("mobile_no")] public string? MobileNo { get; set; }
    [JsonPropertyName("branch_id")] public string? BranchId { get; set; }
    [JsonPropertyName("department_id")] public string? DepartmentId { get; set; }
    [JsonPropertyName("employee_status")] public string? EmployeeStatus { get; set; }         // ACTIVE / INACTIVE (INACTIVE when the employee details API no longer returns the person)
    [JsonPropertyName("total_uploaded_photos")] public int TotalUploadedPhotos { get; set; }   // photographs this employee has uploaded (all statuses)
    [JsonPropertyName("last_login_at")] public string? LastLoginAt { get; set; }               // last sign-in to the Admin or Employee portal
    [JsonPropertyName("source_cost_center")] public string? SourceCostCenter { get; set; }    // the cost centre HR last returned
    [JsonPropertyName("manual_org_mapping")] public bool ManualOrgMapping { get; set; }        // branch / department chosen by an administrator
}

public sealed class RegionBranch : Row
{
    [JsonPropertyName("branch_id")] public string BranchId { get; set; } = "";
    [JsonPropertyName("branch_code")] public string? BranchCode { get; set; }
    [JsonPropertyName("branch_name")] public string BranchName { get; set; } = "";
    [JsonPropertyName("region_name")] public string? RegionName { get; set; }
    [JsonPropertyName("branch_manager")] public string? BranchManager { get; set; }       // EPF (from the corporate branch directory); null = not assigned
    [JsonPropertyName("regional_manager")] public string? RegionalManager { get; set; }   // EPF; null = not assigned
    [JsonPropertyName("branch_aliases")] public List<string>? BranchAliases { get; set; }  // confirmed alternative names (cost-centre matching); kept by the sync
    [JsonPropertyName("location")] public List<double>? Location { get; set; }             // [latitude, longitude] for the public branch map; kept by the sync (BranchLocations)
    [JsonPropertyName("is_active")] public bool IsActive { get; set; } = true;
    [JsonPropertyName("updated_at")] public string? UpdatedAt { get; set; }
}

/// <summary>Columns shared by events and competitions (the "parent" of submissions and photograph folders).</summary>
public abstract class GalleryRecord : Row
{
    [JsonPropertyName("slug"), JsonPropertyOrder(10)] public string Slug { get; set; } = "";
    [JsonPropertyName("description"), JsonPropertyOrder(20)] public string? Description { get; set; }
    [JsonPropertyName("category_id"), JsonPropertyOrder(30)] public int? CategoryId { get; set; }
    [JsonPropertyName("cover_image_path"), JsonPropertyOrder(40)] public string? CoverImagePath { get; set; }
    [JsonPropertyName("banner_image_path"), JsonPropertyOrder(50)] public string? BannerImagePath { get; set; }
    [JsonPropertyName("submission_start_at"), JsonPropertyOrder(80)] public string? SubmissionStartAt { get; set; }
    [JsonPropertyName("submission_end_at"), JsonPropertyOrder(90)] public string? SubmissionEndAt { get; set; }
    [JsonPropertyName("participation_settings_json"), JsonPropertyOrder(100)] public JsonObject ParticipationSettingsJson { get; set; } = new();
    [JsonPropertyName("submission_settings_json"), JsonPropertyOrder(110)] public JsonObject SubmissionSettingsJson { get; set; } = new();
    [JsonPropertyName("approval_settings_json"), JsonPropertyOrder(120)] public JsonObject ApprovalSettingsJson { get; set; } = new();
    [JsonPropertyName("appearance_settings_json"), JsonPropertyOrder(140)] public JsonObject AppearanceSettingsJson { get; set; } = new();
    [JsonPropertyName("pending_folder_path"), JsonPropertyOrder(150)] public string PendingFolderPath { get; set; } = "";
    [JsonPropertyName("approved_folder_path"), JsonPropertyOrder(160)] public string ApprovedFolderPath { get; set; } = "";
    [JsonPropertyName("rejected_folder_path"), JsonPropertyOrder(170)] public string RejectedFolderPath { get; set; } = "";
    [JsonPropertyName("publish_status"), JsonPropertyOrder(180)] public string PublishStatus { get; set; } = "DRAFT";
    [JsonPropertyName("published_at"), JsonPropertyOrder(190)] public string? PublishedAt { get; set; }
    [JsonPropertyName("created_by"), JsonPropertyOrder(200)] public string? CreatedBy { get; set; }
    [JsonPropertyName("created_at"), JsonPropertyOrder(210)] public string? CreatedAt { get; set; }
    [JsonPropertyName("updated_by"), JsonPropertyOrder(220)] public string? UpdatedBy { get; set; }
    [JsonPropertyName("updated_at"), JsonPropertyOrder(230)] public string? UpdatedAt { get; set; }
    /// <summary>Public cache revision (Oracle column; incremented when the published content of this record changes). Not written to the JSON files.</summary>
    [JsonPropertyName("publication_version"), JsonPropertyOrder(240), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)] public int PublicationVersion { get; set; }

    [JsonIgnore] public abstract string Id { get; }
    [JsonIgnore] public abstract string Name { get; }
    [JsonIgnore] public abstract SubmissionKind Kind { get; }
    [JsonIgnore] public bool IsPublished => PublishStatus == "PUBLISHED";
    /// <summary>ARCHIVED: kept with all photographs, submissions and history, but off the public website and closed to submissions.</summary>
    [JsonIgnore] public bool IsArchived => PublishStatus == "ARCHIVED";

    public string FolderOf(PhotoStatus s) => s switch
    {
        PhotoStatus.Pending => PendingFolderPath,
        PhotoStatus.Approved => ApprovedFolderPath,
        _ => RejectedFolderPath
    };
}

public sealed class GalleryEvent : GalleryRecord
{
    [JsonPropertyName("event_id"), JsonPropertyOrder(0)] public string EventId { get; set; } = "";
    [JsonPropertyName("event_name"), JsonPropertyOrder(5)] public string EventName { get; set; } = "";
    [JsonPropertyName("event_start_date"), JsonPropertyOrder(60)] public string? EventStartDate { get; set; }
    [JsonPropertyName("event_end_date"), JsonPropertyOrder(70)] public string? EventEndDate { get; set; }
    [JsonIgnore] public override string Id => EventId;
    [JsonIgnore] public override string Name => EventName;
    [JsonIgnore] public override SubmissionKind Kind => SubmissionKind.Event;
}

public sealed class Competition : GalleryRecord
{
    [JsonPropertyName("competition_id"), JsonPropertyOrder(0)] public string CompetitionId { get; set; } = "";
    [JsonPropertyName("competition_type"), JsonPropertyOrder(1)] public string CompetitionType { get; set; } = "OPEN";   // OPEN | INTERNAL
    [JsonPropertyName("competition_name"), JsonPropertyOrder(5)] public string CompetitionName { get; set; } = "";
    [JsonPropertyName("competition_start_date"), JsonPropertyOrder(60)] public string? CompetitionStartDate { get; set; }
    [JsonPropertyName("competition_end_date"), JsonPropertyOrder(70)] public string? CompetitionEndDate { get; set; }
    [JsonPropertyName("judging_settings_json"), JsonPropertyOrder(125)] public JsonObject JudgingSettingsJson { get; set; } = new();
    [JsonPropertyName("winners_json"), JsonPropertyOrder(130)] public List<Winner> WinnersJson { get; set; } = new();
    [JsonIgnore] public override string Id => CompetitionId;
    [JsonIgnore] public override string Name => CompetitionName;
    [JsonIgnore] public override SubmissionKind Kind => CompetitionType == "INTERNAL" ? SubmissionKind.Internal : SubmissionKind.Open;
    /// <summary>Winners show publicly only when the results are public and confirmed (older competitions without a status count as confirmed).</summary>
    [JsonIgnore] public bool ResultsPublic => (JudgingSettingsJson["results_public"] is not JsonValue v || !v.TryGetValue<bool>(out var b) || b)
        && !(JudgingSettingsJson["results_status"] is JsonValue s && s.ToString() is "draft" or "none");
}

public sealed class Winner : Row
{
    [JsonPropertyName("submission_id")] public long SubmissionId { get; set; }
    [JsonPropertyName("file_name")] public string FileName { get; set; } = "";
    [JsonPropertyName("category_id"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public JsonNode? CategoryId { get; set; }
    [JsonPropertyName("award_name")] public string AwardName { get; set; } = "";
    [JsonPropertyName("award_rank"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public int? AwardRank { get; set; }
    [JsonPropertyName("award_group"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? AwardGroup { get; set; }
    [JsonPropertyName("is_featured"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)] public bool IsFeatured { get; set; }
}

/// <summary>One photograph inside pending_images_json / approved_images_json / rejected_images_json. Kept minimal.</summary>
public sealed class SubmissionImage : Row
{
    [JsonPropertyName("file_name")] public string FileName { get; set; } = "";
    [JsonPropertyName("category_id"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public JsonNode? CategoryId { get; set; }
    [JsonPropertyName("caption"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? Caption { get; set; }
    [JsonPropertyName("width"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public int? Width { get; set; }
    [JsonPropertyName("height"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public int? Height { get; set; }
    /// <summary>Pending only: the approval level the photograph is waiting for (1 = first).</summary>
    [JsonPropertyName("approval_level"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public int? ApprovalLevel { get; set; }
    /// <summary>Kept for photographs whose uploader differs from the batch (and older records); new uploads record the uploader once, on the submission row.</summary>
    [JsonPropertyName("uploaded_by"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? UploadedBy { get; set; }
}

/// <summary>A row of one of the three submission tables: one batch of photographs from one person.</summary>
public abstract class Submission : Row
{
    [JsonPropertyName("submission_id"), JsonPropertyOrder(0)] public long SubmissionId { get; set; }
    [JsonPropertyName("pending_images_json"), JsonPropertyOrder(60)] public List<SubmissionImage> PendingImagesJson { get; set; } = new();
    [JsonPropertyName("approved_images_json"), JsonPropertyOrder(61)] public List<SubmissionImage> ApprovedImagesJson { get; set; } = new();
    [JsonPropertyName("rejected_images_json"), JsonPropertyOrder(62)] public List<SubmissionImage> RejectedImagesJson { get; set; } = new();
    [JsonPropertyName("submitted_at"), JsonPropertyOrder(70)] public string? SubmittedAt { get; set; }
    [JsonPropertyName("updated_at"), JsonPropertyOrder(71)] public string? UpdatedAt { get; set; }
    /// <summary>Administrative upload (Admin → Upload Media): the administrator who uploaded this batch; absent for self-service uploads.</summary>
    [JsonPropertyName("uploaded_by"), JsonPropertyOrder(72), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? UploadedBy { get; set; }
    /// <summary>true when an administrator uploaded the batch (Admin → Upload Media); false for self-service submissions.</summary>
    [JsonPropertyName("is_admin_upload"), JsonPropertyOrder(73)] public bool IsAdminUpload { get; set; }

    [JsonIgnore] public abstract string ParentId { get; }

    public List<SubmissionImage> Images(PhotoStatus s) => s switch
    {
        PhotoStatus.Pending => PendingImagesJson,
        PhotoStatus.Approved => ApprovedImagesJson,
        _ => RejectedImagesJson
    };

    public PhotoStatus? StatusOf(string fileName)
    {
        foreach (var s in Enum.GetValues<PhotoStatus>()) if (Images(s).Any(i => i.FileName == fileName)) return s;
        return null;
    }
}

/// <summary>Employee submissions keep branch and department as they were at the time of submission (never updated on transfer).</summary>
public abstract class EmployeeSubmission : Submission
{
    [JsonPropertyName("epf_no"), JsonPropertyOrder(10)] public string? EpfNo { get; set; }
    [JsonPropertyName("branch_id"), JsonPropertyOrder(11)] public string? BranchId { get; set; }
    [JsonPropertyName("department_id"), JsonPropertyOrder(12)] public string? DepartmentId { get; set; }
}

public sealed class EventSubmission : EmployeeSubmission
{
    [JsonPropertyName("event_id"), JsonPropertyOrder(1)] public string EventId { get; set; } = "";
    [JsonIgnore] public override string ParentId => EventId;
}

public sealed class InternalSubmission : EmployeeSubmission
{
    [JsonPropertyName("competition_id"), JsonPropertyOrder(1)] public string CompetitionId { get; set; } = "";
    [JsonPropertyName("participant_details_json"), JsonPropertyOrder(20)] public JsonObject ParticipantDetailsJson { get; set; } = new();
    [JsonIgnore] public override string ParentId => CompetitionId;
}

public sealed class OpenSubmission : Submission
{
    [JsonPropertyName("competition_id"), JsonPropertyOrder(1)] public string CompetitionId { get; set; } = "";
    [JsonPropertyName("participant_name"), JsonPropertyOrder(10)] public string? ParticipantName { get; set; }
    [JsonPropertyName("mobile_no"), JsonPropertyOrder(11)] public string? MobileNo { get; set; }
    [JsonPropertyName("email"), JsonPropertyOrder(12)] public string? Email { get; set; }
    [JsonPropertyName("participant_details_json"), JsonPropertyOrder(20)] public JsonObject ParticipantDetailsJson { get; set; } = new();
    [JsonIgnore] public override string ParentId => CompetitionId;
}

/// <summary>One administrative action (GALLERY_ADMIN_AUDIT) — append-only; see Services/AuditService.cs.</summary>
public sealed class AdminAudit : Row
{
    [JsonPropertyName("audit_id")] public long AuditId { get; set; }
    [JsonPropertyName("epf_no")] public string? EpfNo { get; set; }
    [JsonPropertyName("module")] public string Module { get; set; } = "";
    [JsonPropertyName("action")] public string Action { get; set; } = "";
    [JsonPropertyName("reference_id")] public string? ReferenceId { get; set; }
    [JsonPropertyName("description")] public string Description { get; set; } = "";
    [JsonPropertyName("changes_json")] public JsonObject? ChangesJson { get; set; }
    [JsonPropertyName("created_at")] public string CreatedAt { get; set; } = "";   // UTC (…Z)
}

public sealed class ReviewHistory : Row
{
    [JsonPropertyName("review_id")] public long ReviewId { get; set; }
    [JsonPropertyName("submission_type")] public string SubmissionType { get; set; } = "";   // EVENT | OPEN | INTERNAL
    [JsonPropertyName("submission_id")] public long SubmissionId { get; set; }
    [JsonPropertyName("file_name")] public string FileName { get; set; } = "";
    [JsonPropertyName("review_type")] public string ReviewType { get; set; } = "";           // APPROVAL | JUDGING | UPLOAD (administrative upload audit)
    [JsonPropertyName("review_level")] public int? ReviewLevel { get; set; }
    [JsonPropertyName("reviewer_id")] public string? ReviewerId { get; set; }
    [JsonPropertyName("decision")] public string Decision { get; set; } = "";
    [JsonPropertyName("score")] public double? Score { get; set; }
    [JsonPropertyName("remarks")] public string? Remarks { get; set; }
    [JsonPropertyName("reviewed_at")] public string? ReviewedAt { get; set; }
}

/// <summary>One application setting (key / value). Known keys: SettingKeys.</summary>
public sealed class GallerySetting : Row
{
    [JsonPropertyName("setting_key")] public string SettingKey { get; set; } = "";
    [JsonPropertyName("setting_value")] public string? SettingValue { get; set; }
    [JsonPropertyName("updated_by")] public string? UpdatedBy { get; set; }
    [JsonPropertyName("updated_at")] public string? UpdatedAt { get; set; }
}

public static class SettingKeys
{
    public const string ShowCategoryFilter = "showCategoryFilter", ShowDepartmentFilter = "showDepartmentFilter", EmployeeDetailsApiKey = "employeDetailsApiKey";
    /// <summary>Public Gallery Settings: the Branch Explorer, and whether the main Gallery also shows published competitions' approved photographs.</summary>
    public const string ShowBranchExplorer = "showBranchExplorer", IncludeInternalInGallery = "includeInternalCompetitionsInGallery", IncludeOpenInGallery = "includeOpenCompetitionsInGallery";
    /// <summary>Value of a true/false setting that was never saved (keeps the website as it was).</summary>
    public static bool DefaultOf(string key) => key is not (IncludeInternalInGallery or IncludeOpenInGallery);
    /// <summary>Settings only a Super Administrator may see or change (API credentials). Never sent to the public site.</summary>
    public static readonly string[] SuperAdminOnly = { EmployeeDetailsApiKey };
    public static readonly string[] Booleans = { ShowCategoryFilter, ShowDepartmentFilter, ShowBranchExplorer, IncludeInternalInGallery, IncludeOpenInGallery };
    public static readonly string[] All = { ShowCategoryFilter, ShowDepartmentFilter, ShowBranchExplorer, IncludeInternalInGallery, IncludeOpenInGallery, EmployeeDetailsApiKey };
    public static bool Bool(IEnumerable<GallerySetting> s, string key, bool? fallback = null) =>
        s.FirstOrDefault(x => x.SettingKey == key)?.SettingValue is { } v ? !string.Equals(v, "false", StringComparison.OrdinalIgnoreCase) : fallback ?? DefaultOf(key);
}

public sealed class SliderImage : Row
{
    [JsonPropertyName("source_type")] public string SourceType { get; set; } = "";   // EVENT | OPEN_COMPETITION | INTERNAL_COMPETITION | CUSTOM
    [JsonPropertyName("source_id"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? SourceId { get; set; }
    [JsonPropertyName("file_name")] public string FileName { get; set; } = "";
}

public sealed class WebsiteContent : Row
{
    [JsonPropertyName("website_content_id")] public int WebsiteContentId { get; set; }
    [JsonPropertyName("page_key")] public string PageKey { get; set; } = "";
    [JsonPropertyName("page_title")] public string? PageTitle { get; set; }
    [JsonPropertyName("slider_enabled")] public bool SliderEnabled { get; set; } = true;
    [JsonPropertyName("slider_settings_json")] public JsonObject SliderSettingsJson { get; set; } = new();
    [JsonPropertyName("slider_images_json")] public List<SliderImage> SliderImagesJson { get; set; } = new();
    [JsonPropertyName("featured_content_json")] public JsonObject FeaturedContentJson { get; set; } = new();
    [JsonPropertyName("section_settings_json")] public JsonObject SectionSettingsJson { get; set; } = new();
    [JsonPropertyName("appearance_settings_json")] public JsonObject AppearanceSettingsJson { get; set; } = new();
    [JsonPropertyName("updated_by")] public string? UpdatedBy { get; set; }
    [JsonPropertyName("updated_at")] public string? UpdatedAt { get; set; }
    /// <summary>Public cache revision (Oracle column; incremented when the published page content changes). Not written to the JSON files.</summary>
    [JsonPropertyName("publication_version"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)] public int PublicationVersion { get; set; }
}

public enum PhotoStatus { Pending, Approved, Rejected }

public enum SubmissionKind { Event, Open, Internal }

public static class SubmissionKinds
{
    /// <summary>review_history.submission_type value.</summary>
    public static string Code(this SubmissionKind k) => k switch { SubmissionKind.Event => "EVENT", SubmissionKind.Open => "OPEN", _ => "INTERNAL" };
    /// <summary>website_content.slider_images_json source_type value.</summary>
    public static string SourceType(this SubmissionKind k) => k switch { SubmissionKind.Event => "EVENT", SubmissionKind.Open => "OPEN_COMPETITION", _ => "INTERNAL_COMPETITION" };
    public static string Folder(this PhotoStatus s) => s.ToString().ToLowerInvariant();
}
