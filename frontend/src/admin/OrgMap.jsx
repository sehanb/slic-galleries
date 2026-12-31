import { useEffect, useState } from 'react';
import { api } from '../services/api.js';
import { reloadDirectory, useDirectory } from './ConfigForm.jsx';
import { Ic, useUi } from './ui.jsx';

/* Organisational assignment of a verified employee — one component for Add user, Add employee (events / internal competitions)
   and Resolve mapping (manager lists). The identity is read-only and comes from the Employee Details API; only the branch /
   department can be chosen, and only by System / Super Administrators (the API enforces it). Head Office needs a department;
   any other branch has none. Real master-record IDs only. */

/** value: { branch, dept, manual } → what the confirm request sends (nothing when the automatic mapping is kept). */
export const orgPayload = v => v?.manual ? { branch_id: v.branch, department_id: v.dept || null } : {};
/** Is the assignment complete enough to register the employee? */
export function orgReady(p, v, dir) {
  if (!p) return false;
  if (!v?.manual) return p.mapping !== 'required';
  const b = (dir?.branches || []).find(x => x.branch_id === v.branch);
  return !!b && (b.region_name ? true : !!v.dept);
}

export function Searchable({ label, req, value, opts, onChange, placeholder, extra, disabled }) {
  const [q, setQ] = useState('');
  const shown = opts.filter(o => !q || o[1].toLowerCase().includes(q.toLowerCase()) || o[0] === value);
  return <div className="om-f"><span className="om-l">{label}{req && <i className="req"> *</i>}{extra}</span>
    <div className="om-s"><input type="search" value={q} placeholder={'Search ' + label.toLowerCase()} aria-label={'Search ' + label.toLowerCase()} disabled={disabled} onChange={e => setQ(e.target.value)} />
      <select value={value || ''} disabled={disabled} aria-label={label} onChange={e => onChange(e.target.value)}><option value="">{placeholder}</option>{shown.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></div></div>;
}

export function OrgMap({ p, value, onChange }) {
  const dir = useDirectory();
  const [edit, setEdit] = useState(false), [addDept, setAddDept] = useState(false);
  const canMap = !!p?.can_map, required = p?.mapping === 'required', open = required || edit || value?.manual;
  useEffect(() => { if (required && canMap && !value) onChange({ branch: '', dept: '', manual: true }); }, [p?.epf_no]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!p) return null;
  const branches = (dir?.branches || []).map(b => [b.branch_id, b.region_name ? `${b.branch_name} · ${b.region_name}` : `${b.branch_name} (Head Office)`]);
  const ho = (dir?.branches || []).find(b => !b.region_name);
  const isHo = !!ho && value?.branch === ho.branch_id;
  const depts = (dir?.departments || []).map(d => [String(d.department_id), d.department_name]);
  const set = o => onChange({ branch: value?.branch || '', dept: value?.dept || '', ...o, manual: true });
  return <div className={'om' + (required ? ' req' : '')}>
    <div className="om-cc"><span>Cost centre (HR)</span><b>{p.cost_centre || '—'}</b>
      {p.mapping === 'manual' && !value?.manual && <em className="om-tag">Manually mapped</em>}{value?.manual && <em className="om-tag">Manually mapped</em>}</div>
    {required && <p className="om-warn"><Ic n="alert" s={15} /><span>The employee details were retrieved successfully, but the cost centre could not be matched.
      {canMap ? ' Please select the correct branch or department.' : ' Please ask a System Administrator to assign the branch or department.'}</span></p>}
    {!open && <dl className="om-auto"><div><dt>Branch</dt><dd>{p.branch_name || '—'}</dd></div>{p.department_name && <div><dt>Department</dt><dd>{p.department_name}</dd></div>}
      {canMap && <button type="button" className="a-link" onClick={() => { setEdit(true); onChange({ branch: p.branch_id || '', dept: p.department_id ? String(p.department_id) : '', manual: true }); }}>Change</button>}</dl>}
    {open && canMap && <div className="om-sel">
      <Searchable label="Branch" req value={value?.branch} opts={branches} placeholder="Choose the branch…" onChange={v => set({ branch: v, dept: ho && v === ho.branch_id ? value?.dept || '' : '' })} />
      {isHo ? <Searchable label="Department" req value={value?.dept} opts={depts} placeholder="Choose the department…" onChange={v => set({ dept: v })}
          extra={<button type="button" className="a-link om-add" onClick={() => setAddDept(true)}><Ic n="plus" s={12} />Add department</button>} />
        : <p className="om-note">{value?.branch ? 'Branch employees have no department.' : 'Head Office employees also need a department.'}</p>}
      {(edit || (value?.manual && !required)) && <button type="button" className="a-link" onClick={() => { setEdit(false); onChange(null); }}>Use the automatic assignment</button>}
    </div>}
    {addDept && <AddDepartment suggest={p.cost_centre} onClose={() => setAddDept(false)} onSaved={d => { setAddDept(false); set({ dept: d.department_id }); }} />}
  </div>;
}

/** Add department (Settings → Departments and, inline, from employee mapping). */
export function AddDepartment({ suggest, edit, onClose, onSaved }) {
  const { toast } = useUi();
  const [next, setNext] = useState(''), [v, setV] = useState({ id: edit?.department_id || '', name: edit?.department_name || suggest || '', active: edit ? edit.is_active : true }), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  useEffect(() => { if (!edit) api.get('/api/departments-admin').then(r => { setNext(r.next_id); setV(x => ({ ...x, id: x.id || r.next_id })); }, () => {}); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const k = e => e.key === 'Escape' && !busy && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [busy, onClose]);
  const save = async () => { if (busy) return; setBusy(true); setErr('');
    try { const r = edit ? await api.put('/api/departments-admin/' + encodeURIComponent(edit.department_id), { department_name: v.name, is_active: v.active })
        : await api.post('/api/departments-admin', { department_id: v.id, department_name: v.name, is_active: true });
      reloadDirectory(); toast(edit ? 'Department updated.' : `Department ${r.department_name} added.`); onSaved(r); }
    catch (e) { setErr(e.message); } finally { setBusy(false); } };
  return <div className="a-modal-bg adm us-bg om-dbg" onClick={e => e.target === e.currentTarget && !busy && onClose()}><div className="a-modal us-dlg om-dlg" role="dialog" aria-modal="true" aria-labelledby="omDT">
    <header className="us-dh"><span className="us-dhi"><Ic n="briefcase" s={18} /></span><span><h3 id="omDT">{edit ? 'Edit department' : 'Add department'}</h3><small>{edit ? 'The department code cannot change.' : 'Saved in the department list (GALLERY_DEPARTMENTS).'}</small></span>
      <button type="button" className="a-ibtn" aria-label="Close" disabled={busy} onClick={onClose}><Ic n="x" s={18} /></button></header>
    <div className="us-db"><label className="a-field">Department code <i className="req">*</i><input value={v.id} disabled={!!edit} maxLength={10} placeholder={next || 'e.g. DP053'} onChange={e => setV({ ...v, id: e.target.value.toUpperCase() })} /></label>
      <label className="a-field">Department name <i className="req">*</i><input value={v.name} maxLength={120} autoFocus placeholder="e.g. Information Technology" onChange={e => setV({ ...v, name: e.target.value })} />
        {suggest && !edit && <small>Suggested from the employee's cost centre “{suggest}” — correct it if needed.</small>}</label>
      {edit && <label className="a-check"><input type="checkbox" checked={v.active} onChange={e => setV({ ...v, active: e.target.checked })} />Active (inactive departments are not offered for new assignments)</label>}
      {err && <p className="us-err" role="alert"><Ic n="alert" s={16} /><span>{err}</span></p>}</div>
    <footer className="us-df"><button type="button" className="a-btn ghost" disabled={busy} onClick={onClose}>Cancel</button>
      <button type="button" className="a-btn" disabled={busy || !v.name.trim() || (!edit && !v.id.trim())} onClick={save}><Ic n="check" s={16} />{busy ? 'Saving…' : edit ? 'Save' : 'Add department'}</button></footer></div></div>;
}
