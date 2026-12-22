/* SLIC General Galleries — storage service (development / reference implementation; no dependencies).
   Usage:  STORAGE_ADMIN_TOKEN=<secret> node server/storage-service.mjs [port]      (default port 8080)

   One small service owns every change to photographs, submission rows, review history, winners and website content, so folders
   and JSON never drift apart.
   Public (read only, only approved photographs of PUBLISHED records; no EPF numbers, contacts, review history or remarks):
     GET  /api/storage/approved                         approved file names per published approved folder (cached)
     GET  /api/storage/approved?id=…&offset=0&limit=40  one event / competition, one page of file names (max 100)
     GET  /api/storage/winners?id=…                     a competition's winners_json resolved to approved paths (results public only)
     GET  /api/storage/slider?page=HOME                 a page's slider photograph paths (only the configured number per slide)
   Administrator (Authorization: Bearer $STORAGE_ADMIN_TOKEN, or the cookie set by /session):
     GET  /api/storage/file?path=…                      any stored photograph (pending / rejected / unpublished)
     GET  /api/storage/reviews?type=EVENT&submission_id=…   review_history of one submission (never the whole table)
     POST /api/storage/folders   {kind,id}              create pending / approved / rejected of a new record
     POST /api/storage/upload    {…}                    save to pending + add to pending_images_json (limits enforced here)
     POST /api/storage/decision  {…}                    APPROVE (next level, or approved at the last), REJECT (reason), REOPEN (→ pending)
     POST /api/storage/delete    {…}                    remove the file and its JSON object
     POST /api/storage/judge     {…}                    add a JUDGING row (score / shortlist) for an approved photograph
     POST /api/storage/winners   {id, winners, expect_updated_at}   replace competitions.winners_json
     POST /api/storage/content   {page_key, row, expect_updated_at} save one website_content row
     POST /api/storage/slider-upload {page_key, ext, data}          promotional image → images/website-sliders/<page>/
     POST /api/storage/session   {token}                sets an HttpOnly cookie so <img> tags can load protected photographs
   Static files are served too, except pending / rejected folders, approved folders of unpublished records, backup/, tools/,
   server/ and data/GALLERY_REVIEW_HISTORY.json. The other data/*.json tables are served read-only because the prototype pages read them
   directly (production: through the API, which returns only what each page needs).

   Safety: writes run one at a time (a single queue); JSON is written atomically (temporary file + rename); an operation that
   changes several tables restores the earlier ones if a later write fails, and moves a photograph back if saving fails; anything
   that cannot be undone goes to server/recovery.log. A request may send what it saw (expect / expect_updated_at) and gets 409 if
   someone changed it first. Rejecting, reopening or deleting an approved photograph removes its winner entries and its slider
   references in the same step (and warns when it is a cover or banner image).
   Authorisation: STORAGE_ADMIN_TOKEN stands in for the real admin session check (the .NET API must verify the signed-in
   administrator and their role instead). Without the variable, administrator calls are refused. */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import DATA from '../js/data/data-files.js';                 // table → data/GALLERY_<NAME>.json

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOKEN = process.env.STORAGE_ADMIN_TOKEN || '';
const PORT = +(process.argv[2] || process.env.PORT || 8080);
const P = (...a) => path.join(ROOT, ...a);
const SUB = { event: 'event_submissions', OPEN: 'open_submissions', INTERNAL: 'internal_submissions' };
const SUBTYPE = { event: 'EVENT', OPEN: 'OPEN', INTERNAL: 'INTERNAL' };
const ST = ['pending', 'approved', 'rejected'];
const MAX_BYTES = 15 * 1024 * 1024, EXT = ['jpg', 'jpeg', 'png', 'webp'];
const SLIDER_DIR = { HOME: 'images/website-sliders/home', OPEN_COMPETITIONS: 'images/website-sliders/open-competitions', INTERNAL_COMPETITIONS: 'images/website-sliders/internal-competitions' };

/* ---- tables ---- */
const FILE = t => P('data', DATA.fileOf(t));
const read = t => JSON.parse(fs.readFileSync(FILE(t), 'utf8'));
const write = (t, rows) => { const f = FILE(t), tmp = f + '.' + process.pid + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(rows, null, 2) + '\n'); fs.renameSync(tmp, f); };
/* write several tables; if one fails, put back the ones already written */
function commit(changes) {
  const done = [];
  try { for (const [t, rows] of changes) { const before = fs.readFileSync(FILE(t), 'utf8'); write(t, rows); done.push([t, before]); } }
  catch (e) { done.reverse().forEach(([t, before]) => { try { fs.writeFileSync(FILE(t), before); } catch (x) { recover({ op: 'restore-table', table: t, error: x.message }); } }); throw e; }
  invalidate();
}
const parents = () => [...read('events').map(r => ({ kind: 'event', id: r.event_id, r })), ...read('competitions').map(r => ({ kind: r.competition_type, id: r.competition_id, r }))];
const parentOf = (kind, id) => parents().find(p => (kind === 'competition' || !kind ? true : kind === 'event' ? p.kind === 'event' : p.kind !== 'event') && p.id === id);
const fkOf = kind => kind === 'event' ? 'event_id' : 'competition_id';
const now = () => new Date(Date.now() + 5.5 * 36e5).toISOString().replace('Z', '+05:30').replace(/\.\d+/, '');   // Sri Lanka time, ISO 8601
/* version stamp for rows edited concurrently (winners, website content): milliseconds, always later than the previous one */
const stamp = prev => { let t = Date.now(); const p = prev ? Date.parse(prev) : NaN; if (!isNaN(p) && p >= t) t = p + 1; return new Date(t + 5.5 * 36e5).toISOString().replace('Z', '+05:30'); };
const thumb = f => f.replace(/(\.[a-z0-9]+)$/i, '-t$1');
const safeRel = p => { const n = path.posix.normalize(String(p || '')); if (n.startsWith('..') || path.isAbsolute(n) || !n.startsWith('images/')) throw err(400, 'Invalid path'); return n; };
const err = (code, msg) => Object.assign(new Error(msg), { code });
const clean = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== '' && v !== false));   // no null / empty / false in photograph objects
const isImage = f => !f.startsWith('.') && !/-t\.[a-z0-9]+$/i.test(f) && EXT.includes(f.split('.').pop().toLowerCase());

/* ---- one write at a time ---- */
let queue = Promise.resolve();
const serial = fn => { const run = queue.then(fn, fn); queue = run.catch(() => {}); return run; };
const recover = entry => fs.appendFileSync(P('server', 'recovery.log'), JSON.stringify({ at: now(), ...entry }) + '\n');

/* ---- caches (approved listings, winners, sliders): cleared by every write here, and after 60 s for changes made elsewhere ---- */
let cache = new Map(), cacheAt = Date.now();
const invalidate = () => { cache = new Map(); cacheAt = Date.now(); };
const cached = (key, fn) => { if (Date.now() - cacheAt > 60000) invalidate(); if (!cache.has(key)) cache.set(key, fn()); return cache.get(key); };

/* move a photograph (and its thumbnail) between status folders, then save the tables; undo the move if saving fails */
function moveAndSave(parent, file, from, to, changes) {
  const moves = [file, thumb(file)].map(a => [P(parent[from + '_folder_path'], a), P(parent[to + '_folder_path'], a)]).filter(([a]) => fs.existsSync(a));
  if (!moves.length) throw err(409, 'The photograph file is missing from the ' + from + ' folder');
  const done = [];
  try { moves.forEach(([a, b]) => { if (fs.existsSync(b)) throw err(409, 'A file with this name is already in the ' + to + ' folder'); fs.mkdirSync(path.dirname(b), { recursive: true }); fs.renameSync(a, b); done.push([a, b]); }); commit(changes); }
  catch (e) { done.reverse().forEach(([a, b]) => { try { fs.renameSync(b, a); } catch (x) { recover({ op: 'move-back', from: b, to: a, error: x.message }); } }); throw e; }
}

/* ---- review history ---- */
function reviewRow(rows, r) {
  const row = { review_id: rows.reduce((m, x) => Math.max(m, x.review_id), 0) + 1, submission_type: r.submission_type, submission_id: r.submission_id, file_name: r.file_name,
    review_type: r.review_type, review_level: r.review_level ?? null, reviewer_id: r.reviewer_id || null, decision: r.decision, score: r.score ?? null, remarks: r.remarks || null, reviewed_at: now() };
  rows.push(row); return row;
}
/* a winning photograph that leaves the approved folder stops being a winner */
function dropWinners(p, submissionId, fileName) {
  if (p.kind === 'event') return null;
  const comps = read('competitions'), c = comps.find(x => x.competition_id === p.id), before = (c.winners_json || []).length;
  c.winners_json = (c.winners_json || []).filter(w => !(w.submission_id === submissionId && w.file_name === fileName));
  if (c.winners_json.length === before) return null;
  c.updated_at = stamp(c.updated_at); return ['competitions', comps];
}

/* …and leaves the sliders: its website_content references are removed in the same step */
function dropSliderRefs(p, fileName) {
  const type = p.kind === 'event' ? 'EVENT' : p.kind + '_COMPETITION', rows = read('website_content'); let changed = false;
  rows.forEach(r => { const before = r.slider_images_json.length; r.slider_images_json = r.slider_images_json.filter(i => !(i.source_type === type && i.source_id === p.id && i.file_name === fileName));
    if (r.slider_images_json.length !== before) { changed = true; r.updated_at = stamp(r.updated_at); } });
  return changed ? ['website_content', rows] : null;
}
const coverWarning = (p, fileName) => [p.r.cover_image_path, p.r.banner_image_path].includes(p.r.approved_folder_path + '/' + fileName) ? { warning: 'This photograph is the cover or banner image — choose another one.' } : {};

/* ---- public reads ---- */
const published = () => parents().filter(p => p.r.publish_status === 'PUBLISHED');
const approvedFiles = r => cached('dir:' + r.approved_folder_path, () => { const d = P(r.approved_folder_path); return fs.existsSync(d) ? fs.readdirSync(d).filter(isImage) : []; });
function listApproved(q) {
  if (!q.get('id')) return { folders: Object.fromEntries(published().map(({ r }) => [r.approved_folder_path, approvedFiles(r)])) };
  const p = published().find(x => x.id === q.get('id')); if (!p) throw err(404, 'Not found');
  /* the submission rows give the order (newest first) and captions; the folder decides what exists */
  const have = new Set(approvedFiles(p.r)), limit = Math.min(100, Math.max(1, +q.get('limit') || 40)), offset = Math.max(0, +q.get('offset') || 0);
  const list = cached('list:' + p.id, () => read(SUB[p.kind]).filter(s => s[fkOf(p.kind)] === p.id).sort((a, b) => b.submission_id - a.submission_id)
    .flatMap(s => s.approved_images_json.filter(i => have.has(i.file_name)).map(i => clean({ path: p.r.approved_folder_path + '/' + i.file_name, caption: i.caption, category_id: i.category_id, width: i.width, height: i.height }))));
  return { total: list.length, offset, limit, photos: list.slice(offset, offset + limit) };
}
function winnersPublic(q) {
  const p = published().find(x => x.id === q.get('id') && x.kind !== 'event'); if (!p) throw err(404, 'Not found');
  if ((p.r.judging_settings_json || {}).results_public === false) return { winners: [] };
  return cached('win:' + p.id, () => { const have = new Set(approvedFiles(p.r));
    return { winners: (p.r.winners_json || []).filter(w => have.has(w.file_name)).map(w => clean({ path: p.r.approved_folder_path + '/' + w.file_name, award_name: w.award_name,
      award_rank: w.award_rank, award_group: w.award_group, category_id: w.category_id, is_featured: w.is_featured })) }; });
}
/* slider paths per slide: manual picks that are still approved + published (and still winners when picked as one), else automatic */
function sliderPublic(q) {
  const key = q.get('page') || 'HOME';
  return cached('slider:' + key, () => {
    const row = read('website_content').find(r => r.page_key === key); if (!row) throw err(404, 'Not found');
    if (!row.slider_enabled) return { slides: [] };
    const S = row.slider_settings_json || {}, pub = published(), slides = [];
    for (const sl of (row.featured_content_json || {}).slides || []) {
      if (sl.enabled === false || (key === 'HOME' && sl.source_type !== 'EVENT' && S.include_competitions === false)) continue;
      const p = pub.find(x => x.id === sl.source_id && (sl.source_type === 'EVENT') === (x.kind === 'event')); if (!p) continue;
      const have = new Set(approvedFiles(p.r)), wins = (p.r.winners_json || []).map(w => w.file_name).filter(f => have.has(f));
      const max = Math.max(1, Math.min(9, +sl.layout || +S.max_photos || 9));
      let files = S.mode === 'AUTO' ? [] : (row.slider_images_json || []).filter(i => i.source_type === 'CUSTOM' ? i.slide_id === sl.slide_id : i.source_id === sl.source_id && i.source_type === sl.source_type)
        .map(i => i.source_type === 'CUSTOM' ? SLIDER_DIR[key] + '/' + i.file_name : have.has(i.file_name) && (i.selected_as !== 'WINNER' || wins.includes(i.file_name)) ? p.r.approved_folder_path + '/' + i.file_name : null).filter(Boolean);
      if (!files.length) { const latest = read(SUB[p.kind]).filter(s => s[fkOf(p.kind)] === p.id).sort((a, b) => b.submission_id - a.submission_id).flatMap(s => s.approved_images_json.map(i => i.file_name)).filter(f => have.has(f));
        let pool = [...new Set([...(S.include_winners !== false ? wins : []), ...(S.include_approved !== false ? latest : [])])];
        if (S.selection === 'RANDOM') pool = pool.map(f => [Math.random(), f]).sort((a, b) => a[0] - b[0]).map(x => x[1]);   // once per cache refresh, not per animation
        files = pool.map(f => p.r.approved_folder_path + '/' + f); }
      files = [...new Set(files)].slice(0, max); if (files.length) slides.push({ slide_id: sl.slide_id, source_type: sl.source_type, source_id: sl.source_id, interval_ms: sl.duration || S.interval_ms || null, photos: files });
    }
    return { slides };
  });
}

/* ---- administrator operations ---- */
function createFolders({ kind, id }) { const p = parentOf(kind, id); if (!p) throw err(404, 'Record not found');
  ST.forEach(s => fs.mkdirSync(P(p.r[s + '_folder_path']), { recursive: true })); return { ok: true }; }

function upload(b) {
  const p = parentOf(b.kind, b.id); if (!p) throw err(404, 'Record not found');
  const ext = String(b.ext || '').toLowerCase(); if (!EXT.includes(ext)) throw err(400, 'Only JPG, PNG or WebP photographs');
  const data = Buffer.from(String(b.data || ''), 'base64'); if (!data.length || data.length > MAX_BYTES) throw err(400, 'The photograph is empty or too large');
  const table = SUB[p.kind], rows = read(table), fk = fkOf(p.kind);
  /* limit per employee / participant, counted from the rows (pending + approved; rejected and deleted photographs free the place
     unless the record's participation settings say they count) */
  const ps = p.r.participation_settings_json || {}, max = ps.max_photos ?? ps.max ?? null, countRejected = !!ps.count_rejected;
  const who = s => p.kind === 'OPEN' ? s.mobile_no === b.mobile_no && String(s.participant_name || '').toLowerCase() === String(b.participant_name || '').toLowerCase() : s.epf_no === b.epf_no;
  const used = rows.filter(s => s[fk] === p.id && who(s)).reduce((n, s) => n + s.pending_images_json.length + s.approved_images_json.length + (countRejected ? s.rejected_images_json.length : 0), 0);
  if (max != null && used >= max) throw err(409, `The limit of ${max} photograph(s) has been reached`);
  const cats = (p.r.submission_settings_json || {}).categories || [];
  if (b.category_id != null && !cats.some(c => c.id === b.category_id)) throw err(400, 'Unknown submission category');
  let sub = b.submission_id ? rows.find(s => s.submission_id === b.submission_id && s[fk] === p.id) : null;
  if (b.submission_id && !sub) throw err(404, 'Submission not found');
  if (!sub) { const id = Math.max(0, ...rows.map(s => s.submission_id)) + 1, t = now(), imgs = { pending_images_json: [], approved_images_json: [], rejected_images_json: [] };
    /* branch and department are copied at submission time and never updated when the employee moves */
    sub = p.kind === 'OPEN'
      ? { submission_id: id, competition_id: p.id, participant_name: b.participant_name || null, mobile_no: b.mobile_no || null, email: b.email || null, participant_details_json: b.participant_details_json || {}, ...imgs, submitted_at: t, updated_at: t }
      : { submission_id: id, [fk]: p.id, epf_no: b.epf_no || null, branch_id: b.branch_id || null, department_id: b.department_id ?? null,
        ...(p.kind === 'INTERNAL' ? { participant_details_json: b.participant_details_json || {} } : {}), ...imgs, submitted_at: t, updated_at: t };
    rows.push(sub); }
  const used2 = ST.flatMap(s => sub[s + '_images_json']).map(i => i.file_name);
  let seq = used2.length + 1, file;
  do { file = `${sub.submission_id}_${String(seq++).padStart(3, '0')}.${ext === 'jpeg' ? 'jpg' : ext}`; } while (used2.includes(file) || fs.existsSync(P(p.r.pending_folder_path, file)));
  const img = clean({ file_name: file, category_id: cats.length ? b.category_id : null, caption: b.caption, width: b.width, height: b.height, approval_level: 1 });
  sub.pending_images_json.push(img); sub.updated_at = now();
  const dest = P(p.r.pending_folder_path, file); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, data);
  if (b.thumb) fs.writeFileSync(thumb(dest), Buffer.from(String(b.thumb), 'base64'));
  try { commit([[table, rows]]); } catch (e) { [dest, thumb(dest)].forEach(f => { try { fs.rmSync(f, { force: true }); } catch (x) { recover({ op: 'remove-upload', file: f }); } }); throw e; }
  return { ok: true, submission_id: sub.submission_id, file_name: file };
}

function decision(b) {
  const p = parentOf(b.kind, b.id); if (!p) throw err(404, 'Record not found');
  const table = SUB[p.kind], rows = read(table), sub = rows.find(s => s.submission_id === b.submission_id && s[fkOf(p.kind)] === p.id);
  if (!sub) throw err(404, 'Submission not found');
  const from = ST.find(s => sub[s + '_images_json'].some(i => i.file_name === b.file_name)); if (!from) throw err(404, 'Photograph not found');
  const arr = sub[from + '_images_json'], img = arr.find(i => i.file_name === b.file_name);
  if (b.expect && (b.expect.status !== from || (from === 'pending' && b.expect.level != null && b.expect.level !== img.approval_level)))
    throw err(409, 'Another reviewer has changed this photograph — reload to see its current state');
  const levels = Math.max(1, +((p.r.approval_settings_json || {}).levels || 1)), d = String(b.decision || '').toUpperCase(), reviews = read('review_history');
  const log = (decision, extra = {}) => reviewRow(reviews, { submission_type: SUBTYPE[p.kind], submission_id: sub.submission_id, file_name: img.file_name, review_type: 'APPROVAL',
    review_level: from === 'pending' ? img.approval_level : null, reviewer_id: b.reviewer_id, decision, remarks: b.comment, ...extra });
  let to = from;
  if (d === 'APPROVE') { if (from !== 'pending') throw err(409, 'Only pending photographs can be approved');
    log('APPROVED');
    if (img.approval_level < levels) { img.approval_level++; sub.updated_at = now(); commit([[table, rows], ['review_history', reviews]]); return { ok: true, status: 'pending', approval_level: img.approval_level }; }
    to = 'approved'; delete img.approval_level; }
  else if (d === 'REJECT') { if (from === 'rejected') throw err(409, 'Already rejected');
    if (!b.reason) throw err(400, 'A rejection reason is required');
    log('REJECTED', { remarks: b.reason }); to = 'rejected'; delete img.approval_level; }
  else if (d === 'REOPEN') { if (from === 'pending') throw err(409, 'The photograph is already pending');
    log('REOPENED'); to = 'pending'; img.approval_level = 1; }
  else throw err(400, 'Unknown decision');
  sub[from + '_images_json'] = arr.filter(i => i !== img); sub[to + '_images_json'].push(img); sub.updated_at = now();
  const changes = [[table, rows], ['review_history', reviews]], w = from === 'approved' ? dropWinners(p, sub.submission_id, img.file_name) : null, sl = from === 'approved' ? dropSliderRefs(p, img.file_name) : null;
  if (w) changes.push(w); if (sl) changes.push(sl);
  moveAndSave(p.r, img.file_name, from, to, changes);
  return { ok: true, status: to, ...(w ? { winner_removed: true } : {}), ...(sl ? { slider_reference_removed: true } : {}), ...(from === 'approved' ? coverWarning(p, img.file_name) : {}) };
}

function remove(b) {
  const p = parentOf(b.kind, b.id); if (!p) throw err(404, 'Record not found');
  const table = SUB[p.kind], rows = read(table), sub = rows.find(s => s.submission_id === b.submission_id && s[fkOf(p.kind)] === p.id);
  const from = sub && ST.find(s => sub[s + '_images_json'].some(i => i.file_name === b.file_name)); if (!from) throw err(404, 'Photograph not found');
  sub[from + '_images_json'] = sub[from + '_images_json'].filter(i => i.file_name !== b.file_name); sub.updated_at = now();
  const changes = [[table, rows]], w = from === 'approved' ? dropWinners(p, sub.submission_id, b.file_name) : null, sl = from === 'approved' ? dropSliderRefs(p, b.file_name) : null;
  if (w) changes.push(w); if (sl) changes.push(sl);
  commit(changes);                                            // the rows first: a leftover file is harmless and is flagged; a row without its file is not
  [b.file_name, thumb(b.file_name)].forEach(f => { const x = P(p.r[from + '_folder_path'], f); try { fs.rmSync(x, { force: true }); } catch (e) { recover({ op: 'delete-file', file: x, error: e.message }); } });
  return { ok: true, ...(w ? { winner_removed: true } : {}), ...(sl ? { slider_reference_removed: true } : {}), ...(from === 'approved' ? coverWarning(p, b.file_name) : {}) };
}

function judge(b) {
  const p = parentOf('competition', b.id); if (!p || p.kind === 'event') throw err(404, 'Competition not found');
  const sub = read(SUB[p.kind]).find(s => s.submission_id === b.submission_id && s.competition_id === p.id);
  if (!sub || !sub.approved_images_json.some(i => i.file_name === b.file_name)) throw err(409, 'Only approved photographs can be judged');
  const d = String(b.decision || 'SCORED').toUpperCase(); if (!['SCORED', 'SHORTLISTED', 'NOT_SHORTLISTED'].includes(d)) throw err(400, 'Unknown judging decision');
  if (b.score != null && !Number.isFinite(+b.score)) throw err(400, 'The score must be a number');
  const reviews = read('review_history'), row = reviewRow(reviews, { submission_type: SUBTYPE[p.kind], submission_id: sub.submission_id, file_name: b.file_name, review_type: 'JUDGING',
    review_level: b.round ?? 1, reviewer_id: b.reviewer_id, decision: d, score: b.score != null ? +b.score : null, remarks: b.remarks });
  commit([['review_history', reviews]]); return { ok: true, review_id: row.review_id };
}

/* replace a competition's winners_json: approved photographs of this competition only, no award assigned twice */
function setWinners(b) {
  const comps = read('competitions'), c = comps.find(x => x.competition_id === b.id); if (!c) throw err(404, 'Competition not found');
  if (b.expect_updated_at !== undefined && b.expect_updated_at !== c.updated_at) throw err(409, 'Someone else has changed the winners — reload to see them');
  if (!Array.isArray(b.winners)) throw err(400, 'winners must be a list');
  const subs = read(c.competition_type === 'OPEN' ? 'open_submissions' : 'internal_submissions'), seen = new Set();
  const out = b.winners.map(w => { const s = subs.find(x => x.submission_id === w.submission_id && x.competition_id === c.competition_id);
    if (!s || !s.approved_images_json.some(i => i.file_name === w.file_name)) throw err(409, `${w.file_name} is not an approved photograph of this competition`);
    if (!w.award_name) throw err(400, 'Every winner needs an award name');
    [w.submission_id + '|' + w.file_name + '|' + w.award_name, w.award_rank != null ? `rank|${w.award_name}|${w.award_rank}|${w.category_id ?? ''}` : null].filter(Boolean)
      .forEach(k => { if (seen.has(k)) throw err(409, `${w.award_name} is assigned twice`); seen.add(k); });
    return clean({ submission_id: w.submission_id, file_name: w.file_name, category_id: w.category_id, award_name: w.award_name, award_rank: w.award_rank, award_group: w.award_group, is_featured: w.is_featured }); });
  c.winners_json = out; c.updated_at = stamp(c.updated_at); c.updated_by = b.updated_by || c.updated_by;
  commit([['competitions', comps]]); return { ok: true, updated_at: c.updated_at, winners: out.length };
}

function saveContent(b) {
  const rows = read('website_content'), i = rows.findIndex(r => r.page_key === b.page_key); if (i < 0) throw err(404, 'Unknown page');
  if (b.expect_updated_at !== undefined && b.expect_updated_at !== rows[i].updated_at) throw err(409, 'Someone else has changed this page — reload to see it');
  const r = b.row || {}, KEEP = ['slider_enabled', 'slider_settings_json', 'slider_images_json', 'featured_content_json', 'section_settings_json', 'appearance_settings_json'];
  const ps = parents(), subsOf = {}, dropped = [];
  /* references to photographs that are no longer approved are dropped (and reported back), never saved */
  if ('slider_images_json' in r) r.slider_images_json = (r.slider_images_json || []).filter(x => {
    if (x.source_type === 'CUSTOM') { if (!fs.existsSync(P(SLIDER_DIR[b.page_key], x.file_name))) throw err(409, `${x.file_name} is not in ${SLIDER_DIR[b.page_key]}`); return true; }
    const p = ps.find(q => q.id === x.source_id && (x.source_type === 'EVENT') === (q.kind === 'event')); if (!p) throw err(409, `Unknown source ${x.source_id}`);
    const subs = subsOf[p.kind] = subsOf[p.kind] || read(SUB[p.kind]);
    if (subs.some(s => s[fkOf(p.kind)] === p.id && s.approved_images_json.some(im => im.file_name === x.file_name))) return true;
    dropped.push(`${x.source_id}/${x.file_name}`); return false; });
  KEEP.forEach(k => { if (k in r) rows[i][k] = r[k]; });
  rows[i].updated_at = stamp(rows[i].updated_at); rows[i].updated_by = b.updated_by || null;
  commit([['website_content', rows]]); return { ok: true, updated_at: rows[i].updated_at, ...(dropped.length ? { dropped } : {}) };
}

function sliderUpload(b) {
  const dir = SLIDER_DIR[b.page_key]; if (!dir) throw err(404, 'Unknown page');
  const ext = String(b.ext || '').toLowerCase(); if (!EXT.includes(ext)) throw err(400, 'Only JPG, PNG or WebP images');
  const data = Buffer.from(String(b.data || ''), 'base64'); if (!data.length || data.length > MAX_BYTES) throw err(400, 'The image is empty or too large');
  const base = String(b.name || 'slider').toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'slider';
  let file = `${base}.${ext}`, n = 2; while (fs.existsSync(P(dir, file))) file = `${base}-${n++}.${ext}`;
  fs.mkdirSync(P(dir), { recursive: true }); fs.writeFileSync(P(dir, file), data); invalidate();
  return { ok: true, file_name: file };   // added to slider_images_json by the next content save
}

function reviews(q) {
  const t = q.get('type'), id = +q.get('submission_id'); if (!['EVENT', 'OPEN', 'INTERNAL'].includes(t) || !id) throw err(400, 'type and submission_id are required');
  return { reviews: read('review_history').filter(r => r.submission_type === t && r.submission_id === id) };
}

/* ---- static files with the same protection rules as web.config, plus unpublished approved folders ---- */
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', geojson: 'application/geo+json',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', ico: 'image/x-icon', woff2: 'font/woff2' };
function blocked(rel) {
  const seg = rel.split('/');
  if (seg.some(s => ['pending', 'rejected', 'backup', 'tools', 'server', 'node_modules', 'GALLERY_REVIEW_HISTORY.json'].includes(s) || s.startsWith('.'))) return true;
  const m = rel.match(/^(images\/(?:events|open-competitions|internal-competitions)\/[^/]+\/approved)\//);
  return !!m && !parents().some(p => p.r.approved_folder_path === m[1] && p.r.publish_status === 'PUBLISHED');
}
function sendFile(res, file) { if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[file.split('.').pop().toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); fs.createReadStream(file).pipe(res); }
const json = (res, code, v) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(v)); };
const body = req => new Promise((ok, no) => { let n = 0; const c = []; req.on('data', d => { n += d.length; if (n > MAX_BYTES * 1.5) { no(err(413, 'Too large')); req.destroy(); } else c.push(d); }); req.on('end', () => { try { ok(c.length ? JSON.parse(Buffer.concat(c)) : {}); } catch (e) { no(err(400, 'Invalid JSON')); } }); });
const cookie = req => (String(req.headers.cookie || '').match(/(?:^|;\s*)slic_storage=([^;]+)/) || [])[1];
const isAdmin = req => !!TOKEN && (req.headers.authorization === 'Bearer ' + TOKEN || cookie(req) === encodeURIComponent(TOKEN));
const PUBLIC = { approved: listApproved, winners: winnersPublic, slider: sliderPublic };

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x'), rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
    if (rel.startsWith('api/storage/')) {
      const op = rel.slice(12);
      if (PUBLIC[op] && req.method === 'GET') return json(res, 200, PUBLIC[op](url.searchParams));
      if (!TOKEN) throw err(503, 'Storage changes are not configured (set STORAGE_ADMIN_TOKEN)');
      if (op === 'session' && req.method === 'POST') { const b = await body(req); if (b.token !== TOKEN) throw err(401, 'Administrator authorisation required');
        res.writeHead(200, { 'Set-Cookie': `slic_storage=${encodeURIComponent(TOKEN)}; HttpOnly; SameSite=Strict; Path=/api/storage`, 'Content-Type': 'application/json' }); return res.end('{"ok":true}'); }
      if (!isAdmin(req)) throw err(401, 'Administrator authorisation required');
      if (op === 'file' && req.method === 'GET') return sendFile(res, P(safeRel(url.searchParams.get('path'))));
      if (op === 'reviews' && req.method === 'GET') return json(res, 200, reviews(url.searchParams));
      if (req.method !== 'POST') throw err(405, 'Method not allowed');
      const b = await body(req), fn = { folders: createFolders, upload, decision, delete: remove, judge, winners: setWinners, content: saveContent, 'slider-upload': sliderUpload }[op];
      if (!fn) throw err(404, 'Unknown operation');
      return json(res, 200, await serial(() => fn(b)));
    }
    if (rel.startsWith('data/') && !rel.endsWith('.json')) throw err(404, 'Not found');
    if (blocked(rel)) throw err(404, 'Not found');
    return sendFile(res, P(rel));
  } catch (e) { json(res, e.code >= 400 && e.code < 600 ? e.code : 500, { ok: false, error: e.code ? e.message : 'Storage error' }); if (!e.code) console.error(e); }
}).listen(PORT, () => console.log(`SLIC Galleries storage service on http://localhost:${PORT}${TOKEN ? '' : ' (admin operations disabled: STORAGE_ADMIN_TOKEN is not set)'}`));
