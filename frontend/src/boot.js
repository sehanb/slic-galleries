/* The single branded loading screen (#boot in index.html). It is outside #app, so it stays while the app's code, the section
   and the page load and render underneath; nothing else shows a loader meanwhile. It is removed exactly once:
     • the homepage: when its content and the first slide's photographs are ready — no earlier than ≈1 s on the first visit of
       the browser session (the branded introduction), never later than 3 s after the page started loading;
     • any other page: as soon as it has rendered. */
const MAX_MS = 3000, INTRO_MS = 1000;
let done = false;
export const booting = () => !done && !!document.getElementById('boot');
const sinceStart = () => performance.now();   // ms since the navigation started
function firstVisit() { try { if (sessionStorage.getItem('slic-intro')) return false; sessionStorage.setItem('slic-intro', '1'); } catch { /* no storage */ } return true; }
const intro = typeof window !== 'undefined' && location.pathname === '/' ? firstVisit() : false;

/** Fade the branded screen into the page (idempotent). wait: true = respect the first-visit introduction time. */
export function dismissBoot(wait = false) {
  if (done) return; const el = document.getElementById('boot'); if (!el) { done = true; return; }
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const delay = wait && intro && !reduce ? Math.max(0, INTRO_MS - sinceStart()) : 0;
  done = true;
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 450); }, delay);
}
/* the fail-safe: 3 s after the page started loading the page is shown, loaded or not (its own placeholders take over) — but
   never before the app has rendered something, so the visitor never sees an empty page (index.html offers a reload at 10 s) */
const rendered = () => !!document.querySelector('#app .site-header, #app main, #app .public-app');
function failSafe() { if (done) return; if (rendered()) dismissBoot(); else setTimeout(failSafe, 150); }
if (typeof window !== 'undefined') setTimeout(failSafe, Math.max(0, MAX_MS - sinceStart()));
