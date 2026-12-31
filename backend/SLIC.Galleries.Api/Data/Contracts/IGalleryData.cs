using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Data.Contracts;

/* The one data-access contract the business services use. It speaks in GALLERY_ rows and the questions the application asks
   (by event / competition, by submission, by employee), never in files — so the JSON store (Data/Json) can be replaced by the
   Oracle store (Data/Oracle, see docs/architecture.md) without changing services, controllers or the React app.

   Reads return shared, cached snapshots: treat them as read-only. Every change goes through WriteAsync, which runs one unit of
   work at a time and saves all of it or none of it. */
public interface IGalleryData
{
    Task<IReadOnlyList<GalleryEvent>> EventsAsync(CancellationToken ct = default);
    Task<IReadOnlyList<Competition>> CompetitionsAsync(CancellationToken ct = default);
    Task<GalleryRecord?> RecordAsync(SubmissionKind? kind, string id, CancellationToken ct = default);

    Task<IReadOnlyList<RegionBranch>> BranchesAsync(CancellationToken ct = default);
    Task<IReadOnlyList<Department>> DepartmentsAsync(CancellationToken ct = default);
    Task<IReadOnlyList<Category>> CategoriesAsync(CancellationToken ct = default);
    Task<IReadOnlyList<Employee>> EmployeesAsync(CancellationToken ct = default);
    Task<IReadOnlyList<AdminUser>> AdminUsersAsync(CancellationToken ct = default);
    Task<IReadOnlyList<GallerySetting>> SettingsAsync(CancellationToken ct = default);
    Task<IReadOnlyList<WebsiteContent>> WebsiteContentAsync(CancellationToken ct = default);
    /// <summary>The admin audit trail (Super Administrators only; never part of other responses).</summary>
    Task<IReadOnlyList<AdminAudit>> AuditAsync(CancellationToken ct = default);
    /// <summary>One filtered page of the audit trail, newest first (filtered and paged by the store — never the whole table).</summary>
    Task<AuditPage> AuditQueryAsync(AuditQuery query, CancellationToken ct = default);

    Task<IReadOnlyList<Submission>> SubmissionsOfAsync(SubmissionKind kind, string parentId, CancellationToken ct = default);
    Task<Submission?> SubmissionAsync(SubmissionKind kind, long submissionId, CancellationToken ct = default);
    Task<IReadOnlyList<Submission>> SubmissionsByEmployeeAsync(string epfNo, CancellationToken ct = default);
    Task<IReadOnlyList<ReviewHistory>> ReviewsOfAsync(SubmissionKind kind, long submissionId, CancellationToken ct = default);
    /// <summary>The review history of every submission of one event / competition, in one read (admin item lists).</summary>
    Task<IReadOnlyList<ReviewHistory>> ReviewsOfParentAsync(SubmissionKind kind, string parentId, CancellationToken ct = default);

    /// <summary>Runs <paramref name="work"/> as one unit: either every change it makes is saved, or none is.</summary>
    Task<T> WriteAsync<T>(Func<IGalleryWriter, Task<T>> work, CancellationToken ct = default);

    /// <summary>Raised after a successful write, with the tables that changed (services clear their own caches).</summary>
    event Action<IReadOnlySet<string>>? Changed;
}

/// <summary>Audit trail filter. Epf / Module / Action: exact (EPF case-insensitive); FromUtc / ToUtc: created_at bounds as
/// "yyyy-MM-ddTHH:mm:ssZ" (To exclusive); Text: contained in the description, EPF, administrator name or reference id.
/// Limit 0 = count only; Limit &lt; 0 = every matching row (export). Facets: also return the distinct actions / administrators.</summary>
public sealed record AuditQuery(string? Epf, string? Module, string? Action, string? FromUtc, string? ToUtc, string? Text, int Offset, int Limit, bool Facets = false);
public sealed record AuditPage(IReadOnlyList<AdminAudit> Items, int Total, IReadOnlyList<string> Actions, IReadOnlyList<string> AdminEpfs);

/// <summary>Reads inside a unit of work see the latest saved data plus this unit's own changes.</summary>
public interface IGalleryWriter
{
    Task<GalleryRecord?> RecordAsync(SubmissionKind? kind, string id);
    Task<Submission?> SubmissionAsync(SubmissionKind kind, long submissionId);
    Task<IReadOnlyList<Submission>> SubmissionsOfAsync(SubmissionKind kind, string parentId);
    Task<IReadOnlyList<WebsiteContent>> WebsiteContentAsync();
    Task<IReadOnlyList<Category>> CategoriesAsync();
    Task<IReadOnlyList<GallerySetting>> SettingsAsync();

    Task SaveRecordAsync(GalleryRecord record);              // insert or update an event / competition
    Task<long> NextSubmissionIdAsync(SubmissionKind kind);
    Task SaveSubmissionAsync(SubmissionKind kind, Submission submission);   // insert or update
    Task AddReviewAsync(ReviewHistory review);
    Task AddAuditAsync(AdminAudit entry);                     // append only (assigns audit_id); saved with the rest of the unit                // assigns review_id
    Task SaveWebsiteContentAsync(WebsiteContent row);
    Task SaveCategoryAsync(Category category);                // insert (category_id 0 → next id) or update
    Task DeleteCategoryAsync(int categoryId);
    Task SaveSettingAsync(GallerySetting setting);              // insert or replace by setting_key
    Task<IReadOnlyList<AdminUser>> AdminUsersAsync();
    Task<IReadOnlyList<RegionBranch>> BranchesAsync();
    Task<IReadOnlyList<Department>> DepartmentsAsync();
    Task SaveDepartmentAsync(Department department);          // insert or update by department_id
    Task SaveBranchAsync(RegionBranch branch);                // insert or update by branch_id
    Task<bool> SetBranchManagersAsync(RegionBranch expected, string? branchManager, string? regionalManager, string updatedAt);
    Task<Employee?> EmployeeAsync(string epfNo);
    Task SaveEmployeeAsync(Employee employee);                // update by epf_no
    Task<bool> InsertEmployeeIfMissingAsync(Employee employee);
    Task SaveAdminUserAsync(AdminUser user);                  // insert (admin_user_id 0 → next id) or update

    /// <summary>Registers an undo step (e.g. moving a file back) that runs if this unit of work fails or cannot be saved.</summary>
    void OnFailure(Action undo);
}
