using System.Security.Claims;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using SLIC.Galleries.Api.Configuration;
using SLIC.Galleries.Api.Data.Oracle;
using SLIC.Galleries.Api.Models;
using SLIC.Galleries.Api.Services;

namespace SLIC.Galleries.Tests;

public sealed class ManagerAssignmentsTests
{
    [Theory]
    [InlineData("RM-Eastern", "EASTERN 1")]
    [InlineData("RM – Western 04", "WESTERN 4")]
    [InlineData("RM-  Southern 02 ", "SOUTHERN 2")]
    [InlineData("North Central", "NORTH CENTRAL")]
    public void RegionDesignationsAreNormalized(string source, string expected) =>
        Assert.Equal(expected, ManagerAssignments.Region(source));

    [Fact]
    public async Task SyncKeepsVacanciesAndApprovedManagersWhileUpdatingBranchDetails()
    {
        using var fixture = new TestData();
        var db = new JsonGalleryData(fixture.DataDir, NullLogger<JsonGalleryData>.Instance);
        var directory = await db.BranchesAsync();
        var first = directory.Single(b => b.BranchCode == "172");
        var second = directory.Single(b => b.BranchCode == "86");
        var approved = new ManagerAssignments
        {
            BranchManagers = new() { ["172"] = null, ["86"] = "DEV-UNREGISTERED" },
            RegionalManagers = new() { ["CENTRAL"] = "SAMPLE-RS" },
            EmployeeFailures = new() { ["DEV-UNREGISTERED"] = new("branch_mismatch", "Needs cost centre review") }
        };
        await db.WriteAsync(async w =>
        {
            await w.SaveSettingAsync(new GallerySetting { SettingKey = ManagerAssignments.SettingKey, SettingValue = JsonSerializer.Serialize(approved) });
            return 0;
        });
        var sample = Path.Combine(fixture.Root, "source.json");
        await File.WriteAllTextAsync(sample, """
            [
              {"BRANCH_CODE":"172","BRANCH_NAME":"Updated branch name","REGION":"Central","BRANCH_MANAGER":"99921","REGIONAL_MANAGER":"99922"},
              {"BRANCH_CODE":"172","BRANCH_NAME":"Updated branch name","REGION":"Central","BRANCH_MANAGER":"99923","REGIONAL_MANAGER":"99922"},
              {"BRANCH_CODE":"86","BRANCH_NAME":"Second branch","REGION":"Central","BRANCH_MANAGER":"99923","REGIONAL_MANAGER":"99922"}
            ]
            """);
        var cfg = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["BranchDirectory:SampleFile"] = sample }).Build();
        var env = Host.CreateApplicationBuilder(new HostApplicationBuilderSettings { DisableDefaults = true, EnvironmentName = Environments.Development }).Environment;
        var source = new OracleBranchDirectory(null!, cfg, env, NullLogger<OracleBranchDirectory>.Instance);
        var service = new BranchSyncService(db, source, null!, null!, Options.Create(new EmployeeAuthOptions()), NullLogger<BranchSyncService>.Instance);
        var summary = JsonSerializer.SerializeToNode(await service.SyncAsync(new ClaimsPrincipal(), auto: false))!;
        Assert.Equal(3, summary["manager_assignment_conflicts"]!.AsArray().Count);
        Assert.Empty(summary["conflicts"]!.AsArray());
        var updated = await db.BranchesAsync();
        Assert.Equal(directory.Count, updated.Count);
        var vacant = updated.Single(b => b.BranchId == first.BranchId);
        Assert.Equal("Updated branch name", vacant.BranchName);
        Assert.Null(vacant.BranchManager);
        Assert.Equal("SAMPLE-RS", vacant.RegionalManager);
        Assert.Equal("DEV-UNREGISTERED", updated.Single(b => b.BranchId == second.BranchId).BranchManager);
        var managers = JsonSerializer.SerializeToNode(await service.ManagersAsync("brms"))!["managers"]!.AsArray();
        Assert.Single(managers.Where(m => m!["epf_no"]!.ToString() == "SAMPLE-RS"));
        var failed = managers.Single(m => m!["epf_no"]!.ToString() == "DEV-UNREGISTERED")!;
        Assert.Equal("branch_mismatch", failed["status"]!.ToString());
        Assert.True(failed["retryable"]!.GetValue<bool>());
    }
}
