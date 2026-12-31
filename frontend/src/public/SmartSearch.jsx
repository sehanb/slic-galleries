import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Trophy from '../components/Trophy.jsx';
import Viewer from '../components/Viewer.jsx';
import { api } from '../services/api.js';
import Sheet from './Sheet.jsx';
import { setSearch } from './searchState.js';
import { compHref, eventHref } from './theme.js';

/* Smart search — ONE implementation for the desktop header dropdown and the mobile full-screen search.
   The page decides the default scope (whole site, events, competitions, the Gallery, this event, this competition); the server
   searches its cached public index (/api/public/search: published content only) and returns a page of results plus the count per
   filter, so only filters with results are offered. Typing is debounced (300 ms), outdated requests are cancelled and can never
   replace newer results. Photographs / artworks open the image viewer over the results (closing it returns to them). */

const FILTERS = {
  all: [['events', 'Events'], ['competitions', 'Competitions'], ['photos', 'Photos'], ['artworks', 'Artworks'], ['participants', 'Participants'], ['winners', 'Winners'], ['branches', 'Branches']],
  gallery: [['photos', 'Photos'], ['artworks', 'Artworks'], ['participants', 'Participants'], ['winners', 'Winners'], ['branches', 'Branches']],
  event: [['photos', 'Photos'], ['branches', 'Branches'], ['departments', 'Departments']],
  competition: [['participants', 'Participants'], ['winners', 'Winners'], ['artworks', 'Artworks']],
  events: [], competitions: []
};

/** The default search scope of the current page. */
export function searchContext(pathname) {
  const m = pathname.match(/^\/(event|open-competition|internal-competition)\/([^/]+)/);
  if (m) return m[1] === 'event'
    ? { scope: 'event:' + decodeURIComponent(m[2]), kind: 'event', label: 'This event', placeholder: 'Search photos in this event…' }
    : { scope: 'competition:' + decodeURIComponent(m[2]), kind: 'competition', label: 'This competition', placeholder: 'Search participants, winners, artworks…' };
  if (pathname === '/gallery') return { scope: 'gallery', kind: 'gallery', label: 'Gallery', placeholder: 'Search photos and artworks…' };
  if (pathname.startsWith('/events')) return { scope: 'events', kind: 'events', label: 'Events', placeholder: 'Search events…' };
  if (/^\/(open|internal)-competitions/.test(pathname)) return { scope: 'competitions', kind: 'competitions', label: 'Competitions', placeholder: 'Search competitions…' };
  return { scope: 'all', kind: 'all', label: 'Entire website', placeholder: 'Search events, competitions, photos…' };
}
const WHOLE = { scope: 'all', kind: 'all', label: 'Entire website', placeholder: 'Search events, competitions, photos…' };
const HINT = { all: 'Try an event, a competition, a participant or a branch.', gallery: 'Try a caption, an event, a competition or a branch.', events: 'Try an event name.',
  competitions: 'Try a competition name.', event: 'Try a caption, a branch or a department.', competition: 'Try a participant’s name or an age group such as “Ages 6–10”.' };

/* ---- recent searches (this browser session only) ---- */
const RECENT = 'slic-recent-searches';
const recent = () => { try { return JSON.parse(sessionStorage.getItem(RECENT) || '[]'); } catch { return []; } };
const remember = q => { const t = q.trim(); if (t.length < 2) return; try { sessionStorage.setItem(RECENT, JSON.stringify([t, ...recent().filter(x => x.toLowerCase() !== t.toLowerCase())].slice(0, 5))); } catch { /* storage unavailable */ } };

/** Debounced, cancellable search: { status: idle | loading | done | error, results, total, facets, more(), retry() } */
export function useSmartSearch(q, scope, type, pageSize = 10) {
  const [st, setSt] = useState({ status: 'idle', results: [], total: 0, facets: {} });
  const [tick, setTick] = useState(0);
  const cur = useRef('');
  const t = q.trim().replace(/\s+/g, ' ');
  const key = `${t}|${scope}|${type}|${tick}`;
  useEffect(() => {
    cur.current = key;
    if (t.length < 2) { setSt({ status: 'idle', results: [], total: 0, facets: {} }); return; }
    setSt(s => ({ ...s, status: 'loading' }));
    const ac = new AbortController();
    const h = setTimeout(() => api.get('/api/public/search', { q: t, scope, type, limit: pageSize }, { signal: ac.signal })
      .then(r => cur.current === key && setSt({ status: 'done', results: r.results, total: r.total, facets: r.facets || {} }),
        () => cur.current === key && !ac.signal.aborted && setSt(s => ({ ...s, status: 'error' }))), 300);
    return () => { clearTimeout(h); ac.abort(); };
  }, [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  const more = () => { const k = cur.current; setSt(s => ({ ...s, status: 'more' }));
    api.get('/api/public/search', { q: t, scope, type, offset: st.results.length, limit: 24 })
      .then(r => cur.current === k && setSt(s => ({ ...s, status: 'done', results: [...s.results, ...r.results], total: r.total })), () => cur.current === k && setSt(s => ({ ...s, status: 'done' }))); };
  return { ...st, more, retry: () => setTick(x => x + 1) };
}

/* matched words highlighted (punctuation-insensitive like the server: each search word marked where it appears) */
function Hl({ text, q }) {
  if (!text) return null;
  const words = q.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(w => w.length > 0).sort((a, b) => b.length - a.length);
  if (!words.length) return text;
  const re = new RegExp('(' + words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'giu');
  return text.split(re).map((p, i) => i % 2 ? <mark key={i}>{p}</mark> : <Fragment key={i}>{p}</Fragment>);
}

const recHref = rec => !rec ? '' : rec.kind === 'event' ? eventHref(rec) : compHref({ type: rec.kind, slug: rec.slug, appearance: { galleryUrl: rec.gallery_url } });
const fmtN = n => n?.toLocaleString?.('en-GB') ?? n;
function lines(r) {
  switch (r.type) {
    case 'event': return [r.title, ['Event', r.year, r.count ? `${fmtN(r.count)} photos` : ''].filter(Boolean).join(' · ')];
    case 'competition': return [r.title, [r.ctype === 'internal' ? 'Internal competition' : 'Open competition', r.year].filter(Boolean).join(' · ')];
    case 'photo': return [r.title || r.record?.name, [r.record?.name !== r.title ? r.record?.name : '', r.branch || r.department].filter(Boolean).join(' · ')];
    case 'artwork': return [r.name || r.title || 'Artwork', r.category || '', r.record?.name];
    case 'branch': return [r.title, [r.sub ? r.sub + ' Region' : '', `${fmtN(r.count)} photos`].filter(Boolean).join(' · ')];
    case 'department': return [r.title, `${fmtN(r.count)} photos`];
    default: return [r.title];
  }
}
const ICON = { event: 'event', competition: 'trophy', branch: 'branch', department: 'dept' };

/** The search panel (input outside): scope switch, filter chips, results, states. */
export function SearchPanel({ ctx, q, onQ, type, setType, res, wide, setWide, onPick, mobile, active }) {
  const c = wide ? WHOLE : ctx, filters = FILTERS[c.kind] || [];
  const shown = filters.filter(([k]) => res.facets[k] > 0);
  const t = q.trim();
  return <div className={'ss-panel' + (mobile ? ' m' : '')}>
    <div className="ss-scope">
      <span className="ss-in"><Icon name="search" className="" />Searching <b>{c.label}</b></span>
      {ctx.kind !== 'all' && <button type="button" className="ss-wide" aria-pressed={!!wide} onClick={() => setWide(!wide)}>
        {wide ? `Search ${ctx.label.toLowerCase()} only` : 'Search the entire website'}</button>}
    </div>
    {t.length >= 2 && shown.length > 0 && <div className="ss-chips" role="tablist" aria-label="Filter results">
      {[['', 'All'], ...shown].map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={(type || '') === k} className={(type || '') === k ? 'on' : ''}
        onClick={() => setType(k)}>{k === 'winners' && <Trophy />}{l}{k && <i>{fmtN(res.facets[k])}</i>}</button>)}</div>}
    <div className={'ss-bar' + (res.status === 'loading' || res.status === 'more' ? ' on' : '')} aria-hidden="true" />
    <div className="ss-body" aria-live="polite">
      {t.length < 2 ? <div className="ss-idle"><p>{HINT[c.kind]}</p>
          {recent().length > 0 && <><h4>Recent searches</h4><div className="ss-recent">{recent().map(x => <button key={x} type="button" onClick={() => onQ(x)}><Icon name="search" className="" />{x}</button>)}</div></>}</div>
        : res.status === 'error' ? <div className="ss-empty"><h4>Search is not available just now.</h4><button type="button" className="btn ghost sm" onClick={res.retry}>Try again</button></div>
        : res.status === 'done' && !res.results.length ? <div className="ss-empty"><h4>No matching results found.</h4><p>Try a different name, keyword or search category.</p>
            {ctx.kind !== 'all' && !wide && <button type="button" className="btn ghost sm" onClick={() => setWide(true)}>Search the entire website</button>}</div>
        : <ul className="ss-list" role="listbox" aria-label="Search results">{res.results.map((r, k) => { const [a, b, d] = lines(r);
            return <li key={r.type + (r.record?.id || '') + r.id} role="presentation"><button type="button" role="option" aria-selected={active === k} data-k={k}
              className={'ss-r t-' + r.type + (r.award ? ' win' : '') + (active === k ? ' act' : '')} onClick={() => onPick(r, k)}>
              <span className="ss-th">{r.thumb ? <img src={r.thumb} alt="" loading="lazy" decoding="async" /> : <Icon name={ICON[r.type] || 'album'} className="" />}
                {r.award && <em className="ss-badge"><Trophy />{r.award}</em>}</span>
              <span className="ss-tx"><b><Hl text={a} q={t} /></b>{b && <small><Hl text={b} q={t} /></small>}{d && <em>{d}</em>}</span></button></li>; })}</ul>}
      {res.results.length > 0 && res.results.length < res.total && <button type="button" className="ss-more" disabled={res.status === 'more'} onClick={res.more}>
        {res.status === 'more' ? 'Loading…' : `View all results (${fmtN(res.total)})`}</button>}
    </div>
  </div>;
}

/** Shared state + navigation for both layouts. */
export function useSearchController(onDone) {
  const { pathname } = useLocation(), navigate = useNavigate();
  const ctx = useMemo(() => searchContext(pathname), [pathname]);
  const [q, setQ] = useState(''), [type, setType] = useState(''), [wide, setWide] = useState(false), [viewer, setViewer] = useState(null);
  useEffect(() => { setType(''); setWide(false); }, [pathname]);
  const res = useSmartSearch(q, wide ? 'all' : ctx.scope, type);
  const go = to => { remember(q); onDone?.(); navigate(to); };
  const onPick = r => {
    if (r.type === 'event') go(eventHref(r));
    else if (r.type === 'competition') go(compHref({ type: r.ctype, slug: r.slug, appearance: { galleryUrl: r.gallery_url } }));
    else if (r.type === 'branch') { setSearch('gallery', { branch: r.id, dept: '', mode: 'branch', event: '', year: '' }); go('/gallery'); }
    else if (r.type === 'department') { setSearch('gallery', { dept: r.id, branch: '', mode: 'dept', event: '', year: '' }); go('/gallery'); }
    else { remember(q); const list = res.results.filter(x => x.type === 'photo' || x.type === 'artwork'); setViewer({ list, start: list.indexOf(r) }); }
  };
  const viewerEl = viewer && <Viewer start={viewer.start} eventLink title="Search results" onClose={() => setViewer(null)}
    list={viewer.list.map(r => ({ id: r.id, url: r.url, thumb: r.thumb, caption: r.title || '',
      info: { event: r.record?.name, eventHref: recHref(r.record), name: r.type === 'artwork' ? r.name || '' : '', sub: r.type === 'artwork' ? r.category || '' : [r.branch, r.department].filter(Boolean).join(' · '), award: r.award || '' } }))} />;
  return { ctx, q, setQ, type, setType, wide, setWide: w => { setWide(w); setType(''); }, res, onPick, viewerEl, remember: () => remember(q) };
}

/** Desktop header search with its dropdown. pageSearch: the page's own list filter (Enter also applies it there). */
export function HeaderSearch({ pageSearch }) {
  const box = useRef(null), input = useRef(null);
  const [open, setOpen] = useState(false), [act, setAct] = useState(-1);
  const S = useSearchController(() => { setOpen(false); input.current?.blur(); });
  useEffect(() => setAct(-1), [S.res.results]);
  useEffect(() => {
    if (!open) return;
    const out = e => { if (!box.current?.contains(e.target) && !e.target.closest?.('.viewer')) setOpen(false); };
    document.addEventListener('mousedown', out); return () => document.removeEventListener('mousedown', out);
  }, [open]);
  const keys = e => {
    const n = S.res.results.length;
    if (e.key === 'ArrowDown' && n) { e.preventDefault(); setOpen(true); setAct(a => (a + 1) % n); }
    else if (e.key === 'ArrowUp' && n) { e.preventDefault(); setAct(a => (a <= 0 ? n : a) - 1); }
    else if (e.key === 'Escape') { if (open) { e.preventDefault(); setOpen(false); } else S.setQ(''); }
    else if (e.key === 'Enter') { e.preventDefault(); if (act >= 0 && S.res.results[act]) S.onPick(S.res.results[act]); else if (pageSearch) { S.remember(); pageSearch.onSubmit(S.q); setOpen(false); } }
  };
  useEffect(() => { box.current?.querySelector(`.ss-r[data-k="${act}"]`)?.scrollIntoView({ block: 'nearest' }); }, [act]);
  return <div className={'search ss-host' + (open ? ' open' : '')} ref={box}>
    <input ref={input} type="search" value={S.q} placeholder={S.ctx.placeholder} aria-label="Search" autoComplete="off" role="combobox" aria-expanded={open} aria-controls="ss-drop"
      onFocus={() => setOpen(true)} onChange={e => { S.setQ(e.target.value); setOpen(true); }} onKeyDown={keys} />
    <button type="button" className="go" aria-label="Search" onClick={() => { setOpen(true); input.current?.focus(); }} />
    {open && <div className="ss-drop" id="ss-drop"><SearchPanel ctx={S.ctx} q={S.q} onQ={v => { S.setQ(v); input.current?.focus(); }} type={S.type} setType={S.setType}
      res={S.res} wide={S.wide} setWide={S.setWide} onPick={S.onPick} active={act} /></div>}
    {S.viewerEl}
  </div>;
}

/** Phones: full-height search sheet opened from the bottom navigation (the input stays at the top, above the keyboard). */
export function MobileSearch({ onClose }) {
  const S = useSearchController(null);
  return <>
    <Sheet title="Search" label="Search the website" cls="full ss-sheet" focus="#ssq" onClose={onClose}>
      {close => <>
        <label className="m-field ss-field"><Icon name="search" className="" />
          <input id="ssq" type="search" inputMode="search" enterKeyHint="search" autoComplete="off" placeholder={S.ctx.placeholder} aria-label={S.ctx.placeholder}
            value={S.q} onChange={e => S.setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); S.remember(); } }} />
          {S.q && <button type="button" className="m-clear" aria-label="Clear search text" onClick={() => S.setQ('')}><Icon name="x" className="" /></button>}</label>
        <SearchPanel mobile ctx={S.ctx} q={S.q} onQ={S.setQ} type={S.type} setType={S.setType} res={S.res} wide={S.wide} setWide={S.setWide}
          onPick={(r, k) => ['event', 'competition', 'branch', 'department'].includes(r.type) ? close(() => S.onPick(r, k)) : S.onPick(r, k)} />
      </>}
    </Sheet>
    {S.viewerEl}
  </>;
}
