/* SLIC General Galleries — one-off, repeatable migration to the folder-based storage and the table-per-file data layer.
   Usage:  node tools/migrate.mjs                 (backup if needed, migrate, validate)
           node tools/migrate.mjs --remove-legacy (also delete images/albums and the old data files once validation passes)

   Source:  backup/pre-storage-refactor/ — made on the first run from the original data/ and images/ and never changed afterwards,
            so every run migrates the same originals.
   Repeatable: rows get deterministic ids (re-running replaces them instead of adding copies) and a photograph is copied
            only when it is missing, so re-running never duplicates records or files. Rows that are not from the migration
            (e.g. later uploads written by the storage service) are kept. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from './validate.mjs';
import DATA from '../js/data/data-files.js';                 // current tables → data/GALLERY_<NAME>.json (legacy source files keep their old names)

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (fs.existsSync(path.join(ROOT, 'data', DATA.fileOf('website_content'))) && !process.argv.includes('--force')) {
  console.log('Stage 1 is already done and stage 2 (tools/migrate-content.mjs) has run; re-running stage 1 would bring back the old photograph objects.\nRestore backup/pre-content-refactor/ first, or pass --force and then run tools/migrate-content.mjs again.'); process.exit(0); }
const BAK = path.join(ROOT, 'backup', 'pre-storage-refactor');
const P = (...a) => path.join(ROOT, ...a);
const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, ''));
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(v, null, 2) + '\n'); fs.renameSync(t, f); };
const log = [];
const note = s => { log.push(s); console.log('  ' + s); };

/* ---------- 1. backup (first run only) ---------- */
const LEGACY_DATA = ['events.json', 'competitions.json', 'home.json', 'employees.json', 'departments.json', 'branches.json', 'branches-master.json',
  'branch-directory.json', 'regions.json', 'submissions.json', 'explorer-photos.json', 'photo-sizes.json', 'sri-lanka-provinces.geojson'];
const BRANDING = ['slic-logo.png', 'anniv65.png', 'home-footer-waves.svg', 'home-footer-skyline.svg', 'home-footer-2048x190.png', 'footer1.png', 'footer2.png', 'skyline.png', 'laurel-l.png', 'laurel-r.png'];
if (!fs.existsSync(BAK)) {
  console.log('Backing up the original data and images to backup/pre-storage-refactor/');
  fs.mkdirSync(path.join(BAK, 'data'), { recursive: true }); fs.mkdirSync(path.join(BAK, 'images'), { recursive: true });
  LEGACY_DATA.forEach(f => fs.existsSync(P('data', f)) && fs.copyFileSync(P('data', f), path.join(BAK, 'data', f)));
  fs.cpSync(P('images', 'albums'), path.join(BAK, 'images', 'albums'), { recursive: true });
  BRANDING.forEach(f => fs.existsSync(P('images', f)) && fs.copyFileSync(P('images', f), path.join(BAK, 'images', f)));
}
const src = f => readJson(path.join(BAK, 'data', f));
const EVENTS = src('events.json'), COMPS = src('competitions.json').competitions, HOME = src('home.json'), EMP = src('employees.json').employees;
const DEPTS = src('departments.json'), MASTER = src('branches-master.json').branches, REGIONS = src('regions.json'), SIZES = src('photo-sizes.json');
const DIRECTORY = src('branch-directory.json');

/* ---------- helpers ---------- */
const snake = k => k.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
const toSnake = v => Array.isArray(v) ? v.map(toSnake) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [snake(k), toSnake(x)])) : v;
const TZ = '+05:30';
const at = (d, end) => d ? (d.length === 10 ? `${d}T${end ? '23:59:59' : '00:00:00'}${TZ}` : d.length === 16 ? `${d}:00${TZ}` : d) : null;
const jpg = id => id + '.jpg';
const size = id => SIZES[id] ? { width: SIZES[id][0], height: SIZES[id][1] } : { width: null, height: null };
const albumOf = {};                                                         // photo id → original album folder (the owner)
fs.readdirSync(path.join(BAK, 'images', 'albums')).forEach(d => fs.readdirSync(path.join(BAK, 'images', 'albums', d))
  .filter(f => f.endsWith('.jpg') && !f.endsWith('-t.jpg')).forEach(f => { albumOf[f.slice(0, -4)] = d; }));
let copied = 0, reused = 0;
function place(id, destDir) {                                               // copy photo + thumbnail when missing; never duplicate within a record
  const from = albumOf[id]; if (!from) throw new Error('Photograph not found in backup: ' + id);
  fs.mkdirSync(P(destDir), { recursive: true });
  for (const f of [jpg(id), id + '-t.jpg']) {
    const s = path.join(BAK, 'images', 'albums', from, f), d = P(destDir, f);
    if (!fs.existsSync(s)) continue;
    if (fs.existsSync(d)) { reused++; continue; }
    fs.copyFileSync(s, d); copied++;
  }
}
const folders = (root, slug) => ({ pending_folder_path: `images/${root}/${slug}/pending`, approved_folder_path: `images/${root}/${slug}/approved`, rejected_folder_path: `images/${root}/${slug}/rejected` });
const makeFolders = r => ['pending_folder_path', 'approved_folder_path', 'rejected_folder_path'].forEach(k => { fs.mkdirSync(P(r[k]), { recursive: true }); const keep = P(r[k], '.gitkeep'); if (!fs.existsSync(keep)) fs.writeFileSync(keep, ''); });
const mergeRows = (file, key, rows, isMigrated) => {                        // replace migrated rows, keep rows added later by the application
  const old = fs.existsSync(P('data', file)) ? (() => { try { const v = readJson(P('data', file)); return Array.isArray(v) ? v : []; } catch (e) { return []; } })() : [];
  const ids = new Set(rows.map(r => String(r[key])));
  const kept = old.filter(r => r && key in r && !ids.has(String(r[key])) && !isMigrated(r));   // rows in the old format are the source, not later additions
  writeJson(P('data', file), [...rows, ...kept]);
  return kept.length;
};

console.log('Migrating…');
/* ---------- 2. categories (main categories: the Settings starting list + every category already used) ---------- */
const CAT_SEED = [['Corporate Events', '#155E91', 'briefcase'], ['Cultural & Religious', '#B7791F', 'lamp'], ['Sports & Recreation', '#2F855A', 'trophy'], ['CSR & Community', '#007F98', 'heart'],
  ['Awards & Recognition', '#C05621', 'award'], ['Arts & Creativity', '#9F3A8C', 'palette'], ['Employee Engagement', '#3B5BDB', 'users'], ['Training & Development', '#4A5568', 'book'], ['Celebrations', '#EF4056', 'star']];
const categories = CAT_SEED.map(([n, c, i], k) => ({ category_id: k + 1, category_name: n, category_color: c, category_icon: i, display_order: k + 1, is_active: true }));
const catId = name => { const n = String(name || '').trim(); if (!n) return null;
  let c = categories.find(x => x.category_name.toLowerCase() === n.toLowerCase());
  if (!c) { c = { category_id: categories.length + 1, category_name: n, category_color: '#5B7385', category_icon: 'tag', display_order: categories.length + 1, is_active: true }; categories.push(c); note(`Category "${n}" (in use, not in the starting list) added as category ${c.category_id}`); }
  return c.category_id; };

/* NOTE: region_branch is now rebuilt from the official list by tools/migrate-branches.mjs — do not re-run this section. */
/* ---------- 3. region_branch (one row per branch; official 16 regions are still pending, so region_id / region_name stay null) ---------- */
const officialRegion = Object.fromEntries((REGIONS.regions || []).map(r => [r.regionId, r]));
const region_branch = MASTER.map(b => { const rid = (REGIONS.branchRegions || {})[b.branchId] || null;
  return { branch_id: b.branchId, branch_code: b.branchCode ?? null, branch_name: b.branchName, region_id: rid, region_name: rid && officialRegion[rid] ? officialRegion[rid].regionName : null,
    province_name: b.province ?? null, district_name: b.region ?? null, latitude: b.latitude ?? null, longitude: b.longitude ?? null,
    location_verified: b.verified === true, is_active: b.isActive !== false }; });
const dirNames = DIRECTORY.provinces.flatMap(p => p.branches.map(x => x[0]));
dirNames.filter(n => !MASTER.some(b => b.branchName === n)).forEach(n => note(`branch-directory lists "${n}", which is not in branches-master — not migrated`));
const branchId = name => { if (!name) return null; const n = String(name).replace(/\s+Branch$/i, '').trim().toLowerCase();
  const b = MASTER.find(x => x.branchName.toLowerCase() === n) || (n === 'colombo head office' ? MASTER.find(x => x.branchName === 'Head Office') : null); return b ? b.branchId : null; };

/* ---------- 4. departments (numbered in their existing order — the old file had no ids) ---------- */
const departments = DEPTS.map((d, i) => ({ department_id: i + 1, department_name: d.name, department_short_name: d.short || d.name, is_active: true }));
const deptId = name => (departments.find(d => d.department_name.toLowerCase() === String(name || '').toLowerCase()) || {}).department_id ?? null;

/* ---------- 5. employees + admin_users. The prototype directory has no EPF numbers, so each person keeps a clearly marked
   SAMPLE-<initials> key until the HR master is loaded. No EPF numbers are invented. ---------- */
const employees = EMP.map(e => ({ epf_no: e.empNo ? String(e.empNo) : 'SAMPLE-' + e.id, employee_name: e.name, email: null, mobile_no: null,
  branch_id: branchId(e.branch), department_id: deptId(e.dept), employee_status: 'ACTIVE' }));
const admin_users = EMP.filter(e => (e.roles || []).length).map((e, i) => ({ admin_user_id: i + 1, epf_no: employees.find(x => x.employee_name === e.name).epf_no,
  role: e.roles[0], permissions_json: { roles: e.roles }, is_active: true, created_at: null, updated_at: null }));

/* ---------- 6. events + event_submissions (each album becomes one imported submission batch; the uploader, branch and
   department were never recorded, so they stay null rather than being guessed) ---------- */
const events = [], event_submissions = [];
const heroOf = k => (HOME.hero || []).find(h => h.event === k);
EVENTS.forEach((e, n) => {
  const slug = e.folder ? path.basename(e.folder) : e.key, p = e.publishing || {};
  const own = e.photos.filter(([f]) => !f.includes('/'));
  e.photos.filter(([f]) => f.includes('/')).forEach(([f]) => note(`Event "${e.key}": "${f}" belongs to another album — kept there only (no duplicate copy)`));
  const r = { event_id: e.key, event_name: e.name, slug, description: e.slogan || null, category_id: catId(e.category),
    cover_image_path: null, banner_image_path: null, event_start_date: e.startDate || null, event_end_date: e.endDate || null,
    submission_start_at: at(p.uploadOpen), submission_end_at: at(p.uploadClose, true),
    participation_settings_json: {}, submission_settings_json: {}, approval_settings_json: {},
    appearance_settings_json: { year: e.year ?? null, date_caption: e.date ?? null, date_label: e.dateLabel ?? null, venue: e.venue ?? null,
      listing: { visibility: p.visibility || 'public', featured: !!p.featured, priority: p.priority ?? 99, title: p.title ?? null, cover: p.cover ? jpg(p.cover) : null } },
    ...folders('events', slug), publish_status: (p.status || 'published') === 'published' ? 'PUBLISHED' : 'DRAFT', published_at: at(p.publishedOn),
    created_by: null, created_at: null, updated_by: null, updated_at: null };
  if (e.cover) { if (own.some(([f]) => f === e.cover)) r.cover_image_path = `${r.approved_folder_path}/${jpg(e.cover)}`;
    else { place(e.cover, 'images/covers'); r.cover_image_path = `images/covers/${jpg(e.cover)}`; } }   // a cover borrowed from another album is a site asset
  makeFolders(r); events.push(r);
  own.forEach(([f]) => place(f, r.approved_folder_path));
  if (own.length) event_submissions.push({ submission_id: 1001 + n, event_id: e.key, epf_no: null, branch_id: null, department_id: null,
    pending_images_json: [],
    approved_images_json: own.map(([f, caption, cat]) => ({ file_name: jpg(f), caption: caption || null, category_id: null, photo_category: cat || null, ...size(f),
      approval_history: [], approved_by: null, approved_at: null, source: 'MIGRATED' })),
    rejected_images_json: [], submitted_at: null, updated_at: null });
});

/* ---------- 7. competitions + open / internal submissions (one submission per entry) ---------- */
const competitions = [], open_submissions = [], internal_submissions = [];
let openSeq = 3001, intSeq = 2001;
const eventPhotos = new Set(EVENTS.flatMap(e => e.photos.map(([f]) => f.split('/').pop()))), shared = new Set();
COMPS.forEach(c => {
  const type = ['public', 'open'].includes(c.type) ? 'OPEN' : 'INTERNAL', root = type === 'OPEN' ? 'open-competitions' : 'internal-competitions';
  const slug = c.slug;
  const r = { competition_id: c.id, competition_type: type, competition_name: c.title, slug, description: c.description || null, category_id: catId(c.category),
    cover_image_path: null, banner_image_path: null, competition_start_date: c.date || null, competition_end_date: null, submission_start_at: null, submission_end_at: null,
    participation_settings_json: {}, submission_settings_json: { categories: toSnake(c.categories || []) }, approval_settings_json: {},
    judging_settings_json: { award_groups: toSnake(c.groups || []) },
    appearance_settings_json: toSnake({ short: c.short ?? null, year: c.year ?? null, dateLabel: c.dateLabel ?? null, featuredOrder: c.featuredOrder ?? null, galleryUrl: c.galleryUrl ?? null,
      presentation: c.presentation ?? null, display: c.display || {}, theme: c.theme || null, labels: c.labels || {}, stats: c.stats || [], showEntries: c.showEntries !== false,
      showEntryInfo: c.showEntryInfo !== false, collage: [] }),
    ...folders(root, slug), publish_status: c.visibility === 'public' ? 'PUBLISHED' : 'DRAFT', published_at: null,
    created_by: null, created_at: null, updated_by: null, updated_at: null };
  makeFolders(r);
  const entryMedia = new Set((c.entries || []).map(x => x.media));
  const asset = id => { if (entryMedia.has(id)) return `${r.approved_folder_path}/${jpg(id)}`;   // a competition photograph that is not an entry is a presentation asset
    place(id, 'images/covers'); return `images/covers/${jpg(id)}`; };
  if (c.cover) r.cover_image_path = asset(c.cover);
  const col = Array.isArray((c.collage || [])[0]) ? c.collage[0] : c.collage || [];
  r.appearance_settings_json.collage = col.map(asset);
  competitions.push(r);
  (c.entries || []).forEach(x => {
    place(x.media, r.approved_folder_path);
    if (eventPhotos.has(x.media)) shared.add(c.id + ':' + x.media);
    const rec = (c.recognitions || []).find(w => w.entry === x.id);
    const img = { file_name: jpg(x.media), caption: x.title || null, category_id: x.category ?? null, entry_id: x.id, ...size(x.media),
      ...(type === 'INTERNAL' ? { entrant_name: x.name || null, entrant_type: x.type || 'employee', entrant_members: x.members ?? null, entrant_region: x.region ?? null }
        : x.type || x.members ? { entrant_type: x.type || null, entrant_members: x.members ?? null } : {}),
      approval_history: [], judging_history: [], is_winner: !!rec, award: rec ? rec.title : null,
      award_group: rec ? rec.group ?? null : null, award_rank: rec ? rec.rank ?? null : null, award_order: rec ? rec.order ?? null : null, award_pinned: rec ? !!rec.pinned : false, award_position: rec ? (c.recognitions || []).indexOf(rec) + 1 : null,
      public_visible: x.visibility === 'public', approved_by: null, approved_at: null, source: 'MIGRATED' };
    const base = { competition_id: c.id, pending_images_json: [], approved_images_json: [img], rejected_images_json: [], submitted_at: null, updated_at: null };
    if (type === 'OPEN') open_submissions.push({ submission_id: openSeq++, competition_id: c.id, participant_name: x.name || null, mobile_no: null, email: null,
      participant_details_json: {}, pending_images_json: [], approved_images_json: [img], rejected_images_json: [], submitted_at: null, updated_at: null });
    else { const bid = x.type === 'department' ? null : branchId(x.branch || (x.type === 'branch' ? x.name : null));
      internal_submissions.push({ submission_id: intSeq++, competition_id: c.id, epf_no: null, branch_id: bid, department_id: x.type === 'department' ? deptId(x.name) : null, ...base }); }
  });
});

if (shared.size) note(`${shared.size} sample competition entries reuse photographs from event albums; each competition received its own copy in its approved folder (in real use an entry is a separate upload)`);

/* ---------- 8. home_page + settings ---------- */
const sc = HOME.showcase || [];
const home_page = [{ home_page_id: 1, hero_settings_json: toSnake(HOME.hero || []),
  featured_events_json: toSnake(sc.filter(s => s.type === 'event')), featured_competitions_json: toSnake(sc.filter(s => s.type !== 'event')),
  section_settings_json: {}, appearance_settings_json: {}, updated_by: null, updated_at: null }];
const settings = [{ settings_id: 1, show_department_filter: true, show_category_filter: true, updated_by: null, updated_at: null }];

/* ---------- 9. site assets and map ---------- */
['covers', 'banners', 'branding'].forEach(d => { fs.mkdirSync(P('images', d), { recursive: true }); const k = P('images', d, '.gitkeep'); if (!fs.existsSync(k)) fs.writeFileSync(k, ''); });
BRANDING.forEach(f => { const s = path.join(BAK, 'images', f), d = P('images', 'branding', f); if (fs.existsSync(s) && !fs.existsSync(d)) fs.copyFileSync(s, d); });
fs.mkdirSync(P('assets', 'maps'), { recursive: true });
fs.copyFileSync(path.join(BAK, 'data', 'sri-lanka-provinces.geojson'), P('assets', 'maps', 'sri-lanka-provinces.geojson'));

/* ---------- 10. write the tables ---------- */
const migrated = r => (r.approved_images_json || []).concat(r.pending_images_json || [], r.rejected_images_json || []).some(i => i.source === 'MIGRATED');
const kept = {
  [DATA.fileOf('events')]: mergeRows(DATA.fileOf('events'), 'event_id', events, () => false),
  [DATA.fileOf('competitions')]: mergeRows(DATA.fileOf('competitions'), 'competition_id', competitions, () => false),
  [DATA.fileOf('event_submissions')]: mergeRows(DATA.fileOf('event_submissions'), 'submission_id', event_submissions, migrated),
  [DATA.fileOf('open_submissions')]: mergeRows(DATA.fileOf('open_submissions'), 'submission_id', open_submissions, migrated),
  [DATA.fileOf('internal_submissions')]: mergeRows(DATA.fileOf('internal_submissions'), 'submission_id', internal_submissions, migrated)
};
const legacyShape = f => { try { const v = readJson(P('data', f)); return !Array.isArray(v) || (v[0] && !('epf_no' in v[0] || 'category_id' in v[0] || 'department_id' in v[0])); } catch (e) { return true; } };
[[DATA.fileOf('employees'), employees], [DATA.fileOf('departments'), departments]].forEach(([f, rows]) => { if (legacyShape(f)) writeJson(P('data', f), rows); else note(`${f} already migrated — left as is`); });
writeJson(P('data', DATA.fileOf('region_branch')), region_branch);
writeJson(P('data', DATA.fileOf('categories')), categories);
writeJson(P('data', DATA.fileOf('admin_users')), admin_users);
writeJson(P('data', 'home_page.json'), home_page);
writeJson(P('data', DATA.fileOf('settings')), settings);
Object.entries(kept).forEach(([f, n]) => n && note(`${f}: kept ${n} row(s) added after the migration`));
note('submissions.json (sample "My submissions" cards, not linked to any employee or photograph) was not migrated; it stays in the backup');
note(`Photographs copied: ${copied}, already in place: ${reused}`);

/* ---------- 11. validate, then optionally remove the legacy files ---------- */
const res = validate(ROOT);
fs.writeFileSync(P('docs', 'migration-report.md'), `# Storage migration report\n\nGenerated by \`node tools/migrate.mjs\`.\n\n## Notes\n\n${log.map(s => '- ' + s).join('\n')}\n\n## Validation\n\n${res.lines.map(s => '- ' + s).join('\n')}\n\nResult: **${res.ok ? 'passed' : 'FAILED'}**\n`);
if (!res.ok) { console.error('Validation failed — legacy files left in place. See docs/migration-report.md'); process.exit(1); }
if (process.argv.includes('--remove-legacy')) {
  fs.rmSync(P('images', 'albums'), { recursive: true, force: true });
  ['branches.json', 'branches-master.json', 'branch-directory.json', 'regions.json', 'submissions.json', 'explorer-photos.json', 'photo-sizes.json', 'home.json', 'sri-lanka-provinces.geojson']
    .forEach(f => fs.rmSync(P('data', f), { force: true }));
  BRANDING.forEach(f => fs.rmSync(P('images', f), { force: true }));
  console.log('Legacy images/albums, root image assets and old data files removed (originals remain in backup/pre-storage-refactor/).');
}
console.log('Migration complete. Report: docs/migration-report.md');
