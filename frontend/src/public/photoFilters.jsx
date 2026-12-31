import { useEffect, useMemo, useState } from 'react';
import { api } from '../services/api.js';
import { fmt } from '../utils/format.js';
import { SelPanel } from './Filters.jsx';
import { loadBranches, loadEvents, loadRegions, loadSite, useLoad } from './data.js';

/* Photograph filters (Event & Year · Branch · Department) shared by the Gallery and the event galleries.
   Filter values are ids: event = event_id, branch = branch_id, dept = department_id. Counts come from the API. */

export function usePhotoMasterData() {
  const { data } = useLoad(() => Promise.all([loadEvents(), loadBranches(), loadRegions(), loadSite()]));
  return useMemo(() => {
    if (!data) return null;
    const [events, branches, regions, site] = data;
    const groups = [
      ...branches.filter(b => b.common).map(b => ({ key: b.branch_name, name: b.branch_name, branches: [b] })),
      ...regions.map(r => ({ key: r.region_name, name: r.region_name, branches: branches.filter(b => b.region_id === r.region_id) }))
    ];
    return {
      events, site, groups, branches, branchById: Object.fromEntries(branches.map(b => [b.branch_id, b])),
      departments: site.departments.map(d => ({ id: String(d.department_id), name: d.department_name })),
      years: [...new Set(events.map(e => e.year).filter(Boolean))].sort((a, b) => b - a),
      slugOf: Object.fromEntries(events.map(e => [e.key, e.slug])),
      showDept: site.show_department_filter !== false, showCat: site.show_category_filter !== false,
      totalBranches: site.totals.branches
    };
  }, [data]);
}

/** Photo counts for the current filters (each panel ignores its own filter). The same query is requested once, even when
    several parts of a page ask for it; a reply for filters that have since changed is ignored. */
const countCache = new Map();
const getCounts = q => {
  const key = JSON.stringify(q);
  if (!countCache.has(key)) { if (countCache.size > 60) countCache.clear(); countCache.set(key, api.get('/api/public/photos/counts', q).catch(e => { countCache.delete(key); throw e; })); }
  return countCache.get(key);
};
export function useCounts(q) {
  const [c, setC] = useState(null);
  const key = JSON.stringify(q);
  useEffect(() => {
    let live = true;
    getCounts(q).then(r => live && setC(r), () => {});
    return () => { live = false; };
  }, [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  return c;
}

/** Loader for MasonryGallery from the public photographs API. */
export const photoLoader = (q, M, showEvent) => ({ offset, limit, signal }) =>
  api.get('/api/public/photos', { ...q, offset, limit }, { signal }).then(r => ({
    total: r.total,
    items: r.photos.map(p => ({ id: p.id, url: p.url, thumb: p.thumb, caption: p.caption || '', width: p.width, height: p.height, category: p.category,
      info: { event: showEvent ? p.event_name : p.category || '', eventHref: !showEvent ? '' : p.kind && p.kind !== 'event' ? (p.kind === 'open' ? '/open-competition/' : '/internal-competition/') + encodeURIComponent(p.record_slug || p.record_id)
        : M.slugOf[p.record_id] ? '/event/' + encodeURIComponent(M.slugOf[p.record_id]) : '' } }))
  }));

const sum = (o, keys) => keys.reduce((n, k) => n + (o?.[k] || 0), 0);

export function EventPanel({ M, counts, F, explorer, onPick, onClose }) {
  const yearCount = y => y ? sum(counts?.events, M.events.filter(e => e.year === y).map(e => e.key)) : counts?.all_events || 0;
  return <SelPanel id="event" icon="event" title="Choose an event" sub="Albums by year · greyed-out albums have no published photos yet" search="Search events" cols={3}
    onPick={onPick} onClose={onClose}
    nav={[{ key: '', label: 'All years', count: fmt(yearCount(null)) }, ...M.years.map(y => ({ key: String(y), label: String(y), count: fmt(yearCount(y)) }))]}
    groups={nav => [
      ...(!nav ? [{ key: '*', all: { id: 'year:', label: 'All events · all years', icon: 'event', count: yearCount(null), on: !F.event && !F.year }, items: [] }] : []),
      ...M.years.map(y => ({
        key: String(y), title: String(y),
        all: { id: 'year:' + y, label: `All events in ${y}`, icon: 'event', count: yearCount(y), on: !F.event && F.year === String(y) },
        items: M.events.filter(e => e.year === y).map(e => {
          const c = counts?.events?.[e.key] || 0;
          return { id: 'ev:' + e.key, label: e.name, count: c, disabled: explorer ? !e.photoCount : !c, on: F.event === e.key, thumb: e.photoCount ? e.coverThumb : '', icon: 'album' };
        })
      }))]} />;
}

export function BranchPanel({ M, counts, F, explorer, onPick, onClose }) {
  const total = M.groups.reduce((n, g) => n + g.branches.length, 0);
  return <SelPanel id="branch" icon="branch" title="Choose a branch" sub={explorer ? 'Photo counts reflect the selected event and year' : 'Greyed-out branches have no photos for the current filters'}
    search="Search branch or region" cols={4} onPick={onPick} onClose={onClose}
    nav={[{ key: '', label: 'All regions', count: total }, ...M.groups.map(g => ({ key: g.key, label: g.name, count: g.branches.length }))]}
    groups={nav => [
      ...(!nav ? [{ key: '*', all: { id: '', label: 'All branches', icon: 'branch', count: counts?.all_branches || 0, on: !F.branch }, items: [] }] : []),
      ...M.groups.map(g => ({ key: g.key, title: g.name, items: g.branches.map(b => { const c = counts?.branches?.[b.branch_id] || 0;
        return { id: b.branch_id, label: b.branch_name, count: c, disabled: !explorer && !c, on: F.branch === b.branch_id }; }) }))]} />;
}

export const DeptPanel = ({ M, counts, F, onPick, onClose }) =>
  <SelPanel id="dept" icon="dept" title="Choose a department" sub="Photograph counts reflect the other filters" search="Search departments" cols={3} onPick={onPick} onClose={onClose}
    groups={() => [{ key: '*', all: { id: '', label: 'All departments', icon: 'dept', count: counts?.all_departments || 0, on: !F.dept },
      items: M.departments.map(x => { const c = counts?.departments?.[x.id] || 0; return { id: x.id, label: x.name, icon: 'dept', count: c, disabled: !c, on: F.dept === x.id }; }) }]} />;

/** "Event & Year" segment text. */
export const eventLabel = (M, F, all = 'All events') => {
  const ev = F.event && M.events.find(e => e.key === F.event);
  return ev ? `${ev.name}${ev.year && !ev.name.includes(ev.year) ? ' · ' + ev.year : ''}` : F.year ? `All events · ${F.year}` : all;
};

/** Applies a pick from the event panel ("ev:<id>" or "year:<yyyy>"). */
export const pickEvent = (M, id) => {
  if (id.startsWith('ev:')) { const e = M.events.find(x => x.key === id.slice(3)); return { event: e.key, year: String(e.year || '') }; }
  return { event: '', year: id.slice(5) };
};
