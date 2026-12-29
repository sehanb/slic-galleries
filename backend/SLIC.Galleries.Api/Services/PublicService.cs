using System.Text.Json.Nodes;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Services;

/* Everything the public website reads. Only approved photographs of PUBLISHED events / competitions that are really in the
   approved folder are visible. Responses never contain EPF numbers, contact details, review history, remarks or file-system
   paths — photographs are addressed by their /media URL.

   The public photograph index (one small entry per visible photograph) is built once and kept until data or files change,
   so a gallery page is a filter + sort + one page of results, not a scan of folders or tables.
   Gallery order = sort key, then a hash of (seed, photo id): the same seed always gives the same order, so pages never overlap
   and a visit's shuffle stays stable while filtering (the seed is chosen by the page, once per visit). */
public sealed class PublicService
{
    private readonly IGalleryData _db;
    private readonly ImageStorage _images;
    private readonly OrganisationService _org;
    private volatile Index? _index;
    private readonly SemaphoreSlim _build = new(1, 1);

    public PublicService(IGalleryData db, ImageStorage images, OrganisationService org)
    {
        _db = db; _images = images; _org = org;
        db.Changed += _ => Invalidate();
    }

    public void Invalidate() { _index = null; _images.Invalidate(); }

    public static string MediaUrl(string relativePath) => "/media/" + relativePath["images/".Length..];
    public static string ThumbUrl(string relativePath) => MediaUrl(ImageStorage.Thumb(relativePath));
    public static string IdOf(string fileName) => System.IO.Path.GetFileNameWithoutExtension(fileName);

    public sealed record Photo(SubmissionKind Kind, string RecordId, string RecordName, string FileName, string Path, string? Caption, string? CategoryId, string? CategoryName,
        int? Width, int? Height, long SubmissionId, string? BranchId, string? DepartmentId, int? Year, string Label, JsonObject? Details, bool Featured);

    private sealed class Index
    {
        public required List<GalleryRecord> Published;
        public required List<Photo> Photos;                       // newest submission first
        public required ILookup<string, Photo> ByRecord;
    }

    private async Task<Index> IndexAsync()
    {
        if (_index is { } i) return i;
        await _build.WaitAsync();
        try
        {
            if (_index is { } again) return again;
            var events = await _db.EventsAsync();
            var comps = await _db.CompetitionsAsync();
            var employees = (await _db.EmployeesAsync()).ToDictionary(e => e.EpfNo, e => e.EmployeeName);
            var home = (await _db.WebsiteContentAsync()).FirstOrDefault(r => r.PageKey == "HOME");
            // "featured" photographs = the event photographs chosen for the home slider
            var featured = (home?.SliderImagesJson ?? new()).Where(x => x.SourceType == "EVENT").Select(x => (x.SourceId, x.FileName)).ToHashSet();
            var published = events.Cast<GalleryRecord>().Concat(comps).Where(r => r.IsPublished).ToList();
            var photos = new List<Photo>();
            foreach (var r in published)
            {
                var have = _images.Listing(r.ApprovedFolderPath);
                var cats = RecordRules.ActiveCategories(r).ToDictionary(c => c.Id, c => c.Name);
                int? year = r is GalleryEvent e ? YearOf(e) : AppearanceInt(r, "year");
                foreach (var s in (await _db.SubmissionsOfAsync(r.Kind, r.Id)).OrderByDescending(s => s.SubmissionId))
                {
                    var es = s as EmployeeSubmission;
                    JsonObject? details = (s as InternalSubmission)?.ParticipantDetailsJson ?? (s as OpenSubmission)?.ParticipantDetailsJson;
                    var label = s switch
                    {
                        OpenSubmission o => o.ParticipantName ?? "",
                        InternalSubmission n => n.ParticipantDetailsJson["entrant_name"]?.ToString() ?? (n.EpfNo != null ? employees.GetValueOrDefault(n.EpfNo, "") : ""),
                        EventSubmission v => v.EpfNo != null ? employees.GetValueOrDefault(v.EpfNo, "") : "",
                        _ => ""
                    };
                    foreach (var img in s.ApprovedImagesJson.Where(x => have.Contains(x.FileName)))
                    {
                        var cid = img.CategoryId?.ToString();
                        photos.Add(new Photo(r.Kind, r.Id, r.Name, img.FileName, r.ApprovedFolderPath + "/" + img.FileName, img.Caption, cid, cid != null ? cats.GetValueOrDefault(cid) : null,
                            img.Width, img.Height, s.SubmissionId, es?.BranchId, es?.DepartmentId, year, label, details, featured.Contains((r.Id, img.FileName))));
                    }
                }
            }
            return _index = new Index { Published = published, Photos = photos, ByRecord = photos.ToLookup(p => p.RecordId) };
        }
        finally { _build.Release(); }
    }

    private static int? AppearanceInt(GalleryRecord r, string key) =>
        r.AppearanceSettingsJson[key] is JsonValue v && v.TryGetValue<int>(out var y) ? y : null;

    private static int? YearOf(GalleryEvent e) =>
        AppearanceInt(e, "year") ?? (e.EventStartDate is { Length: >= 4 } d && int.TryParse(d[..4], out var y2) ? y2 : null);

    /// <summary>The same 32-bit FNV-1a hash the static site used, so a seed gives the same order.</summary>
    private static uint Hash(string s)
    {
        unchecked
        {
            uint h = 2166136261;
            foreach (var c in s) { h ^= c; h *= 16777619; }
            return h;
        }
    }

    /* ---------------- events ---------------- */
    public async Task<List<object>> EventsAsync()
    {
        var ix = await IndexAsync();
        var cats = (await _db.CategoriesAsync()).ToDictionary(c => c.CategoryId, c => c.CategoryName);
        return ix.Published.OfType<GalleryEvent>().Select(e => EventDto(e, ix, cats)).ToList();
    }

    public async Task<object> EventAsync(string slugOrId)
    {
        var ix = await IndexAsync();
        var e = ix.Published.OfType<GalleryEvent>().FirstOrDefault(x => x.Slug == slugOrId || x.EventId == slugOrId) ?? throw new ApiException(404, "Event not found");
        var cats = (await _db.CategoriesAsync()).ToDictionary(c => c.CategoryId, c => c.CategoryName);
        return EventDto(e, ix, cats);
    }

    private static object EventDto(GalleryEvent e, Index ix, Dictionary<int, string> cats)
    {
        var photos = ix.ByRecord[e.EventId].ToList();
        var cover = e.CoverImagePath ?? (photos.Count > 0 ? photos[^1].Path : null);
        return new
        {
            id = e.EventId, slug = e.Slug, name = e.EventName, description = e.Description, year = YearOf(e),
            start_date = e.EventStartDate, end_date = e.EventEndDate, category = e.CategoryId is int c ? cats.GetValueOrDefault(c) : null,
            cover = cover is { } p ? MediaUrl(p) : null, cover_thumb = cover is { } q ? ThumbUrl(q) : null, banner = e.BannerImagePath is { } b ? MediaUrl(b) : null,
            submission_start_at = e.SubmissionStartAt, submission_end_at = e.SubmissionEndAt, submission_status = RecordRules.SubmissionStatus(e),
            published_at = e.PublishedAt, photo_count = photos.Count, branch_count = photos.Select(p => p.BranchId).Where(x => x != null).Distinct().Count(),
            photo_categories = photos.Select((p, i) => (p, i)).OrderBy(x => x.p.SubmissionId).ThenBy(x => x.i).Select(x => x.p.CategoryName).Where(n => n != null).Distinct(),   // order of appearance in the data has_featured = photos.Any(p => p.Featured),
            appearance = e.AppearanceSettingsJson, submission_settings = PublicSubmissionSettings(e)
        };
    }

    /// <summary>Submission categories and photo editor settings — the parts of submission_settings_json pages may see.</summary>
    private static object PublicSubmissionSettings(GalleryRecord r) => new
    {
        categories = (r.SubmissionSettingsJson["categories"] as JsonArray ?? new JsonArray()).OfType<JsonObject>()
            .Where(c => !(c["archived"] is JsonValue a && a.TryGetValue<bool>(out var x) && x))
            .Select(c => new
            {
                id = c["id"]?.ToString(), name = c["name"]?.ToString(), type = c["type"]?.ToString(), group = c["group"]?.ToString(), parent = c["parent"]?.ToString(),
                order = c["order"] is JsonValue o && o.TryGetValue<int>(out var n) ? n : 0, max = c["max"]?.DeepClone(),
                age_min = c["age_min"]?.DeepClone(), age_max = c["age_max"]?.DeepClone()
            }),
        category_label = r.SubmissionSettingsJson["category_label"]?.ToString(),
        editor = RecordRules.EditorSettings(r)
    };

    /* ---------------- photographs (galleries, branch explorer, search) ---------------- */
    public sealed record PhotoQuery(string? Event, int? Year, string? Branch, string? Region, string? Department, string? Category, string? Q,
        int Offset = 0, int Limit = 40, string? Sort = null, string? Seed = null, bool Featured = false, string? CategoryName = null);

    public async Task<object> PhotosAsync(PhotoQuery q)
    {
        var ix = await IndexAsync();
        var list = Sorted(await FilterAsync(ix, q), q.Sort, q.Seed);
        var limit = Math.Clamp(q.Limit, 1, 100);
        var offset = Math.Max(0, q.Offset);
        return new { total = list.Count, offset, limit, photos = list.Skip(offset).Take(limit).Select(PhotoDto) };
    }

    private static List<Photo> Sorted(List<Photo> list, string? sort, string? seed)
    {
        seed ??= "";
        IOrderedEnumerable<Photo> o = sort switch
        {
            "newest" => list.OrderByDescending(p => p.Year ?? 0),
            "oldest" => list.OrderBy(p => p.Year ?? 0),
            "event" => list.OrderBy(p => p.RecordName, StringComparer.OrdinalIgnoreCase),
            _ => list.OrderByDescending(p => p.Featured)
        };
        return o.ThenBy(p => Hash(seed + ":" + IdOf(p.FileName))).ThenBy(p => IdOf(p.FileName), StringComparer.Ordinal).ToList();
    }

    /// <summary>Photograph counts per branch, department and event for the current filters (the filter panels show these).</summary>
    public async Task<object> CountsAsync(PhotoQuery q)
    {
        var ix = await IndexAsync();
        var byEvent = await FilterAsync(ix, q with { Event = null, Year = null });
        var byBranch = await FilterAsync(ix, q with { Branch = null, Region = null });      // each panel ignores only its own filter
        var byDept = await FilterAsync(ix, q with { Department = null });
        return new
        {
            total = (await FilterAsync(ix, q)).Count, all_events = byEvent.Count, all_branches = byBranch.Count, all_departments = byDept.Count,
            events = byEvent.GroupBy(p => p.RecordId).ToDictionary(g => g.Key, g => g.Count()),
            branches = byBranch.Where(p => p.BranchId != null).GroupBy(p => p.BranchId!).ToDictionary(g => g.Key, g => g.Count()),
            departments = byDept.Where(p => p.DepartmentId != null).GroupBy(p => p.DepartmentId!).ToDictionary(g => g.Key, g => g.Count())
        };
    }

    /// <summary>For each published event: the branches and departments it has photographs from (Events page filters).</summary>
    public async Task<object> FacetsAsync()
    {
        var ix = await IndexAsync();
        return ix.Published.OfType<GalleryEvent>().ToDictionary(e => e.EventId, e => new
        {
            branches = ix.ByRecord[e.EventId].Select(p => p.BranchId).Where(x => x != null).Distinct(),
            departments = ix.ByRecord[e.EventId].Select(p => p.DepartmentId).Where(x => x != null).Distinct()
        });
    }

    private async Task<List<Photo>> FilterAsync(Index ix, PhotoQuery q)
    {
        IEnumerable<Photo> p = q.Event is { Length: > 0 } ev ? ix.ByRecord[ev] : ix.Photos.Where(x => x.Kind == SubmissionKind.Event);
        if (q.Year != null) p = p.Where(x => x.Year == q.Year);
        if (q.Branch is { Length: > 0 } br) p = p.Where(x => x.BranchId == br);
        if (q.Region != null) { var ids = await _org.BranchIdsOfRegionAsync(q.Region); p = p.Where(x => x.BranchId != null && ids.Contains(x.BranchId)); }
        if (q.Department != null) p = p.Where(x => x.DepartmentId == q.Department);
        if (q.Category is { Length: > 0 } cat) p = p.Where(x => x.CategoryId == cat);
        if (q.CategoryName is { Length: > 0 } cn) p = p.Where(x => x.CategoryName == cn);
        if (q.Featured) p = p.Where(x => x.Featured);
        if (q.Q is { Length: > 0 } text)
        {
            var t = text.Trim();
            var branches = (await _db.BranchesAsync()).ToDictionary(b => b.BranchId, b => b.BranchName);
            var depts = (await _db.DepartmentsAsync()).ToDictionary(d => d.DepartmentId, d => d.DepartmentName);
            bool Has(string? s) => s != null && s.Contains(t, StringComparison.OrdinalIgnoreCase);
            p = p.Where(x => Has(x.Caption) || Has(x.RecordName) || (x.BranchId != null && Has(branches.GetValueOrDefault(x.BranchId)))
                || (x.DepartmentId is string d && Has(depts.GetValueOrDefault(d))));
        }
        return p.ToList();
    }

    private static object PhotoDto(Photo p) => new
    {
        id = IdOf(p.FileName), record_id = p.RecordId, event_name = p.RecordName, url = MediaUrl(p.Path), thumb = ThumbUrl(p.Path),
        caption = p.Caption, category_id = p.CategoryId, category = p.CategoryName, width = p.Width, height = p.Height,
        branch_id = p.BranchId, department_id = p.DepartmentId, featured = p.Featured
    };

    /* ---------------- competitions ---------------- */
    public async Task<List<object>> CompetitionsAsync(string? type)
    {
        var ix = await IndexAsync();
        var cats = (await _db.CategoriesAsync()).ToDictionary(c => c.CategoryId, c => c.CategoryName);
        return ix.Published.OfType<Competition>().Where(c => type == null || c.CompetitionType.Equals(type, StringComparison.OrdinalIgnoreCase))
            .Select(c => CompetitionDto(c, ix, cats)).ToList();
    }

    public async Task<object> CompetitionAsync(string slugOrId)
    {
        var ix = await IndexAsync();
        var c = Published(ix, slugOrId);
        var cats = (await _db.CategoriesAsync()).ToDictionary(x => x.CategoryId, x => x.CategoryName);
        return CompetitionDto(c, ix, cats);
    }

    private static Competition Published(Index ix, string slugOrId) =>
        ix.Published.OfType<Competition>().FirstOrDefault(x => x.Slug == slugOrId || x.CompetitionId == slugOrId) ?? throw new ApiException(404, "Competition not found");

    private static object CompetitionDto(Competition c, Index ix, Dictionary<int, string> cats)
    {
        var entries = ix.ByRecord[c.CompetitionId].ToList();
        var visible = entries.Select(p => (p.SubmissionId, p.FileName)).ToHashSet();
        var cover = c.CoverImagePath != null && entries.Any(p => p.Path == c.CoverImagePath) ? c.CoverImagePath : entries.Count > 0 ? entries[^1].Path : null;
        return new
        {
            id = c.CompetitionId, slug = c.Slug, type = c.CompetitionType.ToLowerInvariant(), name = c.CompetitionName, description = c.Description,
            category = c.CategoryId is int k ? cats.GetValueOrDefault(k) : null, start_date = c.CompetitionStartDate, end_date = c.CompetitionEndDate,
            cover = cover is { } p ? MediaUrl(p) : null, cover_thumb = cover is { } q ? ThumbUrl(q) : null, banner = c.BannerImagePath is { } b ? MediaUrl(b) : null,
            submission_start_at = c.SubmissionStartAt, submission_end_at = c.SubmissionEndAt, submission_status = RecordRules.SubmissionStatus(c),
            entry_count = entries.Count, winner_count = c.ResultsPublic ? c.WinnersJson.Count(w => visible.Contains((w.SubmissionId, w.FileName))) : 0,
            results_public = c.ResultsPublic, award_groups = c.JudgingSettingsJson["award_groups"], appearance = c.AppearanceSettingsJson, submission_settings = PublicSubmissionSettings(c)
        };
    }

    private static object EntryDto(Photo p, Dictionary<string, RegionBranch> branches, Competition c)
    {
        var b = p.BranchId != null ? branches.GetValueOrDefault(p.BranchId) : null;
        var type = p.Details?["entrant_type"]?.ToString();
        var internalComp = c.Kind == SubmissionKind.Internal;
        return new
        {
            id = IdOf(p.FileName), submission_id = p.SubmissionId, url = MediaUrl(p.Path), thumb = ThumbUrl(p.Path), title = p.Caption, name = p.Label,
            category_id = p.CategoryId, width = p.Width, height = p.Height, type = type is "employee" ? null : type,
            branch = internalComp && type != "branch" ? b?.BranchName : null,
            region = internalComp && type == "branch" && b?.RegionName != null ? b.RegionName + " Region" : null,
            members = p.Details?["members"]?.ToString()
        };
    }

    /// <summary>Approved, visible entries of a competition, one page at a time (shuffled by the visit's seed), with per-category counts.</summary>
    public async Task<object> EntriesAsync(string slugOrId, string? category, int offset, int limit, string? seed = null)
    {
        var ix = await IndexAsync();
        var c = Published(ix, slugOrId);
        var branches = (await _db.BranchesAsync()).ToDictionary(b => b.BranchId);
        var parent = (RecordRules.ActiveCategories(c).Count > 0 ? (c.SubmissionSettingsJson["categories"] as JsonArray)!.OfType<JsonObject>() : Enumerable.Empty<JsonObject>())
            .ToDictionary(x => x["id"]?.ToString() ?? "", x => x["parent"]?.ToString());
        bool In(Photo p, string? cat) => cat == null || p.CategoryId == cat || (p.CategoryId != null && parent.GetValueOrDefault(p.CategoryId) == cat);
        var all = ix.ByRecord[c.CompetitionId].ToList();
        var list = all.Where(p => In(p, category)).OrderBy(p => Hash((seed ?? "") + IdOf(p.FileName))).ToList();
        limit = Math.Clamp(limit, 1, 100); offset = Math.Max(0, offset);
        return new
        {
            total = list.Count, offset, limit,
            category_counts = all.GroupBy(p => p.CategoryId ?? "").ToDictionary(g => g.Key, g => g.Count()),
            entries = list.Skip(offset).Take(limit).Select(p => EntryDto(p, branches, c))
        };
    }

    /// <summary>Winners straight from competitions.winners_json (array order = display order); only while results are public.</summary>
    public async Task<object> WinnersAsync(string slugOrId)
    {
        var ix = await IndexAsync();
        var c = Published(ix, slugOrId);
        if (!c.ResultsPublic) return new { winners = Array.Empty<object>() };
        var branches = (await _db.BranchesAsync()).ToDictionary(b => b.BranchId);
        var visible = ix.ByRecord[c.CompetitionId].ToDictionary(p => (p.SubmissionId, p.FileName));
        return new
        {
            winners = c.WinnersJson.Select((w, order) => (w, order)).Where(x => visible.ContainsKey((x.w.SubmissionId, x.w.FileName))).Select(x => new
            {
                entry = EntryDto(visible[(x.w.SubmissionId, x.w.FileName)], branches, c),
                award_name = x.w.AwardName, award_rank = x.w.AwardRank, award_group = x.w.AwardGroup, category_id = x.w.CategoryId?.ToString(), is_featured = x.w.IsFeatured, order = x.order
            })
        };
    }

    /* ---------------- website content & sliders ---------------- */
    public static readonly IReadOnlyDictionary<string, string> SliderFolders = new Dictionary<string, string>
    {
        ["HOME"] = "images/website-sliders/home", ["OPEN_COMPETITIONS"] = "images/website-sliders/open-competitions",
        ["INTERNAL_COMPETITIONS"] = "images/website-sliders/internal-competitions"
    };
    public sealed record SlidePhoto(string Id, string Url, string Thumb, string Label);
    private static readonly Dictionary<SubmissionKind, string> PageOf = new() { [SubmissionKind.Open] = "OPEN_COMPETITIONS", [SubmissionKind.Internal] = "INTERNAL_COMPETITIONS" };

    /// <summary>A page's public configuration plus its slides resolved to photographs (only the configured number per slide).</summary>
    public async Task<object> ContentAsync(string pageKey)
    {
        var rows = await _db.WebsiteContentAsync();
        var row = rows.FirstOrDefault(r => r.PageKey == pageKey) ?? throw new ApiException(404, "Unknown page");
        return new
        {
            page_key = row.PageKey, page_title = row.PageTitle, slider_enabled = row.SliderEnabled, slider_settings = row.SliderSettingsJson,
            featured_content = row.FeaturedContentJson, section_settings = row.SectionSettingsJson, appearance = row.AppearanceSettingsJson,
            slides = await SlidesAsync(row, rows)
        };
    }

    /* A slide names an event or competition. Its photographs: in MANUAL mode the chosen slider_images_json references (plus CUSTOM
       promotional images of that slide; on the home page a competition falls back to its own page's selection); in AUTO mode, or
       when nothing was chosen, winners and / or approved photographs, newest first or shuffled once per load. Unpublished,
       disabled, out-of-date or photo-less slides are left out. A photo = { id, url, thumb, label (caption or award) }. */
    private async Task<List<object>> SlidesAsync(WebsiteContent row, IReadOnlyList<WebsiteContent> rows, Dictionary<string, object>? report = null)
    {
        // report (admin preview): slide_id → { show, error } — why a slide is not shown, or how many photographs it shows
        var ix = await IndexAsync();
        var S = row.SliderSettingsJson;
        string? Str(JsonObject o, string k) => o[k] is JsonValue v ? v.ToString() : null;
        bool Flag(string k) => !(S[k] is JsonValue v && v.TryGetValue<bool>(out var b) && !b);
        var today = DateTimeOffset.UtcNow.ToOffset(TimeSpan.FromHours(5.5)).ToString("yyyy-MM-dd");
        var slides = new List<object>();
        foreach (var sl in (row.FeaturedContentJson["slides"] as JsonArray ?? new JsonArray()).OfType<JsonObject>())
        {
            var sid = Str(sl, "slide_id") ?? "";
            bool Skip(string why) { report?.TryAdd(sid, new { show = 0, error = why }); return true; }
            if (sl["enabled"] is JsonValue en && en.TryGetValue<bool>(out var on) && !on && Skip("Disabled")) continue;
            if (Str(sl, "start") is { Length: > 0 } st && string.CompareOrdinal(today, st) < 0 && Skip("Starts " + st)) continue;
            if (Str(sl, "end") is { Length: > 0 } ed && string.CompareOrdinal(today, ed) > 0 && Skip("Ended " + ed)) continue;
            var type = Str(sl, "source_type"); var id = Str(sl, "source_id");
            if (row.PageKey == "HOME" && type != "EVENT" && !Flag("include_competitions") && Skip("Competitions are not included on the home page")) continue;
            var rec = ix.Published.FirstOrDefault(r => r.Id == id && (type == "EVENT") == (r.Kind == SubmissionKind.Event));
            if (rec == null && Skip("Not published")) continue;
            var photos = ix.ByRecord[rec.Id].ToList();
            var byFile = photos.GroupBy(p => p.FileName).ToDictionary(g => g.Key, g => g.First());
            var wins = rec is Competition c ? c.WinnersJson.Where(w => byFile.ContainsKey(w.FileName)).ToList() : new List<Winner>();
            string LabelOf(Photo p) => rec is Competition ? wins.FirstOrDefault(w => w.FileName == p.FileName)?.AwardName ?? "" : p.Caption ?? "";
            int.TryParse(Str(sl, "layout"), out var layout); int.TryParse(Str(S, "max_photos"), out var maxPhotos);
            var max = Math.Clamp(layout > 0 ? layout : maxPhotos > 0 ? maxPhotos : 9, 1, 9);

            List<SlidePhoto> Pick(WebsiteContent r) => r.SliderImagesJson.Select(i =>
            {
                if (i.SourceType == "CUSTOM")
                    return i.Extra?.TryGetValue("slide_id", out var sid) == true && sid.ToString() == Str(sl, "slide_id")
                        ? new SlidePhoto(IdOf(i.FileName), MediaUrl(SliderFolders[r.PageKey] + "/" + i.FileName), MediaUrl(SliderFolders[r.PageKey] + "/" + i.FileName), "") : null;
                if (i.SourceId != rec.Id || i.SourceType != type || !byFile.TryGetValue(i.FileName, out var p)) return null;
                if (i.Extra?.TryGetValue("selected_as", out var sa) == true && sa.ToString() == "WINNER" && wins.All(w => w.FileName != i.FileName)) return null;
                return new SlidePhoto(IdOf(p.FileName), MediaUrl(p.Path), ThumbUrl(p.Path), LabelOf(p));
            }).OfType<SlidePhoto>().ToList();

            var files = Str(S, "mode") == "AUTO" ? new List<SlidePhoto>() : Pick(row);
            if (files.Count == 0 && Str(S, "mode") != "AUTO" && row.PageKey == "HOME" && rec.Kind != SubmissionKind.Event
                && rows.FirstOrDefault(r => r.PageKey == PageOf[rec.Kind]) is { } own) files = Pick(own);
            if (files.Count == 0)
            {
                var newest = photos.Select(p => p.FileName);
                var pool = (Flag("include_winners") ? wins.Select(w => w.FileName) : Enumerable.Empty<string>()).Concat(Flag("include_approved") ? newest : Enumerable.Empty<string>()).Distinct().ToList();
                if (Str(S, "selection") == "RANDOM") pool = pool.OrderBy(_ => Random.Shared.Next()).ToList();   // shuffled once per load
                files = pool.Select(f => new SlidePhoto(IdOf(f), MediaUrl(byFile[f].Path), ThumbUrl(byFile[f].Path), LabelOf(byFile[f]))).ToList();
            }
            files = files.DistinctBy(x => x.Url).Take(max).ToList();
            report?.TryAdd(sid, files.Count > 0 ? new { show = files.Count, error = (string?)null } : new { show = 0, error = (string?)"No photographs to show" });
            if (files.Count > 0)
                slides.Add(new { slide = sl, source_type = type, source_id = id, kind = rec.Kind == SubmissionKind.Event ? "event" : rec.Kind.ToString().ToLowerInvariant(),
                    interval_ms = sl["duration"] ?? S["interval_ms"], photos = files });
        }
        return slides;
    }

    /// <summary>Admin preview of an unsaved Website Content row: the slides exactly as the public page would show them, why other
    /// slides are not shown, and a thumbnail for each chosen photograph reference (null = no longer an approved, published photograph).</summary>
    public async Task<object> PreviewAsync(string pageKey, WebsiteContent draft)
    {
        var rows = (await _db.WebsiteContentAsync()).Select(r => r.PageKey == pageKey ? draft : r).ToList();
        var report = new Dictionary<string, object>();
        var slides = await SlidesAsync(draft, rows, report);
        var ix = await IndexAsync();
        var refs = draft.SliderImagesJson.Select(i =>
        {
            if (i.SourceType == "CUSTOM") return (object?)new { thumb = MediaUrl(SliderFolders[pageKey] + "/" + i.FileName) };
            var p = ix.Published.FirstOrDefault(r => r.Id == i.SourceId) is { } rec ? ix.ByRecord[rec.Id].FirstOrDefault(x => x.FileName == i.FileName) : null;
            return p == null ? null : new { thumb = ThumbUrl(p.Path) };
        }).ToList();
        return new { slides, report, refs };
    }

    /* ---------------- photograph access ---------------- */
    /// <summary>True when anyone may load this stored path: site assets, or an approved photograph of a published record.</summary>
    public async Task<bool> IsPublicAsync(string relativePath)
    {
        if (relativePath.StartsWith("images/covers/") || relativePath.StartsWith("images/banners/") || relativePath.StartsWith("images/branding/") || relativePath.StartsWith("images/website-sliders/"))
            return true;
        var ix = await IndexAsync();
        var folder = relativePath[..Math.Max(0, relativePath.LastIndexOf('/'))];
        return ix.Published.Any(r => r.ApprovedFolderPath == folder);
    }
}
