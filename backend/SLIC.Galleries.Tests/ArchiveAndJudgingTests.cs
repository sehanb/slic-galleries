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

/// <summary>Archive / restore and competition judging (rounds, judges, duplicates, scores, winners, results).</summary>
public class ArchiveAndJudgingTests : IDisposable
{
    private readonly TestData _t = new();
    private readonly JsonGalleryData _db;
    private readonly ImageStorage _images;
    private readonly RecordService _records;
    private readonly JudgingService _judging;
    private readonly PublicService _public;

    public ArchiveAndJudgingTests()
    {
        _db = new JsonGalleryData(_t.DataDir, NullLogger<JsonGalleryData>.Instance);
        _images = new ImageStorage(Options.Create(new ImageStorageOptions { RootDirectory = _t.ImagesDir }), new Env(_t.Root), NullLogger<ImageStorage>.Instance);
        _records = new RecordService(_db, _images);
        _judging = new JudgingService(_db);
        _public = new PublicService(_db, _images, new OrganisationService(_db));
    }

    private static ClaimsPrincipal User(string epf, params string[] roles) =>
        new(new ClaimsIdentity(new[] { new Claim(UserClaims.Epf, epf), new Claim(UserClaims.Name, epf) }.Concat(roles.Select(r => new Claim(UserClaims.Role, r))), "test", UserClaims.Name, UserClaims.Role));
    private static readonly ClaimsPrincipal Admin = User("SAMPLE-RS", "admin");

    [Fact]
    public async Task ArchivingHidesEverythingPubliclyKeepsAllDataAndRestoreDoesNotRepublish()
    {
        var e = (await _db.RecordAsync(SubmissionKind.Event, "awards"))!;
        _t.CopyImages(e.ApprovedFolderPath);
        var before = (await _db.SubmissionsOfAsync(SubmissionKind.Event, "awards")).Sum(s => s.ApprovedImagesJson.Count);
        Assert.Contains("awards", System.Text.Json.JsonSerializer.Serialize(await _public.EventsAsync()));

        await _records.ArchiveAsync(SubmissionKind.Event, "awards", true, Admin);
        var events = System.Text.Json.JsonSerializer.Serialize(await _public.EventsAsync());
        Assert.DoesNotContain("\"id\":\"awards\"", events);                                      // off the public website
        Assert.False(await _public.IsPublicAsync(e.ApprovedFolderPath + "/x.jpg"));             // photographs no longer public
        Assert.Equal(before, (await _db.SubmissionsOfAsync(SubmissionKind.Event, "awards")).Sum(s => s.ApprovedImagesJson.Count));   // nothing deleted
        Assert.True(Directory.EnumerateFiles(_images.Physical(e.ApprovedFolderPath)).Any());     // files stay where they are
        Assert.Equal("Closed", RecordRules.SubmissionStatus((await _db.RecordAsync(SubmissionKind.Event, "awards"))!));
        var subs = new SubmissionService(_db, _images, new OrganisationService(_db));
        var ex = await Assert.ThrowsAsync<ApiException>(() => subs.UploadAsync(SubmissionKind.Event, "awards", new("SAMPLE-T01", AdminOverride: true),
            new[] { new SubmissionService.UploadPhoto(new MemoryStream(new byte[] { 1 }), 1, null, null, null) }, default));
        Assert.Contains("archived", ex.Message);
        Assert.Equal(409, (await Assert.ThrowsAsync<ApiException>(() => _records.PublishAsync(SubmissionKind.Event, "awards", true, Admin))).Status);   // restore first

        await _records.ArchiveAsync(SubmissionKind.Event, "awards", false, Admin);
        var restored = (await _db.RecordAsync(SubmissionKind.Event, "awards"))!;
        Assert.Equal("UNPUBLISHED", restored.PublishStatus);                                     // not public until published again
        Assert.Equal(e.Slug, restored.Slug);                                                     // permanent public address kept
        await _records.PublishAsync(SubmissionKind.Event, "awards", true, Admin);
        Assert.Contains("\"id\":\"awards\"", System.Text.Json.JsonSerializer.Serialize(await _public.EventsAsync()));
    }

    [Fact]
    public async Task ArchivedCompetitionWinnersAreNotShownPublicly()
    {
        await _records.ArchiveAsync(SubmissionKind.Open, "island-lens-2025", true, Admin);
        await Assert.ThrowsAsync<ApiException>(() => _public.WinnersAsync("island-lens-2025"));   // 404: not public
    }

    /// <summary>Two-round competition: selection by majority, then scoring with criteria.</summary>
    private async Task<Competition> SetUpTwoRounds()
    {
        var c = (Competition)(await _db.RecordAsync(SubmissionKind.Open, "island-lens-2025"))!;
        _t.CopyImages(c.ApprovedFolderPath);
        var cfg = JsonNode.Parse("""
          { "enabled": true, "method": "combined", "round_count": 2,
            "rounds": [ { "round_no": 1, "round_name": "Shortlisting", "kind": "selection", "judge_ids": ["SAMPLE-DF", "SAMPLE-AB"], "decision_rule": "MAJORITY" },
                        { "round_no": 2, "round_name": "Final Judging", "kind": "scoring", "judge_ids": ["SAMPLE-DF", "SAMPLE-AB"], "scoring_enabled": true, "maximum_score": 20 } ],
            "criteria": [ { "id": "k1", "name": "Composition", "max": 10 }, { "id": "k2", "name": "Impact", "max": 10 } ] }
          """)!.AsObject();
        await _judging.SaveConfigAsync(c.Id, cfg, c.UpdatedAt, Admin);
        return (Competition)(await _db.RecordAsync(SubmissionKind.Open, c.Id))!;
    }

    [Fact]
    public async Task JudgingRoundsPermissionsDuplicatesScoresAndResults()
    {
        var c = await SetUpTwoRounds();
        var subs = await _db.SubmissionsOfAsync(c.Kind, c.Id);
        var entries = subs.SelectMany(s => s.ApprovedImagesJson.Select(i => (s.SubmissionId, i.FileName))).Take(2).ToList();
        var (sA, fA) = entries[0]; var (sB, fB) = entries[1];
        var df = User("SAMPLE-DF", "reviewer"); var ab = User("SAMPLE-AB", "reviewer");

        // only assigned judges, only judge roles
        Assert.Equal(403, (await Assert.ThrowsAsync<ApiException>(() => _judging.CastAsync(new(c.Id, sA, fA, 1, "SHORTLISTED", null, null), User("SAMPLE-TJ", "reviewer")))).Status);
        Assert.Equal(403, (await Assert.ThrowsAsync<ApiException>(() => _judging.CastAsync(new(c.Id, sA, fA, 1, "SHORTLISTED", null, null), User("SAMPLE-NW", "publisher")))).Status);
        // round 2 is closed to entries that did not advance from round 1
        Assert.Equal(409, (await Assert.ThrowsAsync<ApiException>(() => _judging.CastAsync(new(c.Id, sA, fA, 2, "SCORED", new() { ["k1"] = 5, ["k2"] = 5 }, null), df))).Status);

        await _judging.CastAsync(new(c.Id, sA, fA, 1, "SHORTLISTED", null, null), df);
        Assert.Equal(409, (await Assert.ThrowsAsync<ApiException>(() => _judging.CastAsync(new(c.Id, sA, fA, 1, "SHORTLISTED", null, null), df))).Status);   // duplicate
        await _judging.CastAsync(new(c.Id, sA, fA, 1, "NOT_SHORTLISTED", null, null), df);                     // changed vote: latest counts
        await _judging.CastAsync(new(c.Id, sA, fA, 1, "SHORTLISTED", null, null), df);
        await _judging.CastAsync(new(c.Id, sA, fA, 1, "SHORTLISTED", null, null), ab);
        await _judging.CastAsync(new(c.Id, sB, fB, 1, "SHORTLISTED", null, null), df);
        await _judging.CastAsync(new(c.Id, sB, fB, 1, "NOT_SHORTLISTED", null, null), ab);

        var json = System.Text.Json.JsonSerializer.Serialize(await _judging.SummaryAsync(c.Id, Admin));
        var round1 = JsonNode.Parse(json)!["rounds"]![0]!;
        var eA = round1["entries"]!.AsArray().First(x => x!["entry"]!["file_name"]!.ToString() == fA)!["entry"]!;
        var eB = round1["entries"]!.AsArray().First(x => x!["entry"]!["file_name"]!.ToString() == fB)!["entry"]!;
        Assert.Equal(2, (int)eA["yes"]!); Assert.True((bool)eA["recommended"]!);            // 2 of 2: majority
        Assert.False((bool)eB["recommended"]!);                                               // 1 of 2: not a majority
        Assert.Equal(0, (int)round1["judges_completed"]!);                                    // nobody has decided every entry yet
        Assert.Equal(2, (int)eA["judged"]!);
        Assert.Equal(3, JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(await _db.ReviewsOfAsync(c.Kind, sA)))!.AsArray().Count(x => x!["reviewer_id"]!.ToString() == "SAMPLE-DF"));   // audit kept

        // close round 1 with A advancing; judging B in round 2 is refused, A is scored
        await _judging.CloseRoundAsync(c.Id, 1, new() { sA + ":" + fA }, Admin);
        Assert.Equal(409, (await Assert.ThrowsAsync<ApiException>(() => _judging.CastAsync(new(c.Id, sA, fA, 1, "SHORTLISTED", null, null), ab))).Status);   // closed round
        Assert.Equal(409, (await Assert.ThrowsAsync<ApiException>(() => _judging.CastAsync(new(c.Id, sB, fB, 2, "SCORED", new() { ["k1"] = 5, ["k2"] = 5 }, null), df))).Status);
        Assert.Equal(400, (await Assert.ThrowsAsync<ApiException>(() => _judging.CastAsync(new(c.Id, sA, fA, 2, "SCORED", new() { ["k1"] = 11, ["k2"] = 5 }, null), df))).Status);   // over the maximum
        await _judging.CastAsync(new(c.Id, sA, fA, 2, "SCORED", new() { ["k1"] = 8, ["k2"] = 7 }, "Strong"), df);   // 15
        await _judging.CastAsync(new(c.Id, sA, fA, 2, "SCORE_DRAFT", new() { ["k1"] = 2, ["k2"] = 2 }, null), ab);   // a draft does not count
        var r2 = JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(await _judging.SummaryAsync(c.Id, Admin)))!["rounds"]![1]!["entries"]![0]!;
        Assert.Equal(15, (double)r2["entry"]!["average"]!);
        Assert.Equal(1, (int)r2["entry"]!["judged"]!);
        await _judging.CastAsync(new(c.Id, sA, fA, 2, "SCORED", new() { ["k1"] = 9, ["k2"] = 8 }, null), ab);       // 17
        r2 = JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(await _judging.SummaryAsync(c.Id, Admin)))!["rounds"]![1]!["entries"]![0]!;
        Assert.Equal(16, (double)r2["entry"]!["average"]!);
        Assert.Equal(32, (double)r2["entry"]!["total"]!);
        Assert.Equal(1, (int)r2["rank"]!);

        // winners → confirm → publish; confirmed results block winner changes; removal after reopening
        await _judging.ConfirmResultsAsync(c.Id, false, Admin, "Re-judged");                    // the legacy winners are confirmed: reopen first
        c = (Competition)(await _db.RecordAsync(c.Kind, c.Id))!;
        await _records.SetWinnersAsync(c.Id, new() { new Winner { SubmissionId = sA, FileName = fA, AwardName = "Grand Prize", AwardRank = 1 } }, c.UpdatedAt, Admin);
        Assert.Equal(403, (await Assert.ThrowsAsync<ApiException>(() => _judging.ConfirmResultsAsync(c.Id, true, User("SAMPLE-KP", "manager")))).Status);   // confirm_by admin
        await _judging.ConfirmResultsAsync(c.Id, true, Admin);
        c = (Competition)(await _db.RecordAsync(c.Kind, c.Id))!;
        await Assert.ThrowsAsync<ApiException>(() => _records.SetWinnersAsync(c.Id, new() { new Winner { SubmissionId = sB, FileName = fB, AwardName = "Grand Prize" } }, c.UpdatedAt, Admin));
        await _judging.ResultsPublicAsync(c.Id, true, Admin);
        var pub = System.Text.Json.JsonSerializer.Serialize(await _public.WinnersAsync(c.Slug));
        Assert.Contains("Grand Prize", pub);
        Assert.DoesNotContain("Strong", pub);                                                  // judging remarks never public
        await _judging.ConfirmResultsAsync(c.Id, false, Admin);                                // reopen results: hidden again
        Assert.DoesNotContain("Grand Prize", System.Text.Json.JsonSerializer.Serialize(await _public.WinnersAsync(c.Slug)));
        c = (Competition)(await _db.RecordAsync(c.Kind, c.Id))!;
        await _records.SetWinnersAsync(c.Id, new(), c.UpdatedAt, Admin);                        // remove the winner (photo stays approved)
        Assert.Empty(((Competition)(await _db.RecordAsync(c.Kind, c.Id))!).WinnersJson);
        Assert.Contains((await _db.SubmissionsOfAsync(c.Kind, c.Id)).First(s => s.SubmissionId == sA).ApprovedImagesJson, i => i.FileName == fA);
    }

    [Fact]
    public async Task LegacyWinnersAreConfirmedReopenHidesResultsAndRecordsTheReason()
    {
        var c = (Competition)(await _db.RecordAsync(SubmissionKind.Open, "island-lens-2025"))!;
        _t.CopyImages(c.ApprovedFolderPath);
        Assert.Null(c.JudgingSettingsJson["results_status"]);                                    // legacy row: winners, no status
        Assert.NotEmpty(c.WinnersJson);
        // legacy winners count as confirmed: they cannot change (or be cleared) without reopening
        Assert.Equal(409, (await Assert.ThrowsAsync<ApiException>(() => _records.SetWinnersAsync(c.Id, c.WinnersJson.Skip(1).ToList(), c.UpdatedAt, Admin))).Status);
        Assert.Equal(409, (await Assert.ThrowsAsync<ApiException>(() => _records.SetWinnersAsync(c.Id, new(), c.UpdatedAt, Admin))).Status);
        Assert.NotEmpty(System.Text.Json.JsonSerializer.Serialize(await _public.WinnersAsync(c.Slug)));

        await _judging.ConfirmResultsAsync(c.Id, false, Admin, "Correction");
        c = (Competition)(await _db.RecordAsync(c.Kind, c.Id))!;
        Assert.Equal("draft", c.JudgingSettingsJson["results_status"]!.ToString());
        Assert.Equal("Correction", c.JudgingSettingsJson["results_reason"]!.ToString());
        Assert.False(c.ResultsPublic);                                                           // reopened → off the public website
        await _records.SetWinnersAsync(c.Id, c.WinnersJson.Skip(1).ToList(), c.UpdatedAt, Admin);
        c = (Competition)(await _db.RecordAsync(c.Kind, c.Id))!;
        Assert.Equal("draft", c.JudgingSettingsJson["results_status"]!.ToString());              // a saved selection stays a draft

        await _judging.ConfirmResultsAsync(c.Id, true, Admin);
        Assert.False(((Competition)(await _db.RecordAsync(c.Kind, c.Id))!).ResultsPublic);        // confirmed ≠ published
        await _judging.ResultsPublicAsync(c.Id, true, Admin);
        Assert.True(((Competition)(await _db.RecordAsync(c.Kind, c.Id))!).ResultsPublic);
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
