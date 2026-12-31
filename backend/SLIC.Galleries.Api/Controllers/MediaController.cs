using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;
using SLIC.Galleries.Api.Services;

namespace SLIC.Galleries.Api.Controllers;

/* /media/<path under images/> — the only way photographs are delivered (the images folder is not a static-file folder).
   Anyone: site assets (covers, banners, branding, website sliders) and approved photographs of PUBLISHED records.
   Signed-in administrators: any photograph (pending, rejected, unpublished).
   Signed-in employees: the photographs of their own submissions (My Submissions). Unpublishing a record stops public access at once. */
[ApiController, Route("media")]
public sealed class MediaController(ImageStorage images, PublicService pub, IGalleryData db) : ControllerBase
{
    [HttpGet("{**path}")]
    public async Task<IActionResult> Get(string path)
    {
        var rel = "images/" + path;
        string physical;
        try { physical = images.Physical(rel); } catch (ApiException) { return NotFound(); }
        if (!System.IO.File.Exists(physical))
        {   // uploads without a browser-made thumbnail (-t) fall back to the photograph itself
            var full = System.Text.RegularExpressions.Regex.Replace(rel, @"-t(.[a-z0-9]+)$", "$1", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
            if (full == rel) return NotFound();
            try { physical = images.Physical(full); } catch (ApiException) { return NotFound(); }
            if (!System.IO.File.Exists(physical)) return NotFound();
        }

        var isPublic = await pub.IsPublicAsync(rel);
        if (!isPublic && !(await HttpContext.AuthenticateAsync(AuthSchemes.Admin)).Succeeded && !await OwnPhotoAsync(rel)) return NotFound();   // 404, never "exists but forbidden"

        if (!isPublic)
        {
            Response.Headers.CacheControl = "private, no-store";
            return PhysicalFile(physical, ImageStorage.ContentType(physical), enableRangeProcessing: false);
        }
        /* Published photographs can be withdrawn (unpublished, rejected, removed, consent withdrawn), so they are never cached
           "immutable": the browser keeps the bytes but revalidates every use. The check above runs first, so a withdrawn
           photograph gets 404 — never a 304. The ETag / Last-Modified come from the file: an edited or replaced photograph
           (same name, new content) gets a new ETag, every unchanged photograph keeps its cached copy. */
        var fi = new FileInfo(physical);
        Response.Headers.CacheControl = "public, no-cache, must-revalidate";
        var tag = new Microsoft.Net.Http.Headers.EntityTagHeaderValue($"\"{fi.Length:x}-{fi.LastWriteTimeUtc.Ticks:x}\"");
        return PhysicalFile(physical, ImageStorage.ContentType(physical), new DateTimeOffset(fi.LastWriteTimeUtc), tag, enableRangeProcessing: false);
    }

    private async Task<bool> OwnPhotoAsync(string rel)
    {
        var auth = await HttpContext.AuthenticateAsync(AuthSchemes.Employee);
        var epf = auth.Succeeded ? auth.Principal!.EpfNo() : null;
        if (epf == null) return false;
        var file = rel[(rel.LastIndexOf('/') + 1)..];
        var folder = rel[..rel.LastIndexOf('/')];
        var original = System.Text.RegularExpressions.Regex.Replace(file, @"-t(\.[a-z0-9]+)$", "$1", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
        foreach (var s in await db.SubmissionsByEmployeeAsync(epf))
        {
            var r = await db.RecordAsync(s is EventSubmission ? SubmissionKind.Event : SubmissionKind.Internal, s.ParentId);
            if (r == null) continue;
            foreach (var st in Enum.GetValues<PhotoStatus>())
                if (r.FolderOf(st) == folder && s.Images(st).Any(i => i.FileName == original)) return true;
        }
        return false;
    }
}
