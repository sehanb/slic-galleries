import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../services/api.js';
import { reloadDirectory, useDirectory } from './ConfigForm.jsx';
import { Searchable } from './OrgMap.jsx';
import { Ic, useUi } from './ui.jsx';

/* Branch directory sync for the participation options + the manager selection table (Branch Managers, Regional Managers,
   Branch & Regional Managers). One shared sync per wizard session (coalesced, reused for 10 minutes; Refresh forces a new
   one); the API runs the Oracle query, the manager table registers missing manager employees in small batches. */
let syncP = null, syncAt = 0;
export function syncBranches(force = false) {
  if (!force && syncP && Date.now() - syncAt < 10 * 60e3) return syncP;
  syncAt = Date.now();
  syncP = api.post('/api/branch-directory/sync', { auto: true, force }).then(r => { reloadDirectory(); return r; }, e => { syncP = null; throw e; });
  return syncP;
}
const when = iso => iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Colombo', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

/** Status line: syncing · updated (Refresh) · failed (Retry, last good sync kept). Runs the sync when it mounts. */
export function BranchSync({ onDone, children }) {
  const [st, setSt] = useState({ s: 'run' });
  const run = force => { setSt({ s: 'run' }); syncBranches(force).then(r => { setSt({ s: 'ok', r }); onDone?.(r); }, e => setSt({ s: 'bad', e })); };
  useEffect(() => { run(false); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  return <div className={'pm-sync s-' + st.s} role="status">
    {st.s === 'run' ? <><span className="us-spin" />Updating branch and manager information…</>
      : st.s === 'ok' ? <><Ic n="check" s={15} />Branch directory updated {when(st.r?.synced_at)}{children}<button type="button" className="a-link" onClick={() => run(true)}><Ic n="undo" s={13} />Refresh</button></>
      : <><Ic n="alert" s={15} /><span><b>Could not update the branch directory.</b> {st.e?.message} The last synchronised directory is shown.</span><button type="button" className="a-btn ghost sm" onClick={() => run(true)}>Retry</button></>}
  </div>;
}


const TYPE = { branch: ['Branch Manager', 'teal'], regional: ['Regional Manager', 'purple'], both: ['Branch & Regional Manager', 'blue'] };
const ini = n => String(n || '').replace(/^\d+\s*-\s*/, '').split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase() || '?';
/* The table shows four plain states; the panel explains the detail. group: ready | pending | attention (Issue / Inactive). */
const BADGE = s => s === 'ready' ? ['Ready', 'ok'] : s === 'pending' || s === 'retrieving' ? ['Loading', 'info'] : s === 'inactive' ? ['Inactive', 'mute'] : ['Issue', 'warn'];
const group = s => s === 'ready' ? 'ready' : s === 'pending' || s === 'retrieving' ? 'pending' : 'attention';
/* What each issue means, in plain words, and what can be done (shown in the Update Employee Details panel only). */
const ISSUE = {
  branch_mismatch: ['Branch or department not recognised', 'The location received from HR does not match an existing branch or department. Please select the correct location.'],
  department_mismatch: ['Head Office is not set up', 'The department was recognised, but Head Office is missing from the branch list. Please contact ICT, then retry the lookup.'],
  api_unavailable: ['Employee service unavailable', 'The employee details could not be retrieved just now. Please retry the lookup.'],
  registration_failed: ['Details not saved', 'The employee details were retrieved but could not be saved. Please retry the lookup.'],
  not_found: ['Employee not found', 'HR returned no matching employee record for this EPF number. Please ask HR to check the EPF number held for this manager.'],
  inactive: ['Inactive employee', 'HR has marked this employee as inactive, so they cannot take part.'],
  pending: ['Lookup in progress', 'The employee details are being retrieved.'], retrieving: ['Lookup in progress', 'The employee details are being retrieved.']
};
const needsLocation = m => m.status === 'branch_mismatch';
const LABEL = { bms: 'Branch Managers', rms: 'Regional Managers', brms: 'Branch & Regional Managers' };
const assigned = m => m.type === 'regional' ? m.regions : m.branches;
const assignedLabel = m => m.type === 'regional' ? 'Assigned region' : m.type === 'both' ? 'Assigned branch / region' : 'Assigned branch';
/** Every manager of one kind, with honest statuses. Missing employees are registered in small batches (the API spaces the
 *  Employee Details requests); progress comes from the server's counts. autoSelect: chosen just now → select all ready ones. */
/* One background job per manager list for the whole page session (module level, not component state): remounts, wizard step
   changes and React Strict Mode never start it twice; a table opened meanwhile just subscribes. The server also shares
   in-flight work between administrators and skips EPFs another request is already looking up. */
const jobs = {};
const listOf = kind => api.get('/api/branch-directory/managers/' + kind);
function job(kind) { return (jobs[kind] ||= { running: false, need: 0, done: 0, data: null, error: null, at: 0, subs: new Set() }); }
const emit = j => j.subs.forEach(f => f({ ...j }));
function runJob(kind, { force = false, retry = false, onEnd } = {}) {
  const j = job(kind);
  if (j.running) return;
  Object.assign(j, { running: true, need: 0, done: 0, error: null, force }); emit(j);
  (async () => {
    try {
      if (force) await syncBranches(true);   // explicit refresh: latest Oracle assignments
      let r = await listOf(kind); j.data = r; emit(j);
      let again = retry; j.need = r.pending + (retry ? r.retryable : 0);
      while (r.pending + (again ? r.retryable : 0) > 0) {
        const p = await api.post(`/api/branch-directory/managers/${kind}/process`, { max: 10, retry: again }); again = false;
        j.done += p.processed; r = await listOf(kind); j.data = r; emit(j);
        if (!p.processed) break;   // nothing left that may be processed now (e.g. cooling down after a failure)
      }
      j.at = Date.now(); onEnd?.(r);
    } catch (e) { j.error = e.message || 'The manager list could not be updated.'; }
    finally { j.running = false; emit(j); }
  })();
}

/* One manager row updated in place after Update Employee Details (no reload of the list); counts follow. */
function patchRow(kind, res) {
  const j = job(kind), r = j.data; if (!r) return;
  const i = r.managers.findIndex(m => m.epf_no === res.epf_no); if (i < 0) return;
  const m = r.managers[i], was = group(m.status), wasRetry = m.retryable;
  r.managers = r.managers.map((x, k) => k === i ? { ...x, status: 'ready', reason: null, registered: true, retryable: false, name: res.name || x.name,
    employee_branch: res.employee_branch, employee_department: res.employee_department } : x);
  if (was !== 'ready') { r.ready++; if (was === 'attention') r.attention--; else r.pending--; }
  if (wasRetry) r.retryable--;
  emit(j);
}

export function ManagerTable({ kind, sel, onChange, autoSelect, err }) {
  const { can } = useAuth(); const { toast } = useUi();
  const [st, setSt] = useState(() => ({ ...job(kind) })), [dirBusy, setDirBusy] = useState(false), [diff, setDiff] = useState(null), [view, setView] = useState(null);
  const [q, setQ] = useState(''), [reg, setReg] = useState(''), [br, setBr] = useState(''), [ty, setTy] = useState(''), [issues, setIssues] = useState(false), [only, setOnly] = useState(false), [page, setPage] = useState(1), [size, setSize] = useState(10), [sheet, setSheet] = useState(false);
  const all = useRef(!!autoSelect), selRef = useRef(sel);
  selRef.current = sel;
  const d = st.data;
  const apply = r => { if (!r || !all.current) return; const ok = r.managers.filter(m => m.status === 'ready').map(m => m.epf_no); const add = ok.filter(e => !selRef.current.includes(e)); if (add.length) onChange([...selRef.current, ...add]); };
  useEffect(() => {
    const j = job(kind), sub = v => { setSt(v); apply(v.data); };
    j.subs.add(sub); let on = true;
    // 1 local data at once (GALLERY_REGION_BRANCH + GALLERY_EMPLOYEES; no external calls)
    listOf(kind).then(r => { if (!on) return; j.data = r; emit(j);
      // 2 only what is genuinely missing is looked up — shared job, so a reload or remount just re-attaches
      if (r.pending > 0) runJob(kind);
      // 3 the branch directory is refreshed in the background only when its cache period has passed
      if (!r.directory_fresh) { setDirBusy(true); syncBranches(false).then(() => listOf(kind)).then(x => { j.data = x; emit(j); if (x.pending > 0) runJob(kind); }, () => {}).finally(() => on && setDirBusy(false)); }
    }, e => { if (on) { j.error = e.message; emit(j); } });
    return () => { on = false; j.subs.delete(sub); };
  }, [kind]);   // eslint-disable-line react-hooks/exhaustive-deps
  const refresh = () => runJob(kind, { force: true, onEnd: r => {
    const ok = r.managers.filter(m => m.status === 'ready').map(m => m.epf_no);
    if (!autoSelect || selRef.current.length) setDiff({ add: ok.filter(e => !selRef.current.includes(e)), rem: selRef.current.filter(e => !ok.includes(e)) });
    toast(r.attention ? `Manager list updated · ${r.attention} issue${r.attention === 1 ? '' : 's'}` : 'Manager list updated', r.attention ? 'warn' : 'ok'); } });
  // retries the failed lookups (and re-checks locations already retrieved) with the server's pacing; rows update as it goes
  const retryIssues = () => runJob(kind, { retry: true, onEnd: r => toast(r.attention ? `${r.attention} issue${r.attention === 1 ? '' : 's'} remaining` : 'All issues resolved', r.attention ? 'warn' : 'ok') });
  const busy = st.running;
  const ago = at => { if (!at) return ''; const m = Math.round((Date.now() - new Date(at).getTime()) / 60000); return m < 1 ? 'Updated just now' : m < 60 ? `Updated ${m} min ago` : `Updated ${new Date(at).toLocaleString('en-GB', { timeZone: 'Asia/Colombo', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`; };
  const remaining = d ? d.pending : 0, pct = st.need ? Math.min(100, Math.round(st.done / st.need * 100)) : 0;

  const M = d?.managers || [], S = new Set(sel);
  const regions = useMemo(() => [...new Set(M.flatMap(m => m.regions))].sort(), [d]);   // eslint-disable-line react-hooks/exhaustive-deps
  const branches = useMemo(() => [...new Set(M.flatMap(m => m.branches))].sort(), [d]);   // eslint-disable-line react-hooks/exhaustive-deps
  const L = M.filter(m => (!q || `${m.name || ''} ${m.epf_no}`.toLowerCase().includes(q.toLowerCase())) && (!reg || m.regions.includes(reg)) && (!br || m.branches.includes(br))
    && (!ty || m.type === ty) && (!issues || group(m.status) === 'attention') && (!only || S.has(m.epf_no)));
  const pages = Math.max(1, Math.ceil(L.length / size)), p = Math.min(page, pages), shown = L.slice((p - 1) * size, p * size);
  const ready = M.filter(m => m.status === 'ready'), selReady = ready.filter(m => S.has(m.epf_no)).length;
  const pick = (epf, on) => { all.current = false; onChange(on ? [...sel, epf] : sel.filter(x => x !== epf)); };
  const pageReady = L.filter(m => m.status === 'ready'), allOn = pageReady.length > 0 && pageReady.every(m => S.has(m.epf_no));
  const toggleAll = on => { all.current = on && !q && !reg && !br && !ty && !issues; const ids = pageReady.map(m => m.epf_no); onChange(on ? [...new Set([...sel, ...ids])] : sel.filter(x => !ids.includes(x))); };
  const sum = m => { const a = assigned(m); return a.length > 1 ? `${a.length} ${m.type === 'regional' ? 'regions' : 'branches'}` : a[0] || ''; };
  const filters = <>
    <select value={reg} aria-label="Region" onChange={e => { setReg(e.target.value); setPage(1); }}><option value="">All regions</option>{regions.map(x => <option key={x}>{x}</option>)}</select>
    {kind !== 'rms' && <select value={br} aria-label="Branch" onChange={e => { setBr(e.target.value); setPage(1); }}><option value="">All branches</option>{branches.map(x => <option key={x}>{x}</option>)}</select>}
    {kind === 'brms' && <select value={ty} aria-label="Manager type" onChange={e => { setTy(e.target.value); setPage(1); }}><option value="">All manager types</option>{Object.entries(TYPE).map(([k, [n]]) => <option key={k} value={k}>{n}</option>)}</select>}
    <label className="a-check sm pe-only"><input type="checkbox" checked={only} onChange={e => { setOnly(e.target.checked); setPage(1); }} />Selected only</label></>;
  return <div className="pe-tbl pm">
    <div className="pe-th"><b>{LABEL[kind]}</b>{d && <em className="pe-cnt">{selReady} of {ready.length} ready managers selected</em>}
      <button type="button" className="a-btn ghost sm pe-add" disabled={busy} onClick={refresh}>{busy && st.force ? <span className="us-spin sm" /> : <Ic n="undo" s={14} />}Refresh Manager List</button></div>
    <p className="pm-line" role="status" aria-live="polite">{!d ? (st.error ? <span className="bad"><Ic n="alert" s={13} />{st.error}</span> : <span><span className="us-spin sm" />Loading managers…</span>)
      : <>{busy && remaining > 0 ? <span className="busy"><span className="us-spin sm" />Looking up {remaining} employee{remaining === 1 ? '' : 's'}…</span>
          : busy && st.need > 0 ? <span className="busy"><span className="us-spin sm" />Retrying {st.done} of {st.need}…</span>
          : dirBusy || (busy && st.force) ? <span className="busy"><span className="us-spin sm" />Updating…</span>
          : <span><Ic n="check" s={13} />{ago(d.directory_synced_at) || 'Branch directory not synchronised yet'}</span>}
        <span>{d.total} managers · {d.ready} ready</span>
        {st.error && d && <span className="bad"><Ic n="alert" s={13} />{st.error} <button type="button" className="a-link" onClick={() => runJob(kind, { force: true })}>Retry</button></span>}</>}</p>
    {busy && st.need > 0 && <span className="pm-bar sm" aria-label={`${st.done} of ${st.need} employee lookups completed`}><i style={{ width: pct + '%' }} /></span>}
    {err && <small className="a-ferr" role="alert">{err}</small>}
    {diff && <div className="pm-diff" role="status"><b>Latest manager list</b>
      {!diff.add.length && !diff.rem.length ? <span>No changes — the saved list matches the current managers.</span> : <span>{diff.add.length} newly appointed · {diff.rem.length} no longer assigned (their past submissions are kept).</span>}
      <span className="pm-da">{(diff.add.length > 0 || diff.rem.length > 0) && <button type="button" className="a-btn sm" onClick={() => { onChange([...sel.filter(e => !diff.rem.includes(e)), ...diff.add]); setDiff(null); }}>Apply changes</button>}
        <button type="button" className="a-btn ghost sm" onClick={() => setDiff(null)}>{diff.add.length || diff.rem.length ? 'Keep current list' : 'Close'}</button></span></div>}
    {d && <>
      <div className="pm-iss-bar">
        <button type="button" className="a-btn ghost sm" disabled={busy || !d.retryable} title={d.retryable ? 'Retry the lookups that failed' : 'Nothing to retry'} onClick={retryIssues}>{busy && st.need > 0 && !st.force ? <span className="us-spin sm" /> : <Ic n="undo" s={14} />}Retry Issues</button>
        <button type="button" className={'a-btn sm pm-view' + (issues ? ' on' : ' ghost')} aria-pressed={issues} disabled={!d.attention && !issues} onClick={() => { setIssues(!issues); setPage(1); }}>
          <Ic n="alert" s={14} />View Issues<em>{d.attention}</em></button>
        {issues && <button type="button" className="a-link" onClick={() => { setIssues(false); setPage(1); }}>Show all managers</button>}</div>
      <div className="pe-filters pm-f"><label className="a-search pe-q"><Ic n="search" s={15} /><input type="search" value={q} placeholder="Search name or EPF" aria-label="Search managers" onChange={e => { setQ(e.target.value); setPage(1); }} /></label>
        <span className="pm-fd">{filters}</span><button type="button" className="a-btn ghost sm pm-fm" onClick={() => setSheet(true)}><Ic n="filter" s={14} />Filters</button></div>
      <div className={'pe-rows pe-erows pm-rows' + (kind === 'brms' ? ' pm-brms' : '')} role="table" aria-label="Managers">
        <div className="pe-r pe-h" role="row"><span role="columnheader"><input type="checkbox" aria-label="Select all ready managers shown" checked={allOn} disabled={!pageReady.length} onChange={e => toggleAll(e.target.checked)} /></span>
          <span role="columnheader">Manager</span><span role="columnheader">EPF</span><span role="columnheader">{kind === 'brms' ? 'Type' : ''}</span><span role="columnheader">Assignment</span><span role="columnheader">Status</span><span role="columnheader" /></div>
        {shown.map(m => { const on = S.has(m.epf_no), okm = m.status === 'ready', [sl, tone] = BADGE(m.status), [tn, tc] = TYPE[m.type];
          return <div key={m.epf_no} className={'pe-r' + (on ? ' on' : '') + (okm ? '' : ' off')} role="row">
            <span role="cell"><input type="checkbox" checked={on && okm} disabled={!okm} aria-label={'Select ' + (m.name || 'Employee ' + m.epf_no)} title={okm ? undefined : 'Available once the employee details are ready'} onChange={e => pick(m.epf_no, e.target.checked)} /></span>
            <span role="cell" className="pe-who">{m.name ? <i className="pe-av">{ini(m.name)}</i> : <i className="pe-av anon"><Ic n="user" s={14} /></i>}<b className={m.name ? '' : 'pm-anon'}>{m.name || 'Employee ' + m.epf_no}</b></span>
            <span role="cell" className="sub" data-l="EPF">{m.epf_no}</span>
            <span role="cell">{kind === 'brms' && <span className={'pm-b pm-' + tc}>{tn}</span>}</span>
            {/* the managerial assignment is shown once the employee is registered; it is kept in Oracle meanwhile */}
            <span role="cell" className="sub" data-l="Assignment" title={okm ? assigned(m).join(', ') : undefined}>{okm ? sum(m) : <i className="pm-await">Awaiting mapping</i>}</span>
            <span role="cell"><span className={'pm-st s-' + tone}>{m.status === 'retrieving' && <span className="us-spin sm" />}{sl}</span></span>
            <span role="cell" className="pm-more"><button type="button" className="pm-cog" aria-label={'Update employee details for ' + (m.name || m.epf_no)} title="Update employee details" onClick={() => setView(m.epf_no)}><Ic n="settings" s={16} /></button></span></div>; })}
        {!shown.length && <p className="pe-none">{only ? 'No managers selected.' : issues ? 'No issues — every manager is ready.' : 'No managers match.'}</p>}</div>
      {L.length > 0 && <div className="pe-pg"><span>Showing {(p - 1) * size + 1}–{Math.min(L.length, p * size)} of {L.length}</span>
        <label>Per page<select value={size} onChange={e => { setSize(+e.target.value); setPage(1); }}>{[10, 25, 50].map(s => <option key={s}>{s}</option>)}</select></label>
        <span className="pe-pgb"><button type="button" aria-label="Previous page" disabled={p <= 1} onClick={() => setPage(p - 1)}><Ic n="back" s={15} /></button><b>Page {p} of {pages}</b>
          <button type="button" aria-label="Next page" disabled={p >= pages} onClick={() => setPage(p + 1)}><Ic n="next" s={15} /></button></span></div>}</>}
    {sheet && <div className="a-modal-bg adm au-sbg" onClick={e => e.target === e.currentTarget && setSheet(false)}><div className="au-sheet" role="dialog" aria-modal="true" aria-label="Filters"><header><h3>Filters</h3><button type="button" className="a-ibtn" aria-label="Close" onClick={() => setSheet(false)}><Ic n="x" s={18} /></button></header>
      <div className="au-sb pm-sheet">{filters}</div><footer><button type="button" className="a-btn" onClick={() => setSheet(false)}>Show results</button></footer></div></div>}
    {view && M.some(x => x.epf_no === view) && <EmployeePanel m={M.find(x => x.epf_no === view)} admin={can('settings')} busy={busy} onClose={() => setView(null)}
      onRetry={() => runJob(kind, { retry: true })} onSaved={res => { patchRow(kind, res); setView(null);
        toast(`${res.name || 'The employee'} is ready${res.remembered ? '. The HR location is remembered — use Retry Issues to match other managers from it' : ''}.`); }} />}
  </div>;
}

/* Update Employee Details: one side panel (full screen on phones) for every manager type — the plain-language issue, what HR
   returned (read-only), the managerial assignment for reference and, for an unrecognised location, the branch or department to
   use in the gallery. Suggestions only pre-fill the choice; nothing is saved until Save Employee Details. */
function EmployeePanel({ m, admin, busy, onClose, onRetry, onSaved }) {
  const dir = useDirectory();
  const [kind, setKind] = useState('branch'), [branch, setBranch] = useState(''), [dept, setDept] = useState(''), [remember, setRemember] = useState(false), [saving, setSaving] = useState(false), [err, setErr] = useState('');
  useEffect(() => { const k = e => e.key === 'Escape' && !saving && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose, saving]);
  const [sl, tone] = BADGE(m.status), [title, text] = ISSUE[m.status] || [];
  const ho = (dir?.branches || []).find(b => !b.region_name);
  const branchOpts = (dir?.branches || []).filter(b => b.region_name).map(b => [b.branch_id, `${b.branch_name}${b.branch_code ? ' (' + b.branch_code + ')' : ''} · ${b.region_name}`]);
  const deptOpts = (dir?.departments || []).map(x => [String(x.department_id), x.department_name]);
  // suggestions from the HR location's words (e.g. "Kurunegala (Main)" → branches named Kurunegala…); never saved by themselves
  const words = String(m.cost_centre || '').toLowerCase().replace(/[()\-,.]/g, ' ').split(/\s+/).filter(w => w.length > 3 && !['main', 'branch', 'office', 'department', 'division', 'unit'].includes(w));
  const suggest = (opts) => words.length ? opts.filter(([, n]) => words.some(w => n.toLowerCase().includes(w))).slice(0, 3) : [];
  const sug = kind === 'branch' ? suggest(branchOpts) : suggest(deptOpts);
  const can = needsLocation(m) && admin, ready = kind === 'branch' ? !!branch : !!dept && !!ho;
  const save = async () => { if (!ready || saving) return; setSaving(true); setErr('');
    try { onSaved(await api.post('/api/branch-directory/managers/map', { epf_no: m.epf_no, branch_id: kind === 'branch' ? branch : ho.branch_id, department_id: kind === 'branch' ? null : dept, remember: kind === 'branch' && remember })); }
    catch (e) { setErr(e.message); } finally { setSaving(false); } };
  return <div className="a-modal-bg adm au-dbg" onClick={e => e.target === e.currentTarget && !saving && onClose()}><aside className="au-drawer pm-panel" role="dialog" aria-modal="true" aria-labelledby="pmPT">
    <header><h3 id="pmPT">Update Employee Details</h3><button type="button" className="a-ibtn" aria-label="Close" autoFocus disabled={saving} onClick={onClose}><Ic n="x" s={18} /></button></header>
    <div className="au-db">
      <div className="pm-who"><i className="pe-av">{m.name ? ini(m.name) : <Ic n="user" s={14} />}</i><span><b>{m.name || 'Employee ' + m.epf_no}</b><small>EPF {m.epf_no} · {TYPE[m.type][0]}</small></span><span className={'pm-st s-' + tone}>{sl}</span></div>
      {title && m.status !== 'ready' && <div className={'pm-issue-box t-' + tone}><b>{title}</b><p>{text}</p></div>}
      <dl className="au-dl pm-dl">
        <div><dt>Location from HR</dt><dd>{m.cost_centre || <i className="au-empty">Not received</i>}</dd></div>
        <div><dt>{assignedLabel(m)}</dt><dd>{assigned(m).join(', ') || '—'}</dd></div>
        {m.status === 'ready' && <div><dt>Gallery location</dt><dd>{[m.employee_branch, m.employee_department].filter(Boolean).join(' · ') || '—'}</dd></div>}</dl>
      {needsLocation(m) && !admin && <p className="pm-note2">A System Administrator can select the correct location.</p>}
      {can && <section className="pm-loc"><h4>Select the correct location</h4>
        <div className="wc-seg" role="radiogroup" aria-label="Location type">{[['branch', 'Branch'], ['dept', 'Department']].map(([k, l]) =>
          <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'on' : ''} onClick={() => { setKind(k); setRemember(false); }}>{l}</button>)}</div>
        {sug.length > 0 && <p className="pm-sug"><span>Suggested:</span>{sug.map(([v, n]) => <button key={v} type="button" className={'pm-sugb' + ((kind === 'branch' ? branch : dept) === v ? ' on' : '')} onClick={() => kind === 'branch' ? setBranch(v) : setDept(v)}>{n.split(' · ')[0]}</button>)}</p>}
        {kind === 'branch' ? <Searchable label="Branch" req value={branch} opts={branchOpts} placeholder="Choose the branch…" onChange={setBranch} />
          : <><Searchable label="Department" req value={dept} opts={deptOpts} placeholder="Choose the department…" onChange={setDept} />
            <p className="pm-note2">{ho ? `Department employees belong to ${ho.branch_name}.` : 'Head Office is not set up in the branch list — please contact ICT.'}</p></>}
        {kind === 'branch' && m.cost_centre && <label className="a-check sm pm-rem"><input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />
          <span>Remember this HR location mapping for future employees<small>Only when “{m.cost_centre}” is the same branch as the one selected.</small></span></label>}
        <p className="pm-note2">The {m.type === 'regional' ? 'assigned region' : 'managerial assignment'} does not change.</p></section>}
      {err && <p className="us-err" role="alert"><Ic n="alert" s={16} /><span>{err}</span></p>}
    </div>
    <footer className="pm-pf"><button type="button" className="a-btn ghost" disabled={saving} onClick={onClose}>Cancel</button>
      {m.retryable && <button type="button" className="a-btn ghost" disabled={busy || saving} onClick={() => { onRetry(); onClose(); }}><Ic n="undo" s={15} />Retry Lookup</button>}
      {can && <button type="button" className="a-btn" disabled={!ready || saving} onClick={save}><Ic n="check" s={16} />{saving ? 'Saving…' : 'Save Employee Details'}</button>}</footer>
  </aside></div>;
}
