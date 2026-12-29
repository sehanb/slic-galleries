// Standalone approval pages in a real browser (scratch :5091).
import fs from 'node:fs';
import { open, ok, read, B, DATA } from '../lib/cdp.mjs';
const out = process.argv[2], IMG = DATA.replace(/data$/, '');
// a fresh pending photograph through the employee API (scratch data)
const jar = {}; const call = async (who, m, p, body, form) => { const r = await fetch(B + p, { method: m, headers: { cookie: jar[who] || '', ...(body ? { 'content-type': 'application/json' } : {}) }, body: form || (body ? JSON.stringify(body) : undefined) });
  const sc = r.headers.getSetCookie?.() || []; if (sc.length) jar[who] = sc.map(c => c.split(';')[0]).join('; '); const t = await r.text(); try { return { s: r.status, j: JSON.parse(t) }; } catch { return { s: r.status, j: t }; } };
const dev = read('GALLERY_AUTH_DEV'), df = dev.identities.find(i => i.id === 'SAMPLE-DF');
const otp = await call('emp', 'POST', '/api/auth/otp/request', { portal: 'employee', epf: df.epf, contact: df.email });
await call('emp', 'POST', '/api/auth/otp/verify', { portal: 'employee', challenge_id: otp.j.challenge_id, code: otp.j.dev_code });
const ev = read('GALLERY_EVENTS').find(e => e.event_id === 'xmas'), jpgDir = IMG + ev.approved_folder_path, jpg = fs.readdirSync(jpgDir).find(f => f.endsWith('.jpg') && !f.endsWith('-t.jpg'));
for (const w of ['admin']) await call(w, 'POST', '/api/auth/password', { portal: 'admin', epf: dev.identities.find(i => i.id === 'SAMPLE-RS').epf, password: 'Test@2026' });
const cur = (await call('admin', 'GET', '/api/records/event/xmas')).j;
const opn = await call('admin', 'PUT', '/api/records/event/xmas', { row: { submission_start_at: '2020-01-01T00:00', submission_end_at: '2099-01-01T00:00', participation_settings_json: { ...cur.participation_settings_json, max: 50 } }, expect_updated_at: cur.updated_at });
ok('setup: submissions opened by admin', opn.s === 200, opn.s + ' ' + (opn.j.error || ''));
const f = new FormData(); for (let i = 0; i < 2; i++) f.append('photo', new Blob([fs.readFileSync(jpgDir + '/' + jpg)], { type: 'image/jpeg' }), 'x.jpg');
f.append('photos', JSON.stringify([{ caption: 'Approval test A' }, { caption: 'Approval test B' }]));
const up = await call('emp', 'POST', '/api/submissions/event/xmas', null, f);
ok('setup: 2 pending photographs uploaded', up.s === 200, up.s + ' ' + (up.j.error || ''));
const pendingOf = () => read('GALLERY_EVENT_SUBMISSIONS').filter(s => s.event_id === 'xmas').flatMap(s => s.pending_images_json || []).length;
const p0 = pendingOf(); console.log('      pending now:', p0);

const P = await open(out); await P.vp(1440, 900);
await P.login('SAMPLE-RS', '/admin/approvals/events'); await P.wait(1200);
await P.shot('ap-events');
ok('event approvals: pending tab lists Christmas', (await P.text('.a-acgrid')).includes('Christmas'));
ok('pending chip in header', /pending/.test(await P.text('.a-head')), await P.text('.a-head-chip'));
ok('three Show tabs with counts', (await P.ev(`document.querySelectorAll('.a-stabs .a-stab').length`)) === 3);
await P.click('.a-stab', 'All events'); await P.wait(400);
const nAll = await P.ev(`document.querySelectorAll('.a-acgrid .a-ac').length`); ok('All events tab', nAll >= 10, nAll);
await P.setVal('.a-tbar input', 'christ'); await P.wait(400);
ok('search filters cards', (await P.ev(`document.querySelectorAll('.a-acgrid .a-ac').length`)) < nAll);
await P.setVal('.a-tbar input', ''); await P.click('.a-stab', 'Pending approvals'); await P.wait(300);
await P.click('.a-ac a', 'Review photos'); await P.wait(2200);
ok('event review page', (await P.ev('location.pathname')) === '/admin/approvals/event/xmas' && (await P.text('.a-aphead h1')) === 'Christmas', await P.ev('location.pathname'));
await P.shot('ap-event');
ok('start review opens full screen', (await P.click('.a-aphead button', 'Start review')) === 'ok' && await P.until(`!!document.querySelector('.a-fs')`, 4000));
// keyboard: A approves
await P.ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))`); await P.wait(1500);
ok('keyboard A approves (pending −1)', pendingOf() === p0 - 1, pendingOf());
// reject with reason
await P.click('.a-fs-acts button', 'Reject'); await P.wait(500); await P.shot('ap-reject');
const sheet = await P.text('.a-fs-sheet, .a-fs-ask, form');
ok('reject asks for a reason', /reason|Reason|quality/i.test(sheet), sheet.slice(0, 120));
await P.ev(`[...document.querySelectorAll('.a-fs-opts label')].find(x => /quality/i.test(x.textContent))?.querySelector('input').click()`); await P.wait(300);
await P.ev(`(() => { const f = document.querySelector('form'); f && f.requestSubmit(); })()`); await P.wait(1600);
const rej = read('GALLERY_EVENT_SUBMISSIONS').filter(s => s.event_id === 'xmas').flatMap(s => s.rejected_images_json || []);
ok('rejection saved with reason', rej.some(i => /quality/i.test(JSON.stringify(i))) || read('GALLERY_REVIEW_HISTORY').some(h => h.decision === 'REJECTED' && /quality/i.test(h.remarks || '')), rej.length);
await P.ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await P.wait(500);
if (await P.ev(`!!document.querySelector('.a-fs')`)) { await P.click('.a-fs-act', 'Back to gallery'); await P.wait(500); }
// history panel on an item
await P.click('.a-stab', 'Rejected'); await P.wait(500);
ok('rejected tab lists the photograph', (await P.ev(`document.querySelectorAll('.a-tile').length`)) >= 1);
// reopen (undo) via bulk
await P.ev(`document.querySelector('.a-tile .a-tile-chk input')?.click()`); await P.wait(300);
ok('bulk bar appears', (await P.text('.a-bulk')).includes('1 selected'));
await P.click('.a-bulk button', 'Reopen'); await P.wait(1800);
ok('reopened → pending again', pendingOf() >= 1, pendingOf());

// competition approvals
await P.go('/admin/approvals/competitions', 2600); await P.shot('ap-comps');
ok('competition approvals: Open / Internal switch', (await P.text('.a-ctseg')).includes('Open Competitions') && (await P.text('.a-ctseg')).includes('Internal Competitions'));
const oc = await P.text('.a-acgrid'); ok('open competitions listed with stage', /Road Safety|Island/.test(oc) && /Final winners|Results|Entry approval|Preview/.test(oc), oc.slice(0, 160));
await P.click('.a-ctseg button', 'Internal Competitions'); await P.wait(1200);
ok('internal competitions listed', /Staff|Christmas Decor|Innovation|Vesak/.test(await P.text('.a-acgrid')), (await P.text('.a-acgrid')).slice(0, 120));
ok('ct in URL', (await P.ev('location.search')) === '?ct=internal');
await P.click('.a-ac a'); await P.wait(2200);
ok('card opens the competition workspace', /\/admin\/competitions\//.test(await P.ev('location.pathname')), await P.ev('location.pathname + location.search'));
// all photographs
await P.go('/admin/approvals/all', 4000); await P.shot('ap-all');
ok('all photographs queue', (await P.ev(`document.querySelectorAll('.a-tile').length`)) >= 1, await P.ev(`document.querySelectorAll('.a-tile').length`));
// legacy competition approval link
await P.go('/admin/approvals/competition/road-safety-art-2026/winners', 2200);
ok('older approval links redirect', (await P.ev('location.search')).includes('tab=judging'), await P.ev('location.search'));
// phone
await P.login('SAMPLE-RS', '/admin/approvals/events'); await P.vp(390, 844, true); await P.go('/admin/approvals/events', 2200); await P.shot('ap-m');
ok('phone: no horizontal scroll', !(await P.hscroll()));
console.log('browser errors:', P.errs.filter(e => !/beforeunload|401/.test(e)).join('\n  ') || 'none');
P.close(); process.exit(0);
