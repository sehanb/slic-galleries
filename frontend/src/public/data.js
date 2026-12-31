import { titleParts } from '../components/Heading.jsx';
import { useEffect, useState } from 'react';
import { trackLoading } from '../components/Loading.jsx';
import { api } from '../services/api.js';
import { camel, todayLK } from '../utils/format.js';
import { THEMES } from './theme.js';

/* Public data, shared by every page through one in-memory cache (simultaneous identical requests share one fetch).
   An entry is reused for FRESH ms, then fetched again: the server answers 304 (ETag = public content generation) while
   nothing public has changed, so revalidating is cheap and a publish / unpublish shows up within one revalidation.
   Only published records and approved photographs ever arrive here; nothing is written to localStorage. */
const FRESH = 3 * 60 * 1000, MAX = 60;
const cache = new Map();
const once = (key, load) => {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < FRESH) return hit.p;
  if (cache.size >= MAX) cache.delete(cache.keys().next().value);   // bounded
  const p = load().catch(e => { if (cache.get(key)?.p === p) cache.delete(key); throw e; });
  // while revalidating, keep serving the previous result to anyone already holding it; new callers share the new request
  cache.set(key, { p, at: Date.now() });
  return p;
};
// back to a hidden tab after a while: everything is revalidated on next use (a 304 when nothing public changed)
if (typeof document !== 'undefined') {
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > 60 * 1000) for (const v of cache.values()) v.at = 0;
  });
}

export const loadSite = () => once('site', () => api.get('/api/public/site'));
export const loadBranches = () => once('branches', () => api.get('/api/branches'));
export const loadRegions = () => once('regions', () => api.get('/api/regions'));
export const loadContent = key => once('content:' + key, () => api.get('/api/public/content/' + key).then(camelContent));
export const loadEvents = () => once('events', () => Promise.all([api.get('/api/public/events'), loadContent('HOME')]).then(([rows, home]) => rows.map(r => eventModel(r, home))));
export const loadCompetitions = () => once('comps', () => api.get('/api/public/competitions').then(rows => rows.map(competitionModel)));

/** Competition types with at least one publicly visible competition (['open', 'internal'] order), from the cached
    competitions list — undefined while loading. Drives the public navigation; draft / archived records never reach the API. */
/** Public navigation availability: { events, open, internal, sources: { events?, open?, internal? } (Gallery photographs per
    enabled source), branchExplorer }; null while loading (items stay as they are until it is known). */
export function useNav() {
  const { data } = useLoad(loadSite);
  return data && { events: data.navigation?.events !== false, open: !!data.navigation?.open_competitions, internal: !!data.navigation?.internal_competitions,
    sources: data.navigation?.gallery_sources || {}, branchExplorer: data.show_branch_explorer !== false };
}
export function useCompTypes() {
  const { data } = useLoad(loadCompetitions);
  return data && ['open', 'internal'].filter(t => data.some(c => c.type === t && c.visible));
}

/** useLoad(loader) → { data, error } for a cached loader above (or any promise-returning function with deps). */
export function useLoad(loader, deps = []) {
  const [state, setState] = useState({ data: undefined, error: null });
  useEffect(() => {
    let live = true;
    setState(s => s.data === undefined ? s : { data: undefined, error: null });
    trackLoading(loader()).then(data => live && setState({ data, error: null }), error => live && setState({ data: undefined, error }));
    return () => { live = false; };
  }, deps);   // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

function camelContent(c) {
  return { ...c, sliderSettings: c.slider_settings || {}, appearance: camel(c.appearance || {}), featured: c.featured_content || {}, slides: c.slides || [] };
}

/* ---- events: the API row + its hero style. A look saved in Admin → Appearance (appearance.look / theme / display) wins;
   older events keep the home hero style (Website Content → appearance.event_styles) ---- */
function albumOf(a, style) {
  if (a.look) { const d = a.display || {};
    return { ...THEMES.base, ...(style || {}), ...(a.theme || THEMES.base), eyebrow: d.eyebrow || '', pre: d.pre ?? '', hi: d.hi ?? '', post: d.post ?? '', slogan: d.sub || undefined }; }
  return style ? { ...THEMES.base, ...style } : null;
}
function eventModel(r, home) {
  const a = camel(r.appearance || {}), L = a.listing || {}, style = (home.appearance.eventStyles || {})[r.id];
  return {
    key: r.id, slug: r.slug, name: r.name, year: r.year ?? undefined, date: a.dateCaption || undefined, dateLabel: a.dateLabel || undefined, venue: a.venue || undefined,
    slogan: r.description || '', cover: r.cover, coverThumb: r.cover_thumb, category: r.category || '', startDate: r.start_date || undefined, endDate: r.end_date || undefined,
    photoCount: r.photo_count, photoCategories: r.photo_categories || [], hasFeatured: r.has_featured,
    publishing: { status: 'published', visibility: L.visibility || 'public', featured: !!L.featured, priority: L.priority ?? 99, title: L.title || undefined,
      uploadOpen: r.submission_start_at?.slice(0, 10), uploadClose: r.submission_end_at?.slice(0, 10), publishedOn: r.published_at?.slice(0, 10), branchCount: r.branch_count || undefined },
    look: a.look || {},           // Appearance → header image (look.image / look.imageMobile)
    album: albumOf(a, style)      // the event's own hero theme (eyebrow, pre / hi / post, colours, button)
  };
}

/* ---- competitions: the API row with its presentation settings (appearance) ---- */
function competitionModel(r) {
  const a = camel(r.appearance || {}), s = camel(r.submission_settings || {});
  return {
    id: r.id, slug: r.slug, type: r.type, title: r.name, short: a.short, year: a.year, date: r.start_date || undefined, dateLabel: a.dateLabel, description: r.description || '',
    category: r.category || '', cover: r.cover, coverThumb: r.cover_thumb, presentation: a.presentation, display: a.display || {}, theme: a.theme || undefined, labels: a.labels || {},
    stats: a.stats || [], showEntries: a.showEntries !== false, showEntryInfo: a.showEntryInfo !== false, latestOrder: a.latestOrder, appearance: a,
    visible: ((a.listing || {}).visibility || 'public') === 'public',   // published (API) and listed publicly
    categories: s.categories || [], categoryLabel: s.categoryLabel, entryCount: r.entry_count, winnerCount: r.winner_count, resultsPublic: r.results_public
  };
}

/* ---- sliders: one resolved slide = the text and theme of its event / competition + its photographs ---- */
/* The heading an event / competition shows everywhere (its page, the sliders, the admin preview): Appearance only. */
/* Appearance header image: the record's own page shows the image alone (no heading, title or description over it) */
const imageOnly = L => !!(L && L.mode === 'image' && L.image);
/** The header image settings of an Appearance look (HeroBanner), with a plain band behind it (look colours, never the image). */
export const bannerOf = L => imageOnly(L) ? { src: L.image, srcM: L.imageMobile || L.image, fit: L.fit || 'cover', pos: L.pos || 'center', overlay: L.overlay, op: L.overlayOp ?? 35,
  bg: bandTheme({ bg: 'url(x)' }, L).bg } : null;
export const eventHeading = e => { const A = e.album;
  return { hideText: imageOnly(e.look), banner: bannerOf(e.look), eyebrow: A ? A.eyebrow || '' : 'Event gallery', ...titleParts(A, e.name), slogan: (A && A.slogan) || e.slogan || '' }; };
export const compHeading = c => { const d = c.display || {}; return { hideText: imageOnly(c.appearance?.look), banner: bannerOf(c.appearance?.look), eyebrow: d.eyebrow || '', ...titleParts(d, c.title), slogan: d.sub || c.description || '' }; };

/* header display (slider entry "header"): text (default) · image = the record's Appearance header image instead of the text ·
   none = collage only. An entry generates up to five slides (part / parts); sid groups them. */
const headerOf = (it, look = {}, custom) => {
  const own = it.headerSource === 'custom', img = own ? custom || null : look.image || null;
  return { header: it.header === 'image' && img ? 'image' : it.header === 'none' ? 'none' : 'text', headerImg: img, headerImgM: own ? img : look.imageMobile || img }; };
/* the slider band never uses a header image as its background (it would show twice, or behind the text): a record whose
   Appearance is a header image uses that look's own colours (or the standard theme) on the band */
const bandTheme = (th, look = {}) => { if (!(th.bg || "").includes("url(")) return th;
  const c = look.c || {}, b = THEMES.base;
  return { ...th, bg: c.gA && c.gB ? `linear-gradient(110deg,${c.gA} 0%,${c.gB} 100%)` : b.bg, eye: c.eye || b.eye, title: c.title || b.title, hiC: c.hi || b.hiC, sub: c.sub || b.sub }; };
/* collage display style of a slide: the entry / page setting (photo_display), else the record's usual look (artwork competitions:
   whole image in a frame; everything else: filled tiles). arrange: tiles may be matched to photograph shapes (order not fixed). */
const displayOf = (s, usual) => { const d = s.photo_display || usual; return { display: d, art: d === 'contain', arrange: !!s.arrange }; };
export function resolveSlide(s, events, comps, hero = {}) {
  const it = camel(s.slide || {}), photos = s.photos.map(p => ({ ...p })), grp = { sid: it.slideId || s.source_id, part: s.part || 1, parts: s.parts || 1 };
  if (s.kind === 'event') {
    const e = events.find(x => x.key === s.source_id); if (!e) return null;
    const A = e.album || {}, th = bandTheme({ ...THEMES.base, ...A, ...(it.theme || {}) }, e.look);
    return { key: e.key, kind: 'event', name: it.label || A.label || e.name, ...eventHeading(e), bg: th.bg, eye: th.eye, title: th.title, hiC: th.hiC, sub: th.sub, btn: it.action || A.btn || `View ${e.name} Gallery`,
      btnBg: th.btnBg, btnFg: th.btnFg, href: '/event/' + encodeURIComponent(e.slug), photos, duration: s.interval_ms || 0, ...grp, ...headerOf(it, e.look, s.header_image), ...displayOf(s, 'cover'), ...hero };
  }
  const c = comps.find(x => x.id === s.source_id || x.slug === s.source_id); if (!c) return null;
  const d = c.display || {}, th = bandTheme({ ...(c.theme || {}), ...(it.theme || {}) }, c.appearance?.look);
  return { key: c.slug, kind: c.type, rec: c, name: it.label || c.short || c.title, ...compHeading(c), bg: th.bg, eye: th.eye, title: th.title, hiC: th.hiC, sub: th.sub, btnBg: th.btnBg, btnFg: th.btnFg,
    btn: it.action || (c.type === 'open' ? `Explore ${c.short || c.title} Competition` : 'View Competition Winners'),
    href: (c.appearance.galleryUrl) || (c.type === 'open' ? '/open-competition/' : '/internal-competition/') + encodeURIComponent(c.slug),
    photos, awards: !!it.awardLabels, ...displayOf(s, c.presentation === 'artwork' ? 'contain' : 'cover'), duration: s.interval_ms || 0, ...grp, ...headerOf(it, c.appearance?.look, s.header_image) };
}

export const isToday = () => todayLK();
