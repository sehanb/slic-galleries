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

/// <summary>Public Gallery Settings: Gallery sources, the collection filter and the navigation summary (scratch copies of the fixtures).</summary>
public class GallerySettingsTests : IDisposable
{
    private readonly TestData _t = new();
    private readonly JsonGalleryData _db;
    private readonly PublicService _public;

    public GallerySettingsTests()
    {
        _db = new JsonGalleryData(_t.DataDir, NullLogger<JsonGalleryData>.Instance);
        var images = new ImageStorage(Options.Create(new ImageStorageOptions { RootDirectory = _t.ImagesDir }), new Env(_t.Root), NullLogger<ImageStorage>.Instance);
        _public = new PublicService(_db, images, new OrganisationService(_db));
        foreach (var r in _db.CompetitionsAsync().Result.Cast<GalleryRecord>().Concat(_db.EventsAsync().Result)) _t.CopyImages(r.ApprovedFolderPath);
    }
    public void Dispose() => _t.Dispose();

    private Task Set(string key, string value) => _db.WriteAsync(async w => { await w.SaveSettingAsync(new GallerySetting { SettingKey = key, SettingValue = value, UpdatedAt = Clock.Now() }); return 0; });
    private async Task<(int total, HashSet<string> kinds)> Photos(string? source = null, string? branch = null)
    {
        var j = JsonSerializer.SerializeToNode(await _public.PhotosAsync(new(null, null, branch, null, null, null, null, 0, 100, Source: source)))!;
        return ((int)j["total"]!, j["photos"]!.AsArray().Select(p => p!["kind"]!.ToString()).ToHashSet());
    }
    private async Task<JsonObject> Nav() => JsonSerializer.SerializeToNode(await _public.NavigationAsync())!.AsObject();

    [Fact]
    public async Task DefaultsKeepTheGalleryAsItWasEventsOnly()
    {
        var s = await _db.SettingsAsync();
        Assert.True(SettingKeys.Bool(s, SettingKeys.ShowBranchExplorer));
        Assert.False(SettingKeys.Bool(s, SettingKeys.IncludeInternalInGallery));
        Assert.False(SettingKeys.Bool(s, SettingKeys.IncludeOpenInGallery));
        var (_, kinds) = await Photos();
        Assert.Equal(new HashSet<string> { "event" }, kinds);
        Assert.Equal(new[] { "events" }, (await Nav())["gallery_sources"]!.AsObject().Select(x => x.Key));
    }

    [Fact]
    public async Task CompetitionSourcesAreIncludedIndependentlyAndCanBeFiltered()
    {
        var (events, _) = await Photos();
        await Set(SettingKeys.IncludeOpenInGallery, "true");
        var (withOpen, k1) = await Photos();
        Assert.Contains("open", k1); Assert.DoesNotContain("internal", k1); Assert.True(withOpen > events);
        await Set(SettingKeys.IncludeInternalInGallery, "true");
        var (all, k2) = await Photos();
        Assert.Contains("internal", k2); Assert.True(all > withOpen);
        var nav = await Nav(); var src = nav["gallery_sources"]!.AsObject();
        Assert.Equal(all, src.Sum(x => (int)x.Value!));                                   // the counts add up to the whole Gallery
        foreach (var (key, kind) in new[] { ("events", "event"), ("open", "open"), ("internal", "internal") })
        {
            var (n, kinds) = await Photos(key);
            Assert.Equal((int)src[key]!, n); Assert.Equal(new HashSet<string> { kind }, kinds);
        }
        // open competition entries have no branch: a branch filter never shows them
        var b = (await _db.BranchesAsync()).First().BranchId;
        Assert.DoesNotContain("open", (await Photos(branch: b)).kinds);
        // switching a source off removes it again
        await Set(SettingKeys.IncludeOpenInGallery, "false");
        Assert.DoesNotContain("open", (await Photos()).kinds);
        Assert.Equal(0, (await Photos("open")).total);                                   // a disabled source cannot be requested
    }

    [Fact]
    public async Task NavigationFollowsPublicationNotSubmissionDates()
    {
        Assert.True((bool)(await Nav())["events"]!);
        // every event unpublished → no Events in the navigation; competitions unaffected
        var ids = (await _db.EventsAsync()).Select(e => e.EventId).ToList();
        await _db.WriteAsync(async w => { foreach (var id in ids) { var e = (await w.RecordAsync(SubmissionKind.Event, id))!; e.PublishStatus = "UNPUBLISHED"; await w.SaveRecordAsync(e); } return 0; });
        var nav = await Nav();
        Assert.False((bool)nav["events"]!);
        Assert.True((bool)nav["open_competitions"]! || (bool)nav["internal_competitions"]!);
        Assert.Equal(0, (await Photos()).total);                                         // nothing unpublished in the Gallery
        // one event published again (submission period long closed) → Events is back
        await _db.WriteAsync(async w => { var e = (await w.RecordAsync(SubmissionKind.Event, ids[0]))!; e.PublishStatus = "PUBLISHED"; e.SubmissionEndAt = "2020-01-01T00:00"; await w.SaveRecordAsync(e); return 0; });
        Assert.True((bool)(await Nav())["events"]!);
    }

    [Fact]
    public void SettingsAreValidatedAndVisibleWithTheirDefaults()
    {
        var admin = new System.Security.Claims.ClaimsPrincipal(new System.Security.Claims.ClaimsIdentity(new[] { new System.Security.Claims.Claim(UserClaims.Role, "admin") }, "t", UserClaims.Name, UserClaims.Role));
        var v = RecordService.VisibleSettings(Array.Empty<GallerySetting>(), admin);
        Assert.Equal("true", v[SettingKeys.ShowBranchExplorer]); Assert.Equal("false", v[SettingKeys.IncludeOpenInGallery]); Assert.Equal("false", v[SettingKeys.IncludeInternalInGallery]);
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
