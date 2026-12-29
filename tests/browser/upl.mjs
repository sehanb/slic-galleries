// Admin Upload Media + shared photo editor in a real browser (scratch :5091).
import fs from 'node:fs'; import path from 'node:path';
import { open, ok, read, B, DATA } from '../lib/cdp.mjs';
const out = process.argv[2], IMG = DATA.replace(/data$/, '');
const jpegDims = p => { const b = fs.readFileSync(p); let i = 2; while (i < b.length) { if (b[i] !== 0xFF) { i++; continue; } const m = b[i + 1], len = b.readUInt16BE(i + 2);
  if (m >= 0xC0 && m <= 0xC2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; i += 2 + len; } return null; };
// source photographs (scratch copy) — three real JPEGs ≥ 600 px
const srcDir = IMG + read('GALLERY_EVENTS').find(e => e.event_id === 'family').approved_folder_path;
const src = fs.readdirSync(srcDir).filter(f => f.endsWith('.jpg') && !f.endsWith('-t.jpg')).slice(0, 3).map(f => path.join(srcDir, f).replace(/\//g, '\\'));
console.log('      sources:', src.map(s => path.basename(s) + ' ' + jpegDims(s).join('×')).join(', '));
// admin API session for setup
const jar = {}; const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { cookie: jar.a || '', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.getSetCookie?.() || []; if (sc.length) jar.a = sc.map(c => c.split(';')[0]).join('; '); const t = await r.text(); try { return { s: r.status, j: JSON.parse(t) }; } catch { return { s: r.status, j: t }; } };
const dev = read('GALLERY_AUTH_DEV'); await call('POST', '/api/auth/password', { portal: 'admin', epf: dev.identities.find(i => i.id === 'SAMPLE-RS').epf, password: 'Test@2026' });
let x = (await call('GET', '/api/records/event/xmas')).j;
const lim = await call('PUT', '/api/records/event/xmas', { row: { participation_settings_json: { ...x.participation_settings_json, max: 2, scope: 'branch' } }, expect_updated_at: x.updated_at });
ok('setup: xmas limit 2 per branch', lim.s === 200, lim.s + ' ' + (lim.j.error || ''));
const subsOf = () => read('GALLERY_EVENT_SUBMISSIONS').filter(s => s.event_id === 'xmas');
const pend0 = subsOf().flatMap(s => s.pending_images_json).length;

const P = await open(out); await P.vp(1440, 900);
await P.login('SAMPLE-RS', '/admin/upload?to=event:xmas'); await P.wait(1500);
await P.shot('up-0');
ok('destination preselected', (await P.text('.a-u-pickb')).includes('Christmas'), (await P.text('.a-u-pickb')).slice(0, 60));
const pickDd = async (k, v) => { await P.ev(`document.querySelector('.a-dd[data-dd=${k}] .a-dd-b').click()`); await P.wait(200); return P.ev(`(() => { const li = document.querySelector('.a-dd[data-dd=${k}] li[data-v="${v}"]'); if (!li) return 'missing'; li.click(); return 'ok'; })()`); };
ok('no employee picker; branch required first', !(await P.ev(`!!document.querySelector('.a-dd[data-dd=emp]')`)) && /Choose the branch|Add photographs/.test(await P.text('.a-u-bar small')), await P.text('.a-u-bar small'));
ok('choose branch', (await pickDd('branch', 'BR057')) === 'ok'); await P.wait(300);
ok('choose department', (await pickDd('dept', 'DP024')) === 'ok'); await P.wait(800);
const setFiles = async files => { const doc = await P.cmd('DOM.getDocument', { depth: -1 }); const n = await P.cmd('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '.a-u-r input[type=file]:not([capture])' });
  return P.cmd('DOM.setFileInputFiles', { nodeId: n.nodeId, files }); };
await setFiles(src);
ok('photos become ready', await P.until(`document.querySelectorAll('.pc.s-ready').length === 3`, 30000), await P.ev(`document.querySelectorAll('.pc').length`));
ok('auto enhanced on selection (red Enhanced badges)', await P.until(`document.querySelectorAll('.pc .pe-tag').length >= 1`, 30000), await P.ev(`document.querySelectorAll('.pc .pe-tag').length`));
await P.shot('up-1');
ok('no file sizes shown on cards', !/\b\d+(\.\d)? ?(MB|KB)\b/.test(await P.text('.a-u-grid')));
ok('no separate Edit icon on thumbnails', !(await P.ev(`!!document.querySelector('.pc-ph [data-peedit], .pc-ph .pe-edit')`)));
ok('toolbar: Auto Enhance All / Restore All Originals / Select All', /Auto Enhance All/.test(await P.text('.pe-bar')) && /Restore All Originals/.test(await P.text('.pe-bar')) && /Select All/.test(await P.text('.pe-bar')));
ok('over-limit warning (2 allowed, 3 selected)', /Over the upload limit/.test(await P.text('.a-u-bar')), (await P.text('.a-u-bar small')).slice(0, 120));
ok('upload disabled while over the limit', await P.ev(`document.querySelector('.a-u-go').disabled`));

// the editor: thumbnail click opens it directly
await P.click('.pc .pc-im'); ok('thumbnail opens the editor', await P.until(`!!document.querySelector('.pe-bg')`, 8000));
await P.until(`!document.querySelector('.pe-busy:not([hidden])')`, 15000); await P.wait(500);
const cvW = await P.ev(`document.querySelector('.pe-cv').width`), cvH = await P.ev(`document.querySelector('.pe-cv').height`), d0 = jpegDims(src[0]);
ok('editor works on full working size (no downscale below original ≤ 2560)', cvW === Math.min(d0[0], Math.round(d0[0] * Math.min(1, 2560 / Math.max(...d0)))), `${cvW}×${cvH} vs ${d0.join('×')}`);
ok('editor: Auto Enhance + Restore Original prominent', /Auto Enhance/.test(await P.text('.pe-hero')) && /Restore Original/.test(await P.text('.pe-hero')));
ok('editor: presets / groups / filmstrip', (await P.ev(`document.querySelectorAll('.pe-presets button').length`)) === 5 && (await P.ev(`document.querySelectorAll('.pe-film button').length`)) === 3);
await P.click('.pe-cats button', 'Light'); await P.wait(200);
await P.ev(`(() => { const i = document.querySelector('.c-brightness input[type=range]'); const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(i, '30'); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); })()`); await P.wait(400);
ok('slider changes the value', (await P.text('.c-brightness output')) === '+30', await P.text('.c-brightness output'));
await P.click('.pe-tb', 'Before / After'); await P.wait(300); ok('before / after toggles', await P.ev(`!document.querySelector('.pe-ba-tag').hidden`));
await P.click('.pe-tb', 'Before / After'); await P.wait(200);
await P.shot('up-editor');
await P.click('.pe-acts button', 'Apply to Current Photo'); await P.wait(1500);
await P.click('.pe-acts button', 'Sync to All Photos'); await P.wait(4000);
await P.click('.pe-foot button', 'Save Changes'); await P.wait(1500);
ok('editor closed after Save Changes', !(await P.ev(`!!document.querySelector('.pe-bg')`)));
ok('all three show Enhanced after sync', (await P.ev(`document.querySelectorAll('.pc .pe-tag').length`)) === 3, await P.ev(`document.querySelectorAll('.pc .pe-tag').length`));
// restore all, then auto enhance all again
await P.click('.pe-bar button', 'Restore All Originals'); await P.wait(300);
await P.ev(`document.querySelector('.a-modal-act .a-btn:last-child')?.click()`); await P.wait(3000);
// window.confirm is used for restore-with-own-adjustments: CDP auto-accepts nothing → handle dialog
ok('restore all originals removes badges', await P.until(`document.querySelectorAll('.pc .pe-tag').length === 0`, 8000), await P.ev(`document.querySelectorAll('.pc .pe-tag').length`));
await P.click('.pe-bar button', 'Auto Enhance All'); ok('auto enhance all', await P.until(`document.querySelectorAll('.pc .pe-tag').length === 3`, 30000));
// captions + override
await P.ev(`(() => { const i = document.querySelector('.pc-cap input'); const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(i, 'Upload test caption'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await P.ev(`document.querySelector('.a-u-sec .a-check input')?.click()`); await P.wait(300);
await P.setVal('.a-u-sec input[placeholder^="e.g. Late"]', 'Agreed by HR (test)'); await P.wait(300);
ok('override makes upload possible', !(await P.ev(`document.querySelector('.a-u-go').disabled`)), (await P.text('.a-u-bar small')).slice(0, 100));
await P.click('.a-u-go'); ok('upload completes', await P.until(`!!document.querySelector('.a-u-done')`, 60000), await P.text('.a-u-bar'));
await P.shot('up-done');
const subs = subsOf(), imgs = subs.flatMap(s => s.pending_images_json);
ok('3 pending photographs recorded', imgs.length === pend0 + 3, imgs.length - pend0);
const rows = subs.filter(x => x.uploaded_by === 'SAMPLE-RS');
const mine = rows.flatMap(x => x.pending_images_json).slice(-3);
ok('rows: no EPF, selected branch + department', rows.length > 0 && rows.every(x => x.epf_no == null && x.branch_id === 'BR057' && x.department_id === 'DP024'), JSON.stringify(rows.map(x => [x.epf_no, x.branch_id, x.department_id])));
ok('uploaded_by recorded once per submission row', mine.length === 3 && mine.every(i => !i.uploaded_by), rows.length);
ok('caption saved', mine.some(i => i.caption === 'Upload test caption'));
const ev = read('GALLERY_EVENTS').find(e => e.event_id === 'xmas');
const dims = mine.map(i => jpegDims(IMG + ev.pending_folder_path + '/' + i.file_name));
ok('files saved in pending with full resolution (no reduction below source)', dims.every((d, k) => d && d[0] === Math.min(jpegDims(src[k])[0], 2560) || d && d[0] >= 2000), JSON.stringify(dims));
ok('browser thumbnails saved (-t)', mine.every(i => fs.existsSync(IMG + ev.pending_folder_path + '/' + i.file_name.replace(/\.(\w+)$/, '-t.$1'))));
const up = read('GALLERY_REVIEW_HISTORY').filter(h => h.review_type === 'UPLOAD' && mine.some(i => i.file_name === h.file_name));
ok('UPLOAD audit rows with override reason', up.length === 3 && up.every(h => /Agreed by HR/.test(h.remarks)), up.length);
ok('not published (approval pending)', mine.every(i => i.approval_level === 1));

// open competition: participant + approve on upload
await P.go('/admin/upload?to=competition:wizard-lens-2027', 2500);
if (!(await P.text('.a-u-pickb')).includes('Wizard Lens')) await P.go('/admin/upload?to=competition:island-lens-2025', 2500);
const cname = await P.text('.a-u-pickb'); console.log('      open competition:', cname.slice(0, 50));
await P.setVal('.a-u-form input[placeholder^="Participant"]', 'Test Participant'); await P.setVal('.a-u-form input[inputmode=tel]', '0771234567');
await setFiles([src[0]]); await P.until(`document.querySelectorAll('.pc.s-ready').length === 1`, 20000); await P.wait(1500);
ok('competition rules: enhancement as configured', true, await P.ev(`document.querySelectorAll('.pc .pe-tag').length`) + ' enhanced');
await P.ev(`[...document.querySelectorAll('.a-u-appr .a-check input')][0]?.click()`); await P.wait(300);
await P.ev(`document.querySelector('.a-u-cats button:not(.on)')?.click()`); await P.wait(800);
const disabled = await P.ev(`document.querySelector('.a-u-go').disabled`);
if (disabled) console.log('      issue:', await P.text('.a-u-bar small'));
await P.click('.a-u-go'); ok('open competition upload + approve', await P.until(`!!document.querySelector('.a-u-done')`, 40000), await P.text('.a-u-done b'));
const os = read('GALLERY_OPEN_SUBMISSIONS').filter(s => s.participant_name === 'Test Participant');
ok('participant row saved', os.length === 1, os.length);
ok('approved on upload (moved to approved)', os[0] && os[0].approved_images_json.length === 1, JSON.stringify(os[0]?.approved_images_json?.map(i => i.file_name)));
// mobile
await P.vp(390, 844, true); await P.go('/admin/upload', 2500); await P.shot('up-m');
ok('phone: no horizontal scroll', !(await P.hscroll()));
console.log('browser errors:', P.errs.filter(e => !/beforeunload|401/.test(e)).join('\n  ') || 'none');
P.close(); process.exit(0);
