using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;
using System.Security.Claims;

namespace SLIC.Galleries.Api.Services;

/* Employee verification and synchronization, shared by sign-in and Settings → Add administrator.
   Verify: Employee Details API → checks → employment.costCenter mapped to a department (by department_name, with
   Head Office as the branch) or else a branch (by branch_name); names compared case-insensitively. Sign-in then inserts / updates GALLERY_EMPLOYEES; a confirmed
   not-found / unverified / inactive answer at sign-in marks an existing employee INACTIVE. A temporary failure or an unmapped
   cost centre never does. Submissions keep the branch / department they were made with. */
public sealed class EmployeeSyncService(EmployeeDetailsService details, IEmployeeStore store, ILogger<EmployeeSyncService> log)
{
    /// <summary>Sign-in: verify, then insert / update the employee.</summary>
    public async Task SyncAsync(string employeeNumber, CancellationToken ct = default)
    {
        var e = await VerifyAsync(employeeNumber, signIn: true, ct);
        await store.UpsertActiveEmployeeAsync(e, ct);
        log.LogInformation("Employee synchronized at sign-in ({Mapping} mapping)", e.DepartmentId != null ? "department" : "branch");
    }

    /// <summary>The verified, mapped employee (not saved). At sign-in a confirmed negative answer marks the employee INACTIVE;
    /// an administrator's lookup never changes anything.</summary>
    public async Task<Employee> VerifyAsync(string employeeNumber, bool signIn, CancellationToken ct = default)
    {
        var r = await details.LookupAsync(employeeNumber, ct);
        if (r.Outcome != EmployeeDetailsService.Outcome.Found)
        {
            if (signIn) await store.MarkInactiveAsync(employeeNumber, ct);
            log.LogInformation("Employee verification: {Outcome}{Effect}", r.Outcome, signIn ? "; sign-in refused, an existing record is set INACTIVE" : " (administrator lookup)");
            var who = signIn ? "Your employee" : "The employee";
            throw r.Outcome switch
            {
                EmployeeDetailsService.Outcome.NotVerified => new ApiException(403, $"{who} record could not be verified. Please contact the HR Department.", "EMPLOYEE_NOT_VERIFIED"),
                EmployeeDetailsService.Outcome.Inactive => new ApiException(403, signIn ? "Your employee account is not active. Please contact the HR Department." : "This employee is not active.", "EMPLOYEE_INACTIVE"),
                _ => new ApiException(signIn ? 403 : 404, signIn ? "We could not find your employee record. Please contact the HR Department." : "No employee was found with this EPF number.", "EMPLOYEE_NOT_FOUND")
            };
        }
        var d = r.Employee!;
        Remember(d);
        var org = await DecideAsync(d, ct);
        if (org.BranchId == null) await MapAsync(d.CostCenter, signIn, ct);   // throws the usual mapping message
        return Build(d, org.BranchId!, org.DepartmentId, org.Manual);
    }

    /* ---------------- organisational assignment ----------------
       1 an administrator's correction is kept while HR keeps sending the SAME cost centre (manual_org_mapping +
         source_cost_center) — even when automatic matching would now choose differently (never silently overwritten);
       2 otherwise the automatic matching (department first, then branch); a changed cost centre is always matched again, and
         an unmatched one is flagged ("mapping required") for an administrator. Historical submissions are never touched. */
    public sealed record Org(string? BranchId, string? DepartmentId, bool Manual, string Problem);
    public async Task<Org> DecideAsync(EmployeeDetailsService.Details d, CancellationToken ct = default)
    {
        var local = await store.EmployeeAsync(d.EmployeeNumber, ct);
        if (local is { ManualOrgMapping: true, BranchId: not null } && Norm(local.SourceCostCenter) == Norm(d.CostCenter))
            return new(local.BranchId, local.DepartmentId, true, "");
        var m = await MatchAsync(d.CostCenter, ct);
        return new(m.BranchId, m.DepartmentId, false, m.Problem);
    }
    private Employee Build(EmployeeDetailsService.Details d, string branchId, string? deptId, bool manual) => new()
    {
        EpfNo = d.EmployeeNumber, EmployeeName = d.DisplayName ?? d.EmployeeNumber, Email = Blank(d.Email), MobileNo = Blank(d.Telephone),
        BranchId = branchId, DepartmentId = deptId, EmployeeStatus = "ACTIVE", SourceCostCenter = d.CostCenter?.Trim(), ManualOrgMapping = manual
    };

    /* verified lookups kept for 24 h so a mapping correction never needs a second Employee Details API call */
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, (EmployeeDetailsService.Details D, DateTime At)> Verified = new(StringComparer.OrdinalIgnoreCase);
    public static void Remember(EmployeeDetailsService.Details d) => Verified[d.EmployeeNumber] = (d, DateTime.UtcNow);
    public static EmployeeDetailsService.Details? Known(string epf) => Verified.TryGetValue(epf.Trim(), out var v) && DateTime.UtcNow - v.At < TimeSpan.FromHours(24) ? v.D : null;

    /// <summary>Lookup for Add user / Add employee: identity verified by the API (errors for not found / inactive), organisation
    /// proposed — or flagged when it cannot be matched (no error: an administrator may resolve it).</summary>
    public async Task<(EmployeeDetailsService.Details D, Org Org)> PreviewAsync(string epf, CancellationToken ct = default)
    {
        var r = await details.LookupAsync(epf, ct);
        if (r.Outcome != EmployeeDetailsService.Outcome.Found)
            throw r.Outcome switch
            {
                EmployeeDetailsService.Outcome.NotVerified => new ApiException(403, "The employee record could not be verified. Please contact the HR Department.", "EMPLOYEE_NOT_VERIFIED"),
                EmployeeDetailsService.Outcome.Inactive => new ApiException(403, "This employee is not active.", "EMPLOYEE_INACTIVE"),
                _ => new ApiException(404, "No employee was found with this EPF number.", "EMPLOYEE_NOT_FOUND")
            };
        Remember(r.Employee!);
        return (r.Employee!, await DecideAsync(r.Employee!, ct));
    }

    /// <summary>The verified employee with an organisation: the automatic one, or (System / Super Administrators only) an
    /// administrator's choice of real branch / department IDs. Identity is never taken from the browser: the verified lookup
    /// (cached, or looked up again) is used. Returns the employee and whether the choice was a manual one.</summary>
    public async Task<Employee> ChooseAsync(string epf, string? branchId, string? deptId, System.Security.Claims.ClaimsPrincipal user, CancellationToken ct = default)
    {
        var d = Known(epf) ?? (await PreviewAsync(epf, ct)).D;
        var auto = await DecideAsync(d, ct);
        if (string.IsNullOrEmpty(branchId) || (branchId == auto.BranchId && (deptId ?? "") == (auto.DepartmentId ?? "")))
        {
            if (auto.BranchId == null) throw new ApiException(409, $"The cost centre \"{d.CostCenter}\" could not be matched. A System Administrator must choose the branch or department.", "MAPPING_REQUIRED");
            return Build(d, auto.BranchId, auto.DepartmentId, auto.Manual);
        }
        Permissions.Require(user, "settings");   // manual organisational corrections: System / Super Administrators
        var branches = await store.BranchesAsync(ct); var depts = await store.DepartmentsAsync(ct);
        var b = branches.FirstOrDefault(x => x.BranchId == branchId && x.IsActive) ?? throw new ApiException(400, "Choose an existing branch");
        var isHo = string.IsNullOrEmpty(b.RegionName);
        if (isHo && string.IsNullOrEmpty(deptId)) throw new ApiException(400, "Choose the Head Office department");
        if (!isHo) deptId = null;
        if (deptId != null && !depts.Any(x => x.DepartmentId == deptId && x.IsActive)) throw new ApiException(400, "Choose an existing department");
        return Build(d, b.BranchId, deptId, true);
    }

    /// <summary>Saves the chosen employee; a manual correction writes one audit row (EPF, HR cost centre, before → after).</summary>
    public async Task SaveChosenAsync(Employee e, System.Security.Claims.ClaimsPrincipal user, IGalleryData db, CancellationToken ct = default)
    {
        var before = await store.EmployeeAsync(e.EpfNo, ct);
        await store.UpsertActiveEmployeeAsync(e, ct);
        if (e.ManualOrgMapping && (before == null || before.BranchId != e.BranchId || before.DepartmentId != e.DepartmentId || !before.ManualOrgMapping))
            await AuditService.LogAsync(db, user, "USERS", "MANUAL_ORG_MAPPING", e.EpfNo, $"Assigned the branch / department of employee {e.EpfNo} manually", new System.Text.Json.Nodes.JsonObject
            {
                ["epf_no"] = e.EpfNo, ["source_cost_center"] = e.SourceCostCenter,
                ["branch_id"] = AuditService.Change(before?.BranchId, e.BranchId), ["department_id"] = AuditService.Change(before?.DepartmentId, e.DepartmentId)
            });
    }

    /* cost centre → department / branch, most reliable first; a step only counts when it finds exactly ONE row:
       1 exact code (department_id / branch_code) · 2 exact name, ignoring case · 3 normalised name (spaces collapsed, a trailing
       "Branch" ignored) · 4 confirmed branch aliases (GALLERY_REGION_BRANCH.branch_aliases). Departments before branches at each
       step. No fuzzy matching. */
    public static string Norm(string? s)
    {
        var t = System.Text.RegularExpressions.Regex.Replace((s ?? "").Trim(), "\\s+", " ").ToLowerInvariant();
        return t.EndsWith(" branch") ? t[..^7].TrimEnd() : t;
    }
    private static T? One<T>(IEnumerable<T> rows, Func<T, bool> hit) where T : class { var m = rows.Where(hit).Take(2).ToList(); return m.Count == 1 ? m[0] : null; }

    public sealed record Match(string? BranchId, string? DepartmentId, string Problem);   // Problem: "" | branch | department

    public async Task<Match> MatchAsync(string? costCenter, CancellationToken ct = default)
    {
        var cc = costCenter?.Trim() ?? "";
        if (cc.Length == 0) return new(null, null, "branch");
        var depts = (await store.DepartmentsAsync(ct)).Where(x => x.IsActive).ToList();
        var branches = (await store.BranchesAsync(ct)).Where(b => b.IsActive).ToList();
        var ho = branches.Where(b => string.Equals(b.BranchCode?.Trim(), "HO", StringComparison.OrdinalIgnoreCase) || string.Equals(b.BranchName.Trim(), "Head Office", StringComparison.OrdinalIgnoreCase)).ToList();
        var n = Norm(cc);
        var steps = new (Func<Department, bool> d, Func<RegionBranch, bool> b)[]
        {
            (d => string.Equals(d.DepartmentId.Trim(), cc, StringComparison.OrdinalIgnoreCase), b => string.Equals(b.BranchCode?.Trim(), cc, StringComparison.OrdinalIgnoreCase)),
            (d => string.Equals(d.DepartmentName.Trim(), cc, StringComparison.OrdinalIgnoreCase), b => string.Equals(b.BranchName.Trim(), cc, StringComparison.OrdinalIgnoreCase)),
            (d => Norm(d.DepartmentName) == n, b => Norm(b.BranchName) == n),
            (d => false, b => (b.BranchAliases ?? new()).Any(x => Norm(x) == n))
        };
        foreach (var (dHit, bHit) in steps)
        {
            if (One(depts, dHit) is { } dep) return ho.Count == 1 ? new(ho[0].BranchId, dep.DepartmentId, "") : new(null, dep.DepartmentId, "department");
            if (One(branches, bHit) is { } br) return new(br.BranchId, null, "");
        }
        return new(null, null, "branch");
    }

    /// <summary>Sign-in / Add employee / Add administrator: the mapped branch and department, or a clear refusal.</summary>
    public async Task<(string BranchId, string? DepartmentId)> MapAsync(string? costCenter, bool signIn = true, CancellationToken ct = default)
    {
        var cc = costCenter?.Trim();
        if (string.IsNullOrEmpty(cc))
            throw new ApiException(403, signIn ? "Your cost centre information is unavailable. Please contact the HR Department to update your details."
                : "This employee has no cost centre. Please contact HR to update the employee details.", "COST_CENTER_NOT_FOUND");
        var m = await MatchAsync(cc, ct);
        if (m.Problem == "department") throw new ApiException(503, "Head Office is not set up in the branch list. Please contact ICT.", "HEAD_OFFICE_NOT_CONFIGURED");
        if (m.BranchId != null) return (m.BranchId, m.DepartmentId);
        log.LogWarning("Cost centre {CostCenter} matches no department or branch", cc);
        throw new ApiException(403, signIn
            ? $"We could not identify your branch or department.\nCost Centre: {cc}\nPlease contact the HR Department to update your organizational details before signing in."
            : $"We couldn't find a branch or department for cost centre {cc}. Please contact HR to update the employee details.", "COST_CENTER_NOT_FOUND");
    }

    /// <summary>Manager registration: never throws for a person — returns what happened (verification and mapping kept apart).</summary>
    public sealed record Resolution(string Status, Employee? Employee, string? CostCenter, string? Name, string? Reason, EmployeeDetailsService.Details? Details = null);
    public async Task<Resolution> ResolveAsync(string epf, EmployeeDetailsService.Details? known = null, CancellationToken ct = default)
    {
        var d = known;
        if (d == null)
        {
            EmployeeDetailsService.Result r;
            try { r = await details.LookupAsync(epf, ct); }
            catch (ApiException) { return new("api_unavailable", null, null, null, "The employee service did not answer (timeout or temporary failure)."); }
            if (r.Outcome == EmployeeDetailsService.Outcome.NotFound) return new("not_found", null, null, null, "The employee service has no employee with this EPF number.");
            if (r.Outcome == EmployeeDetailsService.Outcome.Inactive) return new("inactive", null, null, null, "The employee service reports this employee as inactive.");
            if (r.Outcome == EmployeeDetailsService.Outcome.NotVerified) return new("not_found", null, null, null, "The employee record could not be verified by the employee service.");
            d = r.Employee!;
        }
        Remember(d);
        var m = await DecideAsync(d, ct);
        if (m.BranchId == null)
            return new(m.Problem == "department" ? "department_mismatch" : "branch_mismatch", null, d.CostCenter, d.DisplayName,
                m.Problem == "department" ? "The department was found but Head Office is not set up in the branch list." : $"The cost centre \"{d.CostCenter}\" matches no branch or department.", d);
        return new("ok", Build(d, m.BranchId, m.DepartmentId, m.Manual), d.CostCenter, d.DisplayName, null, d);
    }

    private static string? Blank(string? v) => string.IsNullOrWhiteSpace(v) ? null : v.Trim();
}
