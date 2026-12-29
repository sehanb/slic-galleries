// Creation wizard in a real browser (scratch :5091): validation, three steps, create event + competitions, draft, QR dialog.
import fs from 'node:fs';
import { open, ok, read, DATA } from '../lib/cdp.mjs';
const out = process.argv[2], IMG = DATA.replace(/data$/, '');
const P = await open(out); await P.vp(1440, 900);
await P.login('SAMPLE-RS', '/admin/create/event'); await P.wait(800);
await P.ev(`localStorage.clear()`); await P.go('/admin/create/event', 2200);
await P.shot('wz-1');
ok('step 1 of 3 shown', (await P.text('.a-wiz-head')).includes('Step 1 of 3'), await P.text('.a-wiz-head p'));
ok('fit-to-screen: footer visible without scrolling', await P.ev(`(() => { const b = document.querySelector('.a-wiz-bar').getBoundingClientRect(); return b.bottom <= innerHeight + 1 && b.top > 0; })()`));
// validation: no name
await P.click('.a-wiz-bar button', 'Continue'); await P.wait(500);
ok('continue without a name is refused', (await P.text('.a-err')).includes('name'), (await P.text('.a-err')).slice(0, 100));
await P.setVal('.a-wiz input[maxlength="90"]', 'Wizard Test Event'); await P.wait(200);
ok('web address follows the name', await P.ev(`document.querySelector('.a-url-in input').value`) === 'wizard-test-event');
// closing before opening refused
const dts = await P.ev(`[...document.querySelectorAll('.a-wiz input[type="datetime-local"]')].map(i => i.value)`);
console.log('      submission period:', dts.join(' → '));
if (dts.length >= 2) {
  await P.ev(`(() => { const L = document.querySelectorAll('.a-wiz input[type="datetime-local"]'); const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(L[1], L[0].value.slice(0, 10) + 'T08:00'); L[1].dispatchEvent(new Event('input', { bubbles: true })); L[1].dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await P.click('.a-wiz-bar button', 'Continue'); await P.wait(500);
  ok('closing before opening refused', /later|after|before/i.test(await P.text('.a-err')), (await P.text('.a-err')).slice(0, 120));
  await P.ev(`(() => { const L = document.querySelectorAll('.a-wiz input[type="datetime-local"]'); const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(L[1], ${JSON.stringify(dts[1] || '')}); L[1].dispatchEvent(new Event('input', { bubbles: true })); L[1].dispatchEvent(new Event('change', { bubbles: true })); })()`);
}
await P.click('.a-wiz-bar button', 'Continue'); await P.wait(700);
ok('step 2', (await P.text('.a-wiz-head p')).includes('Step 2 of 3'), await P.text('.a-wiz-head p'));
await P.shot('wz-2');
await P.click('.a-wiz-bar button', 'Continue'); await P.wait(900);
ok('step 3 appearance + readiness', (await P.text('.a-wiz-head p')).includes('Step 3 of 3') && (await P.text('.a-ready')).includes('Ready to create'), (await P.text('.a-ready header')).slice(0, 80));
await P.shot('wz-3');
await P.click('.a-ready button', 'Review configuration'); await P.wait(400); await P.shot('wz-review');
ok('review drawer', (await P.text('.a-drw')).includes('Wizard Test Event'));
await P.click('.a-drw button[aria-label=Close]'); await P.wait(200);
ok('autosave in this browser', !!(await P.ev(`localStorage.getItem('slic.admin.wizard.event')`)));
await P.click('.a-wiz-bar button', 'Create Event'); await P.wait(2500);
const e = read('GALLERY_EVENTS').find(x => x.event_id === 'wizard-test-event');
ok('event created in GALLERY_EVENTS.json as DRAFT', e && e.publish_status === 'DRAFT', e?.publish_status);
ok('mandatory dates stored', !!(e?.submission_start_at && e?.submission_end_at), e?.submission_start_at + ' → ' + e?.submission_end_at);
ok('approval folders created', ['pending', 'approved', 'rejected'].every(f => fs.existsSync(IMG + e.pending_folder_path.replace('/pending', '/' + f))));
ok('creator is the default reviewer', JSON.stringify(e.participation_settings_json.reviewers) === '["SAMPLE-RS"]', JSON.stringify(e.participation_settings_json.reviewers));
ok('QR dialog after creating', (await P.text('[role=dialog]')).includes('QR'), (await P.text('[role=dialog]')).slice(0, 80));
await P.shot('wz-qr');
ok('wizard progress cleared', !(await P.ev(`localStorage.getItem('slic.admin.wizard.event')`)));
// duplicate web address
await P.go('/admin/create/event', 2000);
await P.setVal('.a-wiz input[maxlength="90"]', 'Wizard Test Event'); await P.click('.a-wiz-bar button', 'Save draft'); await P.wait(1500);
ok('used web address refused', (await P.text('.a-err, .a-toast, [role=status]')).includes('already used'), (await P.text('.a-err')).slice(0, 100));
await P.ev(`localStorage.clear()`);

// open competition through all steps with judging
await P.go('/admin/create/open', 2200);
ok('open competition wizard', (await P.text('h1')).includes('Create Open Competition'), await P.text('h1'));
await P.setVal('.a-wiz input[maxlength="90"]', 'Wizard Lens 2027'); await P.wait(200);
await P.click('.a-wiz-bar button', 'Continue'); await P.wait(700);
await P.shot('wz-c2');
ok('competition step 2 includes judging', (await P.ev('document.querySelector(".a-wiz-body").innerText')).includes('Judging'));
await P.click('.a-wiz-bar button', 'Continue'); await P.wait(700);
await P.click('.a-wiz-bar button', 'Create Competition'); await P.wait(2500);
const c = read('GALLERY_COMPETITIONS').find(x => x.competition_id === 'wizard-lens-2027');
ok('open competition created (DRAFT, OPEN)', c && c.publish_status === 'DRAFT' && c.competition_type === 'OPEN', c?.competition_type);
ok('judging configuration saved', !!c?.judging_settings_json?.method, JSON.stringify(c?.judging_settings_json).slice(0, 120));
ok('folders under open-competitions', fs.existsSync(IMG + 'images/open-competitions/wizard-lens-2027/pending'));

// draft from step 1 (internal)
await P.go('/admin/create/internal', 2200); await P.setVal('.a-wiz input[maxlength="90"]', 'Wizard Draft Internal'); await P.click('.a-wiz-bar button', 'Save draft'); await P.wait(2200);
const d = read('GALLERY_COMPETITIONS').find(x => x.competition_id === 'wizard-draft-internal');
ok('draft saved and opened in settings', d && d.competition_type === 'INTERNAL' && (await P.ev('location.search')).includes('tab=settings'), await P.ev('location.pathname'));
// permissions: publisher has no create
await P.login('SAMPLE-DF', '/admin/create/event'); await P.wait(500);
ok('reviewer cannot create', !(await P.ev(`!!document.querySelector('.a-wiz')`)), await P.ev('location.pathname'));
// mobile layout
await P.login('SAMPLE-RS', '/admin/create/event'); await P.vp(390, 844, true); await P.go('/admin/create/event', 2200); await P.shot('wz-m1');
ok('mobile: no horizontal scroll', !(await P.hscroll()));
console.log('browser errors:', P.errs.filter(e => !/beforeunload|401|409/.test(e)).join('\n  ') || 'none');
P.close(); process.exit(0);
