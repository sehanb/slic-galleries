using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using SLIC.Galleries.Api.Configuration;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Services;

namespace SLIC.Galleries.Tests;

/// <summary>Purpose-specific API limits: photographs ≤ 1600 px and ≤ 500 KB; header banners up to 2000 × 1000.</summary>
public class ImagePurposeTests : IDisposable
{
    private readonly TestData _t = new();
    private readonly ImageStorage _images;
    public ImagePurposeTests() => _images = new ImageStorage(Options.Create(new ImageStorageOptions { RootDirectory = _t.ImagesDir }), new Env(_t.Root), NullLogger<ImageStorage>.Instance);
    public void Dispose() => _t.Dispose();

    private static ImageProbe.Info Jpg(int w, int h) => new("jpg", w, h);

    [Theory]
    [InlineData(1200, 1600)] [InlineData(1600, 1200)] [InlineData(1600, 1600)] [InlineData(1000, 750)]
    public void PhotographsUpTo1600AreAccepted(int w, int h) => _images.CheckPhoto(Jpg(w, h), 300 * 1024);

    [Fact]
    public void LargerPhotographsAndFilesAreRefused()
    {
        Assert.Throws<ApiException>(() => _images.CheckPhoto(Jpg(2048, 1536), 300 * 1024));
        Assert.Throws<ApiException>(() => _images.CheckPhoto(Jpg(2000, 250), 100 * 1024));          // a banner is not a photograph
        Assert.Throws<ApiException>(() => _images.CheckPhoto(Jpg(1600, 1200), 501 * 1024));         // over 500 KB
    }

    [Fact]
    public void HeaderBannersMayBeWider()
    {
        _images.CheckPhoto(Jpg(2000, 250), 100 * 1024, "header image", header: true);
        _images.CheckPhoto(Jpg(2000, 600), 200 * 1024, "header image", header: true);
        Assert.Throws<ApiException>(() => _images.CheckPhoto(Jpg(2400, 300), 100 * 1024, "header image", header: true));
        Assert.Throws<ApiException>(() => _images.CheckPhoto(Jpg(2000, 1200), 200 * 1024, "header image", header: true));
        Assert.Throws<ApiException>(() => _images.CheckPhoto(Jpg(2000, 250), 501 * 1024, "header image", header: true));
    }

    /// <summary>The files produced by the browser pipeline (written by the Chrome check, when present) pass the API rules.</summary>
    [Fact]
    public async Task BrowserPipelineOutputsPassTheApiRules()
    {
        var dir = Environment.GetEnvironmentVariable("SLIC_PIPELINE_OUT");
        if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) return;
        foreach (var f in Directory.GetFiles(dir, "*.jpg"))
        {
            var b = await File.ReadAllBytesAsync(f);
            var header = Path.GetFileName(f) is "slider-banner.jpg" or "page-header.jpg";
            _images.CheckPhoto(await ImageProbe.ReadAsync(new MemoryStream(b), default), b.Length, "image", header);
        }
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
