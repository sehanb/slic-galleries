using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using SLIC.Galleries.Api.Configuration;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Services;
using Xunit;

namespace SLIC.Galleries.Tests;

/// <summary>The server-side image policy: metadata removal (JpegSanitizer) and the accepted-photograph limits (ImageStorage.CheckPhoto).</summary>
public sealed class ImagePolicyTests
{
    // a minimal JPEG marker structure: SOI, APP0 (JFIF), APP1 (EXIF with a GPS pointer), COM, DQT, SOF0, SOS + "scan data", EOI, trailing bytes
    private static byte[] Seg(byte marker, byte[] payload) { var len = payload.Length + 2; return new byte[] { 0xFF, marker, (byte)(len >> 8), (byte)len }.Concat(payload).ToArray(); }
    private static readonly byte[] App0 = Seg(0xE0, "JFIF\0\u0001\u0001\0\0\u0001\0\u0001\0\0"u8.ToArray());
    private static readonly byte[] Exif = Seg(0xE1, "Exif\0\0"u8.ToArray().Concat(new byte[] { 0x49, 0x49, 0x2A, 0, 8, 0, 0, 0, 1, 0, 0x25, 0x88, 4, 0, 1, 0, 0, 0, 26, 0, 0, 0, 0, 0, 0, 0 }).ToArray());
    private static readonly byte[] Com = Seg(0xFE, "taken at home"u8.ToArray());
    private static readonly byte[] Dqt = Seg(0xDB, new byte[65]);
    private static readonly byte[] Sof = Seg(0xC0, new byte[] { 8, 0, 16, 0, 16, 1, 1, 0x11, 0 });
    private static readonly byte[] Sos = Seg(0xDA, new byte[] { 1, 1, 0, 0, 63, 0 });
    private static readonly byte[] Scan = { 0x12, 0x34, 0xFF, 0x00, 0x56, 0xFF, 0xD0, 0x78 };   // stuffed byte and a restart marker
    private static readonly byte[] Eoi = { 0xFF, 0xD9 };
    private static byte[] Jpeg(params byte[][] parts) => new byte[] { 0xFF, 0xD8 }.Concat(parts.SelectMany(p => p)).ToArray();

    [Fact]
    public void ExifGpsCommentsAndTrailingDataAreRemoved_PictureDataKept()
    {
        var input = Jpeg(App0, Exif, Com, Dqt, Sof, Sos, Scan, Eoi, "PK\u0003\u0004 hidden zip"u8.ToArray());
        var clean = JpegSanitizer.Clean(input);
        Assert.Equal(Jpeg(App0, Dqt, Sof, Sos, Scan, Eoi), clean);
        Assert.False(clean.AsSpan().IndexOf("Exif"u8) >= 0);
        Assert.False(clean.AsSpan().IndexOf("taken at home"u8) >= 0);
    }

    [Fact]
    public void NotAJpegOrIncompleteIsRefused()
    {
        Assert.Throws<ApiException>(() => JpegSanitizer.Clean("<?php echo 1; ?>"u8));
        Assert.Throws<ApiException>(() => JpegSanitizer.Clean(Jpeg(App0, Sof, Sos, Scan)));             // no EOI
        Assert.Throws<ApiException>(() => JpegSanitizer.Clean(Jpeg(App0, Sof, Eoi)));                   // no image data
        Assert.Throws<ApiException>(() => JpegSanitizer.Clean(Jpeg(new byte[] { 0xFF, 0xE1, 0x7F, 0xFF }, Eoi)));   // segment longer than the file
    }

    [Fact]
    public void OnlyJpegWithinTheLimitsIsAccepted()
    {
        var images = new ImageStorage(Options.Create(new ImageStorageOptions { RootDirectory = Path.GetTempPath() }), new FakeEnv(), NullLogger<ImageStorage>.Instance);
        Assert.Equal("jpg", images.CheckPhoto(new ImageProbe.Info("jpg", 1600, 1200), 500 * 1024).Extension);
        Assert.Throws<ApiException>(() => images.CheckPhoto(new ImageProbe.Info("png", 800, 600), 100 * 1024));       // PNG / WebP: not accepted
        Assert.Throws<ApiException>(() => images.CheckPhoto(null, 100 * 1024));                                        // unknown format
        Assert.Throws<ApiException>(() => images.CheckPhoto(new ImageProbe.Info("jpg", 1601, 1000), 100 * 1024));      // too wide
        Assert.Throws<ApiException>(() => images.CheckPhoto(new ImageProbe.Info("jpg", 1600, 1200), 501 * 1024));      // larger than 500 KB
        Assert.Throws<ApiException>(() => images.CheckPhoto(new ImageProbe.Info("jpg", 1600, 1200), 0));               // empty
    }

    private sealed class FakeEnv : Microsoft.AspNetCore.Hosting.IWebHostEnvironment
    {
        public string WebRootPath { get; set; } = Path.GetTempPath();
        public Microsoft.Extensions.FileProviders.IFileProvider WebRootFileProvider { get; set; } = null!;
        public string ApplicationName { get; set; } = "tests";
        public Microsoft.Extensions.FileProviders.IFileProvider ContentRootFileProvider { get; set; } = null!;
        public string ContentRootPath { get; set; } = Path.GetTempPath();
        public string EnvironmentName { get; set; } = "Development";
    }
}
