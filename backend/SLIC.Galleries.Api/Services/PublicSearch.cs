using System.Globalization;
using System.Text;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Services;

/* Public smart search over the in-memory public index (published records, approved and visible photographs only): no extra
   Oracle queries per search, nothing private (no EPF numbers, contacts, uploader names of event photographs, judging notes or
   folder paths). Participant names only where the competition shows them publicly; winners only when results are public.
   Scope: all (whole site) | events | competitions | gallery (the enabled Gallery sources) | event:<id|slug> | competition:<id|slug>.
   Type filter: events | competitions | photos | artworks | participants | winners | branches | departments.
   Matching: case-insensitive, punctuation and extra spaces ignored, every word must appear (partial words allowed; Sinhala /
   Tamil / English); ranked exact → starts with → a word starts with → contains (description / parent-name matches after). */
public sealed partial class PublicService
{
    public sealed record SearchQuery(string? Q, string? Scope, string? Type, int Offset = 0, int Limit = 10);
    private sealed record Hit(string Type, int Rank, string Sort, string Key, object Dto);

    /// <summary>Lower case, punctuation → space, single spaces (initials such as "A.K." become "a k"); combining marks kept.</summary>
    public static string Norm(string? s)
    {
        if (string.IsNullOrWhiteSpace(s)) return "";
        var b = new StringBuilder(s.Length);
        foreach (var ch in s.Normalize(NormalizationForm.FormC))
        {
            var cat = CharUnicodeInfo.GetUnicodeCategory(ch);
            if (cat == UnicodeCategory.Format) continue;   // zero-width joiners (Sinhala conjuncts): ignored, not word breaks
            var keep = char.IsLetterOrDigit(ch) || cat is UnicodeCategory.NonSpacingMark or UnicodeCategory.SpacingCombiningMark;
            b.Append(keep ? char.ToLowerInvariant(ch) : ' ');
        }
        return string.Join(' ', b.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries));
    }

    /// <summary>0 exact, 1 starts with the query, 2 a word starts with the first search word, 3 contains every word; -1 no match.</summary>
    private static int RankOf(string q, string[] words, params string?[] fields)
    {
        var best = -1;
        foreach (var f in fields)
        {
            var t = Norm(f); if (t.Length == 0 || !words.All(w => t.Contains(w, StringComparison.Ordinal))) continue;
            var r = t == q ? 0 : t.StartsWith(q, StringComparison.Ordinal) ? 1 : (" " + t).Contains(" " + words[0], StringComparison.Ordinal) ? 2 : 3;
            if (best < 0 || r < best) best = r;
        }
        return best;
    }

    private static int? CompYear(Competition c) =>
        AppearanceInt(c, "year") ?? (c.CompetitionStartDate is { Length: >= 4 } d && int.TryParse(d[..4], out var y) ? y : null);

    public async Task<object> SearchAsync(SearchQuery sq)
    {
        var q = Norm(sq.Q);
        var limit = Math.Clamp(sq.Limit, 1, 48); var offset = Math.Max(0, sq.Offset);
        if (q.Length < 2 || q.Length > 100) return new { q, total = 0, offset, limit, facets = new Dictionary<string, int>(), results = Array.Empty<object>() };
        var words = q.Split(' ');
        var ix = await IndexAsync();
        var scope = (sq.Scope ?? "all").Trim();
        string? recId = null; var scopeKind = scope;
        if (scope.StartsWith("event:") || scope.StartsWith("competition:"))
        {
            var key = scope[(scope.IndexOf(':') + 1)..]; scopeKind = scope[..scope.IndexOf(':')];
            var r = ix.Published.FirstOrDefault(x => (x.Slug == key || x.Id == key) && (scopeKind == "event" ? x is GalleryEvent : x is Competition))
                ?? throw new ApiException(404, "Not found");
            recId = r.Id;
        }
        else if (scopeKind is not ("all" or "events" or "competitions" or "gallery")) scopeKind = "all";
        var galleryKinds = await GalleryKindsAsync();
        var branches = (await _db.BranchesAsync()).ToDictionary(b => b.BranchId);
        var depts = (await _db.DepartmentsAsync()).ToDictionary(d => d.DepartmentId, d => d.DepartmentName);
        var recs = ix.Published.ToDictionary(r => r.Id);
        var hits = new List<Hit>();

        // ---- events and competitions (name first, description after)
        if (scopeKind is "all" or "events")
            foreach (var e in ix.Published.OfType<GalleryEvent>())
            {
                var rk = RankOf(q, words, e.EventName); if (rk < 0 && (rk = RankOf(q, words, e.Description)) >= 0) rk += 4; if (rk < 0) continue;
                var photos = ix.ByRecord[e.EventId].ToList(); var (_, th) = CoverOf(e, photos);
                hits.Add(new("events", rk, e.EventName, "e:" + e.EventId, new { type = "event", id = e.EventId, slug = e.Slug, title = e.EventName, year = YearOf(e), count = photos.Count, thumb = th }));
            }
        if (scopeKind is "all" or "competitions")
            foreach (var c in ix.Published.OfType<Competition>())
            {
                var rk = RankOf(q, words, c.CompetitionName); if (rk < 0 && (rk = RankOf(q, words, c.Description)) >= 0) rk += 4; if (rk < 0) continue;
                var photos = ix.ByRecord[c.CompetitionId].ToList(); var (_, th) = CoverOf(c, photos);
                hits.Add(new("competitions", rk, c.CompetitionName, "c:" + c.CompetitionId, new { type = "competition", id = c.CompetitionId, slug = c.Slug, title = c.CompetitionName,
                    ctype = c.CompetitionType.ToLowerInvariant(), year = CompYear(c), count = photos.Count, thumb = th, gallery_url = c.AppearanceSettingsJson["galleryUrl"]?.ToString() }));
            }

        // ---- photographs and artworks
        if (scopeKind is not ("events" or "competitions"))
        {
            IEnumerable<Photo> pool = recId != null ? ix.ByRecord[recId] : scopeKind == "gallery" ? ix.Photos.Where(p => galleryKinds.Contains(p.Kind)) : ix.Photos;
            var winners = new Dictionary<(long, string), string>();
            foreach (var c in ix.Published.OfType<Competition>().Where(c => c.ResultsPublic))
                foreach (var w in c.WinnersJson) winners[(w.SubmissionId, w.FileName)] = string.IsNullOrWhiteSpace(w.AwardName) ? "Winner" : w.AwardName;
            var branchHits = new Dictionary<string, int>(); var deptHits = new Dictionary<string, int>();
            foreach (var p in pool)
            {
                var r = recs[p.RecordId];
                var branch = p.BranchId != null ? branches.GetValueOrDefault(p.BranchId) : null;
                var dept = p.DepartmentId != null ? depts.GetValueOrDefault(p.DepartmentId) : null;
                var key = "p:" + p.RecordId + "/" + p.FileName;
                if (p.Kind == SubmissionKind.Event)
                {
                    var rk = RankOf(q, words, p.Caption, branch?.BranchName, dept);
                    if (rk < 0 && scopeKind == "gallery") { rk = RankOf(q, words, p.RecordName); if (rk >= 0) rk += 4; }   // Gallery: photographs of a matching event / competition come after direct matches
                    if (rk < 0) continue;
                    if (branch != null && RankOf(q, words, branch.BranchName) >= 0) branchHits[branch.BranchId] = branchHits.GetValueOrDefault(branch.BranchId) + 1;
                    if (dept != null && RankOf(q, words, dept) >= 0) deptHits[p.DepartmentId!] = deptHits.GetValueOrDefault(p.DepartmentId!) + 1;
                    hits.Add(new("photos", rk, p.Caption ?? p.RecordName, key, new { type = "photo", id = IdOf(p.FileName), url = MediaUrl(p.Path), thumb = ThumbUrl(p.Path), width = p.Width, height = p.Height,
                        title = p.Caption, record = new { kind = "event", id = r.Id, slug = r.Slug, name = r.Name }, branch = branch?.BranchName, department = dept }));
                    continue;
                }
                var c = (Competition)r;
                var award = c.ResultsPublic && winners.TryGetValue((p.SubmissionId, p.FileName), out var a) ? a : null;
                var showEntries = c.AppearanceSettingsJson["showEntries"]?.ToString() != "false";
                var showInfo = c.AppearanceSettingsJson["showEntryInfo"]?.ToString() != "false";
                if (!showEntries && award == null) continue;   // hidden entries: only confirmed winners are public
                var name = showInfo && !string.IsNullOrWhiteSpace(p.Label) ? p.Label : null;
                var nameRank = RankOf(q, words, name);
                var otherRank = RankOf(q, words, p.Caption, p.CategoryName, award != null ? "winner " + award : null);
                if (nameRank < 0 && otherRank < 0 && scopeKind == "gallery") { var rr = RankOf(q, words, p.RecordName); if (rr >= 0) otherRank = rr + 4; }
                if (nameRank < 0 && otherRank < 0) continue;
                var rank = nameRank >= 0 && (otherRank < 0 || nameRank <= otherRank) ? nameRank : otherRank;
                var dto = new { type = "artwork", id = IdOf(p.FileName), url = MediaUrl(p.Path), thumb = ThumbUrl(p.Path), width = p.Width, height = p.Height,
                    title = p.Caption, name, category = p.CategoryName, award,
                    record = new { kind = c.CompetitionType.ToLowerInvariant(), id = c.Id, slug = c.Slug, name = c.Name, gallery_url = c.AppearanceSettingsJson["galleryUrl"]?.ToString() } };
                hits.Add(new(nameRank >= 0 ? "participants" : "artworks", rank, name ?? p.Caption ?? "", key, dto));
                if (award != null) hits.Add(new("winners", rank, name ?? "", key, dto));
            }
            foreach (var (id, n) in branchHits)
                hits.Add(new("branches", RankOf(q, words, branches[id].BranchName), branches[id].BranchName, "b:" + id, new { type = "branch", id, title = branches[id].BranchName, sub = branches[id].RegionName, count = n }));
            if (scopeKind == "event")
                foreach (var (id, n) in deptHits)
                    hits.Add(new("departments", RankOf(q, words, depts[id]), depts[id], "d:" + id, new { type = "department", id, title = depts[id], count = n }));
        }

        // facets = how many results each filter returns (filters without results are not offered).
        // "artworks" = every competition entry found (participant or artwork match), "participants" = name matches only.
        var facets = hits.GroupBy(h => h.Type).ToDictionary(g => g.Key, g => g.Select(h => h.Key).Distinct().Count());
        var entries = hits.Where(h => h.Type is "participants" or "artworks").Select(h => h.Key).Distinct().Count();
        if (entries > 0) facets["artworks"] = entries;
        var type = sq.Type is { Length: > 0 } t ? t : null;
        var chosen = (type switch
        {
            null => hits.Where(h => h.Type != "winners"),
            "artworks" => hits.Where(h => h.Type is "artworks" or "participants"),
            _ => hits.Where(h => h.Type == type)
        }).OrderBy(h => h.Rank).ThenBy(h => h.Type switch { "events" => 0, "competitions" => 1, "branches" => 2, "departments" => 3, _ => 4 })
          .ThenBy(h => h.Sort, StringComparer.OrdinalIgnoreCase).DistinctBy(h => h.Key).Select(h => h.Dto).ToList();
        return new { q, total = chosen.Count, offset, limit, facets, results = chosen.Skip(offset).Take(limit) };
    }
}
