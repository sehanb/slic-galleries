using Microsoft.AspNetCore.Mvc;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Models;
using SLIC.Galleries.Api.Services;

namespace SLIC.Galleries.Api.Controllers;

/// <summary>Read-only data for the public website (published records and approved photographs only).</summary>
[ApiController, Route("api/public")]
public sealed class PublicController(PublicService pub, OrganisationService org, IGalleryData db) : ControllerBase
{
    /// <summary>Site-wide filter settings, categories, departments and official organisation totals.</summary>
    [HttpGet("site")]
    public async Task<object> Site()
    {
        var s = await db.SettingsAsync();
        return new
        {
            show_department_filter = SettingKeys.Bool(s, SettingKeys.ShowDepartmentFilter), show_category_filter = SettingKeys.Bool(s, SettingKeys.ShowCategoryFilter),
            categories = (await db.CategoriesAsync()).Where(c => c.IsActive).OrderBy(c => c.DisplayOrder),
            departments = (await db.DepartmentsAsync()).Where(d => d.IsActive).Select(d => new { d.DepartmentId, d.DepartmentName }),
            totals = await org.TotalsAsync()
        };
    }

    [HttpGet("events")] public Task<List<object>> Events() => pub.EventsAsync();
    [HttpGet("events/{slug}")] public Task<object> Event(string slug) => pub.EventAsync(slug);

    [HttpGet("photos")]
    public Task<object> Photos([FromQuery] string? @event, int? year, string? branch, string? region, string? department, string? category, string? q, string? sort, string? seed, bool featured = false, string? categoryName = null, int offset = 0, int limit = 40) =>
        pub.PhotosAsync(new(@event, year, branch, region, department, category, q, offset, limit, sort, seed, featured, categoryName));

    [HttpGet("photos/counts")]
    public Task<object> Counts([FromQuery] string? @event, int? year, string? branch, string? region, string? department, string? category, string? q, bool featured = false, string? categoryName = null) =>
        pub.CountsAsync(new(@event, year, branch, region, department, category, q, Featured: featured, CategoryName: categoryName));

    [HttpGet("photos/facets")] public Task<object> Facets() => pub.FacetsAsync();

    [HttpGet("competitions")] public Task<List<object>> Competitions([FromQuery] string? type) => pub.CompetitionsAsync(type);
    [HttpGet("competitions/{slug}")] public Task<object> Competition(string slug) => pub.CompetitionAsync(slug);
    [HttpGet("competitions/{slug}/entries")] public Task<object> Entries(string slug, [FromQuery] string? category, string? seed, int offset = 0, int limit = 40) => pub.EntriesAsync(slug, category, offset, limit, seed);
    [HttpGet("competitions/{slug}/winners")] public Task<object> Winners(string slug) => pub.WinnersAsync(slug);

    [HttpGet("content/{pageKey}")] public Task<object> Content(string pageKey) => pub.ContentAsync(pageKey.ToUpperInvariant());
}

/// <summary>Organisation master data (GALLERY_REGION_BRANCH, departments, categories) for selectors and filters.</summary>
[ApiController, Route("api")]
public sealed class OrganisationController(OrganisationService org, IGalleryData db) : ControllerBase
{
    [HttpGet("regions")] public Task<List<OrganisationService.RegionDto>> Regions() => org.RegionsAsync();
    [HttpGet("branches")] public Task<List<OrganisationService.BranchDto>> Branches([FromQuery] string? region, string? q) => org.BranchesAsync(region, q);
    [HttpGet("departments")] public async Task<object> Departments() => (await db.DepartmentsAsync()).Where(d => d.IsActive);
    [HttpGet("categories")] public async Task<object> Categories() => (await db.CategoriesAsync()).OrderBy(c => c.DisplayOrder);
}
