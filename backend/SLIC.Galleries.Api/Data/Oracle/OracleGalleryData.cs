using System.Collections.Concurrent;
using Oracle.ManagedDataAccess.Client;
using SLIC.Galleries.Api.Data.Contracts;
using SLIC.Galleries.Api.Data;
using SLIC.Galleries.Api.Helpers;
using SLIC.Galleries.Api.Models;

namespace SLIC.Galleries.Api.Data.Oracle;

/* Oracle data provider (DataStorage:Provider = "Oracle"): the same contract as the JSON store, with targeted, parameterized SQL.
   Reads
     • small reference tables (events, competitions, branches, departments, categories, employees, administrators, settings,
       website content) are read whole — they hold tens to a few thousand rows — and kept as shared read-only snapshots until
       this application changes them (or for at most ReferenceTtl, in case a DBA changes a row directly);
     • submissions are read per event / competition (index on the parent id) and cached per parent; a write invalidates only
       the parents it touched; one submission / one employee's submissions / one submission's review history are single
       indexed queries; the audit trail is paged and filtered in SQL (AuditQueryAsync).
     Concurrent identical cache rebuilds share one query (Lazy<Task>), so a burst of visitors never runs the same query twice.
   Writes (WriteAsync)
     • one unit of work = one connection + one transaction: every row it changes is committed together or rolled back together,
       and the registered undo steps (file moves) run on failure;
     • reading the event / competition or a submission inside a unit of work locks that row (SELECT … FOR UPDATE), so allowance
       checks and saves of simultaneous uploads / edits / removals are serialised by the database, not only by this process;
     • new identifiers come from SEQ_GALLERY_* sequences (never MAX + 1);
     • publication_version of an event / competition goes up in the same transaction whenever its public content can change
       (the published record itself, or the approved photographs of one of its submissions) — the public cache keys on it.
   Caches are cleared only after the commit. There is no fallback to JSON or to another database when Oracle is unavailable. */
public sealed class OracleGalleryData : IGalleryData
{
    private readonly OracleConnectionFactory _f;
    private readonly ILogger<OracleGalleryData> _log;
    private readonly SemaphoreSlim _writeLock = new(1, 1);   // one unit of work at a time in this process (row locks cover other processes)
    private static readonly TimeSpan ReferenceTtl = TimeSpan.FromSeconds(60);
    private readonly ConcurrentDictionary<string, (Lazy<Task<object>> load, DateTime at)> _tables = new();
    private readonly ConcurrentDictionary<(SubmissionKind, string), Lazy<Task<IReadOnlyList<Submission>>>> _byParent = new();
    /// <summary>Fingerprint of the rows each cached submission list was read from (see <see cref="FingerprintAsync"/>).</summary>
    private readonly ConcurrentDictionary<(SubmissionKind, string), string> _fingerprints = new();
    /* per-table and per-parent versions: a change invalidates only what it touched, and a load that started before that change
       is not kept (it may hold the old rows). A sign-in or an audit row no longer drops unrelated caches. */
    private readonly ConcurrentDictionary<string, long> _tableVer = new();
    private readonly ConcurrentDictionary<(SubmissionKind, string), long> _parentVer = new();

    public event Action<IReadOnlySet<string>>? Changed;

    public OracleGalleryData(OracleConnectionFactory f, ILogger<OracleGalleryData> log) { _f = f; _log = log; }

    /* ---------------- low-level helpers ---------------- */
    internal static OracleCommand Cmd(OracleConnection c, string sql, OracleTransaction? tx = null)
    {
        var cmd = c.CreateCommand();
        cmd.BindByName = true; cmd.CommandText = sql; cmd.InitialLOBFetchSize = -1;   // CLOBs arrive with the row (no extra round trips)
        cmd.CommandTimeout = 30;
        cmd.FetchSize = 8 * 1024 * 1024;   // bytes per round trip: a submission list with its CLOBs arrives in a few round trips, not hundreds                                                     // seconds; a stuck statement fails instead of hanging a request
        if (tx != null) cmd.Transaction = tx;
        return cmd;
    }
    internal static void P(OracleCommand c, string name, object? value, OracleDbType type = OracleDbType.Varchar2) =>
        c.Parameters.Add(new OracleParameter(name, type) { Value = value ?? DBNull.Value });

    private static async Task<List<T>> QueryAsync<T>(OracleConnection c, OracleTransaction? tx, string where, Action<OracleCommand>? bind = null, string? order = null, bool forUpdate = false)
    {
        var m = OracleMap.Of<T>();
        await using var cmd = Cmd(c, $"SELECT {m.ColumnList} FROM {m.Table}{(where.Length > 0 ? " WHERE " + where : "")}{(order != null ? " ORDER BY " + order : "")}{(forUpdate ? " FOR UPDATE" : "")}", tx);
        bind?.Invoke(cmd);
        await using var r = await cmd.ExecuteReaderAsync();
        var list = new List<T>();
        while (await r.ReadAsync()) list.Add((T)m.Read(r));
        return list;
    }

    private async Task<T> ReadAsync<T>(Func<OracleConnection, Task<T>> work, CancellationToken ct)
    {
        await using var c = await _f.OpenAsync(ct);
        try { return await work(c); }
        catch (OracleException e) { throw Translate(e); }
    }

    internal ApiException Translate(OracleException e)
    {
        _log.LogError("Oracle error ORA-{Number} in the gallery data provider", e.Number);   // never the statement values
        return e.Number switch
        {
            942 => new ApiException(503, "The gallery database is not set up correctly. Please contact ICT.", "DATABASE_UNAVAILABLE"),
            1 => new ApiException(409, "This record already exists — reload and try again.", "DUPLICATE"),
            2291 or 2292 => new ApiException(409, "This change refers to a record that does not exist or is still in use.", "REFERENCE"),
            12899 => new ApiException(400, "A value is too long to be saved.", "VALUE_TOO_LONG"),
            _ => new ApiException(503, "The database is temporarily unavailable. Please try again later.", "DATABASE_UNAVAILABLE")
        };
    }

    /* ---------------- cached reference tables ---------------- */
    private async Task<IReadOnlyList<T>> Table<T>(CancellationToken ct, string? order = null) where T : Row
    {
        var name = OracleMap.Of<T>().Table;
        var ver = _tableVer.GetValueOrDefault(name);
        var entry = _tables.AddOrUpdate(name,
            _ => (new Lazy<Task<object>>(() => LoadAsync<T>(order)), DateTime.UtcNow),
            (_, old) => DateTime.UtcNow - old.at < ReferenceTtl && !(old.load.IsValueCreated && old.load.Value.IsFaulted) ? old : (new Lazy<Task<object>>(() => LoadAsync<T>(order)), DateTime.UtcNow));
        try { return (IReadOnlyList<T>)await entry.load.Value; }
        catch { _tables.TryRemove(new KeyValuePair<string, (Lazy<Task<object>>, DateTime)>(name, entry)); throw; }
        finally { if (ver != _tableVer.GetValueOrDefault(name)) _tables.TryRemove(name, out _); }   // this table changed meanwhile: next read reloads
    }
    private Task<object> LoadAsync<T>(string? order) where T : Row =>
        ReadAsync<object>(async c => (IReadOnlyList<T>)await QueryAsync<T>(c, null, "", order: order ?? string.Join(", ", OracleMap.Of<T>().Key)), CancellationToken.None);

    // events / competitions keep their creation order (row_seq), as the JSON files did — lists show them in that order
    public Task<IReadOnlyList<GalleryEvent>> EventsAsync(CancellationToken ct = default) => Table<GalleryEvent>(ct, "row_seq NULLS LAST, event_id");
    public Task<IReadOnlyList<Competition>> CompetitionsAsync(CancellationToken ct = default) => Table<Competition>(ct, "row_seq NULLS LAST, competition_id");
    public Task<IReadOnlyList<RegionBranch>> BranchesAsync(CancellationToken ct = default) => Table<RegionBranch>(ct);
    public Task<IReadOnlyList<Department>> DepartmentsAsync(CancellationToken ct = default) => Table<Department>(ct);
    public Task<IReadOnlyList<Category>> CategoriesAsync(CancellationToken ct = default) => Table<Category>(ct);
    public Task<IReadOnlyList<Employee>> EmployeesAsync(CancellationToken ct = default) => Table<Employee>(ct);
    public Task<IReadOnlyList<AdminUser>> AdminUsersAsync(CancellationToken ct = default) => Table<AdminUser>(ct);
    public Task<IReadOnlyList<GallerySetting>> SettingsAsync(CancellationToken ct = default) => Table<GallerySetting>(ct);
    public Task<IReadOnlyList<WebsiteContent>> WebsiteContentAsync(CancellationToken ct = default) => Table<WebsiteContent>(ct);

    /// <summary>The whole audit trail (export only; the Audit Trail screen uses <see cref="AuditQueryAsync"/>). Never cached.</summary>
    public Task<IReadOnlyList<AdminAudit>> AuditAsync(CancellationToken ct = default) =>
        ReadAsync<IReadOnlyList<AdminAudit>>(async c => await QueryAsync<AdminAudit>(c, null, "", order: "audit_id"), ct);

    public Task<AuditPage> AuditQueryAsync(AuditQuery q, CancellationToken ct = default) => ReadAsync(c => OracleAudit.QueryAsync(c, q), ct);

    public async Task<GalleryRecord?> RecordAsync(SubmissionKind? kind, string id, CancellationToken ct = default)
    {
        if (kind == SubmissionKind.Event) return (await EventsAsync(ct)).FirstOrDefault(e => e.EventId == id);
        if (kind == null) return (GalleryRecord?)(await EventsAsync(ct)).FirstOrDefault(e => e.EventId == id) ?? (await CompetitionsAsync(ct)).FirstOrDefault(c => c.CompetitionId == id);
        return (await CompetitionsAsync(ct)).FirstOrDefault(c => c.CompetitionId == id && c.Kind == kind);
    }

    /* ---------------- submissions ---------------- */
    private static string ParentCol(SubmissionKind k) => k == SubmissionKind.Event ? "event_id" : "competition_id";

    /// <summary>A cheap server-side fingerprint of one event's / competition's submission rows: row count, highest id, the summed
    /// lengths of each photograph list (a photograph added, removed or moved between pending / approved / rejected changes them)
    /// and a hash of every row's updated_at. No CLOB content is transferred.</summary>
    private static async Task<string> FingerprintAsync(OracleConnection c, OracleTransaction? tx, SubmissionKind kind, string parentId)
    {
        var table = OracleMap.Of(GalleryTables.SubmissionType(kind)).Table;
        await using var cmd = Cmd(c, $"SELECT {FingerprintSql} FROM {table} WHERE {ParentCol(kind)} = :p", tx);
        P(cmd, "p", parentId);
        return Convert.ToString(await cmd.ExecuteScalarAsync())!;
    }

    private const string FingerprintSql = "COUNT(*) || '|' || NVL(MAX(submission_id), 0) || '|' || NVL(SUM(DBMS_LOB.GETLENGTH(pending_images_json)), 0) || '|' || NVL(SUM(DBMS_LOB.GETLENGTH(approved_images_json)), 0)"
        + " || '|' || NVL(SUM(DBMS_LOB.GETLENGTH(rejected_images_json)), 0) || '|' || NVL(SUM(ORA_HASH(submission_id || '/' || updated_at)), 0)";
    private const string EmptyFingerprint = "0|0|0|0|0|0";

    /* ---- cold start: one query per submission table instead of one per event / competition ----
       The first time a submission list of a kind is needed, every row of that table is read once (one statement) together with
       every parent's fingerprint (one grouped statement), from one read-only snapshot, and cached per parent; records of that
       kind without submissions are cached as empty. A parent changed while this ran is skipped (loaded on its own later). The
       public index needs all of these lists anyway, so this does not add memory; it removes the N+1 queries after a restart. */
    private readonly ConcurrentDictionary<SubmissionKind, Lazy<Task>> _warm = new();
    private Task WarmAsync(SubmissionKind kind)
    {
        var lazy = _warm.GetOrAdd(kind, k => new Lazy<Task>(() => WarmCoreAsync(k)));
        return lazy.Value.ContinueWith(t => { if (!t.IsCompletedSuccessfully) _warm.TryRemove(new KeyValuePair<SubmissionKind, Lazy<Task>>(kind, lazy)); }, TaskScheduler.Default);
    }
    private async Task WarmCoreAsync(SubmissionKind kind)
    {
        var before = new Dictionary<(SubmissionKind, string), long>(_parentVer);
        IEnumerable<string> parentIds = kind == SubmissionKind.Event ? (await EventsAsync()).Select(e => e.EventId)
            : (await CompetitionsAsync()).Where(c => c.Kind == kind).Select(c => c.CompetitionId);
        var (rows, fps) = await ReadAsync(async c =>
        {
            await using var ro = c.BeginTransaction(System.Data.IsolationLevel.Serializable);
            await using (var set = Cmd(c, "SET TRANSACTION READ ONLY", ro)) { try { await set.ExecuteNonQueryAsync(); } catch (OracleException) { } }
            var all = await SubsAsync(c, ro, kind, "", _ => { });
            await ro.CommitAsync();
            return (all, new Dictionary<string, string>());
        }, CancellationToken.None);
        var groups = rows.GroupBy(x => x.ParentId).ToDictionary(g => g.Key, g => (IReadOnlyList<Submission>)g.ToList());
        foreach (var p in parentIds.Concat(groups.Keys).Distinct())
        {
            var key = (kind, p);
            if (_parentVer.GetValueOrDefault(key) != before.GetValueOrDefault(key) || _byParent.ContainsKey(key)) continue;   // changed meanwhile / already loaded
            var list = groups.TryGetValue(p, out var L) ? L : Array.Empty<Submission>();
            if (!groups.ContainsKey(p)) _fingerprints[key] = EmptyFingerprint;   // other fingerprints: computed by the first unit of work that needs one
            _byParent.TryAdd(key, new Lazy<Task<IReadOnlyList<Submission>>>(Task.FromResult(list))   /* already evaluated */);
        }
    }

    private static Task<List<Submission>> SubsAsync(OracleConnection c, OracleTransaction? tx, SubmissionKind k, string where, Action<OracleCommand> bind, bool forUpdate = false) => k switch
    {
        SubmissionKind.Event => QueryAsync<EventSubmission>(c, tx, where, bind, "submission_id", forUpdate).ContinueWith(t => t.Result.Cast<Submission>().ToList()),
        SubmissionKind.Open => QueryAsync<OpenSubmission>(c, tx, where, bind, "submission_id", forUpdate).ContinueWith(t => t.Result.Cast<Submission>().ToList()),
        _ => QueryAsync<InternalSubmission>(c, tx, where, bind, "submission_id", forUpdate).ContinueWith(t => t.Result.Cast<Submission>().ToList())
    };

    public async Task<IReadOnlyList<Submission>> SubmissionsOfAsync(SubmissionKind kind, string parentId, CancellationToken ct = default)
    {
        var key = (kind, parentId);
        if (!_byParent.ContainsKey(key)) { try { await WarmAsync(kind); } catch (Exception e) { _log.LogWarning(e, "Submission warm-up failed; loading per record"); } }
        var ver = _parentVer.GetValueOrDefault(key);
        var lazy = _byParent.GetOrAdd(key, _ => new Lazy<Task<IReadOnlyList<Submission>>>(() =>
            ReadAsync<IReadOnlyList<Submission>>(async c =>
            {
                // the rows and their fingerprint from ONE read-only snapshot (Oracle READ ONLY transaction), so they always match
                await using var ro = c.BeginTransaction(System.Data.IsolationLevel.Serializable);
                await using (var set = Cmd(c, "SET TRANSACTION READ ONLY", ro)) { try { await set.ExecuteNonQueryAsync(); } catch (OracleException) { /* already in a snapshot */ } }
                var list = await SubsAsync(c, ro, kind, ParentCol(kind) + " = :p", cmd => P(cmd, "p", parentId));
                _fingerprints[key] = await FingerprintAsync(c, ro, kind, parentId);
                await ro.CommitAsync();
                return (IReadOnlyList<Submission>)list;
            }, CancellationToken.None)));
        try { return await lazy.Value; }
        catch { _byParent.TryRemove(new KeyValuePair<(SubmissionKind, string), Lazy<Task<IReadOnlyList<Submission>>>>(key, lazy)); throw; }
        finally { if (ver != _parentVer.GetValueOrDefault(key)) _byParent.TryRemove(key, out _); }
    }

    public Task<Submission?> SubmissionAsync(SubmissionKind kind, long submissionId, CancellationToken ct = default) =>
        ReadAsync(async c => (await SubsAsync(c, null, kind, "submission_id = :id", cmd => P(cmd, "id", submissionId, OracleDbType.Int64))).FirstOrDefault(), ct);

    public Task<IReadOnlyList<Submission>> SubmissionsByEmployeeAsync(string epfNo, CancellationToken ct = default) =>
        ReadAsync<IReadOnlyList<Submission>>(async c =>
            (await SubsAsync(c, null, SubmissionKind.Event, "epf_no = :e", cmd => P(cmd, "e", epfNo)))
                .Concat(await SubsAsync(c, null, SubmissionKind.Internal, "epf_no = :e", cmd => P(cmd, "e", epfNo))).ToList(), ct);

    public Task<IReadOnlyList<ReviewHistory>> ReviewsOfAsync(SubmissionKind kind, long submissionId, CancellationToken ct = default) =>
        ReadAsync<IReadOnlyList<ReviewHistory>>(async c => await QueryAsync<ReviewHistory>(c, null, "submission_type = :t AND submission_id = :id",
            cmd => { P(cmd, "t", kind.Code()); P(cmd, "id", submissionId, OracleDbType.Int64); }, "review_id"), ct);

    public Task<IReadOnlyList<ReviewHistory>> ReviewsOfParentAsync(SubmissionKind kind, string parentId, CancellationToken ct = default) =>
        ReadAsync<IReadOnlyList<ReviewHistory>>(async c =>
        {
            var m = OracleMap.Of<ReviewHistory>(); var sub = OracleMap.Of(GalleryTables.SubmissionType(kind));
            await using var cmd = Cmd(c, $"SELECT {string.Join(", ", m.Columns.Select(x => "r." + x.Name))} FROM {m.Table} r JOIN {sub.Table} s ON s.submission_id = r.submission_id"
                + $" WHERE r.submission_type = :t AND s.{ParentCol(kind)} = :p ORDER BY r.review_id");
            P(cmd, "t", kind.Code()); P(cmd, "p", parentId);
            await using var r = await cmd.ExecuteReaderAsync();
            var list = new List<ReviewHistory>();
            while (await r.ReadAsync()) list.Add((ReviewHistory)m.Read(r));
            return list;
        }, ct);

    /* ---------------- cache invalidation ---------------- */
    /// <summary>Clears cached tables / submission parents after a commit (also used by the employee store's own writes).</summary>
    public void NotifyChanged(IReadOnlySet<string> tables, IEnumerable<(SubmissionKind, string)>? parents = null)
    {
        foreach (var t in tables) { _tableVer.AddOrUpdate(t, 1, (_, v) => v + 1); _tables.TryRemove(t, out _); }
        foreach (var p in parents ?? Enumerable.Empty<(SubmissionKind, string)>()) { _parentVer.AddOrUpdate(p, 1, (_, v) => v + 1); _byParent.TryRemove(p, out _); _fingerprints.TryRemove(p, out _); }
        Changed?.Invoke(tables);
    }

    /// <summary>After a commit: a cached submission list of a touched parent is updated in memory with the rows just saved (copies),
    /// instead of being re-read — a busy event with thousands of submissions is not reloaded after every upload. Returns the
    /// parents that were not cached (they are simply dropped).</summary>
    private List<(SubmissionKind, string)> MergeSaved(Writer w)
    {
        var stale = new List<(SubmissionKind, string)>();
        foreach (var key in w.Parents)
        {
            if (_byParent.TryGetValue(key, out var lazy) && lazy.IsValueCreated && lazy.Value.IsCompletedSuccessfully)
            {
                var type = GalleryTables.SubmissionType(key.Item1);
                var saved = w.Saved.Where(s => s.Kind == key.Item1 && s.Row.ParentId == key.Item2)
                    .Select(s => (Submission)System.Text.Json.JsonSerializer.Deserialize(System.Text.Json.JsonSerializer.Serialize(s.Row, type, GalleryTables.Options), type, GalleryTables.Options)!)
                    .GroupBy(s => s.SubmissionId).ToDictionary(g => g.Key, g => g.Last());
                var merged = lazy.Value.Result.Where(s => !saved.ContainsKey(s.SubmissionId)).Concat(saved.Values).OrderBy(s => s.SubmissionId).ToList();
                _byParent[key] = new Lazy<Task<IReadOnlyList<Submission>>>(Task.FromResult<IReadOnlyList<Submission>>(merged))   /* already evaluated: reused by the next unit of work */;
                if (w.Fingerprints.TryGetValue(key, out var fp)) _fingerprints[key] = fp; else _fingerprints.TryRemove(key, out _);
            }
            else stale.Add(key);
        }
        return stale;
    }

    /* ---------------- writes ---------------- */
    public async Task<T> WriteAsync<T>(Func<IGalleryWriter, Task<T>> work, CancellationToken ct = default)
    {
        await _writeLock.WaitAsync(ct);
        OracleConnection? c = null; OracleTransaction? tx = null; Writer? w = null;
        try
        {
            c = await _f.OpenAsync(ct);
            tx = c.BeginTransaction(System.Data.IsolationLevel.ReadCommitted);
            w = new Writer(this, c, tx);
            var result = await work(w);
            foreach (var key in w.Parents) w.Fingerprints[key] = await FingerprintAsync(c, tx, key.Item1, key.Item2);   // the state being committed
            await tx.CommitAsync(ct);
            if (w.Dirty.Count > 0) { var stale = MergeSaved(w); NotifyChanged(w.Dirty, stale); }
            return result;
        }
        catch (Exception ex)
        {
            if (tx != null) { try { await tx.RollbackAsync(CancellationToken.None); } catch (Exception rb) { _log.LogError(rb, "Rollback failed"); } }
            if (w != null)
                foreach (var undo in Enumerable.Reverse(w.Undo))
                {
                    try { undo(); } catch (Exception x) { _log.LogCritical(x, "An undo step failed after a rolled-back unit of work"); }
                }
            if (ex is OracleException oe) throw Translate(oe);
            throw;
        }
        finally
        {
            if (tx != null) await tx.DisposeAsync();
            if (c != null) await c.DisposeAsync();
            _writeLock.Release();
        }
    }

    private sealed class Writer(OracleGalleryData db, OracleConnection c, OracleTransaction tx) : IGalleryWriter
    {
        public readonly HashSet<string> Dirty = new();
        public readonly HashSet<(SubmissionKind, string)> Parents = new();
        public readonly List<(SubmissionKind Kind, Submission Row)> Saved = new();
        public readonly List<Action> Undo = new();
        public void OnFailure(Action undo) => Undo.Add(undo);

        private Task<List<T>> Q<T>(string where, Action<OracleCommand>? bind = null, bool forUpdate = false, string? order = null) =>
            QueryAsync<T>(c, tx, where, bind, order ?? string.Join(", ", OracleMap.Of<T>().Key), forUpdate);

        private async Task<long> NextAsync(string seq)
        {
            await using var cmd = Cmd(c, $"SELECT {seq}.NEXTVAL FROM dual", tx);
            return Convert.ToInt64(await cmd.ExecuteScalarAsync());
        }

        private async Task<int> ExecAsync(string sql, Action<OracleCommand> bind)
        {
            await using var cmd = Cmd(c, sql, tx); bind(cmd);
            return await cmd.ExecuteNonQueryAsync();
        }

        /// <summary>UPDATE by key; INSERT when no row was updated. Every column is bound.</summary>
        private async Task UpsertAsync<T>(T row) where T : Row
        {
            var m = OracleMap.Of<T>();
            void Bind(OracleCommand cmd) { foreach (var col in m.Columns) cmd.Parameters.Add(m.Param(col, OracleMap.Value(col, row))); }
            if (await ExecAsync(m.UpdateSql, Bind) == 0) await ExecAsync(m.InsertSql, Bind);
            Dirty.Add(m.Table);
        }

        /* reads see this unit's own changes (same transaction) */
        public async Task<GalleryRecord?> RecordAsync(SubmissionKind? kind, string id)
        {
            // the record row is locked until the unit of work ends: allowance check + save are atomic across processes too
            if (kind is SubmissionKind.Event or null && (await Q<GalleryEvent>("event_id = :id", x => P(x, "id", id), forUpdate: true)).FirstOrDefault() is { } e) return e;
            if (kind == SubmissionKind.Event) return null;
            var comp = (await Q<Competition>("competition_id = :id", x => P(x, "id", id), forUpdate: true)).FirstOrDefault();
            return comp != null && (kind == null || comp.Kind == kind) ? comp : null;
        }

        public async Task<Submission?> SubmissionAsync(SubmissionKind kind, long id) =>
            (await SubsAsync(c, tx, kind, "submission_id = :id", x => P(x, "id", id, OracleDbType.Int64), forUpdate: true)).FirstOrDefault();

        public readonly Dictionary<(SubmissionKind, string), string> Fingerprints = new();

        /// <summary>Inside a unit of work (normally after the parent row was locked by RecordAsync): the committed cached list is
        /// reused when the database still holds exactly those rows — same fingerprint — and this unit has not saved any submission
        /// of the parent yet; otherwise the rows are read. Lists returned here are read-only for the caller (every service only
        /// counts or searches them). Saves 1–3 s per upload on events with thousands of submissions.</summary>
        public async Task<IReadOnlyList<Submission>> SubmissionsOfAsync(SubmissionKind kind, string parentId)
        {
            var key = (kind, parentId);
            if (!Parents.Contains(key) && db._byParent.TryGetValue(key, out var lazy) && lazy.IsValueCreated && lazy.Value.IsCompletedSuccessfully
                && db._fingerprints.TryGetValue(key, out var cached) && cached == await FingerprintAsync(c, tx, kind, parentId))
                return lazy.Value.Result;
            return await SubsAsync(c, tx, kind, ParentCol(kind) + " = :p", x => P(x, "p", parentId));
        }

        public async Task<IReadOnlyList<WebsiteContent>> WebsiteContentAsync() => await Q<WebsiteContent>("");
        public async Task<IReadOnlyList<Category>> CategoriesAsync() => await Q<Category>("");
        public async Task<IReadOnlyList<GallerySetting>> SettingsAsync() => await Q<GallerySetting>("");
        public async Task<IReadOnlyList<AdminUser>> AdminUsersAsync() => await Q<AdminUser>("");
        public async Task<IReadOnlyList<RegionBranch>> BranchesAsync() => await Q<RegionBranch>("");
        public async Task<IReadOnlyList<Department>> DepartmentsAsync() => await Q<Department>("");
        public async Task<Employee?> EmployeeAsync(string epfNo) => (await Q<Employee>("epf_no = :e", x => P(x, "e", epfNo))).FirstOrDefault();

        /* events / competitions: publication_version goes up whenever a published (or just (un)published) record changes */
        public async Task SaveRecordAsync(GalleryRecord record)
        {
            var (table, idCol) = record is GalleryEvent ? (GalleryTables.Events, "event_id") : (GalleryTables.Competitions, "competition_id");
            string? oldStatus = null; int oldVersion = 0;
            await using (var cmd = Cmd(c, $"SELECT publish_status, publication_version FROM {table} WHERE {idCol} = :id FOR UPDATE", tx))
            {
                P(cmd, "id", record.Id);
                await using var r = await cmd.ExecuteReaderAsync();
                if (await r.ReadAsync()) { oldStatus = r.GetString(0); oldVersion = Convert.ToInt32(r.GetValue(1)); }
            }
            record.PublicationVersion = oldStatus == "PUBLISHED" || record.IsPublished ? oldVersion + 1 : oldVersion;
            if (record is GalleryEvent e) await UpsertAsync(e); else await UpsertAsync((Competition)record);
            // a new record goes to the end of the list (row_seq is display order only — not an identifier)
            if (oldStatus == null) await ExecAsync($"UPDATE {table} SET row_seq = (SELECT NVL(MAX(row_seq), 0) + 1 FROM {table}) WHERE {idCol} = :id", x => P(x, "id", record.Id));
        }

        public async Task<long> NextSubmissionIdAsync(SubmissionKind kind) => await NextAsync(kind switch
        {
            SubmissionKind.Event => "SEQ_GALLERY_EVENT_SUBMISSIONS", SubmissionKind.Open => "SEQ_GALLERY_OPEN_SUBMISSIONS", _ => "SEQ_GALLERY_INTERNAL_SUBS"
        });

        public async Task SaveSubmissionAsync(SubmissionKind kind, Submission s)
        {
            // when the approved photographs change, the parent's public content changes: bump its publication_version (if published)
            var m = OracleMap.Of(GalleryTables.SubmissionType(kind));
            string? before = null;
            await using (var cmd = Cmd(c, $"SELECT approved_images_json FROM {m.Table} WHERE submission_id = :id", tx))
            {
                P(cmd, "id", s.SubmissionId, OracleDbType.Int64);
                var v = await cmd.ExecuteScalarAsync(); before = v is null or DBNull ? null : Convert.ToString(v);
            }
            var after = OracleMap.Value(m.Col("approved_images_json"), s) as string;
            if (before != after && !(string.IsNullOrEmpty(before) && after == "[]"))
            {
                var (parentTable, idCol) = kind == SubmissionKind.Event ? (GalleryTables.Events, "event_id") : (GalleryTables.Competitions, "competition_id");
                if (await ExecAsync($"UPDATE {parentTable} SET publication_version = publication_version + 1 WHERE {idCol} = :p AND publish_status = 'PUBLISHED'", x => P(x, "p", s.ParentId)) > 0)
                    Dirty.Add(parentTable);
            }
            switch (s)
            {
                case EventSubmission e: await UpsertAsync(e); break;
                case InternalSubmission i: await UpsertAsync(i); break;
                case OpenSubmission o: await UpsertAsync(o); break;
            }
            Parents.Add((kind, s.ParentId)); Saved.Add((kind, s));
        }

        public async Task AddReviewAsync(ReviewHistory review)
        {
            review.ReviewId = await NextAsync("SEQ_GALLERY_REVIEW_HISTORY");
            var m = OracleMap.Of<ReviewHistory>();
            await ExecAsync(m.InsertSql, x => { foreach (var col in m.Columns) x.Parameters.Add(m.Param(col, OracleMap.Value(col, review))); });
            Dirty.Add(m.Table);
        }

        public async Task AddAuditAsync(AdminAudit entry)   // append only: there is no update or delete of audit rows anywhere
        {
            entry.AuditId = await NextAsync("SEQ_GALLERY_ADMIN_AUDIT");
            var m = OracleMap.Of<AdminAudit>();
            await ExecAsync(m.InsertSql, x => { foreach (var col in m.Columns) x.Parameters.Add(m.Param(col, OracleMap.Value(col, entry))); });
            Dirty.Add(m.Table);
        }

        public async Task SaveWebsiteContentAsync(WebsiteContent row)
        {
            // identified by page_key (as in the JSON store); the public pages show it immediately, so every save is a new version
            var existing = (await Q<WebsiteContent>("page_key = :k", x => P(x, "k", row.PageKey), forUpdate: true)).FirstOrDefault();
            row.WebsiteContentId = existing?.WebsiteContentId ?? (row.WebsiteContentId > 0 ? row.WebsiteContentId : (int)await NextAsync("SEQ_GALLERY_WEBSITE_CONTENT"));
            row.PublicationVersion = (existing?.PublicationVersion ?? 0) + 1;
            await UpsertAsync(row);
        }

        public async Task SaveCategoryAsync(Category category)
        {
            if (category.CategoryId == 0) category.CategoryId = (int)await NextAsync("SEQ_GALLERY_CATEGORIES");
            await UpsertAsync(category);
        }

        public async Task DeleteCategoryAsync(int categoryId)
        {
            if (await ExecAsync("DELETE FROM GALLERY_CATEGORIES WHERE category_id = :id", x => P(x, "id", categoryId, OracleDbType.Int32)) > 0) Dirty.Add(GalleryTables.Categories);
        }

        public Task SaveSettingAsync(GallerySetting setting) => UpsertAsync(setting);
        public Task SaveDepartmentAsync(Department department) => UpsertAsync(department);
        public Task SaveBranchAsync(RegionBranch branch) => UpsertAsync(branch);
        public Task SaveEmployeeAsync(Employee employee) => UpsertAsync(employee);

        public async Task<bool> SetBranchManagersAsync(RegionBranch expected, string? branchManager, string? regionalManager, string updatedAt)
        {
            var changed = await ExecAsync("""
                UPDATE GALLERY_REGION_BRANCH
                SET branch_manager = :bm, regional_manager = :rm, updated_at = :at
                WHERE branch_id = :id AND is_active = 1
                  AND DECODE(branch_code, :code, 1, 0) = 1 AND DECODE(region_name, :region, 1, 0) = 1
                  AND DECODE(branch_manager, :oldbm, 1, 0) = 1 AND DECODE(regional_manager, :oldrm, 1, 0) = 1
                """, cmd =>
                {
                    P(cmd, "bm", branchManager); P(cmd, "rm", regionalManager); P(cmd, "at", updatedAt);
                    P(cmd, "id", expected.BranchId); P(cmd, "code", expected.BranchCode); P(cmd, "region", expected.RegionName);
                    P(cmd, "oldbm", expected.BranchManager); P(cmd, "oldrm", expected.RegionalManager);
                });
            if (changed > 0) Dirty.Add(GalleryTables.RegionBranch);
            return changed == 1;
        }

        public async Task<bool> InsertEmployeeIfMissingAsync(Employee employee)
        {
            if (await EmployeeAsync(employee.EpfNo) != null) return false;
            var map = OracleMap.Of<Employee>();
            try
            {
                await ExecAsync(map.InsertSql, cmd => { foreach (var col in map.Columns) cmd.Parameters.Add(map.Param(col, OracleMap.Value(col, employee))); });
                Dirty.Add(map.Table);
                return true;
            }
            catch (OracleException e) when (e.Number == 1)
            {
                if (await EmployeeAsync(employee.EpfNo) != null) return false;
                throw;
            }
        }

        public async Task SaveAdminUserAsync(AdminUser user)
        {
            if (user.AdminUserId == 0) user.AdminUserId = (int)await NextAsync("SEQ_GALLERY_ADMIN_USERS");
            await UpsertAsync(user);
        }
    }
}
