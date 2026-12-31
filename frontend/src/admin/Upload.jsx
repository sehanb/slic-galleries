import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { confirmRestore, enhanceAll, restore, settings } from '../components/photo-editor/engine.js';
import PhotoEditor, { PeToolbar, PhotoCard } from '../components/photo-editor/PhotoEditor.jsx';
import { makeItem, preview, releaseItem, sendItem, STATE, UPLOAD } from '../components/photo-editor/uploads.js';
import { api } from '../services/api.js';
import { activeCats, ensure, subStatus, useDirectory } from './ConfigForm.jsx';
import { loadRecord } from './model.js';
import { fmt, href, reloadRecords, useRecords } from './store.js';
import { Dd, Empty, Head, Ic, Thumb, useUi } from './ui.jsx';

/* Upload Media (static admin: admin-upload.js) — administrative uploads to any event / open / internal competition
   (/admin/upload, or /admin/upload?to=<kind>:<id> from a workspace). Left: destination, submission information, allowance;
   right: photographs (drop zone, toolbar, cards, the shared photo editor); bottom bar: summary + Upload.
   Each accepted photograph is produced on this device (optimisation + enhancement) and sent on its own with progress
   (POST /api/admin-uploads/{kind}/{id}); limits, folders and approval are enforced by the API. Nothing is published. */
const HEAD_OFFICE = 'BR001';   // the default branch of an administrative upload
const TYPES = [['event', 'Event', 'events'], ['open', 'Open competition', 'competitions'], ['internal', 'Internal competition', 'user']];
const TWORD = { event: 'Event', open: 'Open Competition', internal: 'Internal Competition' };
const ST_CLS = { Open: 'open', Upcoming: 'soon', Closed: 'closed' };
const StChip = ({ st }) => <span className={'a-u-st s-' + (ST_CLS[st] || 'closed')}>{st === 'Open' ? 'Submissions open' : st === 'Upcoming' ? 'Opens soon' : 'Submissions closed'}</span>;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const typeOf = r => r.kind === 'event' ? 'event' : r.ctype;

export default function Upload() {
  const { user, can } = useAuth(); const { toast, confirm } = useUi(); const [list] = useRecords(); const dir = useDirectory(); const [q] = useSearchParams();
  const [k0, id0] = (q.get('to') || '').split(/:(.+)/);
  const [type, setType] = useState(k0 === 'event' ? 'event' : ''), [recKey, setRecKey] = useState(k0 && id0 ? k0 + ':' + id0 : ''), [rec, setRec] = useState(null);
  const [S, setS0] = useState({ branch: HEAD_OFFICE, dept: '', by: '', mobile: '', email: '', cat: '', desc: '', why: '' }); const setS = o => setS0(s => ({ ...s, ...o }));
  const files = useRef([]), [, bump0] = useState(0), bump = () => bump0(n => n + 1);
  const [approve, setApprove] = useState(false), [override, setOverride] = useState(false), [running, setRunning] = useState(false), [pick, setPick] = useState(false), [pq, setPq] = useState('');
  const [enh, setEnh] = useState(null), [last, setLast] = useState(null), [allow, setAllow] = useState(null), [editor, setEditor] = useState(null), [dlg, setDlg] = useState(null), [over, setOver] = useState(false);
  const stop = useRef({ enh: false, cancel: false }), queue = useRef(Promise.resolve());
  useEffect(() => () => files.current.forEach(releaseItem), []);

  const all = useMemo(() => (list || []).filter(r => !r.archived), [list]);
  const sum = all.find(r => r.kind + ':' + r.id === recKey);
  const curType = type || (sum ? typeOf(sum) : 'event');
  useEffect(() => { if (!type && sum) setType(typeOf(sum)); }, [sum]);   // eslint-disable-line react-hooks/exhaustive-deps
  const recs = all.filter(r => typeOf(r) === curType).sort((a, b) => ['Open', 'Upcoming', 'Closed'].indexOf(a.subStatus) - ['Open', 'Upcoming', 'Closed'].indexOf(b.subStatus) || String(b.date).localeCompare(String(a.date)));
  // the full record (categories, limits, enhancement rules)
  useEffect(() => { setRec(null); if (!recKey) return; const [k, id] = recKey.split(/:(.+)/); let on = true;
    loadRecord(k, id).then(r => { if (!on) return; ensure(r); setRec(r); const C = activeCats(r); if (r.uploads.mode === 'category' && C.length === 1) setS({ cat: C[0].id }); }, e => toast(e.message, 'bad'));
    return () => { on = false; }; }, [recKey]);   // eslint-disable-line react-hooks/exhaustive-deps

  const open = curType === 'open', kindPath = rec ? (rec.kind === 'event' ? 'event' : rec.ctype) : '';
  const PC = settings(rec);
  const C = rec ? activeCats(rec) : [], catName = id => C.find(c => c.id === id)?.name || '';
  const F = files.current, ready = F.filter(f => f.state === 'ready');
  // administrative uploads are made on behalf of a branch / department — no employee is selected and the administrator's own
  // employee record is never used (the API records the administrator as uploaded_by)
  const B = dir?.branches.find(b => b.branch_id === S.branch), D = dir?.departments.find(d => String(d.department_id) === String(S.dept));
  const scopeU = rec?.uploads.scope, needDept = !open && scopeU === 'department', needBranch = !open && !needDept;
  const isAdmin = user.roles.includes('admin'), canApprove = rec && can(rec.kind === 'competition' ? 'judge' : 'review');
  const noun = (n, cap) => { const w = curType === 'event' ? 'photograph' : 'entry', s = n === 1 ? w : w === 'entry' ? 'entries' : w + 's'; return cap ? s[0].toUpperCase() + s.slice(1) : s; };
  const limited = rec && (rec.uploads.mode === 'category' || +rec.part.max > 0);

  // the remaining allowance of the attributed submitter (the API counts pending + approved)
  const allowQ = !rec ? '' : open ? (S.by.trim() && (S.mobile || S.email) ? `participant_name=${encodeURIComponent(S.by)}&mobile_no=${encodeURIComponent(S.mobile)}&email=${encodeURIComponent(S.email)}` : '') : (S.branch || S.dept ? `branch_id=${encodeURIComponent(S.branch)}${S.dept ? '&department_id=' + S.dept : ''}` : '');
  useEffect(() => { setAllow(null); if (!rec || !allowQ) return; let on = true; const t = setTimeout(() =>
      api.get(`/api/admin-uploads/${kindPath}/${encodeURIComponent(rec.id)}/allowance?${allowQ}`).then(a => on && setAllow(a), () => on && setAllow(null)), 250);
    return () => { on = false; clearTimeout(t); }; }, [rec, allowQ, last]);   // eslint-disable-line react-hooks/exhaustive-deps
  const left = (cat) => { if (!allow) return null; if (rec.uploads.mode === 'category') { const c = allow.categories.find(x => x.id === cat); return c ? { used: c.used, max: c.max, left: Math.max(0, c.max - c.used) } : null; }
    return allow.max ? { used: allow.used, max: allow.max, left: allow.left } : null; };
  const overs = !rec || !allow ? [] : rec.uploads.mode === 'category' ? C.map(c => ({ c, n: ready.filter(f => (f.meta.cat || S.cat) === c.id).length, k: left(c.id) })).filter(x => x.k && x.n > x.k.left)
    : (() => { const k = left(); return k && ready.length > k.left ? [{ n: ready.length, k }] : []; })();

  const issues = (() => { const out = []; if (!rec) return ['Select an event or competition to continue.'];
    if (!ready.length) out.push(F.length ? 'Add at least one valid photograph.' : 'Add photographs.');
    if (open && !S.by.trim()) out.push('Enter the participant name.');
    if (open && limited && !S.mobile.trim() && !S.email.trim()) out.push('Enter the participant e-mail or phone.');
    if (needBranch && !S.branch) out.push('Choose the branch.');
    if (needDept && !S.dept) out.push('Choose the department.');
    if (rec.uploads.mode === 'category' && ready.some(f => !(f.meta.cat || S.cat))) out.push('Choose an upload category.');
    if (overs.length && !(override && isAdmin && S.why.trim())) out.push(`Over the upload limit: ${overs.map(o => `${o.c ? o.c.name + ': ' : ''}${o.k.left} more allowed, ${o.n} selected`).join('; ')}.`);
    if (override && !S.why.trim()) out.push('Give a reason for overriding the upload limit.');
    return out; })();

  /* ---------- add files ---------- */
  const enhance = async (L, auto = true) => { if (!L.length) return; stop.current.enh = false;
    await enhanceAll(L, { auto, cancelled: () => stop.current.enh, onProgress: (i, n) => { setEnh(n ? [i, n, auto ? 'Enhancing photographs' : 'Preparing photographs'] : null); bump(); } }); setEnh(null); bump(); };
  const add = L0 => { if (running) return; const L = [...L0]; if (!L.length) return; setLast(null);
    const fresh = L.map(makeItem); files.current = [...files.current, ...fresh]; bump();
    fresh.filter(f => f.state === 'reading').forEach(f => { queue.current = queue.current.then(() => preview(f)).then(bump); });
    queue.current = queue.current.then(() => PC.enabled ? enhance(fresh.filter(f => f.state === 'ready'), PC.auto) : 0); };
  const remove = L => { L.forEach(releaseItem); files.current = files.current.filter(f => !L.includes(f)); bump(); };
  const clearAll = async () => { if (running) return; const L = F.filter(f => f.state !== 'done');
    if (L.length && !(await confirm(`Remove ${plural(L.length, 'selected file')}?`, <p>Nothing has been uploaded for these files. The submission details you entered are kept.</p>, 'Remove'))) return; remove(L); };

  /* ---------- upload: one photograph at a time (progress, cancel, retry) ---------- */
  const run = async () => { if (running || issues.length) return; setRunning(true); stop.current.cancel = false; setLast(null);
    const batch = ready.slice(); let n = 0; batch.forEach(f => { f.run = true; });
    for (const f of batch) { if (stop.current.cancel) { f.state = 'cancelled'; continue; }
      f.state = 'sending'; f.pct = 0; bump();
      try { await sendItem(`/api/admin-uploads/${kindPath}/${encodeURIComponent(rec.id)}`, f, PC, { purpose: open ? 'artwork' : 'photo', caption: f.meta.title || S.desc, category_id: f.meta.cat || S.cat || null,
          form: open ? { participant_name: f.meta.by || S.by, mobile_no: S.mobile, email: S.email, approve: approve ? 'true' : '', override_reason: override ? S.why : '' }
            : { branch_id: S.branch, department_id: S.dept, approve: approve ? 'true' : '', override_reason: override ? S.why : '' } }, p => { f.pct = p; bump(); });
        f.state = 'done'; f.err = ''; n++; }
      catch (e) { Object.assign(f, { state: 'failed', err: e.message }); }
      bump(); }
    const failed = batch.filter(f => f.state === 'failed').length;
    batch.forEach(f => { delete f.run; }); remove(files.current.filter(f => f.state === 'done'));
    setRunning(false); setLast({ kind: rec.kind, id: rec.id, ctype: rec.ctype, n, failed, approved: approve }); reloadRecords();
    if (n > 0 && !failed) setApprove(false);
    toast(`${n} ${noun(n)} uploaded.${failed ? ` ${failed} failed — use Retry.` : ''}${stop.current.cancel ? ' Remaining uploads cancelled.' : ''}`, failed || stop.current.cancel ? 'warn' : 'ok'); };

  if (!can('upload')) return <><Head title="Upload Media" icon="upload" /><Empty>Your role does not include uploading media. Please ask an Event or Competition Manager.</Empty></>;
  const st = rec ? subStatus(rec) : null;
  const chooseType = t => { if (t === curType || running) return; setType(t); setApprove(false); setRecKey(''); setPick(true); setS({ cat: '', by: '', mobile: '', email: '' }); files.current.forEach(f => { delete f.meta.cat; }); bump(); };
  const chooseRec = v => { setRecKey(v); setPick(false); setApprove(false); setS({ cat: '' }); setOverride(false); files.current.forEach(f => { delete f.meta.cat; }); };
  const field = (text, req, inner, cls = '') => <div className={'a-u-f ' + cls}><span className="a-u-lb">{text}{req && <> <i className="req">*</i></>}</span>{inner}</div>;
  const on = !!rec && !running;

  /* ---------- left column ---------- */
  const dest = <section className="a-cfs a-u-sec a-u-dest"><header><span className="a-cfs-ic"><Ic n="upload" s={16} /></span><h3>Upload Destination</h3></header>
    <div className="a-u-types" role="radiogroup" aria-label="Destination type">{TYPES.map(([k, n, i]) => <button key={k} type="button" role="radio" aria-checked={curType === k} className={curType === k ? 'on' : ''} disabled={running} onClick={() => chooseType(k)}><Ic n={i} s={16} /><span>{n}</span></button>)}</div>
    <div className="a-u-f"><span className="a-u-lb" id="aUpSelL">Select {TWORD[curType]} <i className="req">*</i></span>
      <div className={'a-u-pick' + (pick ? ' open' : '')}>
        <button type="button" className={'a-u-pickb' + (sum ? ' set' : '')} aria-haspopup="listbox" aria-expanded={pick} aria-labelledby="aUpSelL" disabled={running} onClick={() => setPick(!pick)}>
          {sum ? <><Thumb src={sum.cover} cls="a-u-cov lg" /><span className="a-u-di"><b>{sum.name}</b><small>{fmt(sum.date)}{sum.sub.close ? ' · closes ' + fmt(sum.sub.close) : ''}</small><StChip st={sum.subStatus} /></span><span className="a-u-chg"><Ic n="edit" s={13} />Change</span></>
            : <><span className="a-u-cov empty"><Ic n="search" s={18} /></span><span className="a-u-di"><b className="plh">Search and select {curType === 'event' ? 'an event' : 'a competition'}</b><small>{recs.length} available</small></span><Ic n="down" s={18} /></>}</button>
        {pick && <><div className="a-u-popbg" onClick={() => setPick(false)} /><div className="a-u-pop" role="dialog" aria-label={'Select ' + TWORD[curType]}><div className="a-u-poph"><b>Select {TWORD[curType]}</b><button type="button" className="a-ibtn" aria-label="Close" onClick={() => setPick(false)}><Ic n="x" s={16} /></button></div>
          <label className="a-search"><Ic n="search" s={15} /><input type="search" autoFocus value={pq} placeholder={`Search ${curType === 'event' ? 'events' : 'competitions'}`} aria-label="Search"
            onChange={e => setPq(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setPick(false); if (e.key === 'Enter') { e.preventDefault(); const x = recs.find(r => r.name.toLowerCase().includes(pq.toLowerCase())); x && chooseRec(x.kind + ':' + x.id); } }} /></label>
          <ul className="a-u-dl" role="listbox">{recs.filter(r => !pq || r.name.toLowerCase().includes(pq.toLowerCase())).map(x => <li key={x.id}><button type="button" className={recKey === x.kind + ':' + x.id ? 'on' : ''} aria-current={recKey === x.kind + ':' + x.id} onClick={() => chooseRec(x.kind + ':' + x.id)}>
            <Thumb src={x.cover} cls="a-u-cov" /><span className="a-u-di"><b>{x.name}</b><small>{x.kind === 'event' ? fmt(x.date) : x.sub.close ? 'Closes ' + fmt(x.sub.close) : fmt(x.date)}</small></span><StChip st={x.subStatus} /></button></li>)}
            {!recs.length && <li className="a-u-none">No {curType === 'event' ? 'events' : 'competitions'} to upload to.</li>}</ul></div></>}
      </div></div>
    {rec && st === 'Closed' && <p className="a-u-note warn"><Ic n="clock" s={15} /><span>Submissions closed on {fmt(rec.sub.close)}. You can still add media; it is recorded as an administrative upload after the deadline.</span></p>}</section>;

  const branchOpts = (dir?.branches || []).map(b => [b.branch_id, b.branch_name]);   // API order: Head Office first, then A–Z
  const deptOpts = (dir?.departments || []).map(d => [String(d.department_id), d.department_name]);
  const branchF = field((scopeU === 'branch' ? 'On behalf of · ' : '') + 'Branch', needBranch, <Dd k="branch" icon="events" allLabel={needBranch ? 'Choose a branch' : 'Optional'} opts={branchOpts} value={S.branch} onChange={v => setS({ branch: v })} />);
  const deptF = field((scopeU === 'department' ? 'On behalf of · ' : '') + 'Department', needDept, <Dd k="dept" icon="list" allLabel={needDept ? 'Choose a department' : 'Optional'} opts={deptOpts} value={S.dept} onChange={v => setS({ dept: v })} />);
  const info = <section className="a-cfs t-corp a-u-sec"><header><span className="a-cfs-ic"><Ic n="user" s={15} /></span><h3>Submission Information</h3></header>
    {!rec && <p className="a-u-note"><Ic n="info" s={15} /><span>Select an event or competition to continue.</span></p>}
    <fieldset disabled={!on} className="a-u-form" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      {open ? <>{field('Participant', true, <input className="a-u-in" value={S.by} placeholder="Participant’s full name" autoComplete="off" onChange={e => setS({ by: e.target.value })} />)}
          {field('Participant phone', limited && !S.email, <input className="a-u-in" value={S.mobile} placeholder={limited ? 'Phone or e-mail is used for entry limits' : 'Optional'} inputMode="tel" autoComplete="off" onChange={e => setS({ mobile: e.target.value })} />)}
          {field('Participant e-mail', limited && !S.mobile, <input className="a-u-in" value={S.email} placeholder="Optional" inputMode="email" autoComplete="off" onChange={e => setS({ email: e.target.value })} />)}</>
        : needDept ? <>{deptF}{branchF}</> : <>{branchF}{deptF}</>}
      {rec && C.length > 0 && <div className="a-u-f wide"><span className="a-u-lb">{rec.uploads.mode === 'category' ? 'Upload category' : 'Category'}{rec.uploads.mode === 'category' && <> <i className="req">*</i></>}</span>
        <div className="a-u-cats" role="radiogroup" aria-label="Upload category">{C.map(x => { const k = rec.uploads.mode === 'category' ? left(x.id) : null;
          return <button key={x.id} type="button" role="radio" aria-checked={S.cat === x.id} className={(S.cat === x.id ? 'on' : '') + (k && !k.left ? ' full' : '')} onClick={() => setS({ cat: S.cat === x.id && rec.uploads.mode !== 'category' ? '' : x.id })}>
            <b>{x.name}</b><small>{k ? `${k.used} of ${k.max} used` : rec.uploads.mode === 'category' ? `Up to ${+x.max || 1}` : 'Optional'}</small></button>; })}</div></div>}
      {field('Description or caption', false, <textarea className="a-u-in" rows={2} maxLength={200} value={S.desc} placeholder="Optional — applies to all selected photographs" onChange={e => setS({ desc: e.target.value })} />, 'wide')}
    </fieldset></section>;

  const meter = (used, max) => <span className="a-u-meter" role="img" aria-label={`${used} of ${max} used`}><i style={{ width: Math.min(100, Math.round(used / Math.max(1, max) * 100)) + '%' }} /></span>;
  const unitName = open ? S.by : scopeU === 'department' ? D?.department_name || '' : B ? B.branch_name + ' Branch' : '';
  // compact allowance summary at the top of the photographs panel: on behalf of · submitted · remaining (teal) · slim meter
  const lim = rec && (() => {
    const note = (icon, text) => <div className="a-u-al note"><Ic n={icon} s={15} /><span>{text}</span></div>;
    if (rec.uploads.mode === 'category' && !S.cat) return note('info', 'Choose a category to see the remaining allowance.');
    if (!limited) return note('check', `No upload limit for this ${rec.kind === 'event' ? 'event' : 'competition'}.`);
    if (!allow) return note('info', `Choose the ${open ? 'participant (name and phone or e-mail)' : scopeU === 'department' ? 'department' : 'branch'} to see the remaining allowance.`);
    const k = left(S.cat), sel = ready.filter(f => !f.meta.cat || f.meta.cat === S.cat).length; if (!k) return null;
    return <div className={'a-u-al' + (k.left < sel ? ' over' : '')} aria-label="Upload allowance">
      <span className="a-u-al-u"><small>Upload allowance{S.cat ? ' · ' + catName(S.cat) : ''}</small><b>{unitName}</b></span>
      <span className="a-u-al-s"><small>Submitted</small><b>{k.used} of {k.max}</b></span>
      <span className="a-u-al-r"><b>{k.left}</b><small>remaining</small></span>
      {meter(k.used + Math.min(sel, k.left), k.max)}
      {k.left < sel && <p><Ic n="alert" s={14} />Only {k.left} more can be added{isAdmin ? ' unless the limit is overridden' : ''}.</p>}
      {isAdmin && (overs.length > 0 || override) && <div className="a-u-al-ov"><label className="a-check"><input type="checkbox" checked={override} onChange={e => setOverride(e.target.checked)} /> Override the upload limit <small>System Administrators · recorded in the history</small></label>
        {override && field('Reason for the override', true, <input className="a-u-in" value={S.why} placeholder="e.g. Late entries agreed by HR" onChange={e => setS({ why: e.target.value })} />)}</div>}
    </div>; })();

  // approve on upload: a checkbox card in the bottom bar (always visible); the API checks the permission again
  const apprCard = canApprove && <label className={'a-u-ap' + (approve ? ' on' : '')}>
    <input type="checkbox" checked={approve} onChange={e => setApprove(e.target.checked)} />
    <span className="a-u-apbox" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="m3.5 8.4 2.9 2.9 6-6.3" /></svg></span>
    <span className="a-u-apic" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3.5 5 6.2v5.3c0 4.3 2.9 7.6 7 9 4.1-1.4 7-4.7 7-9V6.2z" /><path d="m9 12 2.2 2.2L15.5 10" /></svg></span>
    <span className="a-u-apt"><b>Approve on upload</b><small>{approve ? 'Photographs will be uploaded as approved.' : 'Photographs will be sent for approval.'}</small></span>
  </label>;

  /* ---------- right column: photographs ---------- */
  const lr = last && all.find(r => r.kind === last.kind && r.id === last.id);
  const done = last && lr && !running && <div className={'a-u-done' + (last.failed ? ' part' : '')} role="status"><span className="a-u-done-ic"><Ic n={last.failed ? 'alert' : 'check'} s={20} /></span>
    <div><b>{last.n} {noun(last.n)} uploaded successfully{last.failed ? `, ${last.failed} failed` : ''}.</b>
      <small>{last.approved ? 'Approved on upload' : 'Pending approval'}: {last.n} · Failed uploads: {last.failed}{last.failed ? ' — kept below so you can retry' : ''}</small>
      <span className="a-u-done-a"><button type="button" className="a-btn sm" onClick={() => setLast(null)}><Ic n="plus" s={15} />Upload more</button>
        <Link className="a-btn ghost sm" to={href(lr) + '?tab=' + (lr.kind === 'event' ? 'photographs' : 'entries')}>View uploaded {noun(2)}</Link>
        <Link className="a-btn ghost sm" to={href(lr)}>Go to {lr.kind === 'event' ? 'event' : 'competition'}</Link>
        {!last.approved && can(lr.kind === 'competition' ? 'judge' : 'review') && <Link className="a-btn ghost sm" to={lr.kind === 'event' ? `/admin/approvals/event/${encodeURIComponent(lr.id)}` : `/admin/competitions/${encodeURIComponent(lr.id)}?tab=entries`}>Review pending</Link>}</span></div>
    <button type="button" className="a-ibtn" aria-label="Dismiss" onClick={() => setLast(null)}><Ic n="x" s={15} /></button></div>;
  const pickInput = (capture) => <input type="file" accept={capture ? 'image/*' : UPLOAD.accept} multiple={!capture} capture={capture ? 'environment' : undefined} hidden disabled={running} onChange={e => { add(e.target.files); e.target.value = ''; }} />;
  const bad = F.filter(f => f.state === 'invalid').length;
  const openItem = f => { if (running) return; if (!(PC.manual && f.state === 'ready') || enh) return setDlg(f.id);
    const L = F.filter(x => x.state === 'ready'), sel = L.filter(x => x.peSel); setEditor({ list: sel.length > 1 && sel.includes(f) ? sel : L, index: (sel.length > 1 && sel.includes(f) ? sel : L).indexOf(f) }); };
  const photos = <section className={'a-u-r' + (F.length ? ' has' : '') + (over ? ' over' : '')} aria-label="Photographs"
      onDragOver={e => { if (running) return; e.preventDefault(); setOver(true); }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }} onDrop={e => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}>
    <header className="a-u-rh"><span className="a-cfs-ic"><Ic n="photos" s={15} /></span><h3>Your Photographs</h3>{F.length > 0 && <span className="a-u-cnt">{F.length} selected{bad ? <> · <em>{bad} invalid</em></> : null}</span>}</header>
    {done}
    {lim}
    {F.length ? <>{!running && <PeToolbar files={ready} cfg={PC} busy={enh}
        lead={<><label className="pe-add"><Ic n="plus" s={16} /><span>Add Photos</span>{pickInput(false)}</label><label className="pe-add cam"><Ic n="camera" s={16} /><span>Take Photo</span>{pickInput(true)}</label></>}
        extra={F.some(f => f.state !== 'done') && <button type="button" className="pe-chip danger" onClick={clearAll}><Ic n="trash" s={14} />Remove all</button>}
        onAll={() => enhance(ready)} onCancel={() => { stop.current.enh = true; }}
        onRestore={async () => { if (!confirmRestore(ready)) return; for (const f of ready) await restore(f); bump(); }}
        onSelect={v => { ready.forEach(f => { f.peSel = v; }); bump(); }} onRemove={() => remove(F.filter(f => f.peSel))} />}
      <div className="a-u-scroll"><div className="a-u-grid">{F.map(f => { const [stt, tone] = STATE[f.state] || ['', 'mute'], busy = running || f.state === 'sending', own = ['title', 'cat', 'by'].some(k => f.meta[k]);
        return <PhotoCard key={f.id} f={f} cfg={PC} locked={busy || !!enh} open={PC.manual && f.state === 'ready' ? 'Edit' : 'Open'} removable={!busy && f.state !== 'done'}
          status={f.state === 'ready' ? (own ? { text: 'Own details', tone: 'info' } : null) : { text: stt, tone }} progress={f.state === 'sending' ? f.pct || 0 : null}
          caption={{ show: f.state === 'ready' && !busy, value: f.meta.title, onChange: v => { if (v.trim()) f.meta.title = v; else delete f.meta.title; bump(); } }}
          note={f.err && ['invalid', 'failed'].includes(f.state) ? { text: f.err, bad: true } : null}
          actions={!busy && <>{f.state === 'ready' && <button type="button" className="a-link" onClick={() => setDlg(f.id)}><Ic n="edit" s={13} />Edit details</button>}
            {(f.state === 'failed' || f.state === 'cancelled') && <button type="button" className="a-link" onClick={() => { f.state = f.thumb ? 'ready' : 'invalid'; f.err = ''; bump(); }}><Ic n="undo" s={13} />Retry</button>}</>}
          onOpen={openItem} onSelect={(x, v) => { x.peSel = v; bump(); }} onRemove={x => remove([x])} />; })}</div></div></>
      : <div className="a-u-drop"><span className="a-u-drop-ic"><Ic n="cloud" s={34} /></span><b>Drag and drop photographs here</b>
          <span className="a-u-drop-a"><label className="a-btn"><Ic n="photos" s={16} /><span>Browse photos</span>{pickInput(false)}</label><label className="a-btn ghost a-u-cam"><Ic n="camera" s={16} /><span>Take a photo</span>{pickInput(true)}</label></span>
          <small>{UPLOAD.label} · optimised on this device before upload · at least {UPLOAD.minPx} px on the shorter side</small></div>}
  </section>;

  /* ---------- bottom bar ---------- */
  const n = ready.length, failed = F.filter(f => f.state === 'failed').length;
  const tot = F.filter(f => f.run).length, dn = F.filter(f => f.run && f.state === 'done').length, fl = F.filter(f => f.run && f.state === 'failed').length;
  const bar = <div className="a-u-bar" role="region" aria-label="Upload actions">{running
    ? <><div className="a-u-bl"><b>Uploading {Math.min(tot, dn + fl + 1)} of {tot}</b><span className="a-u-prog"><i style={{ width: Math.round((dn + fl) / Math.max(1, tot) * 100) + '%' }} /></span><small>{dn} completed · {tot - dn - fl} remaining{fl ? <> · <em>{fl} failed</em></> : null}</small></div>
      <div className="a-u-br"><button type="button" className="a-btn ghost" onClick={() => { stop.current.cancel = true; bump(); }} disabled={stop.current.cancel}>{stop.current.cancel ? 'Cancelling…' : 'Cancel remaining'}</button></div></>
    : <><div className="a-u-bl"><b>{n ? `${n} ${noun(n)} selected` : 'No photographs selected'}</b>
        <small className={!issues.length ? 'ok' : 'warn'}>{!issues.length ? <><Ic n="check" s={13} />Ready to upload to {rec.name}{bad ? ` · ${bad} invalid ${bad === 1 ? 'file is' : 'files are'} not uploaded` : ''}</> : <><Ic n="info" s={13} />{issues[0]}{issues.length > 1 && <span> +{issues.length - 1} more</span>}</>}</small></div>
      {apprCard}
      <div className="a-u-br">{failed > 0 && <button type="button" className="a-btn ghost" onClick={() => { F.forEach(f => { if (f.state === 'failed') { f.state = 'ready'; f.err = ''; } }); bump(); }}><Ic n="undo" s={15} />Retry {failed} failed</button>}
        <button type="button" className="a-btn ghost" disabled={!F.some(f => f.state !== 'done')} onClick={clearAll}>Clear</button>
        <button type="button" className="a-btn a-u-go" disabled={!!issues.length} title={issues.join(' ')} onClick={run}><Ic n={approve ? 'check' : 'upload'} s={16} />{approve ? 'Upload & Approve' : 'Upload'} {n || ''} {curType === 'event' ? (n === 1 ? 'Photo' : 'Photos') : noun(n || 2, true)}</button></div></>}</div>;

  const df = dlg && F.find(f => f.id === dlg);
  return <>
    <Head title="Upload Media" icon="upload" chip={sum && <span className="a-u-hd"><Thumb src={sum.cover} cls="a-u-hdth" /><b>{sum.name}</b><StChip st={sum.subStatus} /></span>}
      actions={sum && <Link className="a-btn ghost sm" to={href(sum)}><Ic n={sum.kind === 'event' ? 'events' : 'competitions'} s={15} /><span className="t">Open {sum.kind === 'event' ? 'event' : 'competition'}</span></Link>} />
    <div className="a-upw"><div className="a-u-l">{dest}{info}</div>{photos}</div>
    {bar}
    {editor && <PhotoEditor list={editor.list} index={editor.index} cfg={PC} onClose={() => { setEditor(null); bump(); }} />}
    {df && <Details f={df} i={F.indexOf(df)} n={F.length} C={C} open={open} S={S} onChange={bump} onGo={d => { const x = F[F.indexOf(df) + d]; setDlg(x ? x.id : null); }}
      onRemove={() => { remove([df]); setDlg(null); }} onClose={() => setDlg(null)} />}
  </>;
}

/* one photograph's own details (caption, category, attribution); an empty field uses the batch details */
function Details({ f, i, n, C, open, S, onChange, onGo, onRemove, onClose }) {
  const m = f.meta, set = (k, v) => { if (v) m[k] = v; else delete m[k]; onChange(); };
  useEffect(() => { const k = e => { if (e.key === 'Escape' && !document.querySelector('.a-u-dlg .a-dd.open')) onClose(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  const field = (text, inner) => <div className="a-u-f"><span className="a-u-lb">{text}</span>{inner}</div>;
  const own = ['title', 'cat', 'by'].some(k => m[k]);
  return <div className="a-modal-bg adm a-u-dlgbg" onClick={e => e.target === e.currentTarget && onClose()}><div className="a-modal a-u-dlg" role="dialog" aria-modal="true" aria-labelledby="auT">
    <div className="a-u-dlg-img"><img src={f.card || f.thumb} alt={m.title || f.name} /><span className="a-u-dlg-nav">{i > 0 ? <button type="button" className="a-ibtn" aria-label="Previous photograph" onClick={() => onGo(-1)}><Ic n="back" s={18} /></button> : <i />}<small>{i + 1} of {n}</small>{i < n - 1 ? <button type="button" className="a-ibtn" aria-label="Next photograph" onClick={() => onGo(1)}><Ic n="next" s={18} /></button> : <i />}</span></div>
    <div className="a-u-dlg-f"><header><h3 id="auT" title={f.name}>{f.name}</h3><button type="button" className="a-ibtn" aria-label="Close" onClick={onClose}><Ic n="x" s={18} /></button></header>
      <small className="a-u-dlg-m">{f.w}×{f.h} px · leave a field empty to use the batch details</small>
      <div className="a-u-form one">
        {field('Photograph caption', <input className="a-u-in" autoFocus value={m.title || ''} placeholder={S.desc || 'Optional'} maxLength={200} onChange={e => set('title', e.target.value)} />)}
        {C.length > 0 && field('Category', <Dd k="cat" icon="award" allLabel={'Same as batch' + (S.cat ? ` (${C.find(c => c.id === S.cat)?.name || ''})` : '')} opts={C.map(x => [x.id, x.name])} value={m.cat || ''} onChange={v => set('cat', v)} />)}
        {open ? field('Participant', <input className="a-u-in" value={m.by || ''} placeholder={S.by || 'Same as batch'} onChange={e => set('by', e.target.value)} />) : null}
      </div>
      <footer>{own ? <button type="button" className="a-link" onClick={() => { f.meta = {}; onChange(); }}>Use batch details</button> : <span />}<span><button type="button" className="a-btn ghost" onClick={onRemove}><Ic n="trash" s={15} />Remove</button><button type="button" className="a-btn" onClick={onClose}>Done</button></span></footer></div></div></div>;
}

