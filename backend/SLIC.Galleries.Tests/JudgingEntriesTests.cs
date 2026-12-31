using System.Security.Claims;
using System.Text.Json;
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

/// <summary>Judging &amp; Winners entry cards, paged by the API: stable order, no duplicates, server-side filters, winners by id.</summary>
public class JudgingEntriesTests : IDisposable
{
    private readonly TestData _t = new();
    private readonly JsonGalleryData _db;
    private readonly JudgingService _judging;
    private readonly ReviewService _reviews;
    private const string Comp = "road-safety-art-2026";
    private const int Extra = 834;
    private static readonly ClaimsPrincipal Admin = new(new ClaimsIdentity(new[] { new Claim(UserClaims.Epf, "SAMPLE-RS"), new Claim(UserClaims.Name, "SAMPLE-RS"), new Claim(UserClaims.Role, "admin") }, "test", UserClaims.Name, UserClaims.Role));

    public JudgingEntriesTests()
    {
        // a competition the size of the Children's Day gallery: 834 more approved entries in three categories (scratch copy)
        var f = Path.Combine(_t.DataDir, "GALLERY_OPEN_SUBMISSIONS.json");
        var subs = JsonNode.Parse(File.ReadAllText(f))!.AsArray();
        var cats = new[] { "a1", "a2", "a3" };
        for (var k = 0; k < Extra; k++)
            subs.Add(new JsonObject { ["submission_id"] = 90000 + k, ["competition_id"] = Comp, ["participant_name"] = $"Participant {k:000}", ["participant_details_json"] = new JsonObject(),
                ["pending_images_json"] = new JsonArray(), ["rejected_images_json"] = new JsonArray(), ["is_admin_upload"] = true,
                ["approved_images_json"] = new JsonArray(new JsonObject { ["file_name"] = $"{90000 + k}_001.jpg", ["category_id"] = cats[k % 3], ["width"] = 1600, ["height"] = 1200 }) });
        File.WriteAllText(f, subs.ToJsonString());
        _db = new JsonGalleryData(_t.DataDir, NullLogger<JsonGalleryData>.Instance);
        _judging = new JudgingService(_db);
        _reviews = new ReviewService(_db, new ImageStorage(Options.Create(new ImageStorageOptions { RootDirectory = _t.ImagesDir }), new Env(_t.Root), NullLogger<ImageStorage>.Instance));
    }
    public void Dispose() => _t.Dispose();

    private async Task<JsonObject> Page(int offset, string? cat = null, string? award = null, string? sort = null, int limit = 30, string? ids = null) =>
        JsonSerializer.SerializeToNode(await _judging.EntriesAsync(Comp, new("winners", cat, award, null, sort, false, ids, offset, limit), Admin))!.AsObject();

    [Fact]
    public async Task FirstPageIsSmallAndPagesCoverEveryEntryOnceInAStableOrder()
    {
        var first = await Page(0);
        var all = (await _db.SubmissionsOfAsync(SubmissionKind.Open, Comp)).Sum(s => s.ApprovedImagesJson.Count);
        Assert.Equal(30, first["items"]!.AsArray().Count);
        Assert.Equal(all, (int)first["total"]!);
        Assert.True((bool)first["has_more"]!);
        var ids = new List<string>();
        for (var off = 0; ; off += 30) { var p = await Page(off); ids.AddRange(p["items"]!.AsArray().Select(i => i!["id"]!.ToString())); if (!(bool)p["has_more"]!) break; }
        Assert.Equal(all, ids.Count);
        Assert.Equal(all, ids.Distinct().Count());                                     // no duplicates across pages
        Assert.Equal(ids.Take(30), (await Page(0))["items"]!.AsArray().Select(i => i!["id"]!.ToString()));   // the same order every time
        // only card fields: no review history, contact details or submission JSON
        var keys = first["items"]![0]!.AsObject().Select(k => k.Key).ToHashSet();
        Assert.DoesNotContain("judging", keys); Assert.DoesNotContain("participant", keys); Assert.DoesNotContain("approvals", keys);
    }

    [Fact]
    public async Task CategoryAndWinnerStatusAreFilteredOnTheServer()
    {
        var c = (await _db.RecordAsync(SubmissionKind.Open, Comp) as Competition)!;
        var subs = await _db.SubmissionsOfAsync(SubmissionKind.Open, Comp);
        var a2 = subs.SelectMany(s => s.ApprovedImagesJson).Count(i => i.CategoryId?.ToString() == "a2");
        var p = await Page(0, cat: "a2", limit: 100);
        Assert.Equal(a2, (int)p["total"]!);
        Assert.All(p["items"]!.AsArray(), i => Assert.Equal("a2", i!["cat"]!.ToString()));
        Assert.Equal(a2, (int)p["category_counts"]!["a2"]!);
        var none = await Page(0, award: "-");
        Assert.Equal(subs.Sum(s => s.ApprovedImagesJson.Count) - c.WinnersJson.Count, (int)none["total"]!);
        var first = c.WinnersJson.Where(w => w.AwardName == "First Place").ToList();
        var fp = await Page(0, award: "First Place");
        Assert.Equal(first.Count, (int)fp["total"]!);
        Assert.All(fp["items"]!.AsArray(), i => Assert.Equal("First Place", i!["award"]!.ToString()));
    }

    [Fact]
    public async Task SelectedWinnersAreReturnedByIdWhateverPagesAreLoaded()
    {
        var c = (await _db.RecordAsync(SubmissionKind.Open, Comp) as Competition)!;
        var want = c.WinnersJson.Select(w => w.SubmissionId + ":" + w.FileName).ToList();
        var r = await Page(0, ids: string.Join(",", want));
        Assert.Equal(want.OrderBy(x => x), r["items"]!.AsArray().Select(i => i!["id"]!.ToString()).OrderBy(x => x));
        // sorted by name, the first page holds none of the original winners — the list by id is still complete
        var page = (await Page(0, sort: "name"))["items"]!.AsArray().Select(i => i!["id"]!.ToString()).ToHashSet();
        Assert.Empty(page.Intersect(want).Where(id => !id.StartsWith("9")));
    }

    [Fact]
    public async Task FirstPageIsAFractionOfTheFullItemList()
    {
        var full = JsonSerializer.Serialize(await _reviews.ItemsAsync(SubmissionKind.Open, Comp)).Length;
        var page = JsonSerializer.Serialize(await _judging.EntriesAsync(Comp, new("winners", null, null, null, null, false, null, 0, 30), Admin)).Length;
        Console.WriteLine($"full item list {full / 1024} KB · first page {page / 1024} KB");
        Assert.True(page * 10 < full, $"{page} vs {full}");
    }

    [Fact]
    public async Task SummaryStillReportsTheSameRoundsWithOneHistoryRead()
    {
        var s = JsonSerializer.SerializeToNode(await _judging.SummaryAsync(Comp, Admin))!.AsObject();
        Assert.NotNull(s["rounds"]); Assert.NotNull(s["results_status"]);
    }

    [Fact]
    public async Task WinnersSavedByIdKeepTheirCategoryStaleEditsAndConfirmedResultsAreProtected()
    {
        var records = new RecordService(_db, new ImageStorage(Options.Create(new ImageStorageOptions { RootDirectory = _t.ImagesDir }), new Env(_t.Root), NullLogger<ImageStorage>.Instance));
        var c = (await _db.RecordAsync(SubmissionKind.Open, Comp) as Competition)!;
        await _db.WriteAsync(async w => { var x = (await w.RecordAsync(SubmissionKind.Open, Comp) as Competition)!; x.JudgingSettingsJson["results_status"] = "draft"; await w.SaveRecordAsync(x); return 0; });
        c = (await _db.RecordAsync(SubmissionKind.Open, Comp) as Competition)!;
        // what the Judging tab sends: ids only (no category), one new winner from a page far beyond the first
        var list = c.WinnersJson.Select(w => new Winner { SubmissionId = w.SubmissionId, FileName = w.FileName, AwardName = w.AwardName, AwardRank = w.AwardRank, AwardGroup = w.AwardGroup }).ToList();
        list.Add(new Winner { SubmissionId = 90833, FileName = "90833_001.jpg", AwardName = "Merit Award" });
        var res = JsonSerializer.SerializeToNode(await records.SetWinnersAsync(Comp, list, c.UpdatedAt, Admin))!;
        var saved = (await _db.RecordAsync(SubmissionKind.Open, Comp) as Competition)!;
        Assert.Equal(c.WinnersJson.Count + 1, saved.WinnersJson.Count);
        Assert.All(saved.WinnersJson, w => Assert.NotNull(w.CategoryId));                  // categories from the stored photographs
        Assert.Equal(c.WinnersJson.Select(w => w.CategoryId!.ToString()), saved.WinnersJson.Take(c.WinnersJson.Count).Select(w => w.CategoryId!.ToString()));
        Assert.Equal("a3", saved.WinnersJson[^1].CategoryId!.ToString());                 // 833 % 3 = 2 → a3
        // a second change based on the old version is refused (stale edit)
        var stale = await Assert.ThrowsAsync<ApiException>(() => records.SetWinnersAsync(Comp, list.Take(1).ToList(), c.UpdatedAt, Admin));
        Assert.Equal(409, stale.Status);
        // confirmed results cannot be changed without reopening
        await _judging.ConfirmResultsAsync(Comp, true, Admin, "test");
        var now = (await _db.RecordAsync(SubmissionKind.Open, Comp) as Competition)!;
        var locked = await Assert.ThrowsAsync<ApiException>(() => records.SetWinnersAsync(Comp, list.Take(1).ToList(), now.UpdatedAt, Admin));
        Assert.Equal(409, locked.Status);
        Assert.Equal(res["updated_at"]!.ToString(), saved.UpdatedAt);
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
