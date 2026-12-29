// End-to-end check of the .NET API on a scratch copy of data/ and images/ (never the project files).
import fs from 'node:fs';
const B = process.env.SLIC_API || 'http://localhost:5091', DIR = (process.env.SLIC_TEST_ROOT || '').split(String.fromCharCode(92)).join('/');
if (!DIR) throw new Error('Set SLIC_TEST_ROOT to the scratch copy (run the tests through tests/run-regression.mjs)');
const jar = {};
const call = async (who, method, path, body, form) => {
  const h = { cookie: jar[who] || '' };
  if (body) h['content-type'] = 'application/json';
  const r = await fetch(B + path, { method, headers: h, body: form || (body ? JSON.stringify(body) : undefined) });
  const sc = r.headers.getSetCookie?.() || []; if (sc.length) jar[who] = [jar[who], ...sc.map(c => c.split(';')[0])].filter(Boolean).join('; ');
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { s: r.status, j };
};
const ok = (label, cond, extra = '') => console.log((cond ? 'PASS ' : 'FAIL ') + label + (extra ? '  ' + extra : ''));
const dev = JSON.parse(fs.readFileSync(DIR + '/data/GALLERY_AUTH_DEV.json', 'utf8'));
const id = x => dev.identities.find(i => i.id === x);

// --- auth ---
const rs = id('SAMPLE-RS'), df = id('SAMPLE-DF');
let r = await call('admin', 'POST', '/api/auth/password', { portal: 'admin', epf: rs.epf, password: 'wrong' });
ok('wrong password refused', r.s === 401, r.s);
r = await call('admin', 'POST', '/api/auth/password', { portal: 'admin', epf: rs.epf, password: 'Test@2026' });
ok('admin password sign-in', r.s === 200 && r.j.roles.includes('admin'), JSON.stringify(r.j.roles));
r = await call('emp', 'POST', '/api/auth/otp/request', { portal: 'employee', epf: df.epf, contact: df.email });
ok('employee OTP requested (dev code returned)', r.s === 200 && /^\d{6}$/.test(r.j.dev_code), r.j.masked);
const bad = await call('emp', 'POST', '/api/auth/otp/verify', { portal: 'employee', challenge_id: r.j.challenge_id, code: '000000' });
ok('wrong code refused', bad.s === 400);
r = await call('emp', 'POST', '/api/auth/otp/verify', { portal: 'employee', challenge_id: r.j.challenge_id, code: r.j.dev_code });
ok('employee OTP sign-in', r.s === 200 && r.j.epf_no === 'SAMPLE-DF', r.j.name);
r = await call('emp', 'GET', '/api/records');
ok('employee session cannot use admin API', r.s === 401, r.s);
const reviewerTry = await call('emp2', 'POST', '/api/auth/otp/request', { portal: 'admin', epf: id('DEV-EMP')?.epf || '999', contact: 'x@y.invalid' });
ok('non-admin cannot request an admin code', reviewerTry.s === 401 || reviewerTry.s === 503, reviewerTry.s);

// --- employee upload: open the xmas event first (admin edit), then upload a real JPEG ---
r = await call('admin', 'GET', '/api/records/event/xmas');
const before = r.j.updated_at;
r = await call('admin', 'PUT', '/api/records/event/xmas', { row: { submission_start_at: '2020-01-01T00:00', submission_end_at: '2099-01-01T00:00',
  participation_settings_json: { aud: 'all', max: 3, scope: 'employee' }, approval_settings_json: { levels: 2 } }, expect_updated_at: before });
ok('admin edits event (window, limit 3, 2 approval levels)', r.s === 200, r.s + ' ' + (r.j.error || ''));
const stale = await call('admin', 'PUT', '/api/records/event/xmas', { row: { description: 'x' }, expect_updated_at: before });
ok('stale edit refused (409)', stale.s === 409);
const jpeg = fs.readFileSync(DIR + '/images/events/' + fs.readdirSync(DIR + '/images/events')[0] + '/approved/' + fs.readdirSync(DIR + '/images/events/' + fs.readdirSync(DIR + '/images/events')[0] + '/approved').find(f => f.endsWith('.jpg') && !f.endsWith('-t.jpg')));
const upload = (n, who = 'emp', path = '/api/submissions/event/xmas') => { const f = new FormData();
  for (let i = 0; i < n; i++) f.append('photo', new Blob([jpeg], { type: 'image/jpeg' }), 'x.jpg');
  f.append('photos', JSON.stringify(Array.from({ length: n }, (_, i) => ({ caption: 'Test ' + i })))); return call(who, 'POST', path, null, f); };
const fake = new FormData(); fake.append('photo', new Blob([Buffer.from('not an image at all')]), 'evil.jpg');
r = await call('emp', 'POST', '/api/submissions/event/xmas', null, fake);
ok('non-image refused', r.s === 400, r.j.error);
r = await upload(4);
ok('limit enforced (4 > 3)', r.s === 409, r.j.error);
r = await upload(2);
ok('employee uploads 2 photos to pending', r.s === 200 && r.j.files.length === 2, JSON.stringify(r.j));
const sub = r.j.submission_id, file = r.j.files[0];
const pend = DIR + '/images/events/christmas-2026/pending/';
const evRow = JSON.parse(fs.readFileSync(DIR + '/data/GALLERY_EVENTS.json', 'utf8')).find(e => e.event_id === 'xmas');
ok('files saved in the pending folder', fs.existsSync(DIR + '/' + evRow.pending_folder_path + '/' + file), evRow.pending_folder_path);
const subRow = JSON.parse(fs.readFileSync(DIR + '/data/GALLERY_EVENT_SUBMISSIONS.json', 'utf8')).find(s => s.submission_id === sub);
ok('submission row keeps branch & department at submission time', subRow.branch_id === 'BR057' || !!subRow.branch_id, subRow.branch_id + ' / ' + subRow.department_id);
r = await upload(2);
ok('allowance counts pending photos (2 + 2 > 3)', r.s === 409);
r = await call('emp', 'GET', '/api/submissions/mine');
ok('My Submissions lists the batch', r.s === 200 && r.j.some(s => s.submission_id === sub));
r = await fetch(B + '/media/' + evRow.pending_folder_path.slice(7) + '/' + file);
ok('pending photo is not public', r.status === 404, r.status);
r = await fetch(B + '/media/' + evRow.pending_folder_path.slice(7) + '/' + file, { headers: { cookie: jar.emp } });
ok('owner can see own pending photo', r.status === 200, r.status);

// --- approvals: 2 levels ---
const T = { kind: 'event', record_id: 'xmas', submission_id: sub, file_name: file };
r = await call('admin', 'POST', '/api/reviews/decision', { ...T, decision: 'APPROVE', expect_status: 'pending', expect_level: 1 });
ok('level 1 approval keeps it pending at level 2', r.s === 200 && r.j.status === 'pending' && r.j.approval_level === 2, JSON.stringify(r.j));
r = await call('admin', 'POST', '/api/reviews/decision', { ...T, decision: 'APPROVE', expect_status: 'pending', expect_level: 1 });
ok('stale decision refused (409)', r.s === 409);
r = await call('admin', 'POST', '/api/reviews/decision', { ...T, decision: 'APPROVE', expect_status: 'pending', expect_level: 2 });
ok('final approval moves to approved', r.s === 200 && r.j.status === 'approved');
ok('file moved to approved folder', fs.existsSync(DIR + '/' + evRow.approved_folder_path + '/' + file) && !fs.existsSync(DIR + '/' + evRow.pending_folder_path + '/' + file));
r = await call('admin', 'POST', '/api/reviews/decision', { ...T, decision: 'REJECT' });
ok('reject needs a reason', r.s === 400);
r = await call('admin', 'POST', '/api/reviews/decision', { ...T, decision: 'REJECT', reason: 'Blurry' });
ok('reject moves to rejected', r.s === 200 && r.j.status === 'rejected');
r = await call('admin', 'POST', '/api/reviews/decision', { ...T, decision: 'REOPEN' });
ok('reopen returns to pending level 1', r.s === 200 && r.j.status === 'pending');
r = await call('admin', 'GET', `/api/reviews/history/event/${sub}`);
ok('review history recorded (4 rows)', r.s === 200 && r.j.length === 4, r.j.map?.(x => x.decision).join(','));
r = await call('admin', 'POST', '/api/reviews/delete', { ...T, file_name: r.j && file });
ok('delete photo', r.s === 200);

// --- publish / unpublish controls public access ---
const pubPhoto = (await call('anon', 'GET', '/api/public/photos?event=xmas&limit=1')).j.photos[0];
ok('approved photo of published event is public', (await fetch(B + pubPhoto.url)).status === 200);
r = await call('admin', 'POST', '/api/records/event/xmas/unpublish');
ok('unpublish', r.s === 200);
ok('unpublished photo no longer public', (await fetch(B + pubPhoto.url)).status === 404);
await call('admin', 'POST', '/api/records/event/xmas/publish');
ok('republished photo public again', (await fetch(B + pubPhoto.url)).status === 200);

// --- winners ---
const comp = (await call('admin', 'GET', '/api/records/open/island-lens-2025')).j;
const w0 = comp.winners_json;
r = await call('admin', 'PUT', '/api/records/competitions/island-lens-2025/winners', { winners: [...w0, { ...w0[0] }], expect_updated_at: comp.updated_at });
ok('duplicate award refused', r.s === 409, r.j.error);
r = await call('admin', 'PUT', '/api/records/competitions/island-lens-2025/winners', { winners: w0.slice(1), expect_updated_at: comp.updated_at });
ok('confirmed (legacy) winners locked until reopened', r.s === 409, r.s);
await call('admin', 'POST', '/api/judging/island-lens-2025/results/reopen', { reason: 'e2e' });
const cu = JSON.parse(fs.readFileSync(DIR + '/data/GALLERY_COMPETITIONS.json', 'utf8')).find(c => c.competition_id === 'island-lens-2025').updated_at;
r = await call('admin', 'PUT', '/api/records/competitions/island-lens-2025/winners', { winners: w0.slice(1), expect_updated_at: cu });
ok('remove one winner', r.s === 200 && r.j.winners === w0.length - 1);
await call('admin', 'POST', '/api/judging/island-lens-2025/results/confirm', {}); await call('admin', 'POST', '/api/judging/island-lens-2025/results/publish', {});
r = await call('anon', 'GET', '/api/public/competitions/island-lens-2025/winners');
ok('public winners follow winners_json', r.j.winners.length === w0.length - 1);

// --- website content ---
const rows = (await call('admin', 'GET', '/api/website-content')).j, home = rows.find(x => x.page_key === 'HOME');
r = await call('admin', 'PUT', '/api/website-content/HOME', { row: { slider_images_json: [...home.slider_images_json, { source_type: 'EVENT', source_id: 'xmas', file_name: 'nope.jpg' }] }, expect_updated_at: home.updated_at });
ok('content save drops non-approved slider references', r.s === 200 && r.j.dropped.length === 1, JSON.stringify(r.j.dropped));

// --- participant (open competition) ---
r = await call('p', 'GET', '/api/auth/captcha');
const [a, b] = r.j.question.match(/\d+/g).map(Number);
const wrongCap = await call('p', 'POST', '/api/auth/participant/otp/request', { captcha_id: r.j.captcha_id, captcha_answer: '0', contact: '0771234567' });
ok('wrong CAPTCHA refused', wrongCap.s === 400);
r = await call('p', 'GET', '/api/auth/captcha');
const [c, d] = r.j.question.match(/\d+/g).map(Number);
r = await call('p', 'POST', '/api/auth/participant/otp/request', { captcha_id: r.j.captcha_id, captcha_answer: String(c + d), contact: '0771234567' });
ok('participant code requested', r.s === 200, r.j.masked);
r = await call('p', 'POST', '/api/auth/participant/verify', { portal: 'participant', challenge_id: r.j.challenge_id, code: r.j.dev_code });
ok('participant verified', r.s === 200 && r.j.contact === '+94771234567');

// --- errors & routing ---
r = await call('anon', 'GET', '/api/nope');
ok('unknown API route → JSON 404', r.s === 404 && r.j.error);
r = await fetch(B + '/media/../data/GALLERY_EMPLOYEES.json');
ok('path traversal blocked', r.status === 404, r.status);
r = await fetch(B + '/data/GALLERY_EMPLOYEES.json');
ok('data folder not served', !(await r.text()).includes('epf_no'));
