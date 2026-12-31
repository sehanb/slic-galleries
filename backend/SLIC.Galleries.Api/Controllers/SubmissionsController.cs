using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;
using SLIC.Galleries.Api.Services;

namespace SLIC.Galleries.Api.Controllers;

/* Photograph submissions.
   Upload form (multipart): files "photo" (one per photograph, in order), optional "thumb" files in the same order, and
   "photos" = JSON [{ caption, category_id }] in the same order. The photographs are already optimised / enhanced in the browser. */
[ApiController, Route("api/submissions")]
public sealed class SubmissionsController(SubmissionService submissions, IGalleryData db) : ControllerBase
{
    /// <summary>Events and internal competitions the signed-in employee may upload to, with their window and allowance.</summary>
    [HttpGet("available"), Authorize(AuthenticationSchemes = AuthSchemes.Employee)]
    public async Task<object> Available()
    {
        var emp = await submissions.EmployeeAsync(User.EpfNo());
        var list = new List<object>();
        foreach (var r in (await db.EventsAsync()).Cast<GalleryRecord>().Concat((await db.CompetitionsAsync()).Where(c => c.Kind == SubmissionKind.Internal)))
        {
            var status = RecordRules.SubmissionStatus(r);
            if (r.IsArchived || (status == "Closed" && !r.IsPublished)) continue;
            var (ok, _) = await submissions.EligibleAsync(r, emp);
            if (!ok) continue;   // restricted records are never shown
            list.Add(new
            {
                id = r.Id, kind = r.Kind == SubmissionKind.Event ? "event" : "internal", name = r.Name, slug = r.Slug, description = r.Description, status,
                submission_start_at = RecordRules.Window(r).open, submission_end_at = RecordRules.Window(r).close, cover = r.CoverImagePath is { } c ? PublicService.MediaUrl(c) : null,
                categories = RecordRules.ActiveCategories(r).Select(c => new { id = c.Id, name = c.Name, max = c.Max }), editor = RecordRules.EditorSettings(r),
                allowance = await submissions.AllowanceAsync(r, new(User.EpfNo())), published = r.IsPublished, scope = RecordRules.LimitScope(r),
                mode = RecordRules.CategoryMode(r) ? "category" : "general"
            });
        }
        return new { employee = emp, records = list };
    }

    /// <summary>Open competitions accepting entries now or soon (the /submit landing page; public-safe fields only).</summary>
    [HttpGet("open-competitions")]
    public async Task<object> OpenCompetitions() => (await db.CompetitionsAsync()).Where(c => c.Kind == SubmissionKind.Open && !c.IsArchived)
        .Select(c => new { c, status = RecordRules.SubmissionStatus(c) }).Where(x => x.status is "Open" or "Upcoming")
        .OrderBy(x => x.status == "Open" ? 0 : 1).ThenBy(x => x.c.SubmissionEndAt)
        .Select(x => new { id = x.c.Id, slug = x.c.Slug, name = x.c.Name, x.status, cover = x.c.CoverImagePath is { } p ? PublicService.MediaUrl(p) : null,
            submission_start_at = RecordRules.Window(x.c).Item1, submission_end_at = RecordRules.Window(x.c).Item2 }).ToList();

    /// <summary>What a submission link / QR code points at: public-safe details and whether it accepts submissions now
    /// (Open · Upcoming · Closed · Archived · Unavailable), so an old QR code always gets a clear message, never an error.</summary>
    [HttpGet("info/{kind}/{id}")]
    public async Task<object> Info(string kind, string id)
    {
        var k = RecordService.KindOf(kind);
        var r = await db.RecordAsync(k, id) ?? (k == null ? null : (await db.EventsAsync()).Cast<GalleryRecord>().Concat(await db.CompetitionsAsync()).FirstOrDefault(x => x.Slug == id && x.Kind == k));
        if (r == null) return new { status = "Unavailable", message = "This submission link is not valid." };
        var status = r.IsArchived ? "Archived" : RecordRules.SubmissionStatus(r);
        var (open, close) = RecordRules.Window(r);
        return new
        {
            status, id = r.Id, slug = r.Slug, kind = r.Kind == SubmissionKind.Event ? "event" : r.Kind.ToString().ToLowerInvariant(), name = r.Name, description = r.Description,
            cover = !r.IsArchived && r.CoverImagePath is { } c ? PublicService.MediaUrl(c) : null, submission_start_at = open, submission_end_at = close,   // an archived record's photographs are not public
            message = status switch { "Archived" => "This " + (r.Kind == SubmissionKind.Event ? "event" : "competition") + " has been archived and no longer accepts submissions.",
                "Closed" => "Submissions are closed.", "Upcoming" => "Submissions have not opened yet.", _ => null },
            categories = RecordRules.ActiveCategories(r).Select(x => new { id = x.Id, name = x.Name, max = x.Max, age_min = x.AgeMin, age_max = x.AgeMax, required = x.Required, min = x.Min, note = x.Note }),
            scope = RecordRules.LimitScope(r), published = r.IsPublished,
            editor = RecordRules.EditorSettings(r), appearance = r.AppearanceSettingsJson, notes = r.SubmissionSettingsJson["notes"],
            participation = new { who = r.ParticipationSettingsJson["who"], age_min = r.ParticipationSettingsJson["age_min"], age_max = r.ParticipationSettingsJson["age_max"],
                open_aud = r.ParticipationSettingsJson["open_aud"], max = RecordRules.MaxPhotos(r), mode = RecordRules.CategoryMode(r) ? "category" : "general" }
        };
    }

    /// <summary>Employee upload to an event or internal competition.</summary>
    [HttpPost("{kind}/{recordId}"), Authorize(AuthenticationSchemes = AuthSchemes.Employee), RequestSizeLimit(12 * 1024 * 1024)]
    public Task<object> Upload(string kind, string recordId, CancellationToken ct)
    {
        var k = RecordService.KindOf(kind);
        if (k is not (SubmissionKind.Event or SubmissionKind.Internal)) throw new ApiException(400, "kind must be event or internal");
        var details = Request.Form.TryGetValue("participant_details", out var d) && d.Count > 0 ? JsonNode.Parse(d[0]!) as JsonObject : null;
        return UploadFrom(Request, submissions, k, recordId, new(User.EpfNo(), ParticipantDetails: details), ct);
    }

    /// <summary>Open competition entries need participant verification (a one-time code); while OTP is disabled they are unavailable.</summary>
    private void OpenEntriesAvailable()
    {
        if (!HttpContext.RequestServices.GetRequiredService<AuthService>().OtpEnabled)
            throw new ApiException(503, "Online entries for this competition are temporarily unavailable.", "OPEN_ENTRIES_UNAVAILABLE");
    }

    /// <summary>Open competition entry by a verified participant (CAPTCHA + one-time code, see /api/auth/participant).</summary>
    [HttpPost("open/{competitionId}"), RequestSizeLimit(12 * 1024 * 1024)]
    public async Task<object> Open(string competitionId, CancellationToken ct)
    {
        OpenEntriesAvailable();
        var auth = await HttpContext.AuthenticateAsync(AuthSchemes.Participant);
        var contact = auth.Succeeded ? auth.Principal!.FindFirst("contact")?.Value : null;
        if (contact == null) throw new ApiException(401, "Please verify your mobile number or e-mail first");
        var f = Request.Form;
        var name = f["participant_name"].ToString();
        int? age = int.TryParse(f["age"], out var a) ? a : null;
        var details = f.TryGetValue("participant_details", out var d) && d.Count > 0 ? JsonNode.Parse(d[0]!) as JsonObject : new JsonObject();
        if (age != null) details!["age"] = age;
        var who = new SubmissionService.Submitter(null, name, contact.StartsWith('+') ? contact : null, contact.Contains('@') ? contact : null, age, details);
        return await UploadFrom(Request, submissions, SubmissionKind.Open, competitionId, who, ct);
    }

    /// <summary>The verified participant's remaining allowance for one participant name (a parent may enter several children).</summary>
    [HttpGet("open/{competitionId}/allowance")]
    public async Task<object> OpenAllowance(string competitionId, [FromQuery] string? participant_name)
    {
        OpenEntriesAvailable();
        var auth = await HttpContext.AuthenticateAsync(AuthSchemes.Participant);
        var contact = auth.Succeeded ? auth.Principal!.FindFirst("contact")?.Value : null;
        if (contact == null) throw new ApiException(401, "Please verify your mobile number or e-mail first");
        var r = await db.RecordAsync(SubmissionKind.Open, competitionId) ?? throw new ApiException(404, "Competition not found");
        return await submissions.AllowanceAsync(r, new(null, participant_name, contact.StartsWith('+') ? contact : null, contact.Contains('@') ? contact : null));
    }

    /// <summary>The signed-in employee's remaining allowance for one event / internal competition.</summary>
    [HttpGet("{kind}/{recordId}/allowance"), Authorize(AuthenticationSchemes = AuthSchemes.Employee)]
    public async Task<object> Allowance(string kind, string recordId)
    {
        var r = await db.RecordAsync(RecordService.KindOf(kind), recordId) ?? throw new ApiException(404, "Event or competition not found");
        return await submissions.AllowanceAsync(r, new(User.EpfNo()));
    }

    /// <summary>Submitted photographs the signed-in employee may see for one event / internal competition (read-only, paged,
    /// no review state). category: only that category. Visibility rules: SubmissionService.VisiblePhotosAsync.</summary>
    [HttpGet("{kind}/{recordId}/photos"), Authorize(AuthenticationSchemes = AuthSchemes.Employee)]
    public async Task<object> Photos(string kind, string recordId, [FromQuery] string? category, [FromQuery] int offset = 0, [FromQuery] int limit = 30)
    {
        var k = RecordService.KindOf(kind);
        if (k is not (SubmissionKind.Event or SubmissionKind.Internal)) throw new ApiException(400, "kind must be event or internal");
        var r = await db.RecordAsync(k, recordId) ?? throw new ApiException(404, "Event or competition not found");
        var (all, shared, scope) = await submissions.VisiblePhotosAsync(r, User.EpfNo()!);
        var L = string.IsNullOrEmpty(category) ? all : all.Where(p => p.CategoryId == category).ToList();
        offset = Math.Max(0, offset); limit = Math.Clamp(limit, 1, 60);
        var basePath = $"/api/submissions/{kind}/{Uri.EscapeDataString(recordId)}/photo/";
        Response.Headers.CacheControl = "private, no-store";
        return new
        {
            total = L.Count, shared, scope, offset, limit,
            // open: whether the employee may still edit / replace / remove their own photographs (the server checks again on every change)
            open = !r.IsArchived && RecordRules.SubmissionStatus(r) == "Open", closes_at = RecordRules.Window(r).close, own_total = L.Count(p => p.Own),
            items = L.Skip(offset).Take(limit).Select(p => new
            {
                id = p.SubmissionId + "-" + p.FileName, url = basePath + p.SubmissionId + "/" + Uri.EscapeDataString(p.FileName),
                thumb = basePath + p.SubmissionId + "/" + Uri.EscapeDataString(p.FileName) + "?thumb=1", caption = p.Caption, category_id = p.CategoryId, width = p.Width, height = p.Height,
                own = p.Own, submission_id = p.SubmissionId, file = p.FileName
            })
        };
    }

    /// <summary>One submitted photograph (authorised again on every request; private, never cached by shared caches).</summary>
    [HttpGet("{kind}/{recordId}/photo/{submissionId:long}/{fileName}"), Authorize(AuthenticationSchemes = AuthSchemes.Employee)]
    public async Task<IActionResult> Photo(string kind, string recordId, long submissionId, string fileName, [FromQuery] string? thumb = null)
    {
        var k = RecordService.KindOf(kind);
        if (k is not (SubmissionKind.Event or SubmissionKind.Internal)) return NotFound();
        var r = await db.RecordAsync(k, recordId);
        var physical = r == null ? null : await submissions.PhotoFileAsync(r, User.EpfNo()!, submissionId, fileName, thumb is "1" or "true");
        if (physical == null || !System.IO.File.Exists(physical)) return NotFound();   // 404, never "exists but forbidden"
        Response.Headers.CacheControl = "private, no-store";
        return PhysicalFile(physical, ImageStorage.ContentType(physical));
    }

    /// <summary>Edit (op=edit, the same photograph changed in the editor) or replace (op=replace) one of the employee's own
    /// photographs: multipart "photo" (+ optional "thumb", "caption"). Ownership, the submission period and confirmed results are
    /// checked by SubmissionService.ModifyAsync; the allowance is unchanged.</summary>
    [HttpPut("{kind}/{recordId}/photo/{submissionId:long}/{fileName}"), Authorize(AuthenticationSchemes = AuthSchemes.Employee), RequestSizeLimit(3 * 1024 * 1024)]
    public async Task<object> Modify(string kind, string recordId, long submissionId, string fileName, CancellationToken ct)
    {
        var k = RecordService.KindOf(kind);
        if (k is not (SubmissionKind.Event or SubmissionKind.Internal)) throw new ApiException(400, "kind must be event or internal");
        var form = await Request.ReadFormAsync(ct);
        var file = form.Files.GetFile("photo") ?? throw new ApiException(400, "Choose a photograph");
        var op = form["op"].ToString();
        await using var main = file.OpenReadStream();
        var t = form.Files.GetFile("thumb"); await using var thumb = t?.OpenReadStream();
        var meta = form.TryGetValue("photos", out var m) && m.Count > 0 ? (JsonNode.Parse(m[0]!) as JsonArray)?.FirstOrDefault() as JsonObject : null;
        var caption = form.TryGetValue("caption", out var c) ? c.ToString() : meta?["caption"]?.ToString();
        return await submissions.ModifyAsync(k.Value, recordId, User.EpfNo()!, submissionId, fileName, new(main, file.Length, caption, null, thumb), op == "replace", ct);
    }

    /// <summary>Remove one of the employee's own photographs (releases one place in the allowance).</summary>
    [HttpDelete("{kind}/{recordId}/photo/{submissionId:long}/{fileName}"), Authorize(AuthenticationSchemes = AuthSchemes.Employee)]
    public Task<object> Remove(string kind, string recordId, long submissionId, string fileName, CancellationToken ct)
    {
        var k = RecordService.KindOf(kind);
        if (k is not (SubmissionKind.Event or SubmissionKind.Internal)) throw new ApiException(400, "kind must be event or internal");
        return submissions.RemoveAsync(k.Value, recordId, User.EpfNo()!, submissionId, fileName, ct);
    }

    internal static async Task<object> UploadFrom(HttpRequest request, SubmissionService submissions, SubmissionKind? kind, string recordId, SubmissionService.Submitter who, CancellationToken ct)
    {
        var form = await request.ReadFormAsync(ct);
        var files = form.Files.GetFiles("photo");
        var thumbs = form.Files.GetFiles("thumb");
        var meta = form.TryGetValue("photos", out var m) && m.Count > 0 ? JsonNode.Parse(m[0]!) as JsonArray ?? new JsonArray() : new JsonArray();
        var streams = new List<Stream>();
        try
        {
            var photos = files.Select((f, i) =>
            {
                var s = f.OpenReadStream(); streams.Add(s);
                Stream? t = i < thumbs.Count ? thumbs[i].OpenReadStream() : null; if (t != null) streams.Add(t);
                var info = meta.Count > i ? meta[i] as JsonObject : null;
                return new SubmissionService.UploadPhoto(s, f.Length, info?["caption"]?.ToString(), info?["category_id"]?.ToString(), t);
            }).ToList();
            // requested: the size of the batch still to come for this allowance (refuses an over-limit batch before anything is saved);
            // request_id: one per photograph, so a retry or double click is not saved twice
            int? requested = int.TryParse(form["requested"], out var q) && q > 0 && q <= 10000 ? q : null;
            var requestId = form["request_id"].ToString();
            return await submissions.UploadAsync(kind, recordId, who, photos, ct, requested, string.IsNullOrWhiteSpace(requestId) ? null : requestId);
        }
        finally { foreach (var s in streams) await s.DisposeAsync(); }
    }
}
