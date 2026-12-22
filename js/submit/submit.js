/* SLIC General — public Open Competition submission mini-site (submit.html)
   #/open-competition/<id>   the permanent link inside an open competition's QR code
   #/                        open competitions currently accepting entries
   Earlier links are forwarded (QR codes already distributed keep working):
     #/event/<id> → portal Upload Photographs · #/internal-competition/<id> → portal Competition Entry · #/competition/<id> → by type
   Layout: standalone split screen — CompetitionShowcase (left, the competition's colours and artwork) · SubmissionCard (right).
   Step 3 switches to a wide workspace with a compact showcase band; phones get one column with a compact colourful top.
   Journey: 1 Participant details → 2 Verification (CAPTCHA, one-time code) → 3 Upload entry → confirmation.
   One verified contact can enter several participants (e.g. a parent for each child): limits count per contact + name, and
   age-ranged categories only accept the participant's own age group. Entries are stored as Pending and are never shown as
   approved or published. Verification: js/submit/verify.js · upload workspace (shared with the portal): upload-workspace.js. */
(function () {
  const { esc, ic, fmt } = ADM, app = document.getElementById('app'), V = window.VERIFY;
  const DEV = location.protocol === 'file:' || /^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(location.hostname) || /[?&]dev\b/.test(location.search);
  const STEPS = ['Details', 'Verify', 'Upload'];
  const st = { step: 0, p: {}, err: {}, msg: '', ch: null, to: '', sent: false, code: '', otp: '', tick: 0, done: null, comp: '', state: '' };
  const when = v => v ? fmt(v.slice(0, 10)) + (v.slice(11, 16) ? `, ${v.slice(11, 16)}` : '') : '';   // the time only when one is set
  const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const shield = '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6z"/><path d="m8.8 12 2.2 2.2 4.4-4.4"/></svg>';

  const route = () => { ADM.store.load(); clearInterval(st.tick); const [type, id] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
    if (type === 'event' && id) return location.replace(`portal.html#/upload?event=${encodeURIComponent(id)}`);
    const r = ['competition', 'open-competition', 'internal-competition'].includes(type) && id ? ADM.store.get('competition', id) : null;
    if (r && r.ctype !== 'open') return location.replace(`portal.html#/entry?competition=${encodeURIComponent(id)}`);
    if (r && !r.archived && !r.incomplete) { if (type !== 'open-competition') return location.replace(`#/open-competition/${encodeURIComponent(id)}`);
      if (st.comp !== r.id) Object.assign(st, { step: 0, p: {}, err: {}, msg: '', sent: false, code: '', otp: '', done: null, comp: r.id, ch: null, state: '' });
      return page(ADM.ensurePart(r)); }
    simple(id ? (r ? ['This page is not available yet', 'The organisers have not finished setting it up. Please try again later.'] : ['We could not find this competition', 'The link may be incomplete. Please check it.']) : null); };

  /* ---------- frame: CompetitionShowcase + SubmissionCard ---------- */
  const look = r => { const T = SUW.theme(r), img = (r.look && r.look.mode === 'image' && r.look.image) || r.cover; return { acc: T.acc, img: img ? ADM.src(img) : '' }; };
  const statusOf = r => { const s = SUW.status(r);
    return s === 'Open' ? ['open', 'Submissions open', r.sub.close ? 'Closes ' + when(r.sub.close) : ''] : s === 'Upcoming' ? ['up', 'Opening soon', 'Opens ' + when(r.sub.open)]
      : s === 'Off' ? ['off', 'Online entries paused', ''] : ['closed', 'Submissions closed', r.sub.close ? 'Closed ' + fmt(r.sub.close) : '']; };
  const prog = cur => `<ol class="sx-prog" aria-label="Progress">${STEPS.map((s, i) => `<li class="${i < cur ? 'done' : i === cur ? 'on' : ''}"${i === cur ? ' aria-current="step"' : ''}><span>${i < cur ? ic('check', 14) : i + 1}</span><b>${s}</b></li>`).join('')}</ol>`;
  function frame(r, o = {}) { const L = look(r), s = statusOf(r), notes = ADM.notesFor(r, 'upload').filter(n => (n.text || '').trim()).slice(0, 2);
    app.innerHTML = `<div class="sx suw-root${o.wide ? ' wide' : ''}" style="--acc:${esc(L.acc)}">
      <aside class="sx-show"${L.img ? ` style="--img:url('${esc(L.img)}')"` : ''}><div class="sx-show-in">
        <a class="sx-logo" href="#/" aria-label="SLIC General — open competitions"><img src="images/branding/slic-logo.png" alt="SLIC General"></a>
        ${L.img ? `<figure class="sx-art"><img src="${esc(L.img)}" alt=""></figure>` : ''}
        <div class="sx-ttl"><span class="sx-eye">${ic('award', 14)}Open competition</span><h1>${esc(r.name)}</h1>${r.desc ? `<p>${esc(r.desc)}</p>` : ''}</div>
        <div class="sx-stat"><span class="sx-pill s-${s[0]}"><i></i>${s[1]}</span>${s[2] ? `<span class="sx-date">${ic('clock', 14)}${s[2]}</span>` : ''}</div>
        ${notes.length ? `<ul class="sx-notes">${notes.map(n => `<li>${ic(n.type === 'important' ? 'alert' : 'info', 15)}<div>${n.title ? `<b>${esc(n.title)}</b>` : ''}${ADM.fmtNote(n.text)}</div></li>`).join('')}</ul>` : ''}
        ${DEV ? '<span class="sx-proto">Prototype · stored in this browser</span>' : ''}</div></aside>
      <main class="sx-main"><div class="sx-card">${o.progress != null ? prog(o.progress) : ''}<div class="sx-body" id="sxBody">${o.inner || ''}</div></div></main></div>`;
    return app.querySelector('#sxBody'); }
  const screen = (icon, tone, title, text, actions = '') => `<section class="sx-screen t-${tone}"><span class="sx-badge">${icon}</span><h2>${title}</h2><p>${text}</p>${actions ? `<div class="sx-acts col">${actions}</div>` : ''}</section>`;
  const compHref = r => r.pub === 'Published' ? ADM.publicHref(r) : 'index.html#/competitions/open/all';

  function simple(msg) { const L = ADM.store.all().map(r => ADM.ensurePart(r)).filter(r => r.kind === 'competition' && r.ctype === 'open' && !r.archived && !r.incomplete && ADM.subStatus(r) !== 'Closed' && r.part.online !== false);
    app.innerHTML = `<div class="sx sx-solo suw-root"><main class="sx-main"><div class="sx-card">
      <a class="sx-logo dark" href="#/"><img src="images/branding/slic-logo.png" alt="SLIC General"></a>
      <div class="sx-head"><h2>${msg ? esc(msg[0]) : 'Open competitions'}</h2><p>${msg ? esc(msg[1]) : 'Competitions currently accepting entries.'}</p></div>
      <div class="sx-list">${L.map(r => `<a class="sx-li" href="#/open-competition/${encodeURIComponent(r.id)}">${r.cover ? `<img src="${ADM.src(r.cover, true)}" alt="">` : `<span>${ic('award', 20)}</span>`}<span><b>${esc(r.name)}</b><small>${ADM.subStatus(r) === 'Open' ? `Open · closes ${fmt(r.sub.close)}` : `Opens ${fmt(r.sub.open)}`}</small></span>${ic('next', 18)}</a>`).join('') || '<p class="sx-mute">No competitions are accepting entries right now.</p>'}</div></div></main></div>`; }

  /* who must be asked what */
  const needAge = r => ADM.activeCats(r).some(c => c.ageMin !== '' && c.ageMin != null) || (r.part.openAud || []).some(a => a === 'age' || a === 'children');
  const forChildren = r => (r.part.openAud || []).includes('children') || (SUW.ageRanged(r) && ADM.activeCats(r).every(c => +c.ageMax && +c.ageMax < 18));
  const minor = (r, age) => forChildren(r) || (age !== '' && age != null && +age < 18);
  const sms = () => V.config.channel === 'sms';
  const fullTo = to => /^\+94\d{9}$/.test(to) ? to.replace(/^\+94(\d{2})(\d{3})(\d{4})$/, '+94 $1 $2 $3') : to;
  const who = () => ({ by: st.p.name.trim(), pid: V.pidOf(st.to, st.p.name), age: st.p.age || '' });

  function page(r) { const s = SUW.status(r);
    if (s !== 'Open') return gate(r, s);
    if (st.done) return done(r);
    if (st.step === 2 && !V.session.get(r.id)) st.step = 0;
    [details, verify, upload][st.step](r);
    if (innerWidth <= 860 && st.moved) scrollTo({ top: 0 }); st.moved = false; }
  const goStep = (r, n) => { st.step = n; st.moved = true; page(r); };

  /* ---------- closed / upcoming / paused ---------- */
  function gate(r, s) { const notes = ADM.notesFor(r, 'upload');
    const m = s === 'Upcoming' ? [ic('clock', 30), 'up', 'Submissions open soon', `Entries open on <b>${esc(when(r.sub.open))}</b> (Sri Lanka time). Come back then to take part.`, '']
      : s === 'Closed' ? [ic('check', 30), 'closed', 'Submissions are now closed', `Entries closed on ${esc(when(r.sub.close))}. Thank you to everyone who took part.`, r.pub === 'Published' ? `<a class="sx-btn" href="${ADM.publicHref(r)}">${ic('photos', 18)}View the gallery</a>` : '']
      : [ic('info', 30), 'off', 'Online entries are paused', 'This competition is not accepting online entries at the moment. Please contact the organisers.', ''];
    frame(r, { inner: screen(m[0], m[1], m[2], m[3], m[4]) + (s === 'Upcoming' && notes.length ? `<div class="sx-guide"><h3>Before you enter</h3>${notes.slice(0, 3).map(n => `<div class="sx-gn">${ic('info', 15)}<div>${n.title ? `<b>${esc(n.title)}</b>` : ''}${ADM.fmtNote(n.text)}</div></div>`).join('')}</div>` : '') }); }

  /* ---------- Step 1 · Participant details ---------- */
  function check(r) { const p = st.p, age = needAge(r), E = {};
    if (!(p.name || '').trim()) E.name = 'Please enter the full name.';
    if (age && !(+p.age > 0)) E.age = 'Please enter the age.'; else if (age && SUW.ageRanged(r) && !ADM.eligibleCats(r, p.age).length) E.age = 'There is no category for this age.';
    if (minor(r, p.age) && !(p.guardian || '').trim()) E.guardian = 'Please enter the parent or guardian’s name.';
    if (!(sms() ? V.normMobile(p.to) : V.normEmail(p.to))) E.to = sms() ? 'Enter a Sri Lankan mobile number, e.g. 77 123 4567.' : 'Enter a valid e-mail address.';
    if (V.config.requireEmail && sms() && !V.normEmail(p.email)) E.email = 'Enter a valid e-mail address.';
    return E; }
  function details(r) { const p = st.p, age = needAge(r), E = st.err, kid = minor(r, p.age), C = age && p.age ? ADM.eligibleCats(r, p.age) : null, child = forChildren(r);
    const inp = (k, attrs) => `<input name="${k}" value="${esc(p[k] || '')}" ${attrs}${E[k] ? ` aria-invalid="true" aria-describedby="e-${k}"` : ''}>`;
    const fld = (k, label, icon, input, hint) => `<label class="sx-f${E[k] ? ' bad' : ''}" data-f="${k}"><span class="sx-l">${label}</span><span class="sx-in">${ic(icon, 18)}${input}</span>${E[k] ? `<small class="sx-e" id="e-${k}">${ic('alert', 13)}${esc(E[k])}</small>` : hint ? `<small class="sx-h">${hint}</small>` : ''}</label>`;
    const body = frame(r, { progress: 0, inner: `<form class="sx-form" id="sxForm" novalidate>
      <div class="sx-head"><h2>${child ? 'Who is entering?' : 'Let’s get started!'}</h2><p>${child ? 'Enter the child’s details to participate.' : 'Enter your details to participate.'}</p></div>
      ${fld('name', child ? 'Child’s full name' : 'Full name', 'user', inp('name', `placeholder="Enter ${child ? 'the child’s' : 'your'} full name" autocomplete="${child ? 'off' : 'name'}" required`))}
      ${age ? fld('age', child ? 'Child’s age' : 'Age', 'star', inp('age', 'type="number" inputmode="numeric" min="1" max="120" placeholder="Age in years" required'), C ? (C.length ? `Category: <b>${C.map(c => esc(c.name)).join(', ')}</b>` : '<b class="err">No category for this age</b>') : 'Used to choose the correct age category') : ''}
      ${kid ? fld('guardian', 'Parent or guardian’s name', 'users', inp('guardian', 'autocomplete="name" placeholder="Full name" required')) : ''}
      ${sms() ? fld('to', kid ? 'Parent or guardian’s mobile' : 'Mobile number', 'mobile', `<em class="sx-cc">+94</em>${inp('to', 'type="tel" inputmode="tel" autocomplete="tel-national" placeholder="7X XXX XXXX" required')}`, 'We’ll send a verification code to this number.')
        : fld('to', 'E-mail address', 'info', inp('to', 'type="email" inputmode="email" autocomplete="email" placeholder="name@example.com" required'), 'We’ll send a verification code to this address.')}
      ${V.config.requireEmail && sms() ? fld('email', 'E-mail address', 'info', inp('email', 'type="email" inputmode="email" autocomplete="email" placeholder="name@example.com" required')) : ''}
      ${kid ? `<p class="sx-tip">${ic('info', 14)}A parent or guardian enters on behalf of the child and gives consent. One mobile number can be used for each of your children.</p>` : ''}
      <button type="submit" class="sx-btn">Continue${ic('next', 18)}</button>
      <p class="sx-secure">${ic('lock', 14)}Secure mobile verification · your details are never shown publicly</p></form>` });
    const form = body.querySelector('form');
    const mark = (k, msg) => { const l = form.querySelector(`[data-f="${k}"]`); if (!l) return; const i = l.querySelector('input'); l.querySelector('.sx-e')?.remove();
      l.classList.toggle('bad', !!msg); l.querySelector('.sx-h')?.toggleAttribute('hidden', !!msg);
      if (msg) { l.insertAdjacentHTML('beforeend', `<small class="sx-e" id="e-${k}">${ic('alert', 13)}${esc(msg)}</small>`); i.setAttribute('aria-invalid', 'true'); i.setAttribute('aria-describedby', 'e-' + k); }
      else { i.removeAttribute('aria-invalid'); i.removeAttribute('aria-describedby'); } };
    form.oninput = e => { const k = e.target.name; st.p[k] = e.target.value; if (st.err[k]) { delete st.err[k]; mark(k, ''); }
      if (k === 'age') { clearTimeout(form._t); form._t = setTimeout(() => { const pos = e.target.selectionStart; details(r); const i = app.querySelector('[name=age]'); if (i) { i.focus(); try { i.setSelectionRange(pos, pos); } catch (er) {} } }, 500); } };
    /* errors appear only after the person leaves a field they typed in, or tries to continue */
    form.addEventListener('focusout', e => { const k = e.target.name; if (!k || !String(e.target.value).trim()) return; const m = check(r)[k]; if (m) { st.err[k] = m; mark(k, m); } });
    form.onsubmit = e => { e.preventDefault(); const E2 = check(r); st.err = E2;
      if (Object.keys(E2).length) { details(r); app.querySelector('[aria-invalid=true]')?.focus(); return; }
      const to = sms() ? V.normMobile(p.to) : V.normEmail(p.to), sess = V.session.get(r.id);
      if (sess && sess.to === to) { st.to = to; goStep(r, 2); } else { if (st.to !== to) { st.sent = false; st.code = ''; } st.to = to; st.state = ''; goStep(r, 1); } };   // a new contact must be verified again
  }

  /* ---------- Step 2 · CAPTCHA + one-time code ---------- */
  function verify(r) { const n = V.config.otp.length, proto = V.config.otp.provider === 'prototype' || V.config.captcha.provider === 'prototype';
    if (!st.ch) st.ch = V.captcha.challenge(); const cd = V.otp.cooldown(), ex = V.otp.expiresIn();
    if (st.sent && !ex && st.state !== 'ok') { st.state = 'expired'; }
    const to = `<b>${esc(fullTo(st.to).replace(/^(\+94 \d{2}) \d{3}/, '$1 •••'))}</b> <button type="button" class="sx-link" data-chg>Change ${sms() ? 'number' : 'address'}</button>`;
    const msg = st.msg ? `<p class="sx-alert" id="vMsg" role="alert">${ic('alert', 16)}<span>${esc(st.msg)}</span></p>` : '';
    const inner = st.state === 'ok' ? `<section class="sx-screen t-ok sx-verified"><span class="sx-badge">${ic('check', 30)}</span><h2>Verified</h2><p>Taking you to the upload step…</p></section>`
      : !st.sent ? `<div class="sx-head c"><span class="sx-badge">${shield}</span><h2>Verify it’s you</h2><p>We’ll send a ${n}-digit code to<br>${to}</p></div>
        <div class="sx-cap"><span class="sx-cap-ic">${ic('lock', 18)}</span><label><span>Security check</span><b>${esc(st.ch.q)}</b></label><input name="cap" inputmode="numeric" autocomplete="off" placeholder="Answer" aria-label="Security check answer: ${esc(st.ch.q)}"${st.msg ? ' aria-describedby="vMsg" aria-invalid="true"' : ''}></div>
        ${proto ? `<p class="sx-sim">${ic('alert', 13)}Simulated check (prototype) — no real security check or SMS is sent</p>` : ''}${msg}
        <div class="sx-acts"><button type="button" class="sx-btn ghost" data-prev>${ic('back', 18)}<span>Back</span></button><button type="button" class="sx-btn" data-go><span>Send verification code</span><i class="sx-spin"></i></button></div>`
      : `<div class="sx-head c"><span class="sx-badge">${ic('mobile', 30)}</span><h2>Enter verification code</h2><p>We sent a ${n}-digit code to<br>${to}</p></div>
        <div class="sx-otp${st.state === 'bad' ? ' bad' : ''}" role="group" aria-label="${n}-digit verification code">${Array.from({ length: n }, (_, i) => `<input inputmode="numeric" pattern="[0-9]*" maxlength="${i === 0 ? n : 1}" aria-label="Digit ${i + 1}" ${i === 0 ? 'autocomplete="one-time-code"' : 'autocomplete="off"'} value="${esc(st.otp[i] || '')}"${st.state === 'expired' ? ' disabled' : ''}>`).join('')}</div>
        <div class="sx-timers"><span class="sx-exp${st.state === 'expired' ? ' late' : ''}" data-exp>${ic('clock', 14)}${st.state === 'expired' ? 'This code has expired' : `Code expires in <b>${mmss(ex)}</b>`}</span>
          <span data-rs>${cd ? `Resend in <b data-cd>${cd}</b>s` : '<button type="button" class="sx-link" data-resend>Resend code</button>'}</span></div>
        ${st.code && st.state !== 'expired' ? `<div class="sx-dev" role="note"><small>Prototype SMS — no real message is sent</small><span>Your code is <b>${esc(st.code)}</b></span><button type="button" class="sx-link" data-fill>Use this code</button></div>` : ''}${msg}
        <div class="sx-acts"><button type="button" class="sx-btn ghost" data-prev>${ic('back', 18)}<span>Back</span></button><button type="button" class="sx-btn" data-go${st.state === 'expired' ? ' disabled' : ''}>${ic('check', 18)}<span>Verify &amp; Continue</span><i class="sx-spin"></i></button></div>`;
    const body = frame(r, { progress: 1, inner: `<div class="sx-ver">${inner}</div>` });
    if (st.state === 'ok') return;
    const boxes = [...body.querySelectorAll('.sx-otp input')], sync = () => { st.otp = boxes.map(b => b.value).join(''); boxes.forEach(b => b.classList.toggle('fill', !!b.value)); };
    const fill = v => { v.split('').slice(0, n).forEach((d, j) => { boxes[j].value = d; }); sync(); (boxes[Math.min(n - 1, v.length)] || boxes[n - 1]).focus(); if (v.length >= n) go(); };
    boxes.forEach((b, i) => {
      b.oninput = () => { if (st.state === 'bad') { st.state = ''; body.querySelector('.sx-otp').classList.remove('bad'); }
        const v = b.value.replace(/\D/g, ''); if (v.length > 1) { boxes[i].value = ''; return fill((st.otp.slice(0, i) + v).slice(0, n)); }   // paste or SMS autofill into any box
        b.value = v; if (v && boxes[i + 1]) boxes[i + 1].focus(); sync(); if (st.otp.length === n) go(); };
      b.onkeydown = e => { if (e.key === 'Backspace' && !b.value && boxes[i - 1]) { boxes[i - 1].focus(); boxes[i - 1].value = ''; sync(); e.preventDefault(); } else if (e.key === 'ArrowLeft' && boxes[i - 1]) boxes[i - 1].focus(); else if (e.key === 'ArrowRight' && boxes[i + 1]) boxes[i + 1].focus(); else if (e.key === 'Enter') go(); };
      b.onfocus = () => b.select();
      b.onpaste = e => { const v = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, n); if (!v) return; e.preventDefault(); fill(v); }; });
    sync();
    const capI = body.querySelector('[name=cap]'); if (capI) capI.onkeydown = e => { if (e.key === 'Enter') go(); };
    (boxes.find(b => !b.value && !b.disabled) || capI)?.focus({ preventScroll: true });
    clearInterval(st.tick); if (st.sent) st.tick = setInterval(() => { const c = V.otp.cooldown(), x = V.otp.expiresIn(), rs = body.querySelector('[data-rs]'), xe = body.querySelector('[data-exp]');
      if (rs) rs.innerHTML = c ? `Resend in <b data-cd>${c}</b>s` : '<button type="button" class="sx-link" data-resend>Resend code</button>';
      if (!x) { clearInterval(st.tick); st.msg = ''; return verify(r); } if (xe) xe.innerHTML = `${ic('clock', 14)}Code expires in <b>${mmss(x)}</b>`; }, 1000);
    let busy = false; const btn = body.querySelector('[data-go]');
    async function go() { if (busy || !btn || btn.disabled) return; busy = true; st.msg = ''; btn.classList.add('busy'); btn.setAttribute('aria-busy', 'true');
      try { if (!st.sent) { const a = capI ? capI.value : ''; if (!V.captcha.check(st.ch, a)) { st.msg = a.trim() ? 'That answer is not correct — please try the new question.' : 'Please answer the security check.'; st.ch = V.captcha.challenge(); return verify(r); }
          const res = await V.otp.send(st.to); if (res.ok) { Object.assign(st, { sent: true, code: res.prototypeCode || '', otp: '', state: '' }); } else st.msg = res.msg || `Please wait ${res.wait} seconds before requesting another code.`; return verify(r); }
        if (st.otp.length !== n) { st.msg = `Enter all ${n} digits.`; return verify(r); }
        await new Promise(x => setTimeout(x, 350));
        const res = await V.otp.verify(st.to, st.otp);
        if (!res.ok) { st.msg = res.msg; st.otp = ''; st.state = 'bad'; if (/new code|expired/i.test(res.msg)) { Object.assign(st, { sent: false, code: '', state: '' }); st.ch = V.captcha.challenge(); } return verify(r); }
        V.session.start(r.id, { to: st.to, name: st.p.name }); clearInterval(st.tick); Object.assign(st, { sent: false, code: '', otp: '', ch: null, state: 'ok' }); verify(r);
        setTimeout(() => { st.state = ''; goStep(r, 2); }, 900); } finally { busy = false; btn.classList.remove('busy'); btn.removeAttribute('aria-busy'); } }
    body.onclick = async e => { const t = e.target.closest('[data-go],[data-prev],[data-chg],[data-resend],[data-fill]'); if (!t) return;
      if ('go' in t.dataset) go();
      else if ('fill' in t.dataset) { st.otp = ''; boxes.forEach(b => { b.value = ''; }); fill(st.code); }
      else if ('prev' in t.dataset || 'chg' in t.dataset) { st.msg = ''; clearInterval(st.tick); goStep(r, 0); setTimeout(() => app.querySelector('[name=to]')?.focus(), 0); }
      else if ('resend' in t.dataset) { const res = await V.otp.send(st.to); st.msg = res.ok ? '' : res.msg || ''; if (res.ok) Object.assign(st, { code: res.prototypeCode || '', otp: '', state: '' }); verify(r); } };
  }

  /* ---------- Step 3 · upload workspace (shared with the employee portal) ---------- */
  function upload(r) { const w = who(), kid = minor(r, w.age), sess = V.session.get(r.id), a = SUW.allowance(r, w);
    if (a && a.max && a.left <= 0) return limit(r, w, a);
    const body = frame(r, { progress: 2, wide: true, inner: '<div id="sxWs"></div><div class="sx-bar" id="sxBar"></div>' }), el = body.querySelector('#sxWs');
    const ws = SUW.mount(el, { r, w, bar: body.querySelector('#sxBar'), source: 'Public submission', submitLabel: 'Submit Entry', refPrefix: 'COMP',
      extra: { guardian: (st.p.guardian || '').trim(), contactMasked: V.mask(st.to) },
      consents: [['pub', 'I consent to this entry being published in the SLIC General gallery if it is selected.'], ['own', 'This is the participant’s own original work.'], ...(kid ? [['guardian', `I am the parent or guardian of ${w.by} and I give consent for this entry.`]] : [])],
      summary: () => `<div class="suw-who-h">${ic('check', 15)}<b>Participant verified</b></div><label class="suw-f suw-who-name"><span>Full name</span><input data-pname value="${esc(st.p.name || w.by)}" autocomplete="off" maxlength="90"><small>${ic('info', 12)} This is the participant’s name for the competition, as it may appear with the entry.</small></label><dl>${w.age ? `<div><dt>Age</dt><dd>${esc(w.age)} years</dd></div>` : ''}${kid && st.p.guardian ? `<div><dt>Guardian</dt><dd>${esc(st.p.guardian)}</dd></div>` : ''}<div><dt>${sms() ? 'Mobile' : 'E-mail'}</dt><dd>${esc(fullTo(sess ? sess.to : st.to))}</dd></div></dl>`,
      onPrev: () => goStep(r, 0),
      onDone: res => { st.done = res; st.moved = true; page(r); } });
    /* the participant's name can be corrected here (same verified contact); limits follow the participant */
    el.addEventListener('input', e => { if (!('pname' in e.target.dataset)) return; st.p.name = e.target.value; Object.assign(w, { by: e.target.value.trim(), pid: V.pidOf(st.to, e.target.value) }); });
    el.addEventListener('change', e => { if (!('pname' in e.target.dataset)) return; if (!e.target.value.trim()) { e.target.value = w.by = st.p.name = (st.p.name || '').trim() || 'Participant'; } ws.redraw(); }); }
  const another = () => { st.done = null; st.p = { to: st.p.to, guardian: st.p.guardian }; st.err = {}; };
  function limit(r, w, a) { const body = frame(r, { progress: 2, inner: screen(ic('award', 30), 'up', 'All entries used', `<b>${esc(w.by)}</b> has already submitted ${a.max} of ${a.max} ${a.max === 1 ? 'entry' : 'entries'} allowed for this competition.`,
      `<button type="button" class="sx-btn" data-other>${ic('users', 18)}Enter another participant</button><a class="sx-btn ghost" href="${compHref(r)}">View Competition</a>`) });
    body.onclick = e => { if (e.target.closest('[data-other]')) { another(); goStep(r, 0); } }; }

  /* ---------- confirmation ---------- */
  function done(r) { const d = st.done, w = who(), a = SUW.allowance(ADM.ensurePart(ADM.store.get('competition', r.id)), w), more = a && (!a.max || a.left > 0) && ADM.subStatus(r) === 'Open';
    const conf = Array.from({ length: 14 }, (_, i) => `<i style="--x:${(i * 37) % 100}%;--d:${(i % 5) * 0.12}s;--c:${['var(--acc)', '#EF4056', '#F6B73C', '#2FB487', '#5AA9E6'][i % 5]}"></i>`).join('');
    const body = frame(r, { inner: `<section class="sx-done"><div class="sx-conf" aria-hidden="true">${conf}</div>
      <span class="sx-tick" aria-hidden="true"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24"/><path d="m15 27 7.5 7.5L38 19"/></svg></span>
      <h2>Your entry has been submitted!</h2><p class="sx-done-c">${esc(r.name)}</p>
      <dl class="sx-sum"><div><dt>Reference</dt><dd class="mono">${esc(d.ref)}</dd></div><div><dt>${d.n === 1 ? 'Photograph' : 'Photographs'} submitted</dt><dd>${d.n}</dd></div><div><dt>Status</dt><dd><span class="sx-pend">${ic('clock', 13)}Awaiting review</span></dd></div></dl>
      ${d.failed ? `<p class="sx-alert">${ic('alert', 16)}<span>${d.failed} could not be submitted — you can try them again.</span></p>` : ''}
      <p class="sx-mute">The competition team reviews every entry before anything is published.</p>
      <div class="sx-acts col">${more ? `<button type="button" class="sx-btn" data-again>${ic('plus', 18)}Submit Another Entry</button>` : ''}<a class="sx-btn${more ? ' ghost' : ''}" href="${compHref(r)}">View Competition</a>
        <button type="button" class="sx-link" data-other>Enter another participant</button></div></section>` });
    body.onclick = e => { if (e.target.closest('[data-again]')) { st.done = null; goStep(r, 2); } else if (e.target.closest('[data-other]')) { another(); goStep(r, 0); } }; }

  /* phones: keep the focused field visible above the keyboard */
  addEventListener('focusin', e => { if (innerWidth <= 860 && e.target.matches('.sx input')) setTimeout(() => e.target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 280); });
  addEventListener('hashchange', route);
  route();
})();
