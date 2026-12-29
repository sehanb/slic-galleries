import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api.js';
import { href, useRecords } from './store.js';
import { Ic, useUi } from './ui.jsx';

/* Settings → Audit Trail (Super Administrators only; the API checks every call). Read-only: filters and pages are applied on the
   server (/api/audit), details open in a drawer, Export CSV downloads every matching row (the export itself is audited).
   Times are stored in UTC and shown in Asia/Colombo. */
const TZ = 'Asia/Colombo';
const MODULES = [['AUTH', 'Sign-in'], ['EVENTS', 'Events'], ['OPEN_COMPETITIONS', 'Open Competitions'], ['INTERNAL_COMPETITIONS', 'Internal Competitions'], ['APPROVALS', 'Approvals'],
  ['UPLOADS', 'Uploads'], ['JUDGING', 'Judging'], ['WINNERS', 'Winners'], ['WEBSITE', 'Website Content'], ['USERS', 'Users & Permissions'], ['SETTINGS', 'Settings'], ['BRANCH_DIRECTORY', 'Branches & Regions'], ['AUDIT', 'Audit Trail']];
const MOD = Object.fromEntries(MODULES);
const RANGES = [['today', 'Today'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['', 'All time'], ['custom', 'Custom range']];
const day = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const ago = n => day(new Date(Date.now() - n * 864e5));
const when = iso => new Date(iso).toLocaleString('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const time = iso => new Date(iso).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const dayLabel = iso => { const d = day(new Date(iso)); return d === day() ? 'Today' : d === ago(1) ? 'Yesterday' : new Date(iso).toLocaleDateString('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }); };
const initials = n => String(n || '').replace(/^\d+\s*-\s*/, '').split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase() || '?';
const words = a => a.replace(/_/g, ' ').toLowerCase().replace(/^./, c => c.toUpperCase());

/** Colour + icon of an action badge. */
export function tone(a) {
  if (/LOGIN_FAILED/.test(a)) return ['red', 'alert'];
  if (/LOGIN|LOGOUT/.test(a)) return ['blue', 'key'];
  if (/ADMIN_USER|ROLES/.test(a)) return ['purple', 'users'];
  if (/UNPUBLISH|HIDE/.test(a)) return ['amber', 'eye'];
  if (/PUBLISH/.test(a)) return ['teal', 'publish'];
  if (/REJECT|DELETE/.test(a)) return ['red', a.includes('DELETE') ? 'trash' : 'x'];
  if (/APPROVE|CONFIRM/.test(a)) return ['green', 'check'];
  if (/RESTORE|REOPEN/.test(a)) return ['green', 'undo'];
  if (/ARCHIVE/.test(a)) return ['grey', 'archive'];
  if (/CREATE/.test(a)) return ['purple', 'plus'];
  if (/EXPORT/.test(a)) return ['blue', 'download'];
  if (/UPLOAD/.test(a)) return ['teal', 'upload'];
  return ['blue', 'edit'];
}
const Badge = ({ a }) => { const [t, i] = tone(a); return <span className={'au-b au-' + t}><Ic n={i} s={13} />{words(a)}</span>; };
const Who = ({ x, lg }) => x.epf_no
  ? <span className="au-who"><i className={'au-av' + (lg ? ' lg' : '')}>{initials(x.name || x.epf_no)}</i><span><b>{x.name || x.epf_no}</b><small>EPF {x.epf_no}</small></span></span>
  : <span className="au-who"><i className={'au-av anon' + (lg ? ' lg' : '')}><Ic n="lock" s={lg ? 18 : 14} /></i><span><b>Unverified sign-in</b><small>{x.changes_json?.attempted_epf ? 'Typed EPF ' + x.changes_json.attempted_epf : 'Identity not verified'}</small></span></span>;

export default function AuditTrail() {
  const { toast } = useUi(); const [recs] = useRecords();
  const [F, setF0] = useState({ q: '', range: '7', from: '', to: '', epf: '', module: '', action: '' }), [page, setPage] = useState(1), [size, setSize] = useState(50);
  const [data, setData] = useState(null), [sum, setSum] = useState(null), [sel, setSel] = useState(null), [sheet, setSheet] = useState(false), [busy, setBusy] = useState(false), [q, setQ] = useState('');
  const setF = o => { setF0(f => ({ ...f, ...o })); setPage(1); };
  useEffect(() => { const t = setTimeout(() => setF({ q }), 300); return () => clearTimeout(t); }, [q]);   // eslint-disable-line react-hooks/exhaustive-deps
  const params = () => { const r = F.range, p = { q: F.q, epf: F.epf, module: F.module, action: F.action };
    if (r === 'today') p.from = p.to = day(); else if (r === '7' || r === '30') { p.from = ago(+r - 1); p.to = day(); } else if (r === 'custom') { p.from = F.from; p.to = F.to; }
    return p; };
  useEffect(() => { let on = true; setBusy(true);
    api.get('/api/audit', { ...params(), page, size }).then(d => on && setData(d), e => toast(e.message, 'bad')).finally(() => on && setBusy(false));
    return () => { on = false; }; }, [F, page, size]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api.get('/api/audit/summary').then(setSum, () => {}); }, [data?.total]);
  const exportCsv = async () => { setBusy(true);
    try { const qs = new URLSearchParams(Object.entries(params()).filter(([, v]) => v)).toString();
      const res = await fetch('/api/audit/export' + (qs ? '?' + qs : ''), { credentials: 'same-origin' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Export failed');
      const blob = await res.blob(), a = document.createElement('a'), name = /filename="?([^";]+)/.exec(res.headers.get('content-disposition') || '')?.[1] || 'audit.csv';
      a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      toast(`Exported ${data?.total ?? ''} record${data?.total === 1 ? '' : 's'}.`);
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(false); } };
  const active = ['q', 'epf', 'module', 'action'].filter(k => F[k]).length + (F.range !== '7' ? 1 : 0);
  const reset = () => { setQ(''); setF({ q: '', range: '7', from: '', to: '', epf: '', module: '', action: '' }); };

  const selects = <>
    <label className="au-f"><span>Administrator</span><select value={F.epf} onChange={e => setF({ epf: e.target.value })}><option value="">All administrators</option>{(data?.admins || []).map(a => <option key={a.epf_no} value={a.epf_no}>{a.name ? `${a.name} (${a.epf_no})` : a.epf_no}</option>)}</select></label>
    <label className="au-f"><span>Module</span><select value={F.module} onChange={e => setF({ module: e.target.value })}><option value="">All modules</option>{MODULES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
    <label className="au-f"><span>Action</span><select value={F.action} onChange={e => setF({ action: e.target.value })}><option value="">All actions</option>{(data?.actions || []).map(a => <option key={a} value={a}>{words(a)}</option>)}</select></label></>;
  const range = <label className="au-f au-range"><span>Date range</span><select value={F.range} onChange={e => setF({ range: e.target.value })}>{RANGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>;
  const custom = F.range === 'custom' && <span className="au-custom"><label className="au-f"><span>From</span><input type="date" value={F.from} max={F.to || undefined} onChange={e => setF({ from: e.target.value })} /></label>
    <label className="au-f"><span>To</span><input type="date" value={F.to} min={F.from || undefined} onChange={e => setF({ to: e.target.value })} /></label></span>;

  let lastDay = '';
  const items = data?.items || [];
  return <section className="a-card au">
    <header className="au-head"><span className="au-hi"><Ic n="history" s={20} /></span><span className="au-ht"><h2>Audit Trail</h2><small>Administrative activity · newest first · Asia/Colombo time</small></span>
      <button type="button" className="a-btn sm" disabled={busy || !data?.total} onClick={exportCsv}><Ic n="download" s={16} />Export CSV</button></header>
    <div className="au-cards">{[['Today’s activities', sum?.today, 'history', 'teal'], ['Active administrators today', sum?.admins_today, 'users', 'blue'], ['Approval activities today', sum?.approvals_today, 'check', 'green'], ['Publishing activities today', sum?.publishing_today, 'publish', 'purple']]
      .map(([l, v, i, t]) => <div key={l} className={'au-card au-c-' + t}><span className="au-ci"><Ic n={i} s={18} /></span><b>{v ?? '–'}</b><small>{l}</small></div>)}</div>
    <div className="au-bar">
      <label className="a-search au-q"><Ic n="search" s={16} /><input type="search" placeholder="Search administrator, EPF or activity" value={q} onChange={e => setQ(e.target.value)} aria-label="Search the audit trail" /></label>
      {range}{custom}<span className="au-desk">{selects}</span>
      <button type="button" className="a-btn ghost sm au-mfil" onClick={() => setSheet(true)}><Ic n="filter" s={15} />Filters{active ? ` · ${active}` : ''}</button>
      {active > 0 && <button type="button" className="a-link au-reset" onClick={reset}>Reset filters</button>}
    </div>
    <div className={'au-list' + (busy ? ' busy' : '')} role="table" aria-label="Audit records">
      <div className="au-row au-hd" role="row"><span role="columnheader">Time</span><span role="columnheader">Administrator</span><span role="columnheader">Module</span><span role="columnheader">Action</span><span role="columnheader">Activity</span><span role="columnheader" /></div>
      {!data ? <p className="au-none">Loading…</p> : !items.length ? <p className="au-none">{data.total === 0 && !active && F.range === '7' ? 'No administrative activity in the last 7 days yet.' : 'No records match these filters.'}</p>
        : items.map(x => { const d = dayLabel(x.created_at), head = d !== lastDay; lastDay = d;
          return <div key={x.audit_id} role="rowgroup">{head && <div className="au-day" role="row"><span role="cell">{d}</span></div>}
            <div className="au-row" role="row" tabIndex={0} onClick={() => setSel(x)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSel(x); } }}>
              <span className="au-time" role="cell" title={when(x.created_at)}>{time(x.created_at)}</span>
              <span role="cell"><Who x={x} /></span>
              <span className="au-mod" role="cell">{MOD[x.module] || x.module}</span>
              <span role="cell"><Badge a={x.action} /></span>
              <span className="au-desc" role="cell">{x.description}</span>
              <span className="au-go" role="cell"><button type="button" className="a-btn ghost sm" onClick={e => { e.stopPropagation(); setSel(x); }}>Details</button></span>
            </div></div>; })}
    </div>
    {data && data.total > 0 && <footer className="au-pg"><span>{(data.page - 1) * data.size + 1}–{Math.min(data.total, data.page * data.size)} of {data.total}</span>
      <label className="au-f inline"><span>Per page</span><select value={size} onChange={e => { setSize(+e.target.value); setPage(1); }}>{[25, 50, 100].map(n => <option key={n}>{n}</option>)}</select></label>
      <span className="au-pgb"><button type="button" className="a-btn ghost sm" disabled={data.page <= 1} onClick={() => setPage(data.page - 1)} aria-label="Previous page"><Ic n="back" s={15} /></button>
        <b>Page {data.page} of {data.pages}</b><button type="button" className="a-btn ghost sm" disabled={data.page >= data.pages} onClick={() => setPage(data.page + 1)} aria-label="Next page"><Ic n="next" s={15} /></button></span></footer>}
    {sheet && <div className="a-modal-bg adm au-sbg" onClick={e => e.target === e.currentTarget && setSheet(false)}><div className="au-sheet" role="dialog" aria-modal="true" aria-label="Filters">
      <header><h3>Filters</h3><button type="button" className="a-ibtn" aria-label="Close" onClick={() => setSheet(false)}><Ic n="x" s={18} /></button></header>
      <div className="au-sb">{selects}</div>
      <footer><button type="button" className="a-btn ghost" onClick={() => { reset(); setSheet(false); }}>Reset</button><button type="button" className="a-btn" onClick={() => setSheet(false)}>Show results</button></footer></div></div>}
    {sel && <Details x={sel} recs={recs} onClose={() => setSel(null)} />}
  </section>;
}

/* read-only details drawer: before / after for changes, counts for bulk actions; no raw JSON by default */
function Details({ x, recs, onClose }) {
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  const rec = x.reference_id && /EVENTS|COMPETITIONS|APPROVALS|UPLOADS|JUDGING|WINNERS/.test(x.module) ? (recs || []).find(r => r.id === x.reference_id) : null;
  const C = x.changes_json || {}, [raw, setRaw] = useState(false);
  const val = v => v == null || v === '' ? <i className="au-empty">empty</i> : Array.isArray(v) ? (v.length ? v.join(', ') : <i className="au-empty">none</i>) : typeof v === 'object' ? JSON.stringify(v) : String(v);
  const label = k => words(k.replace(/_json\./, ' › ').replace(/_json$/, '').replace(/\./g, ' › '));
  const diffs = Object.entries(C).filter(([, v]) => v && typeof v === 'object' && !Array.isArray(v) && 'old' in v && 'new' in v);
  const facts = Object.entries(C).filter(([k, v]) => !diffs.some(d => d[0] === k) && k !== 'submission_ids');
  return <div className="a-modal-bg adm au-dbg" onClick={e => e.target === e.currentTarget && onClose()}><aside className="au-drawer" role="dialog" aria-modal="true" aria-labelledby="auDT">
    <header><Badge a={x.action} /><h3 id="auDT">{x.description}</h3><button type="button" className="a-ibtn" aria-label="Close" autoFocus onClick={onClose}><Ic n="x" s={18} /></button></header>
    <div className="au-db">
      <Who x={x} lg />
      <dl className="au-dl"><div><dt>Status</dt><dd>{/FAILED/.test(x.action) ? <span className="au-st bad">Failed</span> : <span className="au-st ok">Completed</span>}</dd></div>
        <div><dt>Module</dt><dd>{MOD[x.module] || x.module}</dd></div><div><dt>Date and time</dt><dd>{when(x.created_at)}</dd></div>
        <div><dt>Reference</dt><dd>{x.reference_id || <i className="au-empty">none</i>}{x.reference_id && /EVENTS|COMPETITIONS|APPROVALS|UPLOADS|JUDGING|WINNERS/.test(x.module) && (rec
          ? <Link className="a-link au-open" to={href(rec)}>Open {rec.kind === 'event' ? 'event' : 'competition'}{rec.archived ? ' (archived)' : ''}</Link> : <small className="au-gone"> · no longer available</small>)}</dd></div>
        <div><dt>Audit ID</dt><dd>#{x.audit_id}</dd></div></dl>
      {diffs.length > 0 && <section><h4>Changes</h4><ul className="au-diff">{diffs.map(([k, v]) => <li key={k}><b>{label(k)}</b>
        <span className="au-ba"><span className="au-old"><small>Before</small>{val(v.old)}</span><span className="au-new"><small>After</small>{val(v.new)}</span></span></li>)}</ul></section>}
      {(facts.length > 0 || C.submission_ids) && <section><h4>Details</h4><dl className="au-dl">{facts.map(([k, v]) => <div key={k}><dt>{label(k)}</dt><dd>{v === 'changed' ? <span className="au-st">Changed (value not recorded)</span> : val(v)}</dd></div>)}
        {C.submission_ids && <div><dt>Submissions</dt><dd className="au-ids">{C.submission_ids.slice(0, 40).map(s => <em key={s}>#{s}</em>)}{C.submission_ids.length > 40 && <small> +{C.submission_ids.length - 40} more</small>}</dd></div>}</dl></section>}
      {!diffs.length && !facts.length && !C.submission_ids && <p className="au-none sm">No further details were recorded for this activity.</p>}
      {x.changes_json && <button type="button" className="a-link au-rawb" onClick={() => setRaw(!raw)}>{raw ? 'Hide' : 'Show'} technical details</button>}
      {raw && <pre className="au-raw">{JSON.stringify(x.changes_json, null, 2)}</pre>}
    </div></aside></div>;
}
