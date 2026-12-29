import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { Collage, useSlider } from '../components/Collage.jsx';
import Icon from '../components/Icon.jsx';
import MasonryGallery from '../components/MasonryGallery.jsx';
import Viewer from '../components/Viewer.jsx';
import { useMedia } from '../hooks/useMedia.js';
import { api } from '../services/api.js';
import { hiStyle, MONTHS, newSeed } from '../utils/format.js';
import { FilterBar, SimplePanel } from './Filters.jsx';
import { Empty, Footer, Header, MobileSummary, PageHero, useBodyClass } from './Layout.jsx';
import { useIsMobile } from '../hooks/useMedia.js';
import { useShell } from './PublicApp.jsx';
import { loadCompetitions, loadContent, loadEvents, resolveSlide, useLoad } from './data.js';
import { useSearchState } from './searchState.js';
import { COMP_TYPES, compHref } from './theme.js';

/* Competitions (public showcase only — no entry, judging or deadline status):
     /open-competitions, /internal-competitions          full-screen featured slider + latest competitions
     /open-competitions/all, /internal-competitions/all  directory (year · month · category, header search)
     /open-competition/<slug>, /internal-competition/<slug>   one competition: winners wall or all entries */
const compMeta = c => (c.stats || []).map(([n, l]) => `${n} ${l}`).join(' · ');
const allHref = type => COMP_TYPES[type].route + '/all';

const Cover = ({ c, type, full, hiEm }) => c.cover
  ? <img src={full ? c.cover : c.coverThumb} alt={c.title} loading="lazy" decoding="async" onLoad={e => e.currentTarget.classList.add('in')} />
  : <span className="cp-nocover" style={{ background: (c.theme || COMP_TYPES[type].theme).bg }}>
      <em style={hiEm ? hiStyle((c.theme || COMP_TYPES[type].theme).hiC) : undefined}>{hiEm ? (c.display || {}).hi || c.short || c.title : c.short || c.title}</em></span>;

/* ---------------- landing ---------------- */
export function CompLanding({ type }) {
  useBodyClass('is-home', 'is-cp-landing');
  const T = COMP_TYPES[type];
  const page = type === 'open' ? 'OPEN_COMPETITIONS' : 'INTERNAL_COMPETITIONS';
  const { data } = useLoad(() => Promise.all([loadContent(page), loadEvents(), loadCompetitions()]), [type]);
  const FEAT = useMemo(() => data ? data[0].slides.map(s => resolveSlide(s, data[1], data[2])).filter(Boolean).map(s => ({ ...s.rec, slide: s })) : [], [data]);
  const slides = useMemo(() => FEAT.map(c => c.slide), [FEAT]);
  const S = useSlider(slides, { interval: T.interval });
  const navigate = useNavigate();
  const c = S.shown != null ? FEAT[S.shown] : null, t = c ? { ...T.theme, ...(c.theme || {}) } : T.theme, d = c?.display || {};
  const latest = data ? data[2].filter(x => x.type === type) : [];

  return <>
    <Header active="Competitions" />
    <div className={`home-screen cp-landing cp-${type}`}>
      <section className="band home-band cp-band" id="cpBand" style={{ background: t.bg }}>
        <Link className="cp-kicker" to={allHref(type)} style={{ color: t.title }}>{T.label}</Link>
        <Link className="cp-explore" to={allHref(type)} style={{ color: t.title }}>Explore all competitions <span aria-hidden="true">→</span></Link>
        {c ? <><div className="eyebrow" style={{ color: t.eye }}>{d.eyebrow || ''}</div>
            <h1 style={{ color: t.title }}>{d.pre || ''}<em style={{ fontStyle: 'italic', ...hiStyle(t.hiC) }}>{d.hi || c.title}</em>{d.post || ''}</h1>
            <p style={{ color: t.sub }}>{d.sub || c.description || ''}</p></>
          : data && !FEAT.length ? <><div className="eyebrow" style={{ color: t.eye }}>{T.desc}</div>
            <h1 style={{ color: t.title }}><em style={{ fontStyle: 'italic', ...hiStyle(t.hiC) }}>{T.hi}</em> Competitions</h1><p /></>
          : <><div className="eyebrow" /><h1 /><p /></>}
      </section>
      {!data || FEAT.length ? <>
        <section className="stage cp-stage" aria-roledescription="carousel" aria-label={'Featured ' + T.label}><div className="stage-frame">
          <Collage slide={c?.slide} fade={S.fade} className={`${c?.presentation === 'artwork' ? 'cp-art' : ''} n${c?.slide.photos.length || 0}`}
            onPhoto={() => c && navigate(compHref(c))} onTouch={dx => S.show(S.i + dx)} />
          <div className={'loader' + (S.loading ? '' : ' hidden')}><span>Loading photographs</span></div></div>
          <button className="arrow prev" aria-label="Previous competition" onClick={() => S.show(S.i - 1)}>‹</button>
          <button className="arrow next" aria-label="Next competition" onClick={() => S.show(S.i + 1)}>›</button></section>
        <div className="home-bar cp-bar"><div className="bar-left">
          <div className="ev-nav">{FEAT.map((x, k) => <Fragment key={x.id}>{k > 0 && <span className="dia" />}
            <button className={k === S.shown ? 'on' : ''} aria-current={k === S.shown} onClick={() => S.show(k)}>{x.short || x.title}</button></Fragment>)}</div>
          <span className="cp-sep" /><div className="dots">{FEAT.map((_, k) => <span key={k} className={k === S.shown ? 'on' : ''} />)}</div>
          <button className="play" aria-label={S.playing ? 'Pause slideshow' : 'Play slideshow'} onClick={() => S.setPlaying(!S.playing)}>{S.playing ? '❚❚' : '▶'}</button></div>
          <div className="cp-actions"><Link className="cp-all" to={allHref(type)}>Explore All Competitions</Link>
            <Link className="btn" to={c ? compHref(c) : '#'} style={{ background: t.btnBg, color: t.btnFg }}>View Competition Gallery <span>→</span></Link></div></div>
      </> : <section className="cp-none"><p>Featured {T.label.toLowerCase()} will appear here once they are published.</p>
        <Link className="btn" to={allHref(type)} style={{ background: T.theme.btnBg }}>Explore All Competitions</Link></section>}
    </div>
    <Latest type={type} list={latest} />
    <Footer />
  </>;
}

/** Latest Competitions: the newest three of this type (latestOrder overrides the date order). */
function Latest({ type, list }) {
  const L = list.slice().sort((a, b) => (a.latestOrder ?? 1e9) - (b.latestOrder ?? 1e9) || (b.date || '').localeCompare(a.date || '')).slice(0, 3);
  if (!L.length) return null;
  const [m, ...rest] = L;
  return <main className={`wrap wide evp cpl cp-${type}`}><section className="evp-sec"><div className="evp-head"><h2>Latest Competitions</h2>
    <Link className="cpl-all" to={allHref(type)}>View All Competitions<Icon name="arrow" /></Link></div>
    <div className={`cpl-grid n${L.length}`}>
      <Link className="evp-feat cpl-main" to={compHref(m)} aria-label={`${m.title}: view competition`}><div className="evp-feat-img"><Cover c={m} type={type} full /></div>
        <div className="evp-feat-info"><span className="evp-date">{m.dateLabel || m.year}</span><h3>{m.title}</h3>{(m.display.sub || m.description) && <p>{m.display.sub || m.description}</p>}
          {compMeta(m) && <ul className="evp-stats"><li><Icon name="album" />{compMeta(m)}</li></ul>}<span className="evp-btn">View Competition<Icon name="arrow" /></span></div></Link>
      {rest.map(c => <Link key={c.id} className="evp-card cpl-card" to={compHref(c)}><div className="evp-cover"><Cover c={c} type={type} /></div>
        <div className="evp-body"><span className="evp-date">{c.dateLabel || c.year}</span><h3>{c.title}</h3>{compMeta(c) && <p className="cp-meta">{compMeta(c)}</p>}
          <span className="evp-go">View Competition<Icon name="arrow" /></span></div></Link>)}
    </div></section></main>;
}

/* ---------------- directory ---------------- */
export function CompDirectory({ type }) {
  const T = COMP_TYPES[type];
  const { data: all } = useLoad(loadCompetitions);
  const [F0, setF] = useSearchState('competitions');
  const F = F0.type === type ? F0 : { type, q: '', year: '', month: '', cat: '' };
  const [active, setActive] = useState(null), [q, setQ] = useState(F.q);
  const mobile = useIsMobile(), shell = useShell();
  const set = o => { setF({ ...F, ...o }); setActive(null); };
  useEffect(() => { const t = setTimeout(() => q !== F.q && set({ q }), 180); return () => clearTimeout(t); }, [q]);   // eslint-disable-line react-hooks/exhaustive-deps
  const LIST = (all || []).filter(c => c.type === type), month = c => (c.date || '').slice(5, 7);
  const match = (c, o = {}) => { const f = { ...F, ...o }, qq = (f.q || '').trim().toLowerCase();
    return (!f.year || String(c.year) === f.year) && (!f.month || month(c) === f.month) && (!f.cat || c.category === f.cat)
      && (!qq || [c.title, c.short, c.description, c.category, c.year, c.dateLabel, ...(c.categories || []).map(x => x.name)].join(' ').toLowerCase().includes(qq)); };
  const count = o => LIST.filter(c => match(c, o)).length;
  const opts = { years: [...new Set(LIST.map(c => String(c.year)))].sort().reverse(), months: [...new Set(LIST.map(month).filter(Boolean))].sort(), cats: [...new Set(LIST.map(c => c.category).filter(Boolean))].sort() };
  const segs = [['year', 'Year', F.year || 'All years', !!F.year], ['month', 'Month', F.month ? MONTHS[+F.month - 1] : 'All months', !!F.month],
    ...(opts.cats.length > 1 ? [['cat', 'Category', F.cat || 'All categories', !!F.cat]] : [])].map(([key, label, value, on]) => ({ key, label, value, on }));
  const close = () => setActive(null);
  const panel = k => k === 'year' ? <SimplePanel k="year" title="Choose a year" sub="Years with published events" options={opts.years} allLabel="All years" cols={4} count={v => count({ year: v })} value={F.year} onPick={v => set({ year: v })} onClose={close} />
    : k === 'month' ? <SimplePanel k="month" title="Choose a month" sub="Months with published events" options={opts.months} label={v => MONTHS[+v - 1]} allLabel="All months" cols={4} count={v => count({ month: v })} value={F.month} onPick={v => set({ month: v })} onClose={close} />
    : <SimplePanel k="cat" title="Choose a category" sub="Event categories" options={opts.cats} allLabel="All categories" cols={3} count={v => count({ cat: v })} value={F.cat} onPick={v => set({ cat: v })} onClose={close} />;
  const L = LIST.filter(c => match(c)).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const clear = () => { setQ(''); set({ q: '', year: '', month: '', cat: '' }); };
  return <>
    <Header active="Competitions" search={{ value: q, onChange: setQ, onSubmit: v => set({ q: v }), placeholder: 'Search competitions…' }} />
    <PageHero cls="hero-tight cp-dir-hero" back={[T.route, 'Featured showcase']} eyebrow={T.label} pre="Explore " hi={T.hi} post=" Competitions" sub={T.desc}
      bg={`linear-gradient(180deg,rgba(255,255,255,0) 60%,#fff 100%),${T.theme.bg}`} eye={T.theme.eye} title={T.theme.title} hiC={T.theme.hiC} subC={T.theme.sub} />
    <main className={`wrap wide overlap evp cpp cp-${type}`}>
      {all && <FilterBar hostId="cpf" className="gf-wrap evp-filters" label="Competition filters" segments={segs} active={active} setActive={setActive} panel={panel} onClear={k => set({ [k]: '' })} end={() => null} />}
      {mobile && <MobileSummary tags={[F.q && ['q', `“${F.q}”`], F.year && ['year', F.year], F.cat && ['cat', F.cat]].filter(Boolean)}
        onRemove={k => { set({ [k]: '' }); if (k === 'q') setQ(''); }} onFilter={() => shell.openSearch('competitions')} />}
      <div id="cpr">{all && (L.length
        ? <section className="evp-sec"><div className="evp-head"><h2>All {T.label}</h2><span className="evp-n">{L.length} {L.length === 1 ? 'competition' : 'competitions'}</span></div>
          <div className="evp-grid">{L.map(c => <Link key={c.id} className="evp-card cp-card" to={compHref(c)}><div className="evp-cover"><Cover c={c} type={type} full={false} hiEm /></div>
            <div className="evp-body"><span className="evp-date">{c.dateLabel || c.year}</span><h3>{c.title}</h3>{compMeta(c) && <p className="cp-meta">{compMeta(c)}</p>}<span className="evp-go">View Competition<Icon name="arrow" /></span></div></Link>)}</div></section>
        : <div className="gf-empty evp-empty"><Icon name="album" /><h3>No matching competitions found.</h3><p>Try another year, month, category or search term.</p><button className="btn ghost" onClick={clear}>Clear filters</button></div>)}</div>
    </main>
    <Footer />
  </>;
}

/* ---------------- competition page ---------------- */
/** /competition/<slug> (old links): find its type and go to the right address. */
export function CompetitionRedirect() {
  const { slug } = useParams();
  const { data } = useLoad(loadCompetitions);
  if (!data) return null;
  const c = data.find(x => x.slug === slug || x.id === slug);
  return <Navigate replace to={c ? compHref(c) : '/open-competitions'} />;
}

const hash = s => { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; };
const tier = r => /overall/i.test(r.award_name) ? 'overall' : r.award_rank === 1 ? 'gold' : r.award_rank === 2 ? 'silver' : r.award_rank === 3 ? 'bronze' : 'merit';
const who = e => [e.name, e.region || e.branch || '', e.members || ''].filter(Boolean).join(' · ');

export function CompetitionPage({ type }) {
  const { slug } = useParams();
  const { data: all } = useLoad(loadCompetitions);
  const c = all?.find(x => x.slug === slug && x.type === type);
  if (all && !c) return <><Header active="Competitions" /><main className="wrap" style={{ padding: '60px 0' }}><Empty icon={null} title="Competition not found">
    <Link className="btn ghost" to="/open-competitions">{COMP_TYPES.open.label}</Link></Empty></main><Footer /></>;
  return c ? <Competition key={c.id} c={c} /> : <><Header active="Competitions" /><main className="wrap" style={{ minHeight: '60vh' }} /><Footer /></>;
}

function Competition({ c }) {
  const T = COMP_TYPES[c.type], t = { ...T.theme, ...(c.theme || {}) }, d = c.display || {}, L = c.labels || {};
  const [seed] = useState(newSeed);
  const { data: W } = useLoad(() => api.get(`/api/public/competitions/${encodeURIComponent(c.slug)}/winners`), [c.slug]);
  const { data: E } = useLoad(() => api.get(`/api/public/competitions/${encodeURIComponent(c.slug)}/entries`, { limit: 1 }), [c.slug]);
  const [mode, setMode] = useState(''), [cat, setCat] = useState(''), [cq, setCq] = useState(''), [viewer, setViewer] = useState(null);
  const narrow = useMedia('(max-width:900px)');
  const cats = c.categories.slice().sort((a, b) => (a.order || 0) - (b.order || 0)), catOf = k => cats.find(x => x.id === k), catName = k => catOf(k)?.name || '';
  const catIdx = k => k ? cats.findIndex(x => x.id === k) : -1;
  const recs = useMemo(() => (W?.winners || []).slice().sort((a, b) => catIdx(a.entry.category_id) - catIdx(b.entry.category_id) || a.order - b.order || (a.award_rank || 99) - (b.award_rank || 99)), [W]);   // eslint-disable-line react-hooks/exhaustive-deps
  const counts = E?.category_counts || {}, entryTotal = E?.total || 0;
  const inCat = (k, sel) => !sel || k === sel || catOf(k)?.parent === sel;
  const count = (m, k) => m === 'winners' ? recs.filter(r => inCat(r.entry.category_id, k)).length
    : Object.entries(counts).filter(([id]) => inCat(id, k)).reduce((n, [, v]) => n + v, 0) || (!k ? entryTotal : 0);
  const modes = [recs.length && ['winners', 'Winners', 'star'], c.showEntries && entryTotal && ['entries', L.entries || 'All Entries', 'album']].filter(Boolean);
  const cur = modes.some(m => m[0] === mode) ? mode : modes[0]?.[0] || '';
  const award = id => recs.find(r => r.entry.id === id)?.award_name || '';
  const load = useMemo(() => ({ offset, limit, signal }) => api.get(`/api/public/competitions/${encodeURIComponent(c.slug)}/entries`, { category: cat, seed, offset, limit }, { signal })
    .then(r => ({ total: r.total, items: r.entries.map(e => ({ id: e.id, url: e.url, thumb: e.thumb, width: e.width, height: e.height, caption: c.showEntryInfo ? e.title || '' : '', category: catName(e.category_id),
      info: { event: c.showEntryInfo ? [e.name, award(e.id), cat ? '' : catName(e.category_id)].filter(Boolean).join(' · ') : '' } })) })), [cat, recs]);   // eslint-disable-line react-hooks/exhaustive-deps

  const wall = recs.filter(r => inCat(r.entry.category_id, cat)).slice()
    .sort((a, b) => (b.is_featured ? 1 : 0) - (a.is_featured ? 1 : 0) || (a.is_featured && b.is_featured ? a.order - b.order : 0) || hash(seed + a.entry.id) - hash(seed + b.entry.id));
  const groups = [...new Set(cats.map(x => x.group || ''))], qq = cq.trim().toLowerCase();
  const catBtn = x => <button key={x.id} className={'cpd-cat' + (cat === x.id ? ' on' : '') + (x.parent ? ' sub' : '')} aria-pressed={cat === x.id} disabled={!count(cur, x.id)} onClick={() => setCat(x.id)}>
    <span>{x.name}</span><b>{count(cur, x.id)}</b></button>;

  return <>
    <Header active="Competitions" />
    <PageHero cls="hero-tight cpd-hero" back={[allHref(c.type), `All ${T.label.toLowerCase()}`]} eyebrow={d.eyebrow || T.label} pre={d.pre || ''} hi={d.hi || c.title} post={d.post || ''} sub={d.sub || ''}
      meta={[c.dateLabel || c.year, ...(c.stats || []).map(([n, l]) => `${n} ${l}`)].filter(Boolean)}
      bg={`linear-gradient(180deg,rgba(255,255,255,0) 62%,#fff 100%),${t.bg}`} eye={t.eye} title={t.title} hiC={t.hiC} subC={t.sub} />
    <main className={`wrap wide overlap cpd cp-${c.type}${c.presentation === 'artwork' ? ' is-art' : ''}`} style={{ '--cp-accent': T.theme.title }}>
      <aside className="cpd-panel" aria-label="Explore competition"><h3 className="cpd-ph">Explore Competition</h3>
        <div className="cpd-modes" role="tablist">{modes.map(([k, l, ic]) => <button key={k} role="tab" aria-selected={cur === k} className={'cpd-mode' + (cur === k ? ' on' : '')}
          onClick={() => k !== cur && (setMode(k), setCat(''))}><Icon name={ic} /><span>{l}</span><b>{count(k, '')}</b></button>)}</div>
        {cats.length >= 2 && <details className="cpd-catbox" open={!narrow}><summary><span>{c.categoryLabel || 'Categories'}</span><em>{cat ? catName(cat) : 'All categories'}</em></summary>
          {cats.length > 8 && <label className="cpd-search"><Icon name="search" /><input placeholder="Search categories" value={cq} aria-label="Search categories" onChange={e => setCq(e.target.value)} /></label>}
          <div className="cpd-catlist"><button className={'cpd-cat' + (!cat ? ' on' : '')} aria-pressed={!cat} onClick={() => setCat('')}><span>All Categories</span><b>{count(cur, '')}</b></button>
            {groups.map(g => { const xs = cats.filter(x => (x.group || '') === g && (!qq || x.name.toLowerCase().includes(qq))); return xs.length ? <Fragment key={g}>{g && <h4>{g}</h4>}{xs.map(catBtn)}</Fragment> : null; })}</div>
          {cat && <button className="cpd-clear" onClick={() => setCat('')}><Icon name="x" />Clear selection</button>}</details>}
      </aside>
      <section className="cpd-main" aria-live="polite">
        {!W || !E ? null : cur === 'winners' ? (wall.length ? <>
          <div className="evp-head cpw-head"><h2><Icon name="trophy" className="ic cpw-hic" />Our Winners{cat && <> · <em>{catName(cat)}</em></>}</h2><span className="evp-n">{wall.length} {wall.length === 1 ? 'winning entry' : 'winning entries'}</span></div>
          <p className="cpw-lede">Celebrating outstanding creativity, talent and achievement.</p>
          <div className={'cpw-wall' + (wall.length < 3 ? ' few' : '')} role="list">{wall.map((r, k) => { const e = r.entry;
            return <figure key={e.id + r.award_name} className={'cpw-card t-' + tier(r)} role="listitem">
              <button className="cpw-pic" style={{ aspectRatio: e.width && e.height ? `${e.width} / ${e.height}` : '4 / 3' }} aria-label={`${r.award_name}: ${e.title || e.name}. Open photograph`} onClick={() => setViewer(k)}>
                <img src={e.thumb} srcSet={`${e.thumb} 420w, ${e.url} 1100w`} sizes="(max-width:760px) 50vw, 33vw" alt={[e.title, e.name].filter(Boolean).join(' — ')} loading={k < 6 ? 'eager' : 'lazy'} decoding="async" onLoad={ev => ev.currentTarget.classList.add('in')} />
                <span className="cpw-tag">{r.award_rank && !['merit', 'overall'].includes(tier(r)) && <i>{r.award_rank}</i>}{r.award_name}</span></button>
              <figcaption>{e.title && <b className="cpw-t">“{e.title}”</b>}{who(e) && <span className="cpw-w">{who(e)}</span>}{e.category_id && !cat && <span className="cpw-c">{catName(e.category_id)}</span>}</figcaption></figure>; })}</div>
          {viewer != null && <Viewer title={c.title} start={viewer} onClose={() => setViewer(null)}
            list={wall.map(r => ({ id: r.entry.id, url: r.entry.url, thumb: r.entry.thumb, caption: r.entry.title || r.entry.name, info: { event: [r.award_name, r.entry.name, catName(r.entry.category_id)].filter(Boolean).join(' · ') } }))} />}
        </> : <div className="gf-empty"><Icon name="star" /><h3>No winners in this category</h3></div>)
          : cur === 'entries' ? <>
            <div className="evp-head cpd-head"><h2>{L.entries || 'All Entries'}{cat && <> · <em>{catName(cat)}</em></>}</h2><span className="evp-n">{count('entries', cat)} {L.entryNoun || 'entries'}</span></div>
            <div id="cpg"><MasonryGallery load={load} reloadKey={load} title={c.title} showEvent={!!c.showEntryInfo}
              empty={<div className="gf-empty"><Icon name="album" /><h3>Nothing published in this category yet</h3></div>} /></div></>
          : <div className="gf-empty"><h3>Content for this competition will appear once it is published.</h3></div>}
      </section>
    </main>
    <Footer />
  </>;
}
