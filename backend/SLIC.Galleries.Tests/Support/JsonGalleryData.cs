using Microsoft.Extensions.Logging;
using SLIC.Galleries.Api.Data;
using System.Collections;
using System.Collections.Concurrent;
using System.Text.Json;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Tests;

/* TEST DOUBLE ONLY (not part of the application): the former JSON file store, kept so the service tests run on isolated
   file copies without a database. The application stores business data in Oracle only (Data/Oracle). */
/* JSON data provider: the GALLERY_*.json files are the database during development and testing.
   - Reads: each table is deserialised once and kept as a snapshot until its file changes (checked by write time / size at most
     every 2 s, so edits made outside the API are picked up too). Submissions are indexed by parent and by id per snapshot.
   - Writes: one unit of work at a time (a single lock — this store is for ONE backend instance). Tables are re-read inside the
     lock, changed, and written atomically (temporary file + replace). If a later table fails, the tables already written are
     put back; anything that cannot be restored is written to recovery.log next to the data. */
public sealed class JsonGalleryData : IGalleryData
{
    private readonly string _dir;
    private readonly ILogger<JsonGalleryData> _log;
    private readonly SemaphoreSlim _writeLock = new(1, 1);
    private readonly ConcurrentDictionary<string, Snapshot> _snapshots = new();

    public event Action<IReadOnlySet<string>>? Changed;

    public JsonGalleryData(string directory, ILogger<JsonGalleryData> log)
    {
        _dir = directory;
        _log = log;
        if (!Directory.Exists(_dir)) throw new DirectoryNotFoundException($"JSON data directory not found: {_dir}");
    }

    private string FileOf(string table) => Path.Combine(_dir, table + ".json");

    /* ---------------- snapshots ---------------- */
    private sealed class Snapshot
    {
        public required DateTime WrittenAt; public required long Length; public DateTime CheckedAt;
        public required IList Rows;
        public ILookup<string, Submission>? ByParent; public Dictionary<long, Submission>? ById; public ILookup<string, Submission>? ByEpf;
        public ILookup<(string, long), ReviewHistory>? Reviews;
    }

    private Snapshot Snap(string table, Type rowType)
    {
        var file = FileOf(table);
        if (_snapshots.TryGetValue(table, out var s))
        {
            if (DateTime.UtcNow - s.CheckedAt < TimeSpan.FromSeconds(2)) return s;
            var fi = new FileInfo(file);
            if (fi.Exists && fi.LastWriteTimeUtc == s.WrittenAt && fi.Length == s.Length) { s.CheckedAt = DateTime.UtcNow; return s; }
        }
        var info = new FileInfo(file);
        var rows = Load(table, rowType);
        s = new Snapshot { WrittenAt = info.LastWriteTimeUtc, Length = info.Length, CheckedAt = DateTime.UtcNow, Rows = rows };
        _snapshots[table] = s;
        return s;
    }

    private IList Load(string table, Type rowType)
    {
        var listType = typeof(List<>).MakeGenericType(rowType);
        var file = FileOf(table);
        if (!File.Exists(file)) throw new FileNotFoundException($"Table file missing: {table}.json");
        using var fs = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        return (IList)(JsonSerializer.Deserialize(fs, listType, GalleryTables.Options) ?? Activator.CreateInstance(listType)!);
    }

    private IReadOnlyList<T> Rows<T>() where T : Row => (IReadOnlyList<T>)Snap(GalleryTables.ByType[typeof(T)], typeof(T)).Rows;

    private Snapshot SubSnap(SubmissionKind kind)
    {
        var s = Snap(GalleryTables.SubmissionTable(kind), GalleryTables.SubmissionType(kind));
        if (s.ById == null)
        {
            var subs = s.Rows.Cast<Submission>().ToList();
            s.ByParent = subs.ToLookup(x => x.ParentId);
            s.ByEpf = subs.OfType<EmployeeSubmission>().Where(x => x.EpfNo != null).Cast<Submission>().ToLookup(x => ((EmployeeSubmission)x).EpfNo!);
            s.ById = subs.GroupBy(x => x.SubmissionId).ToDictionary(g => g.Key, g => g.First());
        }
        return s;
    }

    /* ---------------- reads ---------------- */
    public Task<IReadOnlyList<GalleryEvent>> EventsAsync(CancellationToken ct = default) => Task.FromResult(Rows<GalleryEvent>());
    public Task<IReadOnlyList<Competition>> CompetitionsAsync(CancellationToken ct = default) => Task.FromResult(Rows<Competition>());
    public Task<IReadOnlyList<RegionBranch>> BranchesAsync(CancellationToken ct = default) => Task.FromResult(Rows<RegionBranch>());
    public Task<IReadOnlyList<Department>> DepartmentsAsync(CancellationToken ct = default) => Task.FromResult(Rows<Department>());
    public Task<IReadOnlyList<Category>> CategoriesAsync(CancellationToken ct = default) => Task.FromResult(Rows<Category>());
    public Task<IReadOnlyList<Employee>> EmployeesAsync(CancellationToken ct = default) => Task.FromResult(Rows<Employee>());
    public Task<IReadOnlyList<AdminUser>> AdminUsersAsync(CancellationToken ct = default) => Task.FromResult(Rows<AdminUser>());
    public Task<IReadOnlyList<GallerySetting>> SettingsAsync(CancellationToken ct = default) => Task.FromResult(Rows<GallerySetting>());
    public Task<IReadOnlyList<WebsiteContent>> WebsiteContentAsync(CancellationToken ct = default) => Task.FromResult(Rows<WebsiteContent>());
    public Task<IReadOnlyList<AdminAudit>> AuditAsync(CancellationToken ct = default) => Task.FromResult(Rows<AdminAudit>());

    public Task<AuditPage> AuditQueryAsync(AuditQuery q, CancellationToken ct = default)
    {
        var all = Rows<AdminAudit>();
        var names = Rows<Employee>().ToDictionary(e => e.EpfNo, e => e.EmployeeName, StringComparer.OrdinalIgnoreCase);
        var text = q.Text?.Trim();
        var rows = all.Where(a =>
            (string.IsNullOrEmpty(q.Epf) || string.Equals(a.EpfNo, q.Epf, StringComparison.OrdinalIgnoreCase))
            && (string.IsNullOrEmpty(q.Module) || a.Module == q.Module) && (string.IsNullOrEmpty(q.Action) || a.Action == q.Action)
            && (q.FromUtc == null || string.CompareOrdinal(a.CreatedAt, q.FromUtc) >= 0) && (q.ToUtc == null || string.CompareOrdinal(a.CreatedAt, q.ToUtc) < 0)
            && (string.IsNullOrEmpty(text) || a.Description.Contains(text, StringComparison.OrdinalIgnoreCase) || (a.EpfNo ?? "").Contains(text, StringComparison.OrdinalIgnoreCase)
                || (a.ReferenceId ?? "").Contains(text, StringComparison.OrdinalIgnoreCase) || (a.EpfNo != null && names.GetValueOrDefault(a.EpfNo, "").Contains(text, StringComparison.OrdinalIgnoreCase))))
            .OrderByDescending(a => a.AuditId).ToList();
        IReadOnlyList<AdminAudit> page = q.Limit < 0 ? rows : rows.Skip(Math.Max(0, q.Offset)).Take(q.Limit).ToList();
        return Task.FromResult(new AuditPage(page, rows.Count,
            q.Facets ? all.Select(a => a.Action).Distinct().OrderBy(x => x).ToList() : Array.Empty<string>(),
            q.Facets ? all.Where(a => a.EpfNo != null).Select(a => a.EpfNo!).Distinct(StringComparer.OrdinalIgnoreCase).ToList() : Array.Empty<string>()));
    }

    public Task<GalleryRecord?> RecordAsync(SubmissionKind? kind, string id, CancellationToken ct = default) => Task.FromResult(FindRecord(Rows<GalleryEvent>(), Rows<Competition>(), kind, id));

    private static GalleryRecord? FindRecord(IEnumerable<GalleryEvent> events, IEnumerable<Competition> comps, SubmissionKind? kind, string id) =>
        kind == SubmissionKind.Event ? events.FirstOrDefault(e => e.EventId == id)
        : kind == null ? (GalleryRecord?)events.FirstOrDefault(e => e.EventId == id) ?? comps.FirstOrDefault(c => c.CompetitionId == id)
        : comps.FirstOrDefault(c => c.CompetitionId == id && c.Kind == kind);

    public Task<IReadOnlyList<Submission>> SubmissionsOfAsync(SubmissionKind kind, string parentId, CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<Submission>>(SubSnap(kind).ByParent![parentId].ToList());

    public Task<Submission?> SubmissionAsync(SubmissionKind kind, long submissionId, CancellationToken ct = default) =>
        Task.FromResult(SubSnap(kind).ById!.GetValueOrDefault(submissionId));

    public Task<IReadOnlyList<Submission>> SubmissionsByEmployeeAsync(string epfNo, CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<Submission>>(new[] { SubmissionKind.Event, SubmissionKind.Internal }.SelectMany(k => SubSnap(k).ByEpf![epfNo]).ToList());

    public Task<IReadOnlyList<ReviewHistory>> ReviewsOfAsync(SubmissionKind kind, long submissionId, CancellationToken ct = default)
    {
        var s = Snap(GalleryTables.ReviewHistory, typeof(ReviewHistory));
        s.Reviews ??= s.Rows.Cast<ReviewHistory>().ToLookup(r => (r.SubmissionType, r.SubmissionId));
        return Task.FromResult<IReadOnlyList<ReviewHistory>>(s.Reviews[(kind.Code(), submissionId)].OrderBy(r => r.ReviewId).ToList());
    }

    public async Task<IReadOnlyList<ReviewHistory>> ReviewsOfParentAsync(SubmissionKind kind, string parentId, CancellationToken ct = default)
    {
        var ids = (await SubmissionsOfAsync(kind, parentId, ct)).Select(s => s.SubmissionId).ToHashSet();
        var s = Snap(GalleryTables.ReviewHistory, typeof(ReviewHistory));
        return s.Rows.Cast<ReviewHistory>().Where(r => r.SubmissionType == kind.Code() && ids.Contains(r.SubmissionId)).OrderBy(r => r.ReviewId).ToList();
    }

    /* ---------------- writes ---------------- */
    public async Task<T> WriteAsync<T>(Func<IGalleryWriter, Task<T>> work, CancellationToken ct = default)
    {
        await _writeLock.WaitAsync(ct);
        try
        {
            var w = new Writer(this);
            try
            {
                var result = await work(w);
                if (w.Dirty.Count > 0) Commit(w);
                return result;
            }
            catch
            {
                foreach (var undo in Enumerable.Reverse(w.Undo))
                {
                    try { undo(); } catch (Exception x) { Recovery(new { op = "undo", error = x.Message }); }
                }
                throw;
            }
        }
        finally { _writeLock.Release(); }
    }

    private void Commit(Writer w)
    {
        var written = new List<(string table, byte[]? before)>();
        try
        {
            foreach (var table in w.Dirty)
            {
                var file = FileOf(table);
                var before = File.Exists(file) ? File.ReadAllBytes(file) : null;
                WriteAtomic(file, w.Tables[table]);
                written.Add((table, before));
            }
        }
        catch (Exception ex)
        {
            _log.LogError(ex, "Write failed; restoring {Count} table(s)", written.Count);
            foreach (var (table, before) in Enumerable.Reverse(written))
            {
                try { if (before != null) File.WriteAllBytes(FileOf(table), before); }
                catch (Exception x) { Recovery(new { op = "restore-table", table, error = x.Message }); }
            }
            foreach (var t in w.Dirty) _snapshots.TryRemove(t, out _);
            throw;
        }
        foreach (var t in w.Dirty) _snapshots.TryRemove(t, out _);
        Changed?.Invoke(w.Dirty);
    }

    private static void WriteAtomic(string file, IList rows)
    {
        var tmp = file + "." + Environment.ProcessId + ".tmp";
        var json = JsonSerializer.SerializeToUtf8Bytes(rows, rows.GetType(), GalleryTables.Options);
        using (var fs = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None))
        {
            fs.Write(json);
            fs.WriteByte((byte)'\n');
            fs.Flush(true);
        }
        File.Move(tmp, file, overwrite: true);   // a replace on the same volume: readers see the old or the new file, never half of one
    }

    internal void Recovery(object entry)
    {
        try { File.AppendAllText(Path.Combine(_dir, "recovery.log"), JsonSerializer.Serialize(new { at = DateTimeOffset.Now, entry }) + Environment.NewLine); }
        catch (Exception ex) { _log.LogCritical(ex, "Could not write recovery.log: {Entry}", JsonSerializer.Serialize(entry)); }
    }

    /// <summary>A unit of work: tables are read fresh from disk (inside the write lock) the first time they are used.</summary>
    private sealed class Writer : IGalleryWriter
    {
        private readonly JsonGalleryData _db;
        public readonly Dictionary<string, IList> Tables = new();
        public readonly HashSet<string> Dirty = new();
        public readonly List<Action> Undo = new();
        public Writer(JsonGalleryData db) => _db = db;
        public void OnFailure(Action undo) => Undo.Add(undo);

        private List<T> Table<T>(string? name = null) where T : Row
        {
            name ??= GalleryTables.ByType[typeof(T)];
            if (!Tables.TryGetValue(name, out var list)) Tables[name] = list = _db.Load(name, typeof(T));
            return (List<T>)list;
        }
        private IList SubTable(SubmissionKind k)
        {
            var name = GalleryTables.SubmissionTable(k);
            if (!Tables.TryGetValue(name, out var list)) Tables[name] = list = _db.Load(name, GalleryTables.SubmissionType(k));
            return list;
        }

        public Task<GalleryRecord?> RecordAsync(SubmissionKind? kind, string id) => Task.FromResult(FindRecord(Table<GalleryEvent>(), Table<Competition>(), kind, id));
        public Task<Submission?> SubmissionAsync(SubmissionKind kind, long id) => Task.FromResult(SubTable(kind).Cast<Submission>().FirstOrDefault(s => s.SubmissionId == id));
        public Task<IReadOnlyList<Submission>> SubmissionsOfAsync(SubmissionKind kind, string parentId) =>
            Task.FromResult<IReadOnlyList<Submission>>(SubTable(kind).Cast<Submission>().Where(s => s.ParentId == parentId).ToList());
        public Task<IReadOnlyList<WebsiteContent>> WebsiteContentAsync() => Task.FromResult<IReadOnlyList<WebsiteContent>>(Table<WebsiteContent>());
        public Task<IReadOnlyList<Category>> CategoriesAsync() => Task.FromResult<IReadOnlyList<Category>>(Table<Category>());
        public Task<IReadOnlyList<GallerySetting>> SettingsAsync() => Task.FromResult<IReadOnlyList<GallerySetting>>(Table<GallerySetting>());

        public Task SaveRecordAsync(GalleryRecord record)
        {
            if (record is GalleryEvent e) Upsert(Table<GalleryEvent>(), e, x => x.EventId == e.EventId);
            else if (record is Competition c) Upsert(Table<Competition>(), c, x => x.CompetitionId == c.CompetitionId);
            return Task.CompletedTask;
        }

        public Task<long> NextSubmissionIdAsync(SubmissionKind kind)
        {
            var rows = SubTable(kind).Cast<Submission>();
            return Task.FromResult(rows.Select(s => s.SubmissionId).DefaultIfEmpty(0).Max() + 1);
        }

        public Task SaveSubmissionAsync(SubmissionKind kind, Submission submission)
        {
            var list = SubTable(kind);
            var i = list.Cast<Submission>().ToList().FindIndex(s => s.SubmissionId == submission.SubmissionId);
            if (i >= 0) list[i] = submission; else list.Add(submission);
            Dirty.Add(GalleryTables.SubmissionTable(kind));
            return Task.CompletedTask;
        }

        public Task AddAuditAsync(AdminAudit entry)
        {
            var t = Table<AdminAudit>();
            entry.AuditId = (t.Count == 0 ? 0 : t[^1].AuditId) + 1;   // rows are appended in id order
            t.Add(entry);
            Dirty.Add(GalleryTables.AdminAudit);
            return Task.CompletedTask;
        }

        public Task AddReviewAsync(ReviewHistory review)
        {
            var t = Table<ReviewHistory>();
            review.ReviewId = t.Select(r => r.ReviewId).DefaultIfEmpty(0).Max() + 1;
            t.Add(review);
            Dirty.Add(GalleryTables.ReviewHistory);
            return Task.CompletedTask;
        }

        public Task SaveWebsiteContentAsync(WebsiteContent row) { Upsert(Table<WebsiteContent>(), row, x => x.PageKey == row.PageKey); return Task.CompletedTask; }

        public Task SaveCategoryAsync(Category category)
        {
            var t = Table<Category>();
            if (category.CategoryId == 0) category.CategoryId = t.Select(c => c.CategoryId).DefaultIfEmpty(0).Max() + 1;
            Upsert(t, category, x => x.CategoryId == category.CategoryId);
            return Task.CompletedTask;
        }

        public Task DeleteCategoryAsync(int categoryId)
        {
            if (Table<Category>().RemoveAll(c => c.CategoryId == categoryId) > 0) Dirty.Add(GalleryTables.Categories);
            return Task.CompletedTask;
        }

        public Task<IReadOnlyList<Department>> DepartmentsAsync() => Task.FromResult<IReadOnlyList<Department>>(Table<Department>());
        public Task SaveDepartmentAsync(Department department) { Upsert(Table<Department>(), department, x => x.DepartmentId == department.DepartmentId); return Task.CompletedTask; }
        public Task<IReadOnlyList<RegionBranch>> BranchesAsync() => Task.FromResult<IReadOnlyList<RegionBranch>>(Table<RegionBranch>());
        public Task SaveBranchAsync(RegionBranch branch) { Upsert(Table<RegionBranch>(), branch, x => x.BranchId == branch.BranchId); return Task.CompletedTask; }
        public Task<bool> SetBranchManagersAsync(RegionBranch expected, string? branchManager, string? regionalManager, string updatedAt)
        {
            var branch = Table<RegionBranch>().FirstOrDefault(b => b.BranchId == expected.BranchId && b.IsActive &&
                b.BranchCode == expected.BranchCode && b.RegionName == expected.RegionName && b.BranchManager == expected.BranchManager && b.RegionalManager == expected.RegionalManager);
            if (branch == null) return Task.FromResult(false);
            branch.BranchManager = branchManager; branch.RegionalManager = regionalManager; branch.UpdatedAt = updatedAt;
            Dirty.Add(GalleryTables.RegionBranch);
            return Task.FromResult(true);
        }

        public Task<Employee?> EmployeeAsync(string epfNo) => Task.FromResult(Table<Employee>().FirstOrDefault(e => e.EpfNo == epfNo));
        public Task SaveEmployeeAsync(Employee employee) { Upsert(Table<Employee>(), employee, x => x.EpfNo == employee.EpfNo); return Task.CompletedTask; }
        public async Task<bool> InsertEmployeeIfMissingAsync(Employee employee)
        {
            if (await EmployeeAsync(employee.EpfNo) != null) return false;
            await SaveEmployeeAsync(employee);
            return true;
        }

        public Task<IReadOnlyList<AdminUser>> AdminUsersAsync() => Task.FromResult<IReadOnlyList<AdminUser>>(Table<AdminUser>());
        public Task SaveAdminUserAsync(AdminUser user)
        {
            var t = Table<AdminUser>();
            if (user.AdminUserId == 0) user.AdminUserId = t.Select(a => a.AdminUserId).DefaultIfEmpty(0).Max() + 1;
            Upsert(t, user, x => x.AdminUserId == user.AdminUserId);
            return Task.CompletedTask;
        }

        public Task SaveSettingAsync(GallerySetting setting) { Upsert(Table<GallerySetting>(), setting, x => x.SettingKey == setting.SettingKey); return Task.CompletedTask; }

        private void Upsert<T>(List<T> list, T row, Predicate<T> same) where T : Row
        {
            var i = list.FindIndex(same);
            if (i >= 0) list[i] = row; else list.Add(row);
            Dirty.Add(GalleryTables.ByType[typeof(T)]);
        }
    }
}
