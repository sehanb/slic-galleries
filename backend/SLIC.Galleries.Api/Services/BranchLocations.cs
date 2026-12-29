using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Services;

/// <summary>Branch map positions (GALLERY_REGION_BRANCH.location = [latitude, longitude]).
/// A branch without a position (a new branch from the corporate directory, or one never located) takes the centre of the
/// positions already held by the other branches of its region, so it appears on the map near its region. A stored
/// position is never overwritten — correct it in the data when the exact location is known.</summary>
public static class BranchLocations
{
    /// <summary>Inside Sri Lanka (the map's bounds).</summary>
    public static bool Valid(List<double>? l) => l is { Count: 2 } && l[0] is >= 5.8 and <= 10 && l[1] is >= 79.4 and <= 82;

    /// <summary>The average position of the located branches in the same region; null when the region has none (or no region).</summary>
    public static List<double>? Estimate(RegionBranch b, IEnumerable<RegionBranch> all)
    {
        if (string.IsNullOrWhiteSpace(b.RegionName)) return null;
        var near = all.Where(o => o.BranchId != b.BranchId && Valid(o.Location) && string.Equals(o.RegionName, b.RegionName, StringComparison.OrdinalIgnoreCase)).ToList();
        if (near.Count == 0) return null;
        return new List<double> { Math.Round(near.Average(o => o.Location![0]), 6), Math.Round(near.Average(o => o.Location![1]), 6) };
    }

    /// <summary>Gives every active branch without a position its region's estimate; returns the rows changed (caller saves them).</summary>
    public static List<RegionBranch> FillMissing(List<RegionBranch> all, string now)
    {
        var changed = new List<RegionBranch>();
        foreach (var b in all.Where(x => x.IsActive && !Valid(x.Location)))
        {
            var e = Estimate(b, all);
            if (e == null) continue;
            b.Location = e; b.UpdatedAt = now; changed.Add(b);
        }
        return changed;
    }
}
