import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../services/api.js';
import { useRecords } from './store.js';
import { Head, Ic, useUi } from './ui.jsx';
import AuditTrail from './AuditTrail.jsx';
import BranchDirectory from './BranchDirectory.jsx';
import Departments from './Departments.jsx';
import { OrgMap, orgPayload, orgReady } from './OrgMap.jsx';
import { useDirectory } from './ConfigForm.jsx';

/* Settings: Users & Permissions (administration roles — GALLERY_ADMIN_USERS) · Categories (main event / competition categories)
   · General Settings (public website filters). Departments, regions and branches stay in their master data. Everything is
   saved through the API; only a System Administrator may change settings (the API enforces it). */
const TABS = [['users', 'Users & Permissions', 'users'], ['categories', 'Categories', 'tag'], ['general', 'General Settings', 'settings'], ['branches', 'Branches & Regions', 'globe', 'settings'], ['departments', 'Departments', 'briefcase', 'settings'], ['audit', 'Audit Trail', 'history', 'audit']];
const COLORS = ['#155E91', '#007F98', '#2F855A', '#B7791F', '#C05621', '#EF4056', '#9F3A8C', '#3B5BDB', '#4A5568', '#5B7385'];
const ICONS = ['briefcase', 'lamp', 'trophy', 'heart', 'award', 'palette', 'users', 'book', 'star', 'camera', 'globe', 'tag'];
const key = n => String(n || '').trim().toLowerCase();
const H = ({ icon, title, tone, children }) => <div className={'st-h st-' + tone}><span className="st-hi"><Ic n={icon} /></span><h3>{title}</h3>{children}</div>;

export default function Settings() {
  const { tab: t } = useParams();
  if (['profile', 'regions'].includes(t)) return <Navigate replace to="/admin/settings" />;   // removed pages
  const { can } = useAuth(); const tabs = TABS.filter(x => !x[3] || can(x[3]));   // Audit Trail: Super Administrators only
  const tab = tabs.some(x => x[0] === t) ? t : 'users';
  return <>
    <Head title="Settings" icon="settings" />
    <nav className="a-tabs st-tabs" role="tablist">{tabs.map(([k, n, i]) => <Link key={k} role="tab" to={'/admin/settings/' + k} className={tab === k ? 'on' : ''} aria-selected={tab === k}><Ic n={i} s={16} /><span>{n}</span></Link>)}</nav>
    {tab === 'users' ? <Users /> : tab === 'categories' ? <Categories /> : tab === 'audit' ? <AuditTrail /> : tab === 'branches' ? <BranchDirectory /> : tab === 'departments' ? <Departments /> : <General />}
  </>;
}

/* ---------- Users & Permissions ----------
   Administrators come from GALLERY_ADMIN_USERS. "Add user" verifies an employee by EPF through the API (Employee Details API,
   server-side), shows a read-only preview and creates the administrator with the chosen roles. Super Administrators are
   visible and assignable only by Super Administrators; the API enforces every rule. */
const ROLE_INFO = {
  super_admin: ['Super Administrator', 'API settings and other Super Administrators, plus everything a System Administrator can do.', 'shield', 'purple'],
  admin: ['System Administrator', 'Manage application settings, categories and administrator permissions.', 'key', 'blue'],
  manager: ['Event or Competition Manager', 'Create and manage events and competitions.', 'briefcase', 'teal'],
  reviewer: ['Reviewer or Judge', 'Review assigned photographs and participate in judging.', 'thumbup', 'amber'],
  publisher: ['Publisher', 'Manage publishing and website content according to existing permissions.', 'publish', 'green']
};
const ROLE_ORDER = ['super_admin', 'admin', 'manager', 'reviewer', 'publisher'];
// the actual backend rules (Services/Permissions.cs): admin / super_admin may do everything
const MATRIX = [
  ['Create and edit events and competitions, upload media', ['super_admin', 'admin', 'manager']],
  ['Review photographs and competition entries, judge', ['super_admin', 'admin', 'manager', 'reviewer']],
  ['Select winners', ['super_admin', 'admin', 'manager', 'reviewer']],
  ['Publish and unpublish galleries and results', ['super_admin', 'admin', 'publisher']],
  ['Manage the homepage and website content', ['super_admin', 'admin', 'publisher']],
  ['Manage users, categories and settings', ['super_admin', 'admin']],
  ['Manage API settings and Super Administrators', ['super_admin']]
];
const initials = n => (n || '').replace(/^\d+\s*-\s*/, '').split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase() || '?';
const RoleBadge = ({ r }) => { const i = ROLE_INFO[r]; return <span className={'us-rb us-' + (i?.[3] || 'mute')}>{i?.[0] || r}</span>; };

function Users() {
  const { user } = useAuth(); const { toast, confirm } = useUi();
  const [users, setUsers] = useState(null), [q, setQ] = useState(''), [adding, setAdding] = useState(null), [matrix, setMatrix] = useState(false);
  const load = () => api.get('/api/admin-users').then(setUsers, e => toast(e.message, 'bad'));
  useEffect(() => { load(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const isAdmin = user.roles.includes('admin'), isSuper = user.roles.includes('super_admin');
  const assignable = ROLE_ORDER.filter(r => r !== 'super_admin' || isSuper);
  const active = (users || []).filter(u => u.is_active);
  const supers = active.filter(u => u.roles.includes('super_admin')).length;
  const rows = active.filter(u => !q.trim() || (u.name || '').toLowerCase().includes(q.trim().toLowerCase()) || u.epf_no.toLowerCase().includes(q.trim().toLowerCase()));

  const save = async (epf, roles, msg) => { try { await api.put('/api/admin-users/' + encodeURIComponent(epf), { roles, is_active: roles.length > 0 }); toast(msg); load(); return true; } catch (err) { toast(err.message, 'bad'); return false; } };
  const edit = async u => {
    const v = await confirm(`Edit roles — ${u.name || u.epf_no}`, <p className="a-note">Choose what this person may do in the admin portal.</p>, 'Save roles', '',
      { value: u.roles, render: (val, set) => <RolePicker roles={assignable} value={val} onChange={set} /> });
    if (!v) return;
    if (!v.length) return toast('Choose at least one role, or use Remove access.', 'warn');
    save(u.epf_no, v, 'Roles saved.');
  };
  const removeAccess = async u => {
    if (!await confirm('Remove administrator access?', <p><b>{u.name || u.epf_no}</b> will no longer be able to use the admin portal. Their employee record and past activity are kept.</p>, 'Remove access', 'danger')) return;
    save(u.epf_no, [], 'Administrator access removed.');
  };
  const protectedSuper = u => u.roles.includes('super_admin') && supers <= 1;

  return <>
    <section className="a-card us-card"><H icon="users" title="Users & Permissions" tone="blue"><span className="us-count">{active.length} administrator{active.length === 1 ? '' : 's'}</span></H>
      <div className="us-bar"><label className="a-search us-q"><Ic n="search" s={16} /><input type="search" placeholder="Search by name or EPF" value={q} aria-label="Search administrators" onChange={e => setQ(e.target.value)} /></label>
        <span className="us-btns"><button className="a-btn ghost sm" onClick={() => setMatrix(true)}><Ic n="shield" s={16} />Role permissions</button>
          {isAdmin && <button className="a-btn sm" onClick={() => setAdding({})}><Ic n="plus" s={16} />Add user</button>}</span></div>
      {users === null ? <p className="us-none">Loading administrators…</p> : !rows.length ? <p className="us-none">{q ? 'No administrators match.' : 'No administrators yet.'}</p> :
      <div className="us-list" role="table" aria-label="Administrators">
        <div className="us-row us-head" role="row"><span role="columnheader">Employee</span><span role="columnheader">Branch / Department</span><span role="columnheader">Roles</span><span role="columnheader">Status</span><span role="columnheader" className="us-act">Actions</span></div>
        {rows.map(u => { const self = u.epf_no === user.epf_no, prot = protectedSuper(u);
          return <div key={u.epf_no} className="us-row" role="row">
            <span className="us-who" role="cell"><i className={'us-av' + (u.roles.includes('super_admin') ? ' sup' : '')}>{initials(u.name)}</i><span><b>{u.name || u.epf_no}</b><small>EPF {u.epf_no}{self ? ' · You' : ''}</small></span></span>
            <span className="us-unit" role="cell">{[u.branch, u.department].filter(Boolean).join(' · ') || '—'}</span>
            <span className="us-roles" role="cell">{ROLE_ORDER.filter(r => u.roles.includes(r)).map(r => <RoleBadge key={r} r={r} />)}</span>
            <span role="cell"><span className="us-st">Active</span></span>
            <span className="us-act" role="cell">{isAdmin && <>
              <button className="a-btn ghost sm" disabled={self} title={self ? 'You cannot change your own roles' : undefined} onClick={() => edit(u)}><Ic n="edit" s={14} />Edit roles</button>
              <button className="a-ibtn danger" disabled={self || prot} aria-label={'Remove access for ' + (u.name || u.epf_no)}
                title={self ? 'You cannot remove your own access' : prot ? 'The last Super Administrator cannot be removed' : 'Remove administrator access'} onClick={() => removeAccess(u)}><Ic n="trash" s={16} /></button></>}</span>
          </div>; })}
      </div>}
    </section>
    {matrix && <PermissionsDialog showSuper={isSuper} onClose={() => setMatrix(false)} />}
    {adding && <AddAdmin roles={assignable} existing={active} onEditRoles={u => { setAdding(null); edit(u); }} onClose={() => setAdding(null)} onDone={name => { setAdding(null); toast(`${name} added as an administrator.`); load(); }} />}
  </>;
}

/* selectable role cards (multiple) */
function RolePicker({ roles, value, onChange }) {
  return <div className="us-rp" role="group" aria-label="Roles">{roles.map(r => { const [n, d, ic, tone] = ROLE_INFO[r], on = value.includes(r);
    return <label key={r} className={'us-rc us-' + tone + (on ? ' on' : '')}>
      <input type="checkbox" checked={on} onChange={e => onChange(e.target.checked ? [...value, r] : value.filter(x => x !== r))} />
      <span className="us-rci"><Ic n={ic} s={18} /></span><span className="us-rct"><b>{n}</b><small>{d}</small></span>
      <span className="us-box" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="m3.5 8.4 2.9 2.9 6-6.3" /></svg></span></label>; })}</div>;
}

/* role permission matrix: table on desktop, expandable role cards on mobile */
function PermissionsDialog({ showSuper, onClose }) {
  const cols = ROLE_ORDER.filter(r => r !== 'super_admin' || showSuper), list = MATRIX.filter(([, w]) => showSuper || w.some(r => r !== 'super_admin'));
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  return <div className="a-modal-bg adm us-bg" onClick={e => e.target === e.currentTarget && onClose()}><div className="a-modal us-dlg us-pm" role="dialog" aria-modal="true" aria-labelledby="usPmT">
    <header className="us-dh"><span className="us-dhi"><Ic n="shield" s={18} /></span><span><h3 id="usPmT">Role permissions</h3><small>What each role can do in the admin portal.</small></span><button type="button" className="a-ibtn" aria-label="Close" onClick={onClose}><Ic n="x" s={18} /></button></header>
    <div className="us-db">
      <table className="a-table compact us-mx"><thead><tr><th>Action</th>{cols.map(r => <th key={r} className="c"><RoleBadge r={r} /></th>)}</tr></thead>
        <tbody>{list.map(([a, w]) => <tr key={a}><td>{a}</td>{cols.map(r => <td key={r} className="c">{w.includes(r) ? <Ic n="check" s={16} /> : <span className="a-zero">—</span>}</td>)}</tr>)}</tbody></table>
      <div className="us-mxc">{cols.map(r => <details key={r} className={'us-' + ROLE_INFO[r][3]}><summary><span className="us-rci"><Ic n={ROLE_INFO[r][2]} s={16} /></span><b>{ROLE_INFO[r][0]}</b><Ic n="down" s={16} /></summary>
        <ul>{list.map(([a, w]) => <li key={a} className={w.includes(r) ? 'y' : 'n'}><Ic n={w.includes(r) ? 'check' : 'x'} s={14} />{a}</li>)}</ul></details>)}</div>
    </div></div></div>;
}

/* Add administrator: find employee (EPF) → read-only details → roles → save */
const LOOKUP_ERR = { EMPLOYEE_NOT_FOUND: 'Employee not found', EMPLOYEE_INACTIVE: 'Inactive employee', EMPLOYEE_NOT_VERIFIED: 'Employee could not be verified',
  COST_CENTER_NOT_FOUND: 'Branch or department not found', EMPLOYEE_API_UNAVAILABLE: 'Employee service unavailable', HEAD_OFFICE_NOT_CONFIGURED: 'Head Office not configured', DATABASE_UNAVAILABLE: 'Database unavailable' };
function AddAdmin({ roles, existing, onEditRoles, onClose, onDone }) {
  const [epf, setEpf] = useState(''), [busy, setBusy] = useState(''), [err, setErr] = useState(null), [emp, setEmp] = useState(null), [sel, setSel] = useState([]), [org, setOrg] = useState(null), dir = useDirectory();
  const input = useRef(null);
  useEffect(() => { const k = e => e.key === 'Escape' && !busy && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [busy, onClose]);
  const search = async () => { const v = epf.trim(); if (!v || busy) return; setBusy('search'); setErr(null); setEmp(null); setSel([]); setOrg(null);
    try { setEmp(await api.get('/api/admin-users/lookup/' + encodeURIComponent(v))); }
    catch (e) { setErr({ t: LOOKUP_ERR[e.code] || (e.status ? 'Could not find this employee' : 'No network connection'), m: e.status ? e.message : 'Check your connection and try again.', temp: e.code === 'EMPLOYEE_API_UNAVAILABLE' || !e.status }); }
    finally { setBusy(''); } };
  const change = () => { setEmp(null); setSel([]); setErr(null); setTimeout(() => input.current?.focus(), 30); };
  const add = async () => { if (!emp || !sel.length || busy) return; setBusy('save'); setErr(null);
    try { await api.post('/api/admin-users', { epf_no: emp.epf_no, roles: sel, ...orgPayload(org) }); onDone(emp.employee_name); }
    catch (e) { setErr({ t: e.code === 'ALREADY_ADMIN' ? 'Already an administrator' : 'Could not add the administrator', m: e.message }); if (e.code === 'ALREADY_ADMIN') setEmp({ ...emp, already_admin: true }); }
    finally { setBusy(''); } };
  const dup = emp?.already_admin, dupUser = dup && existing.find(u => u.epf_no.toLowerCase() === emp.epf_no.toLowerCase());
  const D = (l, v) => <div><dt>{l}</dt><dd>{v || <span className="a-zero">—</span>}</dd></div>;
  return <div className="a-modal-bg adm us-bg" onClick={e => e.target === e.currentTarget && !busy && onClose()}><div className="a-modal us-dlg us-add" role="dialog" aria-modal="true" aria-labelledby="usAddT">
    <header className="us-dh"><span className="us-dhi"><Ic n="user" s={18} /></span><span><h3 id="usAddT">Add administrator</h3><small>Find an employee and assign their system permissions.</small></span><button type="button" className="a-ibtn" aria-label="Close" disabled={!!busy} onClick={onClose}><Ic n="x" s={18} /></button></header>
    <div className="us-db">
      <section className="us-step"><h4><i>1</i>Find employee</h4>
        <form className="us-find" onSubmit={e => { e.preventDefault(); search(); }}>
          <label className="a-search us-epf"><Ic n="search" s={16} /><input ref={input} autoFocus inputMode="numeric" autoComplete="off" spellCheck="false" placeholder="Enter employee EPF number" aria-label="Employee EPF number"
            value={epf} disabled={!!emp || busy === 'search'} onChange={e => { setEpf(e.target.value); setErr(null); }} /></label>
          {emp ? <button type="button" className="a-btn ghost" onClick={change} disabled={!!busy}>Change employee</button>
            : <button type="submit" className={'a-btn' + (busy === 'search' ? ' busy' : '')} disabled={!epf.trim() || !!busy}>{busy === 'search' ? 'Searching…' : 'Search'}</button>}
        </form>
        {busy === 'search' && <p className="us-load" role="status"><span className="us-spin" />Checking the employee with the HR directory…</p>}
        {err && <div className={'us-err' + (err.temp ? ' temp' : '')} role="alert"><Ic n={err.temp ? 'clock' : 'alert'} s={17} /><span><b>{err.t}</b>{err.m}</span></div>}
      </section>
      {emp && <section className="us-step"><h4><i>2</i>Employee details</h4>
        <div className="us-prof"><i className="us-av lg">{initials(emp.employee_name)}</i>
          <div className="us-pn"><b>{emp.employee_name}</b><span><span className="us-st">Active · Verified</span>{dup && <span className="us-st warn">Already an administrator</span>}</span></div>
          <dl className="us-pg">{D('EPF number', emp.epf_no)}{D('Email', emp.email)}{D('Mobile', emp.mobile_no)}{D('Status', emp.employee_status === 'ACTIVE' ? 'Active' : emp.employee_status)}</dl></div>
        {!dup && <OrgMap p={emp} value={org} onChange={setOrg} />}
        {dup && <div className="us-err warn" role="status"><Ic n="info" s={17} /><span><b>This employee already has administrator access.</b>{dupUser ? 'Edit their roles instead of adding them again.' : 'Ask a Super Administrator to change this account.'}</span>
          {dupUser && <button type="button" className="a-btn ghost sm" onClick={() => onEditRoles(dupUser)}><Ic n="edit" s={14} />Edit roles</button>}</div>}
      </section>}
      {emp && !dup && <section className="us-step"><h4><i>3</i>Assign roles</h4><RolePicker roles={roles} value={sel} onChange={setSel} />
        {!sel.length && <p className="us-hint"><Ic n="info" s={14} />Choose at least one role.</p>}</section>}
    </div>
    <footer className="us-df"><button type="button" className="a-btn ghost" onClick={onClose} disabled={!!busy}>Cancel</button>
      <button type="button" className={'a-btn' + (busy === 'save' ? ' busy' : '')} disabled={!emp || dup || !sel.length || !!busy || !orgReady(emp, org, dir)} onClick={add}><Ic n="plus" s={16} />{busy === 'save' ? 'Adding…' : 'Add user'}</button></footer>
  </div></div>;
}

/* ---------- Categories ---------- */
function Categories() {
  const { toast, confirm } = useUi(); const [records] = useRecords();
  const [list, setList] = useState(null), [q, setQ] = useState(''), [edit, setEdit] = useState(null), [draft, setDraft] = useState(null), [err, setErr] = useState('');
  const load = () => api.get('/api/categories').then(setList, e => toast(e.message, 'bad'));
  useEffect(() => { load(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const usage = c => { const r = (records || []).filter(x => x.categoryId === c.category_id); return { ev: r.filter(x => x.kind === 'event').length, cp: r.filter(x => x.kind === 'competition').length }; };
  const save = async c => { try { c.category_id ? await api.put('/api/categories/' + c.category_id, c) : await api.post('/api/categories', c); await load(); return true; } catch (e) { setErr(e.message); toast(e.message, 'bad'); return false; } };
  const L = list || [];
  const submit = async () => {
    const name = (draft.category_name || '').trim().replace(/\s+/g, ' ');
    if (!name) return setErr('Enter a category name.');
    if (L.some(x => x.category_id !== draft.category_id && key(x.category_name) === key(name))) return setErr('A category with this name already exists.');
    if (await save({ ...draft, category_name: name, display_order: draft.display_order || L.length + 1 })) { setEdit(null); setDraft(null); toast('Category saved.'); }
  };
  const move = async (i, d) => { const a = L[i], b = L[i + d]; if (!b) return;
    await api.put('/api/categories/' + a.category_id, { ...a, display_order: b.display_order }); await api.put('/api/categories/' + b.category_id, { ...b, display_order: a.display_order }); load(); };
  const del = async c => { const u = usage(c); if (u.ev + u.cp) return toast('This category is in use — deactivate it instead.', 'warn');
    if (!await confirm('Delete category?', <p><b>{c.category_name}</b> will be removed from the list.</p>, 'Delete', 'danger')) return;
    try { await api.del('/api/categories/' + c.category_id); toast('Category deleted.'); load(); }
    catch (e) { toast(e.message, 'bad'); } };
  const form = x => <div className="st-form" role="group" aria-label={edit === 'new' ? 'New category' : 'Edit category'}>
    <label className="a-field">Category name<input value={x.category_name} maxLength={60} placeholder="e.g. Corporate Events" autoFocus
      onChange={e => { setErr(''); setDraft({ ...x, category_name: e.target.value }); }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } if (e.key === 'Escape') { setEdit(null); setDraft(null); } }} /></label>
    <div className="st-pick"><span className="st-pl">Colour</span><div className="st-cols">{COLORS.map(k => <button key={k} type="button" className={'st-col' + (x.category_color === k ? ' on' : '')} style={{ '--c': k }} aria-label={'Colour ' + k} aria-pressed={x.category_color === k} onClick={() => setDraft({ ...x, category_color: k })} />)}</div></div>
    <div className="st-pick"><span className="st-pl">Icon</span><div className="st-ics">{ICONS.map(k => <button key={k} type="button" className={'st-icb' + (x.category_icon === k ? ' on' : '')} style={{ '--c': x.category_color }} aria-label={'Icon ' + k} aria-pressed={x.category_icon === k} onClick={() => setDraft({ ...x, category_icon: k })}><Ic n={k} s={17} /></button>)}</div></div>
    <p className="st-err" role="alert">{err}</p>
    <div className="st-fact"><button type="button" className="a-btn ghost sm" onClick={() => { setEdit(null); setDraft(null); }}>Cancel</button><button type="button" className="a-btn sm" onClick={submit}><Ic n="check" s={15} />Save category</button></div></div>;
  const rows = L.map((x, i) => [x, i]).filter(([x]) => !q || key(x.category_name).includes(key(q)));
  return <section className="a-card st-cats"><H icon="tag" title="Main Categories" tone="violet" />
    <div className="st-bar"><label className="a-search st-q"><Ic n="search" s={16} /><input type="search" placeholder="Search categories" value={q} aria-label="Search categories" onChange={e => setQ(e.target.value)} /></label>
      <button className="a-btn sm" onClick={() => { setEdit('new'); setErr(''); setDraft({ category_id: 0, category_name: '', category_color: COLORS[L.length % COLORS.length], category_icon: 'tag', is_active: true }); setQ(''); }}><Ic n="plus" s={16} />Add Category</button></div>
    <div className="st-list">{edit === 'new' && form(draft)}
      {rows.length ? rows.map(([x, i]) => { if (edit === x.category_id) return <div key={x.category_id}>{form(draft)}</div>;
        const u = usage(x), used = u.ev + u.cp;
        return <div key={x.category_id} className={'st-cat' + (x.is_active ? '' : ' off')}>
          <span className="st-ord">{!q && <><button className="a-ibtn" aria-label={`Move ${x.category_name} up`} disabled={!i} onClick={() => move(i, -1)}><Ic n="up" s={15} /></button>
            <button className="a-ibtn" aria-label={`Move ${x.category_name} down`} disabled={i >= L.length - 1} onClick={() => move(i, 1)}><Ic n="down" s={15} /></button></>}</span>
          <span className="st-sw" style={{ '--c': x.category_color }}><Ic n={x.category_icon || 'tag'} /></span>
          <span className="st-nm"><b>{x.category_name}</b><small>{u.ev} event{u.ev === 1 ? '' : 's'} · {u.cp} competition{u.cp === 1 ? '' : 's'}</small></span>
          <label className="st-tg sm" title={x.is_active ? 'Active' : 'Inactive'}><input type="checkbox" role="switch" checked={x.is_active} aria-label={`${x.category_name} active`}
            onChange={async e => { if (await save({ ...x, is_active: e.target.checked })) toast(`${x.category_name} ${e.target.checked ? 'activated' : 'deactivated'}.`); }} /><i aria-hidden="true" /><em>{x.is_active ? 'Active' : 'Inactive'}</em></label>
          <span className="st-act"><button className="a-ibtn" aria-label={'Edit ' + x.category_name} title="Edit" onClick={() => { setEdit(x.category_id); setErr(''); setDraft({ ...x }); }}><Ic n="edit" s={16} /></button>
            <button className="a-ibtn danger" aria-label={'Delete ' + x.category_name} title={used ? 'In use — deactivate instead' : 'Delete'} aria-disabled={used ? 'true' : undefined} onClick={() => del(x)}><Ic n="trash" s={16} /></button></span></div>; })
        : <p className="st-none">No categories match.</p>}</div>
  </section>;
}

/* ---------- General: key / value settings (GALLERY_SETTINGS); API settings only for Super Administrators ---------- */
function General() {
  const { toast } = useUi(); const { user } = useAuth(); const [s, setS] = useState(null), [show, setShow] = useState(false);
  const isSuper = user.roles.includes('super_admin');
  useEffect(() => { api.get('/api/settings').then(setS, e => toast(e.message, 'bad')); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!s) return null;
  const on = k => s[k] !== 'false';
  const tg = (k, t, d) => <label className="st-tg"><span><b>{t}</b><small>{d}</small></span><input type="checkbox" role="switch" checked={on(k)} onChange={e => setS({ ...s, [k]: e.target.checked ? 'true' : 'false' })} /><i aria-hidden="true" /><em>{on(k) ? 'On' : 'Off'}</em></label>;
  const save = async keys => { try { setS(await api.put('/api/settings', Object.fromEntries(keys.map(k => [k, s[k] ?? ''])))); toast('Settings saved.'); } catch (e) { toast(e.message, 'bad'); } };
  return <>
    <section className="a-card"><H icon="globe" title="Public Website Settings" tone="teal" /><div className="st-tgs">
      {tg('showDepartmentFilter', 'Show Department Filter', 'Department filter on public gallery and search pages')}
      {tg('showCategoryFilter', 'Show Category Filter', 'Main category filter on public event and competition pages')}</div>
      <div className="st-save"><button className="a-btn" onClick={() => save(['showDepartmentFilter', 'showCategoryFilter'])}><Ic n="check" s={16} />Save Settings</button></div></section>
    <section className="a-card"><H icon="photos" title="Public Gallery Settings" tone="teal" /><div className="st-tgs">
      {tg('showBranchExplorer', 'Show Branch Explorer', 'Branch, department and map browsing on the Gallery page. Off: the photographs use the full width. Branch and employee data are not changed.')}
      {tg('includeInternalCompetitionsInGallery', 'Include internal competitions', 'Approved photographs of published internal competitions also appear in the main Gallery. Their own pages are not affected.')}
      {tg('includeOpenCompetitionsInGallery', 'Include open competitions', 'Approved photographs and artworks of published open competitions also appear in the main Gallery. Their own pages are not affected.')}</div>
      <div className="st-save"><button className="a-btn" onClick={() => save(['showBranchExplorer', 'includeInternalCompetitionsInGallery', 'includeOpenCompetitionsInGallery'])}><Ic n="check" s={16} />Save Settings</button></div></section>
    {isSuper && <section className="a-card"><H icon="lock" title="API Settings" tone="teal" />
      <div className="st-tgs"><label className="a-field">Employee details API key <small>Super Administrators only · never shown on the public website</small>
        <span style={{ display: 'flex', gap: 8 }}><input className="a-in" type={show ? 'text' : 'password'} autoComplete="off" spellCheck="false" value={s.employeDetailsApiKey || ''} onChange={e => setS({ ...s, employeDetailsApiKey: e.target.value })} style={{ flex: 1 }} />
          <button type="button" className="a-btn ghost" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button></span></label></div>
      <div className="st-save"><button className="a-btn" onClick={() => save(['employeDetailsApiKey'])}><Ic n="check" s={16} />Save API Settings</button></div></section>}
  </>;
}
