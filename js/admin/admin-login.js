/* SLIC General — Admin Portal sign-in (admin.html#/login?next=/<admin route>)
   AdminLoginPage: split corporate design (css/auth-admin.css; phones: css/auth-admin.mobile.css) around the shared sign-in
   panel (js/auth/auth-ui.js · js/auth/auth.js, portal 'admin'). No sidebar or navigation is shown until a session exists.
   Only employees with an administration role in the employee master can sign in here; the page the person asked for is
   restored only when their roles allow it (otherwise the Admin Dashboard). In production the server repeats every role
   check on each protected operation — these screens only decide what to show. */
(function () {
  const { esc } = SLIC, app = document.getElementById('app');
  const NEED = { approvals: 'review', create: 'create', upload: 'upload', homepage: 'homepage', 'website-content': 'homepage', settings: 'settings' };
  const allowed = next => { const [path] = next.slice(1).split('?'), p = path.split('/');
    return !NEED[p[0]] || ADM.can(NEED[p[0]]); };
  ADM.userFrom = e => ({ id: e.id, name: e.name, initials: e.initials || AUTH.initials(e.name), unit: [e.branch, e.dept].filter(Boolean).join(' · '), roles: e.roles.slice() });

  const pattern = `<svg class="al-geo" viewBox="0 0 600 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs>
      <pattern id="alGrid" width="44" height="44" patternUnits="userSpaceOnUse"><path d="M44 0H0v44" fill="none" stroke="rgba(255,255,255,.055)" stroke-width="1"/></pattern>
      <linearGradient id="alLine" x1="0" x2="1"><stop offset="0" stop-color="#2EC4D6" stop-opacity="0"/><stop offset=".5" stop-color="#2EC4D6" stop-opacity=".55"/><stop offset="1" stop-color="#2EC4D6" stop-opacity="0"/></linearGradient></defs>
      <rect width="600" height="800" fill="url(#alGrid)"/>
      <g fill="none" stroke="rgba(255,255,255,.12)"><circle cx="470" cy="170" r="150"/><circle cx="470" cy="170" r="96"/><path d="M-20 640 300 470l320 170"/><path d="M-20 700 300 530l320 170" stroke="url(#alLine)" stroke-width="1.5"/></g>
      <g fill="rgba(46,196,214,.18)"><rect x="380" y="560" width="120" height="120" rx="18" transform="rotate(45 440 620)"/><rect x="60" y="120" width="56" height="56" rx="10" transform="rotate(45 88 148)" fill="rgba(239,64,86,.22)"/></g></svg>`;
  const shield = `<svg class="al-ill" viewBox="0 0 96 96" aria-hidden="true"><defs><linearGradient id="alSh" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#BFE8F0"/></linearGradient></defs>
      <path d="M48 10 20 21v21c0 19 12 34 28 40 16-6 28-21 28-40V21z" fill="url(#alSh)" opacity=".95"/><path d="m36 47 8.5 8.5L61 39" fill="none" stroke="#007F98" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  ADM.loginPage = (q, ended) => {
    const next = AUTH.safeNext('admin', q.next);
    document.title = 'Sign in — SLIC General Gallery Administration';
    document.body.classList.add('al-body');
    app.innerHTML = `<div class="al">
      <section class="al-vis">${pattern}<i class="al-glow" aria-hidden="true"></i>
        <div class="al-top"><span class="al-chip"><img src="images/branding/slic-logo.png" alt="SLIC General"></span>${shield}</div>
        <div class="al-copy"><small>SLIC General</small><h1>Gallery Administration</h1><p>Manage events, review submissions and celebrate the moments that matter.</p></div>
        <ul class="al-feat" aria-label="In the admin portal">
          <li>${ADM.ic('events', 18)}<span>Events &amp; competitions</span></li><li>${ADM.ic('eye', 18)}<span>Review &amp; judging</span></li><li>${ADM.ic('publish', 18)}<span>Gallery publishing</span></li></ul>
      </section>
      <main class="al-side"><div class="al-card">
        <img class="al-logo" src="images/branding/slic-logo.png" alt="SLIC General">
        <div class="au-panel" id="auPanel"></div>
      </div></main></div>`;
    AUTH_UI.mount(app.querySelector('#auPanel'), { portal: 'admin', title: 'Sign in', ended,
      destination: 'the Admin Dashboard', onDone: () => { document.body.classList.remove('al-body'); const s = AUTH.session('admin');
        ADM.user = ADM.userFrom(AUTH.employee(s.empId)); ADM.store.load(); location.replace('#' + (allowed(next) ? next : '/dashboard')); } });
  };

  /* gate used by the admin router: returns true when the page may render */
  ADM.authGate = (parts, q) => {
    const s = AUTH.session('admin');
    if (parts[0] === 'login') { if (s) { location.replace('#' + AUTH.safeNext('admin', q.next)); return false; } ADM.loginPage(q, AUTH.endedReason('admin')); return false; }
    if (!s) { const want = location.hash.replace(/^#/, '') || '/dashboard', reason = AUTH.endedReason('admin');
      history.replaceState(null, '', '#/login?next=' + encodeURIComponent(AUTH.safeNext('admin', want))); ADM.loginPage({ next: want }, reason); return false; }
    document.body.classList.remove('al-body'); ADM.user = ADM.userFrom(AUTH.employee(s.empId)); return true;
  };
  ADM.signOut = () => { AUTH.signOut('admin'); location.replace('#/login'); };
  AUTH.watch('admin', reason => { const want = AUTH.safeNext('admin', location.hash.replace(/^#/, '')); ADM.dirty = false;
    history.replaceState(null, '', '#/login?next=' + encodeURIComponent(want)); ADM.loginPage({ next: want }, reason); });
})();
