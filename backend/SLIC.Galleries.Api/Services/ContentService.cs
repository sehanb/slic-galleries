using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Nodes;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Services;

/* Website Content (GALLERY_WEBSITE_CONTENT: HOME, OPEN_COMPETITIONS, INTERNAL_COMPETITIONS). Slider references to photographs
   that are no longer approved are dropped on save (and reported back), never stored. Custom slider images are uploaded into
   images/website-sliders/<page>/ and referenced as source_type CUSTOM. */
public sealed class ContentService(IGalleryData db, ImageStorage images)
{
    private static readonly string[] Editable = { "page_title", "slider_enabled", "slider_settings_json", "slider_images_json", "featured_content_json", "section_settings_json", "appearance_settings_json" };

    public async Task<IReadOnlyList<WebsiteContent>> AllAsync() => await db.WebsiteContentAsync();

    public async Task<object> SaveAsync(string pageKey, JsonObject input, string? expectUpdatedAt, ClaimsPrincipal user)
    {
        Permissions.Require(user, "homepage");
        if (!PublicService.SliderFolders.ContainsKey(pageKey)) throw new ApiException(404, "Unknown page");
        return await db.WriteAsync(async w =>
        {
            var row = (await w.WebsiteContentAsync()).FirstOrDefault(r => r.PageKey == pageKey) ?? throw new ApiException(404, "Unknown page");
            if (expectUpdatedAt != row.UpdatedAt) throw new ApiException(409, "Someone else has changed this page — reload to see it");
            var node = JsonSerializer.SerializeToNode(row, Data.Json.JsonTables.Options)!.AsObject();
            foreach (var k in Editable.Where(input.ContainsKey)) node[k] = input[k]?.DeepClone();
            var updated = node.Deserialize<WebsiteContent>(Data.Json.JsonTables.Options)!;

            var dropped = new List<string>();
            var kept = new List<SliderImage>();
            foreach (var i in updated.SliderImagesJson)
            {
                if (i.SourceType == "CUSTOM")
                {
                    if (!images.Exists(PublicService.SliderFolders[pageKey] + "/" + i.FileName)) throw new ApiException(409, $"{i.FileName} is not in {PublicService.SliderFolders[pageKey]}");
                    kept.Add(i); continue;
                }
                var rec = await w.RecordAsync(null, i.SourceId ?? "");
                if (rec == null || rec.Kind.SourceType() != i.SourceType) throw new ApiException(409, $"Unknown source {i.SourceId}");
                if ((await w.SubmissionsOfAsync(rec.Kind, rec.Id)).Any(s => s.ApprovedImagesJson.Any(x => x.FileName == i.FileName))) kept.Add(i);
                else dropped.Add($"{i.SourceId}/{i.FileName}");
            }
            updated.SliderImagesJson = kept;
            var before = JsonSerializer.SerializeToNode(row, Data.Json.JsonTables.Options)!.AsObject();
            updated.UpdatedBy = user.EpfNo(); updated.UpdatedAt = Clock.Stamp();
            await w.SaveWebsiteContentAsync(updated);
            var after = JsonSerializer.SerializeToNode(updated, Data.Json.JsonTables.Options)!.AsObject();
            var changes = AuditService.Diff(before, after, new[] { "slider_enabled", "slider_settings_json" }, new HashSet<string> { "slider_settings_json" });
            int Slides(JsonObject o) => (o["featured_content_json"]?["slides"] as JsonArray)?.Count ?? 0;
            int Photos(JsonObject o) => (o["slider_images_json"] as JsonArray)?.Count ?? 0;
            if (!JsonNode.DeepEquals(before["featured_content_json"], after["featured_content_json"])) changes["slides"] = AuditService.Change(Slides(before), Slides(after));
            if (!JsonNode.DeepEquals(before["slider_images_json"], after["slider_images_json"])) changes["chosen_photographs"] = AuditService.Change(Photos(before), Photos(after));
            if (changes.Count > 0)
            {
                var (action, page) = pageKey switch { "HOME" => ("UPDATE_HOME_PAGE", "Home Page"), "OPEN_COMPETITIONS" => ("UPDATE_OPEN_COMPETITIONS", "Open Competitions"), _ => ("UPDATE_INTERNAL_COMPETITIONS", "Internal Competitions") };
                await w.AddAuditAsync(AuditService.Entry(user, AuditModules.Website, action, pageKey, $"Published website content: {page}", changes));
            }
            return (object)new { updated_at = updated.UpdatedAt, dropped };
        });
    }

    /// <summary>Resolve an unsaved row for the live preview (nothing is saved).</summary>
    public async Task<object> PreviewAsync(string pageKey, JsonObject input, PublicService pub, ClaimsPrincipal user)
    {
        // read-only: any signed-in administrator who can view Website Content may preview (saving needs the homepage permission)
        var row = (await db.WebsiteContentAsync()).FirstOrDefault(r => r.PageKey == pageKey) ?? throw new ApiException(404, "Unknown page");
        var node = JsonSerializer.SerializeToNode(row, Data.Json.JsonTables.Options)!.AsObject();
        foreach (var k in Editable.Where(input.ContainsKey)) node[k] = input[k]?.DeepClone();
        return await pub.PreviewAsync(pageKey, node.Deserialize<WebsiteContent>(Data.Json.JsonTables.Options)!);
    }

    public async Task<object> UploadSliderImageAsync(string pageKey, string? name, Stream content, long length, ClaimsPrincipal user, CancellationToken ct)
    {
        Permissions.Require(user, "homepage");
        var folder = PublicService.SliderFolders.GetValueOrDefault(pageKey) ?? throw new ApiException(404, "Unknown page");
        if (length <= 0 || length > images.Options.MaxUploadBytes) throw new ApiException(400, "The image is empty or too large");
        var info = await ImageProbe.ReadAsync(content, ct) ?? throw new ApiException(400, "Only JPG, PNG or WebP images");
        var b = Text.Slug(Path.GetFileNameWithoutExtension(name ?? "slider"));
        var baseName = b.Length == 0 ? "slider" : b[..Math.Min(60, b.Length)];
        var file = $"{baseName}.{info.Extension}";
        for (var n = 2; images.Exists(folder + "/" + file); n++) file = $"{baseName}-{n}.{info.Extension}";
        await images.SaveAsync(folder, file, content, ct);
        return new { file_name = file, url = PublicService.MediaUrl(folder + "/" + file) };   // referenced by the next content save
    }
}
