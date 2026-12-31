using System.Text.Json;
using System.Text.RegularExpressions;
using SLIC.Galleries.Api.Data.Oracle;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Services;

/// <summary>An approved manager list, stored as one internal GALLERY_SETTINGS value.
/// A branch key with a null EPF is an intentional vacancy.</summary>
public sealed class ManagerAssignments
{
    public const string SettingKey = "managerAssignmentsImport";
    public string SourceName { get; set; } = "";
    public string SourceHash { get; set; } = "";
    public string ImportedAt { get; set; } = "";
    public Dictionary<string, string?> BranchManagers { get; set; } = new();
    public Dictionary<string, string> RegionalManagers { get; set; } = new();
    public Dictionary<string, Failure> EmployeeFailures { get; set; } = new();
    public sealed record Failure(string Status, string? Reason);

    public static ManagerAssignments Read(IEnumerable<GallerySetting> settings)
    {
        var value = settings.FirstOrDefault(s => s.SettingKey == SettingKey)?.SettingValue;
        return string.IsNullOrWhiteSpace(value) ? new() : JsonSerializer.Deserialize<ManagerAssignments>(value) ?? new();
    }

    public static string Code(string? value)
    {
        var code = (value ?? "").Trim();
        return code.Length > 0 && code.All(char.IsAsciiDigit) ? code.TrimStart('0') : code.ToUpperInvariant();
    }

    public static string Region(string? value)
    {
        var region = Regex.Replace((value ?? "").Trim(), "^RM\\s*[-–—−]?\\s*", "", RegexOptions.IgnoreCase);
        region = Regex.Replace(region, "[-–—−]+", " ");
        region = Regex.Replace(region.Trim(), "\\s+", " ").ToUpperInvariant();
        region = Regex.Replace(region, @"\b0+(\d+)\b", "$1");
        return region == "EASTERN" ? "EASTERN 1" : region;
    }

    public static string? Epf(string? value)
    {
        var epf = value?.Trim();
        return string.IsNullOrEmpty(epf) || epf is "99999" or "0" ? null : epf;
    }

    public (string? Branch, string? Regional) Effective(string? code, string? region, string? bm, string? rm)
    {
        var branch = BranchManagers.TryGetValue(Code(code), out var assigned) ? assigned : bm;
        var regional = RegionalManagers.TryGetValue(Region(region), out var manager) ? manager : rm;
        return (branch, regional);
    }

    public OracleBranchDirectory.Row Apply(OracleBranchDirectory.Row row)
    {
        var (bm, rm) = Effective(row.BranchCode, row.Region, row.BranchManager, row.RegionalManager);
        return row with { BranchManager = bm, RegionalManager = rm };
    }
}
