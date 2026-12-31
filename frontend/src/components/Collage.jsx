import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { LAYOUTS } from '../public/theme.js';

/* Full-screen collage slider (home page and competition landing pages).
   useSlider(slides, { interval, titleWithPhotos }) runs the slideshow: the next slide's photographs are preloaded before the
   swap (a loader appears if that is slow), the collage fades between slides, the timer uses the slide's own duration, and it
   pauses while the viewer or a mobile sheet is open (or the visitor prefers reduced motion). */
const cache = new Map();
export const preload = urls => Promise.all(urls.map(s => cache.get(s) || cache.set(s, new Promise(res => {
  const i = new Image();
  i.onload = () => Promise.race([i.decode ? i.decode().catch(() => {}) : 0, new Promise(r => setTimeout(r, 250))]).then(res);
  i.onerror = res; i.src = s; setTimeout(res, 8000);
})).get(s)));

export function useSlider(slides, { interval = 6500, startPlaying = true } = {}) {
  const [i, setI] = useState(0);                  // the selected slide (title band follows it at once on the home page)
  const [shown, setShown] = useState(null);       // the slide whose photographs are on screen
  const [fade, setFade] = useState(true);
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(startPlaying);
  const tok = useRef(0), first = useRef(true);
  const n = slides.length;

  const show = useCallback(k => {
    if (!n) return;
    k = (k + n) % n; setI(k);          // the current slide stays on screen until the next one is ready, then they crossfade
    const t = ++tok.current, s = slides[k], isFirst = first.current; first.current = false;
    const slow = setTimeout(() => t === tok.current && setLoading(true), isFirst ? 0 : 350);
    preload(s.photos.map(p => p.url)).then(() => {
      clearTimeout(slow); if (t !== tok.current) return;
      setLoading(false); setShown(k);
      setFade(false);
      const nx = slides[(k + 1) % n]; setTimeout(() => preload(nx.photos.map(p => p.url)), 1200);
    });
  }, [slides, n]);

  useEffect(() => { first.current = true; if (n) show(0); }, [slides]);   // eslint-disable-line react-hooks/exhaustive-deps

  // the countdown restarts on every slide change (manual or automatic)
  useEffect(() => {
    if (!n) return;
    const t = setInterval(() => {
      if (playing && !document.querySelector('.viewer') && !document.body.classList.contains('m-sheet-open') && !matchMedia('(prefers-reduced-motion: reduce)').matches) show(i + 1);
    }, slides[i]?.duration || interval);
    return () => clearInterval(t);
  }, [i, playing, n, show, slides, interval]);

  // ← → change slides (not while typing, the viewer or a menu is open)
  useEffect(() => {
    const key = e => {
      if (document.querySelector('.viewer,.nav-dd.open') || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') show(i + (e.key === 'ArrowRight' ? 1 : -1));
    };
    document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key);
  }, [i, show]);

  return { i, shown, fade, loading, playing, setPlaying, show };
}

/* Tile shapes of a collage template (12 columns × 2 rows, a stage about 2.6 : 1) and a light matching of photographs to them:
   the largest tiles first, each taking the remaining photograph whose shape is closest (portrait → tall tiles, landscape → wide
   ones). Used only when the slide's order is not fixed (shuffled automatic selection); manual order and winner ranking stay. */
const STAGE = 2.6;
const tileRatio = a => { const [r1, c1, r2, c2] = a.split('/').map(Number); return ((c2 - c1) / 12 * STAGE) / ((r2 - r1) / 2); };
const ratioOf = p => p.width && p.height ? p.width / p.height : 4 / 3;
function arrange(photos, L) {
  const tiles = L.slice(0, photos.length).map((a, k) => { const [r1, c1, r2, c2] = a.split('/').map(Number); return { k, area: (r2 - r1) * (c2 - c1), ratio: tileRatio(a) }; })
    .sort((x, y) => y.area - x.area || x.k - y.k);
  const left = photos.slice(), out = Array(photos.length);
  for (const t of tiles) { let best = 0, d = Infinity;
    left.forEach((ph, j) => { const e = Math.abs(Math.log(ratioOf(ph) / t.ratio)); if (e < d - 1e-9) { d = e; best = j; } });
    out[t.k] = left.splice(best, 1)[0]; }
  return out;
}
const PD = { cover: 'pd-cover', soft: 'pd-soft', contain: 'pd-contain' };

/* Skeleton for the first load: the 5-photo layout in placeholder tiles (same frame size, no layout movement). */
const SKELETON = LAYOUTS[5] || [];
/** The collage grid of one slide. onPhoto(k) opens a photograph; label(p) is shown as an award tag when `awards`. */
export function Collage({ slide, fade, className = '', onPhoto, onTouch, awards, attrs }) {
  const L = LAYOUTS[(slide?.photos || []).length] || LAYOUTS[9];
  const photos = useMemo(() => !slide ? [] : slide.arrange ? arrange(slide.photos, L) : slide.photos, [slide, L]);
  const soft = slide?.display === 'soft';
  const el = useRef(null), last = useRef(null), seen = useRef(false);
  const [out, setOut] = useState(null);           // the previous slide, laid exactly over the new one while it fades out
  useLayoutEffect(() => {
    const prev = last.current; last.current = slide;
    if (!prev || !slide || prev === slide || !el.current) return;
    const e = el.current; setOut({ slide: prev, cls: e.className.replace(/cx-first/, ''), box: { left: e.offsetLeft, top: e.offsetTop, width: e.offsetWidth, height: e.offsetHeight } });
    const t = setTimeout(() => setOut(null), 560); return () => clearTimeout(t);
  }, [slide]);
  const first = !!slide && !seen.current; useEffect(() => { if (slide) seen.current = true; }, [slide]);
  let x0 = null;
  if (!slide) return <div className={'collage' + (className ? ' ' + className : '')} aria-busy="true">
    {SKELETON.map((a, k) => <div key={k} className="ph sk-ph sk-shim" style={{ gridArea: a }} />)}</div>;
  return <>{out && <Layer slide={out.slide} className={out.cls + ' cx-out'} style={out.box} />}<div ref={el} className={'collage n' + photos.length + (slide.display ? ' ' + PD[slide.display] : '') + (fade ? ' fade' : '') + (first ? ' cx-first' : '') + (className ? ' ' + className : '')}
    onTouchStart={e => { x0 = e.touches[0].clientX; }} onTouchEnd={e => { const d = e.changedTouches[0].clientX - x0; if (Math.abs(d) > 50) onTouch?.(d < 0 ? 1 : -1); }}>
    {photos.map((p, k) => <div key={p.url + k} className="ph contain zoom" style={{ gridArea: L[k] }} onClick={() => onPhoto?.(slide.photos.indexOf(p))} {...(attrs ? attrs(p) : {})}>
      {soft && <img className="blur" src={p.url} alt="" aria-hidden="true" decoding="async" />}   {/* the same (cached) image, blurred behind */}
      <img className="main" src={p.url} alt={p.label || ''} decoding="async" fetchpriority={k === 0 ? 'high' : undefined} />
      {awards && p.award && <WinnerTag p={p} />}
    </div>)}
  </div></>;
}
/* winner details (confirmed winners only): award with a trophy, the winner's name, the category when there is one */
export const WinnerTag = ({ p }) => <span className="hs-win"><b><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 3h10v2h3v3a4 4 0 0 1-4 4h-.3A5 5 0 0 1 13 14.9V17h3v2H8v-2h3v-2.1A5 5 0 0 1 8.3 12H8a4 4 0 0 1-4-4V5h3V3zm0 4H6v1a2 2 0 0 0 1 1.7V7zm10 0v2.7A2 2 0 0 0 18 8V7h-1z"/></svg>{p.award}</b>
  {p.name && <span>{p.name}</span>}{p.category && <small>{p.category}</small>}</span>;
/** The caption the viewer shows for a slider photograph. */
export const captionOf = p => p.award ? [p.award, p.name, p.category].filter(Boolean).join(' · ') : p.label;

/* the slide's header band content: the title text, the Appearance header image (whole image, never stretched), or nothing */
export const bandClass = s => s?.header === 'image' ? ' hb-img' : s?.header === 'none' ? ' hb-none' : '';
export function HeaderImage({ s }) {
  return <picture className="hb-pic"><source media="(max-width:760px)" srcSet={s.headerImgM} /><img src={s.headerImg} alt={s.hi ? (s.pre || '') + s.hi + (s.post || '') : ''} decoding="async" /></picture>;
}

/** Consecutive slides of one slider entry (an event / competition generates up to five) → one navigation group. */
export const groupsOf = slides => slides.reduce((G, s, k) => { const g = G[G.length - 1];
  if (g && g.sid === s.sid) g.count++; else G.push({ sid: s.sid, name: s.name, start: k, count: 1 }); return G; }, []);
export const groupAt = (G, i) => G.find(g => i >= g.start && i < g.start + g.count);

/* the outgoing slide (static copy, not interactive) */
function Layer({ slide, className, style }) {
  const L = LAYOUTS[slide.photos.length] || LAYOUTS[9], list = slide.arrange ? arrange(slide.photos, L) : slide.photos;
  return <div className={className} style={style} aria-hidden="true">{list.map((p, k) => <div key={p.url + k} className="ph contain" style={{ gridArea: L[k] }}>
    {slide.display === 'soft' && <img className="blur" src={p.url} alt="" />}<img className="main" src={p.url} alt="" /></div>)}</div>;
}
