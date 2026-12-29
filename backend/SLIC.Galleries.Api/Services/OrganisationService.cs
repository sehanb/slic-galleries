using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Services;

/* Regions and branches from GALLERY_REGION_BRANCH (the single organisational master data source).
   Official branches = active rows with a region (143 in 16 operational regions). Head Office is a common branch: active, no
   region, selectable, outside the official totals. Inactive rows only keep old references resolving. */
public sealed class OrganisationService(IGalleryData db)
{
    // a region is identified by its name (GALLERY_REGION_BRANCH.region_name); region_id in responses carries that name
    public sealed record BranchDto(string BranchId, string? BranchCode, string BranchName, string? RegionId, string? RegionName, bool Common, List<double>? Location);
    public sealed record RegionDto(string RegionId, string RegionName, int Branches);

    private static BranchDto Dto(RegionBranch b) => new(b.BranchId, b.BranchCode, b.BranchName, b.RegionName, b.RegionName, string.IsNullOrEmpty(b.RegionName), BranchLocations.Valid(b.Location) ? b.Location : null);

    /// <summary>Selectable branches: common branches first, then the official branches A–Z. Optional region filter and search.</summary>
    public async Task<List<BranchDto>> BranchesAsync(string? region = null, string? q = null)
    {
        var rows = (await db.BranchesAsync()).Where(b => b.IsActive);
        if (!string.IsNullOrWhiteSpace(region)) rows = rows.Where(b => string.Equals(b.RegionName, region.Trim(), StringComparison.OrdinalIgnoreCase));
        if (!string.IsNullOrWhiteSpace(q)) rows = rows.Where(b => b.BranchName.Contains(q.Trim(), StringComparison.OrdinalIgnoreCase) || (b.BranchCode ?? "").Contains(q.Trim()));
        return rows.OrderBy(b => string.IsNullOrEmpty(b.RegionName) ? 0 : 1).ThenBy(b => b.BranchName, StringComparer.OrdinalIgnoreCase).Select(Dto).ToList();
    }

    public async Task<List<RegionDto>> RegionsAsync() =>
        (await db.BranchesAsync()).Where(b => b.IsActive && !string.IsNullOrEmpty(b.RegionName))
            .GroupBy(b => b.RegionName!).OrderBy(g => g.Key, StringComparer.OrdinalIgnoreCase)
            .Select(g => new RegionDto(g.Key, g.Key, g.Count())).ToList();

    public async Task<RegionBranch?> BranchAsync(string? branchId) => branchId == null ? null : (await db.BranchesAsync()).FirstOrDefault(b => b.BranchId == branchId);

    public async Task<object> TotalsAsync()
    {
        var official = (await db.BranchesAsync()).Where(b => b.IsActive && !string.IsNullOrEmpty(b.RegionName)).ToList();
        return new { branches = official.Count, regions = official.Select(b => b.RegionName).Distinct().Count() };
    }

    /// <summary>branch_ids of a region (for filtering submissions by region).</summary>
    public async Task<HashSet<string>> BranchIdsOfRegionAsync(string region) =>
        (await db.BranchesAsync()).Where(b => string.Equals(b.RegionName, region, StringComparison.OrdinalIgnoreCase)).Select(b => b.BranchId).ToHashSet();
}
