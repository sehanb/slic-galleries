import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import '../../../css/loading.css';

/* Shared loading feedback for the public website (styles: css/loading.css).
     BrandLoader            first visit only, while the section's code loads — appears after a short delay, so fast loads never flash it
     RouteLoadingIndicator  thin indeterminate line under the header while route code or page data is genuinely loading
     trackLoading(promise)  counts a page-data request for the indicator (useLoad does this; cached data resolves at once)
     usePageTransition()    short fade / rise of the page body on route change — header, footer and mobile navigation stay put
     GallerySkeleton, SkeletonRows, InlineLoader   reusable placeholders
   Everything is CSS opacity / transform; prefers-reduced-motion turns movement off. No artificial delays. */

/* ---- tiny pending-work store ---- */
let pending = 0, forced = 0; const subs = new Set();
const emit = () => subs.forEach(f => f());
const store = { sub: f => { subs.add(f); return () => subs.delete(f); }, get: () => pending + forced > 0 };
export function trackLoading(p) {
  pending++; emit();
  const done = () => { pending = Math.max(0, pending - 1); emit(); };
  Promise.resolve(p).then(done, done);
  return p;
}
/** Marks work as loading while mounted (Suspense fallbacks). */
export function LoadingMark() { useLayoutEffect(() => { forced++; emit(); return () => { forced--; emit(); }; }, []); return null; }

export function RouteLoadingIndicator() {
  const busy = useSyncExternalStore(store.sub, store.get);
  const [on, setOn] = useState(false);
  useEffect(() => { if (!busy) { setOn(false); return; } const t = setTimeout(() => setOn(true), 150); return () => clearTimeout(t); }, [busy]);
  return <div className={'rl-bar' + (on ? ' on' : '')} role="progressbar" aria-label="Loading" aria-hidden={!on} aria-busy={on}><i /></div>;
}

export function BrandLoader() {
  return <div className="brand-loader" role="status" aria-live="polite">
    <div className="bl-in"><img src="/media/branding/slic-logo.png" alt="SLIC General" width="120" height="88" />
      <img className="bl-anniv" src="/media/branding/anniv65.png" alt="" aria-hidden="true" />
      <span className="bl-line" aria-hidden="true"><i /></span><span className="bl-vh">Loading…</span></div>
  </div>;
}

/** Re-runs the page-entry animation on every path change (not on query / hash changes such as filters). */
export function usePageTransition(root = 'app') {
  const { pathname } = useLocation();
  useLayoutEffect(() => {
    const el = document.getElementById(root); if (!el) return;
    el.classList.remove('pt-enter'); void el.offsetWidth; el.classList.add('pt-enter');
    const t = setTimeout(() => el.classList.remove('pt-enter'), 420);
    return () => clearTimeout(t);
  }, [pathname, root]);
}

const RATIOS = [.75, .56, .66, .75, .56, .75, .66, .56];
/** Static grid placeholder in the masonry rhythm (used before a gallery's filters / data are ready). */
export const GallerySkeleton = ({ n = 8 }) => <div className="sk-grid" aria-hidden="true">{Array.from({ length: n }, (_, k) =>
  <span key={k} className="sk sk-shim" style={{ aspectRatio: `1 / ${RATIOS[k % RATIOS.length]}` }} />)}</div>;
export const SkeletonRows = ({ n = 6 }) => <div className="sk-rows" aria-hidden="true">{Array.from({ length: n }, (_, k) =>
  <span key={k} className="sk sk-row sk-shim" style={{ width: `${88 - (k % 3) * 12}%` }} />)}</div>;
export const InlineLoader = ({ children = 'Loading…' }) => <span className="inline-loader" role="status"><i aria-hidden="true" />{children}</span>;
