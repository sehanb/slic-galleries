using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;
using SLIC.Galleries.Api.Services;

namespace SLIC.Galleries.Api.Controllers;

/// <summary>Events and competitions (admin portal). {kind} = event | open | internal.</summary>
[ApiController, Route("api/records"), Authorize(AuthenticationSchemes = AuthSchemes.Admin)]
public sealed class RecordsController(RecordService records) : ControllerBase
{
    public sealed record SaveRequest(JsonObject Row, string? ExpectUpdatedAt);
    public sealed record WinnersRequest(List<Winner> Winners, string? ExpectUpdatedAt);

    private static SubmissionKind Kind(string kind) => RecordService.KindOf(kind) ?? throw new ApiException(400, "kind must be event, open or internal");

    [HttpGet] public Task<List<object>> List() => records.ListAsync();
    [HttpGet("{kind}/{id}")] public async Task<object> Get(string kind, string id) => await records.GetAsync(Kind(kind), id);
    [HttpGet("{kind}/{id}/items")] public Task<List<object>> Items(string kind, string id, [FromServices] ReviewService reviews) => reviews.ItemsAsync(Kind(kind), id);
    /// <summary>Paged item list: ?status=pending|approved|rejected|published|all&amp;category=&amp;region=&amp;branch=&amp;dept=&amp;q=&amp;from=&amp;sort=new|old|by|branch&amp;offset=&amp;limit= (≤ 100).</summary>
    [HttpGet("{kind}/{id}/items/page")]
    public Task<object> ItemsPage(string kind, string id, [FromServices] ReviewService reviews, string? status, string? category, string? region, string? branch, string? dept, string? q, string? from, string? sort, int offset = 0, int limit = 50) =>
        reviews.ItemsPageAsync(Kind(kind), id, new(status, category, region, branch, dept, q, from, sort, offset, limit));
    [HttpPost("{kind}")] public async Task<object> Create(string kind, SaveRequest r) => await records.CreateAsync(Kind(kind), r.Row, User);
    [HttpPut("{kind}/{id}")] public async Task<object> Update(string kind, string id, SaveRequest r) => await records.UpdateAsync(Kind(kind), id, r.Row, r.ExpectUpdatedAt, User);
    [HttpPost("{kind}/{id}/publish")] public Task<object> Publish(string kind, string id) => records.PublishAsync(Kind(kind), id, true, User);
    [HttpPost("{kind}/{id}/unpublish")] public Task<object> Unpublish(string kind, string id) => records.PublishAsync(Kind(kind), id, false, User);
    [HttpPost("{kind}/{id}/archive")] public Task<object> Archive(string kind, string id) => records.ArchiveAsync(Kind(kind), id, true, User);
    [HttpPost("{kind}/{id}/restore")] public Task<object> Restore(string kind, string id) => records.ArchiveAsync(Kind(kind), id, false, User);
    [HttpPut("competitions/{id}/winners")] public Task<object> Winners(string id, WinnersRequest r) => records.SetWinnersAsync(id, r.Winners, r.ExpectUpdatedAt, User);

    /// <summary>Cover or banner image upload; returns the stored path to put in cover_image_path / banner_image_path.</summary>
    [HttpPost("assets/{folder}"), RequestSizeLimit(2 * 1024 * 1024)]
    public async Task<object> Asset(string folder, IFormFile file, CancellationToken ct)
    {
        await using var s = file.OpenReadStream();
        var path = await records.UploadAssetAsync(folder, s, file.Length, User, ct);
        return new { path, url = PublicService.MediaUrl(path) };
    }
}

/// <summary>Competition judging: summary, configuration, rounds, results (admin portal).</summary>
[ApiController, Route("api/judging"), Authorize(AuthenticationSchemes = AuthSchemes.Admin)]
public sealed class JudgingController(JudgingService judging) : ControllerBase
{
    public sealed record ConfigRequest(JsonObject Judging, string? ExpectUpdatedAt);
    public sealed record CloseRequest(List<string>? Advanced);
    public sealed record ReasonRequest(string Reason);
    public sealed record OptionalReason(string? Reason);
    [HttpGet("{id}")] public Task<object> Summary(string id) => judging.SummaryAsync(id, User);
    /// <summary>Entry cards for Final Winners / a round grid, one page at a time (?stage=winners|r1…&cat&award&js&sort&who&offset&limit), or ?ids=a,b.</summary>
    [HttpGet("{id}/entries")]
    public Task<object> Entries(string id, string? stage, string? cat, string? award, string? js, string? sort, bool who = false, string? ids = null, int offset = 0, int limit = 30) =>
        judging.EntriesAsync(id, new(stage, cat, award, js, sort, who, ids, offset, limit), User);
    [HttpPut("{id}/config")] public Task<object> Config(string id, ConfigRequest r) => judging.SaveConfigAsync(id, r.Judging, r.ExpectUpdatedAt, User);
    [HttpPost("{id}/rounds/{round:int}/close")] public Task<object> Close(string id, int round, CloseRequest r) => judging.CloseRoundAsync(id, round, r.Advanced, User);
    [HttpPost("{id}/rounds/{round:int}/reopen")] public Task<object> Reopen(string id, int round, ReasonRequest r) => judging.ReopenRoundAsync(id, round, r.Reason, User);
    [HttpPost("{id}/results/confirm")] public Task<object> Confirm(string id, [FromBody] OptionalReason? r) => judging.ConfirmResultsAsync(id, true, User, r?.Reason);
    [HttpPost("{id}/results/reopen")] public Task<object> Unconfirm(string id, [FromBody] OptionalReason? r) => judging.ConfirmResultsAsync(id, false, User, r?.Reason);
    [HttpPost("{id}/results/publish")] public Task<object> Publish(string id) => judging.ResultsPublicAsync(id, true, User);
    [HttpPost("{id}/results/hide")] public Task<object> Hide(string id) => judging.ResultsPublicAsync(id, false, User);
}

/// <summary>Approval queues, decisions, deletion and judging (admin portal).</summary>
[ApiController, Route("api/reviews"), Authorize(AuthenticationSchemes = AuthSchemes.Admin)]
public sealed class ReviewsController(ReviewService reviews, IGalleryData db) : ControllerBase
{
    public sealed record DecisionRequest(string Kind, string RecordId, long SubmissionId, string FileName, string Decision, string? Reason, string? ExpectStatus, int? ExpectLevel);
    public sealed record TargetRequest(string Kind, string RecordId, long SubmissionId, string FileName);
    public sealed record JudgeRequest(string Kind, string RecordId, long SubmissionId, string FileName, string? Decision, double? Score, int? Round, string? Remarks, Dictionary<string, double>? Marks);

    private static ReviewService.Target T(string kind, string id, long sub, string file) => new(RecordService.KindOf(kind), id, sub, file);

    [HttpGet("{kind}/{id}")]
    public Task<object> Queue(string kind, string id, [FromQuery] string status = "pending", int offset = 0, int limit = 40) =>
        reviews.QueueAsync(RecordService.KindOf(kind), id, Enum.TryParse<PhotoStatus>(status, true, out var s) ? s : throw new ApiException(400, "Unknown status"), offset, limit);

    [HttpPost("decision")]
    public Task<object> Decide(DecisionRequest r) =>
        reviews.DecideAsync(T(r.Kind, r.RecordId, r.SubmissionId, r.FileName), r.Decision, r.Reason, new(r.ExpectStatus, r.ExpectLevel), User);

    public sealed record BulkRequest(string Decision, string? Reason, List<ReviewService.BulkItem> Items);
    /// <summary>Several decisions in one request: one audit summary row (the review history still has every photograph).</summary>
    [HttpPost("bulk")] public Task<object> Bulk(BulkRequest r) => reviews.BulkDecideAsync(r.Decision, r.Reason, r.Items ?? new(), User);
    [HttpPost("delete")] public Task<object> Delete(TargetRequest r) => reviews.DeleteAsync(T(r.Kind, r.RecordId, r.SubmissionId, r.FileName), User);

    [HttpPost("judge")]
    public Task<object> Judge(JudgeRequest r, [FromServices] JudgingService judging) =>
        judging.CastAsync(new(r.RecordId, r.SubmissionId, r.FileName, r.Round ?? 1, r.Decision ?? "SCORED", r.Marks ?? (r.Score != null ? new() { ["total"] = r.Score.Value } : null), r.Remarks), User);

    /// <summary>Review history of one submission (never the whole table).</summary>
    [HttpGet("history/{kind}/{submissionId:long}")]
    public async Task<object> History(string kind, long submissionId) =>
        await db.ReviewsOfAsync(RecordService.KindOf(kind) ?? throw new ApiException(400, "Unknown kind"), submissionId);
}

/// <summary>Website Content, categories, settings, users and the dashboard (admin portal).</summary>
[ApiController, Route("api"), Authorize(AuthenticationSchemes = AuthSchemes.Admin)]
public sealed class AdminController(ContentService content, RecordService records, IGalleryData db, SubmissionService submissions, AdminUsersService adminUsers) : ControllerBase
{
    public sealed record ContentRequest(JsonObject Row, string? ExpectUpdatedAt);

    [HttpGet("website-content")] public Task<IReadOnlyList<WebsiteContent>> Content() => content.AllAsync();
    [HttpPost("website-content/{pageKey}/preview")] public Task<object> PreviewContent(string pageKey, ContentRequest r, [FromServices] PublicService pub) => content.PreviewAsync(pageKey.ToUpperInvariant(), r.Row, pub, User);
    [HttpPut("website-content/{pageKey}")] public Task<object> SaveContent(string pageKey, ContentRequest r) => content.SaveAsync(pageKey.ToUpperInvariant(), r.Row, r.ExpectUpdatedAt, User);

    [HttpPost("website-content/{pageKey}/images"), RequestSizeLimit(2 * 1024 * 1024)]
    public async Task<object> SliderImage(string pageKey, IFormFile file, [FromQuery] string? purpose, CancellationToken ct)
    {
        await using var s = file.OpenReadStream();
        return await content.UploadSliderImageAsync(pageKey.ToUpperInvariant(), file.FileName, s, file.Length, User, ct, purpose == "header");
    }

    [HttpPost("categories")] public Task<Category> AddCategory(Category c) { c.CategoryId = 0; return records.SaveCategoryAsync(c, User); }
    [HttpPut("categories/{id:int}")] public Task<Category> SaveCategory(int id, Category c) { c.CategoryId = id; return records.SaveCategoryAsync(c, User); }

    [HttpDelete("categories/{id:int}")] public async Task<object> DeleteCategory(int id) { await records.DeleteCategoryAsync(id, User); return new { deleted = true }; }

    [HttpGet("settings")] public async Task<Dictionary<string, string?>> Settings() { Permissions.Require(User, "settings"); return RecordService.VisibleSettings(await db.SettingsAsync(), User); }
    [HttpPut("settings")] public Task<Dictionary<string, string?>> SaveSettings(Dictionary<string, string?> s) => records.SaveSettingsAsync(s, User);

    /// <summary>Administration users with their roles and names (no contact details or credentials).</summary>
    [HttpGet("admin-users")]
    public async Task<object> AdminUsers()
    {
        Permissions.Require(User, "settings");
        var emp = (await db.EmployeesAsync()).ToDictionary(e => e.EpfNo);
        var branches = (await db.BranchesAsync()).ToDictionary(b => b.BranchId);
        var depts = (await db.DepartmentsAsync()).ToDictionary(d => d.DepartmentId);
        // Super Administrators are visible only to other Super Administrators
        return (await db.AdminUsersAsync()).Where(a => User.IsSuperAdmin() || !a.Roles().Contains(Permissions.SuperAdmin))
            .Select(a => { var e = emp.GetValueOrDefault(a.EpfNo);
                return new { a.AdminUserId, a.EpfNo, name = e?.EmployeeName, roles = a.Roles(), a.IsActive,
                    branch = e?.BranchId is string b ? branches.GetValueOrDefault(b)?.BranchName : null,
                    department = e?.DepartmentId is string d ? depts.GetValueOrDefault(d)?.DepartmentName : null }; });
    }

    public sealed record RolesRequest(List<string> Roles, bool IsActive = true);
    /// <summary>Add administrator, step 1: verify an employee by EPF through the Employee Details API (server-side) — preview only.</summary>
    [HttpGet("admin-users/lookup/{epfNo}")] public Task<object> LookupEmployee(string epfNo, CancellationToken ct) => adminUsers.LookupAsync(epfNo, User, ct);
    public sealed record AddAdminRequest(string EpfNo, List<string>? Roles, string? BranchId = null, string? DepartmentId = null);
    /// <summary>Add administrator: verified again, employee inserted / updated, GALLERY_ADMIN_USERS row created.</summary>
    [HttpPost("admin-users")] public Task<object> AddAdmin(AddAdminRequest r, CancellationToken ct) => adminUsers.AddAsync(r.EpfNo, r.Roles, User, ct, r.BranchId, r.DepartmentId);
    /* Settings → Branches & Regions (System / Super Administrators) and the participation options of the wizards (editors) */
    [HttpGet("branch-directory")] public Task<object> BranchDirectory([FromServices] BranchSyncService sync) { Permissions.Require(User, "settings"); return sync.DirectoryAsync(); }
    public sealed record SyncRequest(bool Auto, bool Force = false);
    [HttpPost("branch-directory/sync")]
    public Task<object> SyncBranches(SyncRequest r, [FromServices] BranchSyncService sync, CancellationToken ct)
    {
        if (r.Auto) { if (!Permissions.Can(User.Roles(), "edit") && !Permissions.Can(User.Roles(), "create")) throw new ApiException(403, "You do not have permission for this action"); }
        else Permissions.Require(User, "settings");
        return sync.SyncAsync(User, r.Auto, ct, r.Force);
    }
    private void RequireEditor() { if (!Permissions.Can(User.Roles(), "edit") && !Permissions.Can(User.Roles(), "create")) throw new ApiException(403, "You do not have permission for this action"); }
    public sealed record ManagerMapRequest(string EpfNo, string BranchId, string? DepartmentId, bool Remember = false);
    /// <summary>Manager table → Resolve mapping: the verified lookup is reused (no new API call); System / Super Administrators.</summary>
    [HttpGet("branch-directory/managers/preview/{epfNo}")]
    public async Task<object> ManagerPreview(string epfNo, [FromServices] BranchSyncService sync, CancellationToken ct)
    {
        Permissions.Require(User, "settings");
        var d = EmployeeSyncService.Known(epfNo) ?? sync.KnownDetails(epfNo) ?? throw new ApiException(409, "Retry the lookup first — no verified employee details are available.", "LOOKUP_REQUIRED");
        var es = HttpContext.RequestServices.GetRequiredService<EmployeeSyncService>();
        return await adminUsers.PreviewRowAsync(d, await es.DecideAsync(d, ct), User, ct);
    }
    [HttpPost("branch-directory/managers/map")]
    public Task<object> MapManager(ManagerMapRequest r, [FromServices] BranchSyncService sync, CancellationToken ct) => sync.MapManagerAsync(r.EpfNo, r.BranchId, r.DepartmentId, User, ct, r.Remember);
    [HttpGet("branch-directory/managers/{kind}")] public Task<object> Managers(string kind, [FromServices] BranchSyncService sync, CancellationToken ct) { RequireEditor(); return sync.ManagersAsync(kind, ct); }
    public sealed record ProcessRequest(int Max = 5, bool Retry = false);
    [HttpPost("branch-directory/managers/{kind}/process")] public Task<object> ProcessManagers(string kind, ProcessRequest r, [FromServices] BranchSyncService sync, CancellationToken ct) { RequireEditor(); return sync.ProcessManagersAsync(kind, r.Max, r.Retry, User, ct); }
    public sealed record AliasRequest(List<string> Aliases);
    [HttpPut("branch-directory/{branchId}/aliases")] public Task<object> SaveAliases(string branchId, AliasRequest r, [FromServices] BranchSyncService sync, CancellationToken ct) => sync.SaveAliasesAsync(branchId, r.Aliases ?? new(), User, ct);

    /* Settings → Departments */
    [HttpGet("departments-admin")] public Task<object> DepartmentsAdmin([FromServices] DepartmentService deps) => deps.ListAsync(User);
    [HttpPost("departments-admin")] public Task<object> AddDepartment(DepartmentService.Input r, [FromServices] DepartmentService deps) => deps.SaveAsync(null, r, User);
    [HttpPut("departments-admin/{id}")] public Task<object> SaveDepartment(string id, DepartmentService.Input r, [FromServices] DepartmentService deps) => deps.SaveAsync(id, r, User);

    /* participation → Selected employees (event / competition editors) */
    [HttpGet("participants/lookup/{epfNo}")] public Task<object> LookupParticipant(string epfNo, CancellationToken ct) => adminUsers.LookupParticipantAsync(epfNo, User, ct);
    public sealed record EpfRequest(string EpfNo, string? BranchId = null, string? DepartmentId = null);
    [HttpPost("participants/add")] public Task<object> AddParticipant(EpfRequest r, CancellationToken ct) => adminUsers.AddParticipantAsync(r.EpfNo, r.BranchId, r.DepartmentId, User, ct);
    public sealed record EpfsRequest(List<string> Epfs);
    [HttpPost("participants/directory")] public Task<object> ParticipantDirectory(AdminUsersService.DirectoryQuery r, CancellationToken ct) => adminUsers.DirectoryAsync(r, User, ct);
    [HttpPost("participants/rows")] public Task<object> Participants(EpfsRequest r, CancellationToken ct) => adminUsers.ParticipantsAsync(r.Epfs ?? new(), User, ct);
    [HttpPut("admin-users/{epfNo}")] public Task<object> SaveRoles(string epfNo, RolesRequest r) => records.SaveRolesAsync(epfNo, r.Roles ?? new(), r.IsActive, User);

    /// <summary>Employee directory for reviewer / judge / authorised-employee pickers.</summary>
    [HttpGet("employees")]
    public async Task<object> Employees([FromQuery] string? q)
    {
        var branches = (await db.BranchesAsync()).ToDictionary(b => b.BranchId);
        var depts = (await db.DepartmentsAsync()).ToDictionary(d => d.DepartmentId);
        var roles = (await db.AdminUsersAsync()).Where(a => a.IsActive).ToDictionary(a => a.EpfNo, a => User.IsSuperAdmin() ? a.Roles() : a.Roles().Where(r => r != Permissions.SuperAdmin).ToArray());
        return (await db.EmployeesAsync()).Where(e => e.EmployeeStatus == "ACTIVE" && (q == null || e.EmployeeName.Contains(q, StringComparison.OrdinalIgnoreCase) || e.EpfNo.Contains(q)))
            .Select(e => new
            {
                e.EpfNo, e.EmployeeName, e.BranchId, branch = e.BranchId != null ? branches.GetValueOrDefault(e.BranchId)?.BranchName : null,
                department = e.DepartmentId is string d ? depts.GetValueOrDefault(d)?.DepartmentName : null, roles = roles.GetValueOrDefault(e.EpfNo) ?? Array.Empty<string>()
            });
    }

    [HttpGet("dashboard")]
    public async Task<object> Dashboard()
    {
        var list = await records.ListAsync();
        dynamic[] rows = list.Cast<dynamic>().ToArray();
        return new
        {
            records = rows.Length, published = rows.Count(r => r.publish_status == "PUBLISHED"),
            pending = rows.Sum(r => (int)r.pending), approved = rows.Sum(r => (int)r.approved), rejected = rows.Sum(r => (int)r.rejected),
            open_for_submissions = rows.Count(r => r.submission_status == "Open")
        };
    }

    /// <summary>Administrative upload on behalf of an employee or participant (limits may be overridden by a System Administrator).</summary>
    [HttpPost("uploads/{kind}/{recordId}"), RequestSizeLimit(12 * 1024 * 1024)]
    public async Task<object> Upload(string kind, string recordId, [FromForm] string? epfNo, [FromForm] string? participantName, [FromForm] bool overrideLimits, CancellationToken ct)
    {
        Permissions.Require(User, "upload");
        var who = new SubmissionService.Submitter(epfNo, participantName, AdminOverride: overrideLimits && User.Roles().Contains(Permissions.Admin));
        return await SubmissionsController.UploadFrom(Request, submissions, RecordService.KindOf(kind), recordId, who, ct);
    }
}


/// <summary>Admin audit trail — Super Administrators only (checked on every call, not just hidden in the menu). Read-only: there
/// is no edit, delete or clear endpoint.</summary>
[ApiController, Route("api/audit"), Authorize(AuthenticationSchemes = AuthSchemes.Admin)]
public sealed class AuditController(AuditService audit) : ControllerBase
{
    private void Require() { if (!User.IsSuperAdmin()) throw new ApiException(403, "Only a Super Administrator can view the audit trail"); }
    private static AuditService.Filter F(string? q, string? from, string? to, string? epf, string? module, string? action, int page = 1, int size = 50) => new(q, from, to, epf, module, action, page, size);

    [HttpGet] public Task<object> List(string? q, string? from, string? to, string? epf, string? module, string? action, int page = 1, int size = 50) { Require(); return audit.QueryAsync(F(q, from, to, epf, module, action, page, size)); }
    [HttpGet("summary")] public Task<object> Summary() { Require(); return audit.SummaryAsync(); }
    [HttpGet("export")]
    public async Task<IActionResult> Export(string? q, string? from, string? to, string? epf, string? module, string? action)
    {
        Require();
        var bytes = await audit.ExportAsync(F(q, from, to, epf, module, action), User);
        return File(bytes, "text/csv; charset=utf-8", $"slic-admin-audit-{DateTime.UtcNow.AddHours(5.5):yyyyMMdd-HHmm}.csv");
    }
}
