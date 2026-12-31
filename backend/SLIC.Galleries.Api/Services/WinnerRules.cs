using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Services;

/* Winner validation, from the competition's own judging settings (frontend: admin/winnerRules.js — keep the two in step).
     1. One award per entry: the same photograph (submission id + file name) cannot be selected twice.
     2. winners_count (when set): at most that many winners in each category.
     3. Unique positions only where the rules ask for them: winner_mode "ranked", exclusive (default true), more than one award
        title, and the title is a position (1st Place, Gold, Runner-up …). Recognition titles — Winner, Merit Award, Special
        Recognition, Finalist, Highly Commended … — may be given to any number of entries, as may every title in an
        "equal recognition" competition. Award labels are never used to detect duplicate entries. */
public static partial class WinnerRules
{
    [GeneratedRegex(@"^(winner|winners|merit|merit award|certificate of merit|special recognition|special award|special mention|finalist|finalists|highly commended|commended|honou?rable mention|recognition|participation|consolation|consolation prize|shortlisted)$", RegexOptions.IgnoreCase)]
    private static partial Regex Repeatable();

    public sealed record Settings(string Mode, bool Exclusive, int? PerCategory, IReadOnlyList<string> Titles);

    public static Settings From(JsonObject j) => new(
        j["winner_mode"]?.ToString() ?? "ranked",
        j["exclusive"] is JsonValue v && v.TryGetValue<bool>(out var b) ? b : true,
        j["winners_count"] is JsonValue n && n.TryGetValue<int>(out var k) && k > 0 ? k : null,
        j["award_titles"] is JsonArray a ? a.Select(x => x?.ToString() ?? "").Where(x => x.Length > 0).ToList() : []);

    /// <summary>True when only one entry per category may hold this award (a ranked position).</summary>
    public static bool IsPosition(Settings s, string award) =>
        s.Mode == "ranked" && s.Exclusive && s.Titles.Count > 1 && !Repeatable().IsMatch(award.Trim());

    /// <summary>The rank stored with an award: its place in the title list for a position, otherwise none.</summary>
    public static int? RankOf(Settings s, string award)
    {
        if (!IsPosition(s, award)) return null;
        var i = s.Titles.ToList().FindIndex(t => string.Equals(t, award.Trim(), StringComparison.OrdinalIgnoreCase));
        return i < 0 ? null : i + 1;
    }

    /// <summary>Every problem with a winners list (empty = valid). <paramref name="categoryName"/> names a category id for messages.</summary>
    public static List<string> Problems(IEnumerable<Winner> winners, Settings s, Func<string, string>? categoryName = null)
    {
        var list = winners.ToList(); var e = new List<string>();
        string Cat(Winner w) => w.CategoryId?.ToString() ?? "";
        string Name(string c) => c == "" ? "the competition" : categoryName?.Invoke(c) ?? c;
        foreach (var g in list.GroupBy(w => $"{w.SubmissionId}|{w.FileName}").Where(g => g.Count() > 1))
            e.Add($"The same entry ({g.First().FileName}) is selected more than once.");
        foreach (var g in list.GroupBy(Cat))
        {
            if (s.PerCategory is { } max && g.Count() > max) e.Add($"{Name(g.Key)}: {g.Count()} winners selected, the limit is {max}.");
            foreach (var a in g.Where(w => IsPosition(s, w.AwardName)).GroupBy(w => w.AwardName.Trim(), StringComparer.OrdinalIgnoreCase).Where(a => a.Count() > 1))
                e.Add($"{Name(g.Key)}: “{a.Key}” is a ranked position and can be given only once.");
        }
        return e;
    }
}
