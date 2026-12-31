using System.Security.Claims;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using SLIC.Galleries.Api.Configuration;
using SLIC.Galleries.Api.Data;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;
using SLIC.Galleries.Api.Services;

namespace SLIC.Galleries.Tests;

/// <summary>Administrative uploads by branch / department, open-competition participants sharing one verified mobile, and the
/// default / explicit submission limits — run against a copy of the real data.</summary>
public class UploadRulesTests : IDisposable
{
    private readonly TestData _t = new();
    private readonly JsonGalleryData _db;
    private readonly ImageStorage _images;
    private readonly SubmissionService _subs;
    private readonly byte[] _jpeg;

    public UploadRulesTests()
    {
        _db = new JsonGalleryData(_t.DataDir, NullLogger<JsonGalleryData>.Instance);
        _images = new ImageStorage(Options.Create(new ImageStorageOptions { RootDirectory = _t.ImagesDir }), new Env(_t.Root), NullLogger<ImageStorage>.Instance);
        _subs = new SubmissionService(_db, _images, new OrganisationService(_db));
        var dir = Path.Combine(TestData.RepoRoot, "tests", "fixtures", "images", "events", "family-day-2026", "approved");
        _jpeg = File.ReadAllBytes(Directory.GetFiles(dir, "*.jpg").First(f => !f.EndsWith("-t.jpg")));
    }

    private SubmissionService.UploadPhoto[] Photos(int n, string? cat = null) =>
        Enumerable.Range(0, n).Select(_ => new SubmissionService.UploadPhoto(new MemoryStream(_jpeg), _jpeg.Length, null, cat, null)).ToArray();
    private Task Set(SubmissionKind k, string id, Action<GalleryRecord> f) => _db.WriteAsync(async w => { var r = (await w.RecordAsync(k, id))!; f(r); await w.SaveRecordAsync(r); return 0; });
    private static string Open = "2020-01-01T00:00", Close = "2099-01-01T00:00";

    [Fact]
    public async Task AdministrativeUploadByBranchAndDepartmentNeedsNoEmployee()
    {
        await Set(SubmissionKind.Event, "xmas", r => { r.ParticipationSettingsJson = new JsonObject { ["scope"] = "branch", ["max"] = 2 }; });
        var admin = new SubmissionService.Submitter(null, AdminOverride: true, UploadedBy: "SAMPLE-RS", BranchId: "BR057", DepartmentId: "DP024");
        await _subs.UploadAsync(SubmissionKind.Event, "xmas", admin, Photos(2), default);
        var row = (await _db.SubmissionsOfAsync(SubmissionKind.Event, "xmas")).Cast<EventSubmission>().Last();
        Assert.Null(row.EpfNo);                                             // no EPF invented, not the administrator's own record
        Assert.Equal("BR057", row.BranchId);
        Assert.Equal("DP024", row.DepartmentId);
        Assert.Equal("SAMPLE-RS", row.UploadedBy);                          // the uploader, once per batch
        Assert.True(row.IsAdminUpload);
        Assert.All(row.PendingImagesJson, i => Assert.Null(i.UploadedBy));
        // the branch limit counts the branch's photographs
        Assert.Equal(409, (await Assert.ThrowsAsync<ApiException>(() => _subs.UploadAsync(SubmissionKind.Event, "xmas", admin, Photos(1), default))).Status);
        // a different branch has its own allowance
        await _subs.UploadAsync(SubmissionKind.Event, "xmas", admin with { BranchId = "BR001" }, Photos(1), default);
        // nothing to attribute to → refused; an unknown branch → refused
        Assert.Equal(400, (await Assert.ThrowsAsync<ApiException>(() => _subs.UploadAsync(SubmissionKind.Event, "xmas", admin with { BranchId = null, DepartmentId = null }, Photos(1), default))).Status);
        Assert.Equal(400, (await Assert.ThrowsAsync<ApiException>(() => _subs.UploadAsync(SubmissionKind.Event, "xmas", admin with { BranchId = "NOPE" }, Photos(1), default))).Status);
        // an employee (not an administrator) cannot pick a branch: their own record decides
        var self = new SubmissionService.Submitter("SAMPLE-DF", BranchId: "BR001");
        await Set(SubmissionKind.Event, "xmas", r => { r.SubmissionStartAt = Open; r.SubmissionEndAt = Close; r.ParticipationSettingsJson = new JsonObject { ["max"] = 5 }; });
        await _subs.UploadAsync(SubmissionKind.Event, "xmas", self with { BranchId = null }, Photos(1), default);
        var mine = (await _db.SubmissionsOfAsync(SubmissionKind.Event, "xmas")).Cast<EventSubmission>().Last();
        Assert.Equal("SAMPLE-DF", mine.EpfNo);
        Assert.False(mine.IsAdminUpload);
        Assert.Equal((await _subs.EmployeeAsync("SAMPLE-DF"))!.BranchId, mine.BranchId);
    }

    [Fact]
    public async Task OneVerifiedMobileCanEnterSeveralChildrenEachWithTheirOwnLimit()
    {
        await Set(SubmissionKind.Open, "road-safety-art-2026", r => { r.SubmissionStartAt = Open; r.SubmissionEndAt = Close; });
        SubmissionService.Submitter Kid(string name, int age) => new(null, name, "+94771234567", null, age);
        await _subs.UploadAsync(SubmissionKind.Open, "road-safety-art-2026", Kid("Child A", 4), Photos(1, "a1"), default);
        await _subs.UploadAsync(SubmissionKind.Open, "road-safety-art-2026", Kid("Child B", 7), Photos(1, "a2"), default);   // same mobile, another child
        // the same child again (different capitals / spaces) is the same participant: the category allows one entry
        var dup = await Assert.ThrowsAsync<ApiException>(() => _subs.UploadAsync(SubmissionKind.Open, "road-safety-art-2026", Kid("  child   a ", 4), Photos(1, "a1"), default));
        Assert.Equal(409, dup.Status);
        // a similar but different name is a different participant
        await _subs.UploadAsync(SubmissionKind.Open, "road-safety-art-2026", Kid("Child Ab", 4), Photos(1, "a1"), default);
        // age categories only accept the participant's own age group
        Assert.Equal(400, (await Assert.ThrowsAsync<ApiException>(() => _subs.UploadAsync(SubmissionKind.Open, "road-safety-art-2026", Kid("Child C", 12), Photos(1, "a1"), default))).Status);
        var a = System.Text.Json.JsonSerializer.Serialize(await _subs.AllowanceAsync((await _db.RecordAsync(SubmissionKind.Open, "road-safety-art-2026"))!, Kid("CHILD A", 4)));
        Assert.Contains("\"used\":1", a);
    }

    [Fact]
    public async Task DefaultLimitsApplyOnlyWhenNoneIsConfiguredAndNothingIsDeleted()
    {
        var ev = (await _db.RecordAsync(SubmissionKind.Event, "xmas"))!;
        ev.ParticipationSettingsJson = new JsonObject();
        Assert.Equal(20, RecordRules.MaxPhotos(ev));                     // events: 20
        ev.ParticipationSettingsJson = new JsonObject { ["max"] = 5 };
        Assert.Equal(5, RecordRules.MaxPhotos(ev));                      // explicit limit kept
        ev.ParticipationSettingsJson = new JsonObject { ["max"] = null };
        Assert.Equal(0, RecordRules.MaxPhotos(ev));                      // explicitly "no limit"
        var comp = (await _db.RecordAsync(SubmissionKind.Open, "womens-day-2026"))!;
        comp.ParticipationSettingsJson = new JsonObject();
        Assert.Equal(1, RecordRules.MaxPhotos(comp));                    // competitions: 1
        // category limits stay as configured
        var rs = (await _db.RecordAsync(SubmissionKind.Open, "island-lens-2025"))!;
        rs.SubmissionSettingsJson["categories"] = new JsonArray(new JsonObject { ["id"] = "l1", ["name"] = "People", ["max"] = 3 });
        Assert.Equal(3, RecordRules.ActiveCategories(rs)[0].Max);

        // a default limit never removes existing submissions: an employee already over 1 keeps them, only new uploads are refused
        await Set(SubmissionKind.Internal, "staff-photography-2026", r => { r.SubmissionStartAt = Open; r.SubmissionEndAt = Close; r.ParticipationSettingsJson = new JsonObject { ["max"] = 3 }; r.SubmissionSettingsJson["upload_mode"] = "general"; });
        await _subs.UploadAsync(SubmissionKind.Internal, "staff-photography-2026", new("SAMPLE-DF"), Photos(2), default);
        await Set(SubmissionKind.Internal, "staff-photography-2026", r => { r.ParticipationSettingsJson = new JsonObject(); });   // back to the default (1)
        var before = (await _db.SubmissionsOfAsync(SubmissionKind.Internal, "staff-photography-2026")).Cast<InternalSubmission>().Where(s => s.EpfNo == "SAMPLE-DF").Sum(s => s.PendingImagesJson.Count);
        Assert.Equal(2, before);
        Assert.Equal(409, (await Assert.ThrowsAsync<ApiException>(() => _subs.UploadAsync(SubmissionKind.Internal, "staff-photography-2026", new("SAMPLE-DF"), Photos(1), default))).Status);
        Assert.Equal(2, (await _db.SubmissionsOfAsync(SubmissionKind.Internal, "staff-photography-2026")).Cast<InternalSubmission>().Where(s => s.EpfNo == "SAMPLE-DF").Sum(s => s.PendingImagesJson.Count));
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
