/* SLIC General Galleries — stage 2 migration: lightweight photograph objects, winners_json, review_history, website_content.
   Usage: node tools/migrate-content.mjs [--remove-legacy]
   Runs after tools/migrate.mjs. Repeatable: rows already in the new shape pass through unchanged, so a second run changes nothing.
   1. On the first run, copies data/*.json to backup/pre-content-refactor/ (one-off; backups have since been removed).
   2. Photograph objects keep only file_name, category_id (category-based submissions), caption, width / height (masonry layout)
      and approval_level (pending only). Participant details move to the submission row, winners to competitions.winners_json,
      approval / judging history to GALLERY_REVIEW_HISTORY.json (only history that really exists — nothing is invented).
   3. home_page.json + the competition collage / featured order → GALLERY_WEBSITE_CONTENT.json (HOME, OPEN_COMPETITIONS, INTERNAL_COMPETITIONS).
   4. Creates images/website-sliders/{home,open-competitions,internal-competitions}/.
   5. Runs tools/validate.mjs; --remove-legacy then deletes data/home_page.json and any competition_winners.json / winners folders
      (winner copies only after checking the photograph exists in its approved folder). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from './validate.mjs';
import DATA from '../js/data/data-files.js';                 // current tables → data/GALLERY_<NAME>.json (legacy source files keep their old names)

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const P = (...a) => path.join(ROOT, ...a);
const read = f => JSON.parse(fs.readFileSync(P('data', f), 'utf8'));
const write = (f, rows) => { const t = P('data', f + '.tmp'); fs.writeFileSync(t, JSON.stringify(rows, null, 2) + '\n'); fs.renameSync(t, P('data', f)); };
const has = f => fs.existsSync(P('data', f));
const report = [];
const note = s => { report.push(s); console.log(s); };

/* 1 — backup */
const BK = P('backup', 'pre-content-refactor');
if (!fs.existsSync(BK)) { fs.mkdirSync(BK, { recursive: true }); fs.readdirSync(P('data')).filter(f => f.endsWith('.json')).forEach(f => fs.copyFileSync(P('data', f), path.join(BK, f))); note('Backed up data/ to backup/pre-content-refactor/'); }

const events = read(DATA.fileOf('events')), comps = read(DATA.fileOf('competitions'));
const SUBS = { event_submissions: read(DATA.fileOf('event_submissions')), open_submissions: read(DATA.fileOf('open_submissions')), internal_submissions: read(DATA.fileOf('internal_submissions')) };
const review = has(DATA.fileOf('review_history')) ? read(DATA.fileOf('review_history')) : [];
const ST = ['pending', 'approved', 'rejected'];
const nonEmpty = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length)));
const reorder = (row, cols) => Object.fromEntries(cols.map(c => [c, row[c] === undefined ? null : row[c]]));

/* event photo categories ("Ceremony" …) become the event's own submission categories, referenced by category_id */
events.forEach(e => {
  const subs = SUBS.event_submissions.filter(s => s.event_id === e.event_id);
  const names = [...new Set(subs.flatMap(s => ST.flatMap(st => s[st + '_images_json'].map(i => i.photo_category).filter(Boolean))))];
  if (!names.length) return;
  const ss = e.submission_settings_json = e.submission_settings_json || {}, cats = ss.categories = ss.categories || [];
  names.forEach(n => { if (!cats.some(c => c.name === n)) cats.push({ id: 'c' + (cats.length + 1), name: n, order: cats.length + 1 }); });
  subs.forEach(s => ST.forEach(st => s[st + '_images_json'].forEach(i => { if (i.photo_category) i.category_id = cats.find(c => c.name === i.photo_category).id; })));
});

/* 2 — review history from history that was actually recorded */
const reviewKey = r => [r.submission_type, r.submission_id, r.file_name, r.review_type, r.review_level, r.reviewer_id, r.decision, r.reviewed_at].join('|');
const seenReview = new Set(review.map(reviewKey));
const addReview = r => { const row = { review_id: 0, submission_type: r.submission_type, submission_id: r.submission_id, file_name: r.file_name, review_type: r.review_type,
  review_level: r.review_level ?? null, reviewer_id: r.reviewer_id ?? null, decision: r.decision, score: r.score ?? null, remarks: r.remarks ?? null, reviewed_at: r.reviewed_at ?? null };
  if (seenReview.has(reviewKey(row))) return; seenReview.add(reviewKey(row)); row.review_id = review.reduce((m, x) => Math.max(m, x.review_id), 0) + 1; review.push(row); };
const histType = { event_submissions: 'EVENT', open_submissions: 'OPEN', internal_submissions: 'INTERNAL' };

/* 3 — photographs, participants, winners */
const catEnabled = parent => ((parent.submission_settings_json || {}).categories || []).length > 0;
const slim = (img, status, cats) => nonEmpty({ file_name: img.file_name, category_id: cats ? img.category_id : null, caption: img.caption,
  width: img.width, height: img.height, approval_level: status === 'pending' ? img.approval_level || 1 : null });
const winners = {};
let moved = 0;
for (const [t, rows] of Object.entries(SUBS)) {
  for (const s of rows) {
    const parent = t === 'event_submissions' ? events.find(e => e.event_id === s.event_id) : comps.find(c => c.competition_id === s.competition_id), cats = catEnabled(parent);
    if (t !== 'event_submissions') {
      const first = ST.flatMap(st => s[st + '_images_json'])[0] || {};
      const extra = nonEmpty(t === 'open_submissions' ? { entrant_type: first.entrant_type, members: first.entrant_members }
        : { entrant_name: first.entrant_name, entrant_type: first.entrant_type && first.entrant_type !== 'employee' ? first.entrant_type : null, members: first.entrant_members, region: first.entrant_region });
      s.participant_details_json = { ...(s.participant_details_json || {}), ...extra };
    }
    ST.forEach(st => s[st + '_images_json'].forEach(img => {
      [['approval_history', 'APPROVAL'], ['judging_history', 'JUDGING']].forEach(([k, type]) => (img[k] || []).forEach(h => addReview({ submission_type: histType[t], submission_id: s.submission_id,
        file_name: img.file_name, review_type: type, review_level: h.level ?? h.round ?? null, reviewer_id: h.reviewer_id ?? h.by ?? null,
        decision: h.decision || (type === 'JUDGING' ? 'SCORED' : 'APPROVED'), score: h.score, remarks: h.reason || h.remarks, reviewed_at: h.at || h.reviewed_at })));
      if (st === 'rejected' && (img.rejection_reason || img.rejected_at)) addReview({ submission_type: histType[t], submission_id: s.submission_id, file_name: img.file_name,
        review_type: 'APPROVAL', reviewer_id: img.rejected_by, decision: 'REJECTED', remarks: img.rejection_reason, reviewed_at: img.rejected_at });
      if (img.is_winner && st === 'approved') (winners[s.competition_id] = winners[s.competition_id] || []).push({ _p: img.award_position ?? 999, _o: img.award_order ?? 0,
        w: nonEmpty({ submission_id: s.submission_id, file_name: img.file_name, category_id: cats ? img.category_id : null, award_name: img.award || '',
          award_rank: img.award_rank, award_group: img.award_group, is_featured: img.award_pinned ? true : null }) });
    }));
    ST.forEach(st => { const before = JSON.stringify(s[st + '_images_json']); s[st + '_images_json'] = s[st + '_images_json'].map(i => slim(i, st, cats)); if (JSON.stringify(s[st + '_images_json']) !== before) moved++; });
  }
}
note(`Photograph objects simplified in ${moved} submission array(s); ${review.length} review history row(s).`);

/* obsolete competition_winners.json (if an earlier attempt created it) → winners_json */
if (has('competition_winners.json')) read('competition_winners.json').forEach((w, i) => (winners[w.competition_id] = winners[w.competition_id] || [])
  .push({ _p: w.display_order ?? i, _o: 0, w: nonEmpty({ submission_id: w.submission_id, file_name: w.file_name, category_id: w.category_id, award_name: w.award_name || w.award,
    award_rank: w.award_rank, award_group: w.award_group, is_featured: w.is_featured || null }) }));

/* 4 — competitions: winners_json, featured order + collage move to website_content */
const COMP_COLS = ['competition_id', 'competition_type', 'competition_name', 'slug', 'description', 'category_id', 'cover_image_path', 'banner_image_path',
  'competition_start_date', 'competition_end_date', 'submission_start_at', 'submission_end_at', 'participation_settings_json', 'submission_settings_json',
  'approval_settings_json', 'judging_settings_json', 'winners_json', 'appearance_settings_json', 'pending_folder_path', 'approved_folder_path', 'rejected_folder_path',
  'publish_status', 'published_at', 'created_by', 'created_at', 'updated_by', 'updated_at'];
const featured = { OPEN: [], INTERNAL: [] };
comps.forEach(c => {
  const found = winners[c.competition_id];
  if (found) { const seen = new Set(); c.winners_json = found.sort((a, b) => a._o - b._o || a._p - b._p).map(x => x.w)
    .filter(w => { const k = w.submission_id + '|' + w.file_name + '|' + w.award_name; if (seen.has(k)) return false; seen.add(k); return true; }); }
  else c.winners_json = c.winners_json || [];
  const a = c.appearance_settings_json || {};
  if ('featured_order' in a || 'collage' in a) featured[c.competition_type].push({ id: c.competition_id, order: a.featured_order, collage: a.collage || [] });
  delete a.featured_order; delete a.collage;
});
const compsOut = comps.map(c => reorder(c, COMP_COLS));

/* 5 — website_content */
const fileOf = (parentRows, subRows, key, id, ref) => { const p = parentRows.find(r => r[key] === id); if (!p) return null;
  const name = String(ref).split('/').pop(), base = name.replace(/\.[a-z0-9]+$/i, '');
  const hit = subRows.filter(s => s[key] === id).flatMap(s => s.approved_images_json).find(i => i.file_name === name || i.file_name.replace(/\.[a-z0-9]+$/i, '') === base);
  return hit ? hit.file_name : null; };
let content = has(DATA.fileOf('website_content')) ? read(DATA.fileOf('website_content')) : null;
if (!content && has('home_page.json')) {
  const hp = read('home_page.json')[0] || {}, slides = [...(hp.featured_events_json || []), ...(hp.featured_competitions_json || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const styles = {}, homeImgs = [], dropped = [];
  (hp.hero_settings_json || []).forEach(h => { const { event, photos, ...style } = h; styles[event] = style;
    (photos || []).forEach(p => { const f = fileOf(events, SUBS.event_submissions, 'event_id', event, p); f ? homeImgs.push({ source_type: 'EVENT', source_id: event, file_name: f }) : dropped.push(`${event}/${p}`); }); });
  if (dropped.length) note(`Home slider photographs not in their event's approved folder were left out: ${dropped.join(', ')}`);
  const SRC = { open: 'OPEN_COMPETITION', internal: 'INTERNAL_COMPETITION' }, TYPE = { openCompetition: 'OPEN_COMPETITION', internalCompetition: 'INTERNAL_COMPETITION', event: 'EVENT' };
  const homeSlides = slides.map(({ order, type, ref, media, ...rest }) => {
    (media || []).forEach(m => { const ev = type === 'event', f = ev ? fileOf(events, SUBS.event_submissions, 'event_id', ref, m)
      : fileOf(comps, [...SUBS.open_submissions, ...SUBS.internal_submissions], 'competition_id', ref, m);
      if (f && !homeImgs.some(x => x.source_id === ref && x.file_name === f)) homeImgs.push({ source_type: TYPE[type], source_id: ref, file_name: f }); });
    return { slide_id: rest.id, source_type: TYPE[type] || type, source_id: ref, ...Object.fromEntries(Object.entries(rest).filter(([k]) => k !== 'id')) }; });
  const compRow = (id, key, title, type) => { const list = featured[type].sort((a, b) => (a.order ?? 99) - (b.order ?? 99)), imgs = [];
    list.forEach(f => f.collage.flat().forEach(p => { const fn = fileOf(comps, SUBS[type === 'OPEN' ? 'open_submissions' : 'internal_submissions'], 'competition_id', f.id, p);
      if (fn) imgs.push({ source_type: type + '_COMPETITION', source_id: f.id, file_name: fn }); }));
    return { website_content_id: id, page_key: key, page_title: title, slider_enabled: true,
      slider_settings_json: { mode: 'MANUAL', layout: 'COLLAGE', interval_ms: 7000, max_photos: 9, selection: 'LATEST', include_approved: true, include_winners: true },
      slider_images_json: imgs, featured_content_json: { slides: list.map(f => ({ slide_id: 'sl-' + f.id, source_type: type + '_COMPETITION', source_id: f.id, enabled: f.collage.length > 0 })) },
      section_settings_json: {}, appearance_settings_json: {}, updated_by: null, updated_at: null }; };
  content = [
    { website_content_id: 1, page_key: 'HOME', page_title: 'Home Page', slider_enabled: true,
      slider_settings_json: { mode: 'MANUAL', layout: 'COLLAGE', interval_ms: 6500, max_photos: 9, selection: 'LATEST', include_approved: true, include_winners: true, include_competitions: true },
      slider_images_json: homeImgs, featured_content_json: { slides: homeSlides }, section_settings_json: hp.section_settings_json || {},
      appearance_settings_json: { ...(hp.appearance_settings_json || {}), event_styles: styles }, updated_by: hp.updated_by ?? null, updated_at: hp.updated_at ?? null },
    compRow(2, 'OPEN_COMPETITIONS', 'Open Competitions', 'OPEN'), compRow(3, 'INTERNAL_COMPETITIONS', 'Internal Competitions', 'INTERNAL')];
  note(`website_content: home ${homeSlides.length} slide(s) / ${homeImgs.length} photograph(s); open ${content[1].featured_content_json.slides.length} / ${content[1].slider_images_json.length}; internal ${content[2].featured_content_json.slides.length} / ${content[2].slider_images_json.length}.`);
}

/* submission column order */
const COLS = {
  event_submissions: ['submission_id', 'event_id', 'epf_no', 'branch_id', 'department_id', 'pending_images_json', 'approved_images_json', 'rejected_images_json', 'submitted_at', 'updated_at'],
  internal_submissions: ['submission_id', 'competition_id', 'epf_no', 'branch_id', 'department_id', 'participant_details_json', 'pending_images_json', 'approved_images_json', 'rejected_images_json', 'submitted_at', 'updated_at'],
  open_submissions: ['submission_id', 'competition_id', 'participant_name', 'mobile_no', 'email', 'participant_details_json', 'pending_images_json', 'approved_images_json', 'rejected_images_json', 'submitted_at', 'updated_at'] };

/* 6 — write */
write(DATA.fileOf('events'), events); write(DATA.fileOf('competitions'), compsOut);
for (const [t, rows] of Object.entries(SUBS)) write(DATA.fileOf(t), rows.map(r => reorder(r, COLS[t])));
write(DATA.fileOf('review_history'), review);
if (content) write(DATA.fileOf('website_content'), content);
['home', 'open-competitions', 'internal-competitions'].forEach(d => { const dir = P('images', 'website-sliders', d); fs.mkdirSync(dir, { recursive: true });
  if (!fs.readdirSync(dir).length) fs.writeFileSync(path.join(dir, '.gitkeep'), ''); });

/* 7 — validate, then remove what is obsolete */
const v = validate(ROOT);
v.lines.forEach(l => console.log(l));
if (!v.ok) { console.log(`\nValidation failed (${v.problems.length}). Nothing was removed.`); process.exit(1); }
if (process.argv.includes('--remove-legacy')) {
  if (has('home_page.json')) { fs.unlinkSync(P('data', 'home_page.json')); note('Removed data/home_page.json (now GALLERY_WEBSITE_CONTENT.json).'); }
  if (has('competition_winners.json')) { fs.unlinkSync(P('data', 'competition_winners.json')); note('Removed data/competition_winners.json (now GALLERY_COMPETITIONS.winners_json).'); }
  for (const c of compsOut) {                     /* a winners folder copy is removed only when its approved original exists */
    const wdir = P(path.dirname(c.approved_folder_path), 'winners');
    if (!fs.existsSync(wdir)) continue;
    const left = fs.readdirSync(wdir).filter(f => { const orig = P(c.approved_folder_path, f);
      if (!fs.existsSync(orig)) { fs.copyFileSync(path.join(wdir, f), orig); note(`Restored ${c.approved_folder_path}/${f} from the winners folder.`); }
      if (fs.existsSync(orig)) { fs.unlinkSync(path.join(wdir, f)); return false; } return true; });
    if (!left.length) { fs.rmdirSync(wdir); note(`Removed the obsolete winners folder of ${c.competition_id}.`); }
  }
}
console.log('\nMigration stage 2 finished.');
