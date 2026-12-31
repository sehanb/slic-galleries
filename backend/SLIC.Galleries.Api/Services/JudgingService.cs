using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Nodes;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Services;

/* Competition judging (the static admin's rules, now enforced here).
   Configuration + round state: GALLERY_COMPETITIONS.judging_settings_json
     { enabled, method: direct | shortlist | points | combined, rounds: [{ round_no, round_name, kind: selection | scoring,
       judge_ids: [EPF], scoring_enabled, decision_rule: MANUAL | MAJORITY | MINIMUM, minimum_votes, shortlist_size, maximum_score }],
       criteria: [{ id, name, max, weight, cat }], weighted, precision, minimum_score, anonymous, winners_count, winner_mode,
       exclusive, confirm_by: admin | manager, version, stage_state: { "1": { closed, at, by, reopened_at, reason } },
       advanced: { "1": [entry ids] }, results_status: none | draft | confirmed, results_public }
   Each vote / score: one GALLERY_REVIEW_HISTORY row (review_type JUDGING, review_level = round_no):
     decision SHORTLISTED / NOT_SHORTLISTED (a selection vote), SCORED (score = total, remarks = {"marks":…,"comment":…}),
     SCORE_DRAFT (saved but not submitted). A judge may change a decision while the round is open: a new row is added and the
     latest row per judge + entry + round counts (the earlier rows stay as the audit trail). An identical repeat is refused.
   Totals, averages, completion, recommendations and rankings are calculated when asked for — never stored. */
public sealed class JudgingService(IGalleryData db)
{
    public sealed record Round(int No, string Name, string Kind, List<string> Judges, string Rule, int MinVotes, int? ShortlistSize, double? MaxScore);
    public sealed record Criterion(string Id, string Name, double Max, double Weight, string? Cat);
    public sealed record Config(string Method, List<Round> Rounds, List<Criterion> Criteria, bool Weighted, int Precision, string ConfirmBy, JsonObject Raw);

    private static string? S(JsonNode? n) => n is JsonValue v ? v.ToString() : null;
    private static double? D(JsonNode? n) => n is JsonValue v && double.TryParse(v.ToString(), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var d) ? d : null;

    public static Config ConfigOf(Competition c)
    {
        var j = c.JudgingSettingsJson;
        var rounds = (j["rounds"] as JsonArray ?? new()).OfType<JsonObject>().Select(r => new Round(
            (int)(D(r["round_no"]) ?? 1), S(r["round_name"]) ?? "Round", S(r["kind"]) ?? (r["scoring_enabled"] is JsonValue v && v.TryGetValue<bool>(out var se) && se ? "scoring" : "selection"),
            (r["judge_ids"] as JsonArray ?? new()).Select(x => x?.ToString() ?? "").Where(x => x != "").ToList(),
            (S(r["decision_rule"]) ?? "MANUAL").ToUpperInvariant(), (int)(D(r["minimum_votes"]) ?? 2), (int?)D(r["shortlist_size"]), D(r["maximum_score"]))).OrderBy(r => r.No).ToList();
        var crit = (j["criteria"] as JsonArray ?? new()).OfType<JsonObject>().Select(x => new Criterion(S(x["id"]) ?? "", S(x["name"]) ?? "", D(x["max"]) ?? 0, D(x["weight"]) ?? 0, S(x["cat"]))).ToList();
        return new Config(S(j["method"]) ?? "direct", rounds, crit, j["weighted"] is JsonValue w && w.TryGetValue<bool>(out var wb) && wb, (int)(D(j["precision"]) ?? 0), S(j["confirm_by"]) ?? "admin", j);
    }

    /// <summary>A judge's total for a set of marks (the static admin's formula: sum of marks, or weighted percentage).</summary>
    public static double Total(Config cfg, Dictionary<string, double> marks, string? cat)
    {
        var crit = cfg.Criteria.Where(c => c.Cat == null || c.Cat == cat).ToList();
        var t = crit.Sum(c => { var m = marks.GetValueOrDefault(c.Id); return cfg.Weighted ? (c.Max > 0 ? m / c.Max * c.Weight : 0) : m; });
        return Math.Round(t, cfg.Weighted ? 1 : cfg.Precision);
    }

    private static string RoundKey(int n) => n.ToString();
    private static bool Closed(Competition c, int round) => c.JudgingSettingsJson["stage_state"]?[RoundKey(round)]?["closed"] is JsonValue v && v.TryGetValue<bool>(out var b) && b;
    private static HashSet<string> Advanced(Competition c, int round) => (c.JudgingSettingsJson["advanced"]?[RoundKey(round)] as JsonArray ?? new()).Select(x => x?.ToString() ?? "").ToHashSet();
    private static string EntryId(long sub, string file) => sub + ":" + file;

    /// <summary>Entries a round judges: approved photographs, narrowed by the previous selection round's advancement.</summary>
    private static List<(Submission s, SubmissionImage i)> Eligible(Competition c, Config cfg, IReadOnlyList<Submission> subs, int round)
    {
        var all = subs.SelectMany(s => s.ApprovedImagesJson.Select(i => (s, i))).ToList();
        var prev = cfg.Rounds.Where(r => r.No < round && r.Kind == "selection").Select(r => r.No).DefaultIfEmpty(0).Max();
        if (prev == 0) return all;
        var adv = Advanced(c, prev);
        return all.Where(x => adv.Contains(EntryId(x.s.SubmissionId, x.i.FileName))).ToList();
    }

    private static List<string> JudgesOf(Competition c, Round r) => r.Judges.Count > 0 ? r.Judges : RecordRules.Judges(c);

    /// <summary>Latest row per judge for one entry + round (only rows of that round).</summary>
    private static Dictionary<string, ReviewHistory> Latest(IEnumerable<ReviewHistory> rows, string file, int round) =>
        rows.Where(h => h.ReviewType == "JUDGING" && h.FileName == file && h.ReviewLevel == round && h.ReviewerId != null)
            .GroupBy(h => h.ReviewerId!).ToDictionary(g => g.Key, g => g.OrderBy(h => h.ReviewId).Last());

    /* ---------------- casting a vote / score ---------------- */
    public sealed record Cast(string RecordId, long SubmissionId, string FileName, int Round, string Decision, Dictionary<string, double>? Marks, string? Comment);

    public async Task<object> CastAsync(Cast x, ClaimsPrincipal user)
    {
        Permissions.Require(user, "judge");
        var me = user.EpfNo() ?? throw new ApiException(401, "Sign in again");
        return await db.WriteAsync(async w =>
        {
            var c = await w.RecordAsync(null, x.RecordId) as Competition ?? throw new ApiException(404, "Competition not found");
            if (c.IsArchived) throw new ApiException(409, "This competition is archived");
            var cfg = ConfigOf(c);
            var round = cfg.Rounds.FirstOrDefault(r => r.No == x.Round) ?? throw new ApiException(400, "Unknown judging round");
            if (Closed(c, round.No)) throw new ApiException(409, "This round is closed");
            var judges = JudgesOf(c, round);
            if (judges.Count > 0 && !judges.Contains(me) && !judges.Contains(user.DisplayName())) throw new ApiException(403, "You are not a judge for this round");
            if (c.WinnersJson.Count > 0 && S(c.JudgingSettingsJson["results_status"]) == "confirmed") throw new ApiException(409, "Results are confirmed — judging can no longer change");
            var subs = await w.SubmissionsOfAsync(c.Kind, c.Id);
            var entry = Eligible(c, cfg, subs, round.No).FirstOrDefault(e => e.s.SubmissionId == x.SubmissionId && e.i.FileName == x.FileName);
            if (entry.s == null) throw new ApiException(409, "This entry is not in this round");

            var d = x.Decision.ToUpperInvariant();
            double? score = null; string? remarks = x.Comment?.Trim();
            if (round.Kind == "selection")
            {
                if (d is not ("SHORTLISTED" or "NOT_SHORTLISTED")) throw new ApiException(400, "Choose Shortlist or Not shortlisted");
            }
            else
            {
                if (d is not ("SCORED" or "SCORE_DRAFT")) throw new ApiException(400, "Unknown scoring decision");
                var marks = x.Marks ?? new();
                foreach (var cr in cfg.Criteria.Where(cr => cr.Cat == null || cr.Cat == entry.i.CategoryId?.ToString()))
                {
                    var m = marks.GetValueOrDefault(cr.Id);
                    if (m < 0 || (cr.Max > 0 && m > cr.Max)) throw new ApiException(400, $"{cr.Name}: marks must be between 0 and {cr.Max}");
                    if (d == "SCORED" && !marks.ContainsKey(cr.Id)) throw new ApiException(400, $"Enter marks for {cr.Name}");
                }
                score = cfg.Criteria.Count > 0 ? Total(cfg, marks, entry.i.CategoryId?.ToString()) : marks.GetValueOrDefault("total");
                if (round.MaxScore is double mx && score > mx) throw new ApiException(400, $"The score cannot be more than {mx}");
                remarks = JsonSerializer.Serialize(new { marks, comment = x.Comment?.Trim() ?? "" });
            }
            var mine = Latest(await db.ReviewsOfAsync(c.Kind, x.SubmissionId), x.FileName, round.No).GetValueOrDefault(me);
            if (mine != null && mine.Decision == d && mine.Score == score && mine.Remarks == remarks) throw new ApiException(409, "You have already recorded this decision");
            var row = new ReviewHistory { SubmissionType = c.Kind.Code(), SubmissionId = x.SubmissionId, FileName = x.FileName, ReviewType = "JUDGING", ReviewLevel = round.No,
                ReviewerId = me, Decision = d, Score = score, Remarks = remarks, ReviewedAt = Clock.Now() };
            await w.AddReviewAsync(row);
            return (object)new { review_id = row.ReviewId, score };
        });
    }

    /* ---------------- results of a competition's judging (calculated) ---------------- */
    public async Task<object> SummaryAsync(string id, ClaimsPrincipal user)
    {
        Permissions.Require(user, "judge");
        var c = await db.RecordAsync(null, id) as Competition ?? throw new ApiException(404, "Competition not found");
        var cfg = ConfigOf(c);
        var subs = await db.SubmissionsOfAsync(c.Kind, c.Id);
        var history = await HistoryAsync(c, subs);   // one query for the whole competition (was one per submission)
        var rounds = new List<object>();
        foreach (var r in cfg.Rounds)
        {
            var judges = JudgesOf(c, r);
            var entries = Eligible(c, cfg, subs, r.No).Select(e =>
            {
                var latest = Latest(history[e.s.SubmissionId], e.i.FileName, r.No);
                var cat = e.i.CategoryId?.ToString();
                if (r.Kind == "selection")
                {
                    var yes = latest.Values.Count(h => h.Decision == "SHORTLISTED"); var no = latest.Values.Count(h => h.Decision == "NOT_SHORTLISTED");
                    var rec = r.Rule == "MINIMUM" ? yes >= Math.Max(1, r.MinVotes) : r.Rule == "MAJORITY" ? yes > judges.Count / 2.0 : yes > no;
                    return (cat, avg: (double?)null, by: latest.Keys.ToHashSet(), obj: (object)new { id = EntryId(e.s.SubmissionId, e.i.FileName), submission_id = e.s.SubmissionId, file_name = e.i.FileName, category_id = cat,
                        votes = latest.ToDictionary(k => k.Key, v => v.Value.Decision == "SHORTLISTED" ? "yes" : "no"), yes, no, recommended = rec,
                        advanced = Advanced(c, r.No).Contains(EntryId(e.s.SubmissionId, e.i.FileName)), judged = latest.Count, of = judges.Count });
                }
                var final = latest.Where(k => k.Value.Decision == "SCORED" && k.Value.Score != null).ToDictionary(k => k.Key, k => k.Value);
                var avg = final.Count > 0 ? Math.Round(final.Values.Average(h => h.Score!.Value), 2) : (double?)null;
                return (cat, avg, by: final.Keys.ToHashSet(), obj: (object)new { id = EntryId(e.s.SubmissionId, e.i.FileName), submission_id = e.s.SubmissionId, file_name = e.i.FileName, category_id = cat,
                    scores = latest.ToDictionary(k => k.Key, v => new { score = v.Value.Score, draft = v.Value.Decision == "SCORE_DRAFT", remarks = v.Value.Remarks, at = v.Value.ReviewedAt }),
                    total = final.Count > 0 ? final.Values.Sum(h => h.Score!.Value) : (double?)null, average = avg, judged = final.Count, of = judges.Count, complete = final.Count >= judges.Count && judges.Count > 0 });
            }).ToList();
            // ranking per category by average (ties share a rank)
            var rank = new Dictionary<object, int>();
            foreach (var g in entries.Where(e => e.avg != null).GroupBy(e => e.cat ?? ""))
            {
                var L = g.OrderByDescending(e => e.avg).ToList();
                for (var k = 0; k < L.Count; k++) rank[L[k].obj] = k > 0 && L[k - 1].avg == L[k].avg ? rank[L[k - 1].obj] : k + 1;
            }
            var done = judges.Count(j => entries.Count > 0 && entries.All(e => e.by.Contains(j)));   // judges who have decided every entry
            rounds.Add(new
            {
                round_no = r.No, round_name = r.Name, kind = r.Kind, judges, decision_rule = r.Rule, minimum_votes = r.MinVotes, shortlist_size = r.ShortlistSize, maximum_score = r.MaxScore,
                closed = Closed(c, r.No), state = c.JudgingSettingsJson["stage_state"]?[RoundKey(r.No)], judges_completed = done,
                shortlisted = r.Kind == "selection" ? Advanced(c, r.No).Count : (int?)null,
                entries = entries.Select(e => new { entry = e.obj, rank = rank.TryGetValue(e.obj, out var n) ? n : (int?)null })
            });
        }
        return new { method = cfg.Method, rounds, results_status = S(c.JudgingSettingsJson["results_status"]) ?? (c.WinnersJson.Count > 0 ? "confirmed" : "none"), results_public = c.ResultsPublic, results_at = S(c.JudgingSettingsJson["results_at"]), results_by = S(c.JudgingSettingsJson["results_by"]), results_reason = S(c.JudgingSettingsJson["results_reason"]) };
    }

    private async Task<Dictionary<long, IReadOnlyList<ReviewHistory>>> HistoryAsync(Competition c, IReadOnlyList<Submission> subs)
    {
        var by = (await db.ReviewsOfParentAsync(c.Kind, c.Id)).GroupBy(h => h.SubmissionId).ToDictionary(g => g.Key, g => (IReadOnlyList<ReviewHistory>)g.ToList());
        foreach (var x in subs) by.TryAdd(x.SubmissionId, Array.Empty<ReviewHistory>());
        return by;
    }

    /* ---------------- Final Winners / round grids: entry cards, one page at a time ----------------
       Only what a card needs (no review histories, contact details or submission JSON in the response). The competition's rows
       come from the provider's per-competition cache (Oracle is read again only when they changed) and its review history in one
       query; filtering, sorting and paging happen here, so the browser never receives every entry. ids= returns exactly those
       entries (the selected winners, whatever page they are on). Photographs are stored inside the submission CLOBs, so Oracle
       11g cannot page them in SQL; the per-competition cache avoids re-reading them for every page. */
    public sealed record EntryQuery(string? Stage, string? Cat, string? Award, string? Js, string? Sort, bool Who, string? Ids, int Offset = 0, int Limit = 30);

    public async Task<object> EntriesAsync(string id, EntryQuery q, ClaimsPrincipal user)
    {
        Permissions.Require(user, "judge");
        var c = await db.RecordAsync(null, id) as Competition ?? throw new ApiException(404, "Competition not found");
        var cfg = ConfigOf(c);
        var subs = await db.SubmissionsOfAsync(c.Kind, c.Id);
        var employees = (await db.EmployeesAsync()).ToDictionary(e => e.EpfNo);
        var branches = (await db.BranchesAsync()).ToDictionary(b => b.BranchId);
        // eligible entries: a round's own (Eligible); Final Winners: approved, narrowed by the last selection round once it is closed
        var stageRound = q.Stage is { Length: > 1 } st && st[0] == 'r' && int.TryParse(st[1..], out var rn) ? cfg.Rounds.FirstOrDefault(r => r.No == rn) : null;
        var lastSel = cfg.Rounds.LastOrDefault(r => r.Kind == "selection");
        var all = subs.SelectMany(s => s.ApprovedImagesJson.Select(i => (s, i))).ToList();
        var pool = stageRound != null ? Eligible(c, cfg, subs, stageRound.No)
            : lastSel != null && Closed(c, lastSel.No) ? all.Where(x => Advanced(c, lastSel.No).Contains(EntryId(x.s.SubmissionId, x.i.FileName))).ToList() : all;
        // scores of the scoring round (average, complete, rank per category) — the same rules as SummaryAsync
        var scoring = cfg.Rounds.FirstOrDefault(r => r.Kind == "scoring");
        var score = new Dictionary<string, (double? avg, bool complete, int judged, int of)>();
        var rank = new Dictionary<string, int>();
        if (scoring != null)
        {
            var history = await HistoryAsync(c, subs);   // review history only when a scoring round needs it
            var judges = JudgesOf(c, scoring);
            var el = Eligible(c, cfg, subs, scoring.No);
            foreach (var (s, i) in el)
            {
                var fin = Latest(history[s.SubmissionId], i.FileName, scoring.No).Values.Where(h => h.Decision == "SCORED" && h.Score != null).ToList();
                score[EntryId(s.SubmissionId, i.FileName)] = (fin.Count > 0 ? Math.Round(fin.Average(h => h.Score!.Value), 2) : null, fin.Count >= judges.Count && judges.Count > 0, fin.Count, judges.Count);
            }
            foreach (var g in el.Select(e => (id: EntryId(e.s.SubmissionId, e.i.FileName), cat: e.i.CategoryId?.ToString() ?? "")).Where(e => score[e.id].avg != null).GroupBy(e => e.cat))
            {
                var L = g.OrderByDescending(e => score[e.id].avg).ToList();
                for (var k = 0; k < L.Count; k++) rank[L[k].id] = k > 0 && score[L[k - 1].id].avg == score[L[k].id].avg ? rank[L[k - 1].id] : k + 1;
            }
        }
        var win = c.WinnersJson.GroupBy(w => EntryId(w.SubmissionId, w.FileName)).ToDictionary(g => g.Key, g => g.First().AwardName);
        string? By(Submission s) => s switch
        {
            OpenSubmission o => o.ParticipantName,
            InternalSubmission n => n.ParticipantDetailsJson["entrant_name"]?.ToString() ?? (n.EpfNo != null ? employees.GetValueOrDefault(n.EpfNo)?.EmployeeName : null),
            _ => null
        };
        string? Branch(Submission s) => (s as EmployeeSubmission)?.BranchId is string b ? branches.GetValueOrDefault(b)?.BranchName : null;
        string Key((Submission s, SubmissionImage i) e) => EntryId(e.s.SubmissionId, e.i.FileName);
        object Card((Submission s, SubmissionImage i) e)
        {
            var key = Key(e); var sc = score.TryGetValue(key, out var v) ? v : default;
            var path = c.ApprovedFolderPath + "/" + e.i.FileName;
            return new { id = key, submission_id = e.s.SubmissionId, file = e.i.FileName, thumb = PublicService.ThumbUrl(path), url = PublicService.MediaUrl(path),
                by = By(e.s) ?? "Not recorded", branch = Branch(e.s), cat = e.i.CategoryId?.ToString(), title = e.i.Caption,
                average = sc.avg, complete = sc.complete, judged = sc.judged, of = sc.of, rank = rank.TryGetValue(key, out var rk) ? rk : (int?)null, award = win.GetValueOrDefault(key) };
        }
        if (q.Ids is { Length: > 0 })   // the selected winners (or any listed entries), regardless of paging and filters
        {
            var want = q.Ids.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Take(500).ToHashSet();
            return new { items = all.Where(e => want.Contains(Key(e))).Select(Card).ToList() };
        }
        var L0 = pool.Where(e => q.Cat is not { Length: > 0 } || e.i.CategoryId?.ToString() == q.Cat)
            .Where(e => q.Award is not { Length: > 0 } || (q.Award == "-" ? !win.ContainsKey(Key(e)) : win.GetValueOrDefault(Key(e)) == q.Award))
            .Where(e => q.Js is not { Length: > 0 } || (q.Js == "complete") == (score.TryGetValue(Key(e), out var v) && v.complete)).ToList();
        var catOrder = RecordRules.ActiveCategories(c).Select((x, k) => (x.Id, k)).GroupBy(x => x.Id).ToDictionary(g => g.Key, g => g.First().k);
        var named = q.Who || !Anonymous(c);
        // stable orders: ties are always broken by submission and file
        IEnumerable<(Submission s, SubmissionImage i)> sorted = q.Sort switch
        {
            "high" => L0.OrderByDescending(e => score.TryGetValue(Key(e), out var v) ? v.avg ?? -1 : -1),
            "low" => L0.OrderBy(e => score.TryGetValue(Key(e), out var v) ? v.avg ?? 1e9 : 1e9),
            "cat" => L0.OrderBy(e => catOrder.GetValueOrDefault(e.i.CategoryId?.ToString() ?? "", 999)),
            "name" when named => L0.OrderBy(e => By(e.s) ?? "", StringComparer.OrdinalIgnoreCase),
            "branch" when named => L0.OrderBy(e => Branch(e.s) ?? "", StringComparer.OrdinalIgnoreCase),
            _ => L0.OrderBy(e => 0)
        };
        sorted = ((IOrderedEnumerable<(Submission s, SubmissionImage i)>)sorted).ThenBy(e => e.s.SubmissionId).ThenBy(e => e.i.FileName, StringComparer.Ordinal);
        var limit = Math.Clamp(q.Limit, 1, 100); var offset = Math.Max(0, q.Offset);
        var items = sorted.Skip(offset).Take(limit).Select(Card).ToList();
        return new { items, offset, limit, total = L0.Count, eligible = pool.Count, has_more = offset + items.Count < L0.Count,
            category_counts = pool.GroupBy(e => e.i.CategoryId?.ToString() ?? "").ToDictionary(g => g.Key, g => g.Count()),
            incomplete = scoring != null ? pool.Count(e => !(score.TryGetValue(Key(e), out var v) && v.complete)) : 0 };
    }
    private static bool Anonymous(Competition c) => c.JudgingSettingsJson["anonymous"] is JsonValue v && v.TryGetValue<bool>(out var b) && b;

    /* ---------------- rounds and results (managers / administrators) ---------------- */
    private async Task<object> UpdateAsync(string id, ClaimsPrincipal user, Action<Competition, Config> change, string module, string action, Func<Competition, string> describe, Func<Competition, JsonObject?>? details = null)
    {
        return await db.WriteAsync(async w =>
        {
            var c = await w.RecordAsync(null, id) as Competition ?? throw new ApiException(404, "Competition not found");
            if (c.IsArchived) throw new ApiException(409, "This competition is archived");
            change(c, ConfigOf(c));
            c.UpdatedBy = user.EpfNo(); c.UpdatedAt = Clock.Stamp();
            await w.SaveRecordAsync(c);
            await w.AddAuditAsync(AuditService.Entry(user, module, action, c.Id, describe(c), details?.Invoke(c)));
            return (object)new { updated_at = c.UpdatedAt, judging = c.JudgingSettingsJson };
        });
    }

    /// <summary>Close a round. For a selection round, `advanced` lists the entries that go through (default: the recommended ones).</summary>
    public Task<object> CloseRoundAsync(string id, int round, List<string>? advanced, ClaimsPrincipal user)
    {
        Permissions.Require(user, "edit");
        return UpdateAsync(id, user, (c, cfg) =>
        {
            var r = cfg.Rounds.FirstOrDefault(x => x.No == round) ?? throw new ApiException(400, "Unknown judging round");
            if (Closed(c, round)) throw new ApiException(409, "This round is already closed");
            var j = c.JudgingSettingsJson;
            var state = j["stage_state"] as JsonObject ?? new JsonObject(); j["stage_state"] = state;
            state[RoundKey(round)] = new JsonObject { ["closed"] = true, ["at"] = Clock.Now(), ["by"] = user.EpfNo() };
            if (r.Kind == "selection")
            {
                var adv = j["advanced"] as JsonObject ?? new JsonObject(); j["advanced"] = adv;
                adv[RoundKey(round)] = new JsonArray((advanced ?? new()).Distinct().Select(x => (JsonNode)JsonValue.Create(x)!).ToArray());
            }
        }, AuditModules.Judging, "CLOSE_ROUND", c => $"Closed judging round {round} of \"{c.Name}\"", c => new JsonObject { ["round"] = round, ["advanced"] = advanced?.Count });
    }

    public Task<object> ReopenRoundAsync(string id, int round, string reason, ClaimsPrincipal user)
    {
        Permissions.Require(user, "edit");
        if (string.IsNullOrWhiteSpace(reason)) throw new ApiException(400, "Give a reason for reopening");
        return UpdateAsync(id, user, (c, cfg) =>
        {
            if (!Closed(c, round)) throw new ApiException(409, "This round is not closed");
            if (S(c.JudgingSettingsJson["results_status"]) == "confirmed") throw new ApiException(409, "Results are confirmed — reopen the results first");
            var state = (JsonObject)c.JudgingSettingsJson["stage_state"]!;
            state[RoundKey(round)] = new JsonObject { ["closed"] = false, ["reopened_at"] = Clock.Now(), ["reopened_by"] = user.EpfNo(), ["reason"] = reason.Trim() };
        }, AuditModules.Judging, "REOPEN_ROUND", c => $"Reopened judging round {round} of \"{c.Name}\"", c => new JsonObject { ["round"] = round, ["reason"] = reason.Trim().Length > 120 ? reason.Trim()[..120] : reason.Trim() });
    }

    /// <summary>Confirm (or reopen) the final results. Confirming needs winners; who may confirm follows confirm_by.</summary>
    public Task<object> ConfirmResultsAsync(string id, bool confirm, ClaimsPrincipal user, string? reason = null)
    {
        var roles = user.Roles();
        return UpdateAsync(id, user, (c, cfg) =>
        {
            var allowed = roles.Contains(Permissions.Admin) || (cfg.ConfirmBy == "manager" && roles.Contains(Permissions.Manager));
            if (!allowed) throw new ApiException(403, "Only " + (cfg.ConfirmBy == "manager" ? "a manager or administrator" : "a System Administrator") + " can confirm the results");
            if (confirm && c.WinnersJson.Count == 0) throw new ApiException(409, "Select the winners first");
            if (confirm && WinnerRules.Problems(c.WinnersJson, WinnerRules.From(c.JudgingSettingsJson), RecordService.CategoryLabel(c)) is { Count: > 0 } bad) throw new ApiException(409, string.Join(" ", bad));
            c.JudgingSettingsJson["results_status"] = confirm ? "confirmed" : (c.WinnersJson.Count > 0 ? "draft" : "none");
            if (!confirm) c.JudgingSettingsJson["results_public"] = false;   // reopened results leave the public website until confirmed and published again
            // who / when / why (overrides, incomplete judging, reopening) — the audit trail of the results themselves
            c.JudgingSettingsJson["results_at"] = Clock.Now(); c.JudgingSettingsJson["results_by"] = user.EpfNo();
            c.JudgingSettingsJson["results_reason"] = string.IsNullOrWhiteSpace(reason) ? null : reason.Trim();
        }, AuditModules.Winners, confirm ? "CONFIRM_RESULTS" : "REOPEN_RESULTS", c => $"{(confirm ? "Confirmed" : "Reopened")} the results of \"{c.Name}\"",
           c => new JsonObject { ["results_status"] = S(c.JudgingSettingsJson["results_status"]), ["winners"] = c.WinnersJson.Count });
    }

    /// <summary>Show or hide the results on the public website (publisher / administrator).</summary>
    public Task<object> ResultsPublicAsync(string id, bool show, ClaimsPrincipal user)
    {
        Permissions.Require(user, "publish");
        return UpdateAsync(id, user, (c, cfg) =>
        {
            if (show && S(c.JudgingSettingsJson["results_status"]) is "draft" or "none") throw new ApiException(409, "Confirm the results before publishing them");
            c.JudgingSettingsJson["results_public"] = show;
        }, AuditModules.Winners, show ? "PUBLISH_RESULTS" : "HIDE_RESULTS", c => $"{(show ? "Published" : "Hid")} the results of \"{c.Name}\"",
           c => new JsonObject { ["results_public"] = AuditService.Change(!show, show) });
    }

    /// <summary>Save the judging configuration (method, rounds, judges, criteria…). Round state and results are kept.</summary>
    public Task<object> SaveConfigAsync(string id, JsonObject config, string? expectUpdatedAt, ClaimsPrincipal user)
    {
        Permissions.Require(user, "edit");
        return db.WriteAsync(async w =>
        {
            var c = await w.RecordAsync(null, id) as Competition ?? throw new ApiException(404, "Competition not found");
            if (expectUpdatedAt != c.UpdatedAt) throw new ApiException(409, "Someone else has changed this competition — reload to see the changes");
            var keep = new[] { "stage_state", "advanced", "results_status", "results_public", "results_at", "results_by", "results_reason", "award_groups" };
            var next = (JsonObject)config.DeepClone();
            foreach (var k in keep) if (c.JudgingSettingsJson[k] is { } v) next[k] = v.DeepClone();
            foreach (var r in (next["rounds"] as JsonArray ?? new()).OfType<JsonObject>())
                if (D(r["round_no"]) is null) throw new ApiException(400, "Every round needs a round number");
            // audit: judges per round compared separately (ASSIGN_JUDGES); other changes are CONFIGURE_ROUND; no row when nothing changed
            static string Judges(JsonObject j) => string.Join(";", (j["rounds"] as JsonArray ?? new()).OfType<JsonObject>().Select(r => r["round_no"] + ":" + string.Join(",", (r["judges"] as JsonArray ?? new()).Select(x => x?.ToString()).OrderBy(x => x))));
            static JsonObject Plain(JsonObject j) { var o = (JsonObject)j.DeepClone(); foreach (var r in (o["rounds"] as JsonArray ?? new()).OfType<JsonObject>()) r.Remove("judges"); return o; }
            var judgesChanged = Judges(c.JudgingSettingsJson) != Judges(next);
            var configChanged = !JsonNode.DeepEquals(Plain(c.JudgingSettingsJson), Plain(next));
            var roundsBefore = (c.JudgingSettingsJson["rounds"] as JsonArray)?.Count ?? 0;
            c.JudgingSettingsJson = next; c.UpdatedBy = user.EpfNo(); c.UpdatedAt = Clock.Stamp();
            await w.SaveRecordAsync(c);
            if (judgesChanged || configChanged)
                await w.AddAuditAsync(AuditService.Entry(user, AuditModules.Judging, configChanged ? "CONFIGURE_ROUND" : "ASSIGN_JUDGES", c.Id,
                    configChanged ? $"Updated the judging configuration of \"{c.Name}\"{(judgesChanged ? " and its judges" : "")}" : $"Changed the judges of \"{c.Name}\"",
                    new JsonObject { ["rounds"] = AuditService.Change(roundsBefore, (next["rounds"] as JsonArray)?.Count ?? 0), ["judges_changed"] = judgesChanged }));
            return (object)new { updated_at = c.UpdatedAt };
        });
    }
}
