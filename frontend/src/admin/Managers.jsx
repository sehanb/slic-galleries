import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../services/api.js';
import { reloadDirectory, useDirectory } from './ConfigForm.jsx';
import { OrgMap, orgPayload, orgReady } from './OrgMap.jsx';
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
/** Status: [label, tone, group]. group: ready | pending | attention. */
const ST = {
  ready: ['Ready', 'ok', 'ready'], pending: ['Lookup pending', 'mute', 'pending'], retrieving: ['Retrieving details', 'info', 'pending'],
  branch_mismatch: ['Mapping required', 'warn', 'attention'], department_mismatch: ['Department mismatch', 'warn', 'attention'], api_unavailable: ['API unavailable', 'warn', 'attention'],
  registration_failed: ['Registration failed', 'warn', 'attention'], not_found: ['Employee not found', 'bad', 'attention'], inactive: ['Inactive employee', 'bad', 'attention']
};
const ACTION = {
  branch_mismatch: 'Use Resolve mapping to choose the branch or department for this employee, add the cost centre as an alternative branch name, or ask HR to correct it.',
  department_mismatch: 'Check that Head Office exists in the branch list, then retry.',
  api_unavailable: 'Temporary problem with the employee service — retry later.', registration_failed: 'The details were retrieved but not saved — retry.',
  not_found: 'Ask HR to check the EPF number held for this manager in the branch directory.', inactive: 'HR reports this employee as inactive; they cannot take part.'
};
const Mapping = m => m.status === 'branch_mismatch' || m.status === 'department_mismatch';
const LABEL = { bms: 'Branch Managers', rms: 'Regional Managers', brms: 'Branch & Regional Managers' };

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

export function ManagerTable({ kind, sel, onChange, autoSelect, err }) {
  const { can } = useAuth(); const { toast } = useUi();
  const [map, setMap] = useState(null);
  const [st, setSt] = useState(() => ({ ...job(kind) })), [dirBusy, setDirBusy] = useState(false), [diff, setDiff] = useState(null), [view, setView] = useState(null);
  const [q, setQ] = useState(''), [reg, setReg] = useState(''), [br, setBr] = useState(''), [ty, setTy] = useState(''), [grp, setGrp] = useState(''), [only, setOnly] = useState(false), [page, setPage] = useState(1), [size, setSize] = useState(10), [sheet, setSheet] = useState(false);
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
    toast(r.attention ? `Manager list updated · ${r.attention} record${r.attention === 1 ? ' needs' : 's need'} attention` : 'Manager list updated', r.attention ? 'warn' : 'ok'); } });
  const retryFailed = () => runJob(kind, { retry: true });
  const busy = st.running;
  const ago = at => { if (!at) return ''; const m = Math.round((Date.now() - new Date(at).getTime()) / 60000); return m < 1 ? 'Updated just now' : m < 60 ? `Updated ${m} min ago` : `Updated ${new Date(at).toLocaleString('en-GB', { timeZone: 'Asia/Colombo', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`; };
  const remaining = d ? d.pending : 0, pct = st.need ? Math.min(100, Math.round(st.done / st.need * 100)) : 0;

  const M = d?.managers || [], S = new Set(sel);
  const regions = useMemo(() => [...new Set(M.flatMap(m => m.regions))].sort(), [d]);   // eslint-disable-line react-hooks/exhaustive-deps
  const branches = useMemo(() => [...new Set(M.flatMap(m => m.branches))].sort(), [d]);   // eslint-disable-line react-hooks/exhaustive-deps
  const g = m => ST[m.status]?.[2] || 'attention';
  const L = M.filter(m => (!q || `${m.name || ''} ${m.epf_no}`.toLowerCase().includes(q.toLowerCase())) && (!reg || m.regions.includes(reg)) && (!br || m.branches.includes(br))
    && (!ty || m.type === ty) && (!grp || g(m) === grp) && (!only || S.has(m.epf_no)));
  const pages = Math.max(1, Math.ceil(L.length / size)), p = Math.min(page, pages), shown = L.slice((p - 1) * size, p * size);
  const ready = M.filter(m => m.status === 'ready'), selReady = ready.filter(m => S.has(m.epf_no)).length;
  const cnt = k => k ? M.filter(m => g(m) === k).length : M.length;
  const pick = (epf, on) => { all.current = false; onChange(on ? [...sel, epf] : sel.filter(x => x !== epf)); };
  const pageReady = L.filter(m => m.status === 'ready'), allOn = pageReady.length > 0 && pageReady.every(m => S.has(m.epf_no));
  const toggleAll = on => { all.current = on && !q && !reg && !br && !ty && !grp; const ids = pageReady.map(m => m.epf_no); onChange(on ? [...new Set([...sel, ...ids])] : sel.filter(x => !ids.includes(x))); };
  const sum = m => m.type === 'regional' ? (m.regions.length > 1 ? `${m.regions.length} regions` : m.regions[0] || '') : (m.branches.length > 1 ? `${m.branches.length} branches` : m.branches[0] || '');
  const filters = <>
    <select value={reg} aria-label="Region" onChange={e => { setReg(e.target.value); setPage(1); }}><option value="">All regions</option>{regions.map(x => <option key={x}>{x}</option>)}</select>
    {kind !== 'rms' && <select value={br} aria-label="Branch" onChange={e => { setBr(e.target.value); setPage(1); }}><option value="">All branches</option>{branches.map(x => <option key={x}>{x}</option>)}</select>}
    {kind === 'brms' && <select value={ty} aria-label="Manager type" onChange={e => { setTy(e.target.value); setPage(1); }}><option value="">All manager types</option>{Object.entries(TYPE).map(([k, [n]]) => <option key={k} value={k}>{n}</option>)}</select>}
    <label className="a-check sm pe-only"><input type="checkbox" checked={only} onChange={e => { setOnly(e.target.checked); setPage(1); }} />Selected only</label></>;
  return <div className="pe-tbl pm">
    <div className="pe-th"><b>{LABEL[kind]}</b>{d && <em className="pe-cnt">{selReady} of {ready.length} ready managers selected</em>}
      <button type="button" className="a-btn ghost sm pe-add" disabled={busy} onClick={refresh}>{busy && st.force ? <span className="us-spin sm" /> : <Ic n="undo" s={14} />}Refresh Manager List</button></div>
    <p className="pm-line" role="status" aria-live="polite">{!d ? (st.error ? <span className="bad"><Ic n="alert" s={13} />{st.error}</span> : <span><span className="us-spin sm" />Loading managers…</span>)
      : <>{busy && remaining > 0 ? <span className="busy"><span className="us-spin sm" />Syncing {remaining} remaining employee{remaining === 1 ? '' : 's'}…</span>
          : dirBusy || (busy && st.force) ? <span className="busy"><span className="us-spin sm" />Updating…</span>
          : <span><Ic n="check" s={13} />{ago(d.directory_synced_at) || 'Branch directory not synchronised yet'}</span>}
        <span>{d.total} managers available</span>{d.attention > 0 && <span className="warn">{d.attention} record{d.attention === 1 ? ' needs' : 's need'} attention</span>}
        {st.error && d && <span className="bad"><Ic n="alert" s={13} />{st.error} <button type="button" className="a-link" onClick={() => runJob(kind, { force: true })}>Retry</button></span>}</>}</p>
    {busy && st.need > 0 && <span className="pm-bar sm" aria-label={`${st.done} of ${st.need} employee lookups completed`}><i style={{ width: pct + '%' }} /></span>}
    {err && <small className="a-ferr" role="alert">{err}</small>}
    {d && <div className="pm-cards"><span><b>{d.total}</b>Total managers</span><span className="ok"><b>{d.ready}</b>Ready to participate</span><span className={d.attention ? 'warn' : ''}><b>{d.attention}</b>Needs attention</span>{d.pending > 0 && <span className="mute"><b>{d.pending}</b>Pending</span>}</div>}
    {d?.attention > 0 && <p className="pm-note"><Ic n="info" s={14} /><span>{d.attention} employee record{d.attention === 1 ? ' needs' : 's need'} attention.</span>
      <button type="button" className="a-link" onClick={() => { setGrp('attention'); setPage(1); }}>View issues</button>
      {d.retryable > 0 && <button type="button" className="a-link" disabled={busy} onClick={retryFailed}>Retry failed ({d.retryable})</button>}</p>}
    {diff && <div className="pm-diff" role="status"><b>Latest manager list</b>
      {!diff.add.length && !diff.rem.length ? <span>No changes — the saved list matches the current managers.</span> : <span>{diff.add.length} newly appointed · {diff.rem.length} no longer assigned (their past submissions are kept).</span>}
      <span className="pm-da">{(diff.add.length > 0 || diff.rem.length > 0) && <button type="button" className="a-btn sm" onClick={() => { onChange([...sel.filter(e => !diff.rem.includes(e)), ...diff.add]); setDiff(null); }}>Apply changes</button>}
        <button type="button" className="a-btn ghost sm" onClick={() => setDiff(null)}>{diff.add.length || diff.rem.length ? 'Keep current list' : 'Close'}</button></span></div>}
    {d && <>
      <div className="pm-chips" role="tablist" aria-label="Status">{[['', 'All'], ['ready', 'Ready'], ['attention', 'Needs attention'], ['pending', 'Pending']].map(([k, l]) =>
        <button key={l} type="button" role="tab" aria-selected={grp === k} className={'pm-chip c-' + (k || 'all') + (grp === k ? ' on' : '')} onClick={() => { setGrp(k); setPage(1); }}>{l}<em>{cnt(k)}</em></button>)}</div>
      <div className="pe-filters pm-f"><label className="a-search pe-q"><Ic n="search" s={15} /><input type="search" value={q} placeholder="Search name or EPF" aria-label="Search managers" onChange={e => { setQ(e.target.value); setPage(1); }} /></label>
        <span className="pm-fd">{filters}</span><button type="button" className="a-btn ghost sm pm-fm" onClick={() => setSheet(true)}><Ic n="filter" s={14} />Filters</button></div>
      <div className={'pe-rows pe-erows pm-rows' + (kind === 'brms' ? ' pm-brms' : '')} role="table" aria-label="Managers">
        <div className="pe-r pe-h" role="row"><span role="columnheader"><input type="checkbox" aria-label="Select all ready managers shown" checked={allOn} disabled={!pageReady.length} onChange={e => toggleAll(e.target.checked)} /></span>
          <span role="columnheader">Manager</span><span role="columnheader">EPF</span><span role="columnheader">{kind === 'brms' ? 'Type' : ''}</span><span role="columnheader">Manages</span><span role="columnheader">Status</span><span role="columnheader" /></div>
        {shown.map(m => { const on = S.has(m.epf_no), okm = m.status === 'ready', [sl, st] = ST[m.status] || [m.status, 'warn'], [tn, tc] = TYPE[m.type];
          return <div key={m.epf_no} className={'pe-r' + (on ? ' on' : '') + (okm ? '' : ' off')} role="row">
            <span role="cell"><input type="checkbox" checked={on && okm} disabled={!okm} aria-label={'Select ' + (m.name || 'Employee ' + m.epf_no)} title={okm ? undefined : 'Not available until the employee is registered'} onChange={e => pick(m.epf_no, e.target.checked)} /></span>
            <span role="cell" className="pe-who">{m.name ? <i className="pe-av">{ini(m.name)}</i> : <i className="pe-av anon"><Ic n="user" s={14} /></i>}<b className={m.name ? '' : 'pm-anon'}>{m.name || 'Employee ' + m.epf_no}</b></span>
            <span role="cell" className="sub" data-l="EPF">{m.epf_no}</span>
            <span role="cell">{kind === 'brms' && <span className={'pm-b pm-' + tc}>{tn}</span>}</span>
            <span role="cell" className="sub" data-l="Manages" title={(m.type === 'regional' ? m.regions : m.branches).join(', ')}>{sum(m)}</span>
            <span role="cell"><span className={'pm-st s-' + st}>{m.status === 'retrieving' && <span className="us-spin sm" />}{sl}</span></span>
            <span role="cell" className="pm-more">{Mapping(m) && can('settings') && <button type="button" className="a-link pm-fix" onClick={() => setMap(m)}>Resolve</button>}<button type="button" className="wc-ib" aria-label={'Details for ' + (m.name || m.epf_no)} title="View details" onClick={() => setView(m)}><Ic n="dots" s={16} /></button></span></div>; })}
        {!shown.length && <p className="pe-none">{only ? 'No managers selected.' : 'No managers match.'}</p>}</div>
      {L.length > 0 && <div className="pe-pg"><span>Showing {(p - 1) * size + 1}–{Math.min(L.length, p * size)} of {L.length}</span>
        <label>Per page<select value={size} onChange={e => { setSize(+e.target.value); setPage(1); }}>{[10, 25, 50].map(s => <option key={s}>{s}</option>)}</select></label>
        <span className="pe-pgb"><button type="button" aria-label="Previous page" disabled={p <= 1} onClick={() => setPage(p - 1)}><Ic n="back" s={15} /></button><b>Page {p} of {pages}</b>
          <button type="button" aria-label="Next page" disabled={p >= pages} onClick={() => setPage(p + 1)}><Ic n="next" s={15} /></button></span></div>}</>}
    {sheet && <div className="a-modal-bg adm au-sbg" onClick={e => e.target === e.currentTarget && setSheet(false)}><div className="au-sheet" role="dialog" aria-modal="true" aria-label="Filters"><header><h3>Filters</h3><button type="button" className="a-ibtn" aria-label="Close" onClick={() => setSheet(false)}><Ic n="x" s={18} /></button></header>
      <div className="au-sb pm-sheet">{filters}</div><footer><button type="button" className="a-btn" onClick={() => setSheet(false)}>Show results</button></footer></div></div>}
    {view && <Issue m={M.find(x => x.epf_no === view.epf_no) || view} kind={kind} admin={can('settings')} busy={busy} onClose={() => setView(null)} onRetry={() => { setView(null); retryFailed(); }} onResolve={m => { setView(null); setMap(m); }} />}
    {map && <ResolveMapping m={map} onClose={() => setMap(null)} onDone={() => { setMap(null); listOf(kind).then(r => { const j = job(kind); j.data = r; emit(j); }); }} />}
  </div>;
}

/** Details of one manager (side drawer; bottom sheet on phones). Admins can confirm a branch alias for a mapping problem. */
function Issue({ m, kind, admin, busy, onClose, onRetry, onResolve }) {
  const { toast } = useUi(); const dir = useDirectory();
  const [alias, setAlias] = useState(''), [saving, setSaving] = useState(false);
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  const [sl, st] = ST[m.status] || [m.status, 'warn'];
  const opts = (dir?.branches || []).filter(b => b.region_name);
  const save = async () => { const b = opts.find(x => x.branch_id === alias); if (!b || saving) return; setSaving(true);
    try { const cur = (await api.get('/api/branch-directory')).branches.find(x => x.branch_id === b.branch_id)?.branch_aliases || [];
      await api.put(`/api/branch-directory/${b.branch_id}/aliases`, { aliases: [...cur, m.cost_centre] }); toast(`"${m.cost_centre}" is now an alternative name of ${b.branch_name}.`); onRetry(); }
    catch (e) { toast(e.message, 'bad'); } finally { setSaving(false); } };
  return <div className="a-modal-bg adm au-dbg" onClick={e => e.target === e.currentTarget && onClose()}><aside className="au-drawer pm-issue" role="dialog" aria-modal="true" aria-labelledby="pmIT">
    <header><span className={'pm-st s-' + st}>{sl}</span><h3 id="pmIT">{m.name || 'Employee ' + m.epf_no}</h3><button type="button" className="a-ibtn" aria-label="Close" autoFocus onClick={onClose}><Ic n="x" s={18} /></button></header>
    <div className="au-db"><dl className="au-dl">
      <div><dt>EPF</dt><dd>{m.epf_no}</dd></div><div><dt>Manager type</dt><dd>{TYPE[m.type][0]}</dd></div>
      <div><dt>Assigned {m.type === 'regional' ? 'region' : 'branch'}{(m.type === 'regional' ? m.regions : m.branches).length > 1 ? 's' : ''} (Oracle)</dt><dd>{(m.type === 'regional' ? m.regions : m.branches).join(', ')}</dd></div>
      <div><dt>Employee cost centre (HR)</dt><dd>{m.cost_centre || <i className="au-empty">not retrieved</i>}</dd></div>
      <div><dt>Registered locally</dt><dd>{m.registered ? `Yes${m.employee_branch ? ' · ' + m.employee_branch : ''}${m.employee_department ? ' · ' + m.employee_department : ''}` : 'No'}</dd></div></dl>
      {m.status !== 'ready' && <section><h4>Issue</h4><p className="pm-iss">{m.reason || (m.status === 'pending' ? 'The employee details have not been retrieved yet.' : sl)}</p>
        {ACTION[m.status] && <><h4>What to do</h4><p className="pm-iss">{ACTION[m.status]}</p></>}</section>}
      {Mapping(m) && admin && <button type="button" className="a-btn" onClick={() => onResolve(m)}><Ic n="edit" s={15} />Resolve mapping</button>}
      {Mapping(m) && !admin && <p className="pm-iss">A System Administrator can resolve this mapping.</p>}
      {m.status === 'branch_mismatch' && m.cost_centre && admin && <section className="pm-alias"><h4>Or confirm an alternative branch name</h4>
        <p>Use only when <b>“{m.cost_centre}”</b> is genuinely another spelling of one branch.</p>
        <select value={alias} onChange={e => setAlias(e.target.value)} aria-label="Branch"><option value="">Choose the branch…</option>{opts.map(b => <option key={b.branch_id} value={b.branch_id}>{b.branch_name} · {b.region_name}</option>)}</select>
        <button type="button" className="a-btn sm" disabled={!alias || saving || busy} onClick={save}>{saving ? 'Saving…' : 'Save alias and retry'}</button></section>}
      {m.retryable && <button type="button" className="a-btn ghost" disabled={busy} onClick={onRetry}><Ic n="undo" s={15} />Retry lookup</button>}
    </div></aside></div>;
}

/** Resolve mapping: the verified details already retrieved (no new API call) + a chosen branch / department; only this row changes. */
function ResolveMapping({ m, onClose, onDone }) {
  const { toast } = useUi(); const dir = useDirectory();
  const [p, setP] = useState(null), [org, setOrg] = useState(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { api.get('/api/branch-directory/managers/preview/' + encodeURIComponent(m.epf_no)).then(setP, e => setErr(e.message)); }, [m.epf_no]);
  useEffect(() => { const k = e => e.key === 'Escape' && !busy && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [busy, onClose]);
  const save = async () => { if (busy) return; setBusy(true); setErr('');
    try { const o = orgPayload(org); await api.post('/api/branch-directory/managers/map', { epf_no: m.epf_no, branch_id: o.branch_id, department_id: o.department_id }); toast(`${p.employee_name} is registered and ready.`); onDone(); }
    catch (e) { setErr(e.message); } finally { setBusy(false); } };
  return <div className="a-modal-bg adm us-bg" onClick={e => e.target === e.currentTarget && !busy && onClose()}><div className="a-modal us-dlg" role="dialog" aria-modal="true" aria-labelledby="rmT">
    <header className="us-dh"><span className="us-dhi"><Ic n="user" s={18} /></span><span><h3 id="rmT">Resolve mapping</h3><small>{(m.type === 'regional' ? 'Regional' : 'Branch') + ' manager · ' + (m.type === 'regional' ? m.regions : m.branches).join(', ')}</small></span>
      <button type="button" className="a-ibtn" aria-label="Close" disabled={busy} onClick={onClose}><Ic n="x" s={18} /></button></header>
    <div className="us-db">{!p ? (err ? <p className="us-err" role="alert"><Ic n="alert" s={16} /><span>{err}</span></p> : <p className="us-load"><span className="us-spin" />Loading the verified employee details…</p>) : <>
      <div className="us-prof"><i className="us-av lg">{ini(p.employee_name)}</i><div className="us-pn"><b>{p.employee_name}</b><span><span className="us-st">Active · Verified</span></span></div>
        <dl className="us-pg"><div><dt>EPF number</dt><dd>{p.epf_no}</dd></div><div><dt>Email</dt><dd>{p.email || '—'}</dd></div><div><dt>Mobile</dt><dd>{p.mobile_no || '—'}</dd></div><div><dt>Status</dt><dd>Active</dd></div></dl></div>
      <OrgMap p={{ ...p, mapping: p.mapping === 'automatic' ? 'required' : p.mapping }} value={org} onChange={setOrg} />
      {err && <p className="us-err" role="alert"><Ic n="alert" s={16} /><span>{err}</span></p>}</>}</div>
    <footer className="us-df"><button type="button" className="a-btn ghost" disabled={busy} onClick={onClose}>Cancel</button>
      <button type="button" className="a-btn" disabled={!p || busy || !org?.manual || !orgReady(p, org, dir)} onClick={save}><Ic n="check" s={16} />{busy ? 'Saving…' : 'Register employee'}</button></footer></div></div>;
}
