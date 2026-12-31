using System.Security.Cryptography;
using System.Text;
using Oracle.ManagedDataAccess.Client;
using SLIC.Galleries.Api.Data.Oracle;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Migration;

/* REPORT ONLY — never deletes, moves or changes a file. Compares the photograph folders with the Oracle records:
     • orphaned files: on disk in a record's pending / approved / rejected folder but referenced by no submission row
     • missing files: referenced by a submission row but not on disk in the folder of its status
     • abandoned temporary files: staged uploads (.m-*) and set-aside replacements (.bak-*) older than one hour
     • duplicate files: identical content (size + SHA-256) stored more than once
     • legacy policy: photographs larger than 800 KB or 2048 px, and JPEGs that still carry EXIF — with or without GPS
   Writes database/reports/files-<UTC time>.md (relative paths and counts only). Cleaning up is a separate, approved step. */
static class Files
{
    public static async Task<int> RunAsync(OracleConnection db, string imagesRoot, string reportDir)
    {
        var records = (await Validate.ReadAllAsync(db, OracleMap.Of<GalleryEvent>())).Cast<GalleryRecord>()
            .Concat((await Validate.ReadAllAsync(db, OracleMap.Of<Competition>())).Cast<GalleryRecord>()).ToList();
        var subs = new List<Submission>();
        foreach (var t in new[] { typeof(EventSubmission), typeof(InternalSubmission), typeof(OpenSubmission) }) subs.AddRange((await Validate.ReadAllAsync(db, OracleMap.Of(t))).Cast<Submission>());
        string Abs(string rel) => Path.Combine(imagesRoot, rel["images/".Length..].Replace('/', Path.DirectorySeparatorChar));
        bool Thumb(string n) => System.Text.RegularExpressions.Regex.IsMatch(n, @"-t\.[a-z0-9]+$", System.Text.RegularExpressions.RegexOptions.IgnoreCase);

        var orphans = new List<string>(); var missing = new List<string>(); var wrong = new List<string>(); var temp = new List<string>();
        var large = new List<string>(); var exif = new List<string>(); var gps = new List<string>(); var files = new List<string>();
        foreach (var r in records)
        {
            var mine = subs.Where(s => s.ParentId == r.Id && (s is EventSubmission) == (r is GalleryEvent) && (r is not Competition c || (s is OpenSubmission) == (c.Kind == SubmissionKind.Open))).ToList();
            foreach (var st in Enum.GetValues<PhotoStatus>())
            {
                var folder = r.FolderOf(st); var dir = Abs(folder);
                var refs = mine.SelectMany(s => s.Images(st).Select(i => i.FileName)).ToHashSet(StringComparer.OrdinalIgnoreCase);
                var onDisk = Directory.Exists(dir) ? Directory.GetFiles(dir).Select(Path.GetFileName).ToList() : new List<string?>();
                foreach (var n in onDisk.OfType<string>())
                {
                    var rel = folder + "/" + n;
                    if (n.StartsWith(".m-") || n.StartsWith(".bak-")) { if (File.GetLastWriteTimeUtc(Path.Combine(dir, n)) < DateTime.UtcNow.AddHours(-1)) temp.Add(rel); continue; }
                    if (Thumb(n)) continue;
                    files.Add(Path.Combine(dir, n));
                    if (!refs.Contains(n) && r.CoverImagePath != rel && r.BannerImagePath != rel) orphans.Add(rel);
                }
                foreach (var n in refs.Where(n => !onDisk.Contains(n, StringComparer.OrdinalIgnoreCase)))
                {
                    var elsewhere = Enum.GetValues<PhotoStatus>().Where(o => o != st).FirstOrDefault(o => File.Exists(Path.Combine(Abs(r.FolderOf(o)), n)));
                    (elsewhere != default || File.Exists(Path.Combine(Abs(r.FolderOf(PhotoStatus.Pending)), n)) && st != PhotoStatus.Pending ? wrong : missing).Add($"{folder}/{n}");
                }
            }
        }
        foreach (var f in files)
        {
            var b = await File.ReadAllBytesAsync(f);
            var info = ImageProbe.Read(b.AsSpan(0, Math.Min(b.Length, 64 * 1024)));
            var rel = "images/" + Path.GetRelativePath(imagesRoot, f).Replace('\\', '/');
            if (b.Length > 800 * 1024 || (info != null && Math.Max(info.Width, info.Height) > 2048)) large.Add($"{rel} ({b.Length / 1024} KB{(info != null ? $", {info.Width}×{info.Height}" : "")})");
            var (hasExif, hasGps) = ExifOf(b);
            if (hasGps) gps.Add(rel); else if (hasExif) exif.Add(rel);
        }
        var dup = files.GroupBy(f => new FileInfo(f).Length).Where(g => g.Count() > 1)
            .SelectMany(g => g.GroupBy(f => Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(f))))).Where(g => g.Count() > 1)
            .Select(g => string.Join(" = ", g.Select(f => "images/" + Path.GetRelativePath(imagesRoot, f).Replace('\\', '/')))).ToList();

        var md = new StringBuilder($"# Photograph files — {DateTime.UtcNow:yyyy-MM-dd HH:mm} UTC (report only, nothing changed)\n\n");
        void Sec(string title, List<string> L) { md.AppendLine($"## {title}: {L.Count}"); foreach (var x in L.Take(500)) md.AppendLine("- " + x); if (L.Count > 500) md.AppendLine($"- … {L.Count - 500} more"); md.AppendLine(); Console.WriteLine($"{title,-48} {L.Count}"); }
        Console.WriteLine($"photographs on disk: {files.Count}");
        md.AppendLine($"Photographs on disk (without thumbnails): {files.Count}\n");
        Sec("Orphaned files (no submission row)", orphans);
        Sec("Missing files (row without file)", missing);
        Sec("File in another status folder than its row", wrong);
        Sec("Abandoned temporary files (> 1 hour)", temp);
        Sec("Duplicate content", dup);
        Sec("Larger than 800 KB or 2048 px (legacy uploads)", large);
        Sec("JPEG with EXIF location (GPS)", gps);
        Sec("JPEG with other EXIF metadata", exif);
        Directory.CreateDirectory(reportDir);
        var file = Path.Combine(reportDir, $"files-{DateTime.UtcNow:yyyyMMdd-HHmm}.md");
        await File.WriteAllTextAsync(file, md.ToString());
        Console.WriteLine("Report: " + file);
        return 0;
    }

    /// <summary>Does this JPEG carry an EXIF block, and does that block point to GPS data (TIFF IFD0 tag 0x8825)?</summary>
    public static (bool exif, bool gps) ExifOf(byte[] b)
    {
        if (b.Length < 4 || b[0] != 0xFF || b[1] != 0xD8) return (false, false);
        var i = 2;
        while (i + 4 <= b.Length && b[i] == 0xFF)
        {
            var m = b[i + 1]; var len = b[i + 2] << 8 | b[i + 3];
            if (m == 0xDA || len < 2) break;
            if (m == 0xE1 && len > 14 && i + 2 + len <= b.Length && b.AsSpan(i + 4, 6).SequenceEqual("Exif\0\0"u8))
            {
                var t = i + 10; var le = b[t] == 0x49;
                int U16(int p) => le ? b[p] | b[p + 1] << 8 : b[p] << 8 | b[p + 1];
                int U32(int p) => le ? b[p] | b[p + 1] << 8 | b[p + 2] << 16 | b[p + 3] << 24 : b[p] << 24 | b[p + 1] << 16 | b[p + 2] << 8 | b[p + 3];
                var ifd = t + U32(t + 4);
                if (ifd + 2 > i + 2 + len) return (true, false);
                var n = U16(ifd);
                for (var k = 0; k < n && ifd + 2 + k * 12 + 2 <= i + 2 + len; k++) if (U16(ifd + 2 + k * 12) == 0x8825) return (true, true);
                return (true, false);
            }
            i += 2 + len;
        }
        return (false, false);
    }
}
