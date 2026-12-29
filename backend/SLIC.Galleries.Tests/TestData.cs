namespace SLIC.Galleries.Tests;

/// <summary>Each test works on its own copy of the real data/ and a small images/ tree — never on the project's files.</summary>
public sealed class TestData : IDisposable
{
    public static readonly string RepoRoot = FindRepoRoot();
    public string Root { get; } = Path.Combine(Path.GetTempPath(), "slic-galleries-tests", Guid.NewGuid().ToString("N"));
    public string DataDir => Path.Combine(Root, "data");
    public string ImagesDir => Path.Combine(Root, "images");

    public TestData(bool withImages = false)
    {
        Directory.CreateDirectory(DataDir);
        foreach (var f in Directory.GetFiles(Path.Combine(RepoRoot, "data"), "GALLERY_*.json")) File.Copy(f, Path.Combine(DataDir, Path.GetFileName(f)));
        // test-only sample administrators (SAMPLE-RS …): the real data keeps only the actual administrators
        foreach (var f in Directory.GetFiles(Path.Combine(RepoRoot, "tests", "fixtures"), "GALLERY_*.json")) File.Copy(f, Path.Combine(DataDir, Path.GetFileName(f)), true);
        Directory.CreateDirectory(ImagesDir);
    }

    /// <summary>Copies one record's folder tree (pending / approved / rejected) from the real images/.</summary>
    public void CopyImages(string relativeFolder)
    {
        var src = Path.Combine(RepoRoot, relativeFolder);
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
        while (d != null && !File.Exists(Path.Combine(d.FullName, "data", "GALLERY_EVENTS.json"))) d = d.Parent;
        return d?.FullName ?? throw new InvalidOperationException("Repository root not found");
    }

    public void Dispose() { try { Directory.Delete(Root, true); } catch { } }
}
