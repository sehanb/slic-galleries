import { useEffect, useRef, useState } from 'react';
import { api } from '../services/api.js';
import { Ic, useUi } from './ui.jsx';
import { OrgMap, orgPayload, orgReady } from './OrgMap.jsx';
import { useDirectory } from './ConfigForm.jsx';

/* Participation & eligibility (event / internal competition settings and the creation wizards):
   selectable participation cards · the matching selection table shown at once (regions, branches, departments, or the
   Selected employees table with Add Employee — looked up through the API's Employee Details service) · the allowance unit,
   which follows the participation type (per employee, per branch, per region, per department, Head Office as one group).
   Saved in participation_settings_json as before: aud, regions, branch_list, dept_list, people (EPF numbers), max, scope. */
export const AUD = [['all', 'All employees', 'users'], ['branches', 'All branches', 'events'], ['regions', 'Selected regions', 'globe'], ['selbranches', 'Selected branches', 'homepage'],
  ['depts', 'Selected departments', 'briefcase'], ['ho', 'Head Office', 'key'], ['bms', 'Branch Managers', 'bmgr'], ['rms', 'Regional Managers', 'hier'],
  ['brms', 'Branch & Regional Managers', 'mgrs'], ['people', 'Selected employees', 'user']];
/** Participation types whose lists come from the corporate branch directory (synchronised automatically when chosen). */
export const BRANCH_AUDS = ['branches', 'selbranches', 'regions', 'bms', 'rms', 'brms'];
export const MANAGER_AUDS = ['bms', 'rms', 'brms'];
/** The allowance unit of a participation type (same rule as the API's RecordRules.DerivedScope). */
export const scopeOf = aud => ({ branches: 'branch', selbranches: 'branch', regions: 'region', depts: 'department', ho: 'headoffice' })[aud] || 'employee';
export const UNIT = {
  employee: ['Photographs per employee', 'Each employee has their own allowance.'],
  branch: ['Photographs per branch', 'All employees in each branch share this upload allowance.'],
  region: ['Photographs per region', 'All employees in each selected region share this upload allowance.'],
  department: ['Photographs per department', 'All employees in each selected department share this upload allowance.'],
  headoffice: ['Photographs for Head Office', 'All Head Office employees share this upload allowance.'],
  participant: ['Entries per participant', 'Each participant has their own allowance.']
};
const SIZES = [10, 25, 50];
const ini = n => String(n || '').replace(/^\d+\s*-\s*/, '').split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase() || '?';

/** Pagination footer shared by the tables. */
function Pager({ n, page, size, setPage, setSize }) {
  const pages = Math.max(1, Math.ceil(n / size)), p = Math.min(page, pages);
  if (!n) return null;
  return <div className="pe-pg"><span>Showing {(p - 1) * size + 1}–{Math.min(n, p * size)} of {n}</span>
    <label>Per page<select value={size} onChange={e => { setSize(+e.target.value); setPage(1); }}>{SIZES.map(s => <option key={s}>{s}</option>)}</select></label>
    <span className="pe-pgb"><button type="button" aria-label="Previous page" disabled={p <= 1} onClick={() => setPage(p - 1)}><Ic n="back" s={15} /></button><b>Page {p} of {pages}</b>
      <button type="button" aria-label="Next page" disabled={p >= pages} onClick={() => setPage(p + 1)}><Ic n="next" s={15} /></button></span></div>;
}

/** Participation type cards (one choice). */
export function AudCards({ value, onChange }) {
  return <div className="pe-cards" role="radiogroup" aria-label="Who can take part">{AUD.map(([v, n, i]) =>
    <button key={v} type="button" role="radio" aria-checked={value === v} className={'pe-card' + (value === v ? ' on' : '')} onClick={() => onChange(v)}>
      <span className="pe-ci"><Ic n={i} s={18} /></span><b>{n}</b><span className="pe-dot" aria-hidden="true"><Ic n="check" s={12} /></span></button>)}</div>;
}

/** Selection table for regions / branches / departments: search, select on page, pagination; selections kept across pages. */
export function SelTable({ title, rows, sel, onChange, cols, err }) {
  const [q, setQ] = useState(''), [only, setOnly] = useState(false), [page, setPage] = useState(1), [size, setSize] = useState(10);
  const set = new Set(sel);
  const L = rows.filter(r => (!only || set.has(r[0])) && (!q || r.slice(1).join(' ').toLowerCase().includes(q.toLowerCase())));
  const pages = Math.max(1, Math.ceil(L.length / size)), p = Math.min(page, pages), shown = L.slice((p - 1) * size, p * size);
  const allOn = shown.length > 0 && shown.every(r => set.has(r[0]));
  const toggle = (v, on) => onChange(on ? [...sel, v] : sel.filter(x => x !== v));
  return <div className="pe-tbl"><div className="pe-th"><b>{title}</b><em className="pe-cnt">{sel.length} selected</em>
      <label className="a-search pe-q"><Ic n="search" s={15} /><input type="search" value={q} placeholder="Search" aria-label={'Search ' + title.toLowerCase()} onChange={e => { setQ(e.target.value); setPage(1); }} /></label>
      <label className="a-check sm pe-only"><input type="checkbox" checked={only} onChange={e => { setOnly(e.target.checked); setPage(1); }} />Selected only</label></div>
    {err && <small className="a-ferr" role="alert">{err}</small>}
    <div className="pe-rows" role="table">
      <div className="pe-r pe-h" role="row"><span role="columnheader"><input type="checkbox" aria-label="Select all on this page" checked={allOn} disabled={!shown.length}
        onChange={e => onChange(e.target.checked ? [...new Set([...sel, ...shown.map(r => r[0])])] : sel.filter(x => !shown.some(r => r[0] === x)))} /></span>{cols.map(c => <span key={c} role="columnheader">{c}</span>)}</div>
      {shown.map(r => <label key={r[0]} className={'pe-r' + (set.has(r[0]) ? ' on' : '')} role="row"><span role="cell"><input type="checkbox" checked={set.has(r[0])} onChange={e => toggle(r[0], e.target.checked)} /></span>
        {r.slice(1, cols.length + 1).map((c, i) => <span key={i} role="cell" className={i ? 'sub' : 'main'}>{c}</span>)}</label>)}
      {!shown.length && <p className="pe-none">{only ? 'Nothing selected yet.' : 'Nothing matches.'}</p>}</div>
    <Pager n={L.length} page={p} size={size} setPage={setPage} setSize={setSize} /></div>;
}

/** Selected employees: the employees registered in GALLERY_EMPLOYEES, one server page at a time, with a checkbox each; the
 *  record's selection (EPF numbers) is ticked and kept across pages, searches, filters and wizard steps. Add Employee looks a
 *  new person up through the Employee Details API, registers them and selects them. */
export function EmployeeTable({ sel, onChange, err }) {
  const { toast } = useUi();
  const [d, setD] = useState(null), [q, setQ] = useState(''), [qq, setQq] = useState(''), [dep, setDep] = useState(''), [br, setBr] = useState(''), [only, setOnly] = useState(false);
  const [page, setPage] = useState(1), [size, setSize] = useState(10), [adding, setAdding] = useState(false), [tick, setTick] = useState(0);
  useEffect(() => { const t = setTimeout(() => { setQq(q); setPage(1); }, 250); return () => clearTimeout(t); }, [q]);
  const selKey = only ? sel.join('|') : '';   // the selection only changes the rows when "Selected only" is on
  useEffect(() => { let on = true;
    api.post('/api/participants/directory', { q: qq, branch: br, department: dep, only_selected: only, selected: sel, page, size }).then(x => on && setD(x), e => on && toast(e.message, 'bad'));
    return () => { on = false; }; }, [qq, br, dep, only, page, size, selKey, tick]);   // eslint-disable-line react-hooks/exhaustive-deps
  const S = new Set(sel), items = d?.items || [];
  const toggle = (epf, on) => onChange(on ? [...sel, epf] : sel.filter(x => x !== epf));
  const allOn = items.length > 0 && items.every(r => S.has(r.epf_no));
  const pages = d?.pages || 1;
  return <div className="pe-tbl pe-emp">
    <div className="pe-th"><b>Employees</b><em className="pe-cnt">{sel.length} of {d?.registered ?? '…'} selected</em>
      <button type="button" className="a-btn sm pe-add" onClick={() => setAdding(true)}><Ic n="plus" s={15} />Add Employee</button></div>
    {err && <small className="a-ferr" role="alert">{err}</small>}
    <div className="pe-filters"><label className="a-search pe-q"><Ic n="search" s={15} /><input type="search" value={q} placeholder="Search name or EPF" aria-label="Search employees" onChange={e => setQ(e.target.value)} /></label>
      <select value={br} aria-label="Branch" onChange={e => { setBr(e.target.value); setPage(1); }}><option value="">All branches</option>{(d?.branches || []).map(b => <option key={b}>{b}</option>)}</select>
      <select value={dep} aria-label="Department" onChange={e => { setDep(e.target.value); setPage(1); }}><option value="">All departments</option>{(d?.departments || []).map(x => <option key={x}>{x}</option>)}</select>
      <label className="a-check sm pe-only"><input type="checkbox" checked={only} onChange={e => { setOnly(e.target.checked); setPage(1); }} />Selected only</label></div>
    <div className="pe-rows pe-erows" role="table" aria-label="Registered employees">
      <div className="pe-r pe-h" role="row"><span role="columnheader"><input type="checkbox" aria-label="Select all on this page" checked={allOn} disabled={!items.length}
        onChange={e => onChange(e.target.checked ? [...new Set([...sel, ...items.map(r => r.epf_no)])] : sel.filter(x => !items.some(r => r.epf_no === x)))} /></span>
        <span role="columnheader">Employee</span><span role="columnheader">EPF</span><span role="columnheader">Branch</span><span role="columnheader">Department</span></div>
      {!d ? <p className="pe-none">Loading employees…</p> : items.map(r => { const on = S.has(r.epf_no);
        return <label key={r.epf_no} className={'pe-r' + (on ? ' on' : '')} role="row"><span role="cell"><input type="checkbox" checked={on} aria-label={'Select ' + r.employee_name} onChange={e => toggle(r.epf_no, e.target.checked)} /></span>
          <span role="cell" className="pe-who"><i className="pe-av">{ini(r.employee_name)}</i><b>{r.employee_name}</b>{r.employee_status !== 'ACTIVE' && <span className="pe-st bad">Inactive</span>}</span>
          <span role="cell" className="sub" data-l="EPF">{r.epf_no}</span><span role="cell" className="sub" data-l="Branch">{r.branch || '—'}</span><span role="cell" className="sub" data-l="Department">{r.department || '—'}</span></label>; })}
      {d && !items.length && <p className="pe-none">{only ? 'No employees selected yet.' : d.registered ? 'No registered employees match.' : 'No employees are registered yet — use Add Employee.'}</p>}</div>
    {d?.missing?.length > 0 && <p className="pe-miss"><Ic n="info" s={14} />{d.missing.length} selected EPF number{d.missing.length === 1 ? ' is' : 's are'} not registered any more: {d.missing.slice(0, 5).join(', ')}
      <button type="button" className="a-link" onClick={() => onChange(sel.filter(x => !d.missing.includes(x)))}>Remove</button></p>}
    {d && d.total > 0 && <div className="pe-pg"><span>Showing {(d.page - 1) * d.size + 1}–{Math.min(d.total, d.page * d.size)} of {d.total}</span>
      <label>Per page<select value={size} onChange={e => { setSize(+e.target.value); setPage(1); }}>{SIZES.map(s => <option key={s}>{s}</option>)}</select></label>
      <span className="pe-pgb"><button type="button" aria-label="Previous page" disabled={d.page <= 1} onClick={() => setPage(d.page - 1)}><Ic n="back" s={15} /></button><b>Page {d.page} of {pages}</b>
        <button type="button" aria-label="Next page" disabled={d.page >= pages} onClick={() => setPage(d.page + 1)}><Ic n="next" s={15} /></button></span></div>}
    {adding && <AddEmployee have={[]} onClose={() => setAdding(false)} onAdd={row => { if (!sel.includes(row.epf_no)) onChange([...sel, row.epf_no]); setAdding(false); setTick(t => t + 1);
      toast(`${row.employee_name} ${sel.includes(row.epf_no) ? 'is already selected' : 'registered and selected'}.`); }} />}
  </div>;
}

const LOOKUP_ERR = { EMPLOYEE_NOT_FOUND: 'Employee not found', EMPLOYEE_INACTIVE: 'Inactive employee', EMPLOYEE_NOT_VERIFIED: 'Employee could not be verified',
  COST_CENTER_NOT_FOUND: 'Branch or department not found', EMPLOYEE_API_UNAVAILABLE: 'Employee service unavailable', HEAD_OFFICE_NOT_CONFIGURED: 'Head Office not configured' };
/** Add Employee: EPF → verified preview → confirm (no roles; never an administrator). */
function AddEmployee({ have, onClose, onAdd }) {
  const [epf, setEpf] = useState(''), [busy, setBusy] = useState(''), [err, setErr] = useState(null), [emp, setEmp] = useState(null), input = useRef(null), [org, setOrg] = useState(null), dir = useDirectory();
  useEffect(() => { const k = e => e.key === 'Escape' && !busy && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [busy, onClose]);
  const fail = e => setErr({ t: LOOKUP_ERR[e.code] || (e.status ? 'Could not add this employee' : 'No network connection'), m: e.status ? e.message : 'Check your connection and try again.', temp: e.code === 'EMPLOYEE_API_UNAVAILABLE' || !e.status });
  const search = async () => { const v = epf.trim(); if (!v || busy) return; setBusy('search'); setErr(null); setEmp(null); setOrg(null);
    try { setEmp(await api.get('/api/participants/lookup/' + encodeURIComponent(v))); } catch (e) { fail(e); } finally { setBusy(''); } };
  const dup = emp && have.some(x => x.toLowerCase() === emp.epf_no.toLowerCase());
  const confirm = async () => { if (!emp || dup || busy) return; setBusy('add'); setErr(null);
    try { onAdd(await api.post('/api/participants/add', { epf_no: emp.epf_no, ...orgPayload(org) })); } catch (e) { fail(e); } finally { setBusy(''); } };
  return <div className="a-modal-bg adm us-bg" onClick={e => e.target === e.currentTarget && !busy && onClose()}><div className="a-modal us-dlg pe-addm" role="dialog" aria-modal="true" aria-labelledby="peAddT">
    <header className="us-dh"><span className="us-dhi"><Ic n="user" s={18} /></span><span><h3 id="peAddT">Add employee</h3><small>Find an employee by EPF number to let them take part.</small></span><button type="button" className="a-ibtn" aria-label="Close" disabled={!!busy} onClick={onClose}><Ic n="x" s={18} /></button></header>
    <div className="us-db">
      <form className="us-find" onSubmit={e => { e.preventDefault(); search(); }}>
        <label className="a-search us-epf"><Ic n="search" s={16} /><input ref={input} autoFocus inputMode="numeric" autoComplete="off" placeholder="Enter employee EPF number" aria-label="Employee EPF number" value={epf} disabled={!!emp || busy === 'search'} onChange={e => { setEpf(e.target.value); setErr(null); }} /></label>
        {emp ? <button type="button" className="a-btn ghost" disabled={!!busy} onClick={() => { setEmp(null); setErr(null); setTimeout(() => input.current?.focus(), 30); }}>Change</button>
          : <button type="submit" className="a-btn" disabled={!epf.trim() || !!busy}>{busy === 'search' ? 'Searching…' : 'Search'}</button>}</form>
      {busy === 'search' && <p className="us-load" role="status"><span className="us-spin" />Checking the employee with the HR directory…</p>}
      {err && <div className={'us-err' + (err.temp ? ' temp' : '')} role="alert"><Ic n={err.temp ? 'clock' : 'alert'} s={17} /><span><b>{err.t}</b>{err.m}</span></div>}
      {emp && <div className="us-prof"><i className="us-av lg">{ini(emp.employee_name)}</i><div className="us-pn"><b>{emp.employee_name}</b><span><span className="us-st">Active</span>{dup && <span className="us-st warn">Already selected</span>}</span></div>
        <dl className="us-pg"><div><dt>EPF number</dt><dd>{emp.epf_no}</dd></div><div><dt>Email</dt><dd>{emp.email || '—'}</dd></div><div><dt>Mobile</dt><dd>{emp.mobile_no || '—'}</dd></div><div><dt>Status</dt><dd>Active</dd></div></dl></div>}
      {emp && <OrgMap p={emp} value={org} onChange={setOrg} />}
    </div>
    <footer className="us-df"><button type="button" className="a-btn ghost" disabled={!!busy} onClick={onClose}>Cancel</button>
      <button type="button" className="a-btn" disabled={!emp || dup || !!busy || !orgReady(emp, org, dir)} onClick={confirm}><Ic n="plus" s={16} />{busy === 'add' ? 'Adding…' : 'Add Employee'}</button></footer></div></div>;
}
