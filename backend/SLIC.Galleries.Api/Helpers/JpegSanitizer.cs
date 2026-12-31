namespace SLIC.Galleries.Api.Helpers;

/* Server-side metadata policy for uploaded JPEGs. The browser already re-encodes every photograph (no EXIF / GPS), but a
   client can bypass the browser, so the API rewrites every stored JPEG through this filter:
     • the marker structure is checked (SOI first, every segment length inside the file, a scan, EOI at the end) — a file
       that is not a well-formed JPEG is refused;
     • APP1–APP13, APP15 (EXIF, GPS, XMP, ICC-less vendor data, Photoshop IRB…) and COM (comments) segments are removed;
       APP0 (JFIF) and APP14 (Adobe colour transform — needed to show some JPEGs correctly) are kept;
     • anything after the final EOI marker (appended data, "polyglot" payloads) is dropped.
   This is a marker-level filter, not an image decoder: it does not prove that the compressed picture data decodes. Full
   decoding on the server would need an image library (see database/reports/security-verification.md). */
public static class JpegSanitizer
{
    public static byte[] Clean(ReadOnlySpan<byte> b)
    {
        if (b.Length < 4 || b[0] != 0xFF || b[1] != 0xD8) throw new ApiException(400, "The photograph is not a valid JPEG image.", "INVALID_IMAGE");
        var end = b.LastIndexOf(stackalloc byte[] { 0xFF, 0xD9 });
        if (end < 0) throw new ApiException(400, "The photograph is incomplete.", "INVALID_IMAGE");
        var outp = new MemoryStream(b.Length);
        outp.Write(b[..2]);
        var i = 2; var scan = false;
        while (i + 4 <= b.Length)
        {
            if (b[i] != 0xFF) throw new ApiException(400, "The photograph is not a valid JPEG image.", "INVALID_IMAGE");
            var m = b[i + 1];
            if (m == 0xFF) { i++; continue; }                                    // fill bytes
            if (m == 0xD9) break;
            var len = b[i + 2] << 8 | b[i + 3];
            if (len < 2 || i + 2 + len > b.Length) throw new ApiException(400, "The photograph is not a valid JPEG image.", "INVALID_IMAGE");
            var seg = b.Slice(i, 2 + len);
            var drop = (m >= 0xE1 && m <= 0xED) || m == 0xEF || m == 0xFE;
            if (!drop) outp.Write(seg);
            i += 2 + len;
            if (m == 0xDA) { scan = true; outp.Write(b[i..(end + 2)]); break; }   // first scan: picture data (and any later scans) up to the final EOI
        }
        if (!scan) throw new ApiException(400, "The photograph has no image data.", "INVALID_IMAGE");
        return outp.ToArray();
    }
}
