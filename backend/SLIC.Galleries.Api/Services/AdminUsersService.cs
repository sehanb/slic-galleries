using System.Security.Claims;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Helpers;

namespace SLIC.Galleries.Api.Services;

/* Settings → Users & Permissions → Add administrator. The employee is looked up server-side with the Employee Details API
   (the key never reaches the browser) and mapped with the sign-in cost-centre rules. Saving verifies again, inserts / updates
   GALLERY_EMPLOYEES and creates the GALLERY_ADMIN_USERS row through RecordService.SaveRolesAsync (role rules, Super
   Administrator rules, last-administrator rules). Being an employee never makes anyone an administrator by itself. */
public sealed class AdminUsersService(EmployeeSyncService sync, IEmployeeStore store, RecordService records, IGalleryData db, ILogger<AdminUsersService> log)
{
    private static void RequireAdmin(ClaimsPrincipal user)
    {
        if (!user.Roles().Contains(Permissions.Admin)) throw new ApiException(403, "Only a System Administrator can add administrators");
    }

    private static string Epf(string? epf) => (epf ?? "").Trim() is { Length: > 0 and <= 20 } e ? e : throw new ApiException(400, "Enter the employee EPF number.");

    /// <summary>Read-only preview: name, EPF, branch, department, e-mail, mobile, status — nothing else from the HR record.</summary>
    public async Task<object> LookupAsync(string epf, ClaimsPrincipal user, CancellationToken ct = default)
    {
        RequireAdmin(user);
        var (d, org) = await sync.PreviewAsync(Epf(epf), ct);
        var admin = (await db.AdminUsersAsync(ct)).FirstOrDefault(a => string.Equals(a.EpfNo, d.EmployeeNumber, StringComparison.OrdinalIgnoreCase) && a.IsActive);
        var hidden = admin != null && admin.Roles().Contains(Permissions.SuperAdmin) && !user.IsSuperAdmin();
        var p = await PreviewRowAsync(d, org, user, ct);
        p["already_admin"] = admin != null; p["admin_roles"] = hidden ? null : System.Text.Json.JsonSerializer.SerializeToNode(admin?.Roles());
        return p;
    }

    /// <summary>The verified employee + the organisation proposed (or "mapping required") — shared by Add user, Add employee and managers.</summary>
    public async Task<System.Text.Json.Nodes.JsonObject> PreviewRowAsync(EmployeeDetailsService.Details d, EmployeeSyncService.Org org, ClaimsPrincipal user, CancellationToken ct = default)
    {
        var branches = (await db.BranchesAsync(ct)).ToDictionary(b => b.BranchId);
        var depts = (await db.DepartmentsAsync(ct)).ToDictionary(x => x.DepartmentId);
        return new System.Text.Json.Nodes.JsonObject
        {
            ["epf_no"] = d.EmployeeNumber, ["employee_name"] = d.DisplayName ?? d.EmployeeNumber, ["email"] = d.Email, ["mobile_no"] = d.Telephone, ["employee_status"] = "ACTIVE",
            ["cost_centre"] = d.CostCenter, ["mapping"] = org.BranchId == null ? "required" : org.Manual ? "manual" : "automatic",
            ["branch_id"] = org.BranchId, ["branch_name"] = org.BranchId != null ? branches.GetValueOrDefault(org.BranchId)?.BranchName : null,
            ["department_id"] = org.DepartmentId, ["department_name"] = org.DepartmentId != null ? depts.GetValueOrDefault(org.DepartmentId)?.DepartmentName : null,
            ["branch"] = org.BranchId != null ? branches.GetValueOrDefault(org.BranchId)?.BranchName : null, ["department"] = org.DepartmentId != null ? depts.GetValueOrDefault(org.DepartmentId)?.DepartmentName : null,
            ["can_map"] = Permissions.Can(user.Roles(), "settings")
        };
    }

    private static void RequireEditor(ClaimsPrincipal user)
    {
        if (!Permissions.Can(user.Roles(), "edit") && !Permissions.Can(user.Roles(), "create")) throw new ApiException(403, "You do not have permission to change participation");
    }

    /// <summary>Participation → Selected employees → Add employee: read-only preview (no admin role needed, no password, no AD).</summary>
    public async Task<object> LookupParticipantAsync(string epf, ClaimsPrincipal user, CancellationToken ct = default)
    {
        RequireEditor(user);
        var (d, org) = await sync.PreviewAsync(Epf(epf), ct);
        return await PreviewRowAsync(d, org, user, ct);
    }

    /// <summary>Confirmed: verified again and inserted / updated in GALLERY_EMPLOYEES (never GALLERY_ADMIN_USERS). The record's
    /// eligibility list itself is saved with the event / competition (and audited there).</summary>
    public async Task<object> AddParticipantAsync(string epf, string? branchId, string? deptId, ClaimsPrincipal user, CancellationToken ct = default)
    {
        RequireEditor(user);
        var e = await sync.ChooseAsync(Epf(epf), branchId, deptId, user, ct);   // a manual branch / department needs a System Administrator
        await sync.SaveChosenAsync(e, user, db, ct);
        return await RowAsync(e, ct);
    }

    /// <summary>The Selected employees table: only the given EPF numbers (any status), with branch / department names.</summary>
    public async Task<object> ParticipantsAsync(List<string> epfs, ClaimsPrincipal user, CancellationToken ct = default)
    {
        RequireEditor(user);
        var want = new HashSet<string>(epfs.Take(5000), StringComparer.OrdinalIgnoreCase);
        var branches = (await db.BranchesAsync(ct)).ToDictionary(b => b.BranchId);
        var depts = (await db.DepartmentsAsync(ct)).ToDictionary(d => d.DepartmentId);
        var found = (await db.EmployeesAsync(ct)).Where(e => want.Contains(e.EpfNo)).ToDictionary(e => e.EpfNo, StringComparer.OrdinalIgnoreCase);
        return want.Select(id => found.TryGetValue(id, out var e)
            ? (object)new { epf_no = e.EpfNo, employee_name = e.EmployeeName, branch = e.BranchId != null ? branches.GetValueOrDefault(e.BranchId)?.BranchName : null,
                department = e.DepartmentId != null ? depts.GetValueOrDefault(e.DepartmentId)?.DepartmentName : null, employee_status = e.EmployeeStatus }
            : new { epf_no = id, employee_name = (string?)null, branch = (string?)null, department = (string?)null, employee_status = "NOT_FOUND" }).ToList();
    }

    public sealed record DirectoryQuery(string? Q, string? Branch, string? Department, bool OnlySelected, List<string>? Selected, int Page = 1, int Size = 10);

    /// <summary>Selected employees table: the employees REGISTERED in GALLERY_EMPLOYEES (never the external directory), one page at
    /// a time, filtered on the server; the record's selection is sent in and only used to mark / filter rows.</summary>
    public async Task<object> DirectoryAsync(DirectoryQuery f, ClaimsPrincipal user, CancellationToken ct = default)
    {
        RequireEditor(user);
        var sel = new HashSet<string>(f.Selected ?? new(), StringComparer.OrdinalIgnoreCase);
        var branches = (await db.BranchesAsync(ct)).ToDictionary(b => b.BranchId);
        var depts = (await db.DepartmentsAsync(ct)).ToDictionary(d => d.DepartmentId);
        var all = (await db.EmployeesAsync(ct)).Select(e => new
        {
            epf_no = e.EpfNo, employee_name = e.EmployeeName, branch = e.BranchId != null ? branches.GetValueOrDefault(e.BranchId)?.BranchName : null,
            department = e.DepartmentId != null ? depts.GetValueOrDefault(e.DepartmentId)?.DepartmentName : null, employee_status = e.EmployeeStatus, selected = sel.Contains(e.EpfNo)
        }).ToList();
        var q = f.Q?.Trim();
        var rows = all.Where(e => (!f.OnlySelected || e.selected) && (string.IsNullOrEmpty(f.Branch) || e.branch == f.Branch) && (string.IsNullOrEmpty(f.Department) || e.department == f.Department)
            && (string.IsNullOrEmpty(q) || e.employee_name.Contains(q, StringComparison.OrdinalIgnoreCase) || e.epf_no.Contains(q, StringComparison.OrdinalIgnoreCase)))
            .OrderBy(e => e.employee_name, StringComparer.OrdinalIgnoreCase).ToList();
        var size = f.Size is 10 or 25 or 50 ? f.Size : 10;
        var pages = Math.Max(1, (rows.Count + size - 1) / size); var page = Math.Clamp(f.Page, 1, pages);
        return new
        {
            total = rows.Count, page, size, pages, registered = all.Count, selected = all.Count(e => e.selected),
            missing = sel.Where(s => !all.Any(e => string.Equals(e.epf_no, s, StringComparison.OrdinalIgnoreCase))).ToList(),   // selected but no longer registered
            items = rows.Skip((page - 1) * size).Take(size),
            branches = all.Select(e => e.branch).Where(b => b != null).Distinct().OrderBy(b => b),
            departments = all.Select(e => e.department).Where(d => d != null).Distinct().OrderBy(d => d)
        };
    }

    private async Task<object> RowAsync(Models.Employee e, CancellationToken ct)
    {
        var b = e.BranchId != null ? (await db.BranchesAsync(ct)).FirstOrDefault(x => x.BranchId == e.BranchId) : null;
        var d = e.DepartmentId != null ? (await db.DepartmentsAsync(ct)).FirstOrDefault(x => x.DepartmentId == e.DepartmentId) : null;
        return new { epf_no = e.EpfNo, employee_name = e.EmployeeName, email = e.Email, mobile_no = e.MobileNo, branch_id = e.BranchId, branch = b?.BranchName,
            department_id = e.DepartmentId, department = d?.DepartmentName, employee_status = e.EmployeeStatus };
    }

    public async Task<object> AddAsync(string epf, List<string>? roles, ClaimsPrincipal user, CancellationToken ct = default, string? branchId = null, string? deptId = null)
    {
        RequireAdmin(user);
        roles = (roles ?? new()).Distinct().ToList();
        if (roles.Count == 0) throw new ApiException(400, "Choose at least one role.", "NO_ROLES");
        if (roles.Any(r => !Permissions.AllRoles.Contains(r))) throw new ApiException(400, "Unknown role");
        if (roles.Contains(Permissions.SuperAdmin) && !user.IsSuperAdmin()) throw new ApiException(403, "Only a Super Administrator can add a Super Administrator");
        var e = await sync.ChooseAsync(Epf(epf), branchId, deptId, user, ct);   // verified lookup (cached) + automatic or chosen organisation
        if ((await db.AdminUsersAsync(ct)).Any(a => string.Equals(a.EpfNo, e.EpfNo, StringComparison.OrdinalIgnoreCase) && a.IsActive))
            throw new ApiException(409, "This employee already has administrator access.", "ALREADY_ADMIN");
        await sync.SaveChosenAsync(e, user, db, ct);
        var result = await records.SaveRolesAsync(e.EpfNo, roles, true, user);
        log.LogInformation("Administrator access granted to an employee by {Admin}: {Roles}", user.EpfNo(), string.Join(", ", roles));
        return result;
    }
}
