import { useEffect, useState } from 'react';
import { api } from '../services/api.js';
import { fmt, nowLocal } from './store.js';
import { submitRoute } from './Qr.jsx';
import { Ic } from './ui.jsx';
import { AudCards, BRANCH_AUDS, EmployeeTable, MANAGER_AUDS, SelTable, UNIT, scopeOf } from './Participation.jsx';
import { BranchSync, ManagerTable } from './Managers.jsx';

/* ConfigurationForm (Event / Competition settings — workspace Settings tab and the creation wizard), as in the static admin
   (js/admin/admin-config.js): details · participation · submission period | instructions · upload categories & limits ·
   photo enhancement · approval team · selection & judging. `r` is the admin record (admin/model.js); `set(r => …)` updates it.
   People are kept by EPF number (reviewers, judges, selected employees, decision makers). */

let dirCache = null, dirVer = 0;
const dirSubs = new Set();
/** Employees (for pickers), departments, regions + branches — loaded once; reloadDirectory() after a branch sync. */
export function useDirectory() {
  const [d, setD] = useState(null), [ver, setVer] = useState(dirVer);
  useEffect(() => { dirSubs.add(setVer); return () => dirSubs.delete(setVer); }, []);
  useEffect(() => {
    dirCache ||= Promise.all([api.get('/api/employees'), api.get('/api/departments'), api.get('/api/regions'), api.get('/api/branches'), api.get('/api/categories')])
      .then(([employees, departments, regions, branches, categories]) => ({ employees, departments, regions, branches, categories }));
    dirCache.then(setD, () => { dirCache = null; });
  }, [ver]);
  return d;
}
export function reloadDirectory() { dirCache = null; dirVer++; dirSubs.forEach(f => f(dirVer)); }

/** The allowance unit: open competitions → participant; otherwise it follows the participation type (Participation.jsx). */
/** The allowance unit. Open competitions: each participant. Otherwise the administrator's choice (Per Employee / Branch / Department);
    a record saved before the choice existed keeps its effective unit (derived from its participation type) until it is changed. */
export const scopesFor = r => r.kind === 'competition' && r.ctype === 'open' ? ['participant'] : [r.uploads?.scope || scopeOf(r.part?.aud)];
const SCOPES = [['employee', 'Per Employee', 'user', 'Each employee has their own allowance'], ['branch', 'Per Branch', 'hier', 'Employees of each branch share one allowance'],
  ['department', 'Per Department', 'briefcase', 'Employees of each department share one allowance']];
/** Configurations that work but may surprise: shown under the scope choice (never changes the setting). */
const scopeWarn = (scope, aud, comp) => { const what = comp ? 'entries' : 'photographs';
  if (scope === 'department' && ['branches', 'selbranches', 'regions', 'bms', 'rms', 'brms'].includes(aud)) return `Branch staff usually have no department — eligible employees without a department in their record will not be able to upload ${what}.`;
  if (scope === 'department') return `Employees without a department in their record cannot upload — no individual allowance is given instead.`;
  if (scope === 'branch' && (aud === 'ho' || aud === 'depts')) return `Head Office counts as one branch: all eligible Head Office employees share one allowance.`;
  if (scope === 'branch' && ['bms', 'brms'].includes(aud)) return `Each branch manager shares the allowance with any other eligible employee of the same branch.`;
  return ''; };
const LEGACY_SCOPE = { region: ['Per Region', 'hier', 'Employees of each region share one allowance (earlier setting)'], headoffice: ['Per Head Office group', 'users', 'All Head Office employees share one allowance (earlier setting)'] };
export const activeCats = r => (r.categories || []).filter(c => !c.archived);
const NOTE_VIS = [['upload', 'Upload page'], ['public', 'Upload and public pages'], ['admin', 'Administrators only']];
const visKey = n => (n.vis || []).includes('admin') ? 'admin' : (n.vis || []).includes('public') ? 'public' : 'upload';
export const DEF_JUDGING = () => ({ method: 'direct', rounds: 1, roundJudges: [[], []], advance: ['manual', 'manual'], minVotes: [2, 2], shortlistN: ['', ''], scoreJudges: [], criteria: [],
  weighted: false, precision: 0, minScore: '', anonymous: false, winnersN: '', winnerMode: 'ranked', exclusive: true, confirmBy: 'admin', confirmers: [], version: 1 });
export const subStatus = r => { const now = nowLocal(); if (r.archived) return 'Closed';
  return !r.sub?.open || now < r.sub.open ? 'Upcoming' : r.sub.close && now > r.sub.close ? 'Closed' : 'Open'; };

/** Fills the defaults the static admin assumed (ADM.ensurePart). */
export function ensure(r) {
  const comp = r.kind === 'competition';
  r.part = { branches: 'all', regions: [], branchList: [], depts: 'all', deptList: [], max: r.kind === 'event' ? 20 : 1, reviewers: [], judges: [], online: true,
    aud: 'all', people: [], openAud: ['public'], ageMin: '', ageMax: '', approval: { mode: 'any', min: 2 }, ...(r.part || {}) };
  if (!r.part.approval) r.part.approval = { mode: 'any', min: 2 };
  r.categories = r.categories || []; r.awards = r.awards || (comp ? ['Winner'] : []);
  r.uploads = { mode: r.categories.length ? 'category' : 'general', scope: comp && r.ctype === 'open' ? 'participant' : 'employee', enhance: { enabled: true, auto: !comp, manual: true }, ...(r.uploads || {}) };
  if (!Array.isArray(r.notes)) r.notes = [];
  if (comp) r.judging = { ...DEF_JUDGING(), ...(r.judging || {}) };
  return r;
}

/* ======================= validation (create + edit) ======================= */
export function periodErrs(r, strict) { const S = r.sub || {}, e = [];
  if (strict && !S.open) e.push(['open', 'Enter the opening date and time.']);
  if (strict && !S.close) e.push(['close', 'Enter the closing date and time.']);
  if (S.open && S.close && S.close <= S.open) e.push(['close', 'Closing date and time must be later than the opening date and time.']);
  return e; }
export function validate(r, strict) {
  const e = [], P = r.part, comp = r.kind === 'competition', inter = !comp || r.ctype === 'internal';
  if (!(r.name || '').trim()) e.push(['name', 'Please enter a name.']);
  if (strict && !r.date) e.push(['date', 'Please choose a start date.']);
  if (r.date && r.endDate && r.endDate < r.date) e.push(['date', 'The end date cannot be before the start date.']);
  if (r.isNew) { const s = r.slug || ''; if (strict && !s) e.push(['slug', 'Please enter a web address.']); else if (s && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(s)) e.push(['slug', 'The web address can use lowercase letters, numbers and single hyphens only.']); }
  e.push(...periodErrs(r, strict || r.isNew));
  if (inter && strict) { if (P.aud === 'selbranches' && !P.branchList.length) e.push(['branches', 'Choose at least one branch.']); if (P.aud === 'depts' && !P.deptList.length) e.push(['depts', 'Choose at least one department.']);
    if (P.aud === 'regions' && !P.regions.length) e.push(['regions', 'Choose at least one region.']); if (P.aud === 'people' && !P.people.length) e.push(['people', 'Add at least one selected employee.']);
    if (['bms', 'rms', 'brms'].includes(P.aud) && !(P.people || []).length) e.push(['people', 'Select at least one verified manager.']); }
  if (!inter && strict && !(P.openAud || []).length) e.push(['branches', 'Choose who can enter.']);
  if (P.ageMin !== '' && P.ageMax !== '' && +P.ageMax < +P.ageMin) e.push(['branches', 'The maximum age cannot be lower than the minimum age.']);
  const A = P.approval; if (A.mode === 'min' && (!(+A.min >= 1) || +A.min > P.reviewers.length)) e.push(['team', `Approvals needed must be between 1 and the ${P.reviewers.length} assigned reviewers.`]);
  if (A.mode === 'all' && !P.reviewers.length) e.push(['team', 'Assign reviewers, or choose “Any assigned reviewer”.']);
  if (r.uploads.mode === 'category') { const C = activeCats(r), names = C.map(c => (c.name || '').trim().toLowerCase());
    if (!C.length) e.push(['cats', 'Add at least one upload category, or switch to General upload.']);
    if (names.some(n => !n)) e.push(['cats', 'Every category needs a name.']);
    if (names.some((n, i) => n && names.indexOf(n) !== i)) e.push(['cats', 'Category names must be different.']);
    C.forEach(c => { const mx = +c.max, mn = c.min === '' || c.min == null ? 0 : +c.min, nm = c.name || 'A category';
      if (!Number.isInteger(mx) || mx < 1) e.push(['cats', `${nm}: maximum photos must be a whole number of at least 1.`]);
      else if (!Number.isInteger(mn) || mn < 0) e.push(['cats', `${nm}: minimum photos must be a whole number (0 or more).`]);
      else if (mn > mx) e.push(['cats', `${nm}: the minimum cannot be more than the maximum.`]);
      if (c.required && !(+c.min >= 1)) e.push(['cats', `${nm}: a required category needs a minimum of at least 1.`]);
      if (c.ageMin !== '' && c.ageMax !== '' && c.ageMin != null && c.ageMax != null && +c.ageMax < +c.ageMin) e.push(['cats', `${nm}: the age range is reversed.`]); }); }
  else if (P.max !== '' && P.max != null && !(Number.isInteger(+P.max) && +P.max >= 1)) e.push(['cats', 'Maximum photographs must be a positive whole number.']);
  if (r.notes.some(n => !(n.text || '').trim())) e.push(['notes', 'Every instruction needs some text (or remove it).']);
  if (comp && r.judging) { const J = r.judging;
    if (['points', 'combined'].includes(J.method) && !J.criteria.length) e.push(['judging', 'Add at least one marking criterion.']);
    if (J.criteria.some(c => !(c.name || '').trim() || !(+c.max >= 1))) e.push(['judging', 'Every criterion needs a name and a maximum of at least 1.']); }
  return e;
}
export const ErrBox = ({ err }) => err.length ? <div className="a-err" role="alert"><b>Please check:</b><ul>{err.map(([, m], i) => <li key={i}>{m}</li>)}</ul></div> : null;

/* ======================= components ======================= */
const Sec = ({ id, tone, icon, title, side, children }) => <section className={'a-cfs t-' + tone} id={id}><header><span className="a-cfs-ic"><Ic n={icon} s={15} /></span><h3>{title}</h3>{side && <span className="a-cfs-side">{side}</span>}</header>{children}</section>;
const Fld = ({ label, hint, cls = '', children, err }) => <label className={'a-field ' + cls}>{label}{hint && <> <small>{hint}</small></>}{children}{err && <small className="a-ferr" role="alert">{err}</small>}</label>;
const Req = () => <i className="req">*</i>;
const Seg = ({ value, opts, onChange }) => <div className="a-seg a-cfseg" role="radiogroup">{opts.map(([v, n, dis, t]) =>
  <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} disabled={dis} title={t} onClick={() => onChange(v)}>{n}</button>)}</div>;
const num = v => v === '' ? '' : +v;

/** EmployeePicker — selected people (EPF) + searchable directory. role: review | judge | confirm | any. */
function Picker({ dir, sel, onChange, role = 'review', label = 'Add people' }) {
  const [open, setOpen] = useState(false), [q, setQ] = useState({ t: '', d: '', b: '' });
  const roles = { judge: ['admin', 'manager', 'reviewer'], confirm: ['admin', 'manager'], review: ['admin', 'manager', 'reviewer'] }[role];
  const list = (dir?.employees || []).filter(e => !roles || e.roles.some(x => roles.includes(x)));
  const emp = id => (dir?.employees || []).find(e => e.epf_no === id) || { employee_name: id, epf_no: id };
  const ini = n => (n || '').split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
  const depts = [...new Set(list.map(e => e.department).filter(Boolean))].sort(), brs = [...new Set(list.map(e => e.branch).filter(Boolean))].sort();
  const match = e => (!q.t || `${e.employee_name} ${e.epf_no} ${e.department} ${e.branch}`.toLowerCase().includes(q.t.toLowerCase())) && (!q.d || e.department === q.d) && (!q.b || e.branch === q.b);
  return <div className="a-pp"><div className="a-pp-sel">{sel.length ? sel.map(id => { const e = emp(id); return <span key={id} className="a-pp-chip"><i className="a-av sm">{ini(e.employee_name)}</i>
      <span><b>{e.employee_name}</b><small>{[e.department, e.branch].filter(Boolean).join(' · ')}</small></span>
      <button type="button" aria-label={'Remove ' + e.employee_name} onClick={() => onChange(sel.filter(x => x !== id))}><Ic n="x" s={13} /></button></span>; }) : <small className="a-pp-none">Nobody assigned yet</small>}
    <button type="button" className="a-btn ghost sm" aria-expanded={open} onClick={() => setOpen(!open)}><Ic n={open ? 'up' : 'plus'} s={14} />{open ? 'Done' : label}</button><em className="a-pp-n">{sel.length}</em></div>
    {open && <div className="a-pp-find"><div className="a-pp-bar"><label className="a-search"><Ic n="search" s={15} /><input value={q.t} placeholder="Search name, number, department, branch" aria-label="Search employees" onChange={e => setQ({ ...q, t: e.target.value })} /></label>
        <select value={q.d} aria-label="Department" onChange={e => setQ({ ...q, d: e.target.value })}><option value="">All departments</option>{depts.map(d => <option key={d}>{d}</option>)}</select>
        <select value={q.b} aria-label="Branch" onChange={e => setQ({ ...q, b: e.target.value })}><option value="">All branches</option>{brs.map(b => <option key={b}>{b}</option>)}</select></div>
      <div className="a-pp-list" role="listbox" aria-multiselectable="true">{list.filter(match).map(e => <label key={e.epf_no} className="a-pp-row"><i className="a-av sm">{ini(e.employee_name)}</i>
        <span><b>{e.employee_name}</b><small>{[e.epf_no.startsWith('SAMPLE-') ? '' : e.epf_no, e.department, e.branch].filter(Boolean).join(' · ')}</small></span>
        <input type="checkbox" checked={sel.includes(e.epf_no)} onChange={ev => onChange(ev.target.checked ? [...sel, e.epf_no] : sel.filter(x => x !== e.epf_no))} /></label>)}
        {!list.some(match) && <small className="a-pp-none">No employees match.</small>}</div></div>}</div>;
}

/** MultiSelect — compact chips + searchable list. opts: [[value, label, sub]]. */
function MSel({ opts, sel, onChange, ph }) {
  const [open, setOpen] = useState(false), [q, setQ] = useState('');
  return <div className="a-ms"><div className="a-ms-sel">{sel.length ? sel.map(v => <span key={v} className="a-chip">{(opts.find(o => o[0] === v) || [v, v])[1]}
      <button type="button" aria-label="Remove" onClick={() => onChange(sel.filter(x => x !== v))}><Ic n="x" s={12} /></button></span>) : <small className="a-pp-none">{ph}</small>}
    <button type="button" className="a-btn ghost sm" onClick={() => setOpen(!open)}><Ic n={open ? 'up' : 'plus'} s={14} />{open ? 'Done' : 'Choose'}</button><em className="a-pp-n">{sel.length}</em></div>
    {open && <div className="a-ms-find"><label className="a-search"><Ic n="search" s={15} /><input value={q} placeholder="Search" aria-label="Search" onChange={e => setQ(e.target.value)} /></label>
      <div className="a-ms-list">{opts.filter(o => !q || (o[1] + ' ' + (o[2] || '')).toLowerCase().includes(q.toLowerCase())).map(([v, n, s]) =>
        <label key={v} className="a-check"><input type="checkbox" checked={sel.includes(v)} onChange={e => onChange(e.target.checked ? [...sel, v] : sel.filter(x => x !== v))} />{n}{s && <small>{s}</small>}</label>)}</div></div>}</div>;
}

/* ======================= the form ======================= */
export default function ConfigForm({ r, set, only, errs = [], extra = {}, readOnly }) {
  const dir = useDirectory();
  const [picked, setPicked] = useState('');   // the participation card chosen in this session (manager lists auto-select only then)
  const comp = r.kind === 'competition', open = comp && r.ctype === 'open', One = comp ? 'Competition' : 'Event';
  const P = r.part, U = r.uploads, J = r.judging;
  const up = f => set(x => { const n = structuredClone(x); f(n); return n; });
  const err = k => errs.filter(e => e[0] === k).map(e => e[1]).join(' ') || undefined;
  const C = activeCats(r), noun = comp ? 'entries' : 'photographs';

  const general = <Sec key="general" id="cfGen" tone="ocean" icon="edit" title={`${One} details`}>
    {comp && r.isNew && <div className="a-field">Classification <Req /><Seg value={r.ctype} opts={[['open', 'Open competition'], ['internal', 'Internal competition']]} onChange={v => up(n => { n.ctype = v; })} /></div>}
    <Fld label={<>{One} name <Req /></>} err={err('name')}><input value={r.name || ''} maxLength={90} placeholder={comp ? 'e.g. Road Safety Art 2027' : 'e.g. Christmas 2026'}
      onChange={e => up(n => { n.name = e.target.value; if (n.isNew && !n.slugEdited) n.slug = e.target.value.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-'); })} /></Fld>
    {r.isNew ? <div className="a-field">Website address <small>Only the ending can change, until first published</small>
      <div className="a-url-in"><span>{location.origin}{r.kind === 'event' ? '/event/' : `/${r.ctype}-competition/`}</span><input value={r.slug || ''} aria-label="Web address ending" spellCheck="false" autoComplete="off"
        onChange={e => up(n => { n.slug = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-'); n.slugEdited = true; })} /></div>{err('slug') && <small className="a-ferr">{err('slug')}</small>}</div>
      : null}
    <label className="a-field">Description <small className="a-cnt">{(r.desc || '').length}/240</small><textarea rows={2} maxLength={240} placeholder="One or two sentences shown on the public page" value={r.desc || ''} onChange={e => up(n => { n.desc = e.target.value; })} /></label>
    <div className="a-g3"><Fld label={<>Start date <Req /></>} err={err('date')}><input type="date" value={r.date || ''} onChange={e => up(n => { n.date = e.target.value; })} /></Fld>
      <Fld label="End date"><input type="date" value={r.endDate || ''} min={r.date || ''} onChange={e => up(n => { n.endDate = e.target.value; })} /></Fld>
      <Fld label="Main category"><select value={r.categoryId ?? ''} onChange={e => up(n => { n.categoryId = e.target.value ? +e.target.value : null; })}><option value="">Choose a category</option>
        {(dir?.categories || []).filter(c => c.is_active || c.category_id === r.categoryId).map(c => <option key={c.category_id} value={c.category_id}>{c.category_name}</option>)}</select></Fld></div>
    {extra.cover}
  </Sec>;

  const AUD = [['all', 'All employees'], ['branches', 'All branches'], ['regions', 'Selected regions'], ['selbranches', 'Selected branches'], ['depts', 'Selected departments'], ['ho', 'Head Office'], ['people', 'Authorised employees']];
  const part = <Sec key="part" id="cfPart" tone="corp" icon="user" title="Participation & eligibility">{open ? <>
      <div className="a-field">Eligible participants<div className="a-tgl">{[['public', 'General public'], ['customers', 'Customers'], ['families', 'Employee families'], ['children', 'Children'], ['age', 'Specified age groups']].map(([v, n]) =>
        <label key={v} className={'a-tg' + (P.openAud.includes(v) ? ' on' : '')}><input type="checkbox" checked={P.openAud.includes(v)} onChange={e => up(x => { x.part.openAud = e.target.checked ? [...x.part.openAud, v] : x.part.openAud.filter(y => y !== v); })} />{n}</label>)}</div>{err('branches') && <small className="a-ferr">{err('branches')}</small>}</div>
      {(P.openAud.includes('age') || P.openAud.includes('children')) && <div className="a-g2"><Fld label="Minimum age"><input type="number" min="0" max="120" value={P.ageMin} onChange={e => up(x => { x.part.ageMin = num(e.target.value); })} /></Fld>
        <Fld label="Maximum age"><input type="number" min="0" max="120" value={P.ageMax} onChange={e => up(x => { x.part.ageMax = num(e.target.value); })} /></Fld></div>}
      <Fld label="Eligibility note" hint="Shown to participants"><input value={P.who || ''} placeholder="e.g. Children aged 3–15 of customers and employees" onChange={e => up(x => { x.part.who = e.target.value; })} /></Fld></>
    : <><div className="a-field">Who can take part</div>
      <AudCards value={P.aud} onChange={v => { if (v === P.aud) return; setPicked(v); up(x => { x.part.aud = v; if (MANAGER_AUDS.includes(v)) x.part.people = []; }); }} />
      {BRANCH_AUDS.includes(P.aud) && !MANAGER_AUDS.includes(P.aud) && picked === P.aud && <BranchSync />}
      {MANAGER_AUDS.includes(P.aud) && <ManagerTable key={P.aud} kind={P.aud} sel={P.people || []} autoSelect={picked === P.aud} err={err('people')} onChange={v => up(x => { x.part.people = v; })} />}
      {P.aud === 'regions' && <SelTable title="Regions" cols={['Region', 'Branches']} rows={(dir?.regions || []).map(g => [String(g.region_id), g.region_name, g.branches + ' branches'])} sel={P.regions} err={err('regions')} onChange={v => up(x => { x.part.regions = v; })} />}
      {P.aud === 'selbranches' && <SelTable title="Branches" cols={['Branch', 'Region', 'Code']} rows={(dir?.branches || []).map(b => [b.branch_id, b.branch_name, b.region_name || 'Head Office', b.branch_code || ''])} sel={P.branchList} err={err('branches')} onChange={v => up(x => { x.part.branchList = v; })} />}
      {P.aud === 'depts' && <SelTable title="Departments" cols={['Department']} rows={(dir?.departments || []).map(d => [d.department_name, d.department_name])} sel={P.deptList} err={err('depts')} onChange={v => up(x => { x.part.deptList = v; })} />}
      {P.aud === 'people' && <EmployeeTable sel={P.people} err={err('people')} onChange={v => up(x => { x.part.people = v; })} />}
      {['all', 'branches', 'ho'].includes(P.aud) && <p className="pe-sum"><Ic n="check" s={15} />{({ all: 'Every active employee can take part.', branches: 'Employees of every branch can take part (Head Office is not included).', ho: 'Head Office employees can take part.' })[P.aud]}</p>}</>}
  </Sec>;

  const noDates = !r.sub.open || !r.sub.close, st = noDates ? 'Dates required' : subStatus(r);
  const sub = <Sec key="sub" id="cfSub" tone="corp" icon="clock" title="Submission period" side={<span className={'a-mst s-' + (noDates ? 'req' : st === 'Open' ? 'open' : st === 'Closed' ? 'closed' : 'up')}>{st}</span>}>
    <div className="a-g2"><Fld label={<>Opening date &amp; time <Req /></>} err={err('open')}><input type="datetime-local" required value={r.sub.open || ''} aria-invalid={!!err('open')} onChange={e => up(x => { x.sub.open = e.target.value; })} /></Fld>
      <Fld label={<>Closing date &amp; time <Req /></>} err={err('close')}><input type="datetime-local" required value={r.sub.close || ''} min={r.sub.open || ''} aria-invalid={!!err('close')} onChange={e => up(x => { x.sub.close = e.target.value; })} /></Fld></div>
    <div className="a-sub-st"><small>{(noDates ? 'Enter both the opening and closing date and time' : st === 'Upcoming' ? (r.sub.open ? 'Opens ' + fmt(r.sub.open) + ', ' + r.sub.open.slice(11, 16) : 'Set the submission period')
      : st === 'Open' ? 'Closes ' + fmt(r.sub.close) + ', ' + r.sub.close.slice(11, 16) : 'Closed ' + fmt(r.sub.close)) + (noDates ? '' : ' · Sri Lanka time')}</small></div>
    {extra.link}
  </Sec>;

  const notes = <Sec key="notes" id="cfNotes" tone="amber" icon="info" title="Submission instructions">
    {r.notes.map((n, i) => <div key={i} className={'a-nt t-' + (n.type === 'important' ? 'important' : 'info')}><div className="a-nt-h">
      <select value={n.type || 'info'} aria-label="Classification" onChange={e => up(x => { x.notes[i].type = e.target.value; })}><option value="info">General</option><option value="important">Important</option></select>
      <select value={visKey(n)} aria-label="Visibility" onChange={e => up(x => { x.notes[i].vis = e.target.value === 'public' ? ['upload', 'public'] : [e.target.value]; })}>{NOTE_VIS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
      {C.length > 0 && <select value={n.cat || ''} aria-label="Category" onChange={e => up(x => { x.notes[i].cat = e.target.value; })}><option value="">All categories</option>{C.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
      <span className="a-rowb"><button type="button" aria-label="Move up" disabled={!i} onClick={() => up(x => { [x.notes[i - 1], x.notes[i]] = [x.notes[i], x.notes[i - 1]]; })}><Ic n="up" s={13} /></button>
        <button type="button" aria-label="Move down" disabled={i === r.notes.length - 1} onClick={() => up(x => { [x.notes[i + 1], x.notes[i]] = [x.notes[i], x.notes[i + 1]]; })}><Ic n="down" s={13} /></button>
        <button type="button" aria-label="Remove instruction" onClick={() => up(x => { x.notes.splice(i, 1); })}><Ic n="trash" s={13} /></button></span></div>
      <textarea rows={2} placeholder="e.g. Please upload photographs of your branch celebrations." aria-label="Instruction text" value={n.text || ''} onChange={e => up(x => { x.notes[i].text = e.target.value; })} /></div>)}
    {err('notes') && <small className="a-ferr">{err('notes')}</small>}
    <button type="button" className="a-btn ghost sm a-nt-add" onClick={() => up(x => { x.notes.push({ id: 'n' + Date.now().toString(36), title: '', text: '', type: 'info', vis: ['upload'], cat: '' }); })}><Ic n="plus" s={14} />Add instruction</button>
    <small className="a-note">Use **bold**, "- " bullets or "1. " numbered lines.</small>
  </Sec>;

  const scope = scopesFor(r)[0], unit = ({ employee: 'employee', branch: 'branch', region: 'region', department: 'department', headoffice: 'Head Office group', participant: 'participant' })[scope], max = +P.max || 0;
  const totMax = C.reduce((s, c) => s + (+c.max || 0), 0), totMin = C.filter(c => c.required).reduce((s, c) => s + (+c.min || 0), 0);
  const explain = U.mode === 'general' ? (max ? UNIT[scope][1] : `No limit on the number of ${noun}.`)
    : `Each ${unit} can submit up to ${totMax} ${noun} across these categories${totMin ? `, including at least ${totMin} in required categories` : ''}. Each category is counted separately.`;
  const used = c => (r.items || []).filter(i => i.cat === c.id && i.status !== 'Rejected').length;
  const cc = (id, k, v) => up(x => { const c = x.categories.find(y => y.id === id); c[k] = v; if (k === 'required' && v && !(+c.min)) c.min = 1; });
  const E = U.enhance;
  const cats = [<Sec key="cats" id="cfCats" tone="sky" icon="grid" title="Upload categories & limits">
    <div className="a-cf-row"><div className="a-field">Upload mode<Seg value={U.mode} opts={[['general', 'General upload'], ['category', 'Category-based upload']]}
        onChange={v => up(x => { x.uploads.mode = v; if (v === 'category' && !activeCats(x).length) x.categories.push({ id: 'c' + Date.now().toString(36), name: '', min: 0, max: comp ? 1 : 10, required: false, note: '' }); })} /></div>
      </div>
    <div className="pe-allow"><span className="pe-ai"><Ic n="photos" s={18} /></span>
      {U.mode === 'general' ? <label className="pe-alf"><b>{comp && !open ? UNIT[scope][0].replace('Photographs', 'Entries') : open ? UNIT.participant[0] : UNIT[scope][0]}</b>
        <input type="number" min="1" step="1" value={P.max || ''} placeholder="No limit" aria-label={UNIT[scope][0]} onChange={e => up(x => { x.part.max = num(e.target.value); })} /></label>
        : <b className="pe-alf">Each category's maximum applies per {unit}</b>}
      <small>{UNIT[scope][1]}</small></div>
    {!open && <div className="a-field pe-scope">Upload limit scope
      <div className="pe-scope-o" role="radiogroup" aria-label="Upload limit scope">{[...SCOPES, ...(LEGACY_SCOPE[scope] ? [[scope, ...LEGACY_SCOPE[scope]]] : [])].map(([k, l, ic, d]) =>
        <button key={k} type="button" role="radio" aria-checked={scope === k} className={'pe-scope-c' + (scope === k ? ' on' : '')} onClick={() => scope !== k && up(x => { x.uploads.scope = k; })}>
          <span className="pe-scope-i"><Ic n={ic} s={18} /></span><span className="pe-scope-t"><b>{l}</b><small>{d}</small></span><i className="pe-scope-k" aria-hidden="true">{scope === k && <Ic n="check" s={12} />}</i></button>)}</div>
      {scopeWarn(scope, P.aud, comp) && <p className="pe-scope-w" role="status"><Ic n="alert" s={14} /><span>{scopeWarn(scope, P.aud, comp)}</span></p>}</div>}
    {U.mode === 'category' && <div className="a-ct" role="table"><div className="a-ct-h" role="row"><span>Category</span><span>Min</span><span>Max</span>{open ? <span>Ages</span> : <span>Required</span>}<span /></div>
      {C.map((c, i) => <div key={c.id} className="a-ct-r" role="row"><input value={c.name || ''} placeholder="Category name" aria-label="Category name" onChange={e => cc(c.id, 'name', e.target.value)} />
        <label className="a-ct-n"><small>Min</small><input type="number" min="0" step="1" value={c.min ?? ''} aria-label="Minimum photographs" onChange={e => cc(c.id, 'min', num(e.target.value))} /></label>
        <label className="a-ct-n"><small>Max</small><input type="number" min="1" step="1" value={c.max ?? ''} aria-label="Maximum photographs" onChange={e => cc(c.id, 'max', num(e.target.value))} /></label>
        {open ? <span className="a-ct-age"><input type="number" min="0" value={c.ageMin ?? ''} placeholder="Age" aria-label="Minimum age" onChange={e => cc(c.id, 'ageMin', num(e.target.value))} />
            <input type="number" min="0" value={c.ageMax ?? ''} placeholder="to" aria-label="Maximum age" onChange={e => cc(c.id, 'ageMax', num(e.target.value))} /></span>
          : <label className="a-ct-req"><input type="checkbox" checked={!!c.required} onChange={e => cc(c.id, 'required', e.target.checked)} /><em className="a-m-lbl">Required</em><span>{c.required ? 'Yes' : 'No'}</span></label>}
        <span className="a-rowb"><button type="button" aria-label="Move up" disabled={!i} onClick={() => up(x => { const a = x.categories, k = a.findIndex(y => y.id === c.id); [a[k - 1], a[k]] = [a[k], a[k - 1]]; })}><Ic n="up" s={13} /></button>
          <button type="button" aria-label="Move down" disabled={i === C.length - 1} onClick={() => up(x => { const a = x.categories, k = a.findIndex(y => y.id === c.id); [a[k + 1], a[k]] = [a[k], a[k + 1]]; })}><Ic n="down" s={13} /></button>
          <button type="button" aria-label={'Remove ' + c.name} onClick={() => up(x => { const y = x.categories.find(z => z.id === c.id); if (used(c)) y.archived = true; else x.categories = x.categories.filter(z => z.id !== c.id); })}><Ic n="trash" s={13} /></button></span>
        <input className="a-ct-note" value={c.note || ''} placeholder="Instruction for this category (optional)" aria-label="Category instruction" onChange={e => cc(c.id, 'note', e.target.value)} />
        {used(c) > 0 && <small className="a-ct-used">{used(c)} {noun} received</small>}</div>)}
      {!C.length && <p className="a-pp-none">No categories yet.</p>}
      <div className="a-crt-f"><button type="button" className="a-btn ghost sm" onClick={() => up(x => { x.categories.push({ id: 'c' + Date.now().toString(36), name: '', min: 0, max: comp ? 1 : 10, required: false, note: '' }); })}><Ic n="plus" s={14} />Add category</button>
        <span>Maximum possible total <b>{totMax}</b></span></div></div>}
    {err('cats') && <small className="a-ferr">{err('cats')}</small>}
    {U.mode !== 'general' && <p className="a-cf-rule"><Ic n="info" s={14} /><span>{explain}</span></p>}
    {r.id && !r.isNew && <a className="a-link a-cf-open" href={submitRoute(r)} target="_blank" rel="noopener"><Ic n="external" s={14} /> Open the participant submission page</a>}
  </Sec>,
  <Sec key="enh" id="cfEnh" tone="sky" icon="image" title="Photo enhancement"><div className="a-pe-opts">
    {[['enabled', 'Allow photo enhancement', comp ? 'Switch off when the rules require the original file, unchanged (e.g. artwork or photography judging).' : 'Recommended for event photographs.'],
      ['auto', 'Auto Enhance by default', 'Gentle brightness, contrast, colour and warmth, calculated for each photograph. Participants can switch it off.', !E.enabled],
      ['manual', 'Allow manual editing', 'Brightness, contrast, saturation, warmth, rotate and simple crop.', !E.enabled]].map(([k, l, s, dis]) =>
      <label key={k} className="a-check a-pe-opt"><input type="checkbox" checked={!!E[k]} disabled={dis} onChange={e => up(x => { x.uploads.enhance = { ...x.uploads.enhance, [k]: e.target.checked }; if (k === 'enabled' && e.target.checked && x.kind === 'event') Object.assign(x.uploads.enhance, { auto: true, manual: true }); })} />
        <span><b>{l}</b><small>{s}</small></span></label>)}</div>
    <p className="a-note">{E.enabled ? 'Editing happens on the participant’s device; only the final photograph is uploaded (at most 2560 px on the long edge).' : 'The original file is uploaded exactly as chosen; no editing tools are shown.'}</p></Sec>];

  const A = P.approval, nRev = P.reviewers.length, need = A.mode === 'all' ? Math.max(1, nRev) : A.mode === 'min' ? +A.min || 1 : 1;
  const team = <Sec key="team" id="cfTeam" tone="turq" icon="check" title={comp ? 'Approval team · entry approval' : 'Approval team'}>
    <div className="a-field">{comp ? 'Entry reviewers' : 'Photo reviewers'} <small>Leave empty to let any reviewer or manager decide</small><Picker dir={dir} sel={P.reviewers} onChange={v => up(x => { x.part.reviewers = v; })} label="Add reviewers" /></div>
    <div className="a-field">Decision rule<Seg value={A.mode} opts={[['any', 'Any assigned reviewer'], ['all', 'All assigned reviewers', !nRev], ['min', 'Minimum approvals', nRev < 2]]} onChange={v => up(x => { x.part.approval.mode = v; })} /></div>
    {A.mode === 'min' && <div className="a-g2"><Fld label="Approvals needed"><input type="number" min="1" max={Math.max(1, nRev)} value={A.min} onChange={e => up(x => { x.part.approval.min = +e.target.value || ''; })} /></Fld><span /></div>}
    {err('team') && <small className="a-ferr">{err('team')}</small>}
    <small className="a-note a-cf-short">{need === 1 ? 'One approval is enough.' : <>Needs <b>{need}</b> approvals from different reviewers.</>} One rejection rejects it.</small>
  </Sec>;

  const judging = comp && <Judging key="judging" J={J} r={r} dir={dir} up={up} err={err('judging')} />;
  const S = { general, part, sub, notes, cats, team, judging };
  const has = k => !only || only.includes(k);
  let L = ['general', 'part', 'sub'].filter(has), R = ['notes', 'cats', 'team', ...(comp ? ['judging'] : [])].filter(has);
  if (only && only.includes('team')) { L = ['notes', 'cats']; R = ['team', ...(comp ? ['judging'] : [])]; }
  else if (only && only.includes('general') && only.includes('part')) { L = ['general', ...(has('sub') ? ['sub'] : [])]; R = ['part']; }   // wizard step 1
  else if (only && only.length > 1) { L = [only[0]]; R = only.slice(1); }
  return <fieldset disabled={readOnly} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
    <div className={'a-cfg' + (L.length && R.length ? '' : ' one')}>{L.length > 0 && <div className="a-cfg-c">{L.map(k => S[k])}</div>}{R.length > 0 && <div className="a-cfg-c">{R.map(k => S[k])}</div>}</div></fieldset>;
}

/* Selection & judging: structure (direct / one round / two rounds), panels, advancement, criteria, final confirmation. */
function Judging({ J, r, dir, up, err }) {
  const locked = Object.values(r.stageState || {}).some(s => s?.closed);
  const m = J.method, mode = m === 'direct' ? 'direct' : (m === 'shortlist' && J.rounds === 2) || m === 'combined' ? 'two' : 'one';
  const rounds = mode === 'direct' ? [] : mode === 'one' ? [{ n: 1, type: m === 'points' ? 'points' : 'shortlist', fixed: false }] : [{ n: 1, type: 'shortlist', fixed: true }, { n: 2, type: m === 'combined' ? 'points' : 'shortlist', fixed: false }];
  const setMode = v => up(x => { const j = x.judging; if (v === 'direct') j.method = 'direct'; else if (v === 'one') { j.method = j.method === 'points' ? 'points' : 'shortlist'; j.rounds = 1; } else { j.method = j.method === 'points' || j.method === 'combined' ? 'combined' : 'shortlist'; j.rounds = 2; } });
  const setType = (x, t) => up(y => { const j = y.judging; if (mode === 'one') j.method = t === 'points' ? 'points' : 'shortlist'; else j.method = t === 'points' ? 'combined' : 'shortlist'; });
  const tot = J.criteria.reduce((s, c) => s + (+c.max || 0), 0);
  const AW = ['Overall Winner', 'First Place', 'Second Place', 'Third Place', 'Merit Award', 'Special Recognition'];
  const [aw, setAw] = useState('');
  return <Sec id="cfJudge" tone="indigo" icon="award" title="Selection & judging">
    {locked && <p className="a-cf-rule warn"><Ic n="alert" s={14} /><span>A judging round is already under way, so the structure is locked. Reopen the round in Judging &amp; Winners first — completed rounds are never changed silently.</span></p>}
    <div className="a-field">Judging structure<Seg value={mode} onChange={setMode} opts={[['direct', 'Direct winner selection', locked], ['one', 'One selection round', locked], ['two', 'Two selection rounds', locked]]} /></div>
    {rounds.map(x => { const ru = x.n - 1, key = x.type === 'points' ? 'scoreJudges' : null, pl = key ? J.scoreJudges : J.roundJudges[ru] || [];
      return <div key={x.n} className="a-jr"><div className="a-jr-h"><b>Round {x.n}</b>{x.fixed ? <span className="a-jr-t">Shortlisting</span> : <Seg value={x.type} onChange={t => setType(x, t)} opts={[['shortlist', 'Shortlisting', locked], ['points', 'Points-based judging', locked]]} />}<em className="a-pp-n" title="Assigned">{pl.length}</em></div>
        <div className="a-field">{x.type === 'points' ? 'Judging panel' : 'Selection panel'} <small>Leave empty to use any judge</small>
          <Picker dir={dir} sel={pl} role="judge" label="Add judges" onChange={v => up(y => { if (key) y.judging.scoreJudges = v; else { y.judging.roundJudges[ru] = v; } })} /></div>
        {x.type === 'shortlist' ? <div className="a-g2"><Fld label="Advancement"><select value={J.advance[ru] || 'manual'} onChange={e => up(y => { y.judging.advance[ru] = e.target.value; })}>
            <option value="manual">Administrator confirms</option><option value="majority">Majority of judges</option><option value="min">Minimum recommendations</option></select></Fld>
          {J.advance[ru] === 'min' ? <Fld label="Recommendations needed"><input type="number" min="1" value={J.minVotes[ru] ?? ''} onChange={e => up(y => { y.judging.minVotes[ru] = num(e.target.value); })} /></Fld>
            : <Fld label="Shortlist size" hint="Optional"><input type="number" min="1" value={J.shortlistN[ru] ?? ''} placeholder="Any" onChange={e => up(y => { y.judging.shortlistN[ru] = num(e.target.value); })} /></Fld>}</div>
          : <><div className="a-field">Marking criteria<div className="a-crt"><div className="a-crt-h"><span>Criterion</span><span>Guideline</span><span>Max</span><span /></div>
              {J.criteria.map((c, i) => <div key={c.id || i} className="a-crt-r"><input value={c.name} placeholder="e.g. Creativity" aria-label="Criterion" disabled={locked} onChange={e => up(y => { y.judging.criteria[i].name = e.target.value; })} />
                <input value={c.desc || ''} placeholder="Short guideline" aria-label="Guideline" disabled={locked} onChange={e => up(y => { y.judging.criteria[i].desc = e.target.value; })} />
                <input type="number" min="1" value={c.max} aria-label="Maximum marks" disabled={locked} onChange={e => up(y => { y.judging.criteria[i].max = num(e.target.value); })} />
                {!locked && <span className="a-rowb"><button type="button" aria-label="Move up" disabled={!i} onClick={() => up(y => { const a = y.judging.criteria; [a[i - 1], a[i]] = [a[i], a[i - 1]]; })}><Ic n="up" s={13} /></button>
                  <button type="button" aria-label="Move down" disabled={i === J.criteria.length - 1} onClick={() => up(y => { const a = y.judging.criteria; [a[i + 1], a[i]] = [a[i], a[i + 1]]; })}><Ic n="down" s={13} /></button>
                  <button type="button" aria-label="Remove" onClick={() => up(y => { y.judging.criteria.splice(i, 1); })}><Ic n="trash" s={13} /></button></span>}</div>)}
              {!J.criteria.length && <p className="a-pp-none">No criteria yet — add the first one.</p>}
              <div className="a-crt-f">{locked ? <small><Ic n="key" s={12} /> Locked — judging has started.</small> : <button type="button" className="a-btn ghost sm" onClick={() => up(y => { y.judging.criteria.push({ id: 'k' + Date.now().toString(36), name: '', desc: '', max: 10 }); })}><Ic n="plus" s={14} />Add criterion</button>}
                <span>Total <b>{tot}</b></span></div></div></div>
            <div className="a-g2"><Fld label="Minimum qualifying score" hint="Optional"><input type="number" min="0" value={J.minScore} placeholder="None" onChange={e => up(y => { y.judging.minScore = num(e.target.value); })} /></Fld><span /></div></>}
      </div>; })}
    {mode !== 'direct' && <label className="a-check"><input type="checkbox" checked={!!J.anonymous} onChange={e => up(y => { y.judging.anonymous = e.target.checked; })} /> Anonymous judging <small>Judges see an entry reference and category only.</small></label>}
    <div className="a-jr fin"><div className="a-jr-h"><b>Final winner confirmation</b><em className="a-pp-n">{(J.confirmers || []).length}</em></div>
      <div className="a-field">Decision makers <small>Leave empty to allow {J.confirmBy === 'manager' ? 'competition managers' : 'system administrators'}</small>
        <Picker dir={dir} sel={J.confirmers || []} role="confirm" label="Add decision makers" onChange={v => up(y => { y.judging.confirmers = v; })} /></div>
      <div className="a-g2"><Fld label="Winners per category"><input type="number" min="1" value={J.winnersN} placeholder="No fixed number" onChange={e => up(y => { y.judging.winnersN = num(e.target.value); })} /></Fld>
        <Fld label="Winner format"><select value={J.winnerMode} onChange={e => up(y => { y.judging.winnerMode = e.target.value; })}><option value="ranked">Ranked (1st, 2nd, 3rd …)</option><option value="equal">Equal recognition</option></select></Fld></div>
      <div className="a-field">Award titles<div className="a-chips">{r.awards.map((a, i) => <span key={a} className="a-chip">{a}<button type="button" aria-label={'Remove ' + a} onClick={() => up(y => { y.awards.splice(i, 1); })}><Ic n="x" s={12} /></button></span>)}
        <span className="a-addrow sm"><input value={aw} list="awSug" placeholder="Add award" maxLength={40} onChange={e => setAw(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (aw.trim() && !r.awards.includes(aw.trim())) up(y => { y.awards.push(aw.trim()); }); setAw(''); } }} />
          <datalist id="awSug">{AW.filter(a => !r.awards.includes(a)).map(a => <option key={a} value={a} />)}</datalist>
          <button type="button" className="a-btn ghost sm" onClick={() => { if (aw.trim() && !r.awards.includes(aw.trim())) up(y => { y.awards.push(aw.trim()); }); setAw(''); }}>Add</button></span></div></div>
      <div className="a-field">Who confirms the results<Seg value={J.confirmBy} onChange={v => up(y => { y.judging.confirmBy = v; })} opts={[['admin', 'System administrators'], ['manager', 'Competition managers']]} /></div>
    </div>
    {err && <small className="a-ferr">{err}</small>}
  </Sec>;
}
