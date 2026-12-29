// Website Content in a real browser (scratch :5091): tabs, settings, slides, preview, manual photographs, custom image,
// order, publish → GALLERY_WEBSITE_CONTENT.json + public API.
import fs from 'node:fs'; import path from 'node:path';
import { open, ok, read, B, DATA } from '../lib/cdp.mjs';
const out = process.argv[2], IMG = DATA.replace(/data$/, '');
const row = k => read('GALLERY_WEBSITE_CONTENT').find(r => r.page_key === k);
const h0 = row('HOME');
const P = await open(out); await P.vp(1440, 900);
await P.login('SAMPLE-RS', '/admin/homepage'); await P.ev(`localStorage.removeItem('slic.admin.websiteDraft')`); await P.go('/admin/homepage', 3500);
await P.shot('wc-home');
ok('three page tabs', (await P.ev(`document.querySelectorAll('.wc-tabs button').length`)) === 3, await P.text('.wc-tabs'));
ok('Published state', (await P.text('.a-head')).includes('Published'));
const nSl = await P.ev(`document.querySelectorAll('.wc-slide').length`); ok('home slides listed', nSl >= 1, nSl);
ok('slide rows show photograph counts', /\d+ photographs?/.test(await P.text('.wc-slides')), (await P.text('.wc-slides')).slice(0, 120));
ok('live preview renders a slide', await P.until(`document.querySelectorAll('.wc-pv-grid img').length > 0`, 8000), await P.ev(`document.querySelectorAll('.wc-pv-grid img').length`));
await P.click('.wc-pv-head button', 'Mobile'); await P.wait(300); ok('mobile preview', await P.ev(`!!document.querySelector('.wc-frame.mobile')`)); await P.shot('wc-mobilepv'); await P.click('.wc-pv-head button', 'Desktop');
// settings change → unpublished changes
await P.setVal('.wc-grid3 select:nth-of-type(1)', 'RANDOM'); await P.ev(`(() => { const s = document.querySelectorAll('.wc-grid3 select')[1]; const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, '6'); s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await P.wait(800);
ok('unpublished changes shown', (await P.text('.a-head')).includes('Unpublished changes'));
// slide options + reorder
await P.click('.wc-slide button[aria-label="Slide options"]'); await P.wait(300);
await P.setVal('.wc-slide-more input', 'Test label'); await P.wait(500);
ok('wording override applied', (await P.text('.wc-slide')).includes('Test label'));
if (nSl > 1) { const first = await P.text('.wc-slide:nth-child(2) .wc-slide-t b'); await P.click('.wc-slide:nth-child(2) button[aria-label="Move up"]'); await P.wait(400);
  ok('slide moved up', (await P.text('.wc-slide:first-child .wc-slide-t b')) === first, first); }
// switch a slide off → preview count drops
const showing0 = await P.text('.wc-h3 .a-count');
await P.ev(`document.querySelector('.wc-slide .a-switch input').click()`); await P.wait(1200);
ok('switching a slide off updates the count', (await P.text('.wc-h3 .a-count')) !== showing0, showing0 + ' → ' + await P.text('.wc-h3 .a-count'));
await P.ev(`document.querySelector('.wc-slide .a-switch input').click()`); await P.wait(1000);
// manual: add photographs to the selected slide
await P.ev(`[...document.querySelectorAll('.wc-slide')].find(li => !li.classList.contains('off') && /d+ photograph/.test(li.textContent))?.querySelector('.wc-slide-t').click()`); await P.wait(300);
await P.click('.wc-picked-act button', 'Add photographs'); ok('picker opens', await P.until(`document.querySelectorAll('.wc-m-grid input').length > 0`, 8000));
await P.shot('wc-picker');
await P.ev(`[...document.querySelectorAll('.wc-m-grid input:not([disabled])')].slice(0, 2).forEach(i => i.click())`); await P.wait(300);
await P.click('.wc-modal .a-modal-act button', 'Add'); await P.wait(1200);
const nPick = await P.ev(`document.querySelectorAll('.wc-thumbs li').length`); ok('chosen photographs listed with thumbnails', nPick >= 2 && await P.ev(`document.querySelectorAll('.wc-thumbs img').length`) >= 2, nPick);
await P.ev(`document.querySelectorAll('.wc-thumbs button[aria-label="Move later"]')[0]?.click()`); await P.wait(400);
// custom promotional image
const srcDir = IMG + read('GALLERY_EVENTS').find(e => e.event_id === 'family').approved_folder_path, jpg = path.join(srcDir, fs.readdirSync(srcDir).find(f => f.endsWith('.jpg') && !f.endsWith('-t.jpg'))).replace(/\//g, '\\');
const doc = await P.cmd('DOM.getDocument', { depth: -1 }), n = await P.cmd('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '.wc-upl input[type=file]' });
await P.cmd('DOM.setFileInputFiles', { nodeId: n.nodeId, files: [jpg] }); await P.wait(2500);
ok('promotional image uploaded to images/website-sliders', (await P.text('.wc-thumbs')).includes('Promotional') && fs.readdirSync(IMG + 'images/website-sliders/home').length > 0, (await P.text('.wc-thumbs')).slice(0, 80));
await P.shot('wc-picked');
// draft in this browser
await P.click('.wc-actions button', 'Save draft'); await P.wait(300);
ok('draft saved in this browser only', !!(await P.ev(`localStorage.getItem('slic.admin.websiteDraft')`)) && JSON.stringify(row('HOME')) === JSON.stringify(h0));
await P.go('/admin/homepage', 3000); ok('draft restored after reload', (await P.text('.a-head')).includes('Unpublished changes'));
// publish
await P.click('.wc-actions button', 'Publish changes'); await P.wait(500); await P.shot('wc-publish');
await P.click('.a-modal-act button', 'Publish changes'); await P.wait(2500);
const h1 = row('HOME');
ok('published to GALLERY_WEBSITE_CONTENT.json', h1.updated_at !== h0.updated_at && h1.slider_settings_json.selection === 'RANDOM' && +h1.slider_settings_json.max_photos === 6, JSON.stringify(h1.slider_settings_json));
ok('references, not copies', h1.slider_images_json.every(i => i.source_type === 'CUSTOM' ? !!i.slide_id : !!i.source_id && !!i.file_name));
ok('custom image reference saved', h1.slider_images_json.some(i => i.source_type === 'CUSTOM'));
ok('wording override saved', JSON.stringify(h1.featured_content_json).includes('Test label'));
const pub = await (await fetch(B + '/api/public/content/HOME')).json();
const cs = h1.slider_images_json.find(i => i.source_type === 'CUSTOM'), csl = h1.featured_content_json.slides.find(x => x.slide_id === cs.slide_id);
ok('public API serves the published slides (custom image on its slide when that slide is on)', pub.slides.length >= 1 && !!csl && (csl.enabled === false || pub.slides.some(x => x.photos.some(p => /website-sliders/.test(p.url)))), pub.slides.length + ' slides · custom on ' + cs.slide_id + (csl?.enabled === false ? ' (off)' : ''));
ok('state back to Published', (await P.text('.a-head')).includes('Published') && !(await P.text('.a-head')).includes('Unpublished'));
// open / internal tabs
await P.click('.wc-tabs button', 'Open Competitions'); await P.wait(1500); await P.shot('wc-open');
ok('open competitions tab: competition slides only', (await P.text('.wc-slides')).includes('Open competition') && !(await P.text('.wc-slides')).includes('Event ·'));
await P.click('.wc-tabs button', 'Internal Competitions'); await P.wait(1500);
ok('internal competitions tab', (await P.ev(`!!document.querySelector('.wc.wc-int')`)));
// public home page shows it
await P.go('/', 3500); await P.shot('wc-public');
ok('public home page renders the slider', (await P.ev(`document.querySelectorAll('.stage img, .collage img, .hs img').length`)) > 0);
// reviewer: view only
await P.login('SAMPLE-DF', '/admin/homepage'); await P.wait(1500);
ok('reviewer: view only', /can view the website content/.test(await P.ev('document.body.innerText')) || (await P.ev('location.pathname')) === '/admin/dashboard', await P.ev('location.pathname'));
await P.login('SAMPLE-RS', '/admin/homepage'); await P.vp(390, 844, true); await P.go('/admin/homepage', 3000); await P.shot('wc-m');
ok('phone: no horizontal scroll', !(await P.hscroll()));
console.log('browser errors:', P.errs.filter(e => !/beforeunload|401/.test(e)).join('\n  ') || 'none');
P.close(); process.exit(0);
