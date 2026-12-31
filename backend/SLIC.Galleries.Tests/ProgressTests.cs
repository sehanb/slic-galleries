using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using SLIC.Galleries.Api.Configuration;
using SLIC.Galleries.Api.Data;
using SLIC.Galleries.Api.Models;
using SLIC.Galleries.Api.Services;

namespace SLIC.Galleries.Tests;

/// <summary>Submission Progress must always agree with the upload allowance (the single source of truth), for every limit type.</summary>
public class ProgressTests : IDisposable
{
    private const string Ev = "newyear";
    private readonly TestData _t = new();
    private readonly JsonGalleryData _db;
    private readonly SubmissionService _subs;

    public ProgressTests()
    {
        _db = new JsonGalleryData(_t.DataDir, NullLogger<JsonGalleryData>.Instance);
        var images = new ImageStorage(Options.Create(new ImageStorageOptions { RootDirectory = _t.ImagesDir }), new Env(_t.Root), NullLogger<ImageStorage>.Instance);
        _subs = new SubmissionService(_db, images, new OrganisationService(_db));
    }
    public void Dispose() => _t.Dispose();

    private Task Set(Action<GalleryRecord> f) => _db.WriteAsync(async w => { var r = (await w.RecordAsync(SubmissionKind.Event, Ev))!; f(r); await w.SaveRecordAsync(r); return 0; });
    private async Task<GalleryRecord> Rec() => (await _db.RecordAsync(SubmissionKind.Event, Ev))!;
    private static JsonObject J(object o) => JsonSerializer.SerializeToNode(o)!.AsObject();
    private async Task<JsonObject> Summary() => J(await _subs.ProgressSummaryAsync(await Rec()));
    private async Task<List<JsonObject>> Rows(string? group = null, string? parent = null, string? status = null) =>
        J(await _subs.ProgressBreakdownAsync(await Rec(), new(group, parent, null, status, null, 0, 200), true))["rows"]!.AsArray().Select(x => x!.AsObject()).ToList();

    /// <summary>Every eligible row's uploaded / remaining equals what AllowanceAsync answers for that unit.</summary>
    private async Task AgreesWithUploadValidation(Func<JsonObject, SubmissionService.Submitter> who)
    {
        var r = await Rec(); var rows = await Rows();
        Assert.NotEmpty(rows);
        foreach (var row in rows.Where(x => (bool)x["eligible"]!))
        {
            var a = J(await _subs.AllowanceAsync(r, who(row)));
            Assert.Equal((int)a["used"]!, (int)row["uploaded"]!);
            Assert.Equal(a["left"]?.GetValue<int>(), row["remaining"]?.GetValue<int>());
        }
    }

    [Fact]
    public async Task PerEmployeeLimitMatchesUploadValidationAndIncludesEmployeesWithoutUploads()
    {
        await Set(r => { r.ParticipationSettingsJson["aud"] = "all"; r.ParticipationSettingsJson["max"] = 3; r.ParticipationSettingsJson.Remove("scope"); });
        await AgreesWithUploadValidation(row => new(row["epf"]!.ToString()));
        var s = await Summary();
        Assert.Equal("employee", s["scope"]!.ToString());
        Assert.Equal("Maximum 3 photographs per employee", s["limit_label"]!.ToString());
        var active = (await _db.EmployeesAsync()).Count(e => !string.Equals(e.EmployeeStatus, "INACTIVE", StringComparison.OrdinalIgnoreCase));
        Assert.Equal(active, (int)s["eligible"]!);                                                  // everyone eligible, not only uploaders
        Assert.Equal((int)s["eligible"]! - (int)s["participated"]!, (int)s["not_started"]!);
        Assert.NotEmpty(await Rows(status: "not_started"));
        // grouped by branch: per-employee allowances added up; a branch opened shows its own employees
        var byBranch = await Rows("branch");
        Assert.All(byBranch, b => Assert.Equal(3 * (int)b["members"]!, (int)b["allowed"]!));
        var first = byBranch.First(b => (int)b["members"]! > 0);
        var inside = await Rows("branch", first["key"]!.ToString());
        Assert.Equal((int)first["uploaded"]!, inside.Sum(x => (int)x["uploaded"]!));
    }

    [Fact]
    public async Task SelectedEmployeesOnlyAndCompletedStatus()
    {
        var people = (await _db.EmployeesAsync()).Take(2).Select(e => e.EpfNo).Append("SAMPLE-T11").Distinct().ToList();
        await Set(r => { r.ParticipationSettingsJson["aud"] = "people"; r.ParticipationSettingsJson["people"] = new JsonArray(people.Select(p => (JsonNode)p).ToArray()); r.ParticipationSettingsJson["max"] = 1; r.ParticipationSettingsJson.Remove("scope"); });
        var s = await Summary();
        var emps = await _db.EmployeesAsync();
        Assert.Equal(people.Count(p => emps.Any(e => e.EpfNo == p)), (int)s["eligible"]!);
        await AgreesWithUploadValidation(row => new(row["epf"]!.ToString()));
        Assert.All(await Rows(status: "completed"), x => Assert.Equal(0, (int)x["remaining"]!));
    }

    [Fact]
    public async Task SharedBranchAndDepartmentLimitsAreOneAllowancePerUnit()
    {
        await Set(r => { r.ParticipationSettingsJson["aud"] = "branches"; r.ParticipationSettingsJson["max"] = 5; r.ParticipationSettingsJson.Remove("scope"); });
        var s = await Summary();
        Assert.Equal("branch", s["scope"]!.ToString()); Assert.True((bool)s["shared"]!);
        Assert.All(await Rows(), x => Assert.Equal(5, (int)x["allowed"]!));                        // never multiplied by employees
        await AgreesWithUploadValidation(row => new(null, AdminOverride: true, BranchId: row["key"]!.ToString()));
        Assert.Equal((int)s["eligible"]! * 5 - (int)s["remaining"]!, (await Rows()).Sum(x => Math.Min(5, (int)x["uploaded"]!)));

        var depts = (await _db.DepartmentsAsync()).Take(3).Select(d => d.DepartmentName).ToList();
        await Set(r => { r.ParticipationSettingsJson["aud"] = "depts"; r.ParticipationSettingsJson["dept_list"] = new JsonArray(depts.Select(d => (JsonNode)d).ToArray()); r.ParticipationSettingsJson.Remove("scope"); });
        s = await Summary();
        Assert.Equal("department", s["scope"]!.ToString()); Assert.Equal(3, (int)s["eligible"]!);
        await AgreesWithUploadValidation(row => new(null, AdminOverride: true, DepartmentId: row["key"]!.ToString()));
    }

    [Fact]
    public async Task CategoryLimitsUnlimitedAndRejectedOrRemovedPhotographs()
    {
        await Set(r => { r.ParticipationSettingsJson["aud"] = "all"; r.ParticipationSettingsJson.Remove("scope"); r.SubmissionSettingsJson["upload_mode"] = "category";
            r.SubmissionSettingsJson["categories"] = new JsonArray(new JsonObject { ["id"] = "c1", ["name"] = "Colour", ["max"] = 2 }, new JsonObject { ["id"] = "c2", ["name"] = "Mono", ["max"] = 1 }); });
        var s = await Summary();
        Assert.Equal(3, (int)s["max"]!); Assert.Contains("Colour 2", s["limit_label"]!.ToString());
        await AgreesWithUploadValidation(row => new(row["epf"]!.ToString()));

        // a rejected photograph still uses its place; a removed one gives it back — exactly as the upload check
        await Set(r => { r.SubmissionSettingsJson["upload_mode"] = "general"; r.ParticipationSettingsJson["max"] = 4; });
        var sub = (await _db.SubmissionsOfAsync(SubmissionKind.Event, Ev)).OfType<EventSubmission>().First(x => x.ApprovedImagesJson.Count > 0);
        var before = (await Rows()).First(x => x["epf"]!.ToString() == sub.EpfNo);
        await _db.WriteAsync(async w => { var x = (EventSubmission)(await w.SubmissionsOfAsync(SubmissionKind.Event, Ev)).First(y => y.SubmissionId == sub.SubmissionId);
            x.RejectedImagesJson.Add(x.ApprovedImagesJson[0]); x.ApprovedImagesJson.RemoveAt(0); await w.SaveSubmissionAsync(SubmissionKind.Event, x); return 0; });
        var rejected = (await Rows()).First(x => x["epf"]!.ToString() == sub.EpfNo);
        Assert.Equal((int)before["uploaded"]!, (int)rejected["uploaded"]!); Assert.Equal(1, (int)rejected["rejected"]!);
        await _db.WriteAsync(async w => { var x = (EventSubmission)(await w.SubmissionsOfAsync(SubmissionKind.Event, Ev)).First(y => y.SubmissionId == sub.SubmissionId);
            x.RejectedImagesJson.Clear(); await w.SaveSubmissionAsync(SubmissionKind.Event, x); return 0; });
        Assert.Equal((int)before["uploaded"]! - 1, (int)(await Rows()).First(x => x["epf"]!.ToString() == sub.EpfNo)["uploaded"]!);
        await AgreesWithUploadValidation(row => new(row["epf"]!.ToString()));

        // no limit: no remaining places or completion percentage are invented
        await Set(r => r.ParticipationSettingsJson["max"] = 0);
        s = await Summary();
        Assert.True((bool)s["unlimited"]!); Assert.Null(s["remaining"]); Assert.Null(s["completion"]);
        Assert.All(await Rows(), x => Assert.Null(x["remaining"]));
    }

    [Fact]
    public async Task OpenCompetitionCountsParticipantsWithoutInventingTotals()
    {
        var c = (await _db.CompetitionsAsync()).First(x => x.CompetitionType == "OPEN");
        var s = JsonSerializer.SerializeToNode(await _subs.ProgressSummaryAsync(c))!.AsObject();
        Assert.Equal("participant", s["scope"]!.ToString());
        Assert.False((bool)s["eligible_known"]!); Assert.Null(s["eligible"]); Assert.Null(s["not_started"]); Assert.Null(s["remaining"]); Assert.Null(s["completion"]);
        Assert.True((int)s["participated"]! > 0); Assert.True((int)s["uploaded"]! >= (int)s["participated"]!);
    }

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
