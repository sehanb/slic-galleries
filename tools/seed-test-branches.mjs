/* Prototype test data for the official regions & branches (run once after tools/migrate-branches.mjs).
   - Kandy / Kurunegala references → Kandy Main Branch / Kurunegala Main Branch; department-only entries → Head Office.
   - Adds a few SAMPLE- test employees across the regions and spreads each event's approved photographs over them
     (one submission per employee), so branch and region filters have real counts. No photograph or file changes.
   Safe to re-run: it skips when the test employees already exist. Test records only — remove before go-live. */
import fs from 'fs';
import DATA from '../js/data/data-files.js';

const file = t => 'data/' + DATA.fileOf(t), read = t => JSON.parse(fs.readFileSync(file(t), 'utf8')), save = (t, d) => fs.writeFileSync(file(t), JSON.stringify(d, null, 2) + '\n');
const RB = read('region_branch'), code = c => { const b = RB.find(x => x.branch_code === c); if (!b) throw new Error('no branch ' + c); return b.branch_id; };
const HO = code('HO'), REMAP = { BR047: code('16'), BR096: code('20') };            // Kandy → Kandy Main, Kurunegala → Kurunegala Main
const fix = id => REMAP[id] || id;

const emps = read('employees');
if (emps.some(e => e.epf_no === 'SAMPLE-T01')) { console.log('test employees already present — nothing to do'); process.exit(0); }
const TEST = [['Nuwan Perera', '14', 10], ['Ishara Fernando', '15', 8], ['Tharindu Silva', '16', 10], ['Kavindi Jayawardena', '23', 10], ['Sajith Rajapaksha', '19', 8],
  ['Dinusha Herath', '21', 10], ['Ruwan Bandara', '18', 10], ['Hiruni Wijesinghe', '13', 10], ['Lahiru Senanayake', '20', 10], ['Chathurika Dissanayake', '48', 10],
  ['Amila Weerasinghe', '28', 8], ['Gayani Kumari', '353', 8], ['Pasindu Abeysekara', '98', 8], ['Sanduni Peris', '58', 8], ['Mahesh Gunasekara', '42', 10], ['Kumudu Ekanayake', null, 3]];
const added = TEST.map(([n, c, d], i) => ({ epf_no: 'SAMPLE-T' + String(i + 1).padStart(2, '0'), employee_name: n, email: null, mobile_no: null, branch_id: c ? code(c) : HO, department_id: d, employee_status: 'ACTIVE' }));
emps.forEach(e => { e.branch_id = fix(e.branch_id); });
save('employees', emps.concat(added));

const ints = read('internal_submissions');
ints.forEach(s => { s.branch_id = s.branch_id ? fix(s.branch_id) : HO; });
save('internal_submissions', ints);

/* event photographs: round-robin over the test employees, one submission per (event, employee); pending / rejected stay on the original row */
const evs = read('event_submissions'); let next = Math.max(...evs.map(s => s.submission_id)), k = 0;
const out = [];
evs.forEach(s => { const by = {};
  s.approved_images_json.forEach(img => { const e = added[k++ % added.length]; (by[e.epf_no] = by[e.epf_no] || { e, imgs: [] }).imgs.push(img); });
  const groups = Object.values(by), [first, ...rest] = groups;
  if (!first) { out.push(s); return; }
  out.push({ ...s, epf_no: first.e.epf_no, branch_id: first.e.branch_id, department_id: first.e.department_id, approved_images_json: first.imgs });
  rest.forEach(g => out.push({ ...s, submission_id: ++next, epf_no: g.e.epf_no, branch_id: g.e.branch_id, department_id: g.e.department_id, pending_images_json: [], approved_images_json: g.imgs, rejected_images_json: [] })); });
save('event_submissions', out);
console.log(`employees +${added.length} · event submissions ${evs.length} → ${out.length} · remapped ${Object.keys(REMAP).join(', ')} · department entries → Head Office`);
