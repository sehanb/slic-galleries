import { spawnSync } from 'node:child_process';
// Small Chrome DevTools harness for the regression tests. Environment: SLIC_API (default http://localhost:5091),
// SLIC_TEST_ROOT (the scratch copy with data/ and images/ — never the project's own folders), CHROME (path to Chrome / Edge).
import fs from 'node:fs'; import { spawn, execSync } from 'node:child_process';
export const B = process.env.SLIC_API || 'http://localhost:5091';
if (!process.env.SLIC_TEST_ROOT) throw new Error('Set SLIC_TEST_ROOT to the scratch copy (run the tests through tests/run-regression.mjs)');
export const DATA = process.env.SLIC_TEST_ROOT.split(String.fromCharCode(92)).join('/') + '/data';
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
export async function open(out, port = 9400 + Math.floor(Math.random() * 300)) {
  const ch = spawn(CHROME, ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + out + '/prof' + Date.now(), 'about:blank']);
  await new Promise(r => setTimeout(r, 3500));
  const tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r); let id = 0; const pend = {}; const errs = [];
  ws.onmessage = m => { const d = JSON.parse(m.data); if (pend[d.id]) { pend[d.id](d.result || { error: d.error }); delete pend[d.id]; }
    if (d.method === 'Runtime.exceptionThrown') errs.push('EXC ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).split('\n').slice(0, 2).join(' '));
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errs.push('CON ' + d.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 300));
    if (d.method === 'Page.javascriptDialogOpening') { P.dialogs.push(d.params.message); ws.send(JSON.stringify({ id: ++id, method: 'Page.handleJavaScriptDialog', params: { accept: true } })); }
    if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') errs.push('LOG ' + d.params.entry.text.slice(0, 200) + ' ' + (d.params.entry.url || '')); };
  const cmd = (method, params = {}) => new Promise(r => { pend[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ev = async e => { const r = await cmd('Runtime.evaluate', { returnByValue: true, awaitPromise: true, expression: e }); return r.result?.value ?? r.exceptionDetails?.exception?.description; };
  await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Log.enable');
  let P; P = {
    dialogs: [], cmd, wait, ev, errs, close: () => { try { ws.close(); } catch {} try { execSync('taskkill /PID ' + ch.pid + ' /T /F', { stdio: 'ignore' }); } catch {} },
    vp: (w, h, m = false) => cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: m }),
    go: async (u, ms = 2200) => { await cmd('Page.navigate', { url: (u.startsWith('http') ? '' : B) + u }); await wait(ms); },
    shot: async n => { const s = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 60 }); fs.writeFileSync(`${out}/${n}.jpg`, Buffer.from(s.data, 'base64')); },
    until: async (e, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(e)) return true; await wait(150); } return false; },
    click: (sel, t) => ev(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find(x => !${JSON.stringify(t ?? null)} || x.textContent.trim().includes(${JSON.stringify(t ?? '')})); if (!e) return 'missing'; e.scrollIntoView({block:'center'}); e.click(); return 'ok'; })()`),
    setVal: (sel, v) => ev(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); if (!i) return 'missing'; const P = i.tagName === 'TEXTAREA' ? HTMLTextAreaElement : i.tagName === 'SELECT' ? HTMLSelectElement : HTMLInputElement;
      Object.getOwnPropertyDescriptor(P.prototype, 'value').set.call(i, ${JSON.stringify(v)}); i.dispatchEvent(new Event(i.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`),
    text: sel => ev(`[...document.querySelectorAll(${JSON.stringify(sel)})].map(x => x.textContent.trim().split(/[\\s]+/).join(' ')).join(' | ')`),
    hscroll: () => ev(`document.documentElement.scrollWidth > innerWidth + 1`),
  };
  P.login = async (who = 'SAMPLE-RS', path = '/admin/dashboard') => { const dev = JSON.parse(fs.readFileSync(DATA + '/GALLERY_AUTH_DEV.json', 'utf8')), u = dev.identities.find(i => i.id === who);
    await cmd('Network.clearBrowserCookies'); await P.go(path, 2000); await P.setVal('input[name=epf]', u.epf); await P.setVal('input[name=pw]', 'Test@2026'); await ev(`document.querySelector('.au-form').requestSubmit()`); await wait(2200); };
  return P;
}
export const ok = (l, c, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + l + (x !== '' && x != null ? '  ' + x : '')); return !!c; };
/* current rows of one GALLERY_ table: read from the Oracle test schema through the migration utility's read-only export
   (the application has no JSON store any more); the development sign-in identities are the test fixture file */
const ROOT = new URL('../..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const UTIL = ROOT + 'database/migration/bin/Debug/net8.0/SLIC.Galleries.Migration.dll';
export const read = t => {
  if (t === 'GALLERY_AUTH_DEV') return JSON.parse(fs.readFileSync(DATA + '/' + t + '.json', 'utf8'));
  const dir = DATA + '/export';
  const r = spawnSync('dotnet', [UTIL, 'export', '--out', dir, '--tables', t], { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) throw new Error('export failed: ' + (r.stderr || r.stdout));
  return JSON.parse(fs.readFileSync(dir + '/' + t + '.json', 'utf8'));
};
