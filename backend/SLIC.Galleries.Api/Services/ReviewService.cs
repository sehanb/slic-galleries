using System.Text.Json;
using System.Text.Json.Nodes;
using System.Security.Claims;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Services;

/* Approval, rejection, reopening, deletion and judging of photographs.
   - A new photograph waits in pending at approval_level 1. Each level needs the approvals set for the record (any assigned
     reviewer, all of them, or a minimum number); then it moves to the next level, and after the last level to approved/.
     Intermediate levels stay in the pending folder.
   - Reject (reason required) moves it to rejected/; Reopen returns it to pending at level 1.
   - Every decision is a GALLERY_REVIEW_HISTORY row. A photograph leaving approved/ also leaves winners_json and the sliders.
   - The file move and the table changes succeed together or not at all; a caller may send what it saw (expect_status /
     expect_level) and gets 409 when another reviewer got there first. */
public sealed class ReviewService(IGalleryData db, ImageStorage images)
{
    public sealed record Target(SubmissionKind? Kind, string RecordId, long SubmissionId, string FileName);
    public sealed record Expectation(string? Status, int? Level);

    private static bool Assigned(ClaimsPrincipal user, List<string> people) =>
        people.Count == 0 || people.Contains(user.EpfNo() ?? "\0") || people.Contains(user.DisplayName());

    /// <summary>Review queue of one record: one page of photographs with the given status.</summary>
    public async Task<object> QueueAsync(SubmissionKind? kind, string recordId, PhotoStatus status, int offset, int limit)
    {
        var r = await db.RecordAsync(kind, recordId) ?? throw new ApiException(404, "Event or competition not found");
        var employees = (await db.EmployeesAsync()).ToDictionary(e => e.EpfNo);
        var branches = (await db.BranchesAsync()).ToDictionary(b => b.BranchId);
        var depts = (await db.DepartmentsAsync()).ToDictionary(d => d.DepartmentId);
        var items = (await db.SubmissionsOfAsync(r.Kind, r.Id)).OrderByDescending(s => s.SubmissionId)
            .SelectMany(s => s.Images(status).Select(i => (s, i))).ToList();
        limit = Math.Clamp(limit, 1, 100); offset = Math.Max(0, offset);
        var page = items.Skip(offset).Take(limit).ToList();
        var result = new List<object>();
        foreach (var (s, i) in page)
        {
            var es = s as EmployeeSubmission;
            var history = await db.ReviewsOfAsync(r.Kind, s.SubmissionId);
            result.Add(new
            {
                submission_id = s.SubmissionId, file_name = i.FileName, status = status.Folder(), approval_level = i.ApprovalLevel, caption = i.Caption, category_id = i.CategoryId?.ToString(),
                width = i.Width, height = i.Height, submitted_at = s.SubmittedAt,
                url = PublicService.MediaUrl(r.FolderOf(status) + "/" + i.FileName), thumb = PublicService.ThumbUrl(r.FolderOf(status) + "/" + i.FileName),
                submitted_by = s is OpenSubmission o ? o.ParticipantName : es?.EpfNo != null ? employees.GetValueOrDefault(es.EpfNo)?.EmployeeName : null,
                epf_no = es?.EpfNo, branch = es?.BranchId != null ? branches.GetValueOrDefault(es.BranchId)?.BranchName : null,
                region = es?.BranchId != null ? branches.GetValueOrDefault(es.BranchId)?.RegionName : null,
                department = es?.DepartmentId is string d ? depts.GetValueOrDefault(d)?.DepartmentName : null,
                participant = s is OpenSubmission p ? new { name = p.ParticipantName, mobile = p.MobileNo, email = p.Email, details = p.ParticipantDetailsJson } : null,
                reviews = history.Where(h => h.FileName == i.FileName).Select(h => new { h.ReviewType, h.ReviewLevel, h.ReviewerId, h.Decision, h.Score, h.Remarks, h.ReviewedAt })
            });
        }
        return new { total = items.Count, offset, limit, levels = RecordRules.ApprovalLevels(r), items = result };
    }

    /* ---------------- admin item lists ----------------
       Items are first collected as light typed rows (no response objects), so a page / filter / count over an event with
       100,000 photographs builds response objects only for the rows it returns. */
    private sealed record ItemRow(Submission S, PhotoStatus St, SubmissionImage I, string? By, RegionBranch? B, string? Dept);
    private sealed record ItemCtx(GalleryRecord R, List<ItemRow> Rows, ILookup<long, ReviewHistory> History);

    private async Task<ItemCtx> ItemRowsAsync(SubmissionKind? kind, string recordId)
    {
        var r = await db.RecordAsync(kind, recordId) ?? throw new ApiException(404, "Event or competition not found");
        var employees = (await db.EmployeesAsync()).ToDictionary(e => e.EpfNo);
        var branches = (await db.BranchesAsync()).ToDictionary(b => b.BranchId);
        var depts = (await db.DepartmentsAsync()).ToDictionary(d => d.DepartmentId);
        var history = (await db.ReviewsOfParentAsync(r.Kind, r.Id)).ToLookup(h => h.SubmissionId);   // one read, not one per submission
        var rows = new List<ItemRow>();
        foreach (var s in (await db.SubmissionsOfAsync(r.Kind, r.Id)).OrderBy(s => s.SubmissionId))
        {
            var es = s as EmployeeSubmission;
            var b = es?.BranchId != null ? branches.GetValueOrDefault(es.BranchId) : null;
            var details = (s as InternalSubmission)?.ParticipantDetailsJson ?? (s as OpenSubmission)?.ParticipantDetailsJson;
            var by = s is OpenSubmission o ? o.ParticipantName : details?["entrant_name"]?.ToString() ?? (es?.EpfNo != null ? employees.GetValueOrDefault(es.EpfNo)?.EmployeeName : null);
            var dept = es?.DepartmentId is string d ? depts.GetValueOrDefault(d)?.DepartmentName : null;
            foreach (var st in Enum.GetValues<PhotoStatus>())
                foreach (var i in s.Images(st)) rows.Add(new ItemRow(s, st, i, by, b, dept));
        }
        return new ItemCtx(r, rows, history);
    }

    private static object ItemDto(ItemCtx c, ItemRow x)
    {
        var (r, s, st, i, b) = (c.R, x.S, x.St, x.I, x.B);
        var es = s as EmployeeSubmission;
        var details = (s as InternalSubmission)?.ParticipantDetailsJson ?? (s as OpenSubmission)?.ParticipantDetailsJson;
        var mine = c.History[s.SubmissionId].Where(h => h.FileName == i.FileName).ToList();
        var since = mine.FindLastIndex(h => h.ReviewType == "APPROVAL" && h.Decision is "REOPENED" or "REJECTED");
        var level = i.ApprovalLevel ?? 1;
        return new
        {
            id = s.SubmissionId + ":" + i.FileName, file = i.FileName, submission_id = s.SubmissionId, status = st.Folder(),
            url = PublicService.MediaUrl(r.FolderOf(st) + "/" + i.FileName), thumb = PublicService.ThumbUrl(r.FolderOf(st) + "/" + i.FileName),
            by = x.By ?? ((i.UploadedBy ?? s.UploadedBy) != null ? (b?.BranchName ?? "Administrative upload") : "Not recorded"), emp_id = es?.EpfNo, branch = b?.BranchName, branch_id = es?.BranchId, region = b?.RegionName,
            dept = x.Dept, dept_id = es?.DepartmentId,
            date = s.SubmittedAt?[..Math.Min(10, s.SubmittedAt.Length)], source = (i.UploadedBy ?? s.UploadedBy) != null ? "Administrative upload" : s.SubmittedAt != null ? "Online submission" : "Imported", uploaded_by = i.UploadedBy ?? s.UploadedBy,
            caption = i.Caption, category_id = i.CategoryId?.ToString(), width = i.Width, height = i.Height, level = st == PhotoStatus.Pending ? level : (int?)null,
            reason = st == PhotoStatus.Rejected ? mine.LastOrDefault(h => h.ReviewType == "APPROVAL" && h.Decision == "REJECTED")?.Remarks : null,
            approvals = st == PhotoStatus.Pending ? mine.Skip(since + 1).Where(h => h.ReviewType == "APPROVAL" && h.Decision == "APPROVED" && h.ReviewLevel == level)
                .Select(h => new { reviewer = h.ReviewerId, at = h.ReviewedAt }) : null,
            judging = r is Competition ? mine.Where(h => h.ReviewType == "JUDGING").Select(h => new { h.ReviewId, round = h.ReviewLevel, judge = h.ReviewerId, h.Decision, h.Score, h.Remarks, at = h.ReviewedAt }) : null,
            participant = s is OpenSubmission p ? new { mobile = p.MobileNo, email = p.Email, details = p.ParticipantDetailsJson } : null,
            members = details?["members"]?.ToString(), entrant_type = details?["entrant_type"]?.ToString()
        };
    }

    /// <summary>Every photograph of one record (all statuses) — the full list the current admin screens use. For large events use
    /// <see cref="ItemsPageAsync"/>.</summary>
    public async Task<List<object>> ItemsAsync(SubmissionKind? kind, string recordId)
    {
        var c = await ItemRowsAsync(kind, recordId);
        return c.Rows.Select(x => ItemDto(c, x)).ToList();
    }

    public sealed record ItemQuery(string? Status, string? Category, string? Region, string? BranchId, string? DeptId, string? Text, string? From, string? Sort, int Offset = 0, int Limit = 50);

    /// <summary>One page of a record's photographs, filtered and sorted on the server, with the counts per status for the same
    /// filters (status tabs) and whether more rows follow. Page size 1–100 (default 50).</summary>
    public async Task<object> ItemsPageAsync(SubmissionKind? kind, string recordId, ItemQuery q)
    {
        var c = await ItemRowsAsync(kind, recordId);
        var text = q.Text?.Trim();
        bool Match(ItemRow x) => (q.Category is not { Length: > 0 } || x.I.CategoryId?.ToString() == q.Category)
            && (q.Region is not { Length: > 0 } || x.B?.RegionName == q.Region) && (q.BranchId is not { Length: > 0 } || (x.S as EmployeeSubmission)?.BranchId == q.BranchId)
            && (q.DeptId is not { Length: > 0 } || (x.S as EmployeeSubmission)?.DepartmentId == q.DeptId) && (q.From is not { Length: > 0 } || string.CompareOrdinal(x.S.SubmittedAt ?? "", q.From) >= 0)
            && (text is not { Length: > 0 } || (x.By ?? "").Contains(text, StringComparison.OrdinalIgnoreCase) || (x.I.Caption ?? "").Contains(text, StringComparison.OrdinalIgnoreCase)
                || (x.B?.BranchName ?? "").Contains(text, StringComparison.OrdinalIgnoreCase) || x.I.FileName.Contains(text, StringComparison.OrdinalIgnoreCase));
        var ctx = c.Rows.Where(Match).ToList();
        var counts = new { all = ctx.Count, pending = ctx.Count(x => x.St == PhotoStatus.Pending), approved = ctx.Count(x => x.St == PhotoStatus.Approved), rejected = ctx.Count(x => x.St == PhotoStatus.Rejected),
            published = c.R.IsPublished ? ctx.Count(x => x.St == PhotoStatus.Approved) : 0 };
        var st = q.Status?.ToLowerInvariant();
        var L = st is null or "" or "all" ? ctx : st == "published" ? (c.R.IsPublished ? ctx.Where(x => x.St == PhotoStatus.Approved).ToList() : new())
            : ctx.Where(x => x.St.Folder() == st).ToList();
        IEnumerable<ItemRow> sorted = q.Sort switch
        {
            "old" => L.OrderBy(x => x.S.SubmittedAt ?? "").ThenBy(x => x.S.SubmissionId),
            "by" => L.OrderBy(x => x.By ?? "", StringComparer.OrdinalIgnoreCase).ThenBy(x => x.S.SubmissionId),
            "branch" => L.OrderBy(x => x.B?.BranchName ?? "", StringComparer.OrdinalIgnoreCase).ThenBy(x => x.S.SubmissionId),
            _ => L.OrderByDescending(x => x.S.SubmittedAt ?? "").ThenByDescending(x => x.S.SubmissionId)
        };
        var limit = Math.Clamp(q.Limit, 1, 100); var offset = Math.Max(0, q.Offset);
        var items = sorted.Skip(offset).Take(limit).Select(x => ItemDto(c, x)).ToList();
        return new { items, offset, limit, total = L.Count, has_more = offset + items.Count < L.Count, counts };
    }

    public async Task<object> DecideAsync(Target t, string decision, string? reason, Expectation? expect, ClaimsPrincipal user, bool audit = true)
    {
        Permissions.Require(user, "review");
        var d = decision.ToUpperInvariant();
        return await db.WriteAsync(async w =>
        {
            var r = await w.RecordAsync(t.Kind, t.RecordId) ?? throw new ApiException(404, "Event or competition not found");
            var roles = user.Roles();
            if (!roles.Contains(Permissions.Admin) && !roles.Contains(Permissions.Manager) && !Assigned(user, RecordRules.Reviewers(r)))
                throw new ApiException(403, "You are not an assigned reviewer for this record");
            var sub = await w.SubmissionAsync(r.Kind, t.SubmissionId);
            if (sub == null || sub.ParentId != r.Id) throw new ApiException(404, "Submission not found");
            var from = sub.StatusOf(t.FileName) ?? throw new ApiException(404, "Photograph not found");
            var img = sub.Images(from).First(i => i.FileName == t.FileName);
            if (expect != null && ((expect.Status != null && expect.Status != from.Folder()) || (from == PhotoStatus.Pending && expect.Level != null && expect.Level != img.ApprovalLevel)))
                throw new ApiException(409, "Another reviewer has changed this photograph — reload to see its current state");

            var reviewer = user.EpfNo();
            ReviewHistory Log(string dec, string? remarks = null) => new()
            {
                SubmissionType = r.Kind.Code(), SubmissionId = sub.SubmissionId, FileName = img.FileName, ReviewType = "APPROVAL",
                ReviewLevel = from == PhotoStatus.Pending ? img.ApprovalLevel ?? 1 : null, ReviewerId = reviewer, Decision = dec, Remarks = remarks, ReviewedAt = Clock.Now()
            };

            PhotoStatus to;
            if (d == "APPROVE")
            {
                if (from != PhotoStatus.Pending) throw new ApiException(409, "Only pending photographs can be approved");
                var level = img.ApprovalLevel ?? 1;
                // approvals already given at this level since the photograph last (re)entered pending
                var history = (await db.ReviewsOfAsync(r.Kind, sub.SubmissionId)).Where(h => h.FileName == img.FileName && h.ReviewType == "APPROVAL").ToList();
                var since = history.FindLastIndex(h => h.Decision is "REOPENED" or "REJECTED");
                var atLevel = history.Skip(since + 1).Where(h => h.Decision == "APPROVED" && h.ReviewLevel == level).Select(h => h.ReviewerId).Distinct().ToList();
                if (reviewer != null && atLevel.Contains(reviewer)) throw new ApiException(409, "You have already approved this photograph at this level");
                var (mode, min) = RecordRules.ApprovalRule(r);
                var reviewers = RecordRules.Reviewers(r).Count;
                var needed = mode == "all" ? Math.Max(1, reviewers) : mode == "min" ? min : 1;
                await w.AddReviewAsync(Log("APPROVED"));
                if (audit) await w.AddAuditAsync(AuditService.Entry(user, AuditModules.Approvals, "APPROVE", r.Id, $"Approved a photograph of \"{r.Name}\" (level {level})",
                    new JsonObject { ["submission_id"] = sub.SubmissionId, ["file_name"] = img.FileName, ["level"] = level }));
                if (atLevel.Count + 1 < needed)
                {
                    sub.UpdatedAt = Clock.Now(); await w.SaveSubmissionAsync(r.Kind, sub);
                    return (object)new { status = "pending", approval_level = level, approvals = atLevel.Count + 1, needed };
                }
                if (level < RecordRules.ApprovalLevels(r))
                {
                    img.ApprovalLevel = level + 1; sub.UpdatedAt = Clock.Now(); await w.SaveSubmissionAsync(r.Kind, sub);
                    return new { status = "pending", approval_level = img.ApprovalLevel, approvals = 0, needed };
                }
                to = PhotoStatus.Approved; img.ApprovalLevel = null;
            }
            else if (d == "REJECT")
            {
                if (from == PhotoStatus.Rejected) throw new ApiException(409, "Already rejected");
                if (string.IsNullOrWhiteSpace(reason)) throw new ApiException(400, "A rejection reason is required");
                await w.AddReviewAsync(Log("REJECTED", reason.Trim()));
                if (audit) await w.AddAuditAsync(AuditService.Entry(user, AuditModules.Approvals, "REJECT", r.Id, $"Rejected a photograph of \"{r.Name}\"",
                    new JsonObject { ["submission_id"] = sub.SubmissionId, ["file_name"] = img.FileName, ["status"] = AuditService.Change(from.Folder(), "rejected") }));
                to = PhotoStatus.Rejected; img.ApprovalLevel = null;
            }
            else if (d == "REOPEN")
            {
                if (from == PhotoStatus.Pending) throw new ApiException(409, "The photograph is already pending");
                await w.AddReviewAsync(Log("REOPENED", reason));
                if (audit) await w.AddAuditAsync(AuditService.Entry(user, AuditModules.Approvals, "REOPEN", r.Id, $"Reopened a photograph of \"{r.Name}\"",
                    new JsonObject { ["submission_id"] = sub.SubmissionId, ["file_name"] = img.FileName, ["status"] = AuditService.Change(from.Folder(), "pending") }));
                to = PhotoStatus.Pending; img.ApprovalLevel = 1;
            }
            else throw new ApiException(400, "Unknown decision");

            sub.Images(from).Remove(img); sub.Images(to).Add(img); sub.UpdatedAt = Clock.Now();
            await w.SaveSubmissionAsync(r.Kind, sub);
            var effects = from == PhotoStatus.Approved ? await LeaveApprovedAsync(w, r, sub.SubmissionId, img.FileName) : new Effects(false, false, false);
            var undo = images.Move(r.FolderOf(from), r.FolderOf(to), img.FileName);   // moved last; undone if saving the tables fails
            w.OnFailure(undo);
            return new { status = to.Folder(), winner_removed = effects.Winner, slider_reference_removed = effects.Slider, warning = effects.Cover ? "This photograph is the cover or banner image — choose another one." : null };
        });
    }

    public async Task<object> DeleteAsync(Target t, ClaimsPrincipal user)
    {
        Permissions.Require(user, "edit");
        GalleryRecord? rec = null; PhotoStatus from = PhotoStatus.Pending;
        var result = await db.WriteAsync(async w =>
        {
            var r = rec = await w.RecordAsync(t.Kind, t.RecordId) ?? throw new ApiException(404, "Event or competition not found");
            var sub = await w.SubmissionAsync(r.Kind, t.SubmissionId);
            if (sub == null || sub.ParentId != r.Id) throw new ApiException(404, "Submission not found");
            from = sub.StatusOf(t.FileName) ?? throw new ApiException(404, "Photograph not found");
            sub.Images(from).RemoveAll(i => i.FileName == t.FileName); sub.UpdatedAt = Clock.Now();
            await w.SaveSubmissionAsync(r.Kind, sub);
            var effects = from == PhotoStatus.Approved ? await LeaveApprovedAsync(w, r, sub.SubmissionId, t.FileName) : new Effects(false, false, false);
            await w.AddAuditAsync(AuditService.Entry(user, AuditModules.Approvals, "DELETE", r.Id, $"Deleted a {from.Folder()} photograph of \"{r.Name}\"",
                new JsonObject { ["submission_id"] = sub.SubmissionId, ["file_name"] = t.FileName }));
            return (object)new { deleted = true, winner_removed = effects.Winner, slider_reference_removed = effects.Slider };
        });
        images.Delete(rec!.FolderOf(from), t.FileName);   // the rows first: a leftover file is harmless, a row without its file is not
        return result;
    }

    public sealed record BulkItem(string Kind, string RecordId, long SubmissionId, string FileName, string? ExpectStatus, int? ExpectLevel);

    /// <summary>Approve / reject / reopen several photographs: each goes through DecideAsync (same rules and review history), and
    /// ONE audit row summarises the operation (counts and submission ids — never each photograph).</summary>
    public async Task<object> BulkDecideAsync(string decision, string? reason, List<BulkItem> items, ClaimsPrincipal user)
    {
        Permissions.Require(user, "review");
        if (items.Count == 0) throw new ApiException(400, "Nothing selected");
        if (items.Count > 1000) throw new ApiException(400, "At most 1000 photographs at a time");
        var d = decision.ToUpperInvariant();
        if (d is not ("APPROVE" or "REJECT" or "REOPEN")) throw new ApiException(400, "Unknown decision");
        int done = 0, partial = 0, failed = 0; var results = new List<object>(); var subs = new HashSet<long>(); var recs = new HashSet<string>();
        foreach (var x in items)
        {
            try
            {
                var res = await DecideAsync(new(RecordService.KindOf(x.Kind), x.RecordId, x.SubmissionId, x.FileName), d, reason,
                    x.ExpectStatus == null && x.ExpectLevel == null ? null : new Expectation(x.ExpectStatus, x.ExpectLevel), user, audit: false);
                var st = JsonSerializer.SerializeToNode(res)?["status"]?.ToString();
                if (d == "APPROVE" && st == "pending") partial++; else done++;
                subs.Add(x.SubmissionId); recs.Add(x.RecordId); results.Add(res);
            }
            catch (ApiException e) { failed++; results.Add(new { error = e.Message }); }
        }
        if (done + partial > 0)
        {
            var verb = d == "APPROVE" ? "Approved" : d == "REJECT" ? "Rejected" : "Reopened";
            var changes = new JsonObject { ["photo_count"] = done + partial, ["completed"] = done, ["failed"] = failed,
                ["submission_ids"] = new JsonArray(subs.Take(200).Select(s => (JsonNode)JsonValue.Create(s)!).ToArray()) };
            if (d == "APPROVE" && partial > 0) changes["awaiting_further_approval"] = partial;
            if (d == "REJECT" && !string.IsNullOrWhiteSpace(reason)) changes["reason"] = reason.Trim().Length > 120 ? reason.Trim()[..120] : reason.Trim();
            if (recs.Count > 1) changes["records"] = new JsonArray(recs.Take(50).Select(s => (JsonNode)JsonValue.Create(s)!).ToArray());
            await AuditService.LogAsync(db, user, AuditModules.Approvals, "BULK_" + d, recs.Count == 1 ? recs.First() : null,
                $"{verb} {done + partial} photograph{(done + partial == 1 ? "" : "s")}{(failed > 0 ? $" ({failed} not changed)" : "")}", changes);
        }
        return new { done, partial, failed, results };
    }

    internal sealed record Effects(bool Winner, bool Slider, bool Cover);

    /// <summary>A photograph leaving approved/ stops being a winner and leaves the sliders (same unit of work).</summary>
    internal static async Task<Effects> LeaveApprovedAsync(IGalleryWriter w, GalleryRecord r, long submissionId, string fileName)
    {
        var winner = false;
        if (r is Competition c && c.WinnersJson.RemoveAll(x => x.SubmissionId == submissionId && x.FileName == fileName) > 0)
        {
            c.UpdatedAt = Clock.Stamp(); await w.SaveRecordAsync(c); winner = true;
        }
        var slider = false;
        foreach (var row in (await w.WebsiteContentAsync()).ToList())
            if (row.SliderImagesJson.RemoveAll(i => i.SourceType == r.Kind.SourceType() && i.SourceId == r.Id && i.FileName == fileName) > 0)
            {
                row.UpdatedAt = Clock.Stamp(); await w.SaveWebsiteContentAsync(row); slider = true;
            }
        var path = r.ApprovedFolderPath + "/" + fileName;
        return new Effects(winner, slider, r.CoverImagePath == path || r.BannerImagePath == path);
    }
}
