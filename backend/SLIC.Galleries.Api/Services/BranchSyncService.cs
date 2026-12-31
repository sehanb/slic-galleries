using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Nodes;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Data.Oracle;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Services;

/* Branch directory synchronisation (Oracle → GALLERY_REGION_BRANCH) and manager-based participation.
   Sync: one backend operation — matched by branch_code, existing branch_id / metadata kept, new branches added (BR###), changed
   name / region / managers updated, nothing deleted (missing branches and Head Office are kept and reported), conflicting rows
   for one code reported and left unchanged, an empty or failed result never replaces the directory. One sync at a time; a sync
   completed in the last few minutes is reused (participation choices trigger it automatically). One audit row per sync.
   Managers: unique EPFs (99999 / empty dropped) of branch managers, regional managers or both; each is registered in
   GALLERY_EMPLOYEES through the Employee Details API when missing or inactive (5 at a time), failures listed for retry. */
public sealed class BranchSyncService(IGalleryData db, OracleBranchDirectory source, EmployeeSyncService employees, IEmployeeStore store, Microsoft.Extensions.Options.IOptions<Configuration.EmployeeAuthOptions> opt, ILogger<BranchSyncService> log)
{
    public const string StatusKey = "branchDirectorySync";   // GALLERY_SETTINGS row: last successful sync (not a user setting)
    private readonly SemaphoreSlim _gate = new(1, 1);
    private Task<object>? _running;   // the one sync in progress; everyone asking meanwhile shares it
    private readonly object _runLock = new();

    /// <summary>The last successful sync as stored (survives page reloads and restarts), and whether it is still fresh.</summary>
    public async Task<(JsonNode? Summary, bool Fresh)> LastSyncAsync()
    {
        var v = (await db.SettingsAsync()).FirstOrDefault(s => s.SettingKey == StatusKey)?.SettingValue;
        var n = v == null ? null : JsonNode.Parse(v);
        var at = DateTime.TryParse(n?["synced_at"]?.ToString(), System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AdjustToUniversal, out var t) ? t : DateTime.MinValue;
        return (n, DateTime.UtcNow - at < TimeSpan.FromMinutes(Math.Max(0, opt.Value.BranchDirectoryCacheMinutes)));
    }

    private static string? Epf(string? v)
    {
        v = v?.Trim();
        if (string.IsNullOrEmpty(v) || v == "99999" || v == "0") return null;
        if (v.All(char.IsAsciiDigit)) return v.Length <= 20 ? v : null;
        if (decimal.TryParse(v, System.Globalization.NumberStyles.Number, System.Globalization.CultureInfo.InvariantCulture, out var d) && d == Math.Floor(d)) v = ((long)d).ToString();
        return v.Length <= 20 ? v : null;
    }

    /// <summary>Synchronise from Oracle. auto = triggered by a participation choice (reuses a recent sync).</summary>
    public async Task<object> SyncAsync(ClaimsPrincipal user, bool auto, CancellationToken ct = default, bool force = false)
    {
        if (auto && !force && await LastSyncAsync() is { Fresh: true, Summary: { } cached }) return cached;   // within the cache period: no Oracle query
        Task<object> job;
        lock (_runLock) { if (_running == null || _running.IsCompleted) _running = RunSyncAsync(user, auto); job = _running; }   // simultaneous requests share one sync
        try { return await job.WaitAsync(ct); }
        finally { lock (_runLock) if (_running == job && job.IsCompleted) _running = null; }
    }

    private async Task<object> RunSyncAsync(ClaimsPrincipal user, bool auto)
    {
        var ct = CancellationToken.None;
        await _gate.WaitAsync(ct);
        try
        {
            List<OracleBranchDirectory.Row> rows;
            try { rows = await source.FetchAsync(ct); }
            catch (ApiException e)
            {
                await AuditService.LogAsync(db, user, "BRANCH_DIRECTORY", "SYNC_BRANCHES_FAILED", null, (auto ? "Automatic" : "Manual") + " branch synchronisation failed", new JsonObject { ["reason"] = e.Code ?? "ERROR" });
                throw;
            }
            if (rows.Count == 0) throw new ApiException(503, "The corporate database returned no branches. The current directory was kept.", "BRANCH_SOURCE_EMPTY");

            // one entry per code; identical duplicates collapse, different ones are conflicts (left unchanged)
            var invalid = rows.Where(r => string.IsNullOrWhiteSpace(r.BranchCode) || string.IsNullOrWhiteSpace(r.BranchName)).ToList();
            var sourceRows = rows.Except(invalid).Select(r => r with { BranchCode = r.BranchCode.Trim(), BranchManager = Epf(r.BranchManager), RegionalManager = Epf(r.RegionalManager), Region = r.Region?.Trim() }).Distinct().ToList();

            var now = Clock.Now();
            var result = await db.WriteAsync(async w =>
            {
                var current = (await w.BranchesAsync()).ToList();
                var approved = ManagerAssignments.Read(await w.SettingsAsync());
                var managerConflicts = sourceRows.Select(r => (Source: r, Effective: approved.Apply(r)))
                    .Where(x => x.Source.BranchManager != x.Effective.BranchManager || x.Source.RegionalManager != x.Effective.RegionalManager)
                    .Select(x => new { branch_code = x.Source.BranchCode, source_branch_manager = x.Source.BranchManager,
                        approved_branch_manager = x.Effective.BranchManager, source_regional_manager = x.Source.RegionalManager,
                        approved_regional_manager = x.Effective.RegionalManager }).ToList();
                // Resolve imported manager values before detecting duplicates, so conflicting manager-only source rows
                // cannot block updates to the branch's ordinary details.
                var groups = sourceRows.Select(approved.Apply).Distinct().GroupBy(r => r.BranchCode, StringComparer.OrdinalIgnoreCase).ToList();
                var conflicts = groups.Where(g => g.Count() > 1).Select(g => g.Key).ToList();
                var clean = groups.Where(g => g.Count() == 1).Select(g => g.First()).ToList();
                var byCode = current.Where(b => !string.IsNullOrEmpty(b.BranchCode)).GroupBy(b => b.BranchCode!.Trim(), StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);
                var nextId = current.Select(b => int.TryParse(b.BranchId.Replace("BR", ""), out var n) ? n : 0).DefaultIfEmpty(0).Max();
                int added = 0, updated = 0, unchanged = 0, bmChanged = 0, rmChanged = 0;
                foreach (var r in clean)
                {
                    if (byCode.TryGetValue(r.BranchCode, out var b))
                    {
                        var changed = b.BranchName != r.BranchName || (b.RegionName ?? "") != (r.Region ?? "") || b.BranchManager != r.BranchManager || b.RegionalManager != r.RegionalManager || !b.IsActive;
                        if (!changed) { unchanged++; continue; }
                        if (b.BranchManager != r.BranchManager) bmChanged++;
                        if (b.RegionalManager != r.RegionalManager) rmChanged++;
                        b.BranchName = r.BranchName; b.RegionName = r.Region; b.BranchManager = r.BranchManager; b.RegionalManager = r.RegionalManager; b.IsActive = true; b.UpdatedAt = now;
                        await w.SaveBranchAsync(b); updated++;
                    }
                    else
                    {
                        var nb = new RegionBranch { BranchId = "BR" + (++nextId).ToString("000"), BranchCode = r.BranchCode, BranchName = r.BranchName, RegionName = r.Region,
                            BranchManager = r.BranchManager, RegionalManager = r.RegionalManager, IsActive = true, UpdatedAt = now };
                        await w.SaveBranchAsync(nb); byCode[r.BranchCode] = nb; added++;
                    }
                }
                // map positions: a new (or never located) branch takes the centre of its region's located branches
                var located = BranchLocations.FillMissing((await w.BranchesAsync()).ToList(), now);
                foreach (var lb in located) await w.SaveBranchAsync(lb);
                // kept, not deleted: Head Office and branches the source no longer returns (reported for review)
                var seen = new HashSet<string>(groups.Select(g => g.Key), StringComparer.OrdinalIgnoreCase);
                var missing = current.Where(b => b.IsActive && !string.IsNullOrEmpty(b.RegionName) && !seen.Contains(b.BranchCode?.Trim() ?? "")).Select(b => new { b.BranchCode, b.BranchName }).ToList();
                var noManager = clean.Count(r => r.BranchManager == null);
                var summary = new
                {
                    synced_at = AuditService.UtcNow(), mode = auto ? "automatic" : "manual", branches_retrieved = clean.Count + conflicts.Count, new_branches = added, updated_branches = updated, locations_estimated = located.Count, unchanged_branches = unchanged,
                    branch_manager_changes = bmChanged, regional_manager_changes = rmChanged, missing_branch_managers = noManager, missing_regional_managers = clean.Count(r => r.RegionalManager == null),
                    conflicts, invalid_rows = invalid.Count, missing_from_source = missing, manager_assignment_conflicts = managerConflicts
                };
                await w.SaveSettingAsync(new GallerySetting { SettingKey = StatusKey, SettingValue = JsonSerializer.Serialize(summary), UpdatedBy = user.EpfNo(), UpdatedAt = now });
                await w.AddAuditAsync(AuditService.Entry(user, "BRANCH_DIRECTORY", auto ? "AUTO_SYNC_BRANCHES" : "SYNC_BRANCHES", null, "Branch directory synchronisation completed",
                    new JsonObject { ["branches_retrieved"] = summary.branches_retrieved, ["new_branches"] = added, ["updated_branches"] = updated, ["branch_manager_changes"] = bmChanged,
                        ["regional_manager_changes"] = rmChanged, ["missing_manager_assignments"] = noManager, ["conflicts"] = conflicts.Count, ["missing_from_source"] = missing.Count,
                        ["manager_assignment_conflicts"] = managerConflicts.Count }));
                return (object)summary;
            }, ct);
            log.LogInformation("Branch directory synchronised ({Mode})", auto ? "automatic" : "manual");
            return result;
        }
        finally { _gate.Release(); }
    }

    /// <summary>Settings → Branches & Regions: the directory with manager names (from GALLERY_EMPLOYEES) and the last sync.</summary>
    public async Task<object> DirectoryAsync()
    {
        var emp = (await db.EmployeesAsync()).ToDictionary(e => e.EpfNo, StringComparer.OrdinalIgnoreCase);
        var settings = await db.SettingsAsync();
        var status = settings.FirstOrDefault(s => s.SettingKey == StatusKey)?.SettingValue;
        var approved = ManagerAssignments.Read(settings);
        object? M(string? epf) => epf == null ? null : new { epf_no = epf, name = emp.GetValueOrDefault(epf)?.EmployeeName, registered = emp.ContainsKey(epf) };
        var rows = (await db.BranchesAsync()).Where(b => b.IsActive).OrderBy(b => b.RegionName == null ? 0 : 1).ThenBy(b => b.RegionName).ThenBy(b => b.BranchName)
            .Select(b => new { b.BranchId, b.BranchCode, b.BranchName, b.RegionName, branch_aliases = b.BranchAliases ?? new(), head_office = string.IsNullOrEmpty(b.RegionName), branch_manager = M(b.BranchManager), regional_manager = M(b.RegionalManager) }).ToList();
        return new { last_sync = status == null ? null : JsonNode.Parse(status), branches = rows, manager_source = string.IsNullOrEmpty(approved.SourceName) ? null : approved.SourceName };
    }

    /* ---------------- managers (incremental) ----------------
       List: every unique manager EPF of the requested kind from GALLERY_REGION_BRANCH, with a status — no API calls.
       Process: up to `max` managers per request, one Employee Details API call each through the shared limiter (only for EPFs
       not registered and active locally); successes saved in ONE write; outcomes kept for this server session so a mapping
       fixed by an alias is retried WITHOUT another API call. The browser repeats Process until nothing is left, so no request
       runs long. One audit row per completed run. */
    private sealed record Outcome(string Status, string? Name, string? CostCenter, string? Reason, EmployeeDetailsService.Details? Details, DateTime At);
    private readonly System.Collections.Concurrent.ConcurrentDictionary<string, Outcome> _outcomes = new(StringComparer.OrdinalIgnoreCase);
    private readonly System.Collections.Concurrent.ConcurrentDictionary<string, byte> _inProgress = new(StringComparer.OrdinalIgnoreCase);
    private readonly System.Collections.Concurrent.ConcurrentDictionary<string, (int Registered, int Lookups)> _runs = new();
    private static readonly HashSet<string> Retryable = new() { "api_unavailable", "registration_failed" };
    private static readonly HashSet<string> Mapping = new() { "branch_mismatch", "department_mismatch" };

    private async Task<Dictionary<string, (bool bm, bool rm, SortedSet<string> brs, SortedSet<string> regs)>> ManagerMapAsync(string kind, CancellationToken ct)
    {
        if (kind is not ("bms" or "rms" or "brms")) throw new ApiException(400, "Unknown manager list");
        var map = new Dictionary<string, (bool bm, bool rm, SortedSet<string> brs, SortedSet<string> regs)>(StringComparer.OrdinalIgnoreCase);
        foreach (var b in (await db.BranchesAsync(ct)).Where(b => b.IsActive && !string.IsNullOrEmpty(b.RegionName)))
            foreach (var (epf, isBm) in new[] { (kind is "bms" or "brms" ? Epf(b.BranchManager) : null, true), (kind is "rms" or "brms" ? Epf(b.RegionalManager) : null, false) })
            {
                if (epf == null) continue;
                if (!map.TryGetValue(epf, out var m)) m = (false, false, new(), new());
                m = isBm ? m with { bm = true } : m with { rm = true };
                m.brs.Add(b.BranchName); m.regs.Add(b.RegionName!);
                map[epf] = m;
            }
        return map;
    }

    /// <summary>The complete manager list with statuses and counts (no API calls).</summary>
    public async Task<object> ManagersAsync(string kind, CancellationToken ct = default)
    {
        var map = await ManagerMapAsync(kind, ct);
        var emp = (await db.EmployeesAsync(ct)).ToDictionary(e => e.EpfNo, StringComparer.OrdinalIgnoreCase);
        var imported = ManagerAssignments.Read(await db.SettingsAsync(ct)).EmployeeFailures;
        var bName = (await db.BranchesAsync(ct)).ToDictionary(b => b.BranchId); var dName = (await db.DepartmentsAsync(ct)).ToDictionary(d => d.DepartmentId);
        var list = map.Select(kv =>
        {
            var e = emp.GetValueOrDefault(kv.Key); var o = _outcomes.GetValueOrDefault(kv.Key);
            var failure = imported.GetValueOrDefault(kv.Key);
            var status = _inProgress.ContainsKey(kv.Key) ? "retrieving" : e?.EmployeeStatus == "ACTIVE" ? "ready" : o?.Status == "ready" ? "pending" : o?.Status ?? failure?.Status ?? "pending";
            return new
            {
                epf_no = kv.Key, name = e?.EmployeeName ?? o?.Name, type = kv.Value.bm && kv.Value.rm ? "both" : kv.Value.bm ? "branch" : "regional",
                branches = kv.Value.brs.ToList(), regions = kv.Value.regs.ToList(), status, reason = status == "ready" ? null : o?.Reason ?? failure?.Reason, cost_centre = o?.CostCenter,
                registered = e != null, employee_branch = e?.BranchId != null ? bName.GetValueOrDefault(e.BranchId)?.BranchName : null,
                employee_department = e?.DepartmentId != null ? dName.GetValueOrDefault(e.DepartmentId)?.DepartmentName : null, retryable = Retryable.Contains(status) || (Mapping.Contains(status) && (o?.Details != null || failure != null))
            };
        }).OrderBy(m => m.name ?? "~" + m.epf_no).ToList();
        return new
        {
            kind, total = list.Count, ready = list.Count(m => m.status == "ready"), pending = list.Count(m => m.status is "pending" or "retrieving"),
            attention = list.Count(m => m.status is not ("ready" or "pending" or "retrieving")), retryable = list.Count(m => m.retryable),
            paused_until = EmployeeDetailsService.PausedUntil > DateTime.UtcNow ? EmployeeDetailsService.PausedUntil.ToString("o") : null,
            directory_synced_at = (await LastSyncAsync()).Summary?["synced_at"]?.ToString(), directory_fresh = (await LastSyncAsync()).Fresh,
            in_progress = list.Count(m => m.status == "retrieving"), managers = list
        };
    }

    /// <summary>Register the next managers (pending; or, with retry, retryable failures and fixed mappings).</summary>
    public async Task<object> ProcessManagersAsync(string kind, int max, bool retry, ClaimsPrincipal user, CancellationToken ct = default)
    {
        max = Math.Clamp(max, 1, 20);
        foreach (var old in _outcomes.Where(x => x.Value.Details != null && DateTime.UtcNow - x.Value.At > TimeSpan.FromHours(Math.Max(1, opt.Value.EmployeeDetailsCacheHours))).Select(x => x.Key).ToList())
            _outcomes.TryRemove(old, out _);
        var map = await ManagerMapAsync(kind, ct);
        var emp = (await db.EmployeesAsync(ct)).ToDictionary(e => e.EpfNo, StringComparer.OrdinalIgnoreCase);
        var imported = ManagerAssignments.Read(await db.SettingsAsync(ct)).EmployeeFailures;
        bool Needs(string epf)
        {
            if (emp.TryGetValue(epf, out var e) && e.EmployeeStatus == "ACTIVE") return false;
            var o = _outcomes.GetValueOrDefault(epf);
            if (imported.TryGetValue(epf, out var failure))
                return retry && (Retryable.Contains(o?.Status ?? failure.Status) || Mapping.Contains(o?.Status ?? failure.Status));
            if (o == null) return true;
            if (retry) return Retryable.Contains(o.Status) || (Mapping.Contains(o.Status) && o.Details != null);
            // without an explicit retry: a temporary failure is tried again only after the cool-down; final answers never
            return Retryable.Contains(o.Status) && DateTime.UtcNow - o.At > TimeSpan.FromMinutes(Math.Max(1, opt.Value.EmployeeDetailsFailureCooldownMinutes));
        }
        var todo = map.Keys.Where(Needs).Where(e => !_inProgress.ContainsKey(e)).Take(max).ToList();
        var ok = new System.Collections.Concurrent.ConcurrentBag<Employee>();
        // a small batch at once; the global limiter decides how many requests really run together and how far apart
        await Task.WhenAll(todo.Select(async epf =>
        {
            if (!_inProgress.TryAdd(epf, 0)) return;   // already being looked up by another administrator
            try
            {
                var prev = _outcomes.GetValueOrDefault(epf);
                // a lookup that already succeeded is only re-mapped (e.g. after an alias was added) — no second API call
                var r = await employees.ResolveAsync(epf, prev?.Details, ct);
                _outcomes[epf] = new(r.Status == "ok" ? "ready" : r.Status, r.Name ?? prev?.Name, r.CostCenter ?? prev?.CostCenter, r.Reason, r.Details ?? prev?.Details, DateTime.UtcNow);
                if (r.Employee != null) ok.Add(r.Employee);
            }
            finally { _inProgress.TryRemove(epf, out _); }
        }));
        if (ok.Count > 0)
        {
            try { await store.UpsertActiveEmployeesAsync(ok.ToList(), ct); }
            catch (Exception e) when (e is ApiException or IOException)
            {
                foreach (var x in ok) _outcomes[x.EpfNo] = _outcomes[x.EpfNo] with { Status = "registration_failed", Reason = "The employee details were retrieved but could not be saved." };
                ok.Clear();
            }
        }
        var key = kind + "|" + (user.EpfNo() ?? "");
        _runs.AddOrUpdate(key, (ok.Count, todo.Count), (_, v) => (v.Registered + ok.Count, v.Lookups + todo.Count));
        emp = (await db.EmployeesAsync(ct)).ToDictionary(e => e.EpfNo, StringComparer.OrdinalIgnoreCase);
        var remaining = map.Keys.Count(e => !(emp.TryGetValue(e, out var x) && x.EmployeeStatus == "ACTIVE") && ((_outcomes.GetValueOrDefault(e) == null && !imported.ContainsKey(e)) || _inProgress.ContainsKey(e)));
        if (remaining == 0 && _runs.TryRemove(key, out var run) && run.Lookups > 0)
        {
            var st = map.Keys.Select(e => emp.TryGetValue(e, out var x) && x.EmployeeStatus == "ACTIVE" ? "ready" : _outcomes.GetValueOrDefault(e)?.Status ?? imported.GetValueOrDefault(e)?.Status ?? "pending").ToList();
            await AuditService.LogAsync(db, user, "BRANCH_DIRECTORY", "SYNC_MANAGERS", kind, $"Manager registration completed ({map.Count} managers)", new JsonObject
            {
                ["participation"] = kind, ["total_managers"] = map.Count, ["already_registered"] = map.Count - run.Lookups, ["newly_registered"] = run.Registered,
                ["mapping_issues"] = st.Count(s => Mapping.Contains(s)), ["api_failures"] = st.Count(s => Retryable.Contains(s)),
                ["not_found_or_inactive"] = st.Count(s => s is "not_found" or "inactive"), ["ready"] = st.Count(s => s == "ready")
            });
        }
        return new { processed = todo.Count, registered = ok.Count, remaining, done = remaining == 0 };
    }

    /// <summary>The verified lookup kept for this manager (if any).</summary>
    public EmployeeDetailsService.Details? KnownDetails(string epf) => _outcomes.TryGetValue(epf, out var o) ? o.Details : null;

    /// <summary>Resolve mapping for one manager: the kept verified details + a chosen branch / department; only this row changes.</summary>
    public async Task<object> MapManagerAsync(string epf, string branchId, string? deptId, ClaimsPrincipal user, CancellationToken ct = default, bool remember = false)
    {
        Permissions.Require(user, "settings");
        // only verified, active employees (inactive / not found lookups keep no details): a manual location never bypasses HR
        var d = EmployeeSyncService.Known(epf) ?? KnownDetails(epf) ?? throw new ApiException(409, "Retry the lookup first — no verified employee details are available.", "LOOKUP_REQUIRED");
        EmployeeSyncService.Remember(d);
        // optional: remember the HR location as another name of the chosen branch (for future employees) — checked for conflicts and
        // audited by SaveAliasesAsync, before the employee is registered; departments have no alternative names
        if (remember)
        {
            if (deptId != null) throw new ApiException(400, "A location mapping can be remembered for branches only.");
            if (string.IsNullOrWhiteSpace(d.CostCenter)) throw new ApiException(400, "HR returned no location to remember.");
            var cur = (await db.BranchesAsync(ct)).FirstOrDefault(b => b.BranchId == branchId) ?? throw new ApiException(404, "Branch not found");
            if (!(cur.BranchAliases ?? new()).Any(a => EmployeeSyncService.Norm(a) == EmployeeSyncService.Norm(d.CostCenter)))
                await SaveAliasesAsync(branchId, [.. cur.BranchAliases ?? new(), d.CostCenter!], user, ct);
        }
        var e = await employees.ChooseAsync(epf, branchId, deptId, user, ct);
        await employees.SaveChosenAsync(e, user, db, ct);
        if (_outcomes.TryGetValue(epf, out var o)) _outcomes[epf] = o with { Status = "ready", Reason = null, At = DateTime.UtcNow };
        var bn = e.BranchId != null ? (await db.BranchesAsync(ct)).FirstOrDefault(b => b.BranchId == e.BranchId)?.BranchName : null;
        var dn = e.DepartmentId != null ? (await db.DepartmentsAsync(ct)).FirstOrDefault(x => x.DepartmentId == e.DepartmentId)?.DepartmentName : null;
        return new { epf_no = e.EpfNo, name = e.EmployeeName, status = "ready", branch_id = e.BranchId, department_id = e.DepartmentId, employee_branch = bn, employee_department = dn, remembered = remember };
    }

    /// <summary>Confirmed alternative names of a branch (System / Super Administrators). Each must be unambiguous.</summary>
    public async Task<object> SaveAliasesAsync(string branchId, List<string> aliases, ClaimsPrincipal user, CancellationToken ct = default)
    {
        Permissions.Require(user, "settings");
        var clean = aliases.Select(a => System.Text.RegularExpressions.Regex.Replace(a ?? "", "\\s+", " ").Trim()).Where(a => a.Length > 0).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        if (clean.Any(a => a.Length > 60)) throw new ApiException(400, "An alias can be at most 60 characters");
        var depts = await db.DepartmentsAsync(ct);
        return await db.WriteAsync(async w =>
        {
            var all = (await w.BranchesAsync()).ToList();
            var b = all.FirstOrDefault(x => x.BranchId == branchId) ?? throw new ApiException(404, "Branch not found");
            foreach (var a in clean)
            {
                var n = EmployeeSyncService.Norm(a);
                var clash = all.FirstOrDefault(o => o.BranchId != branchId && (EmployeeSyncService.Norm(o.BranchName) == n || string.Equals(o.BranchCode, a, StringComparison.OrdinalIgnoreCase) || (o.BranchAliases ?? new()).Any(x => EmployeeSyncService.Norm(x) == n)));
                if (clash != null) throw new ApiException(409, $"\"{a}\" already identifies {clash.BranchName}");
                if (depts.Any(d => EmployeeSyncService.Norm(d.DepartmentName) == n)) throw new ApiException(409, $"\"{a}\" is a department name");
            }
            var old = b.BranchAliases ?? new();
            if (old.OrderBy(x => x).SequenceEqual(clean.OrderBy(x => x), StringComparer.OrdinalIgnoreCase)) return (object)new { b.BranchId, branch_aliases = old };
            b.BranchAliases = clean.Count > 0 ? clean : null; b.UpdatedAt = Clock.Now();
            await w.SaveBranchAsync(b);
            await w.AddAuditAsync(AuditService.Entry(user, "BRANCH_DIRECTORY", "UPDATE_BRANCH_ALIASES", b.BranchId, $"Updated the alternative names of {b.BranchName}",
                new JsonObject { ["branch_aliases"] = AuditService.Change(old, clean) }));
            return new { b.BranchId, branch_aliases = clean };
        }, ct);
    }
}
