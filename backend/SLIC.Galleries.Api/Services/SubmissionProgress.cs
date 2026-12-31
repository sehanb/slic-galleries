using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Services;

/* Submission Progress (admin Photos page): how many photographs each allowance unit has used and may still add, for EVERY eligible
   unit — including those that have not uploaded anything. It is built from the same rules as the upload validation:
     • the unit of a submission = UnitKey (the employee / branch / department / region / Head Office / participant recorded ON
       the submission), the limit = MaxPhotos or the sum of the category limits, and every photograph counts once whatever its
       review state (pending, approved and rejected; a removed photograph no longer counts) — exactly as UsageAsync;
     • eligibility = IsEligible (the same predicate the upload check uses).
   So "remaining" here is always what an upload for that unit would be allowed. Shared limits (branch / department / region /
   Head Office) are one allowance per unit, never multiplied by its employees. Open competitions have no known participant
   list: only the participants who took part are counted, without remaining places or percentages. One pass over the record's
   submissions (already cached by the data layer) — no query per employee / branch / department. */
public sealed partial class SubmissionService
{
    public sealed record ProgressQuery(string? Group, string? Parent, string? Q, string? Status, string? Sort, int Offset = 0, int Limit = 50);

    private sealed class Tally { public int Used, Pending, Approved, Rejected; public Dictionary<string, int> Cat = new(); }
    private sealed record Unit(string Key, string Name, string? Sub, string? Epf, string? BranchId, string? DeptId, string? BranchName, string? DeptName, bool Eligible);
    private sealed record Row(Unit U, int? Allowed, Tally T, int Members = 1, int Started = 0);

    private static readonly Dictionary<string, (string one, string many)> Nouns = new()
    {
        ["employee"] = ("employee", "Employees"), ["branch"] = ("branch", "Branches"), ["department"] = ("department", "Departments"),
        ["region"] = ("region", "Regions"), ["headoffice"] = ("Head Office group", "Head Office"), ["participant"] = ("participant", "Participants")
    };

    private async Task<(string scope, int max, List<RecordRules.UploadCategory> cats, List<Unit> units, Dictionary<string, Tally> usage, Tally unassigned)> ProgressDataAsync(GalleryRecord r)
    {
        var scope = r.Kind == SubmissionKind.Open ? "participant" : RecordRules.LimitScope(r);
        var catMode = RecordRules.CategoryMode(r);
        var cats = catMode ? RecordRules.ActiveCategories(r) : new();
        var max = catMode ? cats.Sum(c => c.Max) : RecordRules.MaxPhotos(r);   // 0 = no limit (as UsageAsync)
        var u = await UnitsAsync();
        var depts = (await db.DepartmentsAsync()).ToDictionary(d => d.DepartmentId);
        var employees = await db.EmployeesAsync();
        string? BranchName(string? id) => id != null && u.Branches.TryGetValue(id, out var b) ? b.BranchName : null;
        string? DeptName(string? id) => id != null && depts.TryGetValue(id, out var d) ? d.DepartmentName : null;

        // usage per unit — exactly the counting of UsageAsync (all three folders, once per photograph)
        var usage = new Dictionary<string, Tally>(); var unassigned = new Tally();
        var seen = new Dictionary<string, Unit>();   // units known only from submissions (open participants, moved employees …)
        foreach (var s in await db.SubmissionsOfAsync(r.Kind, r.Id))
        {
            var key = UnitKey(scope, s, u);
            var t = key == "" ? unassigned : usage.TryGetValue(key, out var x) ? x : usage[key] = new Tally();
            foreach (var (list, st) in new[] { (s.PendingImagesJson, 0), (s.ApprovedImagesJson, 1), (s.RejectedImagesJson, 2) })
                foreach (var i in list)
                {
                    t.Used++; if (st == 0) t.Pending++; else if (st == 1) t.Approved++; else t.Rejected++;
                    var c = i.CategoryId?.ToString(); if (c != null) t.Cat[c] = t.Cat.GetValueOrDefault(c) + 1;
                }
            if (key != "" && !seen.ContainsKey(key))
            {
                var es = s as EmployeeSubmission;
                seen[key] = scope switch
                {
                    "participant" => new Unit(key, (s as OpenSubmission)?.ParticipantName ?? "Participant", null, null, null, null, null, null, false),
                    "employee" => new Unit(key, employees.FirstOrDefault(e => e.EpfNo == key)?.EmployeeName ?? key, BranchName(es?.BranchId), key, es?.BranchId, es?.DepartmentId, BranchName(es?.BranchId), DeptName(es?.DepartmentId), false),
                    "branch" => new Unit(key, BranchName(key) ?? key, u.Region(key) is { Length: > 0 } rg ? rg + " Region" : null, null, key, null, BranchName(key), null, false),
                    "department" => new Unit(key, DeptName(key) ?? key, null, null, null, key, null, DeptName(key), false),
                    "region" => new Unit(key, key, null, null, null, null, null, null, false),
                    _ => new Unit("HO", "Head Office", null, null, null, null, null, null, false)
                };
            }
        }

        // the eligible units (participants with no upload included), by the same eligibility rule as the upload check
        var units = new List<Unit>();
        if (scope != "participant")
        {
            var aud = RecordRules.Audience(r);
            var eligibleEmp = employees.Where(e => !string.Equals(e.EmployeeStatus, "INACTIVE", StringComparison.OrdinalIgnoreCase)
                && IsEligible(r, aud, e.EpfNo, e.EmployeeName, e.BranchId, e.DepartmentId, DeptName(e.DepartmentId), e.BranchId != null ? u.Branches.GetValueOrDefault(e.BranchId) : null)).ToList();
            var active = u.Branches.Values.Where(b => b.IsActive).ToList();
            switch (scope)
            {
                case "employee":
                    units.AddRange(eligibleEmp.Select(e => new Unit(e.EpfNo, e.EmployeeName, BranchName(e.BranchId) ?? DeptName(e.DepartmentId), e.EpfNo, e.BranchId, e.DepartmentId, BranchName(e.BranchId), DeptName(e.DepartmentId), true)));
                    break;
                case "branch":
                    var bs = aud switch
                    {
                        "branches" => active.Where(b => !string.IsNullOrEmpty(b.RegionName)),
                        "selbranches" => active.Where(b => RecordRules.BranchList(r).Contains(b.BranchId)),
                        "regions" => active.Where(b => b.RegionName != null && RecordRules.Regions(r).Contains(b.RegionName, StringComparer.OrdinalIgnoreCase)),
                        "ho" => active.Where(b => string.IsNullOrEmpty(b.RegionName)),
                        "all" => active,
                        _ => active.Where(b => eligibleEmp.Any(e => e.BranchId == b.BranchId))
                    };
                    units.AddRange(bs.Select(b => new Unit(b.BranchId, b.BranchName, string.IsNullOrEmpty(b.RegionName) ? "Head Office" : b.RegionName + " Region", null, b.BranchId, null, b.BranchName, null, true)));
                    break;
                case "department":
                    var ds = aud == "depts" ? depts.Values.Where(d => RecordRules.DeptList(r).Any(x => x == d.DepartmentName || x == d.DepartmentId))
                        : aud == "all" ? depts.Values.Where(d => d.IsActive) : depts.Values.Where(d => eligibleEmp.Any(e => e.DepartmentId == d.DepartmentId));
                    units.AddRange(ds.Select(d => new Unit(d.DepartmentId, d.DepartmentName, null, null, null, d.DepartmentId, null, d.DepartmentName, true)));
                    break;
                case "region":
                    var rs = aud == "regions" ? RecordRules.Regions(r) : active.Where(b => !string.IsNullOrEmpty(b.RegionName) && (aud == "all" || aud == "branches" || eligibleEmp.Any(e => e.BranchId == b.BranchId))).Select(b => b.RegionName!).Distinct();
                    units.AddRange(rs.Select(x => new Unit(x, x + " Region", null, null, null, null, null, null, true)));
                    break;
                default:
                    units.Add(new Unit("HO", "Head Office", null, null, null, null, null, null, true));
                    break;
            }
        }
        var have = units.Select(x => x.Key).ToHashSet();
        units.AddRange(seen.Values.Where(x => !have.Contains(x.Key)));   // took part but is not (or no longer) eligible: shown, not counted as eligible
        return (scope, max, cats, units, usage, unassigned);
    }

    private static string StatusOf(int? allowed, int used) => used == 0 ? "not_started" : allowed is > 0 && used >= allowed ? "completed" : "in_progress";

    /// <summary>The four headline numbers (summary only — cheap enough for every visit to the Photos page).</summary>
    public async Task<object> ProgressSummaryAsync(GalleryRecord r)
    {
        var (scope, max, cats, units, usage, unassigned) = await ProgressDataAsync(r);
        var eligible = units.Where(x => x.Eligible).ToList();
        var known = scope != "participant";
        var all = usage.Values.Append(unassigned).ToList();
        int Used(Unit x) => usage.GetValueOrDefault(x.Key)?.Used ?? 0;
        var participated = known ? eligible.Count(x => Used(x) > 0) : usage.Count;
        int? remaining = known && max > 0 ? eligible.Sum(x => Math.Max(0, max - Used(x))) : null;
        int? capacity = known && max > 0 ? eligible.Count * max : null;
        var filled = known && max > 0 ? eligible.Sum(x => Math.Min(max, Used(x))) : 0;
        var noun = Nouns.TryGetValue(scope, out var nn) ? nn : (one: "participant", many: "Participants");
        return new
        {
            scope, unit = noun.one, units = noun.many, shared = scope is "branch" or "department" or "region" or "headoffice",
            max, unlimited = max == 0, eligible_known = known,
            limit_label = max == 0 ? "No photograph limit" : $"Maximum {max} photograph{(max == 1 ? "" : "s")} per {noun.one}" + (cats.Count > 0 ? $" ({string.Join(", ", cats.Select(c => $"{c.Name} {c.Max}"))})" : ""),
            categories = cats.Select(c => new { id = c.Id, name = c.Name, max = c.Max }),
            uploaded = all.Sum(t => t.Used), approved = all.Sum(t => t.Approved), pending = all.Sum(t => t.Pending), rejected = all.Sum(t => t.Rejected),
            unassigned = unassigned.Used,
            eligible = known ? eligible.Count : (int?)null, participated, not_started = known ? eligible.Count - participated : (int?)null,
            remaining, capacity, completion = capacity is > 0 ? (int)Math.Round(100.0 * filled / capacity.Value) : (int?)null,
            completed = known && max > 0 ? eligible.Count(x => Used(x) >= max) : (int?)null,
            group_options = scope == "employee" ? new[] { "employee", "branch", "department" } : new[] { scope }
        };
    }

    /// <summary>The breakdown table (one page). group: the unit itself, or — per-employee limits — employees grouped by branch /
    /// department (parent = one branch / department: its employees). Status: completed | in_progress | not_started.</summary>
    public async Task<object> ProgressBreakdownAsync(GalleryRecord r, ProgressQuery pq, bool showEpf)
    {
        var (scope, max, cats, units, usage, _) = await ProgressDataAsync(r);
        int? allowed = max > 0 && scope != "participant" ? max : null;
        Tally T(Unit x) => usage.GetValueOrDefault(x.Key) ?? new Tally();
        var group = scope == "employee" && pq.Group is "branch" or "department" ? pq.Group : "unit";
        IEnumerable<Unit> pool = units;
        if (group != "unit" && pq.Parent is { Length: > 0 } parent)
        {   // one branch / department opened: its employees
            pool = units.Where(x => (group == "branch" ? x.BranchId ?? "" : x.DeptId ?? "") == (parent == "-" ? "" : parent)); group = "unit";
        }
        List<Row> rows;
        if (group == "unit") rows = pool.Select(x => new Row(x, x.Eligible ? allowed : null, T(x))).ToList();
        else rows = pool.Where(x => x.Eligible || T(x).Used > 0).GroupBy(x => group == "branch" ? x.BranchId ?? "" : x.DeptId ?? "").Select(g =>
        {
            var f = g.First(); var t = new Tally();
            foreach (var x in g) { var y = T(x); t.Used += y.Used; t.Pending += y.Pending; t.Approved += y.Approved; t.Rejected += y.Rejected; }
            var name = group == "branch" ? f.BranchName ?? "No branch" : f.DeptName ?? "No department";
            var key = g.Key == "" ? "-" : g.Key;
            var el = g.Where(x => x.Eligible).ToList();
            return new Row(new Unit(key, name, $"{el.Count} employee{(el.Count == 1 ? "" : "s")}", null, group == "branch" ? g.Key : null, group == "department" ? g.Key : null, null, null, true),
                allowed is int a ? a * el.Count : null, t, el.Count, el.Count(x => T(x).Used > 0));   // per-employee allowances added up (each employee keeps their own)
        }).ToList();

        if (pq.Q is { Length: > 0 } q)
        {
            var t = q.Trim();
            rows = rows.Where(x => x.U.Name.Contains(t, StringComparison.OrdinalIgnoreCase) || (x.U.Sub ?? "").Contains(t, StringComparison.OrdinalIgnoreCase)
                || (showEpf && (x.U.Epf ?? "").Contains(t, StringComparison.OrdinalIgnoreCase))).ToList();
        }
        var counts = new Dictionary<string, int> { ["all"] = rows.Count };
        foreach (var g in rows.GroupBy(x => StatusOf(x.Allowed, x.T.Used))) counts[g.Key] = g.Count();
        if (pq.Status is "completed" or "in_progress" or "not_started") rows = rows.Where(x => StatusOf(x.Allowed, x.T.Used) == pq.Status).ToList();
        double Pct(Row x) => x.Allowed is > 0 ? (double)x.T.Used / x.Allowed.Value : x.T.Used > 0 ? 1 : 0;
        rows = (pq.Sort switch
        {
            "uploaded" => rows.OrderByDescending(x => x.T.Used),
            "remaining" => rows.OrderByDescending(x => x.Allowed is int a ? a - x.T.Used : -1),
            "progress" => rows.OrderByDescending(Pct),
            "progress_asc" => rows.OrderBy(Pct),
            _ => rows.OrderBy(x => x.U.Name, StringComparer.OrdinalIgnoreCase)
        }).ThenBy(x => x.U.Name, StringComparer.OrdinalIgnoreCase).ToList();
        var limit = Math.Clamp(pq.Limit, 1, 200); var offset = Math.Max(0, pq.Offset);
        return new
        {
            scope, group, total = rows.Count, offset, limit, counts,
            rows = rows.Skip(offset).Take(limit).Select(x => new
            {
                key = x.U.Key, name = x.U.Name, sub = x.U.Sub, epf = showEpf ? x.U.Epf : null, eligible = x.U.Eligible,
                allowed = x.Allowed, uploaded = x.T.Used, remaining = x.Allowed is int a ? Math.Max(0, a - x.T.Used) : (int?)null,
                approved = x.T.Approved, pending = x.T.Pending, rejected = x.T.Rejected, status = StatusOf(x.Allowed, x.T.Used),
                members = group == "unit" ? (int?)null : x.Members, started = group == "unit" ? (int?)null : x.Started,
                categories = cats.Count > 0 && group == "unit" ? cats.Select(c => new { id = c.Id, used = x.T.Cat.GetValueOrDefault(c.Id), max = c.Max }) : null,
                // the Photos grid filter for "View photographs"
                filter = new { branch_id = scope == "branch" || group == "branch" ? x.U.BranchId : null, dept_id = scope == "department" || group == "department" ? x.U.DeptId : null,
                    emp = scope == "employee" && group == "unit" ? x.U.Epf : null, participant = scope == "participant" ? x.U.Name : null, region = scope == "region" ? x.U.Key : null }
            })
        };
    }
}
