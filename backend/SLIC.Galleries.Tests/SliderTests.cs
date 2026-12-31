using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.FileProviders;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using SLIC.Galleries.Api.Configuration;
using SLIC.Galleries.Api.Data;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;
using SLIC.Galleries.Api.Services;

namespace SLIC.Galleries.Tests;

/// <summary>Website sliders: several generated slides per entry, photograph sources, shuffle, winner details, validation.</summary>
public class SliderTests : IDisposable
{
    private readonly TestData _t = new();
    private readonly JsonGalleryData _db;
    private readonly PublicService _public;

    public SliderTests()
    {
        _db = new JsonGalleryData(_t.DataDir, NullLogger<JsonGalleryData>.Instance);
        var images = new ImageStorage(Options.Create(new ImageStorageOptions { RootDirectory = _t.ImagesDir }), new Env(_t.Root), NullLogger<ImageStorage>.Instance);
        _public = new PublicService(_db, images, new OrganisationService(_db));
        foreach (var r in _db.CompetitionsAsync().Result.Cast<GalleryRecord>().Concat(_db.EventsAsync().Result)) _t.CopyImages(r.ApprovedFolderPath);
    }

    public void Dispose() => _t.Dispose();

    /// <summary>Preview a page with its slides replaced (AUTO mode unless given): the generated slides and the report.</summary>
    private async Task<(List<JsonObject> slides, JsonObject report)> Preview(string page, JsonObject? settings, params JsonObject[] entries)
    {
        var row = (await _db.WebsiteContentAsync()).First(r => r.PageKey == page);
        var draft = JsonSerializer.SerializeToNode(row, GalleryTables.Options)!.Deserialize<WebsiteContent>(GalleryTables.Options)!;
        if (entries.Length > 0) draft.FeaturedContentJson = new JsonObject { ["slides"] = new JsonArray(entries.Select(e => (JsonNode)e.DeepClone()).ToArray()) };
        if (settings != null) foreach (var (k, v) in settings) draft.SliderSettingsJson[k] = v?.DeepClone();
        var res = JsonSerializer.SerializeToNode(await _public.PreviewAsync(page, draft))!.AsObject();
        return (res["slides"]!.AsArray().Select(x => x!.AsObject()).ToList(), res["report"]!.AsObject());
    }
    private static JsonObject Auto => new() { ["mode"] = "AUTO" };
    private static JsonObject Entry(string type, string id, JsonObject? extra = null)
    {
        var e = new JsonObject { ["slide_id"] = "s-" + id, ["source_type"] = type, ["source_id"] = id };
        if (extra != null) foreach (var (k, v) in extra) e[k] = v?.DeepClone();
        return e;
    }
    private static List<string> Files(IEnumerable<JsonObject> slides) => slides.SelectMany(s => s["photos"]!.AsArray().Select(p => p!["Url"]!.ToString())).ToList();

    [Fact]
    public async Task ExistingConfigurationsStillGenerateOneSlidePerEntry()
    {
        foreach (var page in new[] { "HOME", "OPEN_COMPETITIONS", "INTERNAL_COMPETITIONS" })
        {
            var (slides, report) = await Preview(page, null);
            Assert.All(slides, s => { Assert.Equal(1, (int)s["part"]!); Assert.Equal(1, (int)s["parts"]!); });
            Assert.Equal(slides.Count, slides.Select(s => s["slide"]!["slide_id"]!.ToString()).Distinct().Count());
            Assert.NotEmpty(slides);
        }
    }

    [Fact]
    public async Task WinnersOnlyAcrossSeveralSlidesWithWinnerDetailsAndNoDuplicates()
    {
        var c = (await _db.CompetitionsAsync()).First(x => x.CompetitionId == "road-safety-art-2026");
        var (slides, report) = await Preview("OPEN_COMPETITIONS", Auto, Entry("OPEN_COMPETITION", c.CompetitionId,
            new JsonObject { ["photo_source"] = "winners", ["slide_count"] = 5, ["layout"] = 4, ["award_labels"] = true, ["duration"] = 8000 }));
        var files = Files(slides);
        Assert.Equal(c.WinnersJson.Count, files.Count);                                   // 12 winners → 3 slides of 4
        Assert.Equal(files.Count, files.Distinct().Count());
        Assert.Equal(3, slides.Count); Assert.All(slides, s => Assert.Equal(3, (int)s["parts"]!)); Assert.All(slides, s => Assert.Equal(8000, (int)s["interval_ms"]!));
        // winners_json order (ranking / display order) when not shuffled
        Assert.Equal(c.WinnersJson.Select(w => w.FileName), files.Select(u => u[(u.LastIndexOf('/') + 1)..]));
        var p0 = slides[0]["photos"]![0]!;
        Assert.Equal(c.WinnersJson[0].AwardName, p0["Award"]!.ToString());
        Assert.False(string.IsNullOrEmpty(p0["Name"]?.ToString()));
        Assert.Equal("03–05 Years", p0["Category"]!.ToString());                            // category a1 of the competition
        var r = report["s-" + c.CompetitionId]!;
        Assert.Equal(12, (int)r["available"]!); Assert.Equal(20, (int)r["capacity"]!); Assert.Equal(3, (int)r["slides"]!);
    }

    [Fact]
    public async Task OtherApprovedExcludesWinnersAndCombinedPutsWinnersFirstWithoutDuplicates()
    {
        var c = (await _db.CompetitionsAsync()).First(x => x.CompetitionId == "road-safety-art-2026");
        var wins = c.WinnersJson.Select(w => w.FileName).ToHashSet();
        var (others, _) = await Preview("OPEN_COMPETITIONS", Auto, Entry("OPEN_COMPETITION", c.CompetitionId, new JsonObject { ["photo_source"] = "others", ["slide_count"] = 5 }));
        Assert.DoesNotContain(Files(others), u => wins.Contains(u[(u.LastIndexOf('/') + 1)..]));
        Assert.All(others.SelectMany(s => s["photos"]!.AsArray()), p => Assert.Null(p!["Award"]));   // ordinary photographs: no award label
        var (all, report) = await Preview("OPEN_COMPETITIONS", Auto, Entry("OPEN_COMPETITION", c.CompetitionId, new JsonObject { ["photo_source"] = "all", ["slide_count"] = 2, ["layout"] = 9 }));
        var files = Files(all).Select(u => u[(u.LastIndexOf('/') + 1)..]).ToList();
        Assert.Equal(files.Count, files.Distinct().Count());
        Assert.True(files.Take(wins.Count).All(wins.Contains));                              // winners before the other photographs
        var r = report["s-" + c.CompetitionId]!;
        Assert.Equal(18, (int)r["capacity"]!); Assert.Equal(Math.Min(18, (int)r["available"]!), files.Count);
    }

    [Fact]
    public async Task ShuffleIsStableBetweenRequestsAndBalancedAcrossSlides()
    {
        var e = (await _db.EventsAsync()).OrderByDescending(x => _db.SubmissionsOfAsync(SubmissionKind.Event, x.EventId).Result.Sum(s => s.ApprovedImagesJson.Count)).First();
        var entry = Entry("EVENT", e.EventId, new JsonObject { ["shuffle"] = true, ["slide_count"] = 3, ["layout"] = 5 });
        var (a, ra) = await Preview("HOME", Auto, entry);
        var (b, _) = await Preview("HOME", Auto, entry);
        Assert.Equal(Files(a), Files(b));                                                    // same order for the whole visit
        var (fixedOrder, _) = await Preview("HOME", Auto, Entry("EVENT", e.EventId, new JsonObject { ["shuffle"] = false, ["slide_count"] = 3, ["layout"] = 5 }));
        Assert.NotEqual(Files(fixedOrder), Files(a));                                          // shuffled differs from the fixed order
        Assert.Equal(Files(a).Count, Files(a).Distinct().Count());
        var sizes = a.Select(s => s["photos"]!.AsArray().Count).ToList();
        Assert.True(sizes.Max() - sizes.Min() <= 1, string.Join(",", sizes));                 // even split: no tiny final slide
    }

    [Fact]
    public async Task InternalCompetitionGeneratesSeveralSlidesAndUnconfirmedWinnersAreNeverShown()
    {
        var c = (await _db.CompetitionsAsync()).First(x => x.CompetitionType == "INTERNAL" && x.WinnersJson.Count >= 4);
        var (slides, _) = await Preview("INTERNAL_COMPETITIONS", Auto, Entry("INTERNAL_COMPETITION", c.CompetitionId, new JsonObject { ["photo_source"] = "winners", ["slide_count"] = 2, ["layout"] = 2 }));
        Assert.Equal(2, slides.Count);
        // results back to draft: no winners-only slide at all (no empty slide), with a clear reason for the admin
        await _db.WriteAsync(async w => { var r = (await w.RecordAsync(SubmissionKind.Internal, c.CompetitionId) as Competition)!; r.JudgingSettingsJson["results_status"] = "draft"; await w.SaveRecordAsync(r); return 0; });
        var (none, report) = await Preview("INTERNAL_COMPETITIONS", Auto, Entry("INTERNAL_COMPETITION", c.CompetitionId, new JsonObject { ["photo_source"] = "winners", ["slide_count"] = 2 }));
        Assert.Empty(none);
        Assert.Equal("No confirmed winning photographs", report["s-" + c.CompetitionId]!["error"]!.ToString());
    }

    [Theory]
    [InlineData("slide_count", 6)] [InlineData("layout", 10)] [InlineData("duration", 1000)]
    public void InvalidSettingsAreRefused(string key, int value)
    {
        var f = new JsonObject { ["slides"] = new JsonArray(Entry("EVENT", "ann", new JsonObject { [key] = value })) };
        Assert.Throws<ApiException>(() => ContentService.ValidateSlides(f, new JsonObject()));
    }

    [Fact]
    public void ValidSettingsAndOlderEntriesAreAccepted()
    {
        var f = new JsonObject { ["slides"] = new JsonArray(Entry("EVENT", "ann", new JsonObject { ["label"] = "Ann", ["award_labels"] = true }),
            Entry("OPEN_COMPETITION", "x", new JsonObject { ["photo_source"] = "winners", ["slide_count"] = 5, ["layout"] = 9, ["duration"] = 6500, ["shuffle"] = false, ["header"] = "image" })) };
        ContentService.ValidateSlides(f, new JsonObject { ["max_photos"] = 9, ["interval_ms"] = 7000 });
        Assert.Throws<ApiException>(() => ContentService.ValidateSlides(new JsonObject { ["slides"] = new JsonArray(Entry("EVENT", "e", new JsonObject { ["photo_source"] = "winners" })) }, new JsonObject()));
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
