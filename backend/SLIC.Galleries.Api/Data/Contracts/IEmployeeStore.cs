using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Data.Contracts;

/// <summary>What employee sign-in synchronization needs from GALLERY_EMPLOYEES, GALLERY_DEPARTMENTS, GALLERY_REGION_BRANCH and
/// GALLERY_SETTINGS. Implemented for the JSON store (Data/Json) and Oracle (Data/Oracle).</summary>
public interface IEmployeeStore
{
    Task<IReadOnlyList<Department>> DepartmentsAsync(CancellationToken ct = default);
    Task<IReadOnlyList<RegionBranch>> BranchesAsync(CancellationToken ct = default);
    Task<string?> SettingAsync(string key, CancellationToken ct = default);
    Task<Employee?> EmployeeAsync(string epfNo, CancellationToken ct = default);

    /// <summary>Insert or update by epf_no: name, e-mail, mobile, branch, department, status ACTIVE. Upload totals and last sign-in are kept.</summary>
    Task UpsertActiveEmployeeAsync(Employee e, CancellationToken ct = default);

    /// <summary>The same for many employees in ONE write (manager registration).</summary>
    Task UpsertActiveEmployeesAsync(IReadOnlyList<Employee> list, CancellationToken ct = default);

    /// <summary>Sets an existing employee INACTIVE (nothing else changes; no row is created).</summary>
    Task MarkInactiveAsync(string epfNo, CancellationToken ct = default);
}
