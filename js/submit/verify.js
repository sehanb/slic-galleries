/* SLIC General — public participant verification (open competitions): CAPTCHA, then a one-time code.
   Central configuration: VERIFY.config. Providers are pluggable; only the PROTOTYPE providers exist here.

   PRODUCTION REQUIREMENTS (not possible in this static prototype — they need the backend):
   - CAPTCHA: a real provider (e.g. Cloudflare Turnstile or Google reCAPTCHA) whose token is verified on the server before
     an OTP is sent; site key from configuration, secret key only on the server.
   - OTP: generated, hashed (never stored in plain text), sent and checked on the server through the authorised SMS / e-mail
     service; short expiry, limited attempts, resend cooldown, server-side rate limits per number and per IP, single use,
     and a verification session bound to the participant and expiring.
   - Never return the code in an API response or write it to logs.
   The prototype keeps the same rules in this browser (hashed code, expiry, attempts, cooldown, single use, session expiry)
   and, because no SMS is sent, shows the code in a panel that is clearly marked as a prototype. */
(function () {
  const config = {
    channel: 'sms',                                   // 'sms' (mobile number, default) or 'email'
    requireEmail: false,                              // also collect an e-mail address (when the competition needs one)
    captcha: { provider: 'prototype', siteKey: '' },  // e.g. { provider: 'turnstile', siteKey: '<from configuration>' }
    otp: { provider: 'prototype', length: 6, ttlSec: 300, maxAttempts: 5, resendSec: 30, maxSendsPerHour: 5 },
    sessionHours: 2
  };
  const KEY = 'slic.verify.otp', SESS = 'slic.verify.session';
  const ss = { get: k => { try { return JSON.parse(sessionStorage.getItem(k)); } catch (e) { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }, del: k => { try { sessionStorage.removeItem(k); } catch (e) {} } };
  const ls = { get: k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }, del: k => { try { localStorage.removeItem(k); } catch (e) {} } };
  const sha = async s => { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); };
  const rand = n => { const a = new Uint32Array(n); crypto.getRandomValues(a); return [...a].map(x => x % 10).join(''); };
  const normMobile = v => { let d = String(v || '').replace(/\D/g, ''); if (d.startsWith('94')) d = d.slice(2); if (d.startsWith('0')) d = d.slice(1); return d.length === 9 && d[0] === '7' ? '+94' + d : ''; };
  const normEmail = v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim()) ? String(v).trim().toLowerCase() : '';
  const mask = to => to.includes('@') ? to.replace(/^(.).*(@.*)$/, '$1•••$2') : to.slice(0, 5) + ' ••• ' + to.slice(-3);

  /* ---- CAPTCHA (prototype: a simple question; production: provider widget + server-side token check) ---- */
  const captcha = { challenge: () => { const a = 2 + Math.floor(Math.random() * 8), b = 1 + Math.floor(Math.random() * 9); return { q: `What is ${a} + ${b}?`, token: btoa(String(a + b)) }; },
    check: (ch, answer) => config.captcha.provider === 'prototype' && String(answer).trim() !== '' && String(+answer) === atob(ch.token) };   // real providers are checked on the server

  /* ---- OTP (prototype provider) ---- */
  const otp = {
    async send(to) { if (config.otp.provider !== 'prototype') return { ok: false, msg: 'The verification service is not connected yet. Please try again later.' };   // never simulate a real provider
      const now = Date.now(), cur = ss.get(KEY) || {}, sends = (cur.sends || []).filter(t => now - t < 36e5);
      if (cur.to === to && cur.sentAt && now - cur.sentAt < config.otp.resendSec * 1e3) return { ok: false, wait: Math.ceil((config.otp.resendSec * 1e3 - (now - cur.sentAt)) / 1e3) };
      if (sends.length >= config.otp.maxSendsPerHour) return { ok: false, msg: 'Too many codes requested. Please try again later.' };
      const code = rand(config.otp.length), salt = rand(12);
      ss.set(KEY, { to, salt, hash: await sha(salt + code + to), exp: now + config.otp.ttlSec * 1e3, attempts: 0, sentAt: now, sends: [...sends, now] });
      return { ok: true, prototypeCode: config.otp.provider === 'prototype' ? code : undefined }; },   // a real provider never returns the code
    async verify(to, code) { const cur = ss.get(KEY); if (!cur || cur.to !== to) return { ok: false, msg: 'Request a new code.' };
      if (Date.now() > cur.exp) { ss.del(KEY); return { ok: false, msg: 'This code has expired. Request a new one.' }; }
      if (cur.attempts >= config.otp.maxAttempts) { ss.del(KEY); return { ok: false, msg: 'Too many attempts. Request a new code.' }; }
      if ((await sha(cur.salt + String(code).trim() + to)) !== cur.hash) { cur.attempts++; ss.set(KEY, cur); return { ok: false, msg: `That code is not correct. ${config.otp.maxAttempts - cur.attempts} attempts left.` }; }
      ss.del(KEY); return { ok: true }; },                                                                // single use
    expiresIn() { const cur = ss.get(KEY); return cur && cur.exp ? Math.max(0, Math.ceil((cur.exp - Date.now()) / 1e3)) : 0; },
    cooldown() { const cur = ss.get(KEY); return cur && cur.sentAt ? Math.max(0, Math.ceil((config.otp.resendSec * 1e3 - (Date.now() - cur.sentAt)) / 1e3)) : 0; }
  };

  /* ---- verification session, bound to the participant (contact + name, so one number can enter several children) ---- */
  const pidOf = (to, name) => 'p:' + to.toLowerCase() + ':' + String(name || '').trim().toLowerCase().replace(/\s+/g, '-');
  const session = {
    get: compId => { const s = ls.get(SESS); return s && s.comp === compId && s.exp > Date.now() ? s : null; },
    start: (compId, p) => { const s = { ...p, comp: compId, pid: pidOf(p.to, p.name), exp: Date.now() + config.sessionHours * 36e5 }; ls.set(SESS, s); return s; },
    end: () => ls.del(SESS)
  };
  window.VERIFY = { config, captcha, otp, session, normMobile, normEmail, mask, pidOf };
})();
