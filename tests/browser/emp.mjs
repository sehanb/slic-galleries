// Employee portal + open competition submission in a real browser (scratch :5091).
import fs from 'node:fs'; import path from 'node:path';
import { open, ok, read, B, DATA } from '../lib/cdp.mjs';
const out = process.argv[2], IMG = DATA.replace(/data$/, '');
const jar = {}; const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { cookie: jar.a || '', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.getSetCookie?.() || []; if (sc.length) jar.a = sc.map(c => c.split(';')[0]).join('; '); const t = await r.text(); try { return { s: r.status, j: JSON.parse(t) }; } catch { return { s: r.status, j: t }; } };
const dev = read('GALLERY_AUTH_DEV'), epf = id => dev.identities.find(i => i.id === id).epf;
await call('POST', '/api/auth/password', { portal: 'admin', epf: epf('SAMPLE-RS'), password: 'Test@2026' });
const srcDir = IMG + read('GALLERY_EVENTS').find(e => e.event_id === 'family').approved_folder_path;
const src = fs.readdirSync(srcDir).filter(f => f.endsWith('.jpg') && !f.endsWith('-t.jpg')).slice(0, 3).map(f => path.join(srcDir, f).replace(/\//g, '\\'));
const evSubs = () => read('GALLERY_EVENT_SUBMISSIONS').filter(s => s.event_id === 'ann' && s.epf_no === 'SAMPLE-DF');
const dfAll = () => ['GALLERY_EVENT_SUBMISSIONS', 'GALLERY_INTERNAL_SUBMISSIONS'].flatMap(t => read(t).filter(s => s.epf_no === 'SAMPLE-DF')).flatMap(s => [...s.pending_images_json, ...s.approved_images_json, ...s.rejected_images_json]);
const n0 = dfAll().length, p0 = ['GALLERY_EVENT_SUBMISSIONS', 'GALLERY_INTERNAL_SUBMISSIONS'].flatMap(t => read(t).filter(s => s.epf_no === 'SAMPLE-DF')).flatMap(s => s.pending_images_json).length, a0 = evSubs().flatMap(s => s.pending_images_json).length;

const P = await open(out); await P.vp(1440, 900);
const setFiles = async (sel, files) => { const doc = await P.cmd('DOM.getDocument', { depth: -1 }), n = await P.cmd('DOM.querySelector', { nodeId: doc.root.nodeId, selector: sel }); return P.cmd('DOM.setFileInputFiles', { nodeId: n.nodeId, files }); };
// QR arrival before sign-in (legacy printed link)
await P.cmd('Network.clearBrowserCookies'); await P.go('/portal.html#/upload?event=ann', 3500); await P.shot('emp-login-qr');
ok('legacy QR link → sign-in with the event preview', (await P.ev('location.pathname')) === '/employee/login' && (await P.text('.el-pre')).includes('65th Anniversary'), await P.ev('location.pathname + location.search'));
await P.setVal('input[name=epf]', epf('SAMPLE-DF')); await P.setVal('input[name=pw]', 'Test@2026'); await P.ev(`document.querySelector('.au-form').requestSubmit()`); await P.wait(3500);
ok('after sign-in: back at the QR destination', (await P.ev('location.pathname + location.search')) === '/employee/upload?event=ann', await P.ev('location.pathname + location.search'));
ok('workspace header + allowance', (await P.text('.suw-hd2 h1')) === '65th Anniversary' && /20/.test(await P.text('.suw-allowc2')));
await setFiles('.suw-drop input[type=file]:not([capture])', src);
ok('photos ready', await P.until(`document.querySelectorAll('.pc.s-ready').length === 3`, 30000), await P.ev(`document.querySelectorAll('.pc').length`));
ok('events: auto enhanced (red badges)', await P.until(`document.querySelectorAll('.pc .pe-tag').length === 3`, 30000), await P.ev(`document.querySelectorAll('.pc .pe-tag').length`));
await P.click('.pc .pc-im'); ok('thumbnail opens the shared editor', await P.until(`!!document.querySelector('.pe-bg')`, 8000)); await P.wait(1200); await P.shot('emp-editor');
await P.click('.pe-foot button', 'Save Changes'); await P.wait(800);
await P.ev(`(() => { const i = document.querySelector('.pc-cap input'); const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(i, 'Portal caption'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
ok('ready to submit', (await P.text('.suw-status')).includes('Ready to submit'), await P.text('.suw-status'));
await P.shot('emp-ws');
await P.click('.suw-submit'); ok('success screen', await P.until(`!!document.querySelector('.suw-done')`, 60000), await P.text('.suw-done h2'));
await P.shot('emp-done');
const subs = evSubs(), imgs = subs.flatMap(s => s.pending_images_json);
ok('3 pending photographs saved for SAMPLE-DF', imgs.length === a0 + 3, imgs.length - a0);
ok('branch / department copied from the employee record', subs.every(s => !!s.branch_id), subs.map(s => s.branch_id + '/' + s.department_id).join(' '));
ok('caption saved', imgs.some(i => i.caption === 'Portal caption'));
ok('reference shown', /EVT-\d{4}-/.test(await P.text('.suw-done-ref')), await P.text('.suw-done-ref'));
// My Entries
await P.go('/employee/history', 2500); ok('My Entries lists every photograph incl. the 3 new pending ones', (await P.ev(`document.querySelectorAll('.ep-en').length`)) === n0 + 3 && (await P.text('.ep-seg')).includes('Pending' + (p0 + 3)), await P.text('.ep-seg'));
await P.shot('emp-history');
await P.click('.ep-en .ep-th'); ok('viewer opens', await P.until(`!!document.querySelector('.suw-vw')`, 4000)); await P.ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`); await P.wait(300);
// dashboard counts
await P.go('/employee', 2500); ok('dashboard: Submitted / Pending counts', (await P.text('.ep-stats')).includes((n0 + 3) + 'Submitted') && (await P.text('.ep-stats')).includes((p0 + 3) + 'Pending'), await P.text('.ep-stats'));
ok('allowance updated (3 of 20)', /3 of 20/.test(await P.text('.ep-card')), await P.text('.ep-al'));
// limit: max 4 → 1 left; select 2 → limit reached
let x = (await call('GET', '/api/records/event/ann')).j; await call('PUT', '/api/records/event/ann', { row: { participation_settings_json: { ...x.participation_settings_json, max: 4 } }, expect_updated_at: x.updated_at });
await P.go('/employee/upload?event=ann', 3000); await setFiles('.suw-drop input[type=file]:not([capture])', src.slice(0, 2)); await P.until(`document.querySelectorAll('.pc.s-ready').length === 2`, 30000); await P.wait(3000);
ok('over the allowance → limit reached, submit disabled', /limit/i.test(await P.text('.suw-status')) && (await P.ev(`document.querySelector('.suw-submit').getAttribute('aria-disabled')`)) === 'true', await P.text('.suw-status'));
// closed and archived QR destinations
await P.go('/employee/upload?event=family', 3000); ok('closed event: gate message', /closed/i.test(await P.text('.suw-gate')), (await P.text('.suw-gate')).slice(0, 80));
x = (await call('GET', '/api/records/event/kids')).j; await call('POST', '/api/records/event/kids/archive');
await P.go('/employee/upload?event=kids', 3000); ok('archived event QR: archived message, no error', /no longer available|archived/i.test(await P.ev('document.body.innerText')), (await P.ev('document.body.innerText')).slice(0, 160).replace(/\n/g, ' '));
await call('POST', '/api/records/event/kids/restore');
// internal competition entry (open the window for this test)
x = (await call('GET', '/api/records/internal/staff-photography-2026')).j;
const w = await call('PUT', '/api/records/internal/staff-photography-2026', { row: { submission_start_at: '2020-01-01T00:00', submission_end_at: '2099-01-01T00:00' }, expect_updated_at: x.updated_at });
ok('setup: internal competition open', w.s === 200, w.s + ' ' + (w.j.error || ''));
await P.go('/portal.html#/entry?competition=staff-photography-2026', 3500);
ok('legacy competition QR → Competition Entry', (await P.ev('location.pathname + location.search')) === '/employee/entry?competition=staff-photography-2026', await P.ev('location.pathname + location.search'));
const cats = await P.ev(`document.querySelectorAll('.suw-cats .suw-chip').length`); console.log('      categories shown:', cats);
await setFiles('.suw-drop input[type=file]:not([capture])', src.slice(0, 1)); await P.until(`document.querySelectorAll('.pc.s-ready, .suw-single .pc').length >= 1`, 30000); await P.wait(2000);
await P.shot('emp-entry');
const st = await P.text('.suw-status'); if (!/Ready/.test(st)) console.log('      status:', st);
await P.click('.suw-submit'); ok('internal entry submitted', await P.until(`!!document.querySelector('.suw-done')`, 40000), await P.text('.suw-status'));
ok('saved in GALLERY_INTERNAL_SUBMISSIONS', read('GALLERY_INTERNAL_SUBMISSIONS').some(s => s.competition_id === 'staff-photography-2026' && s.epf_no === 'SAMPLE-DF'));
// phone: bottom navigation + upload sheet
await P.vp(390, 844, true); await P.go('/employee', 2500); await P.shot('emp-m-dash');
ok('phone: bottom navigation', (await P.ev(`getComputedStyle(document.querySelector('.ep-mnav')).display`)) !== 'none');
await P.click('.ep-mnav button.up'); await P.wait(400); ok('phone: upload sheet', (await P.text('.ep-sheet')).includes('Upload Event Photos')); await P.shot('emp-m-sheet');
ok('phone: no horizontal scroll', !(await P.hscroll()));
await P.go('/employee/upload?event=ann', 3000); await P.shot('emp-m-ws'); ok('phone workspace: no horizontal scroll', !(await P.hscroll()));
// open competition journey
await P.vp(1440, 900); await P.cmd('Network.clearBrowserCookies');
await P.go('/submit.html#/open-competition/road-safety-art-2026', 3500);
ok('legacy submit link → /submit/open-competition/…', (await P.ev('location.pathname')) === '/submit/open-competition/road-safety-art-2026', await P.ev('location.pathname'));
await P.shot('sub-1');
const ageAsked = await P.ev(`!!document.querySelector('input[name=age]')`);
await P.setVal('input[name=name]', 'Nimal Test'); if (ageAsked) await P.setVal('input[name=age]', '7'); await P.wait(200);
if (await P.ev(`!!document.querySelector('input[name=guardian]')`)) await P.setVal('input[name=guardian]', 'Parent Test');
await P.setVal('input[name=to]', '771234567'); await P.ev(`document.querySelector('.sx-form').requestSubmit()`); await P.wait(1500);
ok('step 2: security check', /Verify it/.test(await P.text('.sx-head h2')), await P.text('.sx-head h2'));
const qn = await P.text('.sx-cap b'), m = /(\d+)\s*\+\s*(\d+)/.exec(qn); await P.setVal('input[name=cap]', String(+m[1] + +m[2]));
await P.click('.sx-acts .sx-btn', 'Send verification code'); await P.wait(1500); await P.shot('sub-2');
ok('development code panel clearly marked', /Development code — no real SMS is sent/.test(await P.text('.sx-dev')), await P.text('.sx-dev'));
await P.click('.sx-dev button', 'Use this code'); ok('verified → upload step', await P.until(`!!document.querySelector('.suw-ws2')`, 8000));
await setFiles('.suw-drop input[type=file]:not([capture])', src.slice(0, 1)); await P.until(`document.querySelectorAll('.suw-single .pc, .pc.s-ready').length >= 1`, 30000); await P.wait(2000);
ok('consent required before submitting', /consent/i.test(await P.text('.suw-status')), await P.text('.suw-status'));
await P.ev(`document.querySelectorAll('.suw-consent2 input').forEach(i => i.click())`); await P.wait(300); await P.shot('sub-3');
await P.click('.suw-submit'); ok('entry submitted → confirmation', await P.until(`!!document.querySelector('.sx-done')`, 40000), await P.text('.suw-status'));
await P.shot('sub-done');
const os = read('GALLERY_OPEN_SUBMISSIONS').filter(s => s.participant_name === 'Nimal Test');
ok('GALLERY_OPEN_SUBMISSIONS: participant + verified mobile, pending', os.length === 1 && os[0].mobile_no === '+94771234567' && os[0].pending_images_json.length === 1, JSON.stringify(os.map(s => [s.mobile_no, s.pending_images_json.length])));
ok('guardian kept in participant details', !ageAsked || JSON.stringify(os[0]?.participant_details_json || {}).includes('Parent Test'));
// a second child with the same verified mobile: own allowance
await P.click('.sx-done .sx-link', 'Enter another participant'); await P.wait(800);
await P.setVal('input[name=name]', 'Kamala Test'); if (ageAsked) await P.setVal('input[name=age]', '8'); await P.wait(200);
if (await P.ev(`!!document.querySelector('input[name=guardian]')`)) await P.setVal('input[name=guardian]', 'Parent Test');
await P.setVal('input[name=to]', '771234567'); await P.ev(`document.querySelector('.sx-form').requestSubmit()`); await P.wait(2000);
ok('same verified mobile skips verification', await P.until(`!!document.querySelector('.suw-ws2')`, 5000), await P.text('.sx-head h2'));
ok('second participant has their own allowance', !/limit reached/i.test(await P.text('.suw-status')), await P.text('.suw-allowc2'));
await P.vp(390, 844, true); await P.go('/submit/open-competition/road-safety-art-2026', 3000); await P.shot('sub-m'); ok('phone: no horizontal scroll (submit)', !(await P.hscroll()));
await P.go('/submit', 2500); await P.shot('sub-list'); ok('/submit lists open competitions', (await P.ev(`document.querySelectorAll('.sx-li').length`)) >= 1, await P.ev(`document.querySelectorAll('.sx-li').length`));
console.log('browser errors:', P.errs.filter(e => !/beforeunload|401/.test(e)).join('\n  ') || 'none');
P.close(); process.exit(0);
