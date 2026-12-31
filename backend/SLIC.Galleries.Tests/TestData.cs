namespace SLIC.Galleries.Tests;

/// <summary>Each test works on its own copy of the anonymised test dataset (tests/fixtures/data — no real employees, EPF numbers,
/// contact details or secrets) and a small images/ tree, through the file-based test double (Support/JsonGalleryData).
/// The application itself stores business data in Oracle only; tests never touch Oracle or business data.</summary>
public sealed class TestData : IDisposable
{
    public static readonly string RepoRoot = FindRepoRoot();
    public string Root { get; } = Path.Combine(Path.GetTempPath(), "slic-galleries-tests", Guid.NewGuid().ToString("N"));
    public string DataDir => Path.Combine(Root, "data");
    public string ImagesDir => Path.Combine(Root, "images");

    public TestData(bool withImages = false)
    {
        Directory.CreateDirectory(DataDir);
        foreach (var f in Directory.GetFiles(Path.Combine(RepoRoot, "tests", "fixtures", "data"), "GALLERY_*.json")) File.Copy(f, Path.Combine(DataDir, Path.GetFileName(f)));
        Directory.CreateDirectory(ImagesDir);
    }

    /// <summary>Copies one record's folder tree (pending / approved / rejected) from the small fixture copies in tests/fixtures/images
    /// (runtime gallery photographs are not part of the repository).</summary>
    public void CopyImages(string relativeFolder)
    {
        var src = Path.Combine(RepoRoot, "tests", "fixtures", relativeFolder);
        var dst = Path.Combine(Root, relativeFolder);
        foreach (var f in Directory.Exists(src) ? Directory.GetFiles(src, "*", SearchOption.AllDirectories) : Array.Empty<string>())
        {
            var to = Path.Combine(dst, Path.GetRelativePath(src, f));
            Directory.CreateDirectory(Path.GetDirectoryName(to)!);
            File.Copy(f, to);
        }
    }

    private static string FindRepoRoot()
    {
        var d = new DirectoryInfo(AppContext.BaseDirectory);
        while (d != null && !File.Exists(Path.Combine(d.FullName, "SLIC.Galleries.sln"))) d = d.Parent;
        return d?.FullName ?? throw new InvalidOperationException("Repository root not found");
    }

    public void Dispose() { try { Directory.Delete(Root, true); } catch { } }
}
