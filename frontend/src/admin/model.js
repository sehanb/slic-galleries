import { api } from '../services/api.js';
import { THEMES } from '../public/theme.js';
import { camel } from '../utils/format.js';
import { addDays, loadRecords } from './store.js';

/* The admin record model (the same object the static admin pages worked on — js/admin/admin-core.js baseEvent / baseComp),
   built from the API row + its photographs, and mapped back to the row's columns for saving.
   Mapping table: docs/migration-checklist.md → "Phase 4 — design notes". */

const snakeKey = k => k.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
export const snake = v => Array.isArray(v) ? v.map(snake) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [snakeKey(k), snake(x)])) : v;
const STATUS = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' };

const hexes = s => (String(s || '').match(/#[0-9a-f]{6}/gi) || []);
export const colours = (t = {}) => { const g = hexes(t.bg), b = hexes(t.btnBg);
  return { title: hexes(t.title)[0] || '#084C61', hi: hexes(t.hiC)[1] || hexes(t.hiC)[0] || '#EF4056', gA: g[0] || '#D9F1FA', gB: g[g.length - 1] || '#FFF0F2', sub: hexes(t.sub)[0] || '#52778B', eye: hexes(t.eye)[0] || '#146C91', btn: b[b.length - 1] || '' }; };
const sameTheme = (a, b) => ['bg', 'title', 'hiC', 'sub'].every(k => (a || {})[k] === (b || {})[k]);
/* the record's look (static admin: look + syncLook). Without a saved look, an event uses its home hero style (Website Content →
   appearance.event_styles); older published wording that differs from the name / description is kept in look.legacy, never overwritten. */
const lookOf = (theme, d, saved, name = '', desc = '') => { if (saved) return saved;
  const L = { mode: !theme || sameTheme(theme, THEMES.base) ? 'default' : 'custom', c: colours(theme || THEMES.base), raw: theme || null,
    eyebrow: d.eyebrow || '', hi: d.hi || '', image: '', imageMobile: '', pos: 'center', fit: 'cover', showTitle: true, overlay: '#062E3D', overlayOp: 35 };
  const title = (d.pre || '') + (d.hi || '') + (d.post || '');
  if ((title && title !== name) || (d.sub && d.sub !== desc)) L.legacy = { title: title || '', sub: d.sub && d.sub !== desc ? d.sub : '' };
  if (L.hi && !name.includes(L.hi)) L.hi = '';
  return L; };
const heroStyle = h => h && { theme: { bg: h.bg, eye: h.eye, title: h.title, hiC: h.hiC, sub: h.sub, btnBg: h.btnBg }, display: { eyebrow: h.eyebrow, pre: h.pre, hi: h.hi, post: h.post } };

/** One photograph item (as the static admin listed it). */
const itemOf = (x, published) => ({
  id: x.id, file: x.file, submissionId: x.submission_id, url: x.url, thumb: x.thumb, media: x.url,
  by: x.by || 'Not recorded', empId: x.emp_id || '', branch: x.branch || '', branchId: x.branch_id || '', region: x.region || '', dept: x.dept || '', deptId: x.dept_id,
  date: x.date || '', desc: x.caption || '', title: x.caption || '', cat: x.category_id || '', source: x.source, width: x.width, height: x.height,
  status: STATUS[x.status], published: x.status === 'approved' && published, ...(x.status === 'pending' ? { level: x.level || 1, av: Object.fromEntries((x.approvals || []).map(a => [a.reviewer, a.at])) } : {}),
  ...(x.reason ? { reason: x.reason } : {}), judging: x.judging || [], participant: x.participant, members: x.members, entrantType: x.entrant_type
});

/** row (snake_case, from GET /api/records/{kind}/{id}) + items (GET …/items) → record. */
export function fromApi(row, items, catName = () => '', home = null) {
  const ev = !!row.event_id, A = camel(row.appearance_settings_json || {}), P = camel(row.participation_settings_json || {}), S = camel(row.submission_settings_json || {});
  const J = camel(row.judging_settings_json || {});
  const start = (ev ? row.event_start_date : row.competition_start_date) || `${A.year || new Date().getFullYear()}-01-01`;
  const published = row.publish_status === 'PUBLISHED';
  const comp = !ev, ctype = comp ? row.competition_type.toLowerCase() : null;
  const r = {
    kind: ev ? 'event' : 'competition', id: ev ? row.event_id : row.competition_id, ctype, name: ev ? row.event_name : row.competition_name, desc: row.description || '',
    categoryId: row.category_id, category: catName(row.category_id), date: start, endDate: (ev ? row.event_end_date : row.competition_end_date) || '', slug: row.slug,
    cover: row.cover_image_path ? '/media/' + row.cover_image_path.slice(7) : '', coverPath: row.cover_image_path || '', year: A.year,
    sub: { open: row.submission_start_at ? row.submission_start_at.slice(0, 16) : ev ? start + 'T09:00' : addDays(start, -45) + 'T09:00',
      close: row.submission_end_at ? row.submission_end_at.slice(0, 16) : ev ? addDays(start, 30) + 'T17:00' : addDays(start, -5) + 'T17:00' },
    pub: published ? 'Published' : row.publish_status === 'UNPUBLISHED' ? 'Unpublished' : 'Draft', draft: false, publishedAt: row.published_at,
    updated: (row.updated_at || '').slice(0, 10), updatedAt: row.updated_at ?? null,
    part: comp ? { who: ctype === 'open' ? 'Public — customers and families' : 'All employees', rules: '', judges: [], upload: 'JPG or PNG, up to 10 MB, one entry per person', ...P }
      : { branches: 'all', regions: [], branchList: [], depts: 'all', deptList: [], max: 20, reviewers: [], ...P },
    uploads: { mode: S.uploadMode || ((S.categories || []).length ? 'category' : 'general'), scope: P.scope || (comp && ctype === 'open' ? 'participant' : ({ branches: 'branch', selbranches: 'branch', regions: 'region', depts: 'department', ho: 'headoffice' })[P.aud] || 'employee'),
      enhance: { enabled: S.photoEnhancementEnabled !== false, auto: !!S.autoEnhanceDefault, manual: S.manualEditingEnabled !== false } },
    categories: S.categories || [], notes: S.notes, look: (() => { const h = ev && !A.theme ? heroStyle(home?.[row.event_id]) : null;
      return lookOf(A.theme || h?.theme, { ...(h?.display || {}), ...(A.display || {}) }, A.look, ev ? row.event_name : row.competition_name, row.description || ''); })(),
    appearance: A, items: (items || []).map(x => itemOf(x, published)),
    ...(comp ? { judging: judgingFromApi(row.judging_settings_json || {}), stageState: J.stageState || {}, results: { status: J.resultsStatus || ((row.winners_json || []).length ? 'confirmed' : 'none') }, advanced: J.advanced || {}, awardGroups: J.awardGroups,
      resultsPublic: J.resultsPublic !== false,
      winners: (row.winners_json || []).map((w, i) => ({ entry: w.submission_id + ':' + w.file_name, award: w.award_name || '', rank: w.award_rank ?? '', order: i + 1,
        ...(w.award_group ? { group: w.award_group } : {}), ...(w.is_featured ? { featured: true } : {}) })),
      awards: J.awardTitles || [...new Set((row.winners_json || []).map(w => w.award_name).filter(Boolean))] } : {}),
    _row: row
  };
  return r;
}

/** The theme the public pages use for a look (ADM.lookTheme). */
export function lookTheme(L) {
  if (!L || L.mode === 'default') return { ...THEMES.base };
  const c = L.c;
  const t = L.raw && !L.edited ? { ...L.raw } : { bg: `linear-gradient(110deg,${c.gA} 0%,${c.gB} 100%)`, eye: c.eye, title: c.title, hiC: c.hi, sub: c.sub, btnBg: c.btn || THEMES.base.btnBg, btnFg: '#FFFFFF' };
  if (L.mode === 'image' && L.image) { const o = Math.round((L.overlayOp ?? 35) * 2.55).toString(16).padStart(2, '0');
    Object.assign(t, { bg: `linear-gradient(0deg,${L.overlay}${o},${L.overlay}${o}),url(${L.image}) ${L.pos}/${L.fit === 'contain' ? 'contain' : 'cover'} no-repeat`, title: '#FFFFFF', sub: '#E6F1F5', eye: '#BFEAF2' }); }
  return t;
}

/** record → the editable row columns (PUT /api/records/{kind}/{id}). Unknown keys inside settings columns are kept. */
export function toRow(r) {
  const row = r._row || {}, ev = r.kind === 'event';
  const { scope, ...uploadsRest } = r.uploads || {};
  const part = { ...snake(r.part || {}), scope: scope || r.uploads?.scope };
  const subs = { ...(row.submission_settings_json || {}), categories: snake(r.categories || []), upload_mode: r.uploads?.mode,
    photo_enhancement_enabled: r.uploads?.enhance?.enabled !== false, auto_enhance_default: !!r.uploads?.enhance?.auto, manual_editing_enabled: r.uploads?.enhance?.manual !== false,
    ...(r.notes ? { notes: snake(r.notes) } : {}) };
  const split = (name, hi) => { const i = hi ? name.indexOf(hi) : -1; return i < 0 ? { pre: name, hi: '', post: '' } : { pre: name.slice(0, i), hi, post: name.slice(i + hi.length) }; };
  const disp = split(r.name, r.look?.hi);
  const appearance = { ...(row.appearance_settings_json || {}), look: snake(r.look || {}),
    ...(r.look && r.look.mode !== 'default' ? { theme: snake(lookTheme(r.look)) } : { theme: null }),
    display: { ...((row.appearance_settings_json || {}).display || {}), eyebrow: r.look?.eyebrow || null, pre: disp.pre, hi: disp.hi, post: disp.post, sub: r.desc } };
  const out = {
    [ev ? 'event_name' : 'competition_name']: r.name, description: r.desc, category_id: r.categoryId ?? null,
    [ev ? 'event_start_date' : 'competition_start_date']: r.date || null, [ev ? 'event_end_date' : 'competition_end_date']: r.endDate || null,
    submission_start_at: r.sub?.open || null, submission_end_at: r.sub?.close || null,
    participation_settings_json: part, submission_settings_json: subs, appearance_settings_json: appearance,
    cover_image_path: r.coverPath || null, slug: r.slug
  };
  void uploadsRest;
  return out;
}

/** The record's winners in the winners_json shape (array order = display order). */
export const winnersJson = r => (r.winners || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0)).map(w => {
  // the stable id 'submission:file' identifies the photograph — the full photograph list need not be loaded (Judging pages its
  // entries); the API checks that each one is an approved photograph of the competition and takes the category from it if omitted
  const i = (r.items || []).find(x => x.id === w.entry), k = w.entry.indexOf(':'); if (k < 1 || (i && i.status !== 'Approved')) return null;
  return Object.fromEntries(Object.entries({ submission_id: +w.entry.slice(0, k), file_name: w.entry.slice(k + 1), category_id: i?.cat || w.cat || null, award_name: w.award, award_rank: w.rank === '' ? null : w.rank,
    award_group: w.group || null, is_featured: w.featured || null }).filter(([, v]) => v != null && v !== '')); }).filter(Boolean);

/* ---- judging configuration: the admin form's shape ⇄ judging_settings_json (rounds by number, judges by EPF) ---- */
const RULE_IN = { MANUAL: 'manual', MAJORITY: 'majority', MINIMUM: 'min' }, RULE_OUT = { manual: 'MANUAL', majority: 'MAJORITY', min: 'MINIMUM' };
export function judgingFromApi(j) {
  const sel = (j.rounds || []).filter(r => (r.kind || (r.scoring_enabled ? 'scoring' : 'selection')) === 'selection'), sc = (j.rounds || []).find(r => (r.kind || (r.scoring_enabled ? 'scoring' : 'selection')) === 'scoring');
  return { method: j.method || (sc ? (sel.length ? 'combined' : 'points') : sel.length ? 'shortlist' : 'direct'), rounds: Math.max(1, sel.length),
    roundJudges: [0, 1].map(i => sel[i]?.judge_ids || []), advance: [0, 1].map(i => RULE_IN[sel[i]?.decision_rule] || 'manual'),
    minVotes: [0, 1].map(i => sel[i]?.minimum_votes ?? 2), shortlistN: [0, 1].map(i => sel[i]?.shortlist_size ?? ''), scoreJudges: sc?.judge_ids || [],
    criteria: (j.criteria || []).map(c => ({ id: c.id, name: c.name || '', desc: c.desc || '', max: c.max ?? 10, weight: c.weight, cat: c.cat })),
    weighted: !!j.weighted, precision: j.precision ?? 0, minScore: j.minimum_score ?? '', anonymous: !!j.anonymous, winnersN: j.winners_count ?? '', winnerMode: j.winner_mode || 'ranked',
    exclusive: j.exclusive !== false, confirmBy: j.confirm_by || 'admin', confirmers: j.confirmer_ids || [], version: j.version || 1 };
}
export function judgingToApi(J, awards) {
  const nSel = J.method === 'shortlist' ? (J.rounds === 2 ? 2 : 1) : J.method === 'combined' ? 1 : 0, scoring = J.method === 'points' || J.method === 'combined';
  const rounds = [];
  for (let i = 0; i < nSel; i++) rounds.push({ round_no: i + 1, round_name: J.method === 'combined' ? 'Shortlisting' : nSel === 2 ? 'Round ' + (i + 1) : 'Selection Round', kind: 'selection',
    judge_ids: J.roundJudges[i] || [], scoring_enabled: false, decision_rule: RULE_OUT[J.advance[i]] || 'MANUAL', minimum_votes: +J.minVotes[i] || 2, shortlist_size: J.shortlistN[i] === '' ? null : +J.shortlistN[i] });
  if (scoring) rounds.push({ round_no: nSel + 1, round_name: J.method === 'combined' ? 'Scoring' : 'Judging', kind: 'scoring', judge_ids: J.scoreJudges || [], scoring_enabled: true,
    maximum_score: J.weighted ? 100 : J.criteria.reduce((n, c) => n + (+c.max || 0), 0) || null });
  return { enabled: J.method !== 'direct', method: J.method, round_count: rounds.length, rounds,
    criteria: J.criteria.map(c => ({ id: c.id, name: c.name, desc: c.desc || '', max: +c.max || 0, ...(c.weight != null ? { weight: c.weight } : {}), ...(c.cat ? { cat: c.cat } : {}) })),
    weighted: !!J.weighted, precision: +J.precision || 0, minimum_score: J.minScore === '' ? null : +J.minScore, anonymous: !!J.anonymous, winners_count: J.winnersN === '' ? null : +J.winnersN,
    winner_mode: J.winnerMode, exclusive: J.exclusive !== false, confirm_by: J.confirmBy, confirmer_ids: J.confirmers || [], version: J.version || 1, award_titles: awards || [] };
}

const kindPath = r => r.kind === 'event' ? 'event' : r.ctype;
/** opts.items = false: the record without its photograph list (the Judging tab pages its entries itself). */
export async function loadRecord(kind, id, catName, opts = {}) {
  // a competition's type comes from the cached record list (no failed request for internal competitions)
  const k = kind === 'event' ? 'event' : (await loadRecords().catch(() => [])).find(x => x.kind === 'competition' && x.id === id)?.ctype || 'open';
  const row = await api.get(`/api/records/${kind === 'event' ? 'event' : k}/${encodeURIComponent(id)}`).catch(async e => {
    if (kind !== 'event' && e.status === 404) return api.get(`/api/records/${k === 'open' ? 'internal' : 'open'}/${encodeURIComponent(id)}`); throw e; });
  const home = kind === 'event' ? camel((await api.get('/api/public/content/HOME').catch(() => ({}))).appearance?.event_styles || {}) : null;
  const r0 = fromApi(row, [], catName, home);
  if (opts.items === false) return r0;
  const items = await api.get(`/api/records/${kindPath(r0)}/${encodeURIComponent(id)}/items`);
  return fromApi(row, items, catName, home);
}
/** Saves the record's columns; for a competition then its judging configuration (round state and results are kept). */
export async function saveRecord(r) {
  const res = await api.put(`/api/records/${kindPath(r)}/${encodeURIComponent(r.id)}`, { row: toRow(r), expect_updated_at: r.updatedAt });
  if (r.kind !== 'competition' || !r.judging) return res;
  return api.put(`/api/judging/${encodeURIComponent(r.id)}/config`, { judging: judgingToApi(r.judging, r.awards), expect_updated_at: res.updated_at });
}
export const saveWinners = (r) => api.put(`/api/records/competitions/${encodeURIComponent(r.id)}/winners`, { winners: winnersJson(r), expect_updated_at: r.updatedAt });
