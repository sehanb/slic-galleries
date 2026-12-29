import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import MasonryGallery from '../components/MasonryGallery.jsx';
import BranchMap from '../components/BranchMap.jsx';
import { GallerySkeleton, SkeletonRows } from '../components/Loading.jsx';
import { useIsMobile } from '../hooks/useMedia.js';
import { fmt, newSeed } from '../utils/format.js';
import { FilterBar, SORTS, SortPanel } from './Filters.jsx';
import { Footer, Header, PageHero, useBodyClass } from './Layout.jsx';
import { BranchPanel, EventPanel, eventLabel, photoLoader, pickEvent, useCounts, usePhotoMasterData } from './photoFilters.jsx';
import { useSearchState } from './searchState.js';
import Sheet from './Sheet.jsx';
import { THEMES } from './theme.js';

/* /gallery — "Discover Our Moments": explore published photographs by Branch (directory + Sri Lanka map) or Department,
   for one event / year or all of them. A fresh shuffle per visit; selections keep that order. On phones the side panel
   and the sort control open in the Search & Filter sheet. */
const HERO = { cls: 'hero-tight g2-hero', eyebrow: 'One island · countless memories', hi: 'Discover', post: ' Our Moments',
  sub: 'Explore the people, places and celebrations that connect us.',
  bg: 'linear-gradient(180deg,rgba(255,255,255,0) 58%,#FFFFFF 100%),linear-gradient(110deg,#D9F1FA 0%,#E8F6FC 45%,#F7FAFC 80%,#FFF0F2 100%)',
  eye: THEMES.base.eye, title: THEMES.base.title, hiC: THEMES.base.hiC, subC: THEMES.base.sub };

export default function GalleryPage({ openSearch }) {
  useBodyClass('is-g2');
  const M = usePhotoMasterData();
  const [X, setX] = useSearchState('gallery');
  const [seed] = useState(newSeed);
  const [active, setActive] = useState(null);
  const [dq, setDq] = useState('');
  const mobile = useIsMobile(), [sheet, setSheet] = useState(false);
  const panelRef = useRef(null), heroRef = useRef(null);
  const showDept = M?.showDept !== false, mode = showDept ? X.mode : 'branch';
  const branch = mode === 'branch' ? X.branch : '', dept = mode === 'dept' ? X.dept : '';
  const set = o => { setX(o); setActive(null); };

  const q = { event: X.event, year: X.event ? '' : X.year, branch, department: dept };
  const counts = useCounts(q);
  const branchCounts = useCounts({ ...q, branch: '', department: '' });       // the map and directory: per branch, department ignored
  const load = useMemo(() => M && photoLoader({ ...q, sort: X.sort, seed }, M, true), [M, JSON.stringify(q), X.sort, seed]);   // eslint-disable-line react-hooks/exhaustive-deps

  // desktop: the side panel fills the screen below the hero
  useLayoutEffect(() => {
    const size = () => { if (innerWidth <= 900 || !panelRef.current) return;
      const top = panelRef.current.parentElement.getBoundingClientRect().top + scrollY;
      panelRef.current.style.setProperty('--xp-panel-height', Math.max(185, innerHeight - top - 12) + 'px'); };
    const ro = new ResizeObserver(size); if (heroRef.current) ro.observe(heroRef.current);
    addEventListener('resize', size); size();
    return () => { ro.disconnect(); removeEventListener('resize', size); };
  }, [M, sheet]);

  const selectBranch = useCallback(id => set({ branch: id || '' }), []);   // eslint-disable-line react-hooks/exhaustive-deps

  if (!M) return <><Header active="Gallery" /><PageHero {...HERO} /><div className="wrap wide overlap xp g2" aria-busy="true"><aside className="xp-panel g2-panel"><SkeletonRows n={7} /></aside>
    <section className="xp-main"><div className="xp-head g2-toolbar"><div className="xp-info"><span className="sk sk-shim" style={{ width: 200, height: 26 }} /></div></div><GallerySkeleton n={10} /></section></div><Footer /></>;

  const n = counts?.total ?? 0, ph = `${fmt(n)} photograph${n === 1 ? '' : 's'}`;
  const sel = X.event && M.events.find(e => e.key === X.event);
  const ev = sel ? `${sel.name}${sel.year && !sel.name.includes(sel.year) ? ' ' + sel.year : ''}` : X.year ? `All events in ${X.year}` : '';
  const b = branch && M.branchById[branch];
  const evs = M.events.filter(e => (!X.event || e.key === X.event) && (!X.year || String(e.year) === X.year) && e.photoCount).length;
  const title = mode === 'branch' ? (b ? (/office/i.test(b.branch_name) ? b.branch_name : b.branch_name + ' Branch') : 'All Branches') : (dept ? M.departments.find(d => d.id === dept)?.name : 'All Departments');
  const sub = mode === 'branch' ? (b ? [`${b.region_name || b.branch_name} Region`, ph, ev].filter(Boolean).join(' · ') : `${ph} · ${ev || 'All events'}`)
    : `${ph} · ${X.event ? ev : `Across ${evs} event${evs === 1 ? '' : 's'}${X.year ? ' in ' + X.year : ''}`}`;

  const eventBar = <FilterBar hostId="xf" className="gf-wrap xp-event g2-event" segments={[{ key: 'event', label: 'Event & Year', value: eventLabel(M, X), on: !!(X.event || X.year) }]}
    panels={['event', 'branch']} active={active} setActive={setActive} onClear={() => set({ event: '', year: '' })}
    panel={k => k === 'event' ? <EventPanel M={M} counts={counts} F={X} explorer onPick={id => set(pickEvent(M, id))} onClose={() => setActive(null)} />
      : <BranchPanel M={M} counts={branchCounts} F={{ branch }} explorer onPick={id => set({ branch: id })} onClose={() => setActive(null)} />} />;
  const sortBar = <FilterBar hostId="xs" className="gf-wrap xp-sort" segments={[{ key: 'sort', label: 'Sort', value: SORTS.find(s => s[0] === X.sort)[1], on: X.sort !== 'featured' }]}
    active={active} setActive={setActive} onClear={() => set({ sort: 'featured' })} panel={() => <SortPanel value={X.sort} onPick={v => set({ sort: v })} />} />;
  const depts = [{ id: '', label: 'All Departments', c: counts?.all_departments || 0 }, ...M.departments.map(d => ({ id: d.id, label: d.name, c: counts?.departments?.[d.id] || 0 }))]
    .filter(r => !dq.trim() || r.label.toLowerCase().includes(dq.trim().toLowerCase()));

  const panel = <aside className="xp-panel g2-panel" aria-label="Choose what to explore" ref={panelRef}>
    {showDept && <div className="g2-sec"><span className="g2-label" id="g2-by">Explore by</span>
      <div className="xp-toggle g2-toggle" role="tablist" aria-labelledby="g2-by">
        {[['branch', 'pin', 'Branch'], ['dept', 'dept', 'Department']].map(([k, ic, l]) => <button key={k} role="tab" className={mode === k ? 'on' : ''} aria-selected={mode === k}
          onClick={() => mode !== k && set({ mode: k })}><Icon name={ic} width={1.6} />{l}</button>)}</div></div>}
    {eventBar}
    <section className="xp-branch" hidden={mode !== 'branch'}>
      <div className="xp-directory g2-row">
        <button type="button" className="xp-directory-button" aria-haspopup="dialog" aria-expanded={active === 'branch'}
          onClick={e => { e.stopPropagation(); setActive(active === 'branch' ? null : 'branch'); }}>
          <Icon name="pin" width={1.6} /><span id="xBranchLabel">{b ? b.branch_name : `All ${M.totalBranches} branches`}</span><Icon name="arrow" className="ic g2-arrow" width={1.6} /></button>
        <button type="button" className="xp-directory-clear" aria-label="Clear branch selection" hidden={!branch} onClick={() => selectBranch('')}><Icon name="x" width={1.6} /></button>
      </div>
      <details className="xp-mapbox" open={!mobile || undefined}><summary>Choose on the map</summary>
        <BranchMap branches={M.branches} counts={branchCounts?.branches} selected={branch} onSelect={selectBranch} /></details>
    </section>
    <section className="xp-dept" hidden={mode !== 'dept'}>
      <div className="xp-search g2-search"><label className="fp-search"><Icon name="search" width={1.6} /><input id="xdq" placeholder="Search departments" autoComplete="off" aria-label="Search departments" value={dq} onChange={e => setDq(e.target.value)} />
        <button className="fp-clear-q" aria-label="Clear search" hidden={!dq} onClick={() => setDq('')}><Icon name="x" width={1.6} /></button></label></div>
      <div className="xp-dirlist g2-dirlist" id="xdl" role="listbox" aria-label="Departments">
        {depts.length ? depts.map(r => <button key={r.id} className={'fp-item ' + (r.id === dept ? 'on' : '')} disabled={!r.c && !!r.id} role="option" aria-selected={r.id === dept} onClick={() => set({ dept: r.id })}>
          <Icon name="dept" className="ic fp-ic" /><span className="fp-name">{r.label}</span><b className="fp-count">{r.c ? fmt(r.c) : '—'}</b>{r.id === dept && <Icon name="check" className="ic fp-check" />}</button>)
          : <p className="fp-empty">No department matches.</p>}</div>
    </section>
  </aside>;

  const chips = [X.event ? ['event', M.events.find(e => e.key === X.event)?.name] : X.year ? ['event', 'All events · ' + X.year] : null,
    branch ? ['branch', b.branch_name] : null, dept ? ['dept', M.departments.find(d => d.id === dept)?.name] : null].filter(Boolean);
  return <>
    <Header active="Gallery" />
    <div ref={heroRef}><PageHero {...HERO} /></div>
    <div className="wrap wide overlap xp g2">
      {!sheet && panel}
      <section className="xp-main">
        <div className="xp-head g2-toolbar"><div className="xp-info"><h2 id="xTitle">{title}</h2><p id="xSub">{sub}</p></div>{!sheet && sortBar}
          {mobile && <button className={'m-gfilter' + (chips.length ? ' on' : '')} aria-haspopup="dialog" aria-label={chips.length ? `Filters (${chips.length} applied)` : 'Search and filter photographs'}
            onClick={() => setSheet(true)}><Icon name="filter" className="" /><span>Filter</span><i className="m-dot" aria-hidden="true" /></button>}</div>
        {mobile && chips.length > 0 && <div className="m-summary m-gsum"><div className="m-chips">{chips.map(([k, t]) => <span key={k} className="m-tag">{t}
          <button aria-label={'Remove ' + t} onClick={() => set(k === 'event' ? { event: '', year: '' } : { [k]: '' })}><Icon name="x" className="" /></button></span>)}</div></div>}
        <div id="xg">{load && <MasonryGallery load={load} reloadKey={load} title={() => title} showEvent
          empty={<div className="gf-empty"><Icon name="album" /><h3>No photographs here yet</h3><p>Try another event, branch or department.</p></div>} />}</div>
      </section>
    </div>
    <Footer />
    {sheet && <Sheet title="Search & Filter" label="Search and filter photographs" cls="m-tall" bodyCls="m-gsheet" onClose={() => setSheet(false)}
      extra={close => <button className="m-link" onClick={() => close(() => set({ event: '', year: '', branch: '', dept: '', mode: 'branch' }))}>Clear All</button>}
      foot={close => <button className="m-primary" onClick={() => close(() => scrollTo({ top: document.querySelector('.g2').offsetTop - 8, behavior: 'smooth' }))}>
        {n ? `Show ${fmt(n)} photograph${n === 1 ? '' : 's'}` : 'No photographs match'}<Icon name="arrow" className="" /></button>}>
      {close => <><div className="g2 m-g2">{panel}<div className="m-sec m-gsort"><h3>Sort</h3>{sortBar}</div></div>
        <button className="m-more" onClick={() => close(() => openSearch?.('all'))}><Icon name="search" className="" />Search events, competitions and more</button></>}
    </Sheet>}
  </>;
}
