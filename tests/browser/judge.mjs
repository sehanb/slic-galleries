// Judging & winners in a real browser on the scratch instance (:5091): 3 rounds (2 selection + scoring), different judges per
// round, permissions, duplicates, close / reopen, progression, draft scores, private remarks, winners, confirm / publish / hide.
import fs from 'node:fs'; import path from 'node:path';
import { open, ok, read, B, DATA } from '../lib/cdp.mjs';
const out = process.argv[2], CID = 'island-lens-2025', IMG = DATA.replace(/data$/, '');
const jar = {};
const call = async (who, method, p, body) => { const r = await fetch(B + p, { method, headers: { cookie: jar[who] || '', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.getSetCookie?.() || []; if (sc.length) jar[who] = sc.map(c => c.split(';')[0]).join('; '); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
const dev = read('GALLERY_AUTH_DEV'), epf = id => dev.identities.find(i => i.id === id).epf;
for (const w of ['SAMPLE-RS', 'SAMPLE-DF', 'SAMPLE-TJ']) await call(w, 'POST', '/api/auth/password', { portal: 'admin', epf: epf(w), password: 'Test@2026' });

// --- setup through the API (scratch data): 3 rounds ---
let rec = (await call('SAMPLE-RS', 'GET', '/api/records/open/' + CID)).j;
if (['confirmed', null, undefined].includes(rec.judging_settings_json?.results_status) && (rec.winners_json || []).length) {
  await call('SAMPLE-RS', 'POST', `/api/judging/${CID}/results/reopen`, { reason: 'test setup' }); rec = (await call('SAMPLE-RS', 'GET', '/api/records/open/' + CID)).j; }
let w0 = await call('SAMPLE-RS', 'PUT', `/api/records/competitions/${CID}/winners`, { winners: [], expect_updated_at: rec.updated_at });
ok('setup: winners cleared after reopening', w0.s === 200, w0.s + ' ' + (w0.j.error || ''));
rec = (await call('SAMPLE-RS', 'GET', '/api/records/open/' + CID)).j;
const cfg = { enabled: true, method: 'combined', anonymous: false, winner_mode: 'ranked', winners_n: 2, exclusive: true, round_count: 3,
  rounds: [{ round_no: 1, round_name: 'Shortlisting', kind: 'selection', judge_ids: ['SAMPLE-DF', 'SAMPLE-TJ'], decision_rule: 'MAJORITY' },
    { round_no: 2, round_name: 'Second Round', kind: 'selection', judge_ids: ['SAMPLE-TJ'], decision_rule: 'MANUAL' },
    { round_no: 3, round_name: 'Final Judging', kind: 'scoring', judge_ids: ['SAMPLE-DF', 'SAMPLE-TJ'], scoring_enabled: true, maximum_score: 20 }],
  criteria: [{ id: 'k1', name: 'Composition', max: 10 }, { id: 'k2', name: 'Impact', max: 10 }] };
const sv = await call('SAMPLE-RS', 'PUT', `/api/judging/${CID}/config`, { judging: cfg, expect_updated_at: rec.updated_at });
ok('setup: three-round judging saved', sv.s === 200, sv.s + ' ' + (sv.j.error || ''));
const S0 = (await call('SAMPLE-RS', 'GET', '/api/judging/' + CID)).j;
ok('summary has 3 rounds', S0.rounds?.length === 3, S0.rounds?.map(r => r.round_name + ':' + r.kind).join(', '));
const N = S0.rounds[0].entries.length; console.log('      eligible entries in round 1:', N);
const approvedBefore = fs.readdirSync(IMG + rec.approved_folder_path).sort();

// --- browser: judge DF votes in round 1 ---
const P = await open(out); await P.vp(1440, 900);
const J = (stage = '') => P.go(`/admin/competitions/${CID}?tab=judging${stage ? '&stage=' + stage : ''}`, 2600);
await P.login('SAMPLE-DF', `/admin/competitions/${CID}?tab=judging`); await P.wait(800);
ok('DF sees the 3-round stepper + winners', (await P.text('.a-flow button')).split('|').length === 4, await P.text('.a-flow button'));
await P.shot('j-r1-df');
ok('DF can start selecting (assigned)', (await P.click('.a-sthead button', 'Start selecting')) === 'ok');
await P.wait(1200);
for (let k = 0; k < Math.min(3, N); k++) { const r = await P.click('.a-fs-acts button', k < 2 ? 'Shortlist' : 'Not shortlisted'); await P.wait(1400); if (r !== 'ok') console.log('   vote click', r); }
await P.shot('j-r1-fs');
await P.ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await P.wait(600);
if (await P.ev(`!!document.querySelector('.a-fs')`)) { await P.click('.a-fs-act', 'Back to gallery'); await P.wait(600); }
let S = (await call('SAMPLE-RS', 'GET', '/api/judging/' + CID)).j;
const r1 = S.rounds[0].entries; ok('DF votes saved (2 yes, 1 no)', r1.filter(x => x.entry.votes?.['SAMPLE-DF'] === 'yes').length === 2 && r1.filter(x => x.entry.votes?.['SAMPLE-DF'] === 'no').length === 1);
const files = new Set(r1.map(x => x.entry.file_name)); const hist = () => read('GALLERY_REVIEW_HISTORY').filter(h => h.review_type === 'JUDGING' && h.submission_type === 'OPEN' && files.has(h.file_name) && h.review_level === 1);
ok('JUDGING rows in GALLERY_REVIEW_HISTORY', hist().length >= 3, hist().length);
// duplicate through the API (the UI re-vote of the same value is refused)
const e1 = r1[0].entry; const dup = await call('SAMPLE-DF', 'POST', '/api/reviews/judge', { kind: 'open', record_id: CID, submission_id: e1.submission_id, file_name: e1.file_name, round: 1, decision: 'SHORTLISTED' });
ok('duplicate vote refused (409)', dup.s === 409, dup.s + ' ' + dup.j.error);
// DF is not assigned to round 2: view-only
await J('r2'); ok('DF view-only in round 2', (await P.text('.a-sthead')).includes('not assigned') && (await P.text('.a-sthead button')).indexOf('Start') < 0, (await P.text('.a-sthead small')).slice(0, 120));
const un = await call('SAMPLE-DF', 'POST', '/api/reviews/judge', { kind: 'open', record_id: CID, submission_id: e1.submission_id, file_name: e1.file_name, round: 2, decision: 'SHORTLISTED' });
ok('unassigned judge refused by the API', un.s === 403 || un.s === 409, un.s + ' ' + un.j.error);
ok('DF cannot close rounds / confirm results (no buttons)', !(await P.text('.a-sthead button')).includes('Close round'));

// --- TJ votes the first two yes in round 1 → majority recommended ---
for (const x of r1.slice(0, 2)) await call('SAMPLE-TJ', 'POST', '/api/reviews/judge', { kind: 'open', record_id: CID, submission_id: x.entry.submission_id, file_name: x.entry.file_name, round: 1, decision: 'SHORTLISTED' });
S = (await call('SAMPLE-RS', 'GET', '/api/judging/' + CID)).j;
ok('two entries recommended by majority', S.rounds[0].entries.filter(x => x.entry.recommended).length === 2, S.rounds[0].entries.filter(x => x.entry.recommended).length);
ok('multiple judges on the same photograph (yes=2)', S.rounds[0].entries[0].entry.yes === 2);

// --- admin closes round 1 in the browser ---
await P.login('SAMPLE-RS', `/admin/competitions/${CID}?tab=judging&stage=r1`); await P.wait(600);
await P.shot('j-r1-admin');
ok('close round button', (await P.click('.a-sthead button', 'Close round')) === 'ok'); await P.wait(500);
await P.shot('j-close-dialog');
await P.click('.a-modal-act button', 'Close round'); await P.wait(2000);
S = (await call('SAMPLE-RS', 'GET', '/api/judging/' + CID)).j;
ok('round 1 closed', S.rounds[0].closed, JSON.stringify(S.rounds[0].state));
ok('2 entries advanced to round 2', S.rounds[1].entries.length === 2, S.rounds[1].entries.length);
const late = await call('SAMPLE-DF', 'POST', '/api/reviews/judge', { kind: 'open', record_id: CID, submission_id: r1[2].entry.submission_id, file_name: r1[2].entry.file_name, round: 1, decision: 'SHORTLISTED' });
ok('vote in a closed round refused', late.s === 409, late.s + ' ' + late.j.error);
// reopen with reason (UI), then close again
await J('r1'); await P.click('.a-sthead button', 'Reopen round'); await P.wait(400);
await P.setVal('.a-modal textarea', 'Recount requested'); await P.click('.a-modal-act button', 'Reopen'); await P.wait(1800);
S = (await call('SAMPLE-RS', 'GET', '/api/judging/' + CID)).j;
ok('round 1 reopened with reason', !S.rounds[0].closed && /Recount/.test(JSON.stringify(read('GALLERY_COMPETITIONS').find(c => c.competition_id === CID).judging_settings_json.stage_state)));
await J('r1'); await P.click('.a-sthead button', 'Close round'); await P.wait(400); await P.click('.a-modal-act button', 'Close round'); await P.wait(1800);
// round 2: TJ (manual) shortlists both; admin closes
S = (await call('SAMPLE-RS', 'GET', '/api/judging/' + CID)).j;
for (const x of S.rounds[1].entries) await call('SAMPLE-TJ', 'POST', '/api/reviews/judge', { kind: 'open', record_id: CID, submission_id: x.entry.submission_id, file_name: x.entry.file_name, round: 2, decision: 'SHORTLISTED' });
const c2 = await call('SAMPLE-RS', 'POST', `/api/judging/${CID}/rounds/2/close`, { advanced: S.rounds[1].entries.map(x => x.entry.id) });
ok('round 2 closed (manual, both advance)', c2.s === 200, c2.s + ' ' + (c2.j.error || ''));

// --- round 3 scoring: DF scores in the browser (draft, then submit) ---
await P.login('SAMPLE-DF', `/admin/competitions/${CID}?tab=judging&stage=r3`); await P.wait(600);
ok('DF can start judging round 3', (await P.click('.a-sthead button', 'Start judging')) === 'ok'); await P.wait(1200);
await P.setVal('.a-score input[type=number]', '7'); await P.ev(`(() => { const L = document.querySelectorAll('.a-score input[type=number]'); const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(L[1], '9'); L[1].dispatchEvent(new Event('input', { bubbles: true })); })()`);
await P.setVal('.a-score textarea', 'Private note from DF'); await P.wait(200);
await P.shot('j-score');
await P.click('.a-score button', 'Save draft'); await P.wait(1500);
S = (await call('SAMPLE-RS', 'GET', '/api/judging/' + CID)).j;
const sc0 = S.rounds[2].entries.find(x => x.entry.scores?.['SAMPLE-DF']);
ok('draft score saved, not counted', sc0?.entry.scores['SAMPLE-DF'].draft === true && sc0.entry.average == null, JSON.stringify(sc0?.entry.scores));
await P.click('.a-fs-acts button', 'Submit score'); await P.wait(1600);
S = (await call('SAMPLE-RS', 'GET', '/api/judging/' + CID)).j;
const sc1 = S.rounds[2].entries.find(x => x.entry.scores?.['SAMPLE-DF'] && !x.entry.scores['SAMPLE-DF'].draft);
ok('submitted score = 16', sc1?.entry.scores['SAMPLE-DF'].score === 16, JSON.stringify(sc1?.entry.scores?.['SAMPLE-DF']));
const over = await call('SAMPLE-DF', 'POST', '/api/reviews/judge', { kind: 'open', record_id: CID, submission_id: sc1.entry.submission_id, file_name: sc1.entry.file_name, round: 3, decision: 'SCORED', marks: { k1: 11, k2: 9 } });
ok('marks above the criterion maximum refused', over.s === 400, over.s + ' ' + over.j.error);
await P.ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await P.wait(500);
// TJ scores both via API; DF the second
for (const x of S.rounds[2].entries) await call('SAMPLE-TJ', 'POST', '/api/reviews/judge', { kind: 'open', record_id: CID, submission_id: x.entry.submission_id, file_name: x.entry.file_name, round: 3, decision: 'SCORED', marks: { k1: x === sc1 ? 8 : 5, k2: 8 } });
const other = S.rounds[2].entries.find(x => x.entry.id !== sc1.entry.id);
await call('SAMPLE-DF', 'POST', '/api/reviews/judge', { kind: 'open', record_id: CID, submission_id: other.entry.submission_id, file_name: other.entry.file_name, round: 3, decision: 'SCORED', marks: { k1: 4, k2: 4 } });
S = (await call('SAMPLE-RS', 'GET', '/api/judging/' + CID)).j;
const top = S.rounds[2].entries.find(x => x.entry.id === sc1.entry.id), low = S.rounds[2].entries.find(x => x.entry.id === other.entry.id);
ok('averages calculated (16 & 16 → 16; 8 & 13 → 10.5)', top.entry.average === 16 && low.entry.average === 10.5, top.entry.average + ' / ' + low.entry.average);
ok('ranking by average', top.rank === 1 && (low.rank === 2 || low.entry.category_id !== top.entry.category_id), top.rank + ' / ' + low.rank);
const pubW = await call('anon', 'GET', `/api/public/competitions/${CID}/winners`);
ok('private remarks not in public API', !JSON.stringify(pubW.j).includes('Private note'));

// --- winners (admin, browser) ---
await P.login('SAMPLE-RS', `/admin/competitions/${CID}?tab=judging&stage=winners`); await P.wait(600);
await P.click('.a-seg button', 'Ranked list'); await P.wait(500);
await P.shot('j-winners-list');
const pick = async (id, award) => { const r = await P.ev(`(() => { const s = [...document.querySelectorAll('.a-wtable select')].find(x => x.closest('tr').textContent.includes(${JSON.stringify(id)})); if (!s) return 'missing'; const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, ${JSON.stringify(award)}); s.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`); await P.wait(1600); return r; };
const refOf = id => P.ev(`(() => { let h = 0; for (const c of ${JSON.stringify(id)}) h = (h * 31 + c.charCodeAt(0)) | 0; return null; })()`);
const rows = await P.ev(`[...document.querySelectorAll('.a-wtable tbody tr')].map(t => t.querySelector('b').textContent)`);
ok('ranked list shows eligible (advanced) entries', rows.length === 2, rows.join(', '));
const awards = await P.ev(`[...document.querySelector('.a-wtable select').options].map(o => o.value).filter(Boolean)`);
console.log('      awards:', awards.join(', '));
await pick(rows[0], awards[0]); await pick(rows[1], awards[0]);

await pick(rows[1], awards[1] || awards[0]);
let C = read('GALLERY_COMPETITIONS').find(c => c.competition_id === CID);
ok('winners saved to winners_json (draft)', C.winners_json.length === 2 && C.judging_settings_json.results_status === 'draft', C.winners_json.map(w => w.award_name + '#' + w.award_rank).join(', ') + ' ' + C.judging_settings_json.results_status);
// order / featured
await P.click('.a-wsum button[aria-label="Move down"]'); await P.wait(1600);
await P.ev(`document.querySelector('.a-wsum input[aria-label=Featured]').click()`); await P.wait(1600);
C = read('GALLERY_COMPETITIONS').find(c => c.competition_id === CID);
ok('order changed + featured saved', C.winners_json[0].is_featured === true, JSON.stringify(C.winners_json.map(w => [w.file_name, w.award_name, w.is_featured])));
// rank edit
await P.ev(`(() => { const i = document.querySelector('.a-wsum input[aria-label=Rank]'); const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; s.call(i, '5'); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); i.blur(); })()`); await P.wait(1600);
C = read('GALLERY_COMPETITIONS').find(c => c.competition_id === CID);
ok('rank saved', C.winners_json.some(w => w.award_rank === 5), JSON.stringify(C.winners_json.map(w => w.award_rank)));
await P.shot('j-winners-sel');
// confirm (no override: top two are the ranking) → publish → public → hide → reopen → remove
await P.click('.a-sthead button', 'Confirm final results'); await P.wait(500); await P.shot('j-confirm');
if (await P.ev(`!!document.querySelector('.a-modal textarea')`)) await P.setVal('.a-modal textarea', 'Panel decision');
await P.click('.a-modal-act button', 'Confirm results'); await P.wait(1800);
C = read('GALLERY_COMPETITIONS').find(c => c.competition_id === CID);
ok('results confirmed', C.judging_settings_json.results_status === 'confirmed');
const chg = await call('SAMPLE-RS', 'PUT', `/api/records/competitions/${CID}/winners`, { winners: [], expect_updated_at: C.updated_at });
ok('confirmed winners cannot change', chg.s === 409, chg.s);
ok('not public before publishing', (await call('anon', 'GET', `/api/public/competitions/${CID}/winners`)).s !== 200 || !((await call('anon', 'GET', `/api/public/competitions/${CID}/winners`)).j.winners || []).length);
await P.click('.a-sthead button', 'Publish results'); await P.wait(1800);
let pw = await call('anon', 'GET', `/api/public/competitions/${CID}/winners`);
ok('published results on the public API', pw.s === 200 && (pw.j.winners || pw.j).length === 2, pw.s + ' ' + JSON.stringify(pw.j).slice(0, 160));
await P.go(`/open-competition/${CID}`, 3000); await P.shot('j-public');
ok('public page shows winners', /First|Winner|Place|Award/i.test(await P.ev('document.body.innerText')));
await J('winners'); await P.click('.a-sthead button', 'Hide results'); await P.wait(1800);
pw = await call('anon', 'GET', `/api/public/competitions/${CID}/winners`);
ok('hidden results not public', pw.s !== 200 || !(pw.j.winners || []).length, pw.s);
await P.click('.a-sthead button', 'Reopen results'); await P.wait(400); await P.click('.a-modal-act button', 'Reopen'); await P.wait(800);
ok('reopen requires a reason', read('GALLERY_COMPETITIONS').find(c => c.competition_id === CID).judging_settings_json.results_status === 'confirmed');
await P.click('.a-sthead button', 'Reopen results'); await P.wait(400); await P.setVal('.a-modal textarea', 'Correction'); await P.click('.a-modal-act button', 'Reopen'); await P.wait(1800);
C = read('GALLERY_COMPETITIONS').find(c => c.competition_id === CID);
ok('results reopened with reason', C.judging_settings_json.results_status === 'draft' && C.judging_settings_json.results_reason === 'Correction', C.judging_settings_json.results_status);
await P.click('.a-wsum button[aria-label="Remove winner"]'); await P.wait(1600);
C = read('GALLERY_COMPETITIONS').find(c => c.competition_id === CID);
ok('winner removed', C.winners_json.length === 1);
const approvedAfter = fs.readdirSync(IMG + C.approved_folder_path).sort();
ok('winner photographs stay in the approved folder', JSON.stringify(approvedBefore) === JSON.stringify(approvedAfter), approvedAfter.length);
ok('no winner folders created', !fs.readdirSync(path.dirname(IMG + C.approved_folder_path)).some(n => /winner/i.test(n)));
await P.go('/admin/competitions/road-safety-art-2026?tab=judging', 2600);
ok('exclusive award warning (same award twice in one category)', (await P.text('.a-err')).includes('more than once'), await P.text('.a-err'));
await P.shot('j-road-safety');
console.log('browser errors:', P.errs.filter(e => !/beforeunload/.test(e)).join('\n  ') || 'none');
P.close(); process.exit(0);
