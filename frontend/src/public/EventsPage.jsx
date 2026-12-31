import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { api } from '../services/api.js';
import { fmt, MONTHS } from '../utils/format.js';
import { eventModel, matchEvent } from './events.js';
import { FilterBar, SimplePanel } from './Filters.jsx';
import { Footer, Header, MobileSummary, PageHero } from './Layout.jsx';
import { useIsMobile } from '../hooks/useMedia.js';
import { useShell } from './PublicApp.jsx';
import { BranchPanel, DeptPanel, usePhotoMasterData } from './photoFilters.jsx';
import { useLoad } from './data.js';
import { eventHref } from './theme.js';
import { useSearchState } from './searchState.js';

/* Events: album directory. Featured / active events come from each event's listing settings (featured, priority, title, cover)
   and its submission window; past events are grouped by year and load 15 at a time. */
const EV_PAGE = 15;
const STAT = [['', 'All Events'], ['active', 'Active Events'], ['past', 'Past Events']];

export default function EventsPage() {
  const M = usePhotoMasterData();
  const { data: facets } = useLoad(() => api.get('/api/public/photos/facets'));
  const [F, setF] = useSearchState('events');           // { q, status, year, month, cat, branch, dept } — shared with the mobile search sheet
  const [active, setActive] = useState(null);
  const mobile = useIsMobile(), shell = useShell();
  const [shown, setShown] = useState(EV_PAGE);
  const [q, setQ] = useState(F.q || '');
  const V = useMemo(() => M ? eventModel(M.events) : [], [M]);
  const set = o => { setF({ ...F, ...o }); setActive(null); setShown(EV_PAGE); };
  useEffect(() => { const t = setTimeout(() => { if (q !== (F.q || '')) set({ q }); }, 180); return () => clearTimeout(t); }, [q]);   // eslint-disable-line react-hooks/exhaustive-deps

  const match = (v, o = {}) => matchEvent(v, { ...F, ...o }, facets, M);
  const count = o => V.filter(v => match(v, o)).length;
  const opts = useMemo(() => ({ years: [...new Set(V.map(v => v.year))].sort().reverse(), months: [...new Set(V.map(v => v.month))].sort(),
    cats: [...new Set(V.map(v => v.cat).filter(Boolean))].sort() }), [V]);

  const list = V.filter(v => match(v));
  const act = list.filter(v => v.active).sort((a, b) => b.featured - a.featured || a.priority - b.priority || b.e.startDate.localeCompare(a.e.startDate));
  const past = list.filter(v => !v.active).sort((a, b) => b.e.startDate.localeCompare(a.e.startDate) || a.title.localeCompare(b.title));
  const more = useRef(null);
  useEffect(() => {
    if (!more.current) return;
    const io = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) setShown(n => n + EV_PAGE); }, { rootMargin: '400px' });
    io.observe(more.current); return () => io.disconnect();
  }, [shown, past.length]);

  const showDept = M?.showDept !== false, showCat = M?.showCat !== false;
  const segs = [['year', 'Year', F.year || 'All years', !!F.year], ['month', 'Month', F.month ? MONTHS[+F.month - 1] : 'All months', !!F.month],
    ...(showCat ? [['cat', 'Category', F.cat || 'All categories', !!F.cat]] : []),
    ['branch', 'Branch', F.branch ? M?.branchById[F.branch]?.branch_name : 'All branches', !!F.branch],
    ...(showDept ? [['dept', 'Department', F.dept ? M?.departments.find(d => d.id === F.dept)?.name : 'All departments', !!F.dept]] : [])
  ].map(([key, label, value, on]) => ({ key, label, value, on }));
  const perBranch = () => Object.fromEntries(M.branches.map(b => [b.branch_id, count({ branch: b.branch_id })]));   // events with photos from each branch
  const perDept = () => Object.fromEntries(M.departments.map(x => [x.id, count({ dept: x.id })]));
  const panel = k => {
    const close = () => setActive(null);
    if (k === 'year') return <SimplePanel k="year" title="Choose a year" sub="Years with published events" options={opts.years} allLabel="All years" cols={4} count={v => count({ year: v })} value={F.year} onPick={v => set({ year: v })} onClose={close} />;
    if (k === 'month') return <SimplePanel k="month" title="Choose a month" sub="Months with published events" options={opts.months} label={v => MONTHS[+v - 1]} allLabel="All months" cols={4} count={v => count({ month: v })} value={F.month} onPick={v => set({ month: v })} onClose={close} />;
    if (k === 'cat') return <SimplePanel k="cat" title="Choose a category" sub="Event categories" options={opts.cats} allLabel="All categories" cols={3} count={v => count({ cat: v })} value={F.cat} onPick={v => set({ cat: v })} onClose={close} />;
    if (k === 'branch') return <BranchPanel M={M} counts={{ branches: perBranch(), all_branches: count({ branch: '' }) }} F={F} onPick={v => set({ branch: v })} onClose={close} />;
    return <DeptPanel M={M} counts={{ departments: perDept(), all_departments: count({ dept: '' }) }} F={F} onPick={v => set({ dept: v })} onClose={close} />;
  };
  const clearAll = () => { set({ q: '', status: '', year: '', month: '', cat: '', branch: '', dept: '' }); setQ(''); };

  const img = (v, cls, full) => v.cover ? <img className={cls} src={full ? v.cover : v.coverThumb} alt="" loading={full ? undefined : 'lazy'} decoding="async" onLoad={e => e.currentTarget.classList.add('in')} /> : null;
  const badges = (v, max = 3) => v.badges.slice(0, max).map(([t, k]) => <span key={k} className={'evp-badge ' + k}>{t}</span>);
  const head = (t, n) => <div className="evp-head"><h2>{t}</h2><span className="evp-n">{n} {n === 1 ? 'event' : 'events'}</span></div>;
  const feature = v => <Link className="evp-feat" to={eventHref(v.e)} aria-label={`${v.title} — view gallery`}><div className="evp-feat-img">{img(v, '', true)}</div>
    <div className="evp-feat-info"><div className="evp-badges">{badges(v)}</div><h3>{v.title}</h3>{v.desc && <p>{v.desc}</p>}
      <ul className="evp-stats"><li><Icon name="year" />{v.when}</li><li><Icon name="album" />{fmt(v.photos)} photographs</li>{v.branches ? <li><Icon name="branch" />{fmt(v.branches)} branches</li> : null}</ul>
      <span className="evp-btn">View Gallery<Icon name="arrow" /></span></div></Link>;
  const card = (v, isActive) => <Link key={v.key} className={'evp-card' + (isActive ? ' evp-mini' : '')} to={eventHref(v.e)}>
    <div className="evp-cover">{img(v, '')}<span className="evp-chip"><Icon name="album" />{fmt(v.photos)}</span></div>
    <div className="evp-body">{isActive && <div className="evp-badges">{badges(v, 2)}</div>}<span className="evp-date">{isActive ? v.when : v.monthLabel}</span><h3>{v.title}</h3>
      {!isActive && v.desc && <p>{v.desc}</p>}<span className="evp-go">View Gallery<Icon name="arrow" /></span></div></Link>;
  const pastShown = past.slice(0, shown), grid = vs => <div className="evp-grid">{vs.map(v => card(v))}</div>;

  return <>
    <Header active="Events" search={{ value: q, onChange: setQ, onSubmit: v => set({ q: v }), placeholder: 'Search events, branches, departments…' }} />
    <PageHero cls="hero-tight evp-hero" eyebrow="Explore our moments" hi="Our" post=" Event Galleries" sub="Discover memorable celebrations, achievements and experiences across Sri Lanka." />
    <main className="wrap wide overlap evp">
      {M && !V.length ? <NoEvents /> : <>
      {M && <FilterBar hostId="evf" className="gf-wrap evp-filters" label="Event filters" segments={segs} active={active} setActive={setActive} panel={panel}
        onClear={k => set({ [k]: '' })} end={() => null}
        lead={<div className="evp-status" role="radiogroup" aria-label="Event status">{STAT.map(([k, l]) =>
          <button key={k} role="radio" aria-checked={(F.status || '') === k} className={(F.status || '') === k ? 'on' : ''} onClick={() => set({ status: k })}>{l}</button>)}</div>} />}
      {mobile && <MobileSummary tags={[F.q && ['q', `“${F.q}”`], F.year && ['year', F.year], F.month && ['month', MONTHS[+F.month - 1]], F.cat && ['cat', F.cat]].filter(Boolean)}
        onRemove={k => { set({ [k]: '' }); if (k === 'q') setQ(''); }} onFilter={() => shell.openSearch('events')} />}
      <div id="evr">
        {M && !list.length ? <div className="gf-empty evp-empty"><Icon name="album" /><h3>No matching events found.</h3><p>Try changing your selected year, category or branch.</p>
          <button className="btn ghost" onClick={clearAll}>Clear filters</button></div> : <>
          {act.length > 0 && <section className="evp-sec">{head('Featured & Active Events', act.length)}
            <div className={'evp-feat-row' + (act.length > 1 ? '' : ' solo') + (act.length > 2 ? ' many' : '')}>{feature(act[0])}
              {act.length > 1 && <div className="evp-side">{act.slice(1).map(v => card(v, true))}</div>}</div></section>}
          {past.length > 0 && <section className="evp-sec">{head('Explore Past Events', past.length)}
            {F.year ? grid(pastShown) : [...new Set(pastShown.map(v => v.year))].map(y => <Fragment key={y}><div className="evp-year"><h3>{y}</h3></div>{grid(pastShown.filter(v => v.year === y))}</Fragment>)}
            {past.length > pastShown.length && <div className="evp-more" ref={more}><span className="evp-skel" /><span className="evp-skel" /><span className="evp-skel" /></div>}</section>}
        </>}
      </div></>}
    </main>
    <Footer />
  </>;
}

/* No published events at all (the normal listing returns by itself as soon as one is published): a welcoming empty state */
function NoEvents() {
  return <section className="evp-none" aria-labelledby="evp-none-h">
    <svg className="evp-none-art" viewBox="0 0 160 140" aria-hidden="true">
      <defs><linearGradient id="evnA" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="#00A5B5" /><stop offset="1" stopColor="#146C91" /></linearGradient></defs>
      <circle cx="80" cy="72" r="62" fill="#E6F6F9" />
      <rect x="34" y="34" width="92" height="80" rx="14" fill="#fff" stroke="#BFE3EC" strokeWidth="2" />
      <path d="M34 48a14 14 0 0 1 14-14h64a14 14 0 0 1 14 14v8H34z" fill="url(#evnA)" />
      <rect x="52" y="24" width="8" height="20" rx="4" fill="#084C61" /><rect x="100" y="24" width="8" height="20" rx="4" fill="#084C61" />
      {[0, 1, 2, 3].flatMap(c => [0, 1, 2].map(r => <rect key={c * 3 + r} x={46 + c * 18} y={66 + r * 14} width="12" height="8" rx="2.5" fill={c === 2 && r === 1 ? "#EF4056" : "#D4EEF3"} />))}
      <circle cx="122" cy="104" r="17" fill="#fff" stroke="#00A5B5" strokeWidth="2.5" /><circle cx="122" cy="104" r="7" fill="none" stroke="#146C91" strokeWidth="2.5" />
      <rect x="114" y="84" width="10" height="5" rx="2" fill="#146C91" />
    </svg>
    <h2 id="evp-none-h">More Moments Are Coming</h2>
    <p>Exciting events, memorable celebrations and new experiences are on the way. Stay tuned to discover what’s next at SLIC General.</p>
    <div className="evp-none-go"><Link className="btn primary" to="/gallery"><Icon name="album" />Explore Gallery</Link><Link className="btn ghost" to="/">Back to Home</Link></div>
  </section>;
}
