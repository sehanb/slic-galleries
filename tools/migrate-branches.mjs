/* Region & branch migration: rebuilds data/GALLERY_REGION_BRANCH.json from the official master list
   (region branches.xls, exported unchanged to tools/source/region-branches.csv: BRANCH_CODE, BRANCH_NAME, REGION).

   Rules
   - BRANCH_CODE 100 "Miscellaneous" is excluded. The result is 143 branches in 16 operational regions.
   - An official branch keeps an existing branch_id (and its coordinates) only when its name matches an existing row
     exactly (ignoring case, punctuation and a trailing "Branch"), or through the reviewed spelling list ALIAS below.
     Nothing else is guessed: "Kandy" is not matched to Kandy Main / Kandy City, "Kurunegala" not to its Main / City branch.
   - Official branches without an existing row get the next BR### id, no coordinates (kept out of the map until added).
   - Existing rows that are not official but are still referenced (employees, submissions, saved settings) stay as inactive
     legacy rows (no code, no region), so historical records keep resolving. They are listed for reconciliation.
   - region_id = position of the region in REGIONS (1–16), the same for every branch of a region.
   Usage: node tools/migrate-branches.mjs          (writes data + docs/region-branch-migration.md)
          node tools/migrate-branches.mjs --check  (report only) */
import fs from 'fs';
import DATA from '../js/data/data-files.js';

const DIR = 'data/', file = t => DIR + DATA.fileOf(t), read = t => JSON.parse(fs.readFileSync(file(t), 'utf8'));
const CHECK = process.argv.includes('--check');

const REGIONS = ['Central', 'Eastern', 'North Central', 'Northern', 'Rathnapura', 'Southern 1', 'Southern 2', 'Southern 3',
  'Upper Western', 'Uva', 'Wayamba 1', 'Wayamba 2', 'Western 1', 'Western 2', 'Western 3', 'Western 4'];
const EXPECTED = { Central: 11, Eastern: 7, 'North Central': 11, Northern: 8, Rathnapura: 9, 'Southern 1': 13, 'Southern 2': 7, 'Southern 3': 5,
  'Upper Western': 11, Uva: 9, 'Wayamba 1': 11, 'Wayamba 2': 9, 'Western 1': 8, 'Western 2': 9, 'Western 3': 8, 'Western 4': 7 };
const EXCLUDE = ['100'];
/* reviewed spelling differences: official code → existing branch_id (same town, different spelling) */
const ALIAS = { 414: 'BR055' /* Katugasthota = Katugastota */, 161: 'BR092' /* Kanthale = Kantale */, 101: 'BR086' /* Nelliadi = Nelliady */,
  24: 'BR084' /* Vavunia = Vavuniya */, 51: 'BR003' /* Awissawella = Avissawella */, 84: 'BR030' /* Mathugama = Matugama */,
  90: 'BR073' /* Dikwella = Dickwella */, 29: 'BR017' /* Ja Ela = Ja-Ela */, 165: 'BR009' /* Dehiwela = Dehiwala */, 114: 'BR018' /* Kadawata = Kadawatha */ };

/* ---- source ---- */
const clean = s => s.replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim();       // the export carries stray non-breaking spaces
const rows = fs.readFileSync('tools/source/region-branches.csv', 'latin1').split(/\r?\n/).slice(1).filter(Boolean).map(l => {
  const [code, name, region] = l.split(',').map(clean); return { code, name, region }; });
const excluded = rows.filter(r => EXCLUDE.includes(r.code)), official = rows.filter(r => !EXCLUDE.includes(r.code));

/* ---- match to existing rows ---- */
const old = JSON.parse(fs.readFileSync(file('region_branch'), 'utf8').replace(/^﻿/, ''));   // the current rows; a re-run matches them by branch_code
const key = s => s.toLowerCase().replace(/\bbranch\b/g, '').replace(/[^a-z]/g, '');
const byName = Object.fromEntries(old.filter(b => b.branch_code == null).map(b => [key(b.branch_name), b]));
const byCode = Object.fromEntries(old.filter(b => b.branch_code != null).map(b => [String(b.branch_code), b]));   // a re-run matches by code
const byId = Object.fromEntries(old.map(b => [b.branch_id, b]));
let next = Math.max(...old.map(b => +String(b.branch_id).replace(/\D/g, '') || 0));
const used = new Set(), matched = [], added = [];
const out = official.map(r => {
  const o = byCode[r.code] || byId[ALIAS[r.code]] || byName[key(r.name)];
  if (o && used.has(o.branch_id)) throw new Error(`${o.branch_id} matched twice (${r.name})`);
  if (o) { used.add(o.branch_id); if (!byCode[r.code]) matched.push([r, o]); } else added.push(r);
  const has = o && o.latitude != null && o.longitude != null;
  return { branch_id: o ? o.branch_id : 'BR' + String(++next).padStart(3, '0'), branch_code: r.code, branch_name: r.name,
    region_id: REGIONS.indexOf(r.region) + 1, region_name: r.region, latitude: has ? o.latitude : null, longitude: has ? o.longitude : null,
    location_verified: !!(has && o.location_verified), is_active: true };
});

/* ---- test coordinates (prototype only): approximate town locations for branches without verified ones, so every branch shows on the map.
   Replace with verified coordinates before go-live (tools/source/branch-coordinates-test.csv). ---- */
const TEST = fs.existsSync('tools/source/branch-coordinates-test.csv') ? Object.fromEntries(fs.readFileSync('tools/source/branch-coordinates-test.csv', 'utf8')
  .split(/\r?\n/).slice(1).filter(Boolean).map(l => { const [c, la, lo] = l.split(','); return [c.trim(), [+la, +lo]]; })) : {};
const testMapped = [];
out.forEach(b => { const t = TEST[b.branch_code]; if (t && !b.location_verified) { b.latitude = t[0]; b.longitude = t[1]; b.location_verified = true; testMapped.push(b); } });

/* ---- Head Office: one common branch (code HO) outside the 16 operational regions and the official branch count ---- */
const hoOld = old.find(b => b.branch_name === 'Head Office') || {};
const COMMON = [{ branch_id: hoOld.branch_id || 'BR001', branch_code: 'HO', branch_name: 'Head Office', region_id: null, region_name: null,
  latitude: hoOld.latitude ?? 6.9230, longitude: hoOld.longitude ?? 79.8535, location_verified: true, is_active: true }];
COMMON.forEach(c => used.add(c.branch_id));

/* ---- references to rows that are not official ---- */
const refs = {};                                                   // branch_id → [where]
const note = (id, where) => { if (id && !out.some(b => b.branch_id === id) && !COMMON.some(b => b.branch_id === id)) (refs[id] = refs[id] || []).push(where); };
read('employees').forEach(e => note(e.branch_id, `employee ${e.epf_no}`));
['event_submissions', 'internal_submissions'].forEach(t => read(t).forEach(s => note(s.branch_id, `${t} ${s.submission_id}`)));
['events', 'competitions'].forEach(t => read(t).forEach(r => { const p = r.participation_settings_json || {};
  [...(p.branch_list || p.branchList || [])].forEach(id => note(id, `${t} ${r.event_id || r.competition_id} eligibility`)); }));
const legacy = Object.keys(refs).map(id => {
  const o = byId[id]; if (!o) return null;
  return { branch_id: o.branch_id, branch_code: null, branch_name: o.branch_name, region_id: null, region_name: null,
    latitude: o.latitude ?? null, longitude: o.longitude ?? null, location_verified: !!o.location_verified, is_active: false };
}).filter(Boolean);
const missingRef = Object.keys(refs).filter(id => !byId[id]);
const dropped = old.filter(b => !used.has(b.branch_id) && !refs[b.branch_id] && b.branch_code == null);

/* ---- checks ---- */
const fail = [];
const count = {}; out.forEach(b => { count[b.region_name] = (count[b.region_name] || 0) + 1; });
if (out.length !== 143) fail.push(`expected 143 branches, got ${out.length}`);
if (Object.keys(count).length !== 16) fail.push(`expected 16 regions, got ${Object.keys(count).length}`);
REGIONS.forEach(r => { if (count[r] !== EXPECTED[r]) fail.push(`${r}: expected ${EXPECTED[r]}, got ${count[r] || 0}`); });
out.forEach(b => { if (!b.region_id) fail.push(`unknown region for ${b.branch_name}`); });
const all = [...out, ...legacy], dup = (a, f) => a.map(f).filter((v, i, x) => v != null && x.indexOf(v) !== i);
if (dup(all, b => b.branch_id).length) fail.push('duplicate branch_id ' + dup(all, b => b.branch_id));
if (dup(out, b => b.branch_code).length) fail.push('duplicate branch_code ' + dup(out, b => b.branch_code));
if (dup(out, b => b.branch_name.toLowerCase()).length) fail.push('duplicate branch name ' + dup(out, b => b.branch_name));
if (out.some(b => /miscellaneous/i.test(b.branch_name + b.region_name))) fail.push('Miscellaneous still present');
if (fail.length) { console.error('Migration stopped:\n- ' + fail.join('\n- ')); process.exit(1); }

/* ---- write ---- */
const sorted = [...COMMON, ...[...out].sort((a, b) => a.region_id - b.region_id || a.branch_name.localeCompare(b.branch_name))].concat(legacy);
const noCoords = out.filter(b => !b.location_verified || testMapped.includes(b));
const L = s => s.join('\n');
const report = L([
  '# Region & branch migration', '',
  `Source: \`region branches.xls\` (${rows.length} records), exported to \`tools/source/region-branches.csv\`. Re-run with \`node tools/migrate-branches.mjs\`.`,
  '## Summary', '',
  '| | |', '|---|---|',
  `| Imported branches | ${out.length} |`, `| Operational regions | ${Object.keys(count).length} |`,
  `| Excluded records | ${excluded.map(r => `${r.code} ${r.name} (${r.region})`).join(', ')} |`,
  `| Existing branches matched | ${matched.length} (kept their branch_id and coordinates) |`,
  `| Newly added branches | ${added.length} |`, `| Legacy branch references | ${legacy.length} |`,
  `| Unmatched employee references | ${Object.values(refs).flat().filter(w => w.startsWith('employee')).length} |`,
  `| Unmatched submission references | ${Object.values(refs).flat().filter(w => /submissions/.test(w)).length} |`,
  `| Common branch | Head Office (code HO) — outside the 16 regions and the 143 |`, `| Branches without verified coordinates | ${noCoords.length} — all ${testMapped.length} shown on the map with approximate TEST coordinates (tools/source/branch-coordinates-test.csv) |`, '',
  '## Branches per region', '', '| region_id | Region | Branches |', '|---|---|---|',
  ...REGIONS.map((r, i) => `| ${i + 1} | ${r} | ${count[r]} |`), '',
  '## Matched by reviewed spelling', '', '| Code | Official name | Existing row |', '|---|---|---|',
  ...matched.filter(([r, o]) => key(r.name) !== key(o.branch_name)).map(([r, o]) => `| ${r.code} | ${r.name} | ${o.branch_id} ${o.branch_name} |`), '',
  '## Newly added branches', '', added.map(r => `${r.name} (${r.code}, ${r.region})`).join(' · '), '',
  '## Legacy references — need reconciliation', '',
  'These rows are not in the official list but are still referenced. They are kept inactive (no code, no region): they never appear in selectors, filters, the map or totals, and the historical records that use them are unchanged.', '',
  '| branch_id | Name | Referenced by | Note |', '|---|---|---|---|',
  ...legacy.map(b => `| ${b.branch_id} | ${b.branch_name} | ${refs[b.branch_id].join(', ')} | ${b.branch_name === 'Head Office' ? 'Head Office is not an operational branch; handled through the employee and department structure.' : 'Ambiguous: several official branches carry this name — confirm which one.'} |`),
  ...(missingRef.length ? ['', `Unknown branch ids referenced: ${missingRef.map(id => `${id} (${refs[id].join(', ')})`).join('; ')}`] : []), '',
  '## Previous rows not carried over', '',
  'Not in the official list and not referenced anywhere (removed): ' + (dropped.map(b => b.branch_name).join(', ') || 'none') + '.', '',
  '## Branches without verified coordinates', '',
  'Mapped with approximate test coordinates for the prototype; replace with verified coordinates before go-live:', '',
  ...REGIONS.map(r => `- **${r}**: ` + (noCoords.filter(b => b.region_name === r).map(b => `${b.branch_name} (${b.branch_code})`).join(', ') || '—')), '']);

console.log(`${out.length} branches · ${Object.keys(count).length} regions · matched ${matched.length} · added ${added.length} · legacy ${legacy.length} · dropped ${dropped.length} · no coordinates ${noCoords.length}`);
if (!CHECK) {
  fs.writeFileSync(file('region_branch'), JSON.stringify(sorted, null, 2) + '\n');
  if (matched.length || added.length) fs.writeFileSync('docs/region-branch-migration.md', report);   // a re-run on migrated data keeps the original summary
  console.log('written', file('region_branch'));
}
