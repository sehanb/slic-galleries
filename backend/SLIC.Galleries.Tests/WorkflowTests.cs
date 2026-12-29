using System.Security.Claims;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using SLIC.Galleries.Api.Configuration;
using SLIC.Galleries.Api.Data.Json;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;
using SLIC.Galleries.Api.Services;

namespace SLIC.Galleries.Tests;

/// <summary>Business rules of the services, run against a copy of the real data.</summary>
public class WorkflowTests : IDisposable
{
    private readonly TestData _t = new();
    private readonly JsonGalleryData _db;
    private readonly ImageStorage _images;
    private readonly OrganisationService _org;

    public WorkflowTests()
    {
        _db = new JsonGalleryData(_t.DataDir, NullLogger<JsonGalleryData>.Instance);
        _images = new ImageStorage(Options.Create(new ImageStorageOptions { RootDirectory = _t.ImagesDir }), new Env(_t.Root), NullLogger<ImageStorage>.Instance);
        _org = new OrganisationService(_db);
    }

    private static ClaimsPrincipal User(string epf, params string[] roles) =>
        new(new ClaimsIdentity(new[] { new Claim(UserClaims.Epf, epf), new Claim(UserClaims.Name, epf) }.Concat(roles.Select(r => new Claim(UserClaims.Role, r))), "test", UserClaims.Name, UserClaims.Role));

    [Fact]
    public async Task OrganisationHas143BranchesIn16RegionsPlusHeadOffice()
    {
        var regions = await _org.RegionsAsync();
        Assert.Equal(16, regions.Count);
        Assert.Equal(143, regions.Sum(r => r.Branches));
        var branches = await _org.BranchesAsync();
        Assert.Equal("Head Office", branches[0].BranchName);
        Assert.DoesNotContain(branches, b => b.BranchName.Contains("Miscellaneous"));
        Assert.All(await _org.BranchesAsync(region: "Southern 1"), b => Assert.Equal("Southern 1", b.RegionName));
    }

    [Fact]
    public async Task RegionEligibilityUsesTheEmployeesBranch()
    {
        var subs = new SubmissionService(_db, _images, _org);
        var r = (GalleryRecord)(await _db.RecordAsync(SubmissionKind.Event, "xmas"))!;
        r.ParticipationSettingsJson = new JsonObject { ["aud"] = "regions", ["regions"] = new JsonArray("Southern 1") };   // by region name (Galle)
        var galle = await subs.EmployeeAsync("SAMPLE-T01");      // Galle → Southern 1
        var jaffna = await subs.EmployeeAsync("SAMPLE-T04");     // Jaffna → Northern
        Assert.True((await subs.EligibleAsync(r, galle)).ok);
        Assert.False((await subs.EligibleAsync(r, jaffna)).ok);
    }

    [Fact]
    public async Task AllReviewersModeNeedsEveryAssignedReviewerAndRejectingAWinnerRemovesTheAward()
    {
        var c = (Competition)(await _db.RecordAsync(SubmissionKind.Open, "island-lens-2025"))!;
        _t.CopyImages(c.ApprovedFolderPath);
        var winner = c.WinnersJson[0];
        var reviews = new ReviewService(_db, _images);
        var admin = User("SAMPLE-RS", "admin");

        // a winning photograph that is rejected stops being a winner (and keeps its file, now in rejected/)
        var res = await reviews.DecideAsync(new(SubmissionKind.Open, c.Id, winner.SubmissionId, winner.FileName), "REJECT", "Not original", null, admin);
        Assert.Contains("winner_removed = True", res.ToString());
        var after = (Competition)(await _db.RecordAsync(SubmissionKind.Open, c.Id))!;
        Assert.DoesNotContain(after.WinnersJson, w => w.FileName == winner.FileName && w.SubmissionId == winner.SubmissionId);
        Assert.True(File.Exists(_images.Physical(c.RejectedFolderPath + "/" + winner.FileName)));

        // reopen, then require both assigned reviewers
        await reviews.DecideAsync(new(SubmissionKind.Open, c.Id, winner.SubmissionId, winner.FileName), "REOPEN", null, null, admin);
        await _db.WriteAsync(async w =>
        {
            var rec = (await w.RecordAsync(SubmissionKind.Open, c.Id))!;
            rec.ParticipationSettingsJson = new JsonObject { ["reviewers"] = new JsonArray("SAMPLE-DF", "SAMPLE-AB"), ["approval"] = new JsonObject { ["mode"] = "all" } };
            await w.SaveRecordAsync(rec); return 0;
        });
        var t = new ReviewService.Target(SubmissionKind.Open, c.Id, winner.SubmissionId, winner.FileName);
        await Assert.ThrowsAsync<ApiException>(() => reviews.DecideAsync(t, "APPROVE", null, null, User("SAMPLE-TJ", "reviewer")));   // not assigned
        var first = await reviews.DecideAsync(t, "APPROVE", null, null, User("SAMPLE-DF", "reviewer"));
        Assert.Contains("status = pending", first.ToString());
        await Assert.ThrowsAsync<ApiException>(() => reviews.DecideAsync(t, "APPROVE", null, null, User("SAMPLE-DF", "reviewer")));   // twice
        var second = await reviews.DecideAsync(t, "APPROVE", null, null, User("SAMPLE-AB", "reviewer"));
        Assert.Contains("status = approved", second.ToString());
    }

    [Fact]
    public async Task ReviewerCannotPublish()
    {
        var records = new RecordService(_db, _images);
        var ex = await Assert.ThrowsAsync<ApiException>(() => records.PublishAsync(SubmissionKind.Event, "xmas", false, User("SAMPLE-DF", "reviewer")));
        Assert.Equal(403, ex.Status);
    }

    [Fact]
    public async Task RoleEditingIsAdminOnlyAndCannotRemoveTheLastAdministratorOrSelfGrant()
    {
        var records = new RecordService(_db, _images);
        var admin = User("SAMPLE-RS", "admin");
        // a manager cannot change roles, nobody can change their own
        Assert.Equal(403, (await Assert.ThrowsAsync<ApiException>(() => records.SaveRolesAsync("SAMPLE-DF", new() { "admin" }, true, User("SAMPLE-KP", "manager")))).Status);
        Assert.Equal(403, (await Assert.ThrowsAsync<ApiException>(() => records.SaveRolesAsync("SAMPLE-RS", new() { "reviewer" }, true, admin))).Status);
        Assert.Equal(400, (await Assert.ThrowsAsync<ApiException>(() => records.SaveRolesAsync("SAMPLE-DF", new() { "superuser" }, true, admin))).Status);
        // grant, then the other admin may not remove the only other admin's role when it is the last one
        await records.SaveRolesAsync("SAMPLE-DF", new() { "reviewer", "publisher" }, true, admin);
        Assert.Contains("publisher", (await _db.AdminUsersAsync()).First(a => a.EpfNo == "SAMPLE-DF").Roles());
        await records.SaveRolesAsync("SAMPLE-KP", new() { "admin" }, true, admin);                       // a second admin
        var kp = User("SAMPLE-KP", "admin"); var super_ = User("SAMPLE-RS", "super_admin", "admin");
        // only a Super Administrator may grant super_admin or change a Super Administrator (SAMPLE-RS is one)
        Assert.Equal(403, (await Assert.ThrowsAsync<ApiException>(() => records.SaveRolesAsync("SAMPLE-DF", new() { "super_admin" }, true, kp))).Status);
        Assert.Equal(403, (await Assert.ThrowsAsync<ApiException>(() => records.SaveRolesAsync("SAMPLE-RS", new() { "manager" }, true, kp))).Status);
        await records.SaveRolesAsync("SAMPLE-DF", new() { "super_admin" }, true, super_);
        Assert.Equal("super_admin", (await _db.AdminUsersAsync()).First(a => a.EpfNo == "SAMPLE-DF").Role);
        // last-administrator rule counts super admins: remove RS and KP, DF remains; DF cannot then be removed
        await records.SaveRolesAsync("SAMPLE-RS", new() { "manager" }, true, User("SAMPLE-DF", "super_admin", "admin"));
        await records.SaveRolesAsync("SAMPLE-KP", new(), false, User("SAMPLE-DF", "super_admin", "admin"));
        foreach (var other in (await _db.AdminUsersAsync()).Where(x => x.IsActive && x.EpfNo is not ("SAMPLE-DF" or "SAMPLE-RS" or "SAMPLE-KP")).Select(x => x.EpfNo).ToList())
            await records.SaveRolesAsync(other, new(), false, User("SAMPLE-DF", "super_admin", "admin"));   // any other administrators in the data
        var ex = await Assert.ThrowsAsync<ApiException>(() => records.SaveRolesAsync("SAMPLE-DF", new(), false, User("SAMPLE-T01", "super_admin", "admin")));
        Assert.Equal(409, ex.Status);                                                                        // DF is the last active admin
    }

    public void Dispose() => _t.Dispose();

    private sealed class Env(string root) : IWebHostEnvironment
    {
        public string ContentRootPath { get; set; } = root;
        public string WebRootPath { get; set; } = root;
        public IFileProvider WebRootFileProvider { get; set; } = new NullFileProvider();
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
        public string ApplicationName { get; set; } = "tests";
        public string EnvironmentName { get; set; } = "Testing";
    }
}
