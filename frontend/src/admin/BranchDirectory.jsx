import { useEffect, useState } from 'react';
import { api } from '../services/api.js';
import { reloadDirectory } from './ConfigForm.jsx';
import { Ic, useUi } from './ui.jsx';

/* Settings → Branches & Regions (System / Super Administrators): the Personal Lines branch directory with branch and regional
   managers, synchronised from the corporate database (read-only here — the directory is maintained at source). */
const when = iso => iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Colombo', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Never';
const SIZES = [25, 50, 100];

export default function BranchDirectory() {
  const { toast, confirm } = useUi();
  const editAliases = async b => { const v = await confirm(`Alternative names — ${b.branch_name}`, <p className="a-note">Only confirmed spellings that HR uses as a cost centre for this branch (one per line). Each must not identify another branch or a department.</p>, 'Save', '',
      { value: (b.branch_aliases || []).join('\n'), render: (val, set) => <textarea className="a-in" rows={4} value={val} onChange={e => set(e.target.value)} aria-label="Alternative names" /> });
    if (v === false || v == null) return;
    try { await api.put(`/api/branch-directory/${b.branch_id}/aliases`, { aliases: String(v).split(/\n|,/).map(x => x.trim()).filter(Boolean) }); toast('Alternative names saved.'); load(); reloadDirectory(); } catch (e) { toast(e.message, 'bad'); } };
  const [d, setD] = useState(null), [busy, setBusy] = useState(false), [res, setRes] = useState(null), [fail, setFail] = useState(null);
  const [q, setQ] = useState(''), [reg, setReg] = useState(''), [mf, setMf] = useState(''), [page, setPage] = useState(1), [size, setSize] = useState(25);
  const load = () => api.get('/api/branch-directory').then(setD, e => toast(e.message, 'bad'));
  useEffect(() => { load(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const sync = async () => { if (busy) return; setBusy(true); setFail(null);
    try { const r = await api.post('/api/branch-directory/sync', { auto: false }); setRes(r); await load(); reloadDirectory(); toast('Branch directory synchronised.'); }
    catch (e) { setFail(e.message); } finally { setBusy(false); } };
  const B = (d?.branches || []).filter(b => !b.head_office), ls = d?.last_sync;
  const regions = [...new Set(B.map(b => b.region_name))].sort();
  const rms = new Set(B.map(b => b.regional_manager?.epf_no).filter(Boolean));
  const noBm = B.filter(b => !b.branch_manager).length, noRm = B.filter(b => !b.regional_manager).length;
  const L = (d?.branches || []).filter(b => (!q || `${b.branch_name} ${(b.branch_aliases || []).join(' ')} ${b.branch_code} ${b.branch_manager?.epf_no || ''} ${b.regional_manager?.epf_no || ''} ${b.branch_manager?.name || ''} ${b.regional_manager?.name || ''}`.toLowerCase().includes(q.toLowerCase()))
    && (!reg || b.region_name === reg) && (!mf || (mf === 'missing' ? !b.head_office && (!b.branch_manager || !b.regional_manager) : mf === 'assigned' ? b.branch_manager && b.regional_manager : mf === 'unregistered' ? [b.branch_manager, b.regional_manager].some(m => m && !m.registered) : true)));
  const pages = Math.max(1, Math.ceil(L.length / size)), p = Math.min(page, pages), shown = L.slice((p - 1) * size, p * size);
  const Mgr = ({ m, vacant }) => !m ? <span className="bd-na">{vacant ? 'Vacant' : 'Not assigned'}</span> : <span className="bd-m"><b>{m.name || 'Awaiting registration'}</b><small>EPF {m.epf_no}{!m.registered && <em title="Not registered in the employee table yet"> · not registered</em>}</small></span>;
  return <section className="a-card bd">
    <header className="au-head"><span className="au-hi"><Ic n="globe" s={20} /></span><span className="au-ht"><h2>Branches &amp; Regions</h2><small>Personal Lines branch directory and managers · maintained in the corporate database</small></span>
      <button type="button" className={'a-btn' + (busy ? ' busy' : '')} disabled={busy} onClick={sync}><Ic n="cloud" s={16} />{busy ? 'Synchronising…' : 'Sync Branches'}</button></header>
    <div className={'bd-st' + (fail ? ' bad' : '')} role="status">{fail ? <><Ic n="alert" s={15} /><span><b>Synchronisation failed.</b> {fail} The last synchronised directory is still in use (last success: {when(ls?.synced_at)}).</span><button type="button" className="a-btn ghost sm" onClick={sync} disabled={busy}>Retry</button></>
      : <><Ic n="history" s={15} /><span>Last synchronised: <b>{when(ls?.synced_at)}</b>{ls && <> · {ls.mode} · {ls.new_branches} new, {ls.updated_branches} updated</>}</span></>}</div>
    <div className="au-cards">{[['Total branches', B.length, 'homepage', 'teal'], ['Total regions', regions.length, 'globe', 'blue'], ['Assigned branch managers', B.length - noBm, 'bmgr', 'green'], ['Unique regional managers', rms.size, 'hier', 'purple']]
      .map(([l, v, i, t]) => <div key={l} className={'au-card au-c-' + t}><span className="au-ci"><Ic n={i} s={18} /></span><b>{d ? v : '–'}</b><small>{l}</small></div>)}</div>
    {d && (noBm > 0 || noRm > 0) && <p className="bd-warn"><Ic n="alert" s={14} />{noBm} branch{noBm === 1 ? '' : 'es'} without a branch manager · {noRm} without a regional manager</p>}
    <div className="au-bar"><label className="a-search au-q"><Ic n="search" s={16} /><input type="search" placeholder="Search branch, code or manager EPF" value={q} onChange={e => { setQ(e.target.value); setPage(1); }} aria-label="Search branches" /></label>
      <label className="au-f"><span>Region</span><select value={reg} onChange={e => { setReg(e.target.value); setPage(1); }}><option value="">All regions</option>{regions.map(r => <option key={r}>{r}</option>)}</select></label>
      <label className="au-f"><span>Managers</span><select value={mf} onChange={e => { setMf(e.target.value); setPage(1); }}><option value="">All branches</option><option value="assigned">Both managers assigned</option><option value="missing">Missing a manager</option><option value="unregistered">Manager not registered</option></select></label></div>
    <div className="bd-list" role="table" aria-label="Branches">
      <div className="bd-row bd-h" role="row"><span role="columnheader">Code</span><span role="columnheader">Branch</span><span role="columnheader">Region</span><span role="columnheader">Branch manager</span><span role="columnheader">Regional manager</span></div>
      {!d ? <p className="au-none">Loading…</p> : shown.map(b => <div key={b.branch_id} className="bd-row" role="row">
        <span role="cell" className="bd-code">{b.branch_code}</span><span role="cell" className="bd-name"><b>{b.branch_name}</b>{b.head_office && <em className="bd-ho">Head Office · kept locally</em>}
          {!b.head_office && <span className="bd-al">{(b.branch_aliases || []).map(a => <em key={a}>{a}</em>)}<button type="button" className="a-link" onClick={() => editAliases(b)}>{(b.branch_aliases || []).length ? 'Edit' : '+ Alternative name'}</button></span>}</span>
        <span role="cell" className="bd-reg">{b.region_name || '—'}</span><span role="cell" data-l="Branch manager"><Mgr m={b.branch_manager} vacant={!b.head_office} /></span><span role="cell" data-l="Regional manager"><Mgr m={b.regional_manager} /></span></div>)}
      {d && !shown.length && <p className="au-none">No branches match.</p>}</div>
    {L.length > 0 && <footer className="au-pg"><span>{(p - 1) * size + 1}–{Math.min(L.length, p * size)} of {L.length}</span>
      <label className="au-f inline"><span>Per page</span><select value={size} onChange={e => { setSize(+e.target.value); setPage(1); }}>{SIZES.map(n => <option key={n}>{n}</option>)}</select></label>
      <span className="au-pgb"><button type="button" className="a-btn ghost sm" disabled={p <= 1} onClick={() => setPage(p - 1)} aria-label="Previous page"><Ic n="back" s={15} /></button><b>Page {p} of {pages}</b>
        <button type="button" className="a-btn ghost sm" disabled={p >= pages} onClick={() => setPage(p + 1)} aria-label="Next page"><Ic n="next" s={15} /></button></span></footer>}
    {res && <div className="a-modal-bg adm us-bg" onClick={e => e.target === e.currentTarget && setRes(null)}><div className="a-modal us-dlg bd-res" role="dialog" aria-modal="true" aria-labelledby="bdResT">
      <header className="us-dh"><span className="us-dhi"><Ic n="check" s={18} /></span><span><h3 id="bdResT">Synchronisation complete</h3><small>{when(res.synced_at)}</small></span><button type="button" className="a-ibtn" aria-label="Close" onClick={() => setRes(null)}><Ic n="x" s={18} /></button></header>
      <div className="us-db"><dl className="bd-sum">{[['Branches retrieved', res.branches_retrieved], ['New branches', res.new_branches], ['Updated branches', res.updated_branches], ['Unchanged branches', res.unchanged_branches],
          ['Branch manager changes', res.branch_manager_changes], ['Regional manager changes', res.regional_manager_changes], ['Missing branch managers', res.missing_branch_managers], ['Missing regional managers', res.missing_regional_managers]]
          .map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        {(res.conflicts?.length > 0 || res.missing_from_source?.length > 0 || res.invalid_rows > 0 || res.manager_assignment_conflicts?.length > 0) && <div className="bd-att"><h4>Needs attention</h4>
          {res.manager_assignment_conflicts?.length > 0 && <p><b>Manager assignments retained:</b> {res.manager_assignment_conflicts.length} source rows differ from the approved manager list ({[...new Set(res.manager_assignment_conflicts.map(x => x.branch_code))].join(', ')}).</p>}
          {res.conflicts?.length > 0 && <p><b>Conflicting rows for branch code{res.conflicts.length === 1 ? '' : 's'}:</b> {res.conflicts.join(', ')} — left unchanged.</p>}
          {res.missing_from_source?.length > 0 && <p><b>{res.missing_from_source.length} branch{res.missing_from_source.length === 1 ? '' : 'es'} not returned by the source</b> (kept, not deleted): {res.missing_from_source.slice(0, 12).map(m => `${m.branch_name} (${m.branch_code})`).join(', ')}{res.missing_from_source.length > 12 ? '…' : ''}</p>}
          {res.invalid_rows > 0 && <p><b>{res.invalid_rows} row{res.invalid_rows === 1 ? '' : 's'}</b> without a branch code or name were skipped.</p>}</div>}</div>
      <footer className="us-df"><button type="button" className="a-btn" onClick={() => setRes(null)}>Done</button></footer></div></div>}
  </section>;
}
