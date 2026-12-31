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
            var node = JsonSerializer.SerializeToNode(row, Data.GalleryTables.Options)!.AsObject();
            foreach (var k in Editable.Where(input.ContainsKey)) node[k] = input[k]?.DeepClone();
            var updated = node.Deserialize<WebsiteContent>(Data.GalleryTables.Options)!;

            ValidateSlides(updated.FeaturedContentJson, updated.SliderSettingsJson);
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
            var folder = PublicService.SliderFolders[pageKey];
            foreach (var f in HeaderImages(updated)) if (!images.Exists(folder + "/" + f)) throw new ApiException(409, $"{f} is not in {folder}");
            // header images the published page no longer uses (replaced / removed) are deleted after the save; files still
            // referenced by this page — or used as a custom slide image — are kept
            var stale = HeaderImages(row).Except(HeaderImages(updated)).Except(updated.SliderImagesJson.Where(i => i.SourceType == "CUSTOM").Select(i => i.FileName)).ToList();
            var before = JsonSerializer.SerializeToNode(row, Data.GalleryTables.Options)!.AsObject();
            updated.UpdatedBy = user.EpfNo(); updated.UpdatedAt = Clock.Stamp();
            await w.SaveWebsiteContentAsync(updated);
            var after = JsonSerializer.SerializeToNode(updated, Data.GalleryTables.Options)!.AsObject();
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
            foreach (var f in stale) images.DeleteIfExists(folder + "/" + f);
            return (object)new { updated_at = updated.UpdatedAt, dropped };
        });
    }

    /* Slider entries (featured_content_json.slides) and page settings: the values the admin offers, nothing else. Text overrides
       are optional (missing = the event / competition's own Appearance wording); numbers are within the supported collage
       layouts (1–9 photographs), 1–5 generated slides and 3–30 seconds. */
    private static readonly HashSet<string> SlideKeys = new() { "slide_id", "source_type", "source_id", "enabled", "label", "eyebrow", "title", "sub", "action",
        "start", "end", "duration", "layout", "award_labels", "header", "header_source", "header_image", "photo_display", "photo_source", "shuffle", "slide_count", "theme" };
    public static void ValidateSlides(JsonObject featured, JsonObject settings)
    {
        static ApiException Bad(string m) => new(400, m);
        static int? Num(JsonNode? n) => n is JsonValue v && (v.TryGetValue<int>(out var i) || (v.TryGetValue<double>(out var d) && (i = (int)d) == d)) ? i : null;
        if (settings["max_photos"] is { } mp && Num(mp) is not (>= 1 and <= 9)) throw Bad("Photographs per slide must be between 1 and 9");
        if (settings["photo_display"] is { } spd && spd.ToString() is not ("cover" or "soft" or "contain")) throw Bad("Unknown photograph display style");
        if (settings["interval_ms"] is { } im && Num(im) is not (>= 3000 and <= 30000)) throw Bad("Seconds per slide must be between 3 and 30");
        foreach (var sl in (featured["slides"] as JsonArray ?? new JsonArray()).OfType<JsonObject>())
        {
            foreach (var k in sl.Select(x => x.Key).ToList()) if (!SlideKeys.Contains(k)) sl.Remove(k);   // unknown keys are not stored
            foreach (var k in new[] { "label", "eyebrow", "title", "sub", "action" })
                if (sl[k] is { } t && (t is not JsonValue tv || !tv.TryGetValue<string>(out var ts) || ts.Length > 200)) throw Bad("Slider text must be at most 200 characters");
            foreach (var k in new[] { "start", "end" })
                if (sl[k] is { } t && (t is not JsonValue tv || !tv.TryGetValue<string>(out var ts) || !System.Text.RegularExpressions.Regex.IsMatch(ts, @"^d{4}-d{2}-d{2}$"))) throw Bad("Display dates must be calendar dates");
            if (sl["layout"] is { } l && Num(l) is not (>= 1 and <= 9)) throw Bad("Photographs per slide must be between 1 and 9");
            if (sl["duration"] is { } du && Num(du) is not (>= 3000 and <= 30000)) throw Bad("Seconds per slide must be between 3 and 30");
            if (sl["slide_count"] is { } sc && Num(sc) is not (>= 1 and <= 5)) throw Bad("Number of slides must be between 1 and 5");
            if (sl["header"] is { } h && h.ToString() is not ("text" or "image" or "none")) throw Bad("Unknown header display");
            if (sl["photo_display"] is { } pd && pd.ToString() is not ("cover" or "soft" or "contain")) throw Bad("Unknown photograph display style");
            if (sl["header_source"] is { } hs && hs.ToString() is not ("record" or "custom")) throw Bad("Unknown header image source");
            if (sl["header_image"] is { } hf && !System.Text.RegularExpressions.Regex.IsMatch(hf.ToString(), @"^[a-z0-9][a-z0-9-]*.(jpg|jpeg|png|webp)$")) throw Bad("Invalid slider header image");
            if (sl["photo_source"] is { } ps && (h0(sl) == "EVENT" || ps.ToString() is not ("winners" or "others" or "all"))) throw Bad("Unknown photograph source");
            foreach (var k in new[] { "shuffle", "award_labels", "enabled" })
                if (sl[k] is { } b && (b is not JsonValue bv || !bv.TryGetValue<bool>(out _))) throw Bad($"{k} must be true or false");
        }
        static string? h0(JsonObject o) => o["source_type"]?.ToString();
    }

    private static IEnumerable<string> HeaderImages(WebsiteContent r) => (r.FeaturedContentJson["slides"] as JsonArray ?? new JsonArray()).OfType<JsonObject>()
        .Select(s => s["header_image"]?.ToString()).Where(f => !string.IsNullOrEmpty(f)).Select(f => f!).Distinct();

    /// <summary>Resolve an unsaved row for the live preview (nothing is saved).</summary>
    public async Task<object> PreviewAsync(string pageKey, JsonObject input, PublicService pub, ClaimsPrincipal user)
    {
        // read-only: any signed-in administrator who can view Website Content may preview (saving needs the homepage permission)
        var row = (await db.WebsiteContentAsync()).FirstOrDefault(r => r.PageKey == pageKey) ?? throw new ApiException(404, "Unknown page");
        var node = JsonSerializer.SerializeToNode(row, Data.GalleryTables.Options)!.AsObject();
        foreach (var k in Editable.Where(input.ContainsKey)) node[k] = input[k]?.DeepClone();
        return await pub.PreviewAsync(pageKey, node.Deserialize<WebsiteContent>(Data.GalleryTables.Options)!);
    }

    public const int HeaderMinWidth = 1200, HeaderMinHeight = 150;
    public async Task<object> UploadSliderImageAsync(string pageKey, string? name, Stream content, long length, ClaimsPrincipal user, CancellationToken ct, bool header = false)
    {
        Permissions.Require(user, "homepage");
        var folder = PublicService.SliderFolders.GetValueOrDefault(pageKey) ?? throw new ApiException(404, "Unknown page");
        var info = images.CheckPhoto(await ImageProbe.ReadAsync(content, ct), length, header ? "header image" : "image", header);
        // slider header banners (2000 × 150 px, 13.3:1 recommended; 8:1 still accepted): at least 1200 × 150; format, size and security checks as above
        if (header && (info.Width < HeaderMinWidth || info.Height < HeaderMinHeight))
            throw new ApiException(400, $"This header image is {info.Width} × {info.Height} px. Header images must be at least {HeaderMinWidth} px wide and {HeaderMinHeight} px high (2000 × 150 px, 13.3:1, recommended).", "IMAGE_TOO_SMALL");
        var b = Text.Slug(Path.GetFileNameWithoutExtension(name ?? "slider"));
        var baseName = b.Length == 0 ? "slider" : b[..Math.Min(60, b.Length)];
        var file = $"{baseName}.{info.Extension}";
        for (var n = 2; images.Exists(folder + "/" + file); n++) file = $"{baseName}-{n}.{info.Extension}";
        await images.SaveAsync(folder, file, content, ct);
        return new { file_name = file, url = PublicService.MediaUrl(folder + "/" + file) };   // referenced by the next content save
    }
}
