import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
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

/* Skeleton for the first load: the 5-photo layout in placeholder tiles (same frame size, no layout movement). */
const SKELETON = LAYOUTS[5] || [];
/** The collage grid of one slide. onPhoto(k) opens a photograph; label(p) is shown as an award tag when `awards`. */
export function Collage({ slide, fade, className = '', onPhoto, onTouch, awards, attrs }) {
  const photos = slide ? slide.photos : [];
  const L = LAYOUTS[photos.length] || LAYOUTS[9];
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
  return <>{out && <Layer slide={out.slide} className={out.cls + ' cx-out'} style={out.box} />}<div ref={el} className={'collage' + (fade ? ' fade' : '') + (first ? ' cx-first' : '') + (className ? ' ' + className : '')}
    onTouchStart={e => { x0 = e.touches[0].clientX; }} onTouchEnd={e => { const d = e.changedTouches[0].clientX - x0; if (Math.abs(d) > 50) onTouch?.(d < 0 ? 1 : -1); }}>
    {photos.map((p, k) => <div key={p.url + k} className="ph contain zoom" style={{ gridArea: L[k] }} onClick={() => onPhoto?.(k)} {...(attrs ? attrs(p) : {})}>
      <img className="main" src={p.url} alt={p.label || ''} decoding="async" fetchpriority={k === 0 ? 'high' : undefined} />
      {awards && p.label && <span className="hs-award">{p.label}</span>}
    </div>)}
  </div></>;
}
/* the outgoing slide (static copy, not interactive) */
function Layer({ slide, className, style }) {
  const L = LAYOUTS[slide.photos.length] || LAYOUTS[9];
  return <div className={className} style={style} aria-hidden="true">{slide.photos.map((p, k) => <div key={p.url + k} className="ph contain" style={{ gridArea: L[k] }}>
    <img className="main" src={p.url} alt="" /></div>)}</div>;
}
