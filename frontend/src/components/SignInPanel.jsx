import { useEffect, useRef, useState } from 'react';
import { api } from '../services/api.js';

/* Shared sign-in panel (Admin and Employee portals): EPF + password ⇄ EPF + registered email / mobile → one-time code → done.
   All checks happen in the API (/api/auth). Codes go to the contact ON THE EMPLOYEE RECORD; in the Development environment the
   API returns the code instead of sending it, and it is shown in a clearly labelled "Development mailbox — not actually sent"
   panel. When the e-mail / SMS or employee authentication service is not connected, the API answers 503 and this says so. */
const svg = (p, s = 20) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: p }} />;
const I = {
  id: s => svg('<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="9" cy="11" r="2.3"/><path d="M5.8 16.2c.6-1.6 1.8-2.4 3.2-2.4s2.6.8 3.2 2.4M14.5 10h4M14.5 13.5h3"/>', s),
  mail: s => svg('<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="m4 7.5 8 6 8-6"/>', s),
  phone: s => svg('<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/>', s),
  at: s => svg('<circle cx="12" cy="12" r="3.6"/><path d="M15.6 12v1.4a2.6 2.6 0 0 0 5.2 0V12a8.8 8.8 0 1 0-3.5 7"/>', s),
  lock: s => svg('<rect x="5" y="10.5" width="14" height="10" rx="2.2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>', s),
  eye: s => svg('<path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>', s),
  eyeOff: s => svg('<path d="M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3 3.6M6.6 7.6C4 9.4 2.5 12 2.5 12s3.5 6.5 9.5 6.5a9.5 9.5 0 0 0 4.4-1.1M9.9 10a3 3 0 0 0 4.2 4.2"/>', s),
  shield: s => svg('<path d="M12 3.5 5 6.2v5.3c0 4.3 2.9 7.6 7 9 4.1-1.4 7-4.7 7-9V6.2z"/><path d="m9 12 2.2 2.2L15.5 10"/>', s),
  back: s => svg('<path d="M15 5l-7 7 7 7"/>', s), arrow: s => svg('<path d="M5 12h14M13 6l6 6-6 6"/>', s),
  clock: s => svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', s), alert: s => svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5.5M12 16.2v.1"/>', s),
  info: s => svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8v.1"/>', s)
};
export const AUTH_ICONS = I;
const MSG = {
  password: ['Unable to sign in.', 'Please check your EPF number and password.'],
  details: ['Unable to verify the provided details.', 'Please check your EPF number and registered email address or mobile number.'],
  role: ['This account cannot use this portal.', ''],
  invalid: ['The verification code is incorrect.', 'Please try again.'],
  expired: ['Your verification code has expired.', 'Request a new code to continue.'],
  locked: ['Too many incorrect attempts.', 'Request a new code to continue.'],
  rate: ['Too many attempts.', 'Please wait a few minutes and try again.'],
  network: ['No network connection.', 'Check your connection and try again.'],
  unavailable: ['Sign-in is not available yet.', 'The sign-in service has not been connected for this site.'],
  ended: ['Your session has ended.', 'Please sign in again.']
};
const SUPPORT = 'Please contact HR or ICT for assistance';
const mmss = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const isEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
const isPhone = v => { const d = String(v || '').replace(/\D/g, ''); return d.length >= 9; };
/* coded sign-in errors from the API (employee verification, cost centre, admin access): show the API's own message;
   a first line becomes the heading (e.g. the cost centre message) */
const SERVER_CODES = ['EMPLOYEE_NOT_FOUND', 'EMPLOYEE_INACTIVE', 'EMPLOYEE_NOT_VERIFIED', 'COST_CENTER_NOT_FOUND', 'HEAD_OFFICE_NOT_CONFIGURED', 'EMPLOYEE_API_UNAVAILABLE', 'DATABASE_UNAVAILABLE', 'ADMIN_ACCESS_DENIED'];
const serverMsg = e => { const l = String(e.message || '').split('\n'); return l.length > 1 ? [l[0], l.slice(1).join('\n')] : ['Unable to sign in.', l[0]]; };
const errKey = (e, stage) => SERVER_CODES.includes(e.code) ? serverMsg(e) : !e.status ? 'network' : e.status === 503 ? 'unavailable' : e.status === 429 ? (stage === 'verify' ? 'locked' : 'rate')
  : e.status === 403 ? 'role' : stage === 'password' ? 'password' : stage === 'verify' ? (/expired/i.test(e.message) ? 'expired' : 'invalid') : 'details';

const Alert = ({ k, tone = '' }) => { const m = Array.isArray(k) ? k : MSG[k] || MSG.details;
  return <div className={'au-alert' + (tone ? ' ' + tone : '')} role="alert">{I.alert(18)}<span style={Array.isArray(k) ? { whiteSpace: 'pre-line' } : undefined}><b>{m[0]}</b>{m[1] ? (Array.isArray(k) ? '\n' : ' ') + m[1] : ''}{['rate', 'locked'].includes(k) && <> <span className="au-sup">{SUPPORT}.</span></>}</span></div>; };
const Field = ({ label, icon, children }) => <label className="au-f"><span>{label}</span><span className="au-in-w">{icon}{children}</span></label>;

/** <SignInPanel portal="admin" | "employee" title destination ended onDone(user) idleMinutes /> — sessions are a fixed 24 hours (no "keep me signed in") */
export default function SignInPanel({ portal, title, sub, destination, ended, onDone, idleMinutes = 30, headIcon, autoFocus = true }) {   // autoFocus=false: phones (no keyboard on load)
  const [view, setView] = useState('password');
  const [err, setErr] = useState(null), [notice, setNotice] = useState(ended ? 'ended' : null);
  const [epf, setEpf] = useState(''), [pw, setPw] = useState(''), [show, setShow] = useState(false), [contact, setContact] = useState('');
  const [busy, setBusy] = useState(false), [ch, setCh] = useState(null), [code, setCode] = useState(''), [bad, setBad] = useState(false);
  const [now, setNow] = useState(Date.now()), [devMode, setDevMode] = useState(false), [otp, setOtp] = useState(false);   // OTP: Authentication:EnableOtp (off for now)
  useEffect(() => { api.get('/api/auth/config').then(c => { setDevMode(c.mode === 'Development'); setOtp(c.otp === true); }, () => {}); }, []);
  useEffect(() => { if (!otp && view !== 'password') setView('password'); }, [otp, view]);
  const root = useRef(null), codeInput = useRef(null);
  useEffect(() => { root.current?.classList.remove('au-in'); void root.current?.offsetWidth; root.current?.classList.add('au-in'); }, [view]);
  useEffect(() => { if (view !== 'verify') return; const t = setInterval(() => setNow(Date.now()), 1000); setTimeout(() => codeInput.current?.focus(), 60); return () => clearInterval(t); }, [view]);

  const finish = user => { setView('done'); setTimeout(() => onDone(user), matchMedia('(prefers-reduced-motion: reduce)').matches ? 150 : 900); };
  const inFlight = useRef(false);   // blocks a double tap before the busy state has re-rendered
  const run = async (stage, fn) => { if (inFlight.current) return; inFlight.current = true; setBusy(true); setErr(null); setNotice(null);
    try { await fn(); } catch (e) { setErr(errKey(e, stage)); if (stage === 'verify') { setBad(false); requestAnimationFrame(() => setBad(true)); setCode(''); } } finally { inFlight.current = false; setBusy(false); } };
  const signIn = e => { e.preventDefault(); if (busy) return; run('password', async () => finish(await api.post('/api/auth/password', { portal, epf, password: pw }))); };
  const request = e => { e?.preventDefault(); if (busy) return; run('otp', async () => {
    const r = await api.post('/api/auth/otp/request', { portal, epf, contact });
    setCh({ id: r.challenge_id, channel: r.channel, masked: r.masked, n: r.length || 6, exp: Date.now() + r.expires_in * 1000, resendAt: Date.now() + 60000, dev: r.dev_code });
    setCode(''); setView('verify'); }); };
  const verify = () => { if (busy) return; run('verify', async () => finish(await api.post('/api/auth/otp/verify', { portal, challenge_id: ch.id, code }))); };

  const head = (t, s) => <div className="au-head">{headIcon}<h2>{t}</h2>{s && <p>{s}</p>}</div>;
  const keepRow = portal === 'admin' ? <p className="au-policy">{I.clock(16)}<span>Admin sessions last 24 hours.</span></p> : null;
  const epfField = <Field label="EPF number" icon={I.id(19)}><input name="epf" inputMode="numeric" autoComplete="username" autoCapitalize="characters" spellCheck="false" placeholder="Enter your EPF number" value={epf} required autoFocus={autoFocus} onChange={e => setEpf(e.target.value)} /></Field>;
  const btn = (label, icon, disabled, extra = {}) => <button className={'au-btn' + (busy ? ' busy' : '')} disabled={busy || disabled} aria-busy={busy} {...extra}><span>{label}</span>{icon}<i className="au-spin" aria-hidden="true" /></button>;

  let body;
  if (view === 'password') body = <form className="au-form" noValidate onSubmit={signIn}>
    {head(title, sub)}{notice && <Alert k={notice} />}<div>{err && <Alert k={err} />}</div>
    {epfField}
    <Field label="Password" icon={I.lock(19)}><input name="pw" type={show ? 'text' : 'password'} autoComplete="current-password" spellCheck="false" placeholder="Computer login password (AD)" required value={pw} onChange={e => setPw(e.target.value)} />
      <button type="button" className="au-eye" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow(!show)}>{show ? I.eyeOff(19) : I.eye(19)}</button></Field>
    {keepRow}
    {btn(busy ? 'Signing in...' : 'Sign in', I.arrow(18), !epf.trim() || !pw, { type: 'submit' })}
    {devMode && <p className="au-help" aria-label="Development mode">{I.info(15)}<span><b>Development Mode</b></span></p>}
    {otp && <p className="au-alt">Don't have a password? <button type="button" className="au-link" onClick={() => { setErr(null); setView('otp'); }}>Sign in with OTP</button></p>}
  </form>;
  else if (view === 'otp') { const ph = /^[+\d][\d\s-]*$/.test(contact.trim()) && contact.trim().length > 0;
    body = <form className="au-form" noValidate onSubmit={request}>
      <button type="button" className="au-back" onClick={() => { setErr(null); setView('password'); }}>{I.back(18)}<span>Back to password login</span></button>
      {head('Sign in with OTP', 'We\'ll send a code to your registered email address — or by SMS if you have no email on record.')}
      <div>{err && <Alert k={err} />}</div>
      {epfField}
      <Field label="Registered email or mobile number" icon={<span className="au-cic">{ph ? I.phone(19) : contact.includes('@') ? I.mail(19) : I.at(19)}</span>}>
        <input name="contact" type="text" inputMode={ph ? 'tel' : 'email'} autoComplete={ph ? 'tel' : 'email'} spellCheck="false" autoCapitalize="none" placeholder="Email or mobile number" value={contact} required onChange={e => setContact(e.target.value)} /></Field>
      {keepRow}
      {btn('Send verification code', I.arrow(18), !epf.trim() || !(isEmail(contact) || isPhone(contact)), { type: 'submit' })}
      <p className="au-help">{I.info(15)}<span>Can't access your email or phone? Please contact HR or ICT.</span></p>
    </form>; }
  else if (view === 'verify') { const sms = ch.channel === 'sms', left = ch.exp - now, wait = ch.resendAt - now;
    body = <div className="au-otp">
      <button type="button" className="au-back" aria-label="Back" onClick={() => { setErr(null); setView('otp'); }}>{I.back(18)}<span>Back</span></button>
      <div className="au-head"><span className="au-badge">{sms ? I.phone(28) : I.mail(28)}</span><h2>Enter verification code</h2><p>We sent a {ch.n}-digit code {sms ? 'by SMS to' : 'to'} <b className="au-mask">{ch.masked}</b></p></div>
      <div>{err && <Alert k={err} />}</div>
      <div className={'au-code' + (bad ? ' bad' : '')} style={{ '--n': ch.n }} onClick={() => codeInput.current.focus()}>
        <input id="au-otp" ref={codeInput} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={ch.n} aria-label={`${ch.n}-digit verification code`} aria-describedby="au-exp"
          value={code} disabled={err === 'locked'} onChange={e => { setBad(false); setCode(e.target.value.replace(/\D/g, '').slice(0, ch.n)); }}
          onKeyDown={e => { if (e.key === 'Enter' && code.length === ch.n) verify(); }} />
        {Array.from({ length: ch.n }, (_, i) => <span key={i} className={'au-slot' + (code[i] ? ' fill' : '') + (i === Math.min(code.length, ch.n - 1) ? ' on' : '')} aria-hidden="true">{code[i] || ''}</span>)}</div>
      <p className={'au-exp' + (left <= 60000 ? ' late' : '')} id="au-exp">{I.clock(15)}<span>{left > 0 ? `Code expires in ${mmss(left)}` : 'This code has expired. Request a new one.'}</span></p>
      {btn('Verify & sign in', I.shield(18), code.length !== ch.n || left <= 0 || err === 'locked', { type: 'button', onClick: verify })}
      <div className="au-row"><button type="button" className="au-link" disabled={wait > 0 || busy} onClick={() => request()}>{wait > 0 ? `Resend code in ${mmss(wait)}` : 'Resend code'}</button>
        <button type="button" className="au-link" onClick={() => { setErr(null); setView('otp'); }}>Change verification method</button></div>
      {ch.dev && <aside className="au-dev" aria-label={`Development ${sms ? 'SMS' : 'mailbox'}`}><small>Development {sms ? 'SMS' : 'mailbox'} — not actually sent</small><span>Code for {ch.masked}</span><b>{ch.dev}</b>
        <button type="button" className="au-link" onClick={() => { setCode(ch.dev); codeInput.current.focus(); }}>Use this code</button></aside>}
    </div>; }
  else body = <div className="au-done" role="status"><span className="au-tick"><svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24" /><path d="m15 27 7.5 7.5L37.5 19" /></svg></span>
    <h2>You're signed in</h2><p>Taking you to {destination}…</p></div>;
  return <div className="au-panel au-in" ref={root} data-view={view}>{body}</div>;
}
