using Oracle.ManagedDataAccess.Client;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Data.Oracle;

/* Employee sign-in synchronization on Oracle: parameterized SQL over the existing GALLERY_ tables (never created, altered or
   dropped here). A missing table is reported as a configuration error. */
public sealed class OracleEmployeeStore(OracleConnectionFactory factory, ILogger<OracleEmployeeStore> log) : IEmployeeStore
{
    private async Task<T> Run<T>(Func<OracleConnection, Task<T>> work, CancellationToken ct)
    {
        await using var c = await factory.OpenAsync(ct);
        try { return await work(c); }
        catch (OracleException e) when (e.Number == 942)
        {
            log.LogError("A required GALLERY_ table is missing in the {Connection} schema", factory.Name);
            throw new ApiException(503, "The gallery database is not set up correctly. Please contact ICT.", "DATABASE_UNAVAILABLE");
        }
        catch (OracleException e)
        {
            log.LogError("Oracle error {Number} during employee synchronization", e.Number);
            throw new ApiException(503, "The database is temporarily unavailable. Please try again later.", "DATABASE_UNAVAILABLE");
        }
    }

    private static OracleCommand Cmd(OracleConnection c, string sql, params (string name, object? value)[] p)
    {
        var cmd = new OracleCommand(sql, c) { BindByName = true };
        foreach (var (n, v) in p) cmd.Parameters.Add(n, v ?? DBNull.Value);
        return cmd;
    }
    private static string? Str(OracleDataReader r, int i) => r.IsDBNull(i) ? null : r.GetValue(i).ToString();

    public Task<IReadOnlyList<Department>> DepartmentsAsync(CancellationToken ct = default) => Run<IReadOnlyList<Department>>(async c =>
    {
        await using var cmd = Cmd(c, "SELECT department_id, department_name, is_active FROM GALLERY_DEPARTMENTS");
        await using var r = await cmd.ExecuteReaderAsync(ct);
        var list = new List<Department>();
        while (await r.ReadAsync(ct)) list.Add(new Department { DepartmentId = Str(r, 0)!, DepartmentName = Str(r, 1) ?? "", IsActive = Str(r, 2) == "1" });
        return list;
    }, ct);

    public Task<IReadOnlyList<RegionBranch>> BranchesAsync(CancellationToken ct = default) => Run<IReadOnlyList<RegionBranch>>(async c =>
    {
        await using var cmd = Cmd(c, "SELECT branch_id, branch_code, branch_name, region_name, is_active, branch_manager, regional_manager FROM GALLERY_REGION_BRANCH");
        await using var r = await cmd.ExecuteReaderAsync(ct);
        var list = new List<RegionBranch>();
        while (await r.ReadAsync(ct)) list.Add(new RegionBranch { BranchId = Str(r, 0)!, BranchCode = Str(r, 1), BranchName = Str(r, 2) ?? "", RegionName = Str(r, 3), IsActive = Str(r, 4) == "1", BranchManager = Str(r, 5), RegionalManager = Str(r, 6) });
        return list;
    }, ct);

    public Task<Employee?> EmployeeAsync(string epfNo, CancellationToken ct = default) => Run(async c =>
    {
        await using var cmd = Cmd(c, "SELECT epf_no, employee_name, branch_id, department_id, employee_status, source_cost_center, manual_org_mapping FROM GALLERY_EMPLOYEES WHERE epf_no = :epf", ("epf", epfNo));
        await using var r = await cmd.ExecuteReaderAsync(ct);
        return await r.ReadAsync(ct) ? new Employee { EpfNo = Str(r, 0)!, EmployeeName = Str(r, 1) ?? "", BranchId = Str(r, 2), DepartmentId = Str(r, 3), EmployeeStatus = Str(r, 4), SourceCostCenter = Str(r, 5), ManualOrgMapping = Str(r, 6) == "1" } : null;
    }, ct);

    public Task<string?> SettingAsync(string key, CancellationToken ct = default) => Run(async c =>
    {
        await using var cmd = Cmd(c, "SELECT setting_value FROM GALLERY_SETTINGS WHERE setting_key = :k", ("k", key));
        return (await cmd.ExecuteScalarAsync(ct)) is { } v and not DBNull ? v.ToString() : null;
    }, ct);

    private const string Merge = """
        MERGE INTO GALLERY_EMPLOYEES t USING (SELECT :epf AS epf_no FROM dual) s ON (t.epf_no = s.epf_no)
        WHEN MATCHED THEN UPDATE SET t.employee_name = :name, t.email = :email, t.mobile_no = :mobile,
             t.branch_id = :branch, t.department_id = :dept, t.employee_status = 'ACTIVE', t.source_cost_center = :scc, t.manual_org_mapping = :manual
        WHEN NOT MATCHED THEN INSERT (epf_no, employee_name, email, mobile_no, branch_id, department_id, employee_status, total_uploaded_photos, source_cost_center, manual_org_mapping)
             VALUES (:epf, :name, :email, :mobile, :branch, :dept, 'ACTIVE', 0, :scc, :manual)
        """;

    public Task UpsertActiveEmployeeAsync(Employee e, CancellationToken ct = default) => Run(async c =>
    {
        for (var attempt = 0; ; attempt++)
        {
            await using var cmd = Cmd(c, Merge, ("epf", e.EpfNo), ("name", e.EmployeeName), ("email", e.Email), ("mobile", e.MobileNo), ("branch", e.BranchId), ("dept", e.DepartmentId), ("scc", e.SourceCostCenter), ("manual", e.ManualOrgMapping ? 1 : 0));
            try { await cmd.ExecuteNonQueryAsync(ct); return true; }
            catch (OracleException x) when (x.Number == 1 && attempt == 0) { }   // two simultaneous first sign-ins: the second MERGE updates
        }
    }, ct);

    public async Task UpsertActiveEmployeesAsync(IReadOnlyList<Employee> list, CancellationToken ct = default)
    {
        foreach (var e in list) await UpsertActiveEmployeeAsync(e, ct);
    }

    public Task MarkInactiveAsync(string epfNo, CancellationToken ct = default) => Run(async c =>
    {
        await using var cmd = Cmd(c, "UPDATE GALLERY_EMPLOYEES SET employee_status = 'INACTIVE' WHERE epf_no = :epf", ("epf", epfNo));
        return await cmd.ExecuteNonQueryAsync(ct);
    }, ct);
}
