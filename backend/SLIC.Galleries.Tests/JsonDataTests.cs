using System.Collections;
using System.Text.Json;
using Microsoft.Extensions.Logging.Abstractions;
using SLIC.Galleries.Api.Data.Json;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Tests;

public class JsonDataTests
{
    /// <summary>The typed models must not reshape the data: every table reads and writes back to the same JSON.</summary>
    [Fact]
    public void EveryTableRoundTripsUnchanged()
    {
        foreach (var (type, table) in JsonTables.ByType)
        {
            var file = Path.Combine(TestData.RepoRoot, "data", table + ".json");
            var original = File.ReadAllText(file).Replace("\r\n", "\n").TrimEnd();
            var listType = typeof(List<>).MakeGenericType(type);
            var rows = (IList)JsonSerializer.Deserialize(original, listType, JsonTables.Options)!;
            var again = JsonSerializer.Serialize(rows, listType, JsonTables.Options).Replace("\r\n", "\n");
            Assert.True(original == again, $"{table} changed on a read/write round trip:\n{FirstDifference(original, again)}");
        }
    }

    [Fact]
    public async Task WritesAreSavedAndConcurrentWritersDoNotLoseChanges()
    {
        using var t = new TestData();
        var db = new JsonGalleryData(t.DataDir, NullLogger<JsonGalleryData>.Instance);
        // 20 parallel units of work each add a review row: all 20 must be there, with unique ids
        await Task.WhenAll(Enumerable.Range(0, 20).Select(i => db.WriteAsync(async w =>
        {
            await w.AddReviewAsync(new ReviewHistory { SubmissionType = "EVENT", SubmissionId = 1001, FileName = $"f{i}.jpg", ReviewType = "APPROVAL", Decision = "APPROVED" });
            return 0;
        })));
        var reviews = await new JsonGalleryData(t.DataDir, NullLogger<JsonGalleryData>.Instance).ReviewsOfAsync(SubmissionKind.Event, 1001);   // a fresh instance = after a restart
        Assert.Equal(20, reviews.Count);
        Assert.Equal(20, reviews.Select(r => r.ReviewId).Distinct().Count());
    }

    [Fact]
    public async Task AFailedUnitOfWorkSavesNothing()
    {
        using var t = new TestData();
        var db = new JsonGalleryData(t.DataDir, NullLogger<JsonGalleryData>.Instance);
        var before = File.ReadAllText(Path.Combine(t.DataDir, "GALLERY_REVIEW_HISTORY.json"));
        await Assert.ThrowsAsync<InvalidOperationException>(() => db.WriteAsync<int>(async w =>
        {
            await w.AddReviewAsync(new ReviewHistory { SubmissionType = "EVENT", SubmissionId = 1, FileName = "x.jpg", ReviewType = "APPROVAL", Decision = "APPROVED" });
            throw new InvalidOperationException("boom");
        }));
        Assert.Equal(before, File.ReadAllText(Path.Combine(t.DataDir, "GALLERY_REVIEW_HISTORY.json")));
    }

    private static string FirstDifference(string a, string b)
    {
        var i = 0; while (i < Math.Min(a.Length, b.Length) && a[i] == b[i]) i++;
        string Around(string s) => s.Substring(Math.Max(0, i - 120), Math.Min(240, s.Length - Math.Max(0, i - 120)));
        return $"--- file ---\n{Around(a)}\n--- written ---\n{Around(b)}";
    }
}
