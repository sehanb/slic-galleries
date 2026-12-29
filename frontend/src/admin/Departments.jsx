import { useEffect, useState } from 'react';
import { api } from '../services/api.js';
import { AddDepartment } from './OrgMap.jsx';
import { Ic, useUi } from './ui.jsx';

/* Settings → Departments (System / Super Administrators; the API checks every call): GALLERY_DEPARTMENTS with employee counts,
   add and edit (name, active). Codes never change and departments are never deleted (history keeps its references). */
export default function Departments() {
  const { toast } = useUi();
  const [d, setD] = useState(null), [q, setQ] = useState(''), [page, setPage] = useState(1), [size, setSize] = useState(25), [edit, setEdit] = useState(null);
  const load = () => api.get('/api/departments-admin').then(setD, e => toast(e.message, 'bad'));
  useEffect(() => { load(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const L = (d?.departments || []).filter(x => !q || `${x.department_id} ${x.department_name}`.toLowerCase().includes(q.toLowerCase()));
  const pages = Math.max(1, Math.ceil(L.length / size)), p = Math.min(page, pages), shown = L.slice((p - 1) * size, p * size);
  return <section className="a-card bd dp">
    <header className="au-head"><span className="au-hi"><Ic n="briefcase" s={20} /></span><span className="au-ht"><h2>Departments</h2><small>Head Office departments used for employees, eligibility and cost-centre matching</small></span>
      <button type="button" className="a-btn" onClick={() => setEdit({})}><Ic n="plus" s={16} />Add Department</button></header>
    <div className="au-cards dp-cards">{[['Total departments', d?.total, 'briefcase', 'teal'], ['Active departments', d?.active, 'check', 'green']].map(([l, v, i, t]) =>
      <div key={l} className={'au-card au-c-' + t}><span className="au-ci"><Ic n={i} s={18} /></span><b>{v ?? '–'}</b><small>{l}</small></div>)}</div>
    <div className="au-bar"><label className="a-search au-q"><Ic n="search" s={16} /><input type="search" placeholder="Search department name or code" value={q} onChange={e => { setQ(e.target.value); setPage(1); }} aria-label="Search departments" /></label></div>
    <div className="bd-list" role="table" aria-label="Departments">
      <div className="bd-row dp-row bd-h" role="row"><span role="columnheader">Code</span><span role="columnheader">Department</span><span role="columnheader">Employees</span><span role="columnheader">Status</span><span role="columnheader" /></div>
      {!d ? <p className="au-none">Loading…</p> : shown.map(x => <div key={x.department_id} className="bd-row dp-row" role="row">
        <span role="cell" className="bd-code">{x.department_id}</span><span role="cell" className="bd-name"><b>{x.department_name}</b></span>
        <span role="cell" data-l="Employees">{x.employees}</span><span role="cell"><span className={'pm-st ' + (x.is_active ? 's-ok' : 's-mute')}>{x.is_active ? 'Active' : 'Inactive'}</span></span>
        <span role="cell" className="dp-act"><button type="button" className="a-btn ghost sm" onClick={() => setEdit(x)}><Ic n="edit" s={14} />Edit</button></span></div>)}
      {d && !shown.length && <p className="au-none">No departments match.</p>}</div>
    {L.length > 0 && <footer className="au-pg"><span>{(p - 1) * size + 1}–{Math.min(L.length, p * size)} of {L.length}</span>
      <label className="au-f inline"><span>Per page</span><select value={size} onChange={e => { setSize(+e.target.value); setPage(1); }}>{[10, 25, 50].map(n => <option key={n}>{n}</option>)}</select></label>
      <span className="au-pgb"><button type="button" className="a-btn ghost sm" disabled={p <= 1} onClick={() => setPage(p - 1)} aria-label="Previous page"><Ic n="back" s={15} /></button><b>Page {p} of {pages}</b>
        <button type="button" className="a-btn ghost sm" disabled={p >= pages} onClick={() => setPage(p + 1)} aria-label="Next page"><Ic n="next" s={15} /></button></span></footer>}
    {edit && <AddDepartment edit={edit.department_id ? edit : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
  </section>;
}
