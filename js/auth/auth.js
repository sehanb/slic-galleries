/* SLIC General Galleries — shared passwordless sign-in (AuthenticationService · SessionService · AuthorizationService · audit)
   Used by both admin.html (#/login) and portal.html (#/login). One implementation; the portal being opened sets the context.

   Flow: EPF number + registered email → both must belong to the same active employee (and, for the admin portal, one with an
   administration role) → a one-time code is sent to the email ON THE EMPLOYEE RECORD (never to the typed address) → code
   verified → a session for that portal only → back to the requested page (checked by safeNext).

   ─── PROTOTYPE vs PRODUCTION ───────────────────────────────────────────────────────────────────────────────────────────────
   There is no server in this project yet, so `devBackend` below stands in for these endpoints (see docs/AUTHENTICATION.md):
     POST /api/auth/password      { portal, epf, password, remember, captchaToken } → sets the session cookie (existing employee auth service)
     POST /api/auth/otp/request   { portal, epf, contact (email or mobile), captchaToken } → { challengeId, channel, masked, alt, expiresAt, resendAt, length }
     POST /api/auth/otp/channel   { challengeId, channel: "email" | "sms" } → new code on the other registered channel
     POST /api/auth/otp/resend    { challengeId }                        → same
     POST /api/auth/otp/verify    { challengeId, code, remember }        → sets the HttpOnly session cookie, returns { user, roles }
     GET  /api/auth/session?portal=…                                     → { user, roles, expiresAt } or 401
     POST /api/auth/logout        (CSRF token)                           → clears the cookie, revokes the session
   The stand-in is honest about what it is: it only runs when prototype sign-in is enabled (config.prototype), it uses the
   clearly labelled test identities in data/GALLERY_AUTH_DEV.json, and instead of emailing the code it shows it in an on-screen
   "Development mailbox" panel. Codes come from crypto.getRandomValues, only a salted SHA-256 verifier is stored, and the
   code itself is never written to storage, the console or the audit trail. In production the server does all of this:
   sessions are HttpOnly + Secure + SameSite cookies (nothing in localStorage), rate limits and role checks run on every
   request, and protected admin operations are authorised by the server, not by these flags.
   Prototype-only: the session record and audit trail below are kept in this browser's storage. */
(function () {
  const host = location.hostname;
  const config = {
    /* 'localhost' = prototype sign-in only on this computer (localhost / 127.0.0.1 / file); 'on' = also on a test server;
       'off' = production (no stand-in — sign-in waits for the real API). Never 'on' for the live site. */
    prototype: 'on',                         // TEMPORARY: on for the live prototype — set to 'off' once the sign-in API exists
    /* TEMPORARY prototype convenience: any EPF number + email address signs in (as a System Administrator, so both portals can
       be tried). Details matching a test account in data/GALLERY_AUTH_DEV.json keep that account's behaviour. Remove before go-live. */
    acceptAnyDetails: true,
    otp: { length: 6, ttlSec: 300, resendSec: 60, maxAttempts: 5, maxRequests: 5, requestWindowSec: 900 },
    captchaAfterFailures: 3,                 // failed detail checks in this browser before a security check is asked for
    portals: {
      employee: { title: 'Employee Uploads', standardHours: 24, rememberDays: 30, idleMinutes: 0, allowRemember: true },
      admin: { title: 'Galleries Administration', standardHours: 8, rememberDays: 0, idleMinutes: 30, allowRemember: false }
    },
    maxRememberDays: 30,                     // hard ceiling for any remembered session
    support: { text: 'Please contact HR or ICT for assistance', href: '' }   // no approved support address in the project yet
  };
  const protoOn = () => config.prototype === 'on' || (config.prototype === 'localhost' && (!host || host === 'localhost' || host === '127.0.0.1' || location.protocol === 'file:'));

  /* ---------- small helpers ---------- */
  const now = () => Date.now();
  const store = (s => ({ get: k => { try { return JSON.parse(s().getItem(k)); } catch (e) { return null; } }, set: (k, v) => { try { s().setItem(k, JSON.stringify(v)); } catch (e) {} }, del: k => { try { s().removeItem(k); } catch (e) {} } }));
  const LS = store(() => localStorage), SS = store(() => sessionStorage);
  const rnd = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(b => b.toString(16).padStart(2, '0')).join(''); };
  const digits = len => { let s = ''; const a = new Uint32Array(1); while (s.length < len) { crypto.getRandomValues(a); if (a[0] < 4294967290) s += a[0] % 10; } return s; };   // unbiased
  const sha = async t => { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); };
  const normEpf = v => String(v == null ? '' : v).trim().toUpperCase();          // an identifier: leading zeros are kept
  const normEmail = v => String(v == null ? '' : v).trim().toLowerCase();
  const mask = e => { const [u, d] = String(e).split('@'); return u ? u[0] + '*'.repeat(Math.max(3, u.length - 1)) + '@' + (d || '') : ''; };
  const initials = n => String(n || '').split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase();
  const DEV_FILE = 'GALLERY_AUTH_DEV.json';   // development-only test identities — never a production table, never deployed
  const load = f => { try { const x = new XMLHttpRequest(); x.open('GET', 'data/' + f, false); x.send(); return x.status === 200 || x.status === 0 ? JSON.parse(x.responseText) : null; } catch (e) { return null; } };

  /* ---------- audit trail (no codes, no secrets, no typed details — event, portal, employee reference, time) ---------- */
  const AUDIT = 'slic.auth.audit';
  const audit = (event, portal, empId) => { const L = LS.get(AUDIT) || []; L.unshift({ at: new Date().toISOString(), event, portal, empId: empId || '' }); LS.set(AUDIT, L.slice(0, 300)); };

  /* ---------- employee directory: data/GALLERY_EMPLOYEES.json + GALLERY_ADMIN_USERS.json (+ development test accounts when prototype sign-in is on) ---------- */
  const normPhone = v => { let d = String(v == null ? '' : v).replace(/\D/g, ''); if (d.startsWith('0')) d = '94' + d.slice(1); else if (d.length === 9) d = '94' + d; return d.length >= 11 ? '+' + d : ''; };
  const isEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
  const maskPhone = p => p ? p.slice(0, 3) + ' ••• ••• ' + p.slice(-3) : '';
  let DIR = null;
  const directory = () => { if (DIR) return DIR;
    const base = window.SLIC ? SLIC.employeeDirectory() : [], dev = protoOn() ? load(DEV_FILE) || {} : {};   // employees + admin_users tables
    const ids = Object.fromEntries((dev.identities || []).map(i => [i.id, i]));
    DIR = base.concat(dev.testEmployees || []).map(e => { const i = ids[e.id] || {};
      return { ...e, roles: e.roles || [], active: i.active !== false && e.active !== false, epf: normEpf(i.epf || e.empNo || ''), email: normEmail(i.email || e.email || ''),
        mobile: normPhone(i.mobile || e.mobile || ''), passwordHash: i.passwordHash || '', deliveryFails: !!i.deliveryFails }; });
    return DIR; };
  const ANY = 'slic.auth.devAny';                                                  // prototype-only ad-hoc identities (acceptAnyDetails)
  const anyOf = (epf, contact) => { const L = LS.get(ANY) || {}, id = 'ANY-' + epf;
    const r = L[id] || { id, name: 'Employee ' + epf, initials: 'EM', branch: 'Head Office', dept: 'Prototype sign-in', roles: ['admin'], active: true, epf, email: '', mobile: '' };
    if (isEmail(contact)) { r.email = normEmail(contact); const n = r.email.split('@')[0].split(/[._-]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' '); if (n) { r.name = n; r.initials = initials(n); } }
    else if (normPhone(contact)) r.mobile = normPhone(contact);
    L[id] = r; LS.set(ANY, L); return r; };
  const known = epf => directory().find(x => x.epf && x.epf === epf);
  const employee = id => directory().find(e => e.id === id) || (protoOn() && config.acceptAnyDetails ? (LS.get(ANY) || {})[id] || null : null);
  const isAdminRole = e => !!e && e.roles.length > 0;                            // AuthorizationService: any administration role
  const canUse = (portal, e) => !!e && e.active && e.portalAccess !== false && (portal !== 'admin' || isAdminRole(e));
  const channels = e => [e.email && 'email', e.mobile && 'sms'].filter(Boolean);   // delivery priority: email, then SMS

  /* ---------- the server stand-in (prototype only) ---------- */
  const CH = p => 'slic.auth.challenge.' + p;                                      // survives switching to the email / SMS app
  const RL = 'slic.auth.devRate';                                                  // stand-in for server-side rate limits
  const rate = () => LS.get(RL) || { fails: [], req: {} };
  const recent = (L, sec) => (L || []).filter(t => now() - t < sec * 1000);
  let devMail = null;                                                              // UI hook: shows the "email" / "SMS" on screen
  const refuse = (portal, R, e) => { R.fails.push(now()); LS.set(RL, R);
    if (e && e.active && portal === 'admin') audit('Unauthorised admin access attempt', portal, e.id); else audit('Sign-in details not verified', portal);
    return { error: 'details' }; };                                                // one generic answer for every case
  const gate = (R, captcha) => { R.fails = recent(R.fails, config.otp.requestWindowSec); return R.fails.length >= config.captchaAfterFailures && !(captcha && captcha.ok); };
  const devBackend = {
    /* EPF + password (stand-in for the existing employee authentication service) */
    async password(portal, epf, pw, captcha, remember) {
      const R = rate(); if (gate(R, captcha)) return { error: 'captcha' };
      const k = known(epf); let e = null;
      if (k && k.passwordHash && canUse(portal, k) && (await sha(`slic-dev:${epf}:${pw}`)) === k.passwordHash) e = k;
      if (!e && config.acceptAnyDetails && epf && pw) e = anyOf(epf, '');            // TEST MODE: any EPF + any password
      if (!e || !canUse(portal, e)) { R.fails.push(now()); LS.set(RL, R); if (e && e.active && portal === 'admin') audit('Unauthorised admin access attempt', portal, e.id); else audit('Password sign-in not verified', portal); return { error: 'password' }; }
      R.fails = []; LS.set(RL, R); audit('Password verified', portal, e.id);
      return { ok: true, session: Session.create(portal, e, remember) };
    },
    /* EPF + registered email OR mobile → code to the registered channel (email first) */
    async request(portal, epf, contact, captcha) {
      const R = rate(); if (gate(R, captcha)) return { error: 'captcha' };
      const em = isEmail(contact) ? normEmail(contact) : '', ph = em ? '' : normPhone(contact);
      if (!em && !ph) return refuse(portal, R);
      const k = known(epf);
      let e = k && ((em && k.email === em) || (ph && k.mobile === ph)) && canUse(portal, k) ? k : null;   // EPF and contact on the SAME record
      if (!e && config.acceptAnyDetails && epf) e = anyOf(epf, contact);           // TEST MODE: any EPF + any email or mobile
      if (!e || !canUse(portal, e)) return refuse(portal, R, e);
      if (!channels(e).length) { audit('No registered contact for a code', portal, e.id); return { error: 'nocontact' }; }
      return this.issue(portal, e, null, R);
    },
    async issue(portal, e, want, R = rate()) {
      const av = channels(e); let channel = av.includes(want) ? want : av[0], fell = false;
      if (!channel) return { error: 'nocontact' };
      const k = e.id + '|' + portal; R.req[k] = recent(R.req[k], config.otp.requestWindowSec);
      if (R.req[k].length >= config.otp.maxRequests) { LS.set(RL, R); audit('Code requests rate-limited', portal, e.id); return { error: 'rate' }; }
      const old = SS.get(CH(portal));
      if (old && old.empId === e.id && old.channel === channel && now() < old.resendAt) return { error: 'cooldown', wait: Math.ceil((old.resendAt - now()) / 1000), challenge: pub(old) };
      if (channel === 'email' && e.deliveryFails) { audit('Verification email not delivered', portal, e.id); if (!av.includes('sms')) return { error: 'delivery' }; channel = 'sms'; fell = true; }   // email failed → registered mobile
      R.req[k].push(now()); R.fails = []; LS.set(RL, R);
      const code = digits(config.otp.length), id = rnd(16), salt = rnd(16), t = now();
      const ch = { id, portal, empId: e.id, channel, salt, verifier: await sha(`${id}:${portal}:${e.id}:${salt}:${code}`), masked: channel === 'email' ? mask(e.email) : maskPhone(e.mobile),
        alt: av.length > 1, exp: t + config.otp.ttlSec * 1000, resendAt: t + config.otp.resendSec * 1000, attempts: 0, length: config.otp.length };
      SS.set(CH(portal), ch);                                                      // a new code replaces (invalidates) the old one
      audit(channel === 'email' ? 'Verification code requested (email)' : 'Verification code requested (SMS)', portal, e.id);
      if (devMail) devMail({ code, to: ch.masked, channel, portal });              // in-memory only: never stored or logged
      return { ok: true, challenge: { ...pub(ch), fellBack: fell } };
    },
    async verify(portal, code, remember) {
      const ch = SS.get(CH(portal)); if (!ch) return { error: 'nochallenge' };
      if (now() > ch.exp) { SS.del(CH(portal)); audit('Verification code expired', portal, ch.empId); return { error: 'expired' }; }
      if (ch.attempts >= config.otp.maxAttempts) return { error: 'locked' };
      const ok = (await sha(`${ch.id}:${portal}:${ch.empId}:${ch.salt}:${String(code)}`)) === ch.verifier;
      if (!ok) { ch.attempts++; SS.set(CH(portal), ch); audit('Failed verification', portal, ch.empId);
        return ch.attempts >= config.otp.maxAttempts ? { error: 'locked' } : { error: 'invalid', left: config.otp.maxAttempts - ch.attempts }; }
      SS.del(CH(portal));                                                          // single use
      const e = employee(ch.empId); if (!canUse(portal, e)) { audit('Unauthorised admin access attempt', portal, ch.empId); return { error: 'details' }; }
      return { ok: true, session: Session.create(portal, e, remember) };
    }
  };
  const pub = ch => ({ id: ch.id, channel: ch.channel || 'email', masked: ch.masked, alt: !!ch.alt, exp: ch.exp, resendAt: ch.resendAt, length: ch.length, attempts: ch.attempts });

  /* ---------- SessionService (prototype record; production = HttpOnly cookie checked by the server) ---------- */
  const SK = p => 'slic.auth.session.' + p, REV = 'slic.auth.revoked';
  let ended = {};                                                                  // why the last session ended, for the login message
  const Session = {
    create(portal, e, remember) { const P = config.portals[portal], t = now(), keep = !!remember && P.allowRemember;
      const days = Math.min(P.rememberDays || 0, config.maxRememberDays);
      const s = { sid: rnd(16), portal, empId: e.id, created: t, last: t, remember: keep, exp: t + (keep ? days * 864e5 : P.standardHours * 36e5) };
      Session.clear(portal); (keep ? LS : SS).set(SK(portal), s);
      audit('Signed in', portal, e.id); audit(keep ? 'Session created (remembered device)' : 'Session created', portal, e.id); return s; },
    read(portal) { return SS.get(SK(portal)) || LS.get(SK(portal)); },
    clear(portal) { SS.del(SK(portal)); LS.del(SK(portal)); },
    end(portal, reason, s) { Session.clear(portal); ended[portal] = reason; if (s) audit({ expired: 'Session expired', idle: 'Session ended after inactivity', revoked: 'Session revoked', inactive: 'Session ended — account inactive', role: 'Session ended — admin role removed' }[reason] || 'Session ended', portal, s.empId); return null; },
    /* checked on every page: absolute expiry · inactivity · revocation · account status · role changes */
    get(portal) { const s = Session.read(portal); if (!s) return null;
      if (!protoOn()) return Session.end(portal, 'unavailable');
      const P = config.portals[portal], e = employee(s.empId), rv = LS.get(REV) || {};
      if (now() > s.exp) return Session.end(portal, 'expired', s);
      if (P.idleMinutes && now() - s.last > P.idleMinutes * 6e4) return Session.end(portal, 'idle', s);
      if ((rv.sids || []).includes(s.sid) || (rv.emp || {})[s.empId] > s.created) return Session.end(portal, 'revoked', s);
      if (!e || !e.active) return Session.end(portal, 'inactive', s);
      if (portal === 'admin' && !isAdminRole(e)) return Session.end(portal, 'role', s);
      return s; },
    touch(portal) { const s = Session.read(portal); if (!s) return; s.last = now(); (s.remember ? LS : SS).set(SK(portal), s); }   // renewal within the absolute lifetime
  };

  /* ---------- redirects: only known in-app routes, never another site ---------- */
  const ROUTES = { employee: ['dashboard', 'events', 'upload', 'entry', 'history'], admin: null };
  const safeNext = (portal, next) => { const n = String(next || '');
    if (!/^\/[\w\-\/]*(\?[\w\-=&%.]*)?$/.test(n) || n.startsWith('//')) return '/dashboard';
    const first = n.slice(1).split(/[/?]/)[0];
    if (!first || first === 'login') return '/dashboard';
    if (ROUTES[portal] && !ROUTES[portal].includes(first)) return '/dashboard';
    return n; };

  const offline = () => navigator.onLine === false;
  window.AUTH = {
    config, prototypeOn: protoOn, mask, initials, normEpf, normEmail, safeNext,
    /* AuthenticationService */
    isEmail, normPhone,
    async signInWithPassword({ portal, epf, password, captcha, remember }) {
      if (offline()) return { error: 'network' };
      if (!protoOn() || !window.crypto || !crypto.subtle) return { error: 'unavailable' };
      return devBackend.password(portal, normEpf(epf), String(password || ''), captcha, remember); },
    /* contact = the registered email address OR mobile number; the code always goes to the registered channel (email first) */
    async requestOtp({ portal, epf, contact, captcha }) {
      if (offline()) return { error: 'network' };
      if (!protoOn() || !window.crypto || !crypto.subtle) return { error: 'unavailable' };
      return devBackend.request(portal, normEpf(epf), String(contact || '').trim(), captcha); },
    async resendOtp(portal, channel) { if (offline()) return { error: 'network' }; const ch = SS.get(CH(portal)); const e = ch && employee(ch.empId);
      if (!e) return { error: 'nochallenge' }; return devBackend.issue(portal, e, channel || ch.channel); },
    /* switch between the registered email and mobile (only offered when both exist) */
    async switchChannel(portal) { const ch = SS.get(CH(portal)); if (!ch) return { error: 'nochallenge' }; return this.resendOtp(portal, ch.channel === 'email' ? 'sms' : 'email'); },
    async verifyOtp({ portal, code, remember }) { if (offline()) return { error: 'network' }; if (!protoOn()) return { error: 'unavailable' }; return devBackend.verify(portal, String(code || ''), remember); },
    challenge: portal => { const ch = SS.get(CH(portal)); return ch ? pub(ch) : null; },
    cancelChallenge: portal => SS.del(CH(portal)),
    needsCaptcha: () => recent(rate().fails, config.otp.requestWindowSec).length >= config.captchaAfterFailures,
    onDevMail: fn => { devMail = fn; },
    /* SessionService */
    session: portal => Session.get(portal),
    user: portal => { const s = Session.get(portal); return s ? employee(s.empId) : null; },
    touch: portal => Session.touch(portal),
    endedReason: portal => { const r = ended[portal]; delete ended[portal]; return r; },
    signOut(portal) { const s = Session.read(portal); if (s) audit('Signed out', portal, s.empId); Session.clear(portal); },
    revokeEmployee(empId) { const rv = LS.get(REV) || {}; rv.emp = { ...(rv.emp || {}), [empId]: now() }; LS.set(REV, rv); audit('Sessions revoked', '', empId); },
    /* AuthorizationService */
    isAdmin: isAdminRole, employee,
    /* keeps a session alive while it is used and ends it when it expires (calls onEnd with the reason) */
    watch(portal, onEnd) { let t = 0;
      const check = () => { if (Session.read(portal) && !Session.get(portal)) { const r = ended[portal]; delete ended[portal]; onEnd(r); return false; } return !!Session.read(portal); };
      const act = () => { if (now() - t > 15000 && check()) { t = now(); Session.touch(portal); } };   // an expired session is never renewed
      ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach(ev => addEventListener(ev, act, { passive: true, capture: true }));
      setInterval(check, 30000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); }); },
    audit: () => LS.get(AUDIT) || []
  };
})();
