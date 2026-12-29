using System.Text.RegularExpressions;

namespace SLIC.Galleries.Api.Helpers;

/// <summary>A business error with its HTTP status; turned into { "error": "…" } by the error middleware in Program.cs.</summary>
public sealed class ApiException(int status, string message, string? code = null, System.Text.Json.Nodes.JsonObject? details = null) : Exception(message)
{
    public int Status { get; } = status;
    /// <summary>Optional machine-readable category (e.g. COST_CENTER_NOT_FOUND), returned as { "code" }.</summary>
    public string? Code { get; } = code;
    /// <summary>Optional structured values merged into the error body (e.g. the upload limit figures with UPLOAD_LIMIT_EXCEEDED).</summary>
    public System.Text.Json.Nodes.JsonObject? Details { get; } = details;
}

public static class Clock
{
    private static readonly TimeSpan SriLanka = TimeSpan.FromHours(5.5);
    private static long _last;

    /// <summary>Sri Lanka time, ISO 8601 (e.g. 2026-12-22T10:15:00+05:30) — the format the data already uses.</summary>
    public static string Now() => DateTimeOffset.UtcNow.ToOffset(SriLanka).ToString("yyyy-MM-ddTHH:mm:sszzz");

    /// <summary>Version stamp for rows edited concurrently (milliseconds, always later than the previous stamp of this process).</summary>
    public static string Stamp()
    {
        lock (Gate)
        {
            var t = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            if (t <= _last) t = _last + 1;
            _last = t;
            return DateTimeOffset.FromUnixTimeMilliseconds(t).ToOffset(SriLanka).ToString("yyyy-MM-ddTHH:mm:ss.fffzzz");
        }
    }
    private static readonly object Gate = new();
}

public static partial class Text
{
    [GeneratedRegex("[^a-z0-9]+")] private static partial Regex NonSlug();
    public static string Slug(string? s) => NonSlug().Replace((s ?? "").ToLowerInvariant(), "-").Trim('-');
}
