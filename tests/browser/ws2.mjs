// Event / competition workspace actions in a real browser (scratch :5091): approvals, settings validation + save, submissions
// open / close, QR dialog, archive / restore / publish, reviewer permissions.
import { open, ok, read, B } from '../lib/cdp.mjs';
const out = process.argv[2], EID = 'xmas';
const ev = () => read('GALLERY_EVENTS').find(e => e.event_id === EID);
const P = await open(out); await P.vp(1440, 900);
await P.login('SAMPLE-RS', `/admin/events/${EID}?tab=photos`); await P.wait(800);

// --- approvals inside the workspace ---
const pend0 = read('GALLERY_EVENT_SUBMISSIONS').filter(s => s.event_id === EID).flatMap(s => s.pending_images_json || []).length;
console.log('      pending photographs:', pend0);
await P.shot('w-photos');
if (pend0) {
  const h0 = read('GALLERY_REVIEW_HISTORY').length;
  ok('review full screen', (await P.click('.a-ws-act button', 'Review full screen')) === 'ok'); await P.wait(1200);
  await P.shot('w-fs');
  ok('approve from full screen', (await P.click('.a-fs-acts button', 'Approve')) === 'ok'); await P.wait(1600);
  ok('approval recorded in GALLERY_REVIEW_HISTORY', read('GALLERY_REVIEW_HISTORY').length > h0, read('GALLERY_REVIEW_HISTORY').length - h0);
  await P.ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await P.wait(500);
  if (await P.ev(`!!document.querySelector('.a-fs')`)) { await P.click('.a-fs-act', 'Back to gallery'); await P.wait(500); }
}
// reject with reason from the list (first approved → reject needs reason)
await P.go(`/admin/events/${EID}?tab=photos`, 2200);
await P.click('.a-stab', 'Approved'); await P.wait(600);
const nA = await P.ev(`document.querySelectorAll('.a-tiles .a-tile, .a-gal .a-tile, .a-tile').length`);
ok('approved tab lists photographs', nA > 0, nA);

// --- settings: validation + save ---
await P.go(`/admin/events/${EID}?tab=settings`, 2400);
await P.setVal('.a-mset input[maxlength="90"]', ''); await P.wait(200);
ok('unsaved changes shown after editing', (await P.text('.a-mh, .a-cfbar, .a-savebar')).includes('nsaved') || await P.ev(`!!document.querySelector('.a-cfbar button:not([disabled])')`));
await P.click('button', 'Save Changes'); await P.wait(900);
ok('empty name refused (validation)', (await P.text('.a-err, .a-ferr')).length > 0, (await P.text('.a-err, .a-ferr')).slice(0, 120));
await P.setVal('.a-mset input[maxlength="90"]', 'Christmas'); await P.setVal('.a-mset textarea[maxlength="240"]', 'Sharing the joy of the season, together. (edited)'); await P.wait(200);
await P.click('button', 'Save Changes'); await P.wait(2000);
ok('settings saved to GALLERY_EVENTS.json', ev().description.endsWith('(edited)'), ev().description);
ok('no unsaved changes after save', !(await P.text('.a-mh')).includes('Unsaved'));

// --- close / open submissions from the menu ---
const menu = async label => { await P.click('.a-mh button[aria-label="More actions"], .a-mh .a-ibtn, .a-mh button', '…') ; };
const act = async label => { await P.ev(`[...document.querySelectorAll('.a-mh button')].find(b => b.querySelector('svg') && b.textContent.trim() === '' && b.getAttribute('aria-haspopup') !== null || b.getAttribute('aria-label') === 'More actions')?.click()`); await P.wait(300);
  return P.click('.a-menu button, [role=menu] button, .a-mh-menu button', label); };
await P.go(`/admin/events/${EID}`, 2200);
let r = await act('Close submissions now'); ok('menu: close submissions', r === 'ok', r); await P.wait(300);
await P.click('.a-modal-act button', 'Close submissions'); await P.wait(1800);
ok('submission_end_at in the past', new Date(ev().submission_end_at) < new Date(), ev().submission_end_at);
const info = await (await fetch(B + `/api/submissions/info/event/${EID}`)).json();
ok('submission info says Closed', info.status === 'Closed', info.status + ' ' + (info.message || ''));
r = await act('Open submissions now'); await P.wait(300); await P.click('.a-modal-act button', 'Open'); await P.wait(1800);
ok('submissions reopened', new Date(ev().submission_end_at) > new Date() && new Date(ev().submission_start_at) <= new Date(), ev().submission_start_at + ' → ' + ev().submission_end_at);

// --- QR dialog ---
await P.go(`/admin/events/${EID}`, 2400);
ok('QR card on overview', (await P.ev('document.body.innerText')).includes('Submission QR Code'));
await P.click('button', 'Download QR Code'); await P.wait(900); await P.shot('w-qr');
const qrTxt = await P.text('.a-modal, .a-qr-dlg, [role=dialog]');
ok('QR dialog: PNG + SVG + copy link', /PNG/.test(qrTxt) && /SVG/.test(qrTxt) && /Copy/i.test(qrTxt), qrTxt.slice(0, 200));
ok('QR link is the permanent submission link', /\/employee\/upload\?event=xmas/.test(qrTxt) || /employee\/upload/.test(await P.ev(`document.querySelector('[role=dialog]')?.innerHTML || ''`)));
await P.ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await P.wait(300);
await P.click('.a-modal-act button, [role=dialog] button', 'Close'); await P.wait(300);

// --- archive / restore / publish ---
await P.go(`/admin/events/${EID}`, 2200);
r = await act('Archive'); ok('menu: archive', r === 'ok', r); await P.wait(400); await P.shot('w-archive-dlg');
await P.click('.a-modal-act button', 'Archive'); await P.wait(1800);
ok('publish_status = ARCHIVED', ev().publish_status === 'ARCHIVED', ev().publish_status);
const pubEv = await (await fetch(B + '/api/public/events')).json();
ok('archived event not on the public API', !pubEv.some(e => e.id === EID));
const inf2 = await (await fetch(B + `/api/submissions/info/event/${EID}`)).json();
ok('old QR link shows an archived message', inf2.status === 'Archived' && !!inf2.message, inf2.status + ' — ' + inf2.message);
ok('header shows Archived', (await P.text('.a-mh')).includes('Archived'), (await P.text('.a-mh')).slice(0, 120));
await P.shot('w-archived');
await P.go('/admin/events?f=archived', 2200);
ok('Archived tab lists it', (await P.text('.a-table tbody, .a-cards')).includes('Christmas'));
await P.go(`/admin/events/${EID}`, 2200);
r = await act('Restore from archive'); await P.wait(400); await P.click('.a-modal-act button', 'Restore'); await P.wait(1800);
ok('restored as UNPUBLISHED (not public)', ev().publish_status === 'UNPUBLISHED', ev().publish_status);
await P.click('.a-mh button', 'Publish'); await P.wait(500); await P.click('.a-modal-act button', 'Publish'); await P.wait(1800);
ok('published again', ev().publish_status === 'PUBLISHED', ev().publish_status);
ok('photographs and slug kept', ev().slug === 'christmas-2026' && read('GALLERY_EVENT_SUBMISSIONS').filter(s => s.event_id === EID).length > 0);

// --- reviewer permissions (DF: reviewer) ---
await P.login('SAMPLE-DF', `/admin/events/${EID}?tab=settings`); await P.wait(600);
await P.shot('w-reviewer-settings');
ok('reviewer: settings read-only', await P.ev(`[...document.querySelectorAll('.a-mset input, .a-mset textarea')].filter(i => !i.disabled && i.type !== 'search').length === 0 || !!document.querySelector('.a-mset .a-ro, .a-mset fieldset[disabled]')`));
await P.ev(`[...document.querySelectorAll('.a-mh button')].find(b => b.getAttribute('aria-label') === 'More actions')?.click()`); await P.wait(300);
ok('reviewer: no archive / publish actions', !/Archive|Unpublish/.test(await P.text('.a-menu, [role=menu], .a-mh-menu')) && !(await P.text('.a-mh button')).includes('Publish'));
const deny = await fetch(B + `/api/records/event/${EID}/archive`, { method: 'POST' });
ok('anonymous archive refused', deny.status === 401, deny.status);
console.log('browser errors:', P.errs.filter(e => !/beforeunload|401/.test(e)).join('\n  ') || 'none');
P.close(); process.exit(0);
