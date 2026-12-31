import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Viewer from './Viewer.jsx';
import Trophy from './Trophy.jsx';
import { fmt } from '../utils/format.js';

/* Infinite photograph gallery (Gallery, Event gallery, competition entries).
   load({ offset, limit, signal }) → Promise<{ items, total }>; items: { id, url, thumb, caption, width, height, info: { event, eventHref } }.
   `reloadKey` changes when filters change: pagination restarts, older replies are ignored (the request is cancelled).
   Layout: absolutely positioned masonry; each tile goes into the shortest column and its height comes from the stored
   photograph size, so nothing moves when images finish loading. Tiles stay in feed order for keyboard / screen readers. */
const C = { initial: 24, more: 24, offset: 300 };
const L = { columns: [[1140, 5], [880, 4], [640, 3], [280, 2], [0, 1]], desktopGap: 10, mobileGap: 6, minRatio: 0.55, maxRatio: 1.7 };
const SKEL = [.75, .56, .66, .75, .56, .75, .66, .56, .75, .66];

/** The gallery loader: a small teal / soft-blue ring with a gentle glow (CSS only). */
export const GalleryLoader = ({ text = 'Loading gallery…' }) => <span className="ig-loader"><i aria-hidden="true" />{text}</span>;

/** Placeholder photographs + the loader, for a page whose gallery data is still on its way (same tile look as the grid). */
export const GallerySkeleton = ({ n = 10 }) => <div className="ig-skelwrap" aria-busy="true"><div className="ig-skelgrid" aria-hidden="true">{SKEL.concat(SKEL).slice(0, n).map((r, k) =>
  <span key={k} className="ig-skel" style={{ aspectRatio: '1 / ' + r }} />)}</div><div className="ig-foot"><GalleryLoader /></div></div>;

export default function MasonryGallery({ load, reloadKey, title, showEvent, empty, onTotal }) {
  const [items, setItems] = useState([]);
  const [state, setState] = useState({ total: 0, done: false, busy: true, failed: false });
  const [width, setWidth] = useState(0);
  const [viewer, setViewer] = useState(null);
  const [stale, setStale] = useState(false);       // a filter change is loading: the previous results stay (dimmed) until it answers
  const [spin, setSpin] = useState(false);         // …and a small loader appears only if the answer is not almost immediate
  const enter = useRef(new Map());                 // id → entrance delay (ms) of the tiles added by the latest batch
  const grid = useRef(null), sentinel = useRef(null), token = useRef(0), live = useRef({ items: [], busy: false, done: false });

  const loadMore = useCallback(() => {
    const s = live.current;
    if (s.busy || s.done) return Promise.resolve(false);
    const t = token.current, ctrl = new AbortController(); s.ctrl = ctrl;
    s.busy = true; setState(x => ({ ...x, busy: true, failed: false }));
    return load({ offset: s.items.length, limit: s.items.length ? C.more : C.initial, signal: ctrl.signal }).then(res => {
      if (t !== token.current) return false;
      const fresh = res.items.filter(p => !s.items.some(x => x.id === p.id));   // never show a photo twice
      // only the new tiles animate in: a short stagger for the first dozen of the batch, the rest together (no long delays)
      enter.current = new Map(fresh.map((p, k) => [p.id, Math.min(k, 12) * (innerWidth < 768 ? 22 : 32)]));
      s.items = [...s.items, ...fresh]; s.busy = false; s.done = s.items.length >= res.total || res.items.length === 0;
      setItems(s.items); setStale(false); setSpin(false); setState({ total: res.total, done: s.done, busy: false, failed: false }); onTotal?.(res.total);
      return fresh.length > 0;
    }, e => {
      if (t !== token.current || e.name === 'AbortError') return false;
      s.busy = false; setSpin(false); if (!s.items.length) { setItems([]); setStale(false); } setState(x => ({ ...x, busy: false, failed: true })); return false;
    });
  }, [load, onTotal]);

  // (re)start when the filters change
  useEffect(() => {
    token.current++; live.current.ctrl?.abort();
    const had = items.length > 0;
    live.current = { items: [], busy: false, done: false };
    setStale(had); if (!had) setItems([]); setState(st => ({ ...st, done: false, busy: true, failed: false }));
    setSpin(false); const slow = had ? setTimeout(() => setSpin(true), 180) : 0;   // cached / fast answers simply crossfade
    const hh = document.querySelector('.site-header')?.offsetHeight || 0, top = grid.current?.parentElement.getBoundingClientRect().top ?? 0;
    if (top < hh) scrollBy(0, top - hh - 90);                       // back to the start of the photos
    loadMore();
    return () => { clearTimeout(slow); live.current.ctrl?.abort(); };
  }, [reloadKey]);   // eslint-disable-line react-hooks/exhaustive-deps

  // the next batch starts loading before the end of the loaded photographs
  useEffect(() => {
    const io = new IntersectionObserver(es => { if (es[0].isIntersecting && !live.current.failed) loadMore(); }, { rootMargin: `0px 0px ${C.offset}px 0px` });
    if (sentinel.current) io.observe(sentinel.current);
    return () => io.disconnect();
  }, [loadMore]);
  useEffect(() => {   // a short first batch may not fill the screen: keep loading while the sentinel is visible
    if (!state.busy && !state.done && !state.failed && sentinel.current && sentinel.current.getBoundingClientRect().top < innerHeight + C.offset) loadMore();
  }, [state, loadMore]);

  // one observer for the grid's lifetime; ignores callbacks after unmount and unchanged / zero widths (hidden or not laid out yet)
  useEffect(() => {
    const el = grid.current; if (!el) return;
    let alive = true, raf = 0;
    const measure = () => { raf = 0; if (!alive) return; const w = el.clientWidth; if (w > 0) setWidth(p => p === w ? p : w); };
    const ro = new ResizeObserver(() => { if (alive && !raf) raf = requestAnimationFrame(measure); });
    ro.observe(el); measure();
    return () => { alive = false; if (raf) cancelAnimationFrame(raf); ro.disconnect(); };
  }, []);

  const layout = useMemo(() => {
    const w = width || document.documentElement.clientWidth;
    const cols = L.columns.find(([min]) => w >= min)[1], gap = document.documentElement.clientWidth >= 768 ? L.desktopGap : L.mobileGap;
    const cw = (w - gap * (cols - 1)) / cols, colH = Array(cols).fill(0);
    /* participant captions sit BELOW the artwork (never over it): the tile grows by the caption's height — the name may wrap
       (lines estimated from its length and the column width), the category adds one smaller row */
    const small = cw < 200, cpl = Math.max(8, Math.floor((cw - 20) / (small ? 6.6 : 7.4)));
    const capOf = p => !showEvent || !p?.info?.name ? 0 : 14 + Math.min(4, Math.ceil(p.info.name.length / cpl)) * (small ? 16 : 18) + (p.info.sub ? (small ? 15 : 17) : 0);
    const place = (r, cap = 0) => { const c = colH.indexOf(Math.min(...colH)), h = Math.round(cw * r) + cap, pos = { width: cw, height: h, '--cap': cap + 'px', transform: `translate(${Math.round(c * (cw + gap))}px,${colH[c]}px)` }; colH[c] += h + gap; return pos; };
    const ratio = p => Math.min(L.maxRatio, Math.max(L.minRatio, p.width && p.height ? p.height / p.width : 0.75));
    const list = items.length || !state.busy ? items.map(p => place(ratio(p), capOf(p))) : Array.from({ length: cols * 2 }, (_, k) => place(SKEL[k % SKEL.length]));
    return { cols, list, height: Math.max(0, Math.max(...colH) - gap) };
  }, [items, width, state.busy, showEvent]);

  const view = useMemo(() => items.map(p => ({ id: p.id, url: p.url, thumb: p.thumb, caption: p.caption, info: p.info })), [items]);
  const total = state.total, none = !total && state.done;
  return <>
    <div className={'ig-grid ig-masonry' + (stale ? ' ig-stale' : '')} role="list" ref={grid} aria-busy={state.busy} style={{ height: none ? 0 : layout.height }}>
      {stale && spin && <span className="ig-wait" role="status"><GalleryLoader /></span>}
      {items.length === 0 && state.busy
        ? layout.list.map((pos, k) => <div key={k} className="ph ig-skel" style={pos} />)
        : items.map((p, k) => <button key={p.id} className={'ph zoom ig-tile' + (p.info?.award ? ' ig-win' : '') + (showEvent && p.info?.name ? ' has-cap' : '')} role="listitem" style={{ ...layout.list[k], '--ig-d': (enter.current.get(p.id) ?? 0) + 'ms' }}
            aria-label={`${p.caption || ''}, ${[p.info?.event, p.category].filter(Boolean).join(' · ')}. Open photograph`} onClick={() => setViewer(k)}>
            <img src={p.thumb} srcSet={`${p.thumb} 420w, ${p.url} 1100w`} sizes={`${Math.round(100 / Math.max(1, layout.cols))}vw`} alt="" loading={k < 10 ? 'eager' : 'lazy'}
              decoding="async" fetchpriority={k < 5 ? 'high' : undefined} onLoad={e => e.currentTarget.parentNode.classList.add('ok')} onError={e => e.currentTarget.parentNode.classList.add('ok', 'bad')} />
            {p.info?.award && <em className="ig-badge"><Trophy />{p.info.award}</em>}
            {showEvent && (p.info?.name
              ? <span className="ig-cap"><b className="ig-name">{p.info.name}</b>{p.info.sub && <small className="ig-sub">{p.info.sub}</small>}</span>
              : <span className="ig-info"><b className="ig-event">{p.info?.event}</b>{p.caption && <span className="ig-desc">{p.caption}</span>}</span>)}
          </button>)}
    </div>
    <div className="ig-foot" aria-live="polite">
      {state.failed && !items.length ? <div className="ig-err-first" role="alert"><span>The photographs could not be loaded. Please check your connection.</span>
          <button className="btn sm ghost" onClick={() => { live.current.failed = false; loadMore(); }}>Retry</button></div>
        : none ? (empty || <p className="ig-end">No photographs match.</p>)
        : total > 0 && <>
          <span className="ig-prog">Showing {fmt(items.length)} of {fmt(total)} photograph{total === 1 ? '' : 's'}</span>
          {state.failed ? <span className="ig-err">Couldn’t load more photographs. <button className="btn sm ghost" onClick={() => { live.current.failed = false; loadMore(); }}>Retry</button></span>
            : state.busy && items.length && !stale ? <GalleryLoader text="Loading more photographs…" /> : null}
        </>}
      {state.busy && !items.length && !state.failed && <GalleryLoader />}
    </div>
    <div className="ig-sentinel" aria-hidden="true" ref={sentinel} />
    {viewer != null && <Viewer list={view} start={viewer} title={typeof title === 'function' ? title() : title} more={loadMore} eventLink={!!showEvent} onClose={() => setViewer(null)} />}
  </>;
}

