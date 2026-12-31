using System.IO.Compression;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using SLIC.Galleries.Api.Services;

namespace SLIC.Galleries.Migration;

/// <summary>Reads the named BM and RM sheets using their headers. Formula cells use Excel's cached value.</summary>
static class ManagerWorkbook
{
    public sealed record Branch(string Code, string Name, string Region, string? Epf);
    public sealed record Regional(string Designation, string Region, string Epf);
    public sealed record Data(List<Branch> Branches, List<Regional> Regions);

    public static Data Read(string path)
    {
        using var zip = ZipFile.OpenRead(path);
        XDocument ReadXml(string name)
        {
            using var stream = (zip.GetEntry(name) ?? throw new InvalidDataException("Workbook is missing " + name)).Open();
            return XDocument.Load(stream);
        }
        XNamespace x = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
        XNamespace rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
        XNamespace pkg = "http://schemas.openxmlformats.org/package/2006/relationships";
        var sheets = ReadXml("xl/workbook.xml").Descendants(x + "sheet").ToList();
        var relationships = ReadXml("xl/_rels/workbook.xml.rels").Descendants(pkg + "Relationship")
            .ToDictionary(e => (string)e.Attribute("Id")!, e => (string)e.Attribute("Target")!);
        var shared = zip.GetEntry("xl/sharedStrings.xml") == null ? Array.Empty<string>() :
            ReadXml("xl/sharedStrings.xml").Descendants(x + "si").Select(e => string.Concat(e.Descendants(x + "t").Select(t => t.Value))).ToArray();

        List<Dictionary<string, string>> Rows(string sheetName, params string[] required)
        {
            var sheet = sheets.SingleOrDefault(e => (string?)e.Attribute("name") == sheetName)
                ?? throw new InvalidDataException("Missing sheet " + sheetName);
            var target = relationships[(string)sheet.Attribute(rel + "id")!];
            var entry = target.StartsWith('/') ? target.TrimStart('/') : "xl/" + target;
            var rows = ReadXml(entry).Descendants(x + "row").Select(row => row.Elements(x + "c").ToDictionary(
                c => Regex.Replace((string)c.Attribute("r")!, @"\d+", ""),
                c => Cell(c).Trim())).ToList();
            string Cell(XElement c)
            {
                var value = c.Element(x + "v")?.Value ?? "";
                return (string?)c.Attribute("t") switch
                {
                    "s" => shared[int.Parse(value)],
                    "inlineStr" => string.Concat(c.Descendants(x + "t").Select(t => t.Value)),
                    _ => value
                };
            }
            var header = rows.FindIndex(r => required.All(h => r.Values.Contains(h, StringComparer.OrdinalIgnoreCase)));
            if (header < 0) throw new InvalidDataException("Missing required headers on " + sheetName);
            var columns = required.ToDictionary(h => h, h => rows[header].Single(c => c.Value.Equals(h, StringComparison.OrdinalIgnoreCase)).Key);
            return rows.Skip(header + 1).Select(r => columns.ToDictionary(c => c.Key, c => r.GetValueOrDefault(c.Value, "")))
                .Where(r => r.Values.Any(v => v.Length != 0)).ToList();
        }

        bool Vacancy(string value) => string.IsNullOrWhiteSpace(value) ||
            new[] { "Vacant", "NULL", "99999", "0", "N/A", "-", "NA" }.Contains(value, StringComparer.OrdinalIgnoreCase);

        string Epf(string value)
        {
            if (value.Length is 0 or > 20 || !value.All(char.IsAsciiDigit) || Vacancy(value))
                throw new InvalidDataException("An employee number is neither a valid EPF nor a recognised vacancy.");
            return value;
        }

        var branches = Rows("BM", "Branch Code", "Branch", "Region", "New Employee No", "Name", "Email Address").Select(r =>
        {
            var code = ManagerAssignments.Code(r["Branch Code"]);
            if (code.Length == 0 || r["Branch"].Length == 0 || r["Region"].Length == 0)
                throw new InvalidDataException("BM contains a row without branch code, name or region.");
            var epf = Vacancy(r["New Employee No"]) || Vacancy(r["Name"]) ? null : Epf(r["New Employee No"]);
            return new Branch(code, r["Branch"], r["Region"], epf);
        }).OrderBy(b => b.Code, StringComparer.Ordinal).ToList();
        var regions = Rows("RM", "EPF", "Name", "Designation", "Email Address").Select(r =>
        {
            if (Vacancy(r["Name"]) || Vacancy(r["Designation"])) throw new InvalidDataException("RM contains an unassigned region.");
            return new Regional(r["Designation"], ManagerAssignments.Region(r["Designation"]), Epf(r["EPF"]));
        }).OrderBy(r => r.Region, StringComparer.Ordinal).ToList();
        if (branches.Count == 0 || regions.Count == 0) throw new InvalidDataException("The manager workbook is empty.");
        if (branches.Select(b => b.Code).Distinct().Count() != branches.Count || regions.Select(r => r.Region).Distinct().Count() != regions.Count)
            throw new InvalidDataException("The workbook has duplicate branch codes or region designations.");
        return new(branches, regions);
    }
}
