using System.Text.Json.Nodes;
using SLIC.Galleries.Api.Models;
using SLIC.Galleries.Api.Services;
using Xunit;

namespace SLIC.Galleries.Tests;

/// <summary>WinnerRules: equal awards repeat, ranked positions are unique where required, one award per entry, per-category limits.</summary>
public class WinnerRulesTests
{
    private static List<Winner> W(string cat, int n, string award = "Winner", long first = 100) =>
        Enumerable.Range(0, n).Select(i => new Winner { SubmissionId = first + i, FileName = $"{cat}_{i}.jpg", CategoryId = JsonValue.Create(cat), AwardName = award }).ToList();
    private static WinnerRules.Settings S(string mode = "ranked", bool exclusive = true, int? max = null, params string[] titles) => new(mode, exclusive, max, titles);
    private static readonly string[] Places = ["1st Place", "2nd Place", "3rd Place", "Merit Award"];

    [Fact]
    public void Childrens_day_shape_30_equal_winners_in_3_categories_is_valid()
    {
        var all = W("a1", 10, first: 1000).Concat(W("a2", 10, first: 2000)).Concat(W("a3", 10, first: 3000)).ToList();
        var s = S(max: 10, titles: "Winner");
        Assert.Empty(WinnerRules.Problems(all, s));
        Assert.All(all, w => Assert.Null(WinnerRules.RankOf(s, w.AwardName)));
    }

    [Fact]
    public void Settings_without_judging_configuration_allow_equal_winners()
    {
        var s = WinnerRules.From(new JsonObject());   // a competition with no judging settings (defaults: ranked, exclusive, no titles)
        Assert.Empty(WinnerRules.Problems(W("a1", 10), s));
    }

    [Fact]
    public void Configured_limit_per_category_is_enforced()
    {
        var p = WinnerRules.Problems(W("a1", 11), WinnerRules.From(new JsonObject { ["winners_count"] = 10 }));
        Assert.Contains(p, x => x.Contains("11 winners selected, the limit is 10"));
    }

    [Fact]
    public void Ranked_positions_are_unique_per_category_and_recognition_awards_repeat()
    {
        var s = S(titles: Places);
        Assert.Contains(WinnerRules.Problems(W("a1", 2, "1st Place"), s), x => x.Contains("ranked position"));
        Assert.Empty(WinnerRules.Problems(W("a1", 1, "1st Place", 1).Concat(W("a2", 1, "1st Place", 2)), s));
        Assert.Empty(WinnerRules.Problems(W("a1", 5, "Merit Award"), s));
        Assert.Equal(2, WinnerRules.RankOf(s, "2nd Place"));
        Assert.Null(WinnerRules.RankOf(s, "Merit Award"));
    }

    [Fact]
    public void Shared_positions_are_allowed_when_not_exclusive_or_equal_recognition()
    {
        Assert.Empty(WinnerRules.Problems(W("a1", 2, "1st Place"), S(exclusive: false, titles: Places)));
        Assert.Empty(WinnerRules.Problems(W("a1", 2, "1st Place"), S(mode: "equal", titles: Places)));
    }

    [Fact]
    public void The_same_entry_cannot_be_selected_twice_whatever_the_award()
    {
        var one = W("a1", 1)[0];
        var twice = new List<Winner> { one, new() { SubmissionId = one.SubmissionId, FileName = one.FileName, CategoryId = one.CategoryId, AwardName = "Merit Award" } };
        Assert.Contains(WinnerRules.Problems(twice, S(titles: "Winner")), x => x.Contains("same entry"));
    }
}
