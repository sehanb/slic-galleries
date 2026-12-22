/* SLIC General Galleries — shared sign-in UI
   PasswordForm (default: EPF + password) ⇄ OtpRequestForm (EPF + registered email or mobile) → CodeVerification → success.
   Only one form is shown at a time; switching swaps the panel in place (no reload). The code goes to the employee's
   REGISTERED channel — email first, SMS when there is no email (or the email bounced) — never to a typed address.
   Each portal wraps the panel in its own design: admin → js/admin/admin-login.js, employee → js/portal-login.js.
   Shared look: css/auth.css. All checks go through AUTH (js/auth/auth.js). An unfinished code step is restored after
   switching to the email / SMS app (the challenge is kept in sessionStorage). */
(function () {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const svg = (p, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const I = {
    id: s => svg('<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="9" cy="11" r="2.3"/><path d="M5.8 16.2c.6-1.6 1.8-2.4 3.2-2.4s2.6.8 3.2 2.4M14.5 10h4M14.5 13.5h3"/>', s),
    mail: s => svg('<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="m4 7.5 8 6 8-6"/>', s),
    phone: s => svg('<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/>', s),
    at: s => svg('<circle cx="12" cy="12" r="3.6"/><path d="M15.6 12v1.4a2.6 2.6 0 0 0 5.2 0V12a8.8 8.8 0 1 0-3.5 7"/>', s),
    lock: s => svg('<rect x="5" y="10.5" width="14" height="10" rx="2.2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>', s),
    eye: s => svg('<path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>', s),
    eyeOff: s => svg('<path d="M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3 3.6M6.6 7.6C4 9.4 2.5 12 2.5 12s3.5 6.5 9.5 6.5a9.5 9.5 0 0 0 4.4-1.1M9.9 10a3 3 0 0 0 4.2 4.2"/>', s),
    shield: s => svg('<path d="M12 3.5 5 6.2v5.3c0 4.3 2.9 7.6 7 9 4.1-1.4 7-4.7 7-9V6.2z"/><path d="m9 12 2.2 2.2L15.5 10"/>', s),
    key: s => svg('<circle cx="8" cy="14" r="4"/><path d="M11 11.5 19.5 3M16 6.5l2.5 2.5M14 8.5l2 2"/>', s),
    back: s => svg('<path d="M15 5l-7 7 7 7"/>', s), arrow: s => svg('<path d="M5 12h14M13 6l6 6-6 6"/>', s),
    clock: s => svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', s), alert: s => svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5.5M12 16.2v.1"/>', s),
    info: s => svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8v.1"/>', s), swap: s => svg('<path d="M7 7h12l-3-3M17 17H5l3 3"/>', s)
  };
  const MSG = {
    password: ['Unable to sign in.', 'Please check your EPF number and password.'],
    details: ['Unable to verify the provided details.', 'Please check your EPF number and registered email address or mobile number.'],
    invalid: ['The verification code is incorrect.', 'Please try again.'],
    expired: ['Your verification code has expired.', 'Request a new code to continue.'],
    locked: ['Too many incorrect attempts.', 'Request a new code to continue.'],
    rate: ['Too many code requests.', 'Please wait 15 minutes and try again.'],
    delivery: ['We could not send your verification code.', 'Please try again shortly.'],
    nocontact: ['We cannot send you a verification code.', 'Please contact HR or ICT for assistance.'],
    network: ['No network connection.', 'Check your connection and try again.'],
    unavailable: ['Sign-in is not available yet.', 'The sign-in service has not been connected for this site.'],
    captcha: ['Please complete the security check.', ''],
    nochallenge: ['This verification request is no longer active.', 'Enter your details to request a new code.'],
    expiredSession: ['Your session has expired.', 'Please sign in again.'], idle: ['You were signed out after a period of inactivity.', 'Please sign in again.'],
    revoked: ['Your session was ended by an administrator.', 'Please sign in again.'], inactive: ['Your session has ended.', 'Please sign in again.'],
    role: ['Your administration access has changed.', 'Please sign in again.']
  };
  const HELP = ['delivery', 'nocontact', 'locked', 'rate'];
  const mmss = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const support = () => { const s = AUTH.config.support; return s.href ? `<a href="${esc(s.href)}">${esc(s.text)}</a>` : esc(s.text); };
  const alertBox = (k, extra = '', tone = '') => { const m = MSG[k] || MSG.details; return `<div class="au-alert${tone ? ' ' + tone : ''}" role="alert">${I.alert(18)}<span><b>${m[0]}</b>${m[1] ? ' ' + m[1] : ''}${extra}${HELP.includes(k) && k !== 'nocontact' ? ` <span class="au-sup">${support()}.</span>` : ''}</span></div>`; };
  const field = (label, icon, input, hint = '') => `<label class="au-f"><span>${label}</span><span class="au-in-w">${icon}${input}</span>${hint}</label>`;

  /**
   * mount(root, { portal, title, sub?, next, ended, destination, onDone() })
   */
  function mount(root, o) {
    const P = AUTH.config.portals[o.portal], L = AUTH.config.otp.length, KEEP = 'slic.auth.keep.' + o.portal;
    let timers = [], cap = null, busy = false, keep = false, epf = '', contact = '', mail = null;
    try { keep = sessionStorage.getItem(KEEP) === '1'; } catch (e) {}
    const setKeep = v => { keep = v; try { sessionStorage.setItem(KEEP, v ? '1' : '0'); } catch (e) {} };
    const clear = () => { timers.forEach(clearInterval); timers = []; };
    const swap = (html, view) => { clear(); root.innerHTML = html; root.dataset.view = view; root.classList.remove('au-in'); void root.offsetWidth; root.classList.add('au-in'); };
    const btn = (b, on) => { busy = on; b.disabled = on; b.classList.toggle('busy', on); b.setAttribute('aria-busy', on); };
    AUTH.onDevMail(m => { mail = m; });
    const head = (t, s) => `<div class="au-head">${o.headIcon || ''}<h2>${esc(t)}</h2>${s ? `<p>${esc(s)}</p>` : ''}</div>`;
    const capField = () => { if (!AUTH.needsCaptcha()) return ''; if (!cap) { const a = 2 + Math.floor(Math.random() * 8), b = 1 + Math.floor(Math.random() * 9); cap = { q: `What is ${a} + ${b}?`, a: a + b }; }
      return field('Security check', I.shield(19), `<input name="cap" inputmode="numeric" autocomplete="off" placeholder="${esc(cap.q)}" aria-label="Security check: ${esc(cap.q)}" required>`, AUTH.prototypeOn() ? '<small>Prototype check — production uses the approved CAPTCHA service.</small>' : ''); };
    const keepRow = () => P.allowRemember ? `<label class="au-keep"><input type="checkbox" name="keep"${keep ? ' checked' : ''}><span><b>Keep me signed in</b><small>For 30 days on this device. Use only on a personal or trusted device.</small></span></label>`
      : `<p class="au-policy">${I.clock(16)}<span>Admin sessions end after ${P.idleMinutes} minutes of inactivity.</span></p>`;
    const epfField = () => field('EPF number', I.id(19), `<input name="epf" inputmode="numeric" autocomplete="username" autocapitalize="characters" spellcheck="false" placeholder="e.g. 004521" value="${esc(epf)}" required>`);
    const proto = () => '';                     // no prototype notice on the sign-in pages (test accounts: docs/AUTHENTICATION.md)
    const capOk = f => f.cap ? { ok: +f.cap.value === cap.a } : null;
    const bindForm = (f, valid) => { const b = f.querySelector('.au-btn');
      f.oninput = () => { b.disabled = busy || !valid(); if (f.epf) epf = f.epf.value; if (f.keep) setKeep(f.keep.checked); };
      f.oninput(); (f.epf.value ? f.querySelector('input:not([name=epf])') : f.epf).focus({ preventScroll: true }); return b; };

    /* ---------- PasswordForm (default) ---------- */
    function pwForm(errKey, notice) {
      swap(`<form class="au-form" novalidate>
        ${head(o.title, o.sub)}${notice ? alertBox(notice) : ''}<div data-err>${errKey ? alertBox(errKey) : ''}</div>
        ${epfField()}
        ${field('Password', I.lock(19), `<input name="pw" type="password" autocomplete="current-password" spellcheck="false" required><button type="button" class="au-eye" data-eye aria-label="Show password" aria-pressed="false">${I.eye(19)}</button>`)}
        ${capField()}${keepRow()}
        <button class="au-btn" type="submit" disabled><span>Sign in</span>${I.arrow(18)}<i class="au-spin" aria-hidden="true"></i></button>
        <p class="au-alt">Don't have a password? <button type="button" class="au-link" data-mode="otp">Sign in with OTP</button></p>
        ${proto()}</form>`, 'password');
      const f = root.querySelector('form'), b = bindForm(f, () => f.epf.value.trim() && f.pw.value && (!f.cap || f.cap.value.trim()));
      const eye = f.querySelector('[data-eye]');
      eye.onclick = () => { const show = f.pw.type === 'password'; f.pw.type = show ? 'text' : 'password'; eye.innerHTML = show ? I.eyeOff(19) : I.eye(19); eye.setAttribute('aria-pressed', show); eye.setAttribute('aria-label', show ? 'Hide password' : 'Show password'); f.pw.focus(); };
      f.querySelector('[data-mode]').onclick = () => otpForm();
      f.onsubmit = async ev => { ev.preventDefault(); if (busy || b.disabled) return; btn(b, true);
        const r = await AUTH.signInWithPassword({ portal: o.portal, epf: f.epf.value, password: f.pw.value, captcha: capOk(f), remember: keep });
        btn(b, false); cap = null; if (r.ok) return done();
        if (r.error === 'password' || r.error === 'captcha') return pwForm(r.error);
        f.querySelector('[data-err]').innerHTML = alertBox(r.error); b.disabled = false; };
    }

    /* ---------- OtpRequestForm: one smart contact field (email or mobile) ---------- */
    function otpForm(errKey) {
      swap(`<form class="au-form" novalidate>
        <button type="button" class="au-back" data-mode="pw">${I.back(18)}<span>Back to password login</span></button>
        ${head('Sign in with OTP', 'We\'ll send a code to your registered email address — or by SMS if you have no email on record.')}
        <div data-err>${errKey ? alertBox(errKey) : ''}</div>
        ${epfField()}
        ${field('Registered email or mobile number', `<span class="au-cic" data-cic>${I.at(19)}</span>`, `<input name="contact" type="text" inputmode="email" autocomplete="email" spellcheck="false" autocapitalize="none" placeholder="Email or mobile number" value="${esc(contact)}" required>`)}
        ${capField()}${keepRow()}
        <button class="au-btn" type="submit" disabled><span>Send verification code</span>${I.arrow(18)}<i class="au-spin" aria-hidden="true"></i></button>
        <p class="au-help">${I.info(15)}<span>Can't access your email or phone? Please contact HR or ICT.</span></p>
        ${proto()}</form>`, 'otp');
      const f = root.querySelector('form'), cic = f.querySelector('[data-cic]');
      const kind = () => { const v = f.contact.value.trim(); return AUTH.isEmail(v) ? 'email' : AUTH.normPhone(v) ? 'phone' : ''; };
      const b = bindForm(f, () => f.epf.value.trim() && kind() && (!f.cap || f.cap.value.trim()));
      /* adapt icon + keyboard to what is typed (digits → phone keypad) */
      const adapt = () => { const v = f.contact.value.trim(), ph = /^[+\d][\d\s-]*$/.test(v) && v.length > 0; cic.innerHTML = ph ? I.phone(19) : v.includes('@') ? I.mail(19) : I.at(19);
        f.contact.inputMode = ph ? 'tel' : 'email'; f.contact.autocomplete = ph ? 'tel' : 'email'; contact = f.contact.value; };
      f.contact.addEventListener('input', adapt); adapt();
      f.querySelector('[data-mode]').onclick = () => pwForm();
      f.onsubmit = async ev => { ev.preventDefault(); if (busy || b.disabled) return; btn(b, true);
        const r = await AUTH.requestOtp({ portal: o.portal, epf: f.epf.value, contact: f.contact.value, captcha: capOk(f) });
        btn(b, false); cap = null;
        if (r.ok || (r.error === 'cooldown' && r.challenge)) return verify(r.challenge, null, r.challenge.fellBack ? 'fell' : '');
        if (r.error === 'details' || r.error === 'captcha') return otpForm(r.error);
        f.querySelector('[data-err]').innerHTML = alertBox(r.error); b.disabled = false; };
    }

    /* ---------- CodeVerification + OtpInput (one real input under six visual slots) ---------- */
    function verify(ch, errKey, note) {
      const sms = ch.channel === 'sms', n = ch.length || L;
      const devPanel = mail ? `<aside class="au-dev" aria-label="Development ${sms ? 'SMS' : 'mailbox'}"><small>Development ${sms ? 'SMS' : 'mailbox'} — not actually sent</small><span>Code for ${esc(mail.to)}</span><b>${esc(mail.code)}</b><button type="button" class="au-link" data-usecode>Use this code</button></aside>` : '';
      swap(`<div class="au-otp">
        <button type="button" class="au-back" data-back aria-label="Back">${I.back(18)}<span>Back</span></button>
        <div class="au-head"><span class="au-badge">${sms ? I.phone(28) : I.mail(28)}</span><h2>Enter verification code</h2><p>We sent a ${n}-digit code ${sms ? 'by SMS to' : 'to'} <b class="au-mask">${esc(ch.masked)}</b></p></div>
        ${note === 'fell' ? `<div class="au-alert info" role="status">${I.info(18)}<span>We couldn't reach your registered email, so the code was sent by SMS.</span></div>` : note === 'switched' ? `<div class="au-alert info" role="status">${I.swap(18)}<span>A new code was sent ${sms ? 'by SMS' : 'by email'}. Earlier codes no longer work.</span></div>` : ''}
        <div data-err>${errKey ? alertBox(errKey) : ''}</div>
        <div class="au-code" data-code style="--n:${n}">
          <input id="au-otp" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="${n}" aria-label="${n}-digit verification code" aria-describedby="au-exp">
          ${Array.from({ length: n }, (_, i) => `<span class="au-slot" data-s="${i}" aria-hidden="true"></span>`).join('')}</div>
        <p class="au-exp" id="au-exp" data-exp>${I.clock(15)}<span></span></p>
        <button type="button" class="au-btn" data-verify disabled><span>Verify &amp; sign in</span>${I.shield(18)}<i class="au-spin" aria-hidden="true"></i></button>
        <div class="au-row"><button type="button" class="au-link" data-resend disabled></button><button type="button" class="au-link" data-method>${ch.alt ? (sms ? 'Use email instead' : 'Send by SMS instead') : 'Change verification method'}</button></div>
        ${devPanel}</div>`, 'verify');
      const box = root.querySelector('[data-code]'), inp = box.querySelector('input'), slots = [...box.querySelectorAll('.au-slot')], vb = root.querySelector('[data-verify]');
      const rs = root.querySelector('[data-resend]'), ex = root.querySelector('[data-exp] span');
      const paint = () => { const v = inp.value, foc = document.activeElement === inp, c = Math.min(inp.selectionStart ?? v.length, n - 1);
        slots.forEach((s, i) => { s.textContent = v[i] || ''; s.classList.toggle('on', foc && i === (v.length >= n ? n - 1 : c)); s.classList.toggle('fill', !!v[i]); });
        vb.disabled = busy || v.length !== n || Date.now() > ch.exp; };
      inp.addEventListener('input', () => { const d = inp.value.replace(/\D/g, '').slice(0, n); if (d !== inp.value) inp.value = d; box.classList.remove('bad'); paint(); });
      ['focus', 'blur', 'keyup', 'click', 'select'].forEach(e => inp.addEventListener(e, paint));
      inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !vb.disabled) vb.click(); });
      box.addEventListener('click', () => inp.focus());
      /* keep the button visible above the on-screen keyboard */
      inp.addEventListener('focus', () => setTimeout(() => vb.scrollIntoView({ block: 'nearest' }), 300));
      const tick = () => { const left = ch.exp - Date.now();
        ex.textContent = left > 0 ? `Code expires in ${mmss(left)}` : 'This code has expired. Request a new one.'; ex.parentNode.classList.toggle('late', left <= 60000);
        const w = ch.resendAt - Date.now(); rs.disabled = w > 0; rs.textContent = w > 0 ? `Resend code in ${mmss(w)}` : 'Resend code'; paint(); };
      tick(); timers.push(setInterval(tick, 1000)); setTimeout(() => inp.focus(), 60);
      const toForm = () => { AUTH.cancelChallenge(o.portal); mail = null; otpForm(); };
      root.querySelector('[data-back]').onclick = toForm;
      const u = root.querySelector('[data-usecode]'); if (u) u.onclick = () => { inp.value = mail.code; inp.dispatchEvent(new Event('input')); inp.focus(); };
      const after = (r, nt) => { if (r.ok) return verify(r.challenge, null, r.challenge.fellBack ? 'fell' : nt); if (r.error === 'nochallenge') return otpForm('nochallenge');
        if (r.error === 'cooldown' && r.challenge) return verify(r.challenge, null, nt);
        root.querySelector('[data-err]').innerHTML = alertBox(r.error); };
      rs.onclick = async () => { btn(rs, true); const r = await AUTH.resendOtp(o.portal); btn(rs, false); after(r, ''); };
      root.querySelector('[data-method]').onclick = async e => { if (!ch.alt) return toForm(); const m = e.currentTarget; btn(m, true); const r = await AUTH.switchChannel(o.portal); btn(m, false); after(r, 'switched'); };
      vb.onclick = async () => { if (busy) return; btn(vb, true);
        const r = await AUTH.verifyOtp({ portal: o.portal, code: inp.value, remember: keep }); btn(vb, false);
        if (r.ok) return done();
        if (r.error === 'nochallenge' || r.error === 'details') return otpForm(r.error);
        box.classList.remove('bad'); void box.offsetWidth; box.classList.add('bad');
        root.querySelector('[data-err]').innerHTML = alertBox(r.error, r.error === 'invalid' && r.left ? ` <span class="au-sup">${r.left} attempt${r.left > 1 ? 's' : ''} left.</span>` : '');
        if (r.error === 'expired' || r.error === 'locked') { inp.disabled = true; vb.disabled = true; rs.disabled = false; rs.textContent = 'Request a new code'; rs.onclick = () => { mail = null; otpForm(); }; clear(); }
        else { inp.value = ''; paint(); inp.focus(); } };
    }

    function done() { mail = null;
      swap(`<div class="au-done" role="status"><span class="au-tick"><svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24"/><path d="m15 27 7.5 7.5L37.5 19"/></svg></span><h2>You're signed in</h2><p>Taking you to ${esc(o.destination || P.title)}…</p></div>`, 'done');
      setTimeout(() => o.onDone(), matchMedia('(prefers-reduced-motion: reduce)').matches ? 150 : 900); }

    const endKey = o.ended === 'expired' ? 'expiredSession' : o.ended;
    const pending = AUTH.challenge(o.portal);
    if (pending && Date.now() < pending.exp) verify(pending); else pwForm(null, endKey && MSG[endKey] ? endKey : null);
    return { destroy: clear };
  }
  window.AUTH_UI = { mount, icons: I, esc };
})();
