import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import SignInPanel from '../components/SignInPanel.jsx';
import { Ico } from '../components/submission/icons.jsx';
import { fmt, Header, Workspace } from '../components/submission/Submission.jsx';
import { DoneBanner, Submitted } from './Submitted.jsx';
import { AuthProvider, useAuth } from '../context/AuthContext.jsx';
import { api } from '../services/api.js';
import '../../../css/slic.css';
import '../../../css/upload-workspace.css';
import '../../../css/portal.css';
import '../../../css/upload-workspace.mobile.css';
import '../../../css/portal.mobile.css';
import '../../../css/auth.css';
import '../../../css/auth-employee.css';
import '../../../css/auth-employee.mobile.css';
import '../../../css/photo-editor.css';
import '../../../css/photo-editor.mobile.css';

/* Employee Uploads portal (static: portal.html, js/portal.js, js/portal-login.js, js/portal.mobile.js) —
   /employee (dashboard) · /employee/events · /employee/upload[?event=<id>] · /employee/entry[?competition=<id>] ·
   /employee/history[?status=…] · /employee/login?next=…  Event QR codes open /employee/upload?event=<id>, internal-competition
   QR codes /employee/entry?competition=<id>; the destination is kept through sign-in. Open competitions use /submit.
   Data: GET /api/submissions/available (events / internal competitions this employee may see, with window + allowance),
   GET /api/submissions/mine, GET /api/submissions/info/{kind}/{id}; uploads POST /api/submissions/{kind}/{id}. */
/* The portal is about uploading: no approval statuses, review progress or rejection reasons are shown to employees. */
/* One upload experience: events and internal competitions together ("activities"), told apart by a type tag. */
const NAV = [['Dashboard', ''], ['Available uploads', 'uploads'], ['Upload Photos', 'upload']];
const TYPE = { event: ['Event', 'events', 'ev'], internal: ['Competition', 'trophy', 'cp'] };
export const TypeTag = ({ kind, sm }) => { const [l, i, c] = TYPE[kind] || TYPE.event; return <span className={'ep-type t-' + c + (sm ? ' sm' : '')}><Ico n={i} s={sm ? 11 : 13} />{l}</span>; };
const days = v => Math.ceil((new Date(String(v).slice(0, 10) + 'T23:59:59') - Date.now()) / 864e5);
const soonOf = r => r.status === 'Open' && r.submission_end_at && days(r.submission_end_at) <= 3;
/** open with allowance left → by closing date; then upcoming; then completed allowances; then closed */
const rank = r => r.status === 'Open' ? (r.allowance && r.allowance.max > 0 && !r.allowance.left ? 2 : r.allowance?.unavailable ? 3 : 0) : r.status === 'Upcoming' ? 1 : 4;
const byActivity = (a, b) => rank(a) - rank(b) || (a.status === 'Upcoming' ? byOpen(a, b) : byClose(a, b));
const keyOf = r => r.kind + ':' + r.id;
/* the employee guide always opens in a new tab (relative URL), so the upload in progress — selected photographs, edits,
   captions, the chosen activity — is never interrupted */
const GUIDE = '/employee-guide';
const initials = n => String(n || '').split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase();
const thumb = u => u ? u.replace(/(\.[a-z0-9]+)$/i, '-t$1') : u;
const Img = ({ src, ...p }) => <img src={thumb(src)} onError={e => { if (e.currentTarget.src.includes('-t.')) e.currentTarget.src = src; }} alt="" loading="lazy" decoding="async" {...p} />;
const hrefOf = r => r.kind === 'event' ? `/employee/upload?event=${encodeURIComponent(r.id)}` : `/employee/upload?competition=${encodeURIComponent(r.id)}`;
const publicHref = r => r.kind === 'event' ? '/event/' + encodeURIComponent(r.slug) : '/internal-competition/' + encodeURIComponent(r.slug);
const byClose = (a, b) => (a.submission_end_at || '').localeCompare(b.submission_end_at || ''), byOpen = (a, b) => (a.submission_start_at || '').localeCompare(b.submission_start_at || ''), byRecent = (a, b) => (b.submission_end_at || '').localeCompare(a.submission_end_at || '');

export default function PortalApp() {
  useEffect(() => { document.getElementById('app')?.classList.add('ep-app'); return () => document.getElementById('app')?.classList.remove('ep-app'); }, []);
  return <AuthProvider portal="employee"><Gate2 /></AuthProvider>;
}

/* the employee's profile + what they may upload to (one request, refreshed after each submission) */
function useData(user) {
  const [d, setD] = useState(null);
  const load = useCallback(() => user ? Promise.all([api.get('/api/submissions/available'), api.get('/api/branches').catch(() => []), api.get('/api/departments').catch(() => [])])
    .then(([av, branches, depts]) => { const b = branches.find(x => x.branch_id === av.employee?.branch_id), dp = depts.find(x => x.department_id === av.employee?.department_id);
      setD({ me: { epf: user.epf_no, name: av.employee?.employee_name || user.name, branch: b?.branch_name || '', region: b?.region_name || '', dept: dp?.department_name || '' }, recs: av.records }); }, () => setD({ me: { name: user.name }, recs: [] })) : Promise.resolve(), [user]);
  useEffect(() => { load(); }, [load]);
  return [d, load];
}

function Gate2() {
  const { user } = useAuth(); const { pathname, search } = useLocation();
  useEffect(() => { document.title = 'SLIC General — Employee Uploads'; }, []);
  const [d, reload] = useData(user);
  if (user === undefined) return null;
  const next = new URLSearchParams(search).get('next');
  const safe = n => n && n.startsWith('/employee') && !n.startsWith('/employee/login') ? n : '/employee';
  if (pathname === '/employee/login') return user ? <Navigate replace to={safe(next)} /> : <Login next={safe(next)} />;
  if (!user) return <Navigate replace to={'/employee/login?next=' + encodeURIComponent(pathname + search)} />;
  if (!d) return null;
  return <Routes>
    <Route path="/employee" element={<Dashboard d={d} />} />
    <Route path="/employee/dashboard" element={<Navigate replace to="/employee" />} />
    <Route path="/employee/uploads" element={<AvailablePage d={d} />} />
    <Route path="/employee/events" element={<Navigate replace to="/employee/uploads?type=event" />} />
    <Route path="/employee/upload" element={<UploadPage d={d} reload={reload} />} />
    <Route path="/employee/entry" element={<EntryRedirect />} />
    <Route path="*" element={<Navigate replace to="/employee" />} />
  </Routes>;
}

/* ---------- shell: desktop header · phone header + bottom navigation · sheets ---------- */
function Shell({ active, d, ws, acc, back, cls = '', children }) {
  const [sheet, setSheet] = useState(null);
  useEffect(() => { document.body.classList.toggle('ep-ws', !!ws); document.body.classList.toggle('ep-home', active === '' && !ws); return () => document.body.classList.remove('ep-ws', 'ep-home'); }, [ws, active]);
  const e = d.me;
  return <>
    <header className="site-header ep-dhead"><a className="brand" href="/"><img className="logo" src="/media/branding/slic-logo.png" alt="SLIC General" /><span className="sep" /><span style={{ font: '600 20px var(--serif)', color: 'var(--navy)', whiteSpace: 'nowrap' }}>Employee <em style={{ color: 'var(--accent-ink)' }}>Uploads</em></span></a>
      <nav className="nav">{NAV.map(([n, r]) => <Link key={n} to={'/employee' + (r ? '/' + r : '')} className={r === active ? 'on' : ''} aria-current={r === active ? 'page' : undefined}>{n}</Link>)}</nav>
      <button type="button" className="ep-acct" aria-haspopup="dialog" aria-label={'Account: ' + e.name} onClick={() => setSheet('profile')}>
        <span className="ep-acct-t"><b title={e.name}>{e.name}</b><small title={[e.branch, e.dept].filter(Boolean).join(' · ')}>{[e.branch, e.dept].filter(Boolean).join(' · ')}</small></span>
        <span className="avatar ep-acct-av">{initials(e.name)}</span></button></header>
    <header className="ep-mhead">{back ? <Link className="ep-mbtn" to={back} aria-label="Back"><Ico n="back" s={20} /></Link> : <span className="ep-mbtn" aria-hidden="true" />}
      <Link className="ep-mlogo" to="/employee" aria-label="SLIC General — Employee Uploads home"><img src="/media/branding/slic-logo.png" alt="SLIC General" /></Link>
      <button type="button" className="ep-mbtn ep-av" aria-label={'Account: ' + e.name} onClick={() => setSheet('profile')}>{initials(e.name)}</button></header>
    {ws ? <div className="suw-app in-portal suw-root ep-anim" style={acc ? { '--acc': acc } : undefined}>{children}</div>
      : <main className={'ep-main suw-root ep-anim' + (cls ? ' ' + cls : '')}><div className="ep-wrap">{children}</div></main>}
    {!ws && <nav className="ep-mnav ep-mnav4" aria-label="Main">
      <Link to="/employee" className={active === '' ? 'on' : ''} aria-current={active === '' ? 'page' : undefined}><span><Ico n="homepage" s={21} /></span>Home</Link>
      <Link to="/employee/uploads" className={active === 'uploads' ? 'on' : ''} aria-current={active === 'uploads' ? 'page' : undefined}><span><Ico n="list" s={21} /></span>Available</Link>
      <Link to="/employee/upload" className={'up' + (active === 'upload' ? ' on' : '')} aria-label="Upload photos"><span><Ico n="camera" s={22} /></span>Upload</Link>
      <button type="button" className={sheet === 'profile' ? 'on' : ''} aria-haspopup="dialog" onClick={() => setSheet('profile')}><span><Ico n="dots" s={21} /></span>More</button></nav>}
    {sheet === 'profile' && <Profile d={d} onClose={() => setSheet(null)} />}
  </>;
}
function Sheet({ label, cls = '', onClose, children }) {
  const [out, setOut] = useState(false); const close = () => { setOut(true); setTimeout(onClose, 160); };
  useEffect(() => { const k = e => { if (e.key === 'Escape') close(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); });
  return createPortal(<div className={'ep-sheet-bg suw-root' + (out ? ' out' : '')} onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <div className={'ep-sheet ' + cls} role="dialog" aria-modal="true" aria-label={label}><i className="ep-grab" aria-hidden="true" />{children}</div></div>, document.body);
}
function Profile({ d, onClose }) {
  const { signOut } = useAuth(); const navigate = useNavigate(); const e = d.me;
  return <Sheet label="Account and more" onClose={onClose}><div className="ep-prof"><span className="ep-av lg">{initials(e.name)}</span><b>{e.name}</b>{e.epf && <small>Employee no. {e.epf}</small>}</div>
    <dl className="ep-prof-d"><div><dt>Branch</dt><dd>{e.branch || '—'}</dd></div>{e.region && <div><dt>Region</dt><dd>{e.region}</dd></div>}{e.dept && <div><dt>Department</dt><dd>{e.dept}</dd></div>}</dl>
    <a className="ep-prof-l" href={GUIDE} target="_blank" rel="noopener noreferrer"><Ico n="book" s={18} />How to upload photos<Ico n="external" s={14} /></a>
    <button type="button" className="ep-prof-l out" onClick={async () => { onClose(); await signOut(); navigate('/employee/login', { replace: true }); }}><Ico n="logout" s={18} />Log out</button></Sheet>;
}

/* ---------- activity card (events and internal competitions alike) ---------- */
const dl = r => r.status === 'Upcoming' ? 'Opens ' + fmt(r.submission_start_at) : r.status === 'Open' ? 'Closes ' + fmt(r.submission_end_at) : 'Closed ' + fmt(r.submission_end_at);
const Empty = ({ children, act }) => <div className="ep-empty"><Ico n="info" s={18} /><span>{children}</span>{act}</div>;
const nounOf = (kind, n) => kind === 'event' ? (n === 1 ? 'photograph' : 'photographs') : (n === 1 ? 'entry' : 'entries');
/* the allowance's owner, from the authenticated employee record (never from anything the browser supplies) */
const ACARD = { employee: 'Your allowance', branch: 'Branch allowance', department: 'Department allowance', region: 'Region allowance', headoffice: 'Head Office allowance' };
const ownerOf = (a, me) => a?.scope === 'branch' ? me.branch : a?.scope === 'department' ? me.dept : a?.scope === 'region' ? (me.region ? me.region + ' Region' : '') : a?.scope === 'headoffice' ? 'Head Office' : '';
const Cover = ({ r, cls = '' }) => { const [inn, setIn] = useState(false);
  return r.cover ? <Img src={r.cover} className={(inn ? 'in ' : '') + cls} onLoad={() => setIn(true)} /> : <span className={'ep-noimg ' + cls}><img src="/media/branding/slic-logo.png" alt="" /></span>; };
export function ActivityCard({ r, me }) {
  const s = r.status, a = r.allowance, href = hrefOf(r);
  const done = s === 'Open' && a && a.max > 0 && !a.left, blocked = s === 'Open' && a?.unavailable, owner = ownerOf(a, me);
  return <article className={'ep-card ep-act' + (done ? ' is-done' : '') + (r.kind === 'event' ? '' : ' is-comp')} data-item>
    <Link className="ep-cov" to={href} tabIndex={-1} aria-hidden="true"><Cover r={r} /><TypeTag kind={r.kind} />
      {s === 'Upcoming' ? <span className="ep-avail up">Opens soon</span> : soonOf(r) ? <span className="ep-avail soon">Closing soon</span> : s !== 'Open' ? <span className="ep-avail closed">Closed</span> : null}</Link>
    <div className="ep-card-b"><h3><Link to={href}>{r.name}</Link></h3>
      <p className="ep-dl"><Ico n="clock" s={14} />{dl(r)}</p>
      <div className="ep-al3">{s === 'Open' && a && a.max > 0 && !blocked ? <>
          <small>{ACARD[a.scope] || 'Your allowance'}</small>{owner && <span className="ep-al3-o">{owner}</span>}
          <span className="ep-al3-n"><b>{a.left}</b> of {a.max} {nounOf(r.kind, a.max)} remaining</span>
          <span className="suw-bar" aria-hidden="true"><i style={{ width: Math.round(Math.min(a.used, a.max) / a.max * 100) + '%' }} /></span></>
        : blocked ? <p className="ep-blocked"><Ico n="info" s={14} />{a.unavailable}</p>
        : s === 'Open' ? <small>No upload limit</small> : s === 'Upcoming' ? <small>Uploads open {fmt(r.submission_start_at)}</small> : <small>Uploads have closed</small>}</div>
      <div className="ep-act-go">{s === 'Open' ? (done ? <><span className="ep-done"><Ico n="check" s={15} />Upload allowance completed</span><Link className="suw-btn ghost ep-go" to={href}><Ico n="photos" s={15} />Manage photos</Link></>
          : blocked ? <span className="suw-btn ghost ep-go" aria-disabled="true">Upload unavailable</span>
          : <Link className="suw-btn ep-go" to={href}><Ico n="camera" s={16} />Upload Photos</Link>)
        : s === 'Closed' && r.published ? <a className="suw-btn ghost ep-go" href={publicHref(r)}><Ico n="photos" s={15} />View gallery</a>
        : <Link className="suw-btn ghost ep-go" to={href}>View details</Link>}</div></div></article>;
}

/* ---------- Home: who you are + what you can upload to ---------- */
function Dashboard({ d }) {
  const e = d.me, L = d.recs.filter(r => r.status === 'Open' || r.status === 'Upcoming').sort(byActivity);
  const hr = new Date().getHours(), greet = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
  return <Shell active="" d={d}>
    <section className="ep-hero ep-hero3" aria-label="Welcome">
      <span className="ep-hero-av" aria-hidden="true">{initials(e.name)}</span>
      <div className="ep-hero-me"><small>{greet},</small><h1 title={e.name}>{e.name}</h1>
        <p className="ep-org3"><span title="Branch"><Ico n="homepage" s={14} /><span className="ep-vh">Branch: </span>{e.branch || '—'}</span>
          {e.dept && <span title="Department"><Ico n="hier" s={14} /><span className="ep-vh">Department: </span>{e.dept}</span>}</p></div>
      <div className="ep-hero-acts"><a className="suw-btn ghost ep-hero-help" href={GUIDE} target="_blank" rel="noopener noreferrer"><Ico n="book" s={16} />How to upload photos<Ico n="external" s={13} /><span className="ep-vh"> (opens in a new tab)</span></a>
        <Link className="suw-btn ep-hero-go" to="/employee/upload"><Ico n="camera" s={17} />Upload Photos</Link></div></section>
    <section className="ep-sec"><div className="ep-sec-h"><h2>Available uploads</h2>{L.length > 0 && <Link to="/employee/uploads">View all</Link>}</div>
      {L.length ? <div className="ep-agrid">{L.map(r => <ActivityCard key={keyOf(r)} r={r} me={e} />)}</div> : <Empty>Nothing is open for uploads right now.</Empty>}</section>
  </Shell>;
}

/* ---------- Available uploads: every eligible activity, filterable by type ---------- */
function AvailablePage({ d }) {
  const [q, setQ] = useSearchParams(), hasComp = d.recs.some(r => r.kind === 'internal');
  const type = hasComp && ['event', 'internal'].includes(q.get('type')) ? q.get('type') : 'all';
  const L = d.recs.filter(r => type === 'all' || r.kind === type).sort(byActivity);
  return <Shell active="uploads" d={d}>
    <div className="ep-ph"><h1>Available uploads</h1><p>Events and competitions you can upload photographs to</p></div>
    {hasComp && <div className="ep-seg ep-tfilter" role="tablist" aria-label="Show">{[['all', 'All'], ['event', 'Events'], ['internal', 'Competitions']].map(([k, l]) =>
      <button key={k} role="tab" aria-selected={type === k} className={type === k ? 'on' : ''} onClick={() => setQ(k === 'all' ? {} : { type: k }, { replace: true })}>{l}</button>)}</div>}
    {L.length ? <div className="ep-agrid">{L.map(r => <ActivityCard key={keyOf(r)} r={r} me={d.me} />)}</div> : <Empty>Nothing to show here right now.</Empty>}
  </Shell>;
}

/* old competition links: /employee/entry?competition=<id> is the competition upload screen; without an id → the unified picker */
function EntryRedirect() {
  const [q] = useSearchParams(), id = q.get('competition');
  return <Navigate replace to={id ? '/employee/upload?competition=' + encodeURIComponent(id) : '/employee/upload'} />;
}

/* ---------- Upload Photos: one destination picker, then the shared workspace ----------
   /employee/upload?event=<id> and /employee/upload?competition=<id> (QR codes / direct links keep working) */
function UploadPage({ d, reload }) {
  const [q] = useSearchParams(); const navigate = useNavigate();
  const kind = q.get('competition') ? 'internal' : 'event', id = q.get('competition') || q.get('event');
  const [info, setInfo] = useState(null), [toast, setToast] = useState(''), [n, setN] = useState(0), [run, setRun] = useState(0), [ver, setVer] = useState(0), [rk, setRk] = useState(0);
  // a submitted photograph was edited / replaced / removed: refresh the allowance and the cards without losing a selection in progress
  const changed = msg => { setVer(v => v + 1); setRk(k => k + 1); if (msg) setToast(msg); reload(); };
  const rec = id && d.recs.find(r => r.kind === kind && r.id === id);
  useEffect(() => { setInfo(null); setToast(''); if (!id) return; let on = true;
    api.get(`/api/submissions/info/${kind === 'event' ? 'event' : 'competition'}/${encodeURIComponent(id)}`).then(x => { if (!on) return;
      if (x.kind === 'open') { location.replace('/submit/open-competition/' + encodeURIComponent(x.slug || x.id)); return; } setInfo(x); }, () => on && setInfo({ status: 'Unavailable' }));
    return () => { on = false; }; }, [id, kind]);
  useEffect(() => { const b = e => { if (n) { e.preventDefault(); e.returnValue = ''; } }; addEventListener('beforeunload', b); return () => removeEventListener('beforeunload', b); }, [n]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 5000); return () => clearTimeout(t); }, [toast]);
  const open = d.recs.filter(r => r.status === 'Open').sort(byActivity), canUp = open.filter(r => !(r.allowance && r.allowance.max > 0 && !r.allowance.left) && !r.allowance?.unavailable);
  // a single destination: go straight to it (not when arriving from a link to another one)
  useEffect(() => { if (!id && canUp.length === 1) navigate(hrefOf(canUp[0]), { replace: true }); }, [id, canUp.length]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (id && !info) return <Shell active="upload" d={d}><div /></Shell>;
  // a closed activity stays viewable (read-only) even when it is no longer listed; the photo API decides what may be seen
  if (!id || (info && !rec && !['Archived', 'Closed'].includes(info.status))) {
    return <Shell active="upload" d={d}><div className="ep-ph"><h1>Upload Photos</h1><p>Choose where your photographs should go</p></div>
      {id && <div className="ep-empty warn"><Ico n="info" s={18} /><span>That {kind === 'event' ? 'event' : 'competition'} is not available — the link may be incomplete, or it is not open to you.</span></div>}
      {open.length ? <div className="ep-pick2">{open.map(x => { const a = x.allowance, full = a && a.max > 0 && !a.left, off = a?.unavailable;   // a completed allowance stays reachable: its photographs can still be managed
          const inner = <><span className="ep-pick2-im"><Cover r={x} /><TypeTag kind={x.kind} sm /></span>
            <span className="ep-pick2-t"><b>{x.name}</b><small><Ico n="clock" s={12} />Closes {fmt(x.submission_end_at)}</small>
              <em className={off ? 'off' : ''}>{a?.unavailable ? 'Upload unavailable' : full ? 'Allowance completed · manage photos' : a && a.max ? `${a.left} of ${a.max} remaining` : 'No upload limit'}</em></span>{!off && <Ico n="next" s={16} />}</>;
          return off ? <div key={keyOf(x)} className="ep-pick2-r off" aria-disabled="true">{inner}</div> : <Link key={keyOf(x)} className="ep-pick2-r" to={hrefOf(x)} data-item>{inner}</Link>; })}</div>
        : <Empty act={<Link to="/employee/uploads">See available uploads</Link>}>Nothing is accepting photographs right now.</Empty>}</Shell>; }
  const r = info, e = d.me, others = open.filter(x => keyOf(x) !== kind + ':' + r.id);
  const sc = rec?.allowance?.scope, owner = sc === 'branch' ? (e.branch ? e.branch + ' Branch' : '') : sc === 'department' ? e.dept : sc === 'region' ? (e.region ? e.region + ' Region' : '') : sc === 'headoffice' ? 'Head Office' : '';
  const side = others.length > 0 && <div className="suw-chg"><label htmlFor="suwChg">Change destination</label><select id="suwChg" value="" onChange={ev => { const v = ev.target.value; if (!v) return; if (n && !confirm('You have photographs selected that have not been submitted. Leave this page?')) return;
      const x = others.find(o => keyOf(o) === v); navigate(hrefOf(x)); }}>
    <option value="">{r.name}</option>{others.map(x => <option key={keyOf(x)} value={keyOf(x)}>{(x.kind === 'event' ? 'Event · ' : 'Competition · ') + x.name}</option>)}</select></div>;
  const noun = k => k === 1 ? 'Photo' : 'Photos';
  return <Shell active="upload" d={d} ws back="/employee/upload">
    <Header r={r} side={side} kicker={<TypeTag kind={kind} />} meta={<a className="ep-helpbtn" href={GUIDE} target="_blank" rel="noopener noreferrer"><Ico n="book" s={15} />How to upload photos<Ico n="external" s={13} /></a>} />
    <div className="ep-as" aria-label="Uploading as"><span className="ep-as-i"><small>Uploading as</small><b title={e.name}>{e.name}</b></span>
      <span className="ep-as-i"><small>Branch</small><b>{e.branch || '—'}</b></span>{e.dept && <span className="ep-as-i"><small>Department</small><b>{e.dept}</b></span>}
      <span className="ep-as-n"><Ico n="lock" s={13} />Registered organisation · read-only</span></div>
    <main className="suw-main">{toast && <p className="sp-toast" role="status"><Ico n="check" s={16} />{toast}</p>}
      {r.status !== 'Open' ? <div className="sp-page"><p className="sp-closed"><Ico n="clock" s={16} /><span>{r.status === 'Upcoming' ? `Uploads open ${fmt(r.submission_start_at)}.` : `Uploads closed${r.submission_end_at ? ' on ' + fmt(r.submission_end_at) : ''}. You can still view the photographs already submitted.`}</span>
          {rec?.published && <a className="suw-link" href={publicHref(rec)}>View gallery</a>}</p>
          {r.status !== 'Upcoming' && <Submitted key={keyOf({ kind, id: r.id })} kind={kind} id={r.id} mode="full" editor={r.editor} onChanged={changed} owner={owner} title={r.name} tag={<TypeTag kind={kind} sm />} />}</div>
      : <Workspace key={r.id + run} r={r} w={{ by: e.name, branch: e.branch, dept: e.dept }} allowanceTop owner={{ name: e.name, branch: e.branch, dept: e.dept, region: e.region }}
          allowance={() => api.get(`/api/submissions/${kind}/${encodeURIComponent(r.id)}/allowance`)}
          uploadPath={`/api/submissions/${kind}/${encodeURIComponent(r.id)}`} onSelected={setN} submitLabel={k => k ? `Submit ${k} ${noun(k)}` : 'Submit Photos'}
          reloadKey={rk}
          sideSlot={({ cat, catName, used }) => <Submitted key={keyOf({ kind, id: r.id }) + cat} editor={r.editor} onChanged={changed} kind={kind} id={r.id} cat={cat} catName={catName} ver={ver} owner={owner} used={used} />}
          doneSlot={({ cat, catName, n: total, inline }) => inline
            ? <div className="sp-inline"><DoneBanner n={total} kind={kind} catName={catName} /><Submitted key={'i' + cat} editor={r.editor} onChanged={changed} kind={kind} id={r.id} cat={cat} catName={catName} ver={ver} mode="full" owner={owner} title="Submitted photographs" /></div>
            : <div className="sp-page"><DoneBanner n={total} kind={kind} /><Submitted editor={r.editor} onChanged={changed} kind={kind} id={r.id} ver={ver} mode="full" owner={owner} title={r.name} tag={<TypeTag kind={kind} sm />} /></div>}
          onDone={res => { setToast(`${res.n} ${nounOf(kind, res.n)} uploaded successfully.`); setVer(v => v + 1); setRun(x => x + 1); reload(); }} />}</main>
    <footer className="suw-actbar" hidden /></Shell>;
}

/* The login collage uses three published event photographs via the public media endpoint.
   Each card also works as a gradient when a photograph is unavailable. */
const loginPhotos = [
  '/media/events/family-day-2026/approved/fa-3',
  '/media/events/sports-day-2026/approved/sp-relay1',
  '/media/events/excellence-awards-2026/approved/aw-group'
];

function Login({ next }) {
  const navigate = useNavigate(); const { refresh } = useAuth();
  const [qr, setQr] = useState(null);
  useEffect(() => { document.body.classList.add('el-body'); document.title = 'Sign in — SLIC General Employee Uploads'; return () => document.body.classList.remove('el-body'); }, []);
  useEffect(() => {
    let active = true;
    setQr(null);
    const m = /^\/employee\/(upload\?event|entry\?competition|upload\?competition)=([^&]+)/.exec(next || '');
    if (m) api.get(`/api/submissions/info/${m[1].endsWith('event') ? 'event' : 'competition'}/${m[2]}`).then(x => { if (active && ['Open', 'Upcoming'].includes(x.status) && x.kind !== 'open') setQr(x); }, () => {});
    return () => { active = false; };
  }, [next]);
  const when = qr ? (qr.status === 'Open' ? 'Submissions close ' + fmt(qr.submission_end_at) : 'Submissions open ' + fmt(qr.submission_start_at)) : '';
  return <div className={'el' + (qr ? ' el-qr' : '')}>
    <section className="el-vis">
      <span className="el-chip"><img src="/media/branding/slic-logo.png" alt="SLIC General" /></span>
      <div className="el-gallery" aria-hidden="true">{loginPhotos.map((src, index) => <div className="el-photo" key={src}>
        <img src={src + '-t.jpg'} srcSet={`${src}-t.jpg 420w, ${src}.jpg 1100w`}
          sizes={index === 0 ? '(max-width: 760px) 45vw, 30vw' : '(max-width: 760px) 25vw, 19vw'}
          alt="" decoding="async" onError={e => { e.currentTarget.hidden = true; }} />
      </div>)}</div>
      <div className="el-copy"><h1>Share Your Moments.<br /><em>Celebrate Together.</em></h1>
        <p>Capture memories, share your experiences and celebrate the moments that bring us together.</p></div>
    </section>
    <main className="el-side"><div className="el-card">
      <img className="el-logo" src="/media/branding/slic-logo.png" alt="SLIC General" />
      {qr && <div className="el-pre">{qr.cover && <Img src={qr.cover} />}<span><small>{qr.kind === 'event' ? 'Event' : 'Internal competition'}</small><b>{qr.name}</b><em>{when}</em><i>Sign in to participate</i></span></div>}
      <div className="au-panel"><SignInPanel portal="employee" allowRemember title="Employee Uploads" sub={qr ? 'Sign in to participate.' : ''} destination={qr ? qr.name : 'Employee Uploads'}
        onDone={async () => { await refresh(); navigate(next, { replace: true }); }} /></div>
      <a className="el-help" href={GUIDE} target="_blank" rel="noopener noreferrer"><Ico n="book" s={15} />New here? How to upload photos<Ico n="external" s={13} /></a>
    </div></main></div>;
}
