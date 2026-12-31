using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Nodes;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Services;

/* Admin management of events and competitions (create, edit, publish), competition winners, categories and general settings.
   Rows are returned and accepted in their stored snake_case form; only the editable columns of an update are applied.
   Rows edited by several people carry updated_at: send it back as expect_updated_at and a change made meanwhile gives 409. */
public sealed class RecordService(IGalleryData db, ImageStorage images)
{
    private static readonly string[] EditableColumns =
    {
        "event_name", "competition_name", "description", "category_id", "cover_image_path", "banner_image_path", "event_start_date", "event_end_date",
        "competition_start_date", "competition_end_date", "submission_start_at", "submission_end_at", "participation_settings_json",
        "submission_settings_json", "approval_settings_json", "appearance_settings_json"   // judging: JudgingService (keeps round state)
    };

    public static SubmissionKind? KindOf(string? kind) => kind?.ToLowerInvariant() switch
    {
        "event" or "events" => SubmissionKind.Event, "open" => SubmissionKind.Open, "internal" => SubmissionKind.Internal, _ => null
    };

    /// <summary>Every event and competition with its photograph counts (calculated, never stored).</summary>
    public async Task<List<object>> ListAsync()
    {
        var all = (await db.EventsAsync()).Cast<GalleryRecord>().Concat(await db.CompetitionsAsync());
        var list = new List<object>();
        foreach (var r in all)
        {
            var subs = await db.SubmissionsOfAsync(r.Kind, r.Id);
            list.Add(new
            {
                id = r.Id, kind = r.Kind == SubmissionKind.Event ? "event" : r.Kind.ToString().ToLowerInvariant(), name = r.Name, slug = r.Slug, publish_status = r.PublishStatus,
                submission_status = RecordRules.SubmissionStatus(r), submission_start_at = RecordRules.Window(r).open, submission_end_at = RecordRules.Window(r).close,
                start_date = (r as GalleryEvent)?.EventStartDate ?? (r as Competition)?.CompetitionStartDate,
                cover = r.CoverImagePath is { } c ? PublicService.MediaUrl(c) : null, updated_at = r.UpdatedAt,
                pending = subs.Sum(s => s.PendingImagesJson.Count), approved = subs.Sum(s => s.ApprovedImagesJson.Count), rejected = subs.Sum(s => s.RejectedImagesJson.Count),
                submissions = subs.Count, type = (r as Competition)?.CompetitionType.ToLowerInvariant(), category_id = r.CategoryId, description = r.Description,
                winners = (r as Competition)?.WinnersJson.Count ?? 0, published_photos = r.IsPublished ? subs.Sum(s => s.ApprovedImagesJson.Count) : 0, published_at = r.PublishedAt
            });
        }
        return list;
    }

    public async Task<GalleryRecord> GetAsync(SubmissionKind? kind, string id) =>
        await db.RecordAsync(kind, id) ?? throw new ApiException(404, "Event or competition not found");

    public async Task<GalleryRecord> CreateAsync(SubmissionKind kind, JsonObject input, ClaimsPrincipal user)
    {
        Permissions.Require(user, "create");
        var name = (input[kind == SubmissionKind.Event ? "event_name" : "competition_name"] ?? input["name"])?.ToString()?.Trim();
        if (string.IsNullOrEmpty(name)) throw new ApiException(400, "A name is required");
        var slug = Text.Slug(input["slug"]?.ToString() is { Length: > 0 } s ? s : name);
        if (slug.Length < 2) throw new ApiException(400, "Choose a web address of at least two letters or digits");
        // new records always need their submission period (older records without one use RecordRules.Window defaults)
        var open = input["submission_start_at"]?.ToString(); var close = input["submission_end_at"]?.ToString();
        if (string.IsNullOrWhiteSpace(open) || string.IsNullOrWhiteSpace(close)) throw new ApiException(400, "Enter the submission opening and closing date and time");
        if (string.CompareOrdinal(close, open) <= 0) throw new ApiException(400, "Closing date and time must be later than the opening date and time");
        return await db.WriteAsync(async w =>
        {
            var all = (await db.EventsAsync()).Cast<GalleryRecord>().Concat(await db.CompetitionsAsync()).ToList();
            if (all.Any(r => r.Slug == slug || r.Id == slug)) throw new ApiException(409, "This web address is already used");
            var root = kind switch { SubmissionKind.Event => "images/events/", SubmissionKind.Open => "images/open-competitions/", _ => "images/internal-competitions/" } + slug;
            var now = Clock.Stamp();
            GalleryRecord r = kind == SubmissionKind.Event
                ? new GalleryEvent { EventId = slug, EventName = name }
                : new Competition { CompetitionId = slug, CompetitionName = name, CompetitionType = kind == SubmissionKind.Open ? "OPEN" : "INTERNAL" };
            r.Slug = slug; r.PendingFolderPath = root + "/pending"; r.ApprovedFolderPath = root + "/approved"; r.RejectedFolderPath = root + "/rejected";
            r.PublishStatus = "DRAFT"; r.CreatedBy = user.EpfNo(); r.CreatedAt = now; r.UpdatedBy = user.EpfNo(); r.UpdatedAt = now;
            Apply(r, input);
            images.CreateFolders(r);
            await w.SaveRecordAsync(r);
            await w.AddAuditAsync(AuditService.Entry(user, AuditModules.Of(kind), "CREATE", r.Id, $"Created {AuditModules.Noun(kind)} \"{name}\""));
            return r;
        });
    }

    public async Task<GalleryRecord> UpdateAsync(SubmissionKind? kind, string id, JsonObject input, string? expectUpdatedAt, ClaimsPrincipal user)
    {
        Permissions.Require(user, "edit");
        return await db.WriteAsync(async w =>
        {
            var r = await w.RecordAsync(kind, id) ?? throw new ApiException(404, "Event or competition not found");
            if (expectUpdatedAt != r.UpdatedAt) throw new ApiException(409, "Someone else has changed this record — reload to see the changes");
            if (input["slug"]?.ToString() is { Length: > 0 } slug && Text.Slug(slug) != r.Slug)
            {
                if (r.PublishedAt != null || r.IsPublished) throw new ApiException(409, "The web address cannot change after the first publication");
                r.Slug = Text.Slug(slug);
            }
            var before = Row(r); var slugBefore = r.Slug;
            Apply(r, input);
            var changes = AuditService.Diff(before, Row(r), AuditFields, AuditNested, AuditOpaque);
            if (slugBefore != r.Slug) changes["slug"] = AuditService.Change(slugBefore, r.Slug);
            foreach (var k in new[] { "people", "branch_list", "dept_list", "regions" })
            {
                var key = "participation_settings_json." + k;
                if (!changes.ContainsKey(key)) continue;
                List<string> L(JsonObject row) => row["participation_settings_json"]?[k] is JsonArray a ? a.Select(x => x?.ToString() ?? "").ToList() : new();
                var o = L(before); var n = L(Row(r));
                var add = n.Except(o).ToList(); var rem = o.Except(n).ToList();
                changes[key] = new JsonObject { ["added_count"] = add.Count, ["removed_count"] = rem.Count, ["total"] = n.Count,
                    ["added"] = new JsonArray(add.Take(20).Select(x => (JsonNode)JsonValue.Create(x)!).ToArray()), ["removed"] = new JsonArray(rem.Take(20).Select(x => (JsonNode)JsonValue.Create(x)!).ToArray()) };
            }
            r.UpdatedBy = user.EpfNo(); r.UpdatedAt = Clock.Stamp();
            await w.SaveRecordAsync(r);
            if (changes.Count > 0)
            {
                var rules = r.Kind != SubmissionKind.Event && changes.All(c => c.Key.StartsWith("submission_settings_json") || c.Key.StartsWith("participation_settings_json") || c.Key is "submission_start_at" or "submission_end_at");
                await w.AddAuditAsync(AuditService.Entry(user, AuditModules.Of(r.Kind), rules ? "UPDATE_SUBMISSION_RULES" : "UPDATE", r.Id,
                    $"{(rules ? "Updated submission rules of" : "Updated")} {AuditModules.Noun(r.Kind)} \"{r.Name}\"", changes));
            }
            return r;
        });
    }

    // audit: the editable columns are compared; settings objects key by key; appearance only reports that it changed
    private static readonly string[] AuditFields = EditableColumns;
    private static readonly HashSet<string> AuditNested = new() { "participation_settings_json", "submission_settings_json", "approval_settings_json" };
    private static readonly HashSet<string> AuditOpaque = new() { "appearance_settings_json", "description" };
    private static JsonObject Row(GalleryRecord r) => JsonSerializer.SerializeToNode(r, r.GetType(), Data.GalleryTables.Options)!.AsObject();

    /// <summary>Copies the editable columns present in the input onto the row (by their stored names).</summary>
    private void Apply(GalleryRecord r, JsonObject input)
    {
        var row = JsonSerializer.SerializeToNode(r, r.GetType(), Data.GalleryTables.Options)!.AsObject();
        foreach (var col in EditableColumns.Where(input.ContainsKey))
        {
            if (!row.ContainsKey(col)) continue;   // e.g. event_name on a competition
            var v = input[col]?.DeepClone();
            if (col.EndsWith("_image_path") && v?.ToString() is { Length: > 0 } p && !images.Exists(p)) throw new ApiException(400, $"{p} does not exist");
            row[col] = v;
        }
        var updated = (GalleryRecord)row.Deserialize(r.GetType(), Data.GalleryTables.Options)!;
        foreach (var prop in r.GetType().GetProperties().Where(p => p.CanWrite)) prop.SetValue(r, prop.GetValue(updated));
    }

    public async Task<object> PublishAsync(SubmissionKind? kind, string id, bool publish, ClaimsPrincipal user)
    {
        Permissions.Require(user, "publish");
        return await db.WriteAsync(async w =>
        {
            var r = await w.RecordAsync(kind, id) ?? throw new ApiException(404, "Event or competition not found");
            if (r.IsArchived) throw new ApiException(409, "This record is archived — restore it first");
            var was = r.PublishStatus;
            r.PublishStatus = publish ? "PUBLISHED" : "UNPUBLISHED";
            if (publish) r.PublishedAt ??= Clock.Now();
            if (was != r.PublishStatus)
                await w.AddAuditAsync(AuditService.Entry(user, AuditModules.Of(r.Kind), publish ? "PUBLISH" : "UNPUBLISH", r.Id,
                    $"{(publish ? "Published" : "Unpublished")} {AuditModules.Noun(r.Kind)} \"{r.Name}\"", new JsonObject { ["publish_status"] = AuditService.Change(was, r.PublishStatus) }));
            r.UpdatedBy = user.EpfNo(); r.UpdatedAt = Clock.Stamp();
            await w.SaveRecordAsync(r);
            return (object)new { publish_status = r.PublishStatus, published_at = r.PublishedAt, updated_at = r.UpdatedAt };
        });
    }

    /// <summary>Archive (off the public website, closed to submissions; nothing is moved or deleted) or restore. A restored record
    /// is not public again until someone publishes it.</summary>
    public async Task<object> ArchiveAsync(SubmissionKind? kind, string id, bool archive, ClaimsPrincipal user)
    {
        Permissions.Require(user, "edit");
        return await db.WriteAsync(async w =>
        {
            var r = await w.RecordAsync(kind, id) ?? throw new ApiException(404, "Event or competition not found");
            if (archive == r.IsArchived) throw new ApiException(409, archive ? "Already archived" : "This record is not archived");
            var was = r.PublishStatus;
            r.PublishStatus = archive ? "ARCHIVED" : "UNPUBLISHED";
            await w.AddAuditAsync(AuditService.Entry(user, AuditModules.Of(r.Kind), archive ? "ARCHIVE" : "RESTORE", r.Id,
                $"{(archive ? "Archived" : "Restored")} {AuditModules.Noun(r.Kind)} \"{r.Name}\"", new JsonObject { ["publish_status"] = AuditService.Change(was, r.PublishStatus) }));
            r.UpdatedBy = user.EpfNo(); r.UpdatedAt = Clock.Stamp();
            await w.SaveRecordAsync(r);
            return (object)new { publish_status = r.PublishStatus, updated_at = r.UpdatedAt };
        });
    }

    /// <summary>Replaces winners_json: approved photographs of this competition only, checked by WinnerRules (one award per entry,
    /// the per-category limit, unique ranked positions only where the competition is ranked).</summary>
    internal static Func<string, string> CategoryLabel(Competition c) => id =>
        c.SubmissionSettingsJson?["categories"] is JsonArray cats && cats.OfType<JsonObject>().FirstOrDefault(x => x["id"]?.ToString() == id)?["name"]?.ToString() is { Length: > 0 } n ? n : id;

    /// <summary>Replaces winners_json (see WinnerRules).</summary>
    public async Task<object> SetWinnersAsync(string id, List<Winner> winners, string? expectUpdatedAt, ClaimsPrincipal user)
    {
        Permissions.Require(user, "judge");
        return await db.WriteAsync(async w =>
        {
            var c = await w.RecordAsync(null, id) as Competition ?? throw new ApiException(404, "Competition not found");
            if (expectUpdatedAt != c.UpdatedAt) throw new ApiException(409, "Someone else has changed the winners — reload to see them");
            if (c.IsArchived) throw new ApiException(409, "This competition is archived");
            var status = c.JudgingSettingsJson["results_status"]?.ToString() ?? (c.WinnersJson.Count > 0 ? "confirmed" : "none");   // legacy records with winners = confirmed
            if (status == "confirmed" && c.WinnersJson.Count > 0 && !c.WinnersJson.Select(x => x.FileName + x.AwardName).SequenceEqual(winners.Select(x => x.FileName + x.AwardName)))
                throw new ApiException(409, "Results are confirmed — reopen the results to change the winners");
            var subs = await w.SubmissionsOfAsync(c.Kind, c.Id);
            var rules = WinnerRules.From(c.JudgingSettingsJson);
            foreach (var x in winners)
            {
                var s = subs.FirstOrDefault(s => s.SubmissionId == x.SubmissionId);
                if (s == null || !s.ApprovedImagesJson.Any(i => i.FileName == x.FileName)) throw new ApiException(409, $"{x.FileName} is not an approved photograph of this competition");
                x.CategoryId ??= s.ApprovedImagesJson.First(i => i.FileName == x.FileName).CategoryId?.DeepClone();   // from the stored photograph when the client did not send it
                if (string.IsNullOrWhiteSpace(x.AwardName)) throw new ApiException(400, "Every winner needs an award name");
                x.AwardName = x.AwardName.Trim();
                x.AwardRank = WinnerRules.RankOf(rules, x.AwardName);   // a rank only for a ranked position; repeatable awards carry none
                x.Extra = null;
            }
            if (WinnerRules.Problems(winners, rules, CategoryLabel(c)) is { Count: > 0 } bad) throw new ApiException(409, string.Join(" ", bad));
            if (status != "confirmed") c.JudgingSettingsJson["results_status"] = winners.Count > 0 ? "draft" : "none";   // a saved selection is a draft until confirmed
            static string Key(Winner x) => $"{x.SubmissionId}|{x.FileName}|{x.AwardName}|{x.AwardRank}";
            var changed = !c.WinnersJson.Select(Key).SequenceEqual(winners.Select(Key));
            var beforeCount = c.WinnersJson.Count;
            c.WinnersJson = winners; c.UpdatedBy = user.EpfNo(); c.UpdatedAt = Clock.Stamp();
            await w.SaveRecordAsync(c);
            if (changed)
                await w.AddAuditAsync(AuditService.Entry(user, AuditModules.Winners, "UPDATE_WINNERS", c.Id, $"Updated the winners of \"{c.Name}\" ({winners.Count} award{(winners.Count == 1 ? "" : "s")})",
                    new JsonObject { ["winners"] = AuditService.Change(beforeCount, winners.Count), ["awards"] = new JsonArray(winners.Select(x => (JsonNode)JsonValue.Create(x.AwardName)!).Distinct().Take(30).ToArray()) }));
            return (object)new { updated_at = c.UpdatedAt, winners = winners.Count };
        });
    }

    /* ---------------- categories & settings ---------------- */
    public async Task<Category> SaveCategoryAsync(Category c, ClaimsPrincipal user)
    {
        Permissions.Require(user, "settings");
        if (string.IsNullOrWhiteSpace(c.CategoryName)) throw new ApiException(400, "A category name is required");
        return await db.WriteAsync(async w =>
        {
            if ((await w.CategoriesAsync()).Any(x => x.CategoryId != c.CategoryId && x.CategoryName.Equals(c.CategoryName.Trim(), StringComparison.OrdinalIgnoreCase)))
                throw new ApiException(409, "A category with this name already exists");
            c.CategoryName = c.CategoryName.Trim();
            var old = (await w.CategoriesAsync()).FirstOrDefault(x => x.CategoryId == c.CategoryId && c.CategoryId != 0);
            var oldRow = old == null ? null : JsonSerializer.SerializeToNode(old, Data.GalleryTables.Options)!.AsObject();
            await w.SaveCategoryAsync(c);
            if (oldRow == null)
                await w.AddAuditAsync(AuditService.Entry(user, AuditModules.Settings, "CREATE_CATEGORY", c.CategoryId.ToString(), $"Created category \"{c.CategoryName}\""));
            else
            {
                var d = AuditService.Diff(oldRow, JsonSerializer.SerializeToNode(c, Data.GalleryTables.Options)!.AsObject(), new[] { "category_name", "category_color", "category_icon", "display_order", "is_active" });
                if (d.Count > 0) await w.AddAuditAsync(AuditService.Entry(user, AuditModules.Settings, "UPDATE_CATEGORY", c.CategoryId.ToString(), $"Updated category \"{c.CategoryName}\"", d));
            }
            return c;
        });
    }

    /// <summary>Removes a category that no event or competition uses (otherwise it can only be deactivated).</summary>
    public async Task DeleteCategoryAsync(int id, ClaimsPrincipal user)
    {
        Permissions.Require(user, "settings");
        await db.WriteAsync(async w =>
        {
            if ((await db.EventsAsync()).Any(e => e.CategoryId == id) || (await db.CompetitionsAsync()).Any(c => c.CategoryId == id))
                throw new ApiException(409, "This category is in use — deactivate it instead");
            var name = (await w.CategoriesAsync()).FirstOrDefault(x => x.CategoryId == id)?.CategoryName ?? id.ToString();
            await w.DeleteCategoryAsync(id);
            await w.AddAuditAsync(AuditService.Entry(user, AuditModules.Settings, "DELETE_CATEGORY", id.ToString(), $"Deleted category \"{name}\""));
            return 0;
        });
    }

    /// <summary>The settings this administrator may see, as key → value (API credentials only for Super Administrators).</summary>
    public static Dictionary<string, string?> VisibleSettings(IEnumerable<GallerySetting> rows, ClaimsPrincipal user) =>
        SettingKeys.All.Where(k => user.IsSuperAdmin() || !SettingKeys.SuperAdminOnly.Contains(k))
            .ToDictionary(k => k, k => rows.FirstOrDefault(r => r.SettingKey == k)?.SettingValue ?? (SettingKeys.Booleans.Contains(k) ? (SettingKeys.DefaultOf(k) ? "true" : "false") : ""));

    /// <summary>Save some settings (key → value). Filters: "true" / "false"; API settings: Super Administrators only.</summary>
    public async Task<Dictionary<string, string?>> SaveSettingsAsync(Dictionary<string, string?> input, ClaimsPrincipal user)
    {
        Permissions.Require(user, "settings");
        foreach (var (k, v) in input)
        {
            if (!SettingKeys.All.Contains(k)) throw new ApiException(400, "Unknown setting " + k);
            if (SettingKeys.SuperAdminOnly.Contains(k) && !user.IsSuperAdmin()) throw new ApiException(403, "Only a Super Administrator can change API settings");
            if (SettingKeys.Booleans.Contains(k) && v is not ("true" or "false")) throw new ApiException(400, k + " must be true or false");
        }
        return await db.WriteAsync(async w =>
        {
            var current = await w.SettingsAsync(); var changes = new JsonObject();
            foreach (var (k, v) in input)
            {
                var old = current.FirstOrDefault(x => x.SettingKey == k)?.SettingValue;
                if ((old ?? "") == (v?.Trim() ?? "")) continue;
                // secrets: only that they changed, never the value
                changes[k] = SettingKeys.SuperAdminOnly.Contains(k) ? "changed" : AuditService.Change(old, v?.Trim());
                await w.SaveSettingAsync(new GallerySetting { SettingKey = k, SettingValue = v?.Trim(), UpdatedBy = user.EpfNo(), UpdatedAt = Clock.Now() });
            }
            if (changes.Count > 0) await w.AddAuditAsync(AuditService.Entry(user, AuditModules.Settings, "UPDATE_GENERAL_SETTINGS", null, "Updated " + string.Join(", ", changes.Select(c => c.Key)), changes));
            return VisibleSettings(await w.SettingsAsync(), user);
        });
    }

    /// <summary>Sets an employee's administration roles (GALLERY_ADMIN_USERS). Only a System Administrator may do this; nobody can
    /// change their own roles (no self-granting), and at least one active System Administrator always remains.</summary>
    public async Task<object> SaveRolesAsync(string epfNo, List<string> roles, bool active, ClaimsPrincipal user)
    {
        if (!user.Roles().Contains(Permissions.Admin)) throw new ApiException(403, "Only a System Administrator can change administration roles");
        var current = (await db.AdminUsersAsync()).FirstOrDefault(a => a.EpfNo == epfNo);
        if ((roles.Contains(Permissions.SuperAdmin) || current?.Roles().Contains(Permissions.SuperAdmin) == true) && !user.IsSuperAdmin())
            throw new ApiException(403, "Only a Super Administrator can add or change a Super Administrator");
        if (epfNo == user.EpfNo()) throw new ApiException(403, "You cannot change your own roles");
        roles = roles.Distinct().ToList();
        if (roles.Any(r => !Permissions.AllRoles.Contains(r))) throw new ApiException(400, "Unknown role");
        if ((await db.EmployeesAsync()).All(e => e.EpfNo != epfNo)) throw new ApiException(404, "Employee not found");
        return await db.WriteAsync(async w =>
        {
            var all = await w.AdminUsersAsync();
            var existing = all.FirstOrDefault(a => a.EpfNo == epfNo);
            var row = existing ?? new AdminUser { EpfNo = epfNo, CreatedAt = Clock.Now() };
            var rolesBefore = existing?.Roles().ToList() ?? new List<string>(); var activeBefore = existing?.IsActive == true;
            var isActive = active && roles.Count > 0;
            static bool IsAdm(IEnumerable<string> r) => r.Contains(Permissions.Admin) || r.Contains(Permissions.SuperAdmin);
            if (!(isActive && IsAdm(roles)) && !all.Any(a => a.EpfNo != epfNo && a.IsActive && IsAdm(a.Roles())))
                throw new ApiException(409, "At least one active System Administrator must remain");
            // the last Super Administrator cannot be removed, disabled or downgraded
            if (row.IsActive && row.Roles().Contains(Permissions.SuperAdmin) && !(isActive && roles.Contains(Permissions.SuperAdmin))
                && !all.Any(a => a.EpfNo != epfNo && a.IsActive && a.Roles().Contains(Permissions.SuperAdmin)))
                throw new ApiException(409, "At least one active Super Administrator must remain");
            row.PermissionsJson = new JsonObject { ["roles"] = new JsonArray(roles.Select(r => (JsonNode)JsonValue.Create(r)!).ToArray()) };
            row.Role = roles.Contains(Permissions.SuperAdmin) ? Permissions.SuperAdmin : roles.Contains(Permissions.Admin) ? Permissions.Admin : roles.FirstOrDefault() ?? row.Role;
            row.IsActive = isActive; row.UpdatedAt = Clock.Now();
            await w.SaveAdminUserAsync(row);
            var action = !activeBefore && isActive ? (existing == null || rolesBefore.Count == 0 ? "ADD_ADMIN_USER" : "ENABLE_ADMIN_USER")
                : activeBefore && !isActive ? (roles.Count == 0 ? "REMOVE_ADMIN_USER" : "DISABLE_ADMIN_USER")
                : !rolesBefore.OrderBy(x => x).SequenceEqual(roles.OrderBy(x => x)) ? "UPDATE_ROLES" : null;
            if (action != null)
                await w.AddAuditAsync(AuditService.Entry(user, AuditModules.Users, action, epfNo, action switch
                {
                    "ADD_ADMIN_USER" => $"Gave administrator access to {epfNo}", "ENABLE_ADMIN_USER" => $"Enabled administrator {epfNo}",
                    "REMOVE_ADMIN_USER" => $"Removed administrator access from {epfNo}", "DISABLE_ADMIN_USER" => $"Disabled administrator {epfNo}", _ => $"Changed the roles of {epfNo}"
                }, new JsonObject { ["roles"] = AuditService.Change(rolesBefore, isActive ? roles : new List<string>()), ["active"] = AuditService.Change(activeBefore, isActive) }));
            return (object)new { epf_no = epfNo, roles, is_active = row.IsActive };
        });
    }

    /// <summary>Cover or banner image for a record (images/covers or images/banners). Returns the stored path.</summary>
    public async Task<string> UploadAssetAsync(string folder, Stream content, long length, ClaimsPrincipal user, CancellationToken ct)
    {
        Permissions.Require(user, "edit");
        if (folder is not ("covers" or "banners")) throw new ApiException(400, "Unknown folder");
        var info = images.CheckPhoto(await ImageProbe.ReadAsync(content, ct), length, folder == "banners" ? "header image" : "image", header: folder == "banners");
        var name = $"{DateTime.UtcNow:yyyyMMdd-HHmmss}-{Guid.NewGuid().ToString("N")[..6]}.{info.Extension}";
        await images.SaveAsync("images/" + folder, name, content, ct);
        return $"images/{folder}/{name}";
    }
}
