using System.Security.Claims;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using SLIC.Galleries.Api.Configuration;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Services;

namespace SLIC.Galleries.Tests;

/// <summary>Slider header banners (2000 × 250, 8:1) have their own size rule (≥ 1200 × 150); other website images are unchanged.</summary>
public class HeaderImageTests : IDisposable
{
    private readonly TestData _t = new();
    private readonly ContentService _content;
    private static readonly ClaimsPrincipal Admin = new(new ClaimsIdentity(new[] { new Claim(UserClaims.Role, "admin"), new Claim(UserClaims.Name, "T1") }, "t", UserClaims.Name, UserClaims.Role));

    public HeaderImageTests()
    {
        var db = new JsonGalleryData(_t.DataDir, NullLogger<JsonGalleryData>.Instance);
        var images = new ImageStorage(Options.Create(new ImageStorageOptions { RootDirectory = _t.ImagesDir }), new Env(_t.Root), NullLogger<ImageStorage>.Instance);
        _content = new ContentService(db, images);
    }
    public void Dispose() => _t.Dispose();

    private const string Banner = @"D:\Users\32575\Downloads\Childrens_Day_Slider_Header_2000x250.jpg";
    /// <summary>The supplied banner with only its frame header (SOF) dimensions changed: what the probe and the rules read.</summary>
    private static byte[] Jpeg(int w, int h)
    {
        var b = File.ReadAllBytes(Banner);
        for (var i = 2; i + 8 < b.Length; i++)
            if (b[i] == 0xFF && b[i + 1] is 0xC0 or 0xC1 or 0xC2)
            { b[i + 5] = (byte)(h >> 8); b[i + 6] = (byte)h; b[i + 7] = (byte)(w >> 8); b[i + 8] = (byte)w; return b; }
        throw new InvalidOperationException("no SOF marker");
    }

    private Task<object> Upload(byte[] b, bool header) => _content.UploadSliderImageAsync("HOME", "banner.jpg", new MemoryStream(b), b.Length, Admin, default, header);

    [Fact]
    public async Task RecommendedBannerIsAcceptedAsHeader()
    {
        var r = System.Text.Json.JsonSerializer.SerializeToNode(await Upload(await File.ReadAllBytesAsync(Banner), header: true))!;
        var saved = ImageProbe.Read(await File.ReadAllBytesAsync(Directory.GetFiles(_t.Root, r["file_name"]!.ToString(), SearchOption.AllDirectories).Single()))!;
        Assert.Equal((2000, 250), (saved.Width, saved.Height));   // stored as uploaded: not cropped, scaled or distorted
    }

    [Fact]
    public async Task SmallBannerIsRejectedWithAClearMessage()
    {
        var e = await Assert.ThrowsAsync<ApiException>(() => Upload(Jpeg(1000, 125), header: true));
        Assert.Contains("at least 1200 px wide and 150 px high", e.Message);
        e = await Assert.ThrowsAsync<ApiException>(() => Upload(Jpeg(2000, 140), header: true));
        Assert.Contains("1200 px wide and 150 px high", e.Message);
    }

    [Fact]
    public async Task OrdinaryWebsiteImagesKeepTheirRules()
    {
        await Upload(Jpeg(1000, 125), header: false);   // the header rule does not apply to other website images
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
