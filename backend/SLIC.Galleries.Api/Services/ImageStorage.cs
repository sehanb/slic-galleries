using System.Collections.Concurrent;
using Microsoft.Extensions.Options;
using SLIC.Galleries.Api.Configuration;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Services;

/* The only code that touches photograph files. Stored paths are relative and start with "images/" (e.g.
   images/events/xmas/approved); the physical folder comes from ImageStorage:RootDirectory. Every path is checked to stay inside
   that folder. A photograph may have a thumbnail next to it: <name>-t.<ext>. Approved folder listings are cached until a change. */
public sealed class ImageStorage
{
    public static readonly string[] Extensions = { "jpg", "jpeg", "png", "webp" };
    private readonly string _root;
    private readonly ILogger<ImageStorage> _log;
    private readonly ConcurrentDictionary<string, IReadOnlySet<string>> _listings = new();
    public ImageStorageOptions Options { get; }

    public ImageStorage(IOptions<ImageStorageOptions> options, IWebHostEnvironment env, ILogger<ImageStorage> log)
    {
        Options = options.Value;
        _root = Paths.Resolve(env.ContentRootPath, Options.RootDirectory);
        _log = log;
        Directory.CreateDirectory(_root);
    }

    /// <summary>"images/…" → physical path inside the image root; anything else (.., absolute, other roots) is refused.</summary>
    public string Physical(string relative)
    {
        var rel = (relative ?? "").Replace('\\', '/').Trim();
        if (!rel.StartsWith("images/", StringComparison.Ordinal) || rel.Contains("..") || rel.Contains(':') || rel.Contains("//"))
            throw new ApiException(400, "Invalid path");
        var full = Path.GetFullPath(Path.Combine(_root, rel["images/".Length..]));
        if (!full.StartsWith(_root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) && full != _root)
            throw new ApiException(400, "Invalid path");
        return full;
    }

    public static string Thumb(string fileName) => System.Text.RegularExpressions.Regex.Replace(fileName, @"(\.[a-z0-9]+)$", "-t$1", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
    public static bool IsPhoto(string fileName) => !fileName.StartsWith('.') && !System.Text.RegularExpressions.Regex.IsMatch(fileName, @"-t\.[a-z0-9]+$", System.Text.RegularExpressions.RegexOptions.IgnoreCase)
        && Extensions.Contains(Path.GetExtension(fileName).TrimStart('.').ToLowerInvariant());

    public bool Exists(string relativePath) => File.Exists(Physical(relativePath));

    public void CreateFolders(GalleryRecord r)
    {
        foreach (var s in Enum.GetValues<PhotoStatus>()) Directory.CreateDirectory(Physical(r.FolderOf(s)));
    }

    /// <summary>File names in an approved folder (cached; cleared by <see cref="Invalidate"/>).</summary>
    public IReadOnlySet<string> Listing(string folder) => _listings.GetOrAdd(folder, f =>
    {
        var dir = Physical(f);
        return Directory.Exists(dir) ? Directory.EnumerateFiles(dir).Select(Path.GetFileName).Where(n => n != null && IsPhoto(n)).ToHashSet()! : new HashSet<string>();
    });

    public void Invalidate(string? folder = null) { if (folder == null) _listings.Clear(); else _listings.TryRemove(folder, out _); }

    /// <summary>The accepted-photograph policy, checked on the server for every upload (photographs, thumbnails, covers, website
    /// images): JPEG only (the browser converts everything), at most MaxUploadBytes, MaxImageSide and MaxImagePixels.
    /// <paramref name="info"/> comes from the real file header (ImageProbe), never from the name or the browser's type.</summary>
    /// <param name="header">a header banner: up to HeaderMaxWidth × HeaderMaxHeight instead of MaxImageSide on both sides</param>
    public ImageProbe.Info CheckPhoto(ImageProbe.Info? info, long length, string what = "photograph", bool header = false)
    {
        if (length <= 0) throw new ApiException(400, $"The {what} is empty.", "INVALID_IMAGE");
        if (length > Options.MaxUploadBytes) throw new ApiException(400, $"The {what} is larger than {Options.MaxUploadBytes / 1024} KB.", "IMAGE_TOO_LARGE");
        if (info == null || info.Extension != "jpg") throw new ApiException(400, $"Only JPEG {what}s are accepted. Please upload through the application, which converts photographs automatically.", "INVALID_IMAGE");
        if (header)
        {
            if (info.Width < 1 || info.Height < 1 || info.Width > Options.HeaderMaxWidth || info.Height > Options.HeaderMaxHeight)
                throw new ApiException(400, $"The {what} can be at most {Options.HeaderMaxWidth} × {Options.HeaderMaxHeight} pixels.", "IMAGE_TOO_LARGE");
        }
        else if (info.Width < 1 || info.Height < 1 || info.Width > Options.MaxImageSide || info.Height > Options.MaxImageSide || (long)info.Width * info.Height > Options.MaxImagePixels)
            throw new ApiException(400, $"The {what} can be at most {Options.MaxImageSide} pixels on a side.", "IMAGE_TOO_LARGE");
        return info;
    }

    /// <summary>Writes an upload under a name chosen by the API (never the client's name). JPEGs are rewritten without metadata
    /// (EXIF / GPS / XMP / comments / trailing data) and must be structurally valid — see JpegSanitizer.</summary>
    public async Task SaveAsync(string folder, string fileName, Stream content, CancellationToken ct)
    {
        var dest = Physical(folder + "/" + fileName);
        Directory.CreateDirectory(Path.GetDirectoryName(dest)!);
        if (System.Text.RegularExpressions.Regex.IsMatch(fileName, @".jpe?g$", System.Text.RegularExpressions.RegexOptions.IgnoreCase))
        {
            using var ms = new MemoryStream();
            await content.CopyToAsync(ms, ct);   // bounded: MaxUploadBytes was checked before
            var clean = JpegSanitizer.Clean(ms.GetBuffer().AsSpan(0, (int)ms.Length));
            await using var fj = new FileStream(dest, FileMode.CreateNew, FileAccess.Write, FileShare.None, 81920, useAsync: true);
            await fj.WriteAsync(clean, ct);
        }
        else
        {
            await using var fs = new FileStream(dest, FileMode.CreateNew, FileAccess.Write, FileShare.None, 81920, useAsync: true);
            await content.CopyToAsync(fs, ct);
        }
        Invalidate(folder);
    }

    /// <summary>Moves a photograph and its thumbnail between folders. Returns an undo action (used when saving the tables fails).</summary>
    public Action Move(string fromFolder, string toFolder, string fileName)
    {
        var moves = new[] { fileName, Thumb(fileName) }
            .Select(n => (from: Physical(fromFolder + "/" + n), to: Physical(toFolder + "/" + n)))
            .Where(m => File.Exists(m.from)).ToList();
        if (moves.Count == 0) throw new ApiException(409, "The photograph file is missing from its folder");
        var done = new List<(string from, string to)>();
        try
        {
            foreach (var m in moves)
            {
                if (File.Exists(m.to)) throw new ApiException(409, "A file with this name is already in the destination folder");
                Directory.CreateDirectory(Path.GetDirectoryName(m.to)!);
                File.Move(m.from, m.to);
                done.Add(m);
            }
        }
        catch { Undo(done); throw; }
        Invalidate(fromFolder); Invalidate(toFolder);
        return () => { Undo(done); Invalidate(fromFolder); Invalidate(toFolder); };
    }

    private void Undo(List<(string from, string to)> done)
    {
        foreach (var (from, to) in Enumerable.Reverse(done))
        {
            try { File.Move(to, from); }
            catch (Exception ex) { _log.LogCritical(ex, "Could not move {To} back to {From}", to, from); }
        }
    }

    public void Delete(string folder, string fileName)
    {
        foreach (var n in new[] { fileName, Thumb(fileName) })
        {
            var p = Physical(folder + "/" + n);
            try { if (File.Exists(p)) File.Delete(p); }
            catch (Exception ex) { _log.LogError(ex, "Could not delete {File}; the record is already removed", p); }
        }
        Invalidate(folder);
    }

    /// <summary>Saves an upload under a hidden temporary name in <paramref name="folder"/> (ignored by listings); returns its relative path.</summary>
    public async Task<string> StageAsync(string folder, string extension, Stream content, CancellationToken ct)
    {
        var name = $".m-{Guid.NewGuid():N}.{extension}";
        await SaveAsync(folder, name, content, ct);
        return folder + "/" + name;
    }

    /// <summary>Renames a staged file (same folder) to its final name — a fast metadata operation, safe inside a database
    /// transaction. Refuses to overwrite.</summary>
    public void Place(string stagedRelative, string folder, string fileName)
    {
        var dest = Physical(folder + "/" + fileName);
        if (File.Exists(dest)) throw new ApiException(409, "A file with this name is already in the destination folder");
        File.Move(Physical(stagedRelative), dest);
        Invalidate(folder);
    }

    /// <summary>Puts staged files in place of a photograph (and its thumbnail), possibly in another folder / under another name.
    /// The old files are first set aside (renamed, not deleted), so <c>Undo</c> restores exactly what was there; <c>Commit</c>
    /// removes the set-aside files once the tables are saved. A failure part-way undoes itself before throwing.</summary>
    public (Action Undo, Action Commit) Swap(string oldFolder, string oldName, string newFolder, string newName, string stagedMain, string? stagedThumb)
    {
        var tag = Guid.NewGuid().ToString("N")[..10];
        var aside = new List<(string orig, string bak)>(); var created = new List<string>();
        void Undo()
        {
            foreach (var c in created) { try { if (File.Exists(c)) File.Delete(c); } catch (Exception ex) { _log.LogCritical(ex, "Could not remove {File} while undoing a replacement", c); } }
            foreach (var (orig, bak) in Enumerable.Reverse(aside)) { try { File.Move(bak, orig); } catch (Exception ex) { _log.LogCritical(ex, "Could not restore {File}", orig); } }
            Invalidate(oldFolder); Invalidate(newFolder);
        }
        try
        {
            foreach (var n in new[] { oldName, Thumb(oldName) })
            {
                var p = Physical(oldFolder + "/" + n);
                if (!File.Exists(p)) continue;
                var bak = Physical(oldFolder + "/.bak-" + tag + "-" + n);
                File.Move(p, bak); aside.Add((p, bak));
            }
            var dest = Physical(newFolder + "/" + newName);
            if (File.Exists(dest)) throw new ApiException(409, "A file with this name is already in the destination folder");
            Directory.CreateDirectory(Path.GetDirectoryName(dest)!);
            File.Move(Physical(stagedMain), dest); created.Add(dest);
            if (stagedThumb != null) { var t = Physical(newFolder + "/" + Thumb(newName)); if (!File.Exists(t)) { File.Move(Physical(stagedThumb), t); created.Add(t); } }
        }
        catch { Undo(); throw; }
        Invalidate(oldFolder); Invalidate(newFolder);
        return (Undo, () => { foreach (var (_, bak) in aside) { try { File.Delete(bak); } catch (Exception ex) { _log.LogError(ex, "Could not remove the replaced file {File}", bak); } } });
    }

    public void DeleteIfExists(string relativePath) { try { var p = Physical(relativePath); if (File.Exists(p)) File.Delete(p); } catch (Exception ex) { _log.LogError(ex, "Cleanup failed for {Path}", relativePath); } }

    public static string ContentType(string fileName) => Path.GetExtension(fileName).ToLowerInvariant() switch
    {
        ".png" => "image/png", ".webp" => "image/webp", ".svg" => "image/svg+xml", ".gif" => "image/gif", ".ico" => "image/x-icon", _ => "image/jpeg"
    };
}
