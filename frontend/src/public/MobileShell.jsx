import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { api } from '../services/api.js';
import { fmt, MONTHS } from '../utils/format.js';
import { loadCompetitions, useCompTypes, useLoad } from './data.js';
import { eventModel, matchEvent } from './events.js';
import { usePhotoMasterData } from './photoFilters.jsx';
import { getSearch, setSearch } from './searchState.js';
import Sheet from './Sheet.jsx';
import { COMP_TYPES } from './theme.js';
import { MobileSearch } from './SmartSearch.jsx';

/* Mobile app shell (≤767px only): fixed bottom navigation, the Competitions chooser, the universal Search & Explore sheet,
   and a header that takes the colour of the page's title band. The desktop site is untouched. */
const section = p => p === '/' ? 'home' : /^\/(events|event\/)/.test(p) ? 'events' : p === '/gallery' ? 'gallery' : /competition/.test(p) ? 'competitions' : '';

export default function MobileShell({ search, setSearchOpen }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const types = useCompTypes() || [];
  const [comp, setComp] = useState(false), [smart, setSmart] = useState(false);
  useEffect(() => { document.body.classList.add('m-app'); return () => document.body.classList.remove('m-app'); }, []);
  useHeaderColour(pathname);
  const on = section(pathname);
  const item = (s, to, icon, label) => <Link className={'m-nav-i' + (on === s ? ' on' : '')} aria-current={on === s ? 'page' : undefined} to={to}><Icon name={icon} className="" /><span>{label}</span></Link>;
  return <>
    <nav className="m-nav" aria-label="Main" style={{ gridTemplateColumns: `repeat(${types.length ? 5 : 4},minmax(0,1fr))` }}>
      {item('home', '/', 'home', 'Home')}{item('events', '/events', 'events', 'Events')}   {/* always five items: the bar keeps its balance (desktop hides Events when none are published) */}
      <button className="m-nav-i m-nav-s" type="button" aria-label="Search and filter" aria-haspopup="dialog" onClick={() => setSmart(true)}><span className="m-fab"><Icon name="search" className="" /></span><span>Search</span></button>
      {item('gallery', '/gallery', 'gallery', 'Gallery')}
      {types.length > 0 && <button className={'m-nav-i' + (on === 'competitions' ? ' on' : '')} type="button" aria-haspopup="dialog" onClick={() => setComp(true)}><Icon name="trophy" className="" /><span>Competitions</span></button>}
    </nav>
    {comp && <Sheet title="Competitions" onClose={() => setComp(false)}>{close => types.map(k => [k, COMP_TYPES[k]]).map(([k, t]) =>
      <a key={k} className={'m-choice ' + k} href={t.route} onClick={e => { e.preventDefault(); close(() => navigate(t.route)); }}>
        <span className="m-ic"><Icon d={t.icon} className="" /></span><span><b>{t.label}</b><small>{t.desc}</small></span><Icon name="chev" className="" /></a>)}</Sheet>}
    {search != null && <SearchSheet start={search} onClose={() => setSearchOpen(null)} />}
    {smart && <MobileSearch onClose={() => setSmart(false)} />}
  </>;
}

/* the header takes the title band's colour layer (and follows slide changes on the home / showcase pages) */
const DEFAULT_TOP = 'linear-gradient(110deg, rgb(217, 241, 250) 0%, rgb(232, 246, 252) 45%, rgb(247, 250, 252) 80%, rgb(255, 240, 242) 100%)';
const layers = s => { const out = []; let d = 0, st = 0; for (let i = 0; i < s.length; i++) { const ch = s[i]; if (ch === '(') d++; else if (ch === ')') d--; else if (ch === ',' && !d) { out.push(s.slice(st, i).trim()); st = i + 1; } } out.push(s.slice(st).trim()); return out.filter(Boolean); };
const isDark = s => { const m = s.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/); if (!m) return false; const [r, g, b] = m.slice(1).map(Number); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.45; };
function useHeaderColour(pathname) {
  useEffect(() => {
    const sync = animate => {
      const hd = document.querySelector('.site-header'); if (!hd) return;
      const band = document.querySelector('.home-band, .page-hero'), bg = band ? getComputedStyle(band).backgroundImage : 'none';
      const top = bg && bg !== 'none' ? layers(bg).filter(l => /gradient/.test(l)).pop() || DEFAULT_TOP : DEFAULT_TOP;
      const prev = hd.style.getPropertyValue('--m-top-bg'); if (prev === top) return;
      if (animate && prev) { hd.style.setProperty('--m-prev-bg', prev); hd.classList.remove('m-swap'); void hd.offsetWidth; hd.classList.add('m-swap'); }
      hd.style.setProperty('--m-top-bg', top); hd.classList.toggle('m-dark', isDark(top));
    };
    const mo = new MutationObserver(() => sync(true));
    const t = setTimeout(() => { sync(false); const band = document.querySelector('.home-band'); if (band) mo.observe(band, { attributes: true, attributeFilter: ['style'] }); }, 50);
    return () => { clearTimeout(t); mo.disconnect(); const hd = document.querySelector('.site-header'); if (hd) { hd.style.removeProperty('--m-top-bg'); hd.style.removeProperty('--m-prev-bg'); hd.classList.remove('m-dark', 'm-swap'); } };
  }, [pathname]);
}

/* ---- Search & Explore: writes into the same page filter states and opens the page (one search implementation) ---- */
const CATS = [['all', 'All'], ['events', 'Events'], ['photos', 'Photos'], ['branches', 'Branches'], ['departments', 'Departments'], ['competitions', 'Competitions']];
const PH = { all: 'Search events, photos, branches…', events: 'Search event name…', photos: 'Search branch or department…', branches: 'Search branch or region…', departments: 'Search departments…', competitions: 'Search competitions…' };
const scopeOf = c => c === 'competitions' ? 'competitions' : /^(photos|branches|departments)$/.test(c) ? 'gallery' : 'events';

function SearchSheet({ start, onClose }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const M = usePhotoMasterData();
  const { data: comps } = useLoad(loadCompetitions);
  const types = useCompTypes() || [];
  const { data: facets } = useLoad(() => api.get('/api/public/photos/facets'));
  const typeHere = (pathname.match(/^\/(open|internal)-competition/) || [])[1];
  const [S, setS] = useState(() => ({
    cat: start || (pathname === '/gallery' ? 'photos' : /competition/.test(pathname) ? 'competitions' : pathname === '/events' ? 'events' : 'all'), region: '', more: false,
    ev: { ...getSearch('events') }, g: { ...getSearch('gallery'), q: '' }, c: { ...getSearch('competitions'), type: typeHere || getSearch('competitions').type || '' }
  }));
  // only publicly available competition types can be searched; no types → no Competitions category
  useEffect(() => { if (types.length && !types.includes(S.c.type)) setS(s => ({ ...s, c: { ...s.c, type: types[0] } }));
    if (comps && !types.length && S.cat === 'competitions') setS(s => ({ ...s, cat: 'all' })); }, [types.join(), comps]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [count, setCount] = useState(null);
  const c = S.cat, sc = scopeOf(c);
  const q = (c === 'competitions' ? S.c.q : /^(all|events)$/.test(c) ? S.ev.q : S.g.q) || '', qq = q.trim().toLowerCase();
  const setQ = v => setS(s => c === 'competitions' ? { ...s, c: { ...s.c, q: v } } : /^(all|events)$/.test(c) ? { ...s, ev: { ...s.ev, q: v } } : { ...s, g: { ...s.g, q: v } });
  const put = (g, k, v) => setS(s => ({ ...s, [g]: { ...s[g], [k]: v, ...(g === 'g' && k === 'event' ? { year: '' } : {}) } }));

  const V = useMemo(() => M ? eventModel(M.events) : [], [M]);
  const evOpts = useMemo(() => ({ years: [...new Set(V.map(v => v.year))].sort().reverse(), months: [...new Set(V.map(v => v.month))].sort(), cats: [...new Set(V.map(v => v.cat).filter(Boolean))].sort() }), [V]);
  const compList = (comps || []).filter(x => x.type === S.c.type);
  const compOpts = { years: [...new Set((comps || []).map(x => String(x.year)))].sort().reverse(), cats: [...new Set((comps || []).map(x => x.category).filter(Boolean))].sort() };
  const galleryPayload = () => ({ event: S.g.event, year: S.g.event ? '' : S.g.year, branch: c === 'departments' ? '' : S.g.branch, dept: c === 'branches' ? '' : S.g.dept });

  // the result count on the main button (photos are counted by the API, events and competitions here)
  useEffect(() => {
    if (sc === 'events') { setCount(V.filter(v => matchEvent(v, { ...S.ev, branch: '', dept: '' }, facets, M)).length); return; }
    if (sc === 'competitions') { setCount(compList.filter(x => (!S.c.year || String(x.year) === S.c.year) && (!S.c.cat || x.category === S.c.cat)
      && (!S.c.q || [x.title, x.short, x.description, x.category, x.year].join(' ').toLowerCase().includes(S.c.q.trim().toLowerCase()))).length); return; }
    const p = galleryPayload(), ctrl = new AbortController(), t = setTimeout(() =>
      api.get('/api/public/photos/counts', { event: p.event, year: p.year, branch: p.branch, department: p.dept }, { signal: ctrl.signal }).then(r => setCount(r.total), () => {}), 160);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [S, V, comps, facets]);   // eslint-disable-line react-hooks/exhaustive-deps

  const apply = close => close(() => {
    if (sc === 'competitions') { setSearch('competitions', { type: S.c.type, q: S.c.q || '', year: S.c.year || '', month: '', cat: S.c.cat || '' }); navigate(COMP_TYPES[S.c.type].route + '/all'); }
    else if (sc === 'gallery') { const p = galleryPayload(); setSearch('gallery', { ...p, mode: p.dept && !p.branch ? 'dept' : 'branch' }); navigate('/gallery'); }
    else { setSearch('events', { q: S.ev.q || '', status: S.ev.status || '', year: S.ev.year || '', month: S.ev.month || '', cat: S.ev.cat || '' }); navigate('/events'); }
  });
  const clear = () => setS(s => ({ ...s, region: '', ev: { q: '', status: '', year: '', month: '', cat: '' }, g: { event: '', year: '', mode: 'branch', branch: '', dept: '', q: '' }, c: { q: '', type: s.c.type, year: '', cat: '' } }));
  const chips = (g, k, list, val, label = x => x, all = 'All') => <div className="m-chips" role="radiogroup">{[['', all], ...list.map(x => [x, label(x)])].map(([v, l]) =>
    <button key={v} className={'m-chip' + (String(val || '') === String(v) ? ' on' : '')} role="radio" aria-checked={String(val || '') === String(v)} onClick={() => g ? put(g, k, v) : setS(s => ({ ...s, [k]: v, more: false }))}>{l}</button>)}</div>;

  const selected = [];
  if (sc === 'events') { if (S.ev.year) selected.push(['ev', 'year', S.ev.year]); if (S.ev.month) selected.push(['ev', 'month', MONTHS[+S.ev.month - 1]]); if (S.ev.cat) selected.push(['ev', 'cat', S.ev.cat]); }
  if (sc === 'gallery' && M) { const e = M.events.find(x => x.key === S.g.event); if (e) selected.push(['g', 'event', e.name]); if (S.g.branch) selected.push(['g', 'branch', M.branchById[S.g.branch]?.branch_name]); if (S.g.dept) selected.push(['g', 'dept', M.departments.find(d => d.id === S.g.dept)?.name]); }
  if (sc === 'competitions') { if (S.c.year) selected.push(['c', 'year', S.c.year]); if (S.c.cat) selected.push(['c', 'cat', S.c.cat]); }
  const noun = sc === 'gallery' ? 'photograph' : sc === 'competitions' ? 'competition' : 'event';

  let branches = [];
  if (M) { const inR = S.region ? M.groups.filter(g => g.name === S.region) : M.groups;
    branches = inR.flatMap(g => g.branches.map(b => [b, g.name])).filter(([b, g]) => !qq || b.branch_name.toLowerCase().includes(qq) || g.toLowerCase().includes(qq)); }
  const total = branches.length; if (!S.more) branches = branches.slice(0, 12);

  return <Sheet title="Search & Explore" label="Search and explore" focus="#mq" onClose={onClose} onFocusIn={e => e.target.id === 'mq' && e.currentTarget.classList.add('full')}
    extra={() => <button className="m-link" onClick={clear}>Clear All</button>}
    foot={close => <button className="m-primary" disabled={!count} style={{ opacity: count ? undefined : .55 }} onClick={() => apply(close)}>
      {count ? `Show ${fmt(count)} ${noun}${count === 1 ? '' : 's'}` : 'No matching results'}<Icon name="arrow" className="" /></button>}>
    {close => <>
      <label className="m-field"><Icon name="search" className="" /><input id="mq" type="search" inputMode="search" enterKeyHint="search" autoComplete="off" placeholder={PH[c]} value={q} aria-label={PH[c]} onChange={e => setQ(e.target.value)} />
        {q && <button className="m-clear" aria-label="Clear search text" onClick={() => setQ('')}><Icon name="x" className="" /></button>}</label>
      <div className="m-sec m-cats" style={{ marginTop: 12 }}><div className="m-chips">{CATS.filter(([k]) => (k !== 'departments' || M?.showDept !== false) && (k !== 'competitions' || types.length > 0)).map(([k, l]) =>
        <button key={k} className={'m-chip' + (c === k ? ' on' : '')} aria-pressed={c === k} onClick={() => setS(s => ({ ...s, cat: k, more: false }))}>{l}</button>)}</div></div>
      {(c === 'all' || c === 'events') && <>
        {qq.length > 1 && M && (hits => hits.length > 0 && <div className="m-sec"><h3>Suggestions</h3><div className="m-rows">{hits.map(e =>
          <a key={e.key} className="m-row" href={'/event/' + e.slug} onClick={ev => { ev.preventDefault(); close(() => navigate('/event/' + encodeURIComponent(e.slug))); }}>
            <Icon name="events" className="" /><span>{e.name}<small>{e.year || ''} · event gallery</small></span><Icon name="arrow" className="" /></a>)}</div></div>)(M.events.filter(e => e.photoCount && e.name.toLowerCase().includes(qq)).slice(0, 5))}
        <div className="m-sec"><h3>Show</h3><div className="m-seg">{[['', 'All Events'], ['active', 'Active'], ['past', 'Past']].map(([v, l]) =>
          <button key={v} className={(S.ev.status || '') === v ? 'on' : ''} onClick={() => put('ev', 'status', v)}>{l}</button>)}</div></div>
        <div className="m-sec"><h3>Year</h3>{chips('ev', 'year', evOpts.years, S.ev.year, x => x, 'All years')}</div>
        <div className="m-sec"><h3>Month</h3>{chips('ev', 'month', evOpts.months, S.ev.month, x => MONTHS[+x - 1], 'All months')}</div>
        {evOpts.cats.length > 0 && M?.showCat !== false && <div className="m-sec"><h3>Event category</h3>{chips('ev', 'cat', evOpts.cats, S.ev.cat, x => x, 'All categories')}</div>}
      </>}
      {M && (c === 'photos' || c === 'branches' || c === 'departments') && <>
        <div className="m-sec"><h3>Event &amp; year</h3>{chips('g', 'event', M.events.filter(e => e.photoCount).map(e => e.key), S.g.event, k => M.events.find(e => e.key === k)?.name, 'All events')}</div>
        {c !== 'departments' && <>
          <div className="m-sec"><h3>Region</h3>{chips(null, 'region', M.groups.map(g => g.name), S.region, x => x, 'All regions')}</div>
          <div className="m-sec"><h3>Branch {S.g.branch && <button className="m-link" onClick={() => put('g', 'branch', '')}>Any branch</button>}</h3>
            <div className="m-rows">{branches.length ? branches.map(([b, g]) => <button key={b.branch_id} className={'m-row' + (S.g.branch === b.branch_id ? ' on' : '')} onClick={() => put('g', 'branch', b.branch_id)}>
              <Icon name="pin" className="" /><span>{b.branch_name}<small>{g}</small></span></button>) : <div className="m-row"><span>No branches match.</span></div>}</div>
            {total > branches.length && <button className="m-more" onClick={() => setS(s => ({ ...s, more: true }))}>Show all {total} branches</button>}</div></>}
        {c !== 'branches' && M.showDept !== false && <div className="m-sec"><h3>Department {S.g.dept && <button className="m-link" onClick={() => put('g', 'dept', '')}>Any department</button>}</h3>
          <div className="m-rows">{M.departments.filter(d => !qq || c !== 'departments' || d.name.toLowerCase().includes(qq)).map(d =>
            <button key={d.id} className={'m-row' + (S.g.dept === d.id ? ' on' : '')} onClick={() => put('g', 'dept', d.id)}><Icon name="dept" className="" /><span>{d.name}</span></button>)}</div></div>}
      </>}
      {c === 'competitions' && <>
        <div className="m-sec"><h3>Competitions</h3><div className="m-seg">{types.map(k => [k, COMP_TYPES[k]]).map(([k, t]) =>
          <button key={k} className={S.c.type === k ? 'on' : ''} onClick={() => put('c', 'type', k)}>{t.label}</button>)}</div></div>
        <div className="m-sec"><h3>Year</h3>{chips('c', 'year', compOpts.years, S.c.year, x => x, 'All years')}</div>
        {compOpts.cats.length > 0 && M?.showCat !== false && <div className="m-sec"><h3>Competition category</h3>{chips('c', 'cat', compOpts.cats, S.c.cat, x => x, 'All categories')}</div>}
      </>}
      {selected.length > 0 && <div className="m-sel" aria-label="Selected filters">{selected.map(([g, k, l]) =>
        <span key={g + k} className="m-tag">{l}<button aria-label={'Remove ' + l} onClick={() => put(g, k, '')}><Icon name="x" className="" /></button></span>)}</div>}
    </>}
  </Sheet>;
}
