/* SLIC General Galleries — consistency check for the data tables and the photograph folders.
   Usage: node tools/validate.mjs   (exit code 1 when a problem is found)
   Checks: columns match docs/database-schema.md exactly · primary keys unique · foreign keys resolve · every photograph in a
   JSON array exists in the matching status folder · no photograph is listed twice or kept in two folders · no unreferenced
   files in status folders · cover / collage / homepage references resolve · no old images/albums references remain ·
   pending and rejected folders are blocked from static access. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import DATA from './data-files.js';                          // table → data/GALLERY_<NAME>.json

export function validate(ROOT) {
  const P = (...a) => path.join(ROOT, ...a), lines = [], bad = [];
  const ok = s => lines.push('OK — ' + s), fail = s => { bad.push(s); lines.push('PROBLEM — ' + s); };
  const read = f => JSON.parse(fs.readFileSync(P('data', f), 'utf8'));

  /* schema columns from the document (headings are the Oracle table names, GALLERY_<NAME>; code uses the short name) */
  const doc = fs.readFileSync(P('docs', 'database-schema.md'), 'utf8'), SCHEMA = {};
  doc.split(/^### /m).slice(1).forEach(sec => { const full = (sec.match(/^`(GALLERY_[A-Z_]+)`/) || [])[1]; if (!full) return; const name = full.slice(8).toLowerCase();
    SCHEMA[name] = [...sec.split(/\n## /)[0].matchAll(/^\| `([a-z_]+)` \|/gm)].map(m => m[1]); });
  const T = {};
  for (const [name, cols] of Object.entries(SCHEMA)) {
    let file; try { file = DATA.fileOf(name); } catch (e) { fail(`${name}: documented in the schema but not in tools/data-files.js`); continue; }
    if (file !== DATA.tableOf(name) + '.json' || DATA.tableOf(name) !== 'GALLERY_' + name.toUpperCase()) fail(`${name}: file name ${file} does not follow GALLERY_<NAME>.json`);
    if (!fs.existsSync(P('data', file))) { fail(`data/${file} is missing`); continue; }
    const rows = T[name] = read(file);
    if (!Array.isArray(rows)) { fail(`data/${file} is not an array of rows`); continue; }
    const OPTIONAL = ['uploaded_by'];   // documented columns that are left out when empty (administrative uploads only)
    const wrong = rows.filter(r => Object.keys(r).join() !== cols.filter(c => !OPTIONAL.includes(c) || c in r).join());
    wrong.length ? fail(`${name}: ${wrong.length} row(s) whose columns differ from the schema (first: ${Object.keys(wrong[0]).join(', ')})`) : ok(`${name}: ${rows.length} row(s), columns match the schema`);
    const pk = cols[0], ids = rows.map(r => String(r[pk]));
    new Set(ids).size !== ids.length ? fail(`${name}: duplicate ${pk}`) : 0;
  }
  const LEGACY = ['home_page.json', 'competition_winners.json', 'branches.json', 'branches-master.json', 'branch-directory.json', 'regions.json', 'submissions.json', 'explorer-photos.json', 'photo-sizes.json', 'home.json'];
  const DEV = 'GALLERY_AUTH_DEV.json', tableFiles = new Set(Object.keys(SCHEMA).map(n => { try { return DATA.fileOf(n); } catch (e) { return ''; } }));
  if (Object.keys(SCHEMA).length !== DATA.TABLES.length) fail(`the schema documents ${Object.keys(SCHEMA).length} tables, tools/data-files.js names ${DATA.TABLES.length}`);
  const extra = fs.readdirSync(P('data')).filter(f => /\.(geo)?json$/.test(f) && !tableFiles.has(f) && f !== DEV);
  const unknown = extra.filter(f => !LEGACY.includes(f) && f !== 'sri-lanka-provinces.geojson');
  unknown.length ? fail('data files that are not tables: ' + unknown.join(', ')) : ok(`every data file is a GALLERY_ schema table (plus the development-only ${DEV})`);
  if (extra.length > unknown.length) lines.push(`NOTE — old data files still present until removed with --remove-legacy: ${extra.filter(f => !unknown.includes(f)).join(', ')}`);

  /* foreign keys */
  const has = (t, k) => new Set((T[t] || []).map(r => String(r[k])));
  const fk = (t, col, rt, rk, nullable = true) => { const set = has(rt, rk), miss = (T[t] || []).filter(r => r[col] == null ? !nullable : !set.has(String(r[col])));
    miss.length ? fail(`${t}.${col}: ${miss.length} value(s) not found in ${rt}.${rk}`) : 0; };
  fk('events', 'category_id', 'categories', 'category_id'); fk('competitions', 'category_id', 'categories', 'category_id');
  fk('employees', 'branch_id', 'region_branch', 'branch_id'); fk('employees', 'department_id', 'departments', 'department_id');
  fk('admin_users', 'epf_no', 'employees', 'epf_no', false);
  fk('event_submissions', 'event_id', 'events', 'event_id', false); fk('internal_submissions', 'competition_id', 'competitions', 'competition_id', false);
  fk('open_submissions', 'competition_id', 'competitions', 'competition_id', false);
  ['event_submissions', 'internal_submissions'].forEach(t => { fk(t, 'epf_no', 'employees', 'epf_no'); fk(t, 'branch_id', 'region_branch', 'branch_id'); fk(t, 'department_id', 'departments', 'department_id'); });
  const ctype = Object.fromEntries((T.competitions || []).map(c => [c.competition_id, c.competition_type]));
  const mism = [...(T.open_submissions || []).filter(s => ctype[s.competition_id] !== 'OPEN'), ...(T.internal_submissions || []).filter(s => ctype[s.competition_id] !== 'INTERNAL')];
  mism.length ? fail(`${mism.length} submission(s) in the wrong table for their competition type`) : ok('foreign keys resolve; open / internal submissions match their competition type');

  /* region & branch master data: official rows = active with a code and region; inactive legacy rows only keep old references resolving */
  { const RB = T.region_branch || [], act = RB.filter(b => b.is_active !== false), e = [];
    const dupOf = f => RB.map(f).filter((v, i, a) => v != null && a.indexOf(v) !== i);
    if (dupOf(b => b.branch_id).length) e.push('duplicate branch_id ' + dupOf(b => b.branch_id));
    if (dupOf(b => b.branch_code).length) e.push('duplicate branch_code ' + dupOf(b => b.branch_code));
    act.filter(b => typeof b.branch_code !== 'string').forEach(b => e.push(`${b.branch_name}: active without a branch code`));
    const common = act.filter(b => !b.region_name), off = act.filter(b => b.region_name);   // common branches (Head Office) sit outside the regions
    RB.filter(b => b.is_active === false && b.region_name).forEach(b => e.push(`${b.branch_name}: inactive row still has a region`));
    const regions = new Set(off.map(b => b.region_name));
    if (RB.some(b => /miscellaneous/i.test(`${b.branch_name} ${b.region_name}`))) e.push('Miscellaneous is present');
    RB.filter(b => b.location != null && !(Array.isArray(b.location) && b.location.length === 2 && b.location[0] >= 5.8 && b.location[0] <= 10 && b.location[1] >= 79.4 && b.location[1] <= 82))
      .forEach(b => e.push(`${b.branch_name}: location must be [latitude, longitude] inside Sri Lanka`));
    e.length ? e.forEach(fail) : ok(`region & branch master data: ${off.length} branches in ${regions.size} operational regions + ${common.map(b => b.branch_name).join(', ') || 'no'} common branch, ${RB.length - act.length} inactive legacy row(s)`); }

  /* photographs ↔ folders */
  const parents = [...(T.events || []).map(r => ['event_submissions', 'event_id', r.event_id, r]), ...(T.competitions || []).map(r => [r.competition_type === 'OPEN' ? 'open_submissions' : 'internal_submissions', 'competition_id', r.competition_id, r])];
  const ST = ['pending', 'approved', 'rejected'];
  let photos = 0;
  const statusErr = [], slimErr = [], PHOTO_FIELDS = ['file_name', 'category_id', 'caption', 'width', 'height', 'approval_level'];
  for (const [t, k, id, rec] of parents) {
    const subs = (T[t] || []).filter(s => s[k] === id), seen = new Map();
    for (const st of ST) {
      const dir = rec[st + '_folder_path'];
      if (!fs.existsSync(P(dir))) { fail(`${id}: folder ${dir} is missing`); continue; }
      const files = new Set(fs.readdirSync(P(dir)).filter(f => !f.startsWith('.') && !/-t\.[a-z]+$/i.test(f)));
      const listed = new Set();
      subs.forEach(s => (s[st + '_images_json'] || []).forEach(img => { photos++;
        if (seen.has(img.file_name)) fail(`${id}: ${img.file_name} is listed twice (${seen.get(img.file_name)} and ${st})`); seen.set(img.file_name, st); listed.add(img.file_name);
        if (!files.has(img.file_name)) fail(`${id}: ${img.file_name} is in ${st}_images_json but not in ${dir}`);
        if (st === 'pending' && typeof img.approval_level !== 'number') statusErr.push(`${id}/${img.file_name}`);
        if (st !== 'pending' && 'approval_level' in img) statusErr.push(`${id}/${img.file_name}`);
        const extra = Object.entries(img).filter(([k, v]) => !PHOTO_FIELDS.includes(k) || v == null || v === '' || v === false);
        if (extra.length) slimErr.push(`${id}/${img.file_name}: ${extra.map(x => x[0]).join(', ')}`);
        if ('category_id' in img && !((rec.submission_settings_json || {}).categories || []).some(c => c.id === img.category_id)) slimErr.push(`${id}/${img.file_name}: unknown category_id ${img.category_id}`); }));
      files.forEach(f => { if (!listed.has(f)) fail(`${id}: ${dir}/${f} is not referenced by any submission`); });
      if (!rec[st + '_folder_path'].endsWith('/' + rec.slug + '/' + st)) fail(`${id}: ${st}_folder_path does not use the permanent slug`);
    }
  }
  statusErr.length ? fail('photographs with an inconsistent approval_level: ' + statusErr.slice(0, 5).join(', ')) : 0;
  slimErr.length ? fail('photograph objects with fields that belong elsewhere or are empty: ' + slimErr.slice(0, 5).join(' · ')) : 0;
  ok(`${photos} photograph object(s) checked against their folders`);

  /* winners_json: approved photographs of the competition only, no award given twice */
  const winErr = [];
  (T.competitions || []).forEach(c => { const t = c.competition_type === 'OPEN' ? 'open_submissions' : 'internal_submissions', seenAward = new Set();
    if (!Array.isArray(c.winners_json)) return winErr.push(`${c.competition_id}: winners_json is not an array`);
    c.winners_json.forEach(w => { const s = (T[t] || []).find(x => x.submission_id === w.submission_id && x.competition_id === c.competition_id);
      if (!s || !s.approved_images_json.some(i => i.file_name === w.file_name)) winErr.push(`${c.competition_id}: ${w.submission_id}/${w.file_name} is not an approved photograph of this competition`);
      if (!w.award_name) winErr.push(`${c.competition_id}: a winner without award_name`);
      [w.submission_id + '|' + w.file_name + '|' + w.award_name, w.award_rank != null ? 'rank|' + w.award_name + '|' + w.award_rank + '|' + (w.category_id ?? '') : null].filter(Boolean)
        .forEach(k => { if (seenAward.has(k)) winErr.push(`${c.competition_id}: ${w.award_name} assigned twice (${w.file_name})`); seenAward.add(k); }); }); });
  winErr.length ? fail('winners_json: ' + winErr.join(' · ')) : ok(`winners_json of ${(T.competitions || []).length} competition(s) point at approved photographs`);

  /* review_history points at real submissions */
  const RT = { EVENT: 'event_submissions', OPEN: 'open_submissions', INTERNAL: 'internal_submissions' };
  const badRev = (T.review_history || []).filter(r => !RT[r.submission_type] || !(T[RT[r.submission_type]] || []).some(s => s.submission_id === r.submission_id) || !['APPROVAL', 'JUDGING'].includes(r.review_type));
  badRev.length ? fail(`review_history: ${badRev.length} row(s) with an unknown submission or review type`) : ok(`review_history: ${(T.review_history || []).length} row(s) point at real submissions`);

  /* references: covers, collage, homepage */
  const exists = p => p && fs.existsSync(P(p));
  const refs = [...(T.events || []), ...(T.competitions || [])].flatMap(r => [r.cover_image_path, r.banner_image_path, ...((r.appearance_settings_json || {}).collage || [])].filter(Boolean));
  const brokenRefs = refs.filter(p => !exists(p));
  const PAGE_DIR = { HOME: 'home', OPEN_COMPETITIONS: 'open-competitions', INTERNAL_COMPETITIONS: 'internal-competitions' };
  const src = { EVENT: [T.events, 'event_id', 'event_submissions'], OPEN_COMPETITION: [T.competitions, 'competition_id', 'open_submissions'], INTERNAL_COMPETITION: [T.competitions, 'competition_id', 'internal_submissions'] };
  const keys = (T.website_content || []).map(r => r.page_key);
  Object.keys(PAGE_DIR).forEach(k => { if (!keys.includes(k)) fail(`website_content has no ${k} row`); if (!exists('images/website-sliders/' + PAGE_DIR[k])) fail(`images/website-sliders/${PAGE_DIR[k]} is missing`); });
  (T.website_content || []).forEach(r => { (r.featured_content_json.slides || []).forEach(s => { const S = src[s.source_type]; if (!S || !(S[0] || []).some(x => x[S[1]] === s.source_id)) brokenRefs.push(`${r.page_key} slide ${s.source_id}`); });
    r.slider_images_json.forEach(i => { if (i.source_type === 'CUSTOM') { if (!exists(`images/website-sliders/${PAGE_DIR[r.page_key]}/${i.file_name}`)) brokenRefs.push(`${r.page_key} custom ${i.file_name}`); return; }
      const S = src[i.source_type]; if (!S || !(T[S[2]] || []).some(s => s[S[1]] === i.source_id && s.approved_images_json.some(x => x.file_name === i.file_name))) brokenRefs.push(`${r.page_key} slider ${i.source_id}/${i.file_name}`); }); });
  brokenRefs.length ? fail('broken image references: ' + brokenRefs.join(', ')) : ok(`${refs.length} cover / banner path(s) and every website_content slide / slider photograph resolve`);

  /* no old album paths left in code or data */
  const scan = d => !fs.existsSync(P(d)) ? [] : fs.readdirSync(P(d), { withFileTypes: true }).flatMap(x => x.isDirectory() ? (['vendor'].includes(x.name) ? [] : scan(path.join(d, x.name))) : /\.(js|html|css|json)$/.test(x.name) ? [path.join(d, x.name)] : []);
  const old = ['js', 'css', 'data', '.'].flatMap(d => d === '.' ? fs.readdirSync(ROOT).filter(f => /\.html$/.test(f)) : scan(d)).filter(f => /images\/albums/.test(fs.readFileSync(P(f), 'utf8')));
  old.length ? fail('old images/albums references in: ' + old.join(', ')) : ok('no references to images/albums remain');

  /* static protection of pending / rejected */
  // photographs and data are never static files: the .NET API serves photographs only through /media (with a visibility check)
  const prog = fs.existsSync(P('backend', 'SLIC.Galleries.Api', 'Program.cs')) ? fs.readFileSync(P('backend', 'SLIC.Galleries.Api', 'Program.cs'), 'utf8') : '';
  prog.includes('MapFallback("/media/') && !/RequestPath\s*=\s*"\/(images|data)/.test(prog) ? ok('images/ and data/ are not static folders (photographs only through /media)') : fail('Program.cs exposes images/ or data/ as static files');

  return { ok: !bad.length, lines, problems: bad };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = validate(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
  r.lines.forEach(l => console.log(l)); console.log(r.ok ? '\nValidation passed.' : `\nValidation failed: ${r.problems.length} problem(s).`); process.exit(r.ok ? 0 : 1);
}
