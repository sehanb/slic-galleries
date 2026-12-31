import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { Ico } from '../components/submission/icons.jsx';
import { ageRanged, eligibleCats, fmt, NoteText, notesFor, theme, when, Workspace } from '../components/submission/Submission.jsx';
import { api } from '../services/api.js';
import '../../../css/slic.css';
import '../../../css/upload-workspace.css';
import '../../../css/submit.css';
import '../../../css/upload-workspace.mobile.css';
import '../../../css/submit.mobile.css';
import '../../../css/photo-editor.css';
import '../../../css/photo-editor.mobile.css';

/* Public Open Competition submission (static: submit.html, js/submit/submit.js, js/submit/verify.js)
   /submit/open-competition/<id>  the permanent link inside an open competition's QR code
   /submit                        open competitions accepting entries now or soon
   Journey: 1 Participant details → 2 Verification (CAPTCHA, one-time code — API /api/auth/participant/*) → 3 Upload → confirmation.
   One verified contact can enter several participants (e.g. a parent for each child): the API counts limits per contact + name,
   and age-ranged categories only accept the participant's own age group. Entries are stored as Pending; nothing is published.
   Development: the API returns the one-time code (dev_code) and this page shows it in a panel clearly marked as a development
   code — no real SMS or e-mail is sent. */
const STEPS = ['Details', 'Verify', 'Upload'];
const normMobile = v => { let d = String(v || '').replace(/\D/g, ''); if (d.startsWith('94')) d = d.slice(2); if (d.startsWith('0')) d = d.slice(1); return d.length === 9 && d[0] === '7' ? '+94' + d : ''; };
const fullTo = to => /^\+94\d{9}$/.test(to) ? to.replace(/^\+94(\d{2})(\d{3})(\d{4})$/, '+94 $1 $2 $3') : to;
const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const shield = <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6z" /><path d="m8.8 12 2.2 2.2 4.4-4.4" /></svg>;

export default function SubmitApp() {
  useEffect(() => { document.title = 'SLIC General — Open Competitions'; }, []);
  return <Routes>
    <Route path="/submit" element={<Landing />} />
    <Route path="/submit/open-competition/:id" element={<Competition />} />
    <Route path="/submit/competition/:id" element={<Forward />} />
    <Route path="/submit/event/:id" element={<Forward event />} />
    <Route path="*" element={<Navigate replace to="/submit" />} />
  </Routes>;
}
/* older links: by type */
function Forward({ event }) { const { id } = useParams(); const navigate = useNavigate();
  useEffect(() => { if (event) { location.replace('/employee/upload?event=' + encodeURIComponent(id)); return; }
    api.get('/api/submissions/info/competition/' + encodeURIComponent(id)).then(x => x.kind === 'internal' ? location.replace('/employee/entry?competition=' + encodeURIComponent(x.id)) : navigate('/submit/open-competition/' + encodeURIComponent(x.slug || id), { replace: true }), () => navigate('/submit', { replace: true })); }, [id]);   // eslint-disable-line react-hooks/exhaustive-deps
  return null; }

function Landing({ msg }) {
  const [L, setL] = useState(null);
  useEffect(() => { api.get('/api/submissions/open-competitions').then(setL, () => setL([])); }, []);
  return <div className="sx sx-solo suw-root"><main className="sx-main"><div className="sx-card">
    <Link className="sx-logo dark" to="/submit"><img src="/media/branding/slic-logo.png" alt="SLIC General" /></Link>
    <div className="sx-head"><h2>{msg ? msg[0] : 'Open competitions'}</h2><p>{msg ? msg[1] : 'Competitions currently accepting entries.'}</p></div>
    <div className="sx-list">{L === null ? null : L.length ? L.map(r => <Link key={r.id} className="sx-li" to={'/submit/open-competition/' + encodeURIComponent(r.slug || r.id)}>{r.cover ? <img src={r.cover} alt="" /> : <span><Ico n="award" s={20} /></span>}
      <span><b>{r.name}</b><small>{r.status === 'Open' ? `Open · closes ${fmt(r.submission_end_at)}` : `Opens ${fmt(r.submission_start_at)}`}</small></span><Ico n="next" s={18} /></Link>)
      : <p className="sx-mute">No competitions are accepting entries right now.</p>}</div></div></main></div>;
}

/* ---------- CompetitionShowcase (left) + SubmissionCard (right) ---------- */
function Frame({ r, progress, wide, children }) {
  const T = theme(r), img = T.img || r.cover, notes = notesFor(r, 'upload').slice(0, 2), s = r.status;
  const st = s === 'Open' ? ['open', 'Submissions open', r.submission_end_at ? 'Closes ' + when(r.submission_end_at) : ''] : s === 'Upcoming' ? ['up', 'Opening soon', 'Opens ' + when(r.submission_start_at)]
    : ['closed', 'Submissions closed', r.submission_end_at ? 'Closed ' + fmt(r.submission_end_at) : ''];
  return <div className={'sx suw-root' + (wide ? ' wide' : '')} style={{ '--acc': T.acc }}>
    <aside className="sx-show" style={img ? { '--img': `url('${img}')` } : undefined}><div className="sx-show-in">
      <Link className="sx-logo" to="/submit" aria-label="SLIC General — open competitions"><img src="/media/branding/slic-logo.png" alt="SLIC General" /></Link>
      {img && <figure className="sx-art"><img src={img} alt="" /></figure>}
      <div className="sx-ttl"><span className="sx-eye"><Ico n="award" s={14} />Open competition</span><h1>{r.name}</h1>{r.description && <p>{r.description}</p>}</div>
      <div className="sx-stat"><span className={'sx-pill s-' + st[0]}><i />{st[1]}</span>{st[2] && <span className="sx-date"><Ico n="clock" s={14} />{st[2]}</span>}</div>
      {notes.length > 0 && <ul className="sx-notes">{notes.map((n, i) => <li key={i}><Ico n={n.type === 'important' ? 'alert' : 'info'} s={15} /><div>{n.title && <b>{n.title}</b>}<NoteText text={n.text} /></div></li>)}</ul>}</div></aside>
    <main className="sx-main"><div className="sx-card">{progress != null && <ol className="sx-prog" aria-label="Progress">{STEPS.map((x, i) => <li key={x} className={i < progress ? 'done' : i === progress ? 'on' : ''} aria-current={i === progress ? 'step' : undefined}><span>{i < progress ? <Ico n="check" s={14} /> : i + 1}</span><b>{x}</b></li>)}</ol>}
      <div className="sx-body">{children}</div></div></main></div>;
}
const Screen = ({ icon, tone, title, children, actions }) => <section className={'sx-screen t-' + tone}><span className="sx-badge">{icon}</span><h2>{title}</h2><p>{children}</p>{actions && <div className="sx-acts col">{actions}</div>}</section>;

/* who must be asked what */
const needAge = r => (r.categories || []).some(c => c.age_min != null) || (r.participation?.open_aud || []).some(a => a === 'age' || a === 'children');
const forChildren = r => (r.participation?.open_aud || []).includes('children') || (ageRanged(r) && r.categories.every(c => +c.age_max && +c.age_max < 18));
const minor = (r, age) => forChildren(r) || (age !== '' && age != null && +age < 18);

function Competition() {
  const { id } = useParams();
  const [r, setR] = useState(undefined), [step, setStep] = useState(0), [p, setP] = useState({}), [err, setErr] = useState({}), [to, setTo] = useState(''), [verified, setVerified] = useState(''), [done, setDone] = useState(null), [run, setRun] = useState(0);
  const [otp, setOtp] = useState(undefined);   // Authentication:EnableOtp — participant verification needs a one-time code
  const load = () => api.get('/api/submissions/info/competition/' + encodeURIComponent(id)).then(setR, () => setR(null));
  useEffect(() => { api.get('/api/auth/config').then(c => setOtp(c.otp === true), () => setOtp(false)); }, []);
  useEffect(() => { if (otp) api.get('/api/auth/session', { portal: 'participant' }).then(x => setVerified(x.contact || ''), () => setVerified('')); }, [otp]);
  useEffect(() => { setR(undefined); setStep(0); setDone(null); load(); }, [id]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (innerWidth <= 860) scrollTo({ top: 0 }); }, [step, done]);
  if (r === undefined) return null;
  if (!r || r.status === 'Unavailable') return <Landing msg={['We could not find this competition', 'The link may be incomplete. Please check it.']} />;
  if (r.kind === 'internal') { location.replace('/employee/entry?competition=' + encodeURIComponent(r.id)); return null; }
  if (r.kind === 'event') { location.replace('/employee/upload?event=' + encodeURIComponent(r.id)); return null; }
  const compHref = r.published ? '/open-competition/' + encodeURIComponent(r.slug) : '/open-competitions/all';
  if (r.status === 'Open' && otp !== true) return otp === undefined ? null : <Frame r={r}><Screen icon={<Ico n="info" s={30} />} tone="off" title="Online entries are temporarily unavailable"
    actions={r.published && <a className="sx-btn" href={compHref}><Ico n="photos" s={18} />View the competition</a>}>Online entries for this competition are not available at the moment. Please check back later.</Screen></Frame>;

  if (r.status !== 'Open') { const notes = notesFor(r, 'upload');
    const m = r.status === 'Upcoming' ? [<Ico key="i" n="clock" s={30} />, 'up', 'Submissions open soon', <>Entries open on <b>{when(r.submission_start_at)}</b> (Sri Lanka time). Come back then to take part.</>, null]
      : r.status === 'Archived' ? [<Ico key="i" n="info" s={30} />, 'off', 'This competition is no longer available', r.message, null]
      : [<Ico key="i" n="check" s={30} />, 'closed', 'Submissions are now closed', `Entries closed on ${when(r.submission_end_at)}. Thank you to everyone who took part.`, r.published && <a className="sx-btn" href={compHref}><Ico n="photos" s={18} />View the gallery</a>];
    return <Frame r={r}><Screen icon={m[0]} tone={m[1]} title={m[2]} actions={m[4]}>{m[3]}</Screen>
      {r.status === 'Upcoming' && notes.length > 0 && <div className="sx-guide"><h3>Before you enter</h3>{notes.slice(0, 3).map((n, i) => <div key={i} className="sx-gn"><Ico n="info" s={15} /><div>{n.title && <b>{n.title}</b>}<NoteText text={n.text} /></div></div>)}</div>}</Frame>; }

  const another = () => { setDone(null); setP({ to: p.to, guardian: p.guardian }); setErr({}); setStep(0); };
  if (done) { return <Frame r={r}><section className="sx-done"><div className="sx-conf" aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ '--x': `${(i * 37) % 100}%`, '--d': `${(i % 5) * 0.12}s`, '--c': ['var(--acc)', '#EF4056', '#F6B73C', '#2FB487', '#5AA9E6'][i % 5] }} />)}</div>
      <span className="sx-tick" aria-hidden="true"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24" /><path d="m15 27 7.5 7.5L38 19" /></svg></span>
      <h2>Your entry has been submitted!</h2><p className="sx-done-c">{r.name}</p>
      <dl className="sx-sum"><div><dt>Reference</dt><dd className="mono">{done.ref}</dd></div><div><dt>{done.n === 1 ? 'Photograph' : 'Photographs'} submitted</dt><dd>{done.n}</dd></div><div><dt>Status</dt><dd><span className="sx-pend"><Ico n="clock" s={13} />Awaiting review</span></dd></div></dl>
      {done.failed > 0 && <p className="sx-alert"><Ico n="alert" s={16} /><span>{done.failed} could not be submitted — you can try them again.</span></p>}
      <p className="sx-mute">The competition team reviews every entry before anything is published.</p>
      <div className="sx-acts col">{done.more && <button type="button" className="sx-btn" onClick={() => { setDone(null); setRun(x => x + 1); setStep(2); }}><Ico n="plus" s={18} />Submit Another Entry</button>}
        <a className={'sx-btn' + (done.more ? ' ghost' : '')} href={compHref}>View Competition</a><button type="button" className="sx-link" onClick={another}>Enter another participant</button></div></section></Frame>; }

  if (step === 0) return <Details r={r} p={p} setP={setP} err={err} setErr={setErr} onNext={contact => { setTo(contact); setStep(verified && verified === contact ? 2 : 1); }} />;
  if (step === 1) return <Verify r={r} to={to} onBack={() => setStep(0)} onVerified={c => { setVerified(c); setStep(2); }} />;
  const kid = minor(r, p.age), w = { by: (p.name || '').trim(), age: p.age || '' };
  return <Frame r={r} progress={2} wide><Workspace key={run + w.by} r={r} w={w}
    allowance={() => api.get(`/api/submissions/open/${encodeURIComponent(r.id)}/allowance`, { participant_name: w.by })}
    uploadPath={`/api/submissions/open/${encodeURIComponent(r.id)}`} refPrefix="COMP" submitLabel={() => 'Submit Entry'}
    fields={() => ({ participant_name: w.by, age: p.age || '', participant_details: JSON.stringify({ guardian: (p.guardian || '').trim() || undefined, consent: true }) })}
    consents={[['pub', 'I consent to this entry being published in the SLIC General gallery if it is selected.'], ['own', 'This is the participant’s own original work.'], ...(kid ? [['guardian', `I am the parent or guardian of ${w.by} and I give consent for this entry.`]] : [])]}
    summary={<><div className="suw-who-h"><Ico n="check" s={15} /><b>Participant verified</b></div><div className="suw-f suw-who-name"><span>Full name</span><b>{w.by}</b><small><Ico n="info" s={12} /> This is the participant’s name for the competition, as it may appear with the entry.</small></div>
      <dl>{w.age && <div><dt>Age</dt><dd>{w.age} years</dd></div>}{kid && p.guardian && <div><dt>Guardian</dt><dd>{p.guardian}</dd></div>}<div><dt>Mobile</dt><dd>{fullTo(verified || to)}</dd></div></dl></>}
    onPrev={() => setStep(0)}
    onDone={async res => { const a = await api.get(`/api/submissions/open/${encodeURIComponent(r.id)}/allowance`, { participant_name: w.by }).catch(() => null);
      setDone({ ...res, more: !a || !a.max || a.left > 0 }); }} /></Frame>;
}

/* ---------- Step 1 · participant details ---------- */
function Details({ r, p, setP, err, setErr, onNext }) {
  const age = needAge(r), kid = minor(r, p.age), C = age && p.age ? eligibleCats(r, p.age) : null, child = forChildren(r);
  const check = () => { const E = {};
    if (!(p.name || '').trim()) E.name = 'Please enter the full name.';
    if (age && !(+p.age > 0)) E.age = 'Please enter the age.'; else if (age && ageRanged(r) && !eligibleCats(r, p.age).length) E.age = 'There is no category for this age.';
    if (minor(r, p.age) && !(p.guardian || '').trim()) E.guardian = 'Please enter the parent or guardian’s name.';
    if (!normMobile(p.to)) E.to = 'Enter a Sri Lankan mobile number, e.g. 77 123 4567.';
    return E; };
  const fld = (k, label, icon, input, hint) => <label className={'sx-f' + (err[k] ? ' bad' : '')}><span className="sx-l">{label}</span><span className="sx-in"><Ico n={icon} s={18} />{input}</span>
    {err[k] ? <small className="sx-e" id={'e-' + k}><Ico n="alert" s={13} />{err[k]}</small> : hint ? <small className="sx-h">{hint}</small> : null}</label>;
  const inp = (k, attrs) => <input name={k} value={p[k] || ''} {...attrs} aria-invalid={err[k] ? 'true' : undefined} aria-describedby={err[k] ? 'e-' + k : undefined}
    onChange={e => { setP({ ...p, [k]: e.target.value }); if (err[k]) { const x = { ...err }; delete x[k]; setErr(x); } }}
    onBlur={e => { if (!String(e.target.value).trim()) return; const m = check()[k]; if (m) setErr({ ...err, [k]: m }); }} />;
  return <Frame r={r} progress={0}><form className="sx-form" noValidate onSubmit={e => { e.preventDefault(); const E = check(); setErr(E); if (Object.keys(E).length) { setTimeout(() => document.querySelector('[aria-invalid=true]')?.focus()); return; } onNext(normMobile(p.to)); }}>
    <div className="sx-head"><h2>{child ? 'Who is entering?' : 'Let’s get started!'}</h2><p>{child ? 'Enter the child’s details to participate.' : 'Enter your details to participate.'}</p></div>
    {fld('name', child ? 'Child’s full name' : 'Full name', 'user', inp('name', { placeholder: `Enter ${child ? 'the child’s' : 'your'} full name`, autoComplete: child ? 'off' : 'name', required: true }))}
    {age && fld('age', child ? 'Child’s age' : 'Age', 'star', inp('age', { type: 'number', inputMode: 'numeric', min: 1, max: 120, placeholder: 'Age in years', required: true }),
      C ? (C.length ? <>Category: <b>{C.map(c => c.name).join(', ')}</b></> : <b className="err">No category for this age</b>) : 'Used to choose the correct age category')}
    {kid && fld('guardian', 'Parent or guardian’s name', 'users', inp('guardian', { autoComplete: 'name', placeholder: 'Full name', required: true }))}
    {fld('to', kid ? 'Parent or guardian’s mobile' : 'Mobile number', 'mobile', <><em className="sx-cc">+94</em>{inp('to', { type: 'tel', inputMode: 'tel', autoComplete: 'tel-national', placeholder: '7X XXX XXXX', required: true })}</>, 'We’ll send a verification code to this number.')}
    {kid && <p className="sx-tip"><Ico n="info" s={14} />A parent or guardian enters on behalf of the child and gives consent. One mobile number can be used for each of your children.</p>}
    <button type="submit" className="sx-btn">Continue<Ico n="next" s={18} /></button>
    <p className="sx-secure"><Ico n="lock" s={14} />Secure mobile verification · your details are never shown publicly</p></form></Frame>;
}

/* ---------- Step 2 · CAPTCHA + one-time code ---------- */
function Verify({ r, to, onBack, onVerified }) {
  const [cap, setCap] = useState(null), [ans, setAns] = useState(''), [ch, setCh] = useState(null), [otp, setOtp] = useState(''), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false), [state, setState] = useState(''), [, tick] = useState(0);
  const boxes = useRef([]);
  const newCap = () => api.get('/api/auth/captcha').then(setCap, () => setMsg('The security check could not be loaded. Please try again.'));
  useEffect(() => { newCap(); }, []);
  useEffect(() => { if (!ch) return; const t = setInterval(() => tick(x => x + 1), 1000); return () => clearInterval(t); }, [ch]);
  const n = ch?.length || 6, left = ch ? Math.max(0, Math.round((ch.expires - Date.now()) / 1000)) : 0, cd = ch ? Math.max(0, Math.round((ch.sentAt + 30000 - Date.now()) / 1000)) : 0;
  const expired = ch && !left && state !== 'ok';
  const send = async () => { setMsg('');
    try { const x = await api.post('/api/auth/participant/otp/request', { captcha_id: cap.captcha_id, captcha_answer: ans, contact: to });
      setCh({ id: x.challenge_id, length: x.length, masked: x.masked, dev: x.dev_code, expires: Date.now() + x.expires_in * 1000, sentAt: Date.now() }); setOtp(''); setState(''); setTimeout(() => boxes.current[0]?.focus()); }
    catch (e) { setMsg(e.message); setAns(''); newCap(); } };
  const verify = async code => { if ((code || otp).length !== n) { setMsg(`Enter all ${n} digits.`); return; }
    try { const x = await api.post('/api/auth/participant/verify', { portal: 'participant', challenge_id: ch.id, code: code || otp }); setState('ok'); setTimeout(() => onVerified(x.contact), 900); }
    catch (e) { setMsg(e.message); setOtp(''); setState('bad'); if (/new code|expired|too many/i.test(e.message)) { setCh(null); setAns(''); newCap(); } } };
  const go = async code => { if (busy) return; setBusy(true); try { if (!ch) { if (!ans.trim()) { setMsg('Please answer the security check.'); return; } await send(); } else await verify(code); } finally { setBusy(false); } };
  const fill = v => { const s = v.replace(/\D/g, '').slice(0, n); setOtp(s); if (state === 'bad') setState(''); setTimeout(() => boxes.current[Math.min(n - 1, s.length)]?.focus()); if (s.length >= n) go(s); };
  const toTxt = <><b>{fullTo(to).replace(/^(\+94 \d{2}) \d{3}/, '$1 •••')}</b> <button type="button" className="sx-link" onClick={onBack}>Change number</button></>;
  const alert = msg && <p className="sx-alert" id="vMsg" role="alert"><Ico n="alert" s={16} /><span>{msg}</span></p>;
  return <Frame r={r} progress={1}><div className="sx-ver">
    {state === 'ok' ? <section className="sx-screen t-ok sx-verified"><span className="sx-badge"><Ico n="check" s={30} /></span><h2>Verified</h2><p>Taking you to the upload step…</p></section>
      : !ch ? <><div className="sx-head c"><span className="sx-badge">{shield}</span><h2>Verify it’s you</h2><p>We’ll send a 6-digit code to<br />{toTxt}</p></div>
          <div className="sx-cap"><span className="sx-cap-ic"><Ico n="lock" s={18} /></span><label><span>Security check</span><b>{cap?.question || '…'}</b></label>
            <input name="cap" inputMode="numeric" autoComplete="off" placeholder="Answer" value={ans} aria-label={'Security check answer: ' + (cap?.question || '')} aria-invalid={msg ? 'true' : undefined} aria-describedby={msg ? 'vMsg' : undefined} autoFocus
              onChange={e => setAns(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') go(); }} /></div>
          {alert}
          <div className="sx-acts"><button type="button" className="sx-btn ghost" onClick={onBack}><Ico n="back" s={18} /><span>Back</span></button><button type="button" className={'sx-btn' + (busy ? ' busy' : '')} aria-busy={busy || undefined} onClick={() => go()}><span>Send verification code</span><i className="sx-spin" /></button></div></>
      : <><div className="sx-head c"><span className="sx-badge"><Ico n="mobile" s={30} /></span><h2>Enter verification code</h2><p>We sent a {n}-digit code to<br />{toTxt}</p></div>
          <div className={'sx-otp' + (state === 'bad' ? ' bad' : '')} role="group" aria-label={`${n}-digit verification code`}>{Array.from({ length: n }, (_, i) =>
            <input key={i} ref={el => { boxes.current[i] = el; }} inputMode="numeric" pattern="[0-9]*" maxLength={i === 0 ? n : 1} aria-label={'Digit ' + (i + 1)} autoComplete={i === 0 ? 'one-time-code' : 'off'} value={otp[i] || ''} disabled={expired} className={otp[i] ? 'fill' : ''}
              onFocus={e => e.target.select()} onPaste={e => { const v = (e.clipboardData.getData('text') || '').replace(/\D/g, ''); if (!v) return; e.preventDefault(); fill(v); }}
              onChange={e => { const v = e.target.value.replace(/\D/g, ''); if (v.length > 1) return fill((otp.slice(0, i) + v)); const s = (otp.slice(0, i) + v + otp.slice(i + 1)).slice(0, n); setOtp(s); if (state === 'bad') setState(''); if (v && boxes.current[i + 1]) boxes.current[i + 1].focus(); if (s.length === n && !s.includes(' ')) go(s); }}
              onKeyDown={e => { if (e.key === 'Backspace' && !otp[i] && i > 0) { boxes.current[i - 1].focus(); setOtp(otp.slice(0, i - 1)); e.preventDefault(); } else if (e.key === 'ArrowLeft' && i > 0) boxes.current[i - 1].focus(); else if (e.key === 'ArrowRight' && boxes.current[i + 1]) boxes.current[i + 1].focus(); else if (e.key === 'Enter') go(); }} />)}</div>
          <div className="sx-timers"><span className={'sx-exp' + (expired ? ' late' : '')}><Ico n="clock" s={14} />{expired ? 'This code has expired' : <>Code expires in <b>{mmss(left)}</b></>}</span>
            <span>{cd ? <>Resend in <b>{cd}</b>s</> : <button type="button" className="sx-link" onClick={() => { setCh(null); setAns(''); setMsg(''); newCap(); }}>Resend code</button>}</span></div>
          {ch.dev && !expired && <div className="sx-dev" role="note"><small>Development code — no real SMS is sent</small><span>Your code is <b>{ch.dev}</b></span><button type="button" className="sx-link" onClick={() => fill(ch.dev)}>Use this code</button></div>}
          {alert}
          <div className="sx-acts"><button type="button" className="sx-btn ghost" onClick={onBack}><Ico n="back" s={18} /><span>Back</span></button><button type="button" className={'sx-btn' + (busy ? ' busy' : '')} disabled={expired} onClick={() => go()}><Ico n="check" s={18} /><span>Verify &amp; Continue</span><i className="sx-spin" /></button></div></>}
  </div></Frame>;
}
