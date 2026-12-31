using System.Text.Json.Nodes;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Services;

/* Saves uploaded photographs into the pending folder and records them in the submission tables (one submission row per batch).
   The rules are checked here, not in the browser: who may take part, the submission window, categories, age ranges and upload
   limits. Branch and department are copied from the employee record at the time of submission and never updated later. */
public sealed partial class SubmissionService(IGalleryData db, ImageStorage images, OrganisationService org)
{
    /// <summary>Who is submitting. Employees come from GALLERY_EMPLOYEES; open participants from their verified details.</summary>
    public sealed record Submitter(string? EpfNo, string? ParticipantName = null, string? MobileNo = null, string? Email = null, int? Age = null,
        JsonObject? ParticipantDetails = null, bool AdminOverride = false, string? UploadedBy = null, string? OverrideReason = null,
        string? BranchId = null, string? DepartmentId = null, bool ApproveOnUpload = false);
    // BranchId / DepartmentId: an administrative upload on behalf of a branch / department (no employee needed; never the admin's own record)
    // AdminOverride: an administrative upload (Upload Media) — accepted outside the submission window / eligibility.
    // OverrideReason: a System Administrator's reason for exceeding the upload limit (limits apply otherwise, also to admins).
    // UploadedBy: the administrator's EPF number (recorded on each photograph and in GALLERY_REVIEW_HISTORY as an UPLOAD row).

    public sealed record UploadPhoto(Stream Content, long Length, string? Caption, string? CategoryId, Stream? Thumbnail);

    public sealed record Employee(string EpfNo, string Name, string? BranchId, string? DepartmentId, string? DepartmentName, string? BranchName);

    public async Task<Employee?> EmployeeAsync(string? epf)
    {
        if (epf == null) return null;
        var e = (await db.EmployeesAsync()).FirstOrDefault(x => x.EpfNo == epf);
        if (e == null) return null;
        var dept = (await db.DepartmentsAsync()).FirstOrDefault(d => d.DepartmentId == e.DepartmentId);
        var branch = await org.BranchAsync(e.BranchId);
        return new Employee(e.EpfNo, e.EmployeeName, e.BranchId, e.DepartmentId, dept?.DepartmentName, branch?.BranchName);
    }

    /* ---------------- eligibility ---------------- */
    public async Task<(bool ok, string? message)> EligibleAsync(GalleryRecord r, Employee? e)
    {
        if (r.Kind == SubmissionKind.Open) return (true, null);
        if (e == null) return (false, "Sign in with your employee account to take part.");
        var aud = RecordRules.Audience(r);
        var ok = IsEligible(r, aud, e.EpfNo, e.Name, e.BranchId, e.DepartmentId, e.DepartmentName, await org.BranchAsync(e.BranchId));
        var who = aud switch { "branches" => "branch teams", "selbranches" => "selected branches", "regions" => "selected regions", "depts" => "selected departments", "ho" => "Head Office", "people" => "selected employees", "bms" => "selected branch managers", "rms" => "selected regional managers", "brms" => "selected branch and regional managers", _ => "" };
        return ok ? (true, null) : (false, $"This {(r.Kind == SubmissionKind.Event ? "event" : "competition")} is open to {who} only.");
    }

    /// <summary>The ONE eligibility rule (upload validation and the Submission Progress dashboard both use it).</summary>
    internal static bool IsEligible(GalleryRecord r, string aud, string epf, string name, string? branchId, string? deptId, string? deptName, RegionBranch? branch) => aud switch
    {
        "branches" => branch is { IsActive: true } && !string.IsNullOrEmpty(branch.RegionName),
        "selbranches" => branchId != null && RecordRules.BranchList(r).Contains(branchId),
        "regions" => branch?.RegionName is { Length: > 0 } rn && RecordRules.Regions(r).Contains(rn, StringComparer.OrdinalIgnoreCase),
        "depts" => RecordRules.DeptList(r).Any(d => d == deptName || d == deptId),
        "ho" => branch is { IsActive: true } && string.IsNullOrEmpty(branch.RegionName),
        "people" or "bms" or "rms" or "brms" => RecordRules.People(r).Any(p => p == epf || p == name),
        _ => true
    };

    /* ---------------- limits ----------------
       The allowance belongs to a unit: an employee (all / selected employees), a branch, a region, a department, Head Office
       (one group) or an open-competition participant. A submission counts for the unit recorded ON THE SUBMISSION (its epf_no,
       branch_id, department_id at the time), never the employee's current branch — so moving an employee does not move history.
       Administrative uploads without an EPF count for their branch / region / department / Head Office, never for an employee. */
    private sealed record Units(Dictionary<string, RegionBranch> Branches)
    {
        public string Region(string? branchId) => branchId != null && Branches.TryGetValue(branchId, out var b) ? b.RegionName ?? "" : "";
        public bool HeadOffice(string? branchId) => branchId != null && Branches.TryGetValue(branchId, out var b) && string.IsNullOrEmpty(b.RegionName);
    }
    private async Task<Units> UnitsAsync() => new((await db.BranchesAsync()).ToDictionary(b => b.BranchId));

    private static string UnitKey(string scope, Submission s, Units u) => scope switch
    {
        "branch" => (s as EmployeeSubmission)?.BranchId ?? "",
        "region" => u.Region((s as EmployeeSubmission)?.BranchId),
        "department" => (s as EmployeeSubmission)?.DepartmentId ?? "",
        "headoffice" => u.HeadOffice((s as EmployeeSubmission)?.BranchId) ? "HO" : "",
        "participant" when s is OpenSubmission o => ParticipantKey(o.MobileNo, o.Email, o.ParticipantName),
        _ => (s as EmployeeSubmission)?.EpfNo ?? ""
    };

    /* an open-competition participant = the verified contact + the participant's name: one parent can enter each child, and each
       child has its own allowance (as the static page counted it) */
    private static string ParticipantKey(string? mobile, string? email, string? name) =>
        (!string.IsNullOrWhiteSpace(mobile) ? "m:" + new string(mobile.Where(char.IsDigit).ToArray())
        : !string.IsNullOrWhiteSpace(email) ? "e:" + email.Trim().ToLowerInvariant() : "") + "|n:" + string.Join(' ', (name ?? "").Trim().ToLowerInvariant().Split(' ', StringSplitOptions.RemoveEmptyEntries));

    /// <summary>The one allowance answer used everywhere (dashboard, cards, upload screen, QR route, admin upload): how many photographs
    /// the unit has used and may still add. Every uploaded photograph counts — pending, approved AND rejected — so a rejection never
    /// gives the place back. <c>unavailable</c> explains why no upload is possible (e.g. no department on a per-department event).</summary>
    public async Task<object> AllowanceAsync(GalleryRecord r, Submitter who)
    {
        var u = await UsageAsync(r, who, await db.SubmissionsOfAsync(r.Kind, r.Id));
        int? left = u.Max == 0 ? null : Math.Max(0, u.Max - u.Used);
        return new { used = u.Used, max = u.Max, left, categories = u.PerCat.Select(c => new { id = c.Key, c.Value.used, c.Value.max }),
            scope = u.Scope, shared = u.Shared, unit_name = await UnitNameAsync(u.Scope, who),
            maximum = u.Max, already_uploaded = u.Used, remaining = left,
            unavailable = u.UnitMissing ? UnitMissingMessage(u.Scope, r) : null, counted = !u.Unattributed };
    }
    private static string UnitMissingMessage(string scope, GalleryRecord r) => scope switch
    {
        "department" => $"This {Noun(r)} has a per-department photograph allowance, but your employee record has no department. Department-based participation is unavailable — please contact the organisers.",
        "branch" => $"This {Noun(r)} has a per-branch photograph allowance, but your employee record has no branch. Please contact the organisers.",
        "region" => $"This {Noun(r)} has a per-region photograph allowance, but your branch has no region. Please contact the organisers.",
        "headoffice" => $"This {Noun(r)} is limited per Head Office group, and you are not assigned to Head Office.",
        _ => "Your upload allowance could not be determined. Please contact the organisers."
    };
    private static string Noun(GalleryRecord r) => r.Kind == SubmissionKind.Event ? "event" : "competition";

    /// <summary>The shared unit's display name (e.g. "Kandy Branch", "Central region", "ICT department", "Head Office"); null per employee.</summary>
    private async Task<string?> UnitNameAsync(string scope, Submitter who)
    {
        if (scope is "employee" or "participant") return null;
        var emp = await EmployeeAsync(who.EpfNo);
        var branchId = who.BranchId ?? emp?.BranchId; var branch = await org.BranchAsync(branchId);
        return scope switch
        {
            "branch" => branch == null ? null : string.IsNullOrEmpty(branch.RegionName) ? branch.BranchName : branch.BranchName + " Branch",
            "region" => string.IsNullOrEmpty(branch?.RegionName) ? null : branch.RegionName + " region",
            "department" => (await db.DepartmentsAsync()).FirstOrDefault(d => d.DepartmentId == (who.DepartmentId ?? emp?.DepartmentId))?.DepartmentName is { } dn ? dn + " department" : null,
            "headoffice" => "Head Office", _ => null
        };
    }

    /// <summary>Usage of one allowance unit. <c>UnitMissing</c>: a shared scope whose unit (branch / department …) cannot be
    /// resolved — no fallback to an individual allowance. <c>Unattributed</c>: an administrative upload without an EPF on a
    /// per-employee event — it belongs to no employee, so no employee allowance is consumed (recorded as such in the audit).</summary>
    private sealed record Usage(int Used, int Max, Dictionary<string, (int used, int max)> PerCat, string Scope, bool Shared, bool UnitMissing, bool Unattributed);

    private async Task<Usage> UsageAsync(GalleryRecord r, Submitter who, IReadOnlyList<Submission> subs)
    {
        var scope = r.Kind == SubmissionKind.Open ? "participant" : RecordRules.LimitScope(r);
        var emp = await EmployeeAsync(who.EpfNo);
        var units = await UnitsAsync();
        var branchId = who.BranchId ?? emp?.BranchId;
        var me = scope switch
        {
            "participant" => ParticipantKey(who.MobileNo, who.Email, who.ParticipantName),
            "branch" => branchId ?? "", "region" => units.Region(branchId), "department" => who.DepartmentId ?? emp?.DepartmentId ?? "",
            "headoffice" => units.HeadOffice(branchId) ? "HO" : "", _ => emp?.EpfNo ?? ""
        };
        var shared = scope is "branch" or "region" or "department" or "headoffice";
        // every photograph ever uploaded by the unit counts once, whatever its review state (a move between folders changes nothing)
        var mine = me == "" ? new List<SubmissionImage>() : subs.Where(s => UnitKey(scope, s, units) == me)
            .SelectMany(s => s.PendingImagesJson.Concat(s.ApprovedImagesJson).Concat(s.RejectedImagesJson)).ToList();
        var perCat = RecordRules.CategoryMode(r)
            ? RecordRules.ActiveCategories(r).ToDictionary(c => c.Id, c => (used: mine.Count(i => i.CategoryId?.ToString() == c.Id), max: c.Max))
            : new Dictionary<string, (int used, int max)>();
        var max = RecordRules.CategoryMode(r) ? perCat.Values.Sum(v => v.max) : RecordRules.MaxPhotos(r);
        var unattributed = scope == "employee" && emp == null && who.AdminOverride;
        return new Usage(mine.Count, max, perCat, scope, shared, me == "" && !unattributed, unattributed);
    }

    /* ---------------- submitted photographs (employee portal, read-only) ----------------
       Who may see which earlier uploads on the upload screen:
         • events with a shared allowance (branch / department / region / Head Office): every photograph counted in the
           employee's unit — colleagues' uploads and administrative uploads for that unit included;
         • per-employee events and ALL internal competitions (individual, judged entries): only the employee's own photographs.
       The unit is the one recorded on each submission (historical branch / department), exactly as for the allowance.
       Review state is never revealed: pending, approved and rejected photographs look the same, and the photograph URL is
       neutral (no folder name). Every request is checked again in PhotoFileAsync. */
    public sealed record SubmittedPhoto(long SubmissionId, string FileName, string? Caption, string? CategoryId, int? Width, int? Height, string Folder, bool Own);

    public async Task<(List<SubmittedPhoto> photos, bool shared, string scope)> VisiblePhotosAsync(GalleryRecord r, string epf)
    {
        var emp = await EmployeeAsync(epf);
        if (emp == null || r.Kind == SubmissionKind.Open) return (new(), false, "employee");
        var scope = RecordRules.LimitScope(r);
        var shared = r.Kind == SubmissionKind.Event && scope is "branch" or "department" or "region" or "headoffice";
        var units = await UnitsAsync();
        var me = shared ? scope switch
        {
            "branch" => emp.BranchId ?? "", "region" => units.Region(emp.BranchId), "department" => emp.DepartmentId ?? "",
            "headoffice" => units.HeadOffice(emp.BranchId) ? "HO" : "", _ => ""
        } : epf;
        if (me == "") return (new(), shared, scope);
        var list = new List<SubmittedPhoto>(); var seen = new HashSet<string>();
        foreach (var s in (await db.SubmissionsOfAsync(r.Kind, r.Id)).Where(s => shared ? UnitKey(scope, s, units) == me : (s as EmployeeSubmission)?.EpfNo == epf)
                     .OrderByDescending(s => s.SubmittedAt ?? "").ThenByDescending(s => s.SubmissionId))
            foreach (var st in new[] { PhotoStatus.Approved, PhotoStatus.Pending, PhotoStatus.Rejected })
                foreach (var i in s.Images(st))
                    if (seen.Add(s.SubmissionId + "/" + i.FileName) && images.Exists(r.FolderOf(st) + "/" + i.FileName))   // still on disk; each photograph once
                        list.Add(new SubmittedPhoto(s.SubmissionId, i.FileName, i.Caption, i.CategoryId?.ToString(), i.Width, i.Height, r.FolderOf(st), OwnedBy(s, epf)));
        return (list, shared, scope);
    }

    /// <summary>The physical file of one visible submitted photograph (or its thumbnail), or null when the employee may not see it.</summary>
    public async Task<string?> PhotoFileAsync(GalleryRecord r, string epf, long submissionId, string fileName, bool thumb)
    {
        if (fileName.Contains('/') || fileName.Contains('\\') || fileName.Contains("..")) return null;
        var (photos, _, _) = await VisiblePhotosAsync(r, epf);
        var p = photos.FirstOrDefault(x => x.SubmissionId == submissionId && x.FileName == fileName);
        if (p == null) return null;
        if (thumb && images.Exists(p.Folder + "/" + ImageStorage.Thumb(p.FileName))) return images.Physical(p.Folder + "/" + ImageStorage.Thumb(p.FileName));
        return images.Physical(p.Folder + "/" + p.FileName);
    }

    /* ---------------- managing submitted photographs (employee portal) ----------------
       While the submission period is open an employee may edit, replace or remove the photographs THEY uploaded (never a
       colleague's photograph on a shared allowance, never an administrative upload). Everything is decided here, inside the
       write lock that also guards the allowance check, so simultaneous uploads / edits / removals cannot overrun the allowance:
         • edit / replace keep the photograph's place (same submission row and, when the file type is unchanged, the same file
           name — so its review history stays attached); the allowance is unchanged. The photograph returns to the first
           approval stage: a REOPENED row ends the earlier approvals (history kept), and an approved photograph leaves the public
           gallery, the winners and the sliders until it is approved again.
         • remove takes the photograph out of its submission row (the allowance counts rows, so one place is released in the
           same unit and category) and then deletes its file and thumbnail, unless another record still points at the file.
       Confirmed competition results protect their winning photographs until an administrator reopens the results.
       The client only ever names a photograph by submission id + file name; folders always come from the record. */
    public static bool OwnedBy(Submission s, string? epf) => epf != null && s is EmployeeSubmission e && e.EpfNo == epf && !s.IsAdminUpload && (s.UploadedBy == null || s.UploadedBy == epf);

    private async Task<(GalleryRecord rec, Submission sub, PhotoStatus from, SubmissionImage img)> OwnPhotoAsync(IGalleryWriter w, SubmissionKind kind, string recordId, string epf, long submissionId, string fileName)
    {
        var rec = await w.RecordAsync(kind, recordId) ?? throw new ApiException(404, "Event or competition not found");
        if (rec.IsArchived || RecordRules.SubmissionStatus(rec) != "Open")
            throw new ApiException(409, "The submission period has ended. Submitted photographs can no longer be changed.", "SUBMISSION_CLOSED");
        var (ok, msg) = await EligibleAsync(rec, await EmployeeAsync(epf));
        if (!ok) throw new ApiException(403, msg!);
        var sub = await w.SubmissionAsync(rec.Kind, submissionId);
        var from = sub != null && sub.ParentId == rec.Id ? sub.StatusOf(fileName) : null;
        if (sub == null || from == null) throw new ApiException(404, "Photograph not found", "PHOTO_NOT_FOUND");
        if (!OwnedBy(sub, epf)) throw new ApiException(403, "You can change only the photographs that you uploaded.", "NOT_OWNER");
        if (rec is Competition c && c.WinnersJson.Any(x => x.SubmissionId == submissionId && x.FileName == fileName)
            && c.JudgingSettingsJson["results_status"]?.ToString() == "confirmed")
            throw new ApiException(409, "This photograph is part of the confirmed competition results and cannot be changed.", "RESULT_PROTECTED");
        return (rec, sub, from.Value, sub.Images(from.Value).First(i => i.FileName == fileName));
    }

    private static bool Safe(string fileName) => fileName.Length is > 0 and < 120 && !fileName.Contains('/') && !fileName.Contains('\\') && !fileName.Contains("..") && ImageStorage.IsPhoto(fileName);

    /// <summary>Edit (same photograph, changed in the editor) or replace (another photograph) one of the employee's photographs.</summary>
    public async Task<object> ModifyAsync(SubmissionKind kind, string recordId, string epf, long submissionId, string fileName, UploadPhoto photo, bool replace, CancellationToken ct)
    {
        if (!Safe(fileName)) throw new ApiException(404, "Photograph not found", "PHOTO_NOT_FOUND");
        var info = images.CheckPhoto(await ImageProbe.ReadAsync(photo.Content, ct), photo.Length);
        var pre = await db.RecordAsync(kind, recordId, ct) ?? throw new ApiException(404, "Event or competition not found");
        // staged first (hidden names), so the current photograph stays untouched until the new one is validated and recorded
        string? main = null, thumb = null; Action? commit = null;
        try
        {
            main = await images.StageAsync(pre.PendingFolderPath, info.Extension, photo.Content, ct);
            if (photo.Thumbnail != null && await ImageProbe.ReadAsync(photo.Thumbnail, ct) is { Extension: "jpg" } ti && ti.Width <= images.Options.MaxImageSide && ti.Height <= images.Options.MaxImageSide) thumb = await images.StageAsync(pre.PendingFolderPath, ti.Extension, photo.Thumbnail, ct);
            var result = await db.WriteAsync(async w =>
            {
                var (rec, sub, from, img) = await OwnPhotoAsync(w, kind, recordId, epf, submissionId, fileName);
                if (rec.PendingFolderPath != pre.PendingFolderPath) throw new ApiException(409, "The event or competition has changed — please try again");
                var newName = System.Text.RegularExpressions.Regex.Replace(fileName, @"\.[a-z0-9]+$", "", System.Text.RegularExpressions.RegexOptions.IgnoreCase) + "." + info.Extension;
                if (newName != fileName && sub.StatusOf(newName) != null) throw new ApiException(409, "Please try again");
                var now = Clock.Now();
                // back to the first approval stage; earlier approvals end here (history kept)
                await w.AddReviewAsync(new ReviewHistory { SubmissionType = rec.Kind.Code(), SubmissionId = sub.SubmissionId, FileName = fileName, ReviewType = "APPROVAL",
                    ReviewLevel = null, ReviewerId = epf, Decision = "REOPENED", Remarks = replace ? "Photograph replaced by the employee" : "Photograph edited by the employee", ReviewedAt = now });
                var effects = from == PhotoStatus.Approved ? await ReviewService.LeaveApprovedAsync(w, rec, sub.SubmissionId, fileName) : null;
                sub.Images(from).Remove(img);
                img.FileName = newName; img.Width = info.Width; img.Height = info.Height; img.ApprovalLevel = 1;
                if (photo.Caption != null) img.Caption = string.IsNullOrWhiteSpace(photo.Caption) ? null : photo.Caption.Trim()[..Math.Min(200, photo.Caption.Trim().Length)];
                sub.PendingImagesJson.Add(img); sub.UpdatedAt = now;
                await w.SaveSubmissionAsync(rec.Kind, sub);
                await w.AddAuditAsync(AuditService.Entry(null, AuditModules.Uploads, replace ? "EMPLOYEE_REPLACE" : "EMPLOYEE_EDIT", rec.Id,
                    $"{(replace ? "Replaced" : "Edited")} a submitted photograph of \"{rec.Name}\"",
                    new JsonObject { ["submission_id"] = sub.SubmissionId, ["file_name"] = fileName, ["new_file_name"] = newName != fileName ? newName : null, ["kind"] = rec.Kind.Code(),
                        ["previous_status"] = from.Folder(), ["review_reset"] = true, ["at"] = now }, epf: epf));
                // files last: the old photograph is set aside, the staged one put in place; undone if saving the tables fails
                var (undo, done) = images.Swap(rec.FolderOf(from), fileName, rec.PendingFolderPath, newName, main, thumb);
                w.OnFailure(undo); commit = done;
                return (object)new { submission_id = sub.SubmissionId, file_name = newName, width = info.Width, height = info.Height, winner_removed = effects?.Winner ?? false };
            }, ct);
            commit?.Invoke();
            return result;
        }
        finally
        {
            if (main != null) images.DeleteIfExists(main);     // only still there when nothing was committed
            if (thumb != null) images.DeleteIfExists(thumb);
        }
    }

    /// <summary>Remove one of the employee's photographs: the record first, then the files (unless still referenced).</summary>
    public async Task<object> RemoveAsync(SubmissionKind kind, string recordId, string epf, long submissionId, string fileName, CancellationToken ct)
    {
        if (!Safe(fileName)) throw new ApiException(404, "Photograph not found", "PHOTO_NOT_FOUND");
        string folder = ""; bool referenced = false;
        var result = await db.WriteAsync(async w =>
        {
            var (rec, sub, from, img) = await OwnPhotoAsync(w, kind, recordId, epf, submissionId, fileName);
            var now = Clock.Now();
            var effects = from == PhotoStatus.Approved ? await ReviewService.LeaveApprovedAsync(w, rec, sub.SubmissionId, fileName) : null;
            sub.Images(from).Remove(img); sub.UpdatedAt = now;
            await w.SaveSubmissionAsync(rec.Kind, sub);
            if (await w.EmployeeAsync(epf) is { } e && e.TotalUploadedPhotos > 0) { e.TotalUploadedPhotos--; await w.SaveEmployeeAsync(e); }
            await w.AddReviewAsync(new ReviewHistory { SubmissionType = rec.Kind.Code(), SubmissionId = sub.SubmissionId, FileName = fileName, ReviewType = "UPLOAD",
                ReviewLevel = null, ReviewerId = epf, Decision = "REMOVED", Remarks = "Removed by the employee", ReviewedAt = now });
            await w.AddAuditAsync(AuditService.Entry(null, AuditModules.Uploads, "EMPLOYEE_REMOVE", rec.Id, $"Removed a submitted photograph of \"{rec.Name}\"",
                new JsonObject { ["submission_id"] = sub.SubmissionId, ["file_name"] = fileName, ["kind"] = rec.Kind.Code(), ["previous_status"] = from.Folder(), ["at"] = now }, epf: epf));
            folder = rec.FolderOf(from);
            // never delete a file that something else still points at (cover / banner, another photograph row)
            var path = folder + "/" + fileName;
            referenced = rec.CoverImagePath == path || rec.BannerImagePath == path
                || (await w.SubmissionsOfAsync(rec.Kind, rec.Id)).Any(s => s.StatusOf(fileName) is { } st && rec.FolderOf(st) == folder);
            return (object)new { removed = true, winner_removed = effects?.Winner ?? false };
        }, ct);
        if (!referenced) images.Delete(folder, fileName);   // rows first: a leftover file is harmless, a row without its file is not
        return result;
    }

    /* duplicate protection: a retried / double-submitted photograph carries the same request id → the first result is returned */
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, (Lazy<Task<object>> task, DateTime at)> Recent = new();   // Lazy: the upload starts once, even when two requests race
    private static string? RequestKey(string recordId, Submitter who, string? requestId) =>
        string.IsNullOrWhiteSpace(requestId) || requestId.Length > 80 ? null : $"{recordId}|{who.EpfNo ?? who.UploadedBy ?? ParticipantKey(who.MobileNo, who.Email, who.ParticipantName)}|{requestId}";

    /* ---------------- upload ---------------- */
    /// <param name="requested">How many photographs the client is about to send for this allowance (this request plus the rest of the
    /// batch, same category in category mode). Checked up front so an over-limit batch is refused as a whole before anything is saved.</param>
    /// <param name="requestId">Client id of this photograph; a repeat (double click, network retry) returns the first result.</param>
    public Task<object> UploadAsync(SubmissionKind? kind, string recordId, Submitter who, IReadOnlyList<UploadPhoto> photos, CancellationToken ct, int? requested = null, string? requestId = null)
    {
        var key = RequestKey(recordId, who, requestId);
        if (key == null) return UploadCoreAsync(kind, recordId, who, photos, ct, requested);
        foreach (var old in Recent.Where(x => x.Value.at < DateTime.UtcNow.AddMinutes(-15)).Select(x => x.Key).ToList()) Recent.TryRemove(old, out _);
        var entry = Recent.GetOrAdd(key, _ => (new Lazy<Task<object>>(() => UploadCoreAsync(kind, recordId, who, photos, ct, requested)), DateTime.UtcNow));
        var task = entry.task.Value;
        // a failed attempt may be retried: forget it once it has failed
        task.ContinueWith(t => { if (!t.IsCompletedSuccessfully) Recent.TryRemove(key, out _); }, TaskScheduler.Default);
        return task;
    }

    private async Task<object> UploadCoreAsync(SubmissionKind? kind, string recordId, Submitter who, IReadOnlyList<UploadPhoto> photos, CancellationToken ct, int? requested)
    {
        if (photos.Count == 0) throw new ApiException(400, "Choose at least one photograph");
        if (photos.Count > images.Options.MaxPhotosPerRequest) throw new ApiException(400, $"At most {images.Options.MaxPhotosPerRequest} photographs per request.");
        var record = await db.RecordAsync(kind, recordId, ct) ?? throw new ApiException(404, "Event or competition not found");
        var emp = await EmployeeAsync(who.EpfNo);
        if (record.Kind != SubmissionKind.Open && emp == null && !(who.AdminOverride && (who.BranchId != null || who.DepartmentId != null)))
            throw new ApiException(400, who.AdminOverride ? "Choose the branch or department" : "Unknown employee");
        if (who.BranchId != null && !(await db.BranchesAsync()).Any(b => b.BranchId == who.BranchId)) throw new ApiException(400, "Unknown branch");
        if (who.DepartmentId != null && !(await db.DepartmentsAsync()).Any(d => d.DepartmentId == who.DepartmentId)) throw new ApiException(400, "Unknown department");
        if (record.Kind == SubmissionKind.Open && string.IsNullOrWhiteSpace(who.ParticipantName)) throw new ApiException(400, "Participant details are required");
        if (record.IsArchived) throw new ApiException(409, $"This {(record.Kind == SubmissionKind.Event ? "event" : "competition")} has been archived and no longer accepts submissions");
        if (!who.AdminOverride)
        {
            if (RecordRules.SubmissionStatus(record) != "Open") throw new ApiException(409, "Submissions are not open");
            var (ok, msg) = await EligibleAsync(record, emp);
            if (!ok) throw new ApiException(403, msg!);
        }

        // validate every file before anything is saved
        var checkedPhotos = new List<(UploadPhoto p, ImageProbe.Info info)>();
        foreach (var p in photos)
        {
            var info = images.CheckPhoto(await ImageProbe.ReadAsync(p.Content, ct), p.Length);
            checkedPhotos.Add((p, info));
        }
        var cats = RecordRules.ActiveCategories(record);
        foreach (var (p, _) in checkedPhotos)
        {
            if (RecordRules.CategoryMode(record) && !cats.Any(c => c.Id == p.CategoryId)) throw new ApiException(400, "Choose one of the upload categories");
            var cat = cats.FirstOrDefault(c => c.Id == p.CategoryId);
            if (cat != null && who.Age is int age && ((cat.AgeMin is int lo && age < lo) || (cat.AgeMax is int hi && age > hi)))
                throw new ApiException(400, $"{cat.Name} is for ages {cat.AgeMin}–{cat.AgeMax}.");
        }

        // the files are written BEFORE the unit of work (hidden staged names), so no database connection or row lock is held
        // during disk I/O; inside it they are only renamed (fast) and the rows saved
        var saved = new List<string>(); var staged = new List<(string main, string? thumb)>();
        try
        {
            foreach (var (p, info) in checkedPhotos)
            {
                var main = await images.StageAsync(record.PendingFolderPath, info.Extension, p.Content, ct);
                string? thumb = null;
                if (p.Thumbnail != null && await ImageProbe.ReadAsync(p.Thumbnail, ct) is { Extension: "jpg" } ti && ti.Width <= images.Options.MaxImageSide && ti.Height <= images.Options.MaxImageSide) thumb = await images.StageAsync(record.PendingFolderPath, ti.Extension, p.Thumbnail, ct);
                staged.Add((main, thumb));
            }
            return await db.WriteAsync(async w =>
            {
                var rec = await w.RecordAsync(record.Kind, record.Id) ?? throw new ApiException(404, "Event or competition not found");
                // the final allowance check runs inside the write lock, together with the save (no gap for a concurrent upload)
                if (string.IsNullOrWhiteSpace(who.OverrideReason))
                {
                    var u = await UsageAsync(rec, who, await w.SubmissionsOfAsync(rec.Kind, rec.Id));
                    if (u.UnitMissing) throw new ApiException(409, UnitMissingMessage(u.Scope, rec), "UPLOAD_UNIT_UNAVAILABLE");
                    var ask = Math.Max(checkedPhotos.Count, requested ?? 0);
                    ApiException Over(int maxN, int usedN, string? catName) => new(409,
                        maxN - usedN <= 0 ? $"The upload allowance{(catName == null ? "" : " for " + catName)} has been used ({usedN} of {maxN})."
                            : $"You can upload only {maxN - usedN} more photograph{(maxN - usedN == 1 ? "" : "s")}{(catName == null ? "" : " in " + catName)} for this {Noun(rec)}.",
                        "UPLOAD_LIMIT_EXCEEDED", new JsonObject { ["maximum"] = maxN, ["alreadyUploaded"] = usedN, ["remaining"] = Math.Max(0, maxN - usedN), ["requested"] = ask, ["scope"] = u.Scope, ["category"] = catName });
                    if (u.PerCat.Count > 0)
                    {
                        foreach (var g in checkedPhotos.GroupBy(x => x.p.CategoryId!))
                            if (u.PerCat.TryGetValue(g.Key, out var c) && c.used + Math.Max(g.Count(), requested ?? 0) > c.max)
                                throw Over(c.max, c.used, cats.First(x => x.Id == g.Key).Name);
                    }
                    else if (u.Max > 0 && u.Used + ask > u.Max) throw Over(u.Max, u.Used, null);
                }

                var id = await w.NextSubmissionIdAsync(rec.Kind);
                var now = Clock.Now();
                Submission sub = rec.Kind switch
                {
                    SubmissionKind.Open => new OpenSubmission { SubmissionId = id, CompetitionId = rec.Id, ParticipantName = who.ParticipantName?.Trim(), MobileNo = who.MobileNo, Email = who.Email,
                        ParticipantDetailsJson = who.ParticipantDetails ?? new JsonObject(), SubmittedAt = now, UpdatedAt = now },
                    SubmissionKind.Internal => new InternalSubmission { SubmissionId = id, CompetitionId = rec.Id, EpfNo = emp?.EpfNo, BranchId = who.BranchId ?? emp?.BranchId, DepartmentId = who.DepartmentId ?? emp?.DepartmentId,
                        ParticipantDetailsJson = who.ParticipantDetails ?? new JsonObject(), SubmittedAt = now, UpdatedAt = now },
                    _ => new EventSubmission { SubmissionId = id, EventId = rec.Id, EpfNo = emp?.EpfNo, BranchId = who.BranchId ?? emp?.BranchId, DepartmentId = who.DepartmentId ?? emp?.DepartmentId, SubmittedAt = now, UpdatedAt = now }
                };
                if (rec.PendingFolderPath != record.PendingFolderPath) throw new ApiException(409, "The event or competition has changed — please try again");
                var seq = 1;
                foreach (var ((p, info), (main, thumb)) in checkedPhotos.Zip(staged))
                {
                    string file;
                    do file = $"{id}_{seq++:000}.{info.Extension}"; while (images.Exists(rec.PendingFolderPath + "/" + file));
                    images.Place(main, rec.PendingFolderPath, file);
                    saved.Add(rec.PendingFolderPath + "/" + file);
                    if (thumb != null)
                    {
                        images.Place(thumb, rec.PendingFolderPath, ImageStorage.Thumb(file));
                        saved.Add(rec.PendingFolderPath + "/" + ImageStorage.Thumb(file));
                    }
                    sub.PendingImagesJson.Add(new SubmissionImage
                    {
                        FileName = file, CategoryId = p.CategoryId is { Length: > 0 } c ? JsonValue.Create(c) : null,
                        Caption = string.IsNullOrWhiteSpace(p.Caption) ? null : p.Caption.Trim()[..Math.Min(200, p.Caption.Trim().Length)],
                        Width = info.Width, Height = info.Height, ApprovalLevel = 1
                    });
                }
                sub.UploadedBy = who.UploadedBy; sub.IsAdminUpload = who.UploadedBy != null;   // one administrator per batch: recorded once, on the row
                await w.SaveSubmissionAsync(rec.Kind, sub);
                if (sub is EmployeeSubmission { EpfNo: { } epf } && await w.EmployeeAsync(epf) is { } upl)   // running total of the employee's uploads
                { upl.TotalUploadedPhotos += checkedPhotos.Count; await w.SaveEmployeeAsync(upl); }
                if (who.UploadedBy != null)   // audit: administrative upload (after the deadline / limit overridden)
                {
                    var late = RecordRules.SubmissionStatus(rec) != "Open";
                    var note = new JsonObject { ["source"] = "ADMIN", ["late"] = late, ["override_reason"] = string.IsNullOrWhiteSpace(who.OverrideReason) ? null : who.OverrideReason.Trim() };
                    foreach (var i in sub.PendingImagesJson)
                        await w.AddReviewAsync(new ReviewHistory { SubmissionType = rec.Kind.Code(), SubmissionId = id, FileName = i.FileName, ReviewType = "UPLOAD",
                            ReviewLevel = null, ReviewerId = who.UploadedBy, Decision = "UPLOADED", Remarks = note.ToJsonString(), ReviewedAt = now });
                }
                // audit: an administrative upload (one row per batch). Upload-and-approve is recorded by the controller after the approvals.
                if (who.UploadedBy != null && !who.ApproveOnUpload)
                    await w.AddAuditAsync(AuditService.Entry(null, AuditModules.Uploads, "UPLOAD", rec.Id, $"Uploaded {sub.PendingImagesJson.Count} photograph{(sub.PendingImagesJson.Count == 1 ? "" : "s")} to \"{rec.Name}\"",
                        new JsonObject { ["photo_count"] = sub.PendingImagesJson.Count, ["submission_ids"] = new JsonArray(id), ["late"] = RecordRules.SubmissionStatus(rec) != "Open", ["limit_overridden"] = !string.IsNullOrWhiteSpace(who.OverrideReason),
                            ["counted_in_allowance"] = !(rec.Kind != SubmissionKind.Open && RecordRules.LimitScope(rec) == "employee" && emp == null) }, epf: who.UploadedBy));
                return (object)new { submission_id = id, files = sub.PendingImagesJson.Select(i => i.FileName), status = "pending" };
            }, ct);
        }
        catch
        {
            foreach (var f in saved) images.DeleteIfExists(f);    // nothing recorded → no orphan files
            throw;
        }
        finally
        {
            foreach (var (main, thumb) in staged) { images.DeleteIfExists(main); if (thumb != null) images.DeleteIfExists(thumb); }   // only left over when not placed
        }
    }
}
