/* SLIC General — Employee Uploads sign-in (portal.html#/login?next=/<portal route>)
   EmployeeLoginPage: a welcoming photographic design (css/auth-employee.css; phones: css/auth-employee.mobile.css) around
   the shared sign-in panel (js/auth/auth-ui.js · js/auth/auth.js, portal 'employee').
   Photos: only published gallery photographs (SLIC.PHOTOS, featured first) — never pending, rejected or private uploads.
   Arriving from an event / internal-competition QR code (next=/upload?event=… or /entry?competition=…), the page shows that
   event's cover, name and closing date (portal.js decides what may be shown) and returns there after sign-in. */
(function () {
  const P = window.PORTAL = window.PORTAL || {}, esc = AUTH_UI.esc, app = document.getElementById('app');
  const photos = () => { const L = (SLIC.PHOTOS || []).filter(p => p.published); return L.filter(p => p.featured).concat(L.filter(p => !p.featured)).slice(0, 6); };
  let rot = 0;

  P.loginPage = (next, ended) => {
    clearInterval(rot); document.title = 'Sign in — SLIC General Employee Uploads';
    document.body.classList.add('el-body'); document.body.classList.remove('ep-ws', 'ep-home');
    const qr = P.qrPreview ? P.qrPreview(next) : null, ph = photos();
    const main = qr && qr.cover ? [{ src: qr.cover, cap: qr.name }] : ph.map(p => ({ src: SLIC.src(p.id), cap: p.eventName }));
    const side = ph.slice(qr ? 0 : 1, qr ? 2 : 3);
    app.innerHTML = `<div class="el${qr ? ' el-qr' : ''}">
      <section class="el-vis">
        <div class="el-stage" aria-hidden="true">${main.map((m, i) => `<img src="${esc(m.src)}" alt="" class="${i ? '' : 'on'}" decoding="async"${i ? ' loading="lazy"' : ''}>`).join('')}</div>
        <i class="el-shade" aria-hidden="true"></i>
        <span class="el-chip"><img src="images/branding/slic-logo.png" alt="SLIC General"></span>
        ${side.length ? `<div class="el-tiles" aria-hidden="true">${side.map(p => `<img src="${esc(SLIC.src(p.id, true))}" alt="" loading="lazy">`).join('')}</div>` : ''}
        <div class="el-copy">${qr ? `<small>${qr.kind === 'event' ? 'Event' : 'Internal competition'}</small><h1>${esc(qr.name)}</h1><p>Sign in to participate.</p>`
          : `<small>Employee Uploads</small><h1>Share Your Moments. <br><em>Celebrate Together.</em></h1><p>Capture memories, participate in events and be part of the SLIC General story.</p>`}
          <span class="el-cap" data-cap>${esc((main[0] || {}).cap || '')}</span></div>
      </section>
      <main class="el-side"><div class="el-card">
        <img class="el-logo" src="images/branding/slic-logo.png" alt="SLIC General">
        ${qr ? `<div class="el-pre">${qr.cover ? `<img src="${esc(qr.thumb)}" alt="">` : ''}<span><small>${qr.kind === 'event' ? 'Event' : 'Internal competition'}</small><b>${esc(qr.name)}</b><em>${esc(qr.when)}</em><i>Sign in to participate</i></span></div>` : ''}
        <div class="au-panel" id="auPanel"></div>
      </div></main></div>`;
    AUTH_UI.mount(app.querySelector('#auPanel'), { portal: 'employee', title: 'Employee Uploads', sub: qr ? 'Sign in to participate.' : '',
      ended, destination: qr ? qr.name : 'Employee Uploads',
      onDone: () => { clearInterval(rot); document.body.classList.remove('el-body'); location.replace('#' + next); } });
    /* slow photograph cross-fade (not when reduced motion is preferred) */
    const imgs = [...app.querySelectorAll('.el-stage img')], cap = app.querySelector('[data-cap]');
    if (imgs.length > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches) { let i = 0;
      rot = setInterval(() => { if (!document.body.classList.contains('el-body')) return clearInterval(rot);
        imgs[i].classList.remove('on'); i = (i + 1) % imgs.length; imgs[i].classList.add('on'); cap.textContent = main[i].cap || ''; }, 7000); }
  };
  P.leaveLogin = () => { clearInterval(rot); document.body.classList.remove('el-body'); };
})();
