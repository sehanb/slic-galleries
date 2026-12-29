using System.Security.Claims;
using SLIC.Galleries.Api.Helpers;

namespace SLIC.Galleries.Api.Services;

/* Administration roles (GALLERY_ADMIN_USERS.permissions_json.roles) and what each may do — the rules the admin screens show,
   enforced here on every request. A System Administrator (admin) may do everything; a Super Administrator (super_admin) is a
   System Administrator who also manages API settings and other super administrators (signed-in super admins also carry
   the admin role, so every admin rule applies to them). */
public static class Permissions
{
    public const string SuperAdmin = "super_admin", Admin = "admin", Manager = "manager", Reviewer = "reviewer", Publisher = "publisher";
    public static readonly string[] AllRoles = { SuperAdmin, Admin, Manager, Reviewer, Publisher };
    public static bool IsSuperAdmin(this ClaimsPrincipal u) => u.Roles().Contains(SuperAdmin);

    private static readonly Dictionary<string, string[]> Rules = new()
    {
        ["create"] = new[] { Manager }, ["edit"] = new[] { Manager }, ["upload"] = new[] { Manager },
        ["review"] = new[] { Manager, Reviewer }, ["judge"] = new[] { Manager, Reviewer },
        ["publish"] = new[] { Publisher }, ["homepage"] = new[] { Publisher }, ["settings"] = Array.Empty<string>()
    };

    public static bool Can(IEnumerable<string> roles, string action)
    {
        var r = roles as ICollection<string> ?? roles.ToList();
        return r.Contains(Admin) || r.Contains(SuperAdmin) || (Rules.TryGetValue(action, out var allowed) && allowed.Any(r.Contains));
    }

    public static void Require(ClaimsPrincipal user, string action)
    {
        if (!Can(user.Roles(), action)) throw new ApiException(403, "You do not have permission for this action");
    }
}

/// <summary>The signed-in person, from the session cookie (see AuthService).</summary>
public static class UserClaims
{
    public const string Epf = "epf", Portal = "portal", Name = ClaimTypes.Name, Role = ClaimTypes.Role, Branch = "branch_id", Department = "department_id";
    public static string? EpfNo(this ClaimsPrincipal u) => u.FindFirstValue(Epf);
    public static string DisplayName(this ClaimsPrincipal u) => u.FindFirstValue(Name) ?? "";
    public static IReadOnlyList<string> Roles(this ClaimsPrincipal u) => u.FindAll(Role).Select(c => c.Value).ToList();
}
