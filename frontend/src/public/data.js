import { useEffect, useState } from 'react';
import { trackLoading } from '../components/Loading.jsx';
import { api } from '../services/api.js';
import { camel, todayLK } from '../utils/format.js';
import { THEMES } from './theme.js';

/* Public data, read once per page load through the public API and shared by every page (no repeated requests).
   Only published records and approved photographs ever arrive here. */
const cache = new Map();
const once = (key, load) => {
  if (!cache.has(key)) cache.set(key, load().catch(e => { cache.delete(key); throw e; }));
  return cache.get(key);
};

export const loadSite = () => once('site', () => api.get('/api/public/site'));
export const loadBranches = () => once('branches', () => api.get('/api/branches'));
export const loadRegions = () => once('regions', () => api.get('/api/regions'));
export const loadContent = key => once('content:' + key, () => api.get('/api/public/content/' + key).then(camelContent));
export const loadEvents = () => once('events', () => Promise.all([api.get('/api/public/events'), loadContent('HOME')]).then(([rows, home]) => rows.map(r => eventModel(r, home))));
export const loadCompetitions = () => once('comps', () => api.get('/api/public/competitions').then(rows => rows.map(competitionModel)));

/** Competition types with at least one publicly visible competition (['open', 'internal'] order), from the cached
    competitions list — undefined while loading. Drives the public navigation; draft / archived records never reach the API. */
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
export function resolveSlide(s, events, comps, hero = {}) {
  const it = camel(s.slide || {}), photos = s.photos.map(p => ({ ...p }));
  if (s.kind === 'event') {
    const e = events.find(x => x.key === s.source_id); if (!e) return null;
    const A = e.album || {}, th = { ...THEMES.base, ...A, ...(it.theme || {}) }, words = e.name.split(' ');
    return { key: e.key, kind: 'event', name: it.label || A.label || e.name, eyebrow: it.eyebrow || A.eyebrow || 'Event gallery',
      pre: it.title ? '' : A.pre ?? '', hi: it.title || A.hi || words[0], post: it.title ? '' : A.post ?? (words.length > 1 ? ' ' + words.slice(1).join(' ') : ''),
      slogan: it.sub || A.slogan || e.slogan || '', bg: th.bg, eye: th.eye, title: th.title, hiC: th.hiC, sub: th.sub, btn: it.action || A.btn || `View ${e.name} Gallery`,
      btnBg: th.btnBg, btnFg: th.btnFg, href: '/event/' + encodeURIComponent(e.slug), photos, duration: s.interval_ms || 0, ...hero };
  }
  const c = comps.find(x => x.id === s.source_id || x.slug === s.source_id); if (!c) return null;
  const d = c.display || {}, th = { ...(c.theme || {}), ...(it.theme || {}) };
  return { key: c.slug, kind: c.type, rec: c, name: it.label || c.short || c.title, eyebrow: it.eyebrow || d.eyebrow || '', pre: it.title ? '' : d.pre || '', hi: it.title || d.hi || c.title,
    post: it.title ? '' : d.post || '', slogan: it.sub || d.sub || c.description || '', bg: th.bg, eye: th.eye, title: th.title, hiC: th.hiC, sub: th.sub, btnBg: th.btnBg, btnFg: th.btnFg,
    btn: it.action || (c.type === 'open' ? `Explore ${c.short || c.title} Competition` : 'View Competition Winners'),
    href: (c.appearance.galleryUrl) || (c.type === 'open' ? '/open-competition/' : '/internal-competition/') + encodeURIComponent(c.slug),
    photos, awards: !!it.awardLabels, art: c.presentation === 'artwork', duration: s.interval_ms || 0 };
}

export const isToday = () => todayLK();
