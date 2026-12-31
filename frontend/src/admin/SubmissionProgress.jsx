import { Fragment, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../services/api.js';
import { Ic } from './ui.jsx';

/* Submission Progress (admin Photos page): four headline cards and one shared breakdown modal. All numbers come from the API
   (/api/admin-uploads/{kind}/{id}/progress), which uses the upload validation's own rules — so "remaining" is always what an
   upload would be allowed. The summary loads with the page; the breakdown only when the modal opens, one page at a time.
   onView(who, label): filter the Photos grid to one employee / branch / department / region / participant. */

const fmt = n => n == null ? '—' : Number(n).toLocaleString('en-GB');
const kindPath = r => r.kind === 'event' ? 'event' : r.ctype;
const STATUS = { completed: ['Completed', 'ok'], in_progress: ['In progress', 'warn'], not_started: ['Not started', 'off'] };
const plural = (n, one, many) => `${n === 1 ? one : many}`;

export function SubmissionProgress({ r, refreshKey, onView }) {
  const [s, setS] = useState(null), [err, setErr] = useState(false), [open, setOpen] = useState(null);
  const base = `/api/admin-uploads/${kindPath(r)}/${encodeURIComponent(r.id)}/progress`;
  useEffect(() => { let on = true; setErr(false);
    api.get(base).then(x => on && setS(x), () => on && setErr(true)); return () => { on = false; }; }, [base, refreshKey]);
  if (err) return null;   // the Photos grid stays usable even if the statistics cannot be loaded
  if (!s) return <div className="pg-cards pg-sk" aria-hidden="true">{[0, 1, 2, 3].map(k => <span key={k} className="pg-card" />)}</div>;
  const U = s.units, u1 = s.unit, known = s.eligible_known;
  const cards = [
    { k: 'uploaded', tone: 'blue', icon: 'photos', label: 'Photographs uploaded', value: s.uploaded,
      note: `${fmt(s.approved)} approved · ${fmt(s.pending)} pending · ${fmt(s.rejected)} rejected`, status: '' },
    s.unlimited || !known ? null : { k: 'remaining', tone: 'teal', icon: 'upload', label: 'Remaining upload slots', value: s.remaining,
      note: `of ${fmt(s.capacity)} in total`, status: 'in_progress' },
    { k: 'started', tone: 'green', icon: 'check', label: `${U} participated`, value: s.participated,
      note: known ? `of ${fmt(s.eligible)} eligible ${plural(s.eligible, u1, U.toLowerCase())}` : 'participants who entered', status: known ? 'started' : '' },
    known ? { k: 'not', tone: 'red', icon: 'clock', label: `${U} yet to participate`, value: s.not_started,
      note: s.not_started ? 'no photographs uploaded yet' : 'everyone has taken part', status: 'not_started' } : null
  ].filter(Boolean);
  return <section className="pg" aria-label="Submission progress">
    <div className="pg-head"><h3><Ic n="history" s={16} />Submission progress</h3>
      <span className="pg-limit">{s.limit_label}{s.shared && ` · one shared allowance per ${u1}`}</span>
      {s.completion != null && <span className="pg-overall" title="Upload places used of all places available"><span className="pg-bar"><i style={{ width: s.completion + '%' }} /></span><b>{s.completion}%</b> complete</span>}
      <button type="button" className="a-link pg-all" onClick={() => setOpen({ status: '' })}>View breakdown</button></div>
    <div className="pg-cards">{cards.map(c => <button key={c.k} type="button" className={'pg-card t-' + c.tone} onClick={() => setOpen({ status: c.status === 'started' ? '' : c.status, sort: c.k === 'remaining' ? 'remaining' : c.k === 'uploaded' ? 'uploaded' : '' })}>
      <span className="pg-ic"><Ic n={c.icon} s={18} /></span><span className="pg-tx"><b>{fmt(c.value)}</b><small>{c.label}</small><em>{c.note}</em></span></button>)}</div>
    {s.unassigned > 0 && <p className="pg-note"><Ic n="info" s={14} />{fmt(s.unassigned)} photograph{s.unassigned === 1 ? '' : 's'} uploaded by administrators without a {u1} — counted in the total, not in any {u1}’s allowance.</p>}
    {!known && <p className="pg-note"><Ic n="info" s={14} />Open competition: there is no fixed participant list, so remaining places and percentages are not shown.</p>}
    {open && <Breakdown r={r} s={s} base={base} preset={open} onClose={() => setOpen(null)} onView={(who, label) => { setOpen(null); onView(who, label); }} />}
  </section>;
}

function useDebounced(v, ms = 300) { const [d, setD] = useState(v); useEffect(() => { const h = setTimeout(() => setD(v), ms); return () => clearTimeout(h); }, [v, ms]); return d; }

function Breakdown({ r, s, base, preset, onClose, onView }) {
  const [q, setQ] = useState(''), [status, setStatus] = useState(preset.status || ''), [sort, setSort] = useState(preset.sort || '');
  const [group, setGroup] = useState(s.group_options[0]), [data, setData] = useState(null), [busy, setBusy] = useState(false), [err, setErr] = useState(false);
  const [openRow, setOpenRow] = useState(null), [kids, setKids] = useState({});
  const dq = useDebounced(q), req = useRef(0);
  const params = (extra = {}) => ({ group: group === s.scope ? '' : group, q: dq, status, sort, limit: 50, ...extra });
  useEffect(() => { const id = ++req.current; setBusy(true); setErr(false); setOpenRow(null);
    api.get(base + '/breakdown', params()).then(x => id === req.current && (setData(x), setBusy(false)), () => id === req.current && (setErr(true), setBusy(false))); }, [dq, status, sort, group]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); addEventListener('keydown', k); document.body.classList.add('pg-lock');
    return () => { removeEventListener('keydown', k); document.body.classList.remove('pg-lock'); }; }, [onClose]);
  const more = () => { const id = req.current; setBusy(true);
    api.get(base + '/breakdown', params({ offset: data.rows.length })).then(x => id === req.current && (setData(d => ({ ...d, rows: [...d.rows, ...x.rows] })), setBusy(false)), () => setBusy(false)); };
  const expand = row => { if (openRow === row.key) { setOpenRow(null); return; } setOpenRow(row.key);
    if (!kids[row.key]) api.get(base + '/breakdown', { group, parent: row.key, limit: 200, sort: 'name' }).then(x => setKids(k => ({ ...k, [row.key]: x.rows })), () => setKids(k => ({ ...k, [row.key]: [] }))); };
  const who = row => { const f = row.filter || {};
    return f.emp ? 'emp:' + f.emp : f.branch_id ? 'branch:' + f.branch_id : f.dept_id ? 'dept:' + f.dept_id : f.region ? 'region:' + f.region : f.participant ? 'participant:' + f.participant : null; };
  const grouped = data?.group && data.group !== 'unit', showEpf = !grouped && data?.rows.some(x => x.epf);
  const c = data?.counts || {}, nameCol = grouped ? (group === 'branch' ? 'Branch' : 'Department') : s.unit[0].toUpperCase() + s.unit.slice(1);
  const line = (row, child) => { const [st, tone] = STATUS[row.status]; const pct = row.allowed ? Math.min(100, Math.round(100 * row.uploaded / row.allowed)) : row.uploaded ? 100 : 0; const w = who(row);
    return <tr key={(child ? 'c' : '') + row.key} className={(child ? 'pg-child ' : '') + (row.eligible === false ? 'pg-out' : '')}>
      <td className="pg-name">{grouped && !child ? <button type="button" className="pg-exp" aria-expanded={openRow === row.key} onClick={() => expand(row)}><Ic n={openRow === row.key ? 'up' : 'down'} s={14} /><span><b>{row.name}</b><small>{row.sub}{row.started != null && ` · ${row.started} started`}</small></span></button>
        : <span><b>{row.name}</b>{(row.sub || row.eligible === false) && <small>{row.eligible === false ? 'Not in the current participant list' : row.sub}</small>}</span>}</td>
      {showEpf && <td className="pg-epf">{row.epf || ''}</td>}
      <td className="pg-n" data-l="Allowed">{fmt(row.allowed)}</td><td className="pg-n" data-l="Uploaded">{fmt(row.uploaded)}{(row.rejected > 0 || row.pending > 0) && <small className="pg-st3" title="approved · pending · rejected">{row.approved}·{row.pending}·{row.rejected}</small>}</td>
      <td className="pg-n" data-l="Remaining">{fmt(row.remaining)}</td>
      <td className="pg-prog"><span className={'pg-bar s-' + tone}><i style={{ width: pct + '%' }} /></span></td>
      <td><span className={'pg-chip s-' + tone}>{st}</span></td>
      <td className="pg-act">{w && row.uploaded > 0 && <button type="button" className="a-btn ghost sm" onClick={() => onView(w, row.name)}><Ic n="eye" s={14} /><span>View photos</span></button>}</td></tr>; };
  return createPortal(<div className="a-modal-bg adm pg-bg" onClick={e => e.target === e.currentTarget && onClose()}>
    <div className="pg-modal" role="dialog" aria-modal="true" aria-labelledby="pgT">
      <header className="pg-mh"><div><h3 id="pgT">Submission breakdown</h3><small>{r.name} · {s.limit_label}</small></div>
        <button type="button" className="pg-x" aria-label="Close" onClick={onClose}><Ic n="x" s={18} /></button></header>
      <div className="pg-sum">
        {s.eligible_known && <span><b>{fmt(s.eligible)}</b>Eligible {s.units.toLowerCase()}</span>}
        <span><b>{fmt(s.uploaded)}</b>Uploaded photographs</span>
        {s.remaining != null && <span><b>{fmt(s.remaining)}</b>Remaining slots</span>}
        {s.completion != null && <span className="pg-sum-p"><b>{s.completion}%</b><span className="pg-bar"><i style={{ width: s.completion + '%' }} /></span>Overall progress</span>}
      </div>
      <div className="pg-tools">
        <label className="pg-search"><Ic n="search" s={16} /><input type="search" placeholder={`Search ${grouped ? nameCol.toLowerCase() + 's' : s.units.toLowerCase()}${showEpf || s.scope === 'employee' ? ' or EPF' : ''}…`} value={q} onChange={e => setQ(e.target.value)} aria-label="Search" /></label>
        {s.group_options.length > 1 && <div className="a-seg sm pg-group" role="radiogroup" aria-label="Group by">{s.group_options.map(g =>
          <button key={g} type="button" className={group === g ? 'on' : ''} aria-pressed={group === g} onClick={() => setGroup(g)}>{g === 'employee' ? 'Employees' : g === 'branch' ? 'By branch' : 'By department'}</button>)}</div>}
        <select className="pg-sort" value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort"><option value="">Name A–Z</option><option value="progress_asc">Least progress first</option><option value="progress">Most progress first</option><option value="uploaded">Most uploaded</option>{s.remaining != null && <option value="remaining">Most remaining</option>}</select>
      </div>
      <div className="pg-tabs" role="tablist">{[['', 'All', c.all], ['completed', 'Completed', c.completed], ['in_progress', 'In progress', c.in_progress], ['not_started', 'Not started', c.not_started]]
        .filter(([k]) => !(k === 'completed' && s.unlimited)).map(([k, l, n]) => <button key={k} type="button" role="tab" aria-selected={status === k} className={(status === k ? 'on ' : '') + (k ? 's-' + STATUS[k][1] : '')} onClick={() => setStatus(k)}>{l}{data && <i>{fmt(n || 0)}</i>}</button>)}</div>
      <div className="pg-tbl-wrap">{err ? <div className="pg-empty">The breakdown could not be loaded. <button type="button" className="a-link" onClick={() => setGroup(g => g)}>Try again</button></div>
        : !data ? <div className="pg-empty">Loading…</div>
        : !data.rows.length ? <div className="pg-empty">Nothing matches.</div>
        : <table className="pg-tbl"><thead><tr><th>{nameCol}</th>{showEpf && <th>EPF</th>}<th>Allowed</th><th>Uploaded</th><th>Remaining</th><th>Progress</th><th>Status</th><th><span className="sr">Actions</span></th></tr></thead>
          <tbody className={busy ? 'pg-busy' : ''}>{data.rows.map(row => <Fragment key={row.key}>{line(row)}
            {grouped && openRow === row.key && (kids[row.key] ? kids[row.key].map(k => line(k, true)) : <tr className="pg-child"><td colSpan={8}>Loading employees…</td></tr>)}</Fragment>)}</tbody></table>}
        {data && data.rows.length < data.total && <button type="button" className="pg-more" disabled={busy} onClick={more}>{busy ? 'Loading…' : `Show more (${fmt(data.total - data.rows.length)} more)`}</button>}
      </div>
    </div></div>, document.body);
}
