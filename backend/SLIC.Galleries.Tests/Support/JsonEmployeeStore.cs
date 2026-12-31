using Microsoft.Extensions.Logging;
using SLIC.Galleries.Api.Data;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Tests;

public sealed class JsonEmployeeStore(IGalleryData db) : IEmployeeStore
{
    public Task<IReadOnlyList<Department>> DepartmentsAsync(CancellationToken ct = default) => db.DepartmentsAsync(ct);
    public Task<IReadOnlyList<RegionBranch>> BranchesAsync(CancellationToken ct = default) => db.BranchesAsync(ct);
    public async Task<Employee?> EmployeeAsync(string epfNo, CancellationToken ct = default) => (await db.EmployeesAsync(ct)).FirstOrDefault(e => string.Equals(e.EpfNo, epfNo, StringComparison.OrdinalIgnoreCase));

    public async Task<string?> SettingAsync(string key, CancellationToken ct = default) =>
        (await db.SettingsAsync(ct)).FirstOrDefault(s => s.SettingKey == key)?.SettingValue;

    public Task UpsertActiveEmployeeAsync(Employee e, CancellationToken ct = default) => db.WriteAsync(async w =>
    {
        var row = await w.EmployeeAsync(e.EpfNo) ?? new Employee { EpfNo = e.EpfNo };
        row.EmployeeName = e.EmployeeName; row.Email = e.Email; row.MobileNo = e.MobileNo;
        row.BranchId = e.BranchId; row.DepartmentId = e.DepartmentId; row.EmployeeStatus = "ACTIVE"; row.SourceCostCenter = e.SourceCostCenter; row.ManualOrgMapping = e.ManualOrgMapping;
        await w.SaveEmployeeAsync(row);
        return true;
    }, ct);

    public Task UpsertActiveEmployeesAsync(IReadOnlyList<Employee> list, CancellationToken ct = default) => db.WriteAsync(async w =>
    {
        foreach (var e in list)
        {
            var row = await w.EmployeeAsync(e.EpfNo) ?? new Employee { EpfNo = e.EpfNo };
            row.EmployeeName = e.EmployeeName; row.Email = e.Email; row.MobileNo = e.MobileNo; row.BranchId = e.BranchId; row.DepartmentId = e.DepartmentId; row.EmployeeStatus = "ACTIVE"; row.SourceCostCenter = e.SourceCostCenter; row.ManualOrgMapping = e.ManualOrgMapping;
            await w.SaveEmployeeAsync(row);
        }
        return true;
    }, ct);

    public Task MarkInactiveAsync(string epfNo, CancellationToken ct = default) => db.WriteAsync(async w =>
    {
        if (await w.EmployeeAsync(epfNo) is { EmployeeStatus: not "INACTIVE" } row) { row.EmployeeStatus = "INACTIVE"; await w.SaveEmployeeAsync(row); }
        return true;
    }, ct);
}
