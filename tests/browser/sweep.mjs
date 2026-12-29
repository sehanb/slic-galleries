// Phase 7 sweep: every section at 1920 · 1440 · 1366 · tablet 820 · 430 · 390 · 360 — horizontal scroll, console errors,
// broken images (scratch :5091). Screenshots: out/sw-<route>-<w>.jpg
import { open } from '../lib/cdp.mjs';
const out = process.argv[2];
const SIZES = [[1920, 1080], [1440, 900], [1366, 768], [820, 1180], [430, 932], [390, 844], [360, 780]];
const PUB = ['/', '/events', '/event/christmas-2026', '/gallery', '/open-competitions', '/internal-competitions', '/open-competition/road-safety-art-2026', '/internal-competition/staff-photography-2026', '/open-competitions/all'];
const ADM = ['/admin/dashboard', '/admin/events', '/admin/competitions?f=open', '/admin/events/xmas', '/admin/events/xmas?tab=photographs', '/admin/events/xmas?tab=settings', '/admin/competitions/road-safety-art-2026?tab=judging',
  '/admin/approvals/events', '/admin/approvals/competitions', '/admin/create/event', '/admin/upload', '/admin/homepage', '/admin/settings'];
const EMP = ['/employee', '/employee/events', '/employee/upload?event=ann', '/employee/entry', '/employee/history'];
const SUB = ['/submit', '/submit/open-competition/road-safety-art-2026'];
const P = await open(out); const bad = [];
const check = async (route, w) => { const e0 = P.errs.length; await P.go(route, 2600);
  const hs = await P.hscroll(), broken = await P.ev(`[...document.images].filter(i => i.complete && i.naturalWidth === 0 && i.src && !i.src.endsWith('/')).map(i => i.src.split('/').slice(-2).join('/')).slice(0, 3)`);
  const errs = P.errs.slice(e0).filter(e => !/beforeunload|status of 401/.test(e));
  if (hs || errs.length || broken.length) bad.push(`${w} ${route}: ${hs ? 'HSCROLL ' : ''}${broken.length ? 'IMG ' + broken.join(',') + ' ' : ''}${errs.join(' | ').slice(0, 220)}`);
  if (w === 1440 || w === 390) await P.shot('sw' + route.replace(/[^a-z0-9]+/gi, '_') + '-' + w); };
for (const [w, h] of SIZES) { await P.vp(w, h, w < 800);
  await P.cmd('Network.clearBrowserCookies'); for (const r of [...PUB, ...SUB]) await check(r, w);
  await P.login('SAMPLE-RS', '/admin/dashboard'); for (const r of ADM) await check(r, w);
  await P.login('SAMPLE-DF', '/employee'); if (await P.ev(`!!document.querySelector('input[name=epf]')`)) { /* employee sign-in */ }
  await P.cmd('Network.clearBrowserCookies'); await P.go('/employee/login', 2000);
  const dev = (await import('node:fs')).default.readFileSync((await import('../lib/cdp.mjs')).DATA + '/GALLERY_AUTH_DEV.json', 'utf8');
  await P.setVal('input[name=epf]', JSON.parse(dev).identities.find(i => i.id === 'SAMPLE-DF').epf); await P.setVal('input[name=pw]', 'Test@2026'); await P.ev(`document.querySelector('.au-form').requestSubmit()`); await P.wait(2500);
  for (const r of EMP) await check(r, w);
  console.log(`${w}×${h} done — ${bad.length} problems so far`); }
console.log(bad.length ? 'PROBLEMS:\n  ' + bad.join('\n  ') : 'No horizontal scroll, broken image or console error on any page at any size.');
P.close(); process.exit(0);
