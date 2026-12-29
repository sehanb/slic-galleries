using SLIC.Galleries.Api.Models;
using SLIC.Galleries.Api.Services;
using Xunit;

namespace SLIC.Galleries.Tests;

/// <summary>GALLERY_REGION_BRANCH.location: stored positions are kept; a branch without one takes its region's centre.</summary>
public class BranchLocationTests
{
    private static RegionBranch B(string id, string? region, params double[] loc) =>
        new() { BranchId = id, BranchName = id, RegionName = region, Location = loc.Length == 2 ? loc.ToList() : null };

    [Fact]
    public void NewBranchGetsTheCentreOfItsRegion()
    {
        var all = new List<RegionBranch> { B("A", "Central", 7.2, 80.6), B("B", "Central", 7.4, 80.8), B("C", "Southern", 6.0, 80.2), B("NEW", "Central") };
        var changed = BranchLocations.FillMissing(all, "now");
        Assert.Single(changed);
        Assert.Equal(new List<double> { 7.3, 80.7 }, all.Single(b => b.BranchId == "NEW").Location);
    }

    [Fact]
    public void StoredPositionsAreNeverOverwritten()
    {
        var all = new List<RegionBranch> { B("A", "Central", 7.2, 80.6), B("B", "Central", 7.9, 80.9) };
        Assert.Empty(BranchLocations.FillMissing(all, "now"));
        Assert.Equal(new List<double> { 7.2, 80.6 }, all[0].Location);
    }

    [Fact]
    public void NoEstimateWithoutLocatedRegionNeighboursOrRegion()
    {
        var all = new List<RegionBranch> { B("A", "Central", 7.2, 80.6), B("X", "Eastern"), B("HO", null) };
        Assert.Empty(BranchLocations.FillMissing(all, "now"));
        Assert.Null(all[1].Location); Assert.Null(all[2].Location);
    }

    [Fact]
    public void PositionsOutsideSriLankaAreInvalidAndReplaced()
    {
        Assert.False(BranchLocations.Valid(new List<double> { 0, 0 }));
        var all = new List<RegionBranch> { B("A", "Central", 7.2, 80.6), B("BAD", "Central", 51.5, -0.1) };
        BranchLocations.FillMissing(all, "now");
        Assert.Equal(new List<double> { 7.2, 80.6 }, all[1].Location);
    }
}
