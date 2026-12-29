using System.Security.Claims;
using System.Text.Json.Nodes;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Services;

/* Settings → Departments (System / Super Administrators): GALLERY_DEPARTMENTS add / edit / activate. The department code is
   department_id (VARCHAR2(10), e.g. DP053 or ICT) and never changes; nothing is deleted. Employee counts in one pass. */
public sealed class DepartmentService(IGalleryData db)
{
    public sealed record Input(string? DepartmentId, string? DepartmentName, bool? IsActive);
    private static string Clean(string? s) => System.Text.RegularExpressions.Regex.Replace(s ?? "", "\\s+", " ").Trim();

    public async Task<object> ListAsync(ClaimsPrincipal user)
    {
        Permissions.Require(user, "settings");
        var counts = (await db.EmployeesAsync()).Where(e => e.DepartmentId != null).GroupBy(e => e.DepartmentId!).ToDictionary(g => g.Key, g => g.Count());
        var rows = (await db.DepartmentsAsync()).OrderBy(d => d.DepartmentId).Select(d => new { d.DepartmentId, d.DepartmentName, d.IsActive, employees = counts.GetValueOrDefault(d.DepartmentId) }).ToList();
        var next = "DP" + ((await db.DepartmentsAsync()).Select(d => int.TryParse(d.DepartmentId.Replace("DP", ""), out var n) ? n : 0).DefaultIfEmpty(0).Max() + 1).ToString("000");
        return new { total = rows.Count, active = rows.Count(r => r.IsActive), next_id = next, departments = rows };
    }

    public async Task<object> SaveAsync(string? id, Input r, ClaimsPrincipal user)
    {
        Permissions.Require(user, "settings");
        var name = Clean(r.DepartmentName);
        if (name.Length == 0) throw new ApiException(400, "Enter the department name");
        if (name.Length > 120) throw new ApiException(400, "The department name is too long");
        return await db.WriteAsync(async w =>
        {
            var all = await w.DepartmentsAsync();
            Department row; JsonObject changes; string action;
            if (id == null)
            {
                var code = Clean(r.DepartmentId).ToUpperInvariant();
                if (!System.Text.RegularExpressions.Regex.IsMatch(code, "^[A-Z0-9][A-Z0-9_-]{1,9}$")) throw new ApiException(400, "The department code must be 2–10 letters, digits, - or _");
                if (all.Any(d => string.Equals(d.DepartmentId, code, StringComparison.OrdinalIgnoreCase))) throw new ApiException(409, "This department code is already used");
                if (all.Any(d => EmployeeSyncService.Norm(d.DepartmentName) == EmployeeSyncService.Norm(name))) throw new ApiException(409, "A department with this name already exists");
                row = new Department { DepartmentId = code, DepartmentName = name, IsActive = r.IsActive ?? true };
                changes = new JsonObject { ["department_id"] = code, ["department_name"] = name }; action = "CREATE_DEPARTMENT";
            }
            else
            {
                var cur = all.FirstOrDefault(d => d.DepartmentId == id) ?? throw new ApiException(404, "Department not found");
                if (all.Any(d => d.DepartmentId != id && EmployeeSyncService.Norm(d.DepartmentName) == EmployeeSyncService.Norm(name))) throw new ApiException(409, "A department with this name already exists");
                changes = new JsonObject();
                if (cur.DepartmentName != name) changes["department_name"] = AuditService.Change(cur.DepartmentName, name);
                if (r.IsActive is bool a && a != cur.IsActive) changes["is_active"] = AuditService.Change(cur.IsActive, a);
                if (changes.Count == 0) return (object)cur;
                row = new Department { DepartmentId = cur.DepartmentId, DepartmentName = name, IsActive = r.IsActive ?? cur.IsActive };
                action = "UPDATE_DEPARTMENT";
            }
            await w.SaveDepartmentAsync(row);
            await w.AddAuditAsync(AuditService.Entry(user, AuditModules.Settings, action, row.DepartmentId, (action == "CREATE_DEPARTMENT" ? "Created" : "Updated") + $" department \"{row.DepartmentName}\"", changes));
            return row;
        });
    }
}
