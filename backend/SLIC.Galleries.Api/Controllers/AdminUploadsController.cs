using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;
using SLIC.Galleries.Api.Services;

namespace SLIC.Galleries.Api.Controllers;

/* Admin Upload Media (static admin: js/admin/admin-upload.js) — administrative uploads to any event / open / internal
   competition, through the same SubmissionService as employee uploads (same validation, folders and limits).
   Differences: accepted after the deadline (recorded as late), attributed to an employee / participant chosen by the
   administrator (branch and department are copied from that employee's record), the limit can be exceeded only by a System
   Administrator with a reason, and "approve on upload" is an explicit reviewer decision (the normal APPROVE, one level).
   Form: files "photo" (+ optional "thumb"), "photos" = JSON [{ caption, category_id }], "branch_id" / "department_id" (event / internal: on
   behalf of a branch or department; "epf_no" optional), "participant_name" / "mobile_no" / "email" (open), "approve" = true|false, "override_reason". */
[ApiController, Route("api/admin-uploads"), Authorize(AuthenticationSchemes = AuthSchemes.Admin)]
public sealed class AdminUploadsController(SubmissionService submissions, ReviewService reviews, IGalleryData db) : ControllerBase
{
    /// <summary>The remaining allowance of one submitter (employee EPF, or an open participant's contact).</summary>
    [HttpGet("{kind}/{id}/allowance")]
    public async Task<object> Allowance(string kind, string id, [FromQuery] string? epf_no, [FromQuery] string? participant_name, [FromQuery] string? mobile_no, [FromQuery] string? email, [FromQuery] string? branch_id, [FromQuery] string? department_id)
    {
        Permissions.Require(User, "upload");
        var r = await db.RecordAsync(RecordService.KindOf(kind), id) ?? throw new ApiException(404, "Event or competition not found");
        return await submissions.AllowanceAsync(r, Who(r.Kind, epf_no, participant_name, mobile_no, email, null, branch_id, department_id));
    }

    /* Submission Progress (admin Photos page): the summary is light (loaded with the page); the breakdown is loaded only when the
       modal opens, one page at a time. Both use the upload validation's own rules (SubmissionProgress.cs). Reviewers and
       uploaders see EPF numbers; other admin roles see names only. */
    private void RequireProgress() { var roles = User.Roles(); if (!Permissions.Can(roles, "review") && !Permissions.Can(roles, "upload")) throw new ApiException(403, "You do not have permission for this action"); }

    [HttpGet("{kind}/{id}/progress")]
    public async Task<object> Progress(string kind, string id)
    {
        RequireProgress();
        var r = await db.RecordAsync(RecordService.KindOf(kind), id) ?? throw new ApiException(404, "Event or competition not found");
        return await submissions.ProgressSummaryAsync(r);
    }

    [HttpGet("{kind}/{id}/progress/breakdown")]
    public async Task<object> ProgressBreakdown(string kind, string id, [FromQuery] string? group, [FromQuery] string? parent, [FromQuery] string? q, [FromQuery] string? status,
        [FromQuery] string? sort, [FromQuery] int offset = 0, [FromQuery] int limit = 50)
    {
        RequireProgress();
        var r = await db.RecordAsync(RecordService.KindOf(kind), id) ?? throw new ApiException(404, "Event or competition not found");
        return await submissions.ProgressBreakdownAsync(r, new(group, parent, q, status, sort, offset, limit), showEpf: true);
    }

    [HttpPost("{kind}/{id}"), RequestSizeLimit(12 * 1024 * 1024)]
    public async Task<object> Upload(string kind, string id, CancellationToken ct)
    {
        Permissions.Require(User, "upload");
        var k = RecordService.KindOf(kind);
        var form = await Request.ReadFormAsync(ct);
        var reason = form["override_reason"].ToString();
        if (!string.IsNullOrWhiteSpace(reason) && !User.Roles().Contains(Permissions.Admin)) throw new ApiException(403, "Only a System Administrator can override the upload limit");
        var approve = form["approve"] == "true";
        if (approve) Permissions.Require(User, k == SubmissionKind.Event ? "review" : "judge");
        var who = Who(k ?? SubmissionKind.Event, form["epf_no"], form["participant_name"], form["mobile_no"], form["email"], reason, form["branch_id"], string.IsNullOrWhiteSpace(form["department_id"]) ? null : form["department_id"].ToString());
        if (approve) who = who with { ApproveOnUpload = true };
        var result = await SubmissionsController.UploadFrom(Request, submissions, k, id, who, ct);
        if (!approve) return result;
        // explicit reviewer action: one APPROVE decision per photograph (further approval levels, if configured, still apply)
        var json = JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(result))!;
        long sub = (long)json["submission_id"]!;
        var files = json["files"]!.AsArray().Select(x => x!.ToString()).ToList();
        var states = new List<object>();
        var db = HttpContext.RequestServices.GetRequiredService<Data.Contracts.IGalleryData>();
        var rec = await db.RecordAsync(k, id);
        var changes = new JsonObject { ["photo_count"] = files.Count, ["submission_ids"] = new JsonArray(sub) };
        try
        {
            foreach (var f in files) states.Add(await reviews.DecideAsync(new(k, id, sub, f), "APPROVE", null, null, User, audit: false));
        }
        catch
        {   // the upload stands (pending); the approval did not complete — recorded as an upload, not as approved
            await AuditService.LogAsync(db, User, AuditModules.Uploads, "UPLOAD", id, $"Uploaded {files.Count} photograph{(files.Count == 1 ? "" : "s")} to \"{rec?.Name ?? id}\" (approval on upload did not complete)", changes);
            throw;
        }
        await AuditService.LogAsync(db, User, AuditModules.Uploads, "UPLOAD_AND_APPROVE", id, $"Uploaded and approved {files.Count} photograph{(files.Count == 1 ? "" : "s")} for \"{rec?.Name ?? id}\"", changes);
        return new { submission_id = sub, files, status = "approved", decisions = states };
    }

    private SubmissionService.Submitter Who(SubmissionKind kind, string? epf, string? name, string? mobile, string? email, string? reason, string? branch = null, string? dept = null)
    {
        var me = User.EpfNo();
        if (kind == SubmissionKind.Open)
        {
            if (string.IsNullOrWhiteSpace(name)) throw new ApiException(400, "Enter the participant's name");
            return new(null, name.Trim(), string.IsNullOrWhiteSpace(mobile) ? null : mobile.Trim(), string.IsNullOrWhiteSpace(email) ? null : email.Trim(), null,
                new JsonObject { ["entered_by"] = me }, AdminOverride: true, UploadedBy: me, OverrideReason: reason);
        }
        // on behalf of a branch / department (optionally a named employee) — never the administrator's own employee record
        return new(string.IsNullOrWhiteSpace(epf) ? null : epf.Trim(), AdminOverride: true, UploadedBy: me, OverrideReason: reason,
            BranchId: string.IsNullOrWhiteSpace(branch) ? null : branch.Trim(), DepartmentId: string.IsNullOrWhiteSpace(dept) ? null : dept.Trim());
    }
}
