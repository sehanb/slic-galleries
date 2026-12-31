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

/// <summary>Public smart search: matching rules, scopes, filters and the public-visibility rules (scratch copy of the fixtures).</summary>
public class SearchTests : IDisposable
{
    private const string Comp = "road-safety-art-2026";
    private readonly TestData _t = new();
    private readonly JsonGalleryData _db;
    private readonly PublicService _public;

    public SearchTests()
    {
        _db = new JsonGalleryData(_t.DataDir, NullLogger<JsonGalleryData>.Instance);
        var images = new ImageStorage(Options.Create(new ImageStorageOptions { RootDirectory = _t.ImagesDir }), new Env(_t.Root), NullLogger<ImageStorage>.Instance);
        _public = new PublicService(_db, images, new OrganisationService(_db));
        foreach (var r in _db.CompetitionsAsync().Result.Cast<GalleryRecord>().Concat(_db.EventsAsync().Result)) _t.CopyImages(r.ApprovedFolderPath);
    }
    public void Dispose() => _t.Dispose();

    private async Task<JsonObject> Search(string q, string scope = "all", string? type = null, int limit = 48) =>
        JsonSerializer.SerializeToNode(await _public.SearchAsync(new(q, scope, type, 0, limit)))!.AsObject();
    private static List<JsonObject> Results(JsonObject j) => j["results"]!.AsArray().Select(x => x!.AsObject()).ToList();
    private Task Edit(string id, Action<Competition> f) => _db.WriteAsync(async w => { var c = (Competition)(await w.RecordAsync(SubmissionKind.Open, id))!; f(c); await w.SaveRecordAsync(c); return 0; });

    [Theory]
    [InlineData("  A.K.  Perera ", "a k perera")]
    [InlineData("Ages 11–15", "ages 11 15")]
    [InlineData("ශ්‍රී ලංකා", "ශ්රී ලංකා")]
    public void NormalisesCasePunctuationSpacesAndKeepsSinhala(string input, string expected) => Assert.Equal(expected, PublicService.Norm(input));

    [Fact]
    public async Task FindsParticipantsByPartialCaseInsensitiveNameWithinTheCompetitionOnly()
    {
        var r = Results(await Search("participant 1", "competition:" + Comp));
        Assert.NotEmpty(r);
        Assert.All(r, x => Assert.Equal(Comp, x["record"]!["id"]!.ToString()));
        Assert.Equal("Participant 1", r[0]["name"]!.ToString());                         // exact match first
        Assert.Empty(Results(await Search("x", "competition:" + Comp)));                    // fewer than two characters: nothing
    }

    [Fact]
    public async Task WinnersAreMarkedAndFilterableOnlyWhileResultsAreConfirmedAndPublic()
    {
        var all = await Search("participant", "competition:" + Comp);
        var wins = Results(await Search("participant", "competition:" + Comp, "winners"));
        Assert.True((int)all["facets"]!["winners"]! > 0);
        Assert.All(wins, w => Assert.False(string.IsNullOrEmpty(w["award"]?.ToString())));
        await Edit(Comp, c => c.JudgingSettingsJson["results_status"] = "draft");             // unconfirmed → no winner information
        var after = await Search("participant", "competition:" + Comp);
        Assert.Null(after["facets"]!["winners"]);
        Assert.All(Results(after), x => Assert.Null(x["award"]));
    }

    [Fact]
    public async Task HiddenParticipantNamesAndUnpublishedRecordsAreNeverSearchable()
    {
        await Edit(Comp, c => c.AppearanceSettingsJson["showEntryInfo"] = false);
        var r = Results(await Search("participant", "competition:" + Comp));
        Assert.All(r, x => Assert.Null(x["name"]));                                          // names not shown → not returned or matched by name
        Assert.DoesNotContain(r, x => x["type"]!.ToString() == "artwork" && x["title"] == null);
        await Edit(Comp, c => c.PublishStatus = "UNPUBLISHED");
        Assert.DoesNotContain(Results(await Search("road safety", "competitions")), x => x["id"]!.ToString() == Comp);
        Assert.DoesNotContain(Results(await Search("participant")), x => x["record"]?["id"]?.ToString() == Comp);
        await Assert.ThrowsAsync<ApiException>(() => Search("participant", "competition:" + Comp));
    }

    [Fact]
    public async Task ScopesReturnOnlyTheirOwnKindAndGalleryFollowsItsSettings()
    {
        Assert.All(Results(await Search("day", "events")), x => Assert.Equal("event", x["type"]!.ToString()));
        Assert.All(Results(await Search("safety", "competitions")), x => Assert.Equal("competition", x["type"]!.ToString()));
        // competitions are off in the Gallery by default → no competition artworks in Gallery search
        Assert.DoesNotContain(Results(await Search("participant", "gallery")), x => x["type"]!.ToString() == "artwork");
        // the whole-site search still finds them (their competition pages are public)
        Assert.Contains(Results(await Search("participant")), x => x["type"]!.ToString() == "artwork");
        // nothing internal in the payload
        var text = (await Search("participant")).ToJsonString();
        Assert.DoesNotContain("epf", text, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("images/", text);
        Assert.DoesNotContain("mobile", text, StringComparison.OrdinalIgnoreCase);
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
