/* SLIC General — Employee Uploads portal · phone chrome (styles: css/portal.mobile.css; hidden on larger screens)
   Compact header (back · logo · profile), bottom navigation (Home · Events · Upload · Competitions · My Entries) with Upload
   as the central action, the Upload choice sheet and the profile sheet. During an upload the bottom navigation is replaced by
   the workspace's own submission bar (portal.js marks that with body.ep-ws). Loaded before portal.js. */
(function () {
  const { ic } = ADM, esc = SLIC.esc, P = window.PORTAL = window.PORTAL || {};
  const TABS = [['Home', 'dashboard', 'homepage'], ['Events', 'events', 'events'], ['Upload', '', 'upload'], ['Competitions', 'entry', 'award', 'Internal Competitions'], ['My Entries', 'history', 'photos']];

  P.mHead = (o = {}) => { const e = P.me && P.me();
    return `<header class="ep-mhead">${o.back ? `<a class="ep-mbtn" href="${o.back}" aria-label="Back">${ic('back', 20)}</a>` : '<span class="ep-mbtn" aria-hidden="true"></span>'}
      <a class="ep-mlogo" href="#/dashboard" aria-label="SLIC General — Employee Uploads home"><img src="images/branding/slic-logo.png" alt="SLIC General"></a>
      ${e ? `<button type="button" class="ep-mbtn ep-av" data-profile aria-label="Profile: ${esc(e.name)}">${esc(P.initials(e.name))}</button>` : '<span class="ep-mbtn" aria-hidden="true"></span>'}</header>`; };
  P.mNav = active => `<nav class="ep-mnav" aria-label="Main">${TABS.map(([t, r, i, full]) => r
      ? `<a href="#/${r}" class="${r === active ? 'on' : ''}"${r === active ? ' aria-current="page"' : ''}${full ? ` aria-label="${full}"` : ''}><span>${ic(i, 21)}</span>${t}</a>`
      : `<button type="button" class="up${active === 'upload' ? ' on' : ''}" data-upsheet aria-haspopup="dialog" aria-label="Upload"><span>${ic('camera', 22)}</span>${t}</button>`).join('')}</nav>`;

  /* bottom sheet helper */
  const sheet = (html, label, cls = '') => { const s = document.createElement('div'); s.className = 'ep-sheet-bg suw-root'; s.innerHTML = `<div class="ep-sheet ${cls}" role="dialog" aria-modal="true" aria-label="${label}"><i class="ep-grab" aria-hidden="true"></i>${html}</div>`;
    const close = () => { s.classList.add('out'); setTimeout(() => s.remove(), 160); removeEventListener('keydown', k); }, k = e => { if (e.key === 'Escape') close(); };
    s.onclick = e => { if (e.target === s || e.target.closest('a,[data-close]')) close(); }; addEventListener('keydown', k); document.body.appendChild(s); (s.querySelector('a,button') || s).focus(); return { el: s, close }; };

  P.sheet = sheet;
  P.uploadSheet = () => sheet(`<h2>What would you like to do?</h2><div class="ep-choice">
      <a href="#/upload"><span class="ep-ci">${ic('camera', 24)}</span><b>Upload Event Photos</b><small>Photographs from an event you took part in</small></a>
      <a href="#/entry"><span class="ep-ci c">${ic('award', 24)}</span><b>Submit Competition Entry</b><small>Enter an internal competition</small></a></div>`, 'Upload');
  P.profile = () => { const e = P.me(); if (!e) return;
    const s = sheet(`<div class="ep-prof"><span class="ep-av lg">${esc(P.initials(e.name))}</span><b>${esc(e.name)}</b>${e.empNo ? `<small>Employee no. ${esc(e.empNo)}</small>` : ''}</div>
      <dl class="ep-prof-d"><div><dt>Branch</dt><dd>${esc(e.branch || '—')}</dd></div>${PORTAL.regionOf(e) ? `<div><dt>Region</dt><dd>${esc(PORTAL.regionOf(e))}</dd></div>` : ''}<div><dt>Department</dt><dd>${esc(e.dept || '—')}</dd></div></dl>
      <a class="ep-prof-l" href="#/history">${ic('photos', 18)}My Entries</a><button type="button" class="ep-prof-l out" data-out>${ic('logout', 18)}Log out <small>(prototype)</small></button>`, 'Profile');
    s.el.querySelector('[data-out]').onclick = () => { s.close(); P.signOut(); }; };
  document.addEventListener('click', e => { if (e.target.closest('[data-upsheet]')) P.uploadSheet(); });
})();
