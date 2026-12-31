# Oracle database — SLIC General Galleries

All business data of the application is in Oracle (schema `SLIC_MARKETING`); there is no other store. Photographs stay in the
`images/` folders; Oracle holds no image bytes. The former `GALLERY_*.json` files are the **migration source / rollback copy**,
archived outside the repository (development copy: `slic-galleries-backups/json-archive-2026-12-29`, with `SHA256SUMS`;
it contains personal data — restricted, never deployed). `tests/fixtures/data` is an anonymised dataset for tests only.

| Folder | Contents |
|---|---|
| `scripts/01_create_tables.sql` | the 14 `GALLERY_` tables (schema `SLIC_MARKETING`) |
| `scripts/01a_add_columns.sql` | columns added after the first development build (idempotent) |
| `scripts/02_create_constraints.sql` | primary / unique keys, checks, validated foreign keys (no cascades) |
| `scripts/03_create_indexes.sql` | indexes for the provider's queries |
| `scripts/04_create_sequences.sql` | `SEQ_GALLERY_*` sequences for new identifiers |
| `scripts/05_permissions.sql` | for the DBA: a least-privilege runtime account (not run by the tools) |
| `scripts/06_validate_migration.sql` | read-only counts / sequence / constraint checks |
| `migration/` | the one-time JSON → Oracle utility (.NET 8, uses the application's own models) |
| `reports/` | validation reports written by `validate` (identifiers and counts only) |

## Target database

Oracle **11.2.0.4** (BEEGEN), character set AL32UTF8, BYTE length semantics. Therefore: no identity columns (sequences),
no `IS JSON` (JSON is validated by the application), no `OFFSET … FETCH` (ROWNUM paging), identifiers ≤ 30 characters,
text columns declared `VARCHAR2(n CHAR)` so Sinhala and Tamil text fits.

`OracleConnectionDev` and `OracleConnectionProd` are read from configuration (`appsettings.secrets.local.json` for local
development — git-ignored — or environment variables `ConnectionStrings__OracleConnectionDev` / `…Prod` on a server). They
are never printed, logged or returned. **Today both names point to the same database (SLIC_MARKETING on BEEGEN), which has
been used as the development database.** Production must get its own connection string before any production import.

## Manager assignment workbook

Use the manager import utility against the documented development database. It reads the BM and RM worksheets,
matches branch codes and normalised regions, and generates a dry-run report before making any changes.

```powershell
dotnet run --project database/migration -- import-managers --env dev --source "<manager workbook.xlsx>" --out database/manager-import-runs/<run>
# Review dry-run.md in that folder, then apply the identical reviewed mapping:
dotnet run --project database/migration -- import-managers --env dev --source "<manager workbook.xlsx>" --out database/manager-import-runs/<run> --apply
```

The import saves a backup, reuses or verifies employees, and writes the manager assignments and registration outcomes
to the existing settings table. Normal branch synchronisation uses this approved list for manager assignments and
reports conflicting corporate source values. A newer approved workbook can replace it through another dry run and apply.
The run folder is local because reports and backups contain employee information. Failed lookups are retained for review.
Use the existing administrator retry and mapping workflow when the employee details or organisational mappings have been confirmed.

## Field mapping rules

Column names are the JSON property names (`docs/database-schema.md` describes every field).

| JSON | Oracle | Notes |
|---|---|---|
| text (ids, names, codes, EPF numbers, paths) | `VARCHAR2(n CHAR)` | EPF numbers and branch / department ids stay text (leading zeros kept) |
| long text (`description`, `setting_value`, `remarks`) | `CLOB` | |
| integer / decimal | `NUMBER` | |
| `true` / `false` | `NUMBER(1)` with `CHECK (x IN (0,1))` | |
| object / array (`*_json`, `branch_aliases`, `location`) | `CLOB` (`location`: `VARCHAR2`) | compact JSON; content unchanged |
| dates and times | `VARCHAR2(40 CHAR)` | ISO-8601 text **exactly as stored** — see below |

**Dates stay ISO-8601 text.** The application uses several precisions on purpose — date only (`2026-10-01`), Colombo local
minute (`2027-06-30T23:59`), offset (`2026-12-29T08:38:15+05:30`) and UTC (`2026-12-28T04:56:09Z`) — and compares them as
text (submission windows). Converting them to `TIMESTAMP` would change their meaning (a date has no time, a local minute has
no zone). Each form sorts chronologically; the audit trail uses only the UTC form and is filtered with text comparisons.

**Empty text.** Oracle stores `''` as `NULL`. A required text column read as `NULL` becomes `""` again; an optional one becomes
`null`. In the current data this affects two event descriptions (`""` → `null`); the application treats both the same.
`validate` counts these cases separately (column `''→NULL`).

## New columns (not in the JSON files)

| Table | Column | Why |
|---|---|---|
| `GALLERY_EVENTS`, `GALLERY_COMPETITIONS`, `GALLERY_WEBSITE_CONTENT` | `publication_version NUMBER(10) DEFAULT 0` | incremented in the same transaction whenever published content can change (publish / unpublish, edits of a published record, approved photographs of one of its submissions, website content saves). Public caches and ETags key on it. |
| `GALLERY_EVENTS`, `GALLERY_COMPETITIONS` | `row_seq NUMBER(10)` | creation order. The JSON files keep records in the order they were created and the public pages / lists show them in that order; Oracle has no row order, so the migration stores each record's file position and new records are appended. Display order only — not an identifier. |

The models carry `publication_version` (`JsonIgnore` when 0, so the JSON files do not change); `row_seq` exists only in Oracle.

## Running the utility

From `database/migration` (it reads the API's configuration; `--env dev` is the default):

```text
dotnet run -- info                         # which database / service / schema / version; privileges; existing objects
dotnet run -- ddl                          # list the DDL statements (dry run)
dotnet run -- ddl --apply                  # create what does not exist yet (existing objects are reported and skipped)
dotnet run -- migrate --data <archive>     # dry run: read + check every JSON file, compare keys with Oracle
dotnet run -- migrate --data <archive> --apply [--batch 500]   # insert the rows Oracle does not have yet, move the sequences
dotnet run -- validate --data <archive>    # row-by-row comparison + image references → reports/validation-<time>.md
dotnet run -- export --out <folder> [--tables …]   # read-only: current Oracle rows as GALLERY_*.json (reconciliation, tests)
dotnet run -- files [--images <root>]      # REPORT ONLY: orphaned / missing / temporary / duplicate files, legacy size, EXIF / GPS
dotnet run -- reset --confirm-reset-dev-data   # DEVELOPMENT ONLY: delete all GALLERY_ rows (after destructive tests)
```

* **Safety.** Production needs `--env prod --confirm-production <SERVICE_NAME>` (the name the connection really reaches);
  every command stops unless the current schema is `SLIC_MARKETING`. Application start-up never creates tables or imports data.
* **Repeatable.** `migrate --apply` only inserts keys Oracle does not have; it never updates, truncates or deletes. A failed
  run reports how far it got and is simply run again. Keys present on both sides are reported, not overwritten.
* **Efficient.** One array-bound `INSERT` per batch (bound values only, never concatenated SQL); one transaction per batch;
  CLOB-heavy tables use half the batch size. Dependency order: branches → departments → categories → settings → employees →
  administrators → events → competitions → submissions → review history → audit → website content.
* **Development data.** `GALLERY_AUTH_DEV.json` is never imported. The dry run lists rows that look like demonstration data
  (`SAMPLE-*` employees / administrators, `example.invalid` e-mail) and settings that hold secrets (`employeDetailsApiKey`) —
  they are reported, never removed; decide before a production import.
* **Validation.** Every row is compared through the application's model (property order / whitespace do not matter), plus
  totals (photographs per status, winners, sliders, roles, history) and every image reference on disk.

## Development migration (done 2026-12-29)

All objects created in the development database; the business data imported and validated: 524 rows in 14 tables, every row
equal to its JSON source (two empty event descriptions stored as NULL), 182 image references present —
`reports/validation-20261229-0744.md`. In between, the schema was used for provider tests and a 100,000-photograph volume test
(`reports/performance-verification.md`) and then emptied with `reset` and re-imported. Sequences never go back: new identifiers
in the development schema continue above the values used by those tests (gaps are harmless).

## Production cut-over (requires explicit approval — not done)

1. Approve the schema (these scripts) and a separate production connection string; DBA creates the runtime account (`05`).
2. Back up the live JSON data folder and `images/` of the current (JSON-based) release and the IIS configuration; record the
   manifest (row counts, ids, checksums).
3. Stop business writes (take the site offline).
4. Take the final copy of the live JSON data folder (this becomes the archived migration source).
5. `ddl --env prod --confirm-production <SERVICE> --apply` (schema owner account).
6. `migrate --env prod --confirm-production <SERVICE> --data <final copy>` (dry run) — review demonstration rows / secrets — then `--apply`.
7. `validate --env prod --confirm-production <SERVICE> --data <final copy>`; DBA gathers statistics (`DBMS_STATS.GATHER_SCHEMA_STATS`).
8. Deploy this release (`tools/publish.ps1`) with the production configuration (docs/deployment.md: runtime account connection
   string, `ApplicationSettings__Mode=Production`); start it.
9. Smoke checks (docs/uat-checklist.md: sign-in, upload, approve, publish, public gallery, audit trail).
10. Reopen to users. The JSON files stay read-only as the migration source and emergency backup.

## Rollback

* **Before Oracle accepted any business change:** stop the site, redeploy the previous (JSON-based) release with its data folder
  — the final copy taken in step 4 is unchanged.
* **After Oracle accepted changes:** do **not** go back to the JSON snapshot (new uploads, approvals and audit rows would be
  lost). Fix forward, or restore Oracle **and** `images/` together from the same backup point. To reconcile, `export` writes the
  current Oracle rows as JSON for comparison with the archive (`validate` compares in the other direction).

## Backup and recovery

Oracle backups (RMAN / Data Pump of `SLIC_MARKETING`, by the DBA) do **not** include photographs. Back up `images/` on the
same schedule and keep the two sets together (same date / time); restore both to the same point. Restores are rehearsed on a
non-production server. Backup files and migration copies contain personal data: restricted access, approved retention.
