import { useCallback, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import MasonryGallery, { GallerySkeleton } from '../components/MasonryGallery.jsx';
import { fmt, newSeed } from '../utils/format.js';
import { ClearAll, FilterBar, SORTS, SortPanel } from './Filters.jsx';
import { Empty, Footer, Header, PageHero } from './Layout.jsx';
import { BranchPanel, DeptPanel, photoLoader, useCounts, usePhotoMasterData } from './photoFilters.jsx';
import { THEMES } from './theme.js';
import { eventHeading } from './data.js';
import Icon from '../components/Icon.jsx';
import { useIsMobile } from '../hooks/useMedia.js';
import Sheet from './Sheet.jsx';

/* /event/<slug>: one event's published photographs. A fresh shuffle seed per visit; tabs and filters keep that order. */
export default function EventGalleryPage() {
  const { slug } = useParams();
  const M = usePhotoMasterData();
  const e = M?.events.find(x => x.slug === slug || x.key === slug);
  return M ? e ? <Gallery key={e.key} e={e} M={M} />
    : <><Header active="Events" /><main className="wrap" style={{ padding: '60px 0' }}><Empty icon={null} title="Event not found" text="This gallery is not published." /></main><Footer /></>
    : <><Header active="Events" /><section className="page-hero hero-sk" aria-busy="true"><span className="ig-skel" /><span className="ig-skel" /><span className="ig-skel" /></section>
      <main className="wrap wide overlap eg-main"><GallerySkeleton /></main><Footer /></>;
}

function Gallery({ e, M }) {
  const [seed] = useState(newSeed);
  const [F, setF] = useState({ tab: 'all', branch: '', dept: '', sort: 'featured' });
  const [active, setActive] = useState(null);
  const [total, setTotal] = useState(null);
  const mobile = useIsMobile(), [sheet, setSheet] = useState(false);
  const A = e.album, th = A || THEMES.navy;
  const tabs = [['all', 'All photographs'], ...(e.hasFeatured ? [['featured', 'Featured']] : []), ...e.photoCategories.map(c => ['cat:' + c, c])];
  const meta = [e.dateLabel || (e.date ? e.date.charAt(0) + e.date.slice(1).toLowerCase() : e.year), e.venue, e.photoCount ? `${fmt(e.photoCount)} photographs` : ''].filter(Boolean);
  const q = { event: e.key, branch: F.branch, department: F.dept, featured: F.tab === 'featured' || undefined, categoryName: F.tab.startsWith('cat:') ? F.tab.slice(4) : '' };
  const counts = useCounts(q);
  const set = o => { setF(f => ({ ...f, ...o })); setActive(null); };
  const load = useMemo(() => photoLoader({ ...q, sort: F.sort, seed }, M, false), [JSON.stringify(q), F.sort, seed]);   // eslint-disable-line react-hooks/exhaustive-deps
  const onTotal = useCallback(n => setTotal(n), []);
  const showDept = M.showDept;

  const segments = [
    { key: 'branch', label: 'Branch', value: F.branch ? M.branchById[F.branch]?.branch_name : 'All branches', on: !!F.branch },
    ...(showDept ? [{ key: 'dept', label: 'Department', value: F.dept ? M.departments.find(d => d.id === F.dept)?.name : 'All departments', on: !!F.dept }] : []),
    { key: 'sort', label: 'Sort', value: SORTS.find(s => s[0] === F.sort)[1], on: F.sort !== 'featured' }
  ];
  const panel = k => k === 'branch' ? <BranchPanel M={M} counts={counts} F={F} onPick={v => set({ branch: v })} onClose={() => setActive(null)} />
    : k === 'dept' ? <DeptPanel M={M} counts={counts} F={F} onPick={v => set({ dept: v })} onClose={() => setActive(null)} />
    : <SortPanel value={F.sort} onPick={v => set({ sort: v })} />;
  const bar = <FilterBar hostId="egf" className="gf-wrap eg-filters" label="Event gallery filters" segments={segments} active={active} setActive={setActive} panel={panel}
    onClear={k => set({ [k]: k === 'sort' ? 'featured' : '' })} end={anyOn => anyOn ? <ClearAll onClick={() => set({ branch: '', dept: '', sort: 'featured' })} /> : null} />;
  const chips = segments.filter(s => s.on && s.key !== 'sort');
  const countText = total == null ? '' : `${fmt(total)} photograph${total === 1 ? '' : 's'}`;

  return <>
    <Header active="Events" />
    <PageHero back={['/events', 'All events']} {...(h => ({ docTitle: true, banner: h.banner, hideText: h.hideText, eyebrow: h.eyebrow, pre: h.pre, hi: h.hi, post: h.post, sub: h.slogan }))(eventHeading(e))} meta={meta}
      bg={th.bg} eye={th.eye} title={th.title} hiC={th.hiC} subC={th.sub} />
    <main className="wrap wide overlap eg-main" style={{ paddingBottom: 40 }}>
      {!sheet && bar}
      <div className="eg-tabs"><div className="tabs">{tabs.map(([k, t]) => <button key={k} className={k === F.tab ? 'on' : ''} onClick={() => set({ tab: k })}>{t}</button>)}</div>
        <span id="egCount">{countText}</span>
        {mobile && <button className={'m-gfilter' + (chips.length ? ' on' : '')} aria-haspopup="dialog" aria-label={chips.length ? `Filters (${chips.length} applied)` : 'Search and filter photographs'}
          onClick={() => setSheet(true)}><Icon name="filter" className="" /><span>Filter</span><i className="m-dot" aria-hidden="true" /></button>}</div>
      {mobile && chips.length > 0 && <div className="m-summary m-gsum"><div className="m-chips">{chips.map(c => <span key={c.key} className="m-tag">{c.value}
        <button aria-label={'Remove ' + c.value} onClick={() => set({ [c.key]: '' })}><Icon name="x" className="" /></button></span>)}</div></div>}
      <div id="eg"><MasonryGallery load={load} reloadKey={load} title={e.name} onTotal={onTotal}
        empty={<div className="gf-empty"><h3>No photographs here yet</h3><p>{F.branch || F.dept || F.tab !== 'all' ? 'Try another branch, department or tab.' : 'Photographs for this event will appear once they are published.'}</p></div>} /></div>
    </main>
    <Footer />
    {sheet && <Sheet title="Filter photographs" label="Filter event photographs" cls="m-tall" bodyCls="m-esheet" onClose={() => setSheet(false)}
      extra={() => <button className="m-link" onClick={() => set({ branch: '', dept: '', sort: 'featured' })}>Clear All</button>}
      foot={close => <button className="m-primary" onClick={() => close()}>Show {countText || 'photographs'}<Icon name="arrow" className="" /></button>}>{bar}</Sheet>}
  </>;
}
