using System.Buffers.Binary;

namespace SLIC.Galleries.Api.Helpers;

/// <summary>Reads the real format and pixel size from an image's header (never trusts the file name or the browser's type).</summary>
public static class ImageProbe
{
    public sealed record Info(string Extension, int Width, int Height);

    public static async Task<Info?> ReadAsync(Stream s, CancellationToken ct)
    {
        var head = new byte[64 * 1024];
        var n = 0;
        while (n < head.Length) { var r = await s.ReadAsync(head.AsMemory(n), ct); if (r == 0) break; n += r; }
        s.Position = 0;
        return Read(head.AsSpan(0, n));
    }

    public static Info? Read(ReadOnlySpan<byte> b)
    {
        if (b.Length > 24 && b[0] == 0x89 && b[1] == 0x50 && b[2] == 0x4E && b[3] == 0x47)
            return new Info("png", BinaryPrimitives.ReadInt32BigEndian(b[16..]), BinaryPrimitives.ReadInt32BigEndian(b[20..]));
        if (b.Length > 30 && b[..4].SequenceEqual("RIFF"u8) && b[8..12].SequenceEqual("WEBP"u8))
        {
            var chunk = b[12..16];
            if (chunk.SequenceEqual("VP8X"u8)) return new Info("webp", 1 + (b[24] | b[25] << 8 | b[26] << 16), 1 + (b[27] | b[28] << 8 | b[29] << 16));
            if (chunk.SequenceEqual("VP8L"u8)) { var v = BinaryPrimitives.ReadUInt32LittleEndian(b[21..]); return new Info("webp", (int)(v & 0x3FFF) + 1, (int)((v >> 14) & 0x3FFF) + 1); }
            if (chunk.SequenceEqual("VP8 "u8)) return new Info("webp", BinaryPrimitives.ReadUInt16LittleEndian(b[26..]) & 0x3FFF, BinaryPrimitives.ReadUInt16LittleEndian(b[28..]) & 0x3FFF);
            return null;
        }
        if (b.Length > 4 && b[0] == 0xFF && b[1] == 0xD8)
        {
            var i = 2;
            while (i + 9 < b.Length)
            {
                if (b[i] != 0xFF) { i++; continue; }
                var marker = b[i + 1];
                if (marker is 0xD8 or 0x01 or (>= 0xD0 and <= 0xD7)) { i += 2; continue; }
                var len = BinaryPrimitives.ReadUInt16BigEndian(b[(i + 2)..]);
                if (marker is >= 0xC0 and <= 0xCF && marker != 0xC4 && marker != 0xC8 && marker != 0xCC)
                    return new Info("jpg", BinaryPrimitives.ReadUInt16BigEndian(b[(i + 7)..]), BinaryPrimitives.ReadUInt16BigEndian(b[(i + 5)..]));
                i += 2 + len;
            }
        }
        return null;
    }
}
