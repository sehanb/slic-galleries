/* SLIC General — Gallery Administration · mobile navigation (phones only; styles in css/admin-mobile.css)
   App-style bottom bar: Home · Events · Approvals (pending count) · Upload (prominent) · More. "More" opens a sheet with
   Competitions, Website Content, Settings, the public website and log out. Desktop keeps the sidebar. */
(function () {
  const { ic, esc } = ADM;
  const TABS = [['Home', 'dashboard', 'dashboard'], ['Events', 'events', 'events'], ['Approvals', 'approvals/events', 'check'], ['Upload', 'upload', 'upload'], ['More', '', 'menu']];
  const APPR = [['Event Approvals', '#/approvals/events', 'photos'], ['Competition Approvals', '#/approvals/competitions', 'award']];
  const MORE = [['Competitions', '#/competitions', 'competitions'], ['Website Content', '#/homepage', 'homepage'], ['Settings', '#/settings', 'settings']];
  const shell = ADM.shell;
  ADM.shell = (section, crumbs, body) => {
    const content = shell(section, crumbs, body), root = content.closest('.adm'), n = ADM.pending();
    const inMore = ['competitions', 'homepage', 'settings'].includes(section);
    root.insertAdjacentHTML('beforeend', `<nav class="a-mnav" aria-label="Main">${TABS.map(([t, r, i]) => r
      ? `<a href="#/${r}" class="${section === r.split('/')[0] ? 'on' : ''}${r === 'upload' ? ' up' : ''}"${section === r.split('/')[0] ? ' aria-current="page"' : ''}${r.startsWith('approvals') ? ' data-mapr' : ''}><span>${ic(i, 22)}${r.startsWith('approvals') && n ? `<em class="a-badge">${n}</em>` : ''}</span>${t}</a>`
      : `<button class="${inMore ? 'on' : ''}" data-mmore aria-haspopup="dialog"><span>${ic(i, 22)}</span>${t}</button>`).join('')}</nav>`);
    root.querySelector('[data-mmore]').onclick = () => {
      const s = document.createElement('div'); s.className = 'a-sheet-bg adm-layer';
      s.innerHTML = `<div class="a-sheet" role="dialog" aria-modal="true" aria-label="More"><i class="a-grab"></i>
        <div class="a-sheet-user"><i class="a-av">${esc(ADM.user.initials)}</i><span><b>${esc(ADM.user.name)}</b><small>${esc(ADM.user.unit)}</small></span></div>
        <p class="a-sheet-proto">Prototype — approvals, judging and publishing are stored in this browser only.</p>
        <details class="a-sheet-grp"${section === 'approvals' ? ' open' : ''}><summary>${ic('check', 20)}Approvals<i>${ic('down', 16)}</i></summary>${APPR.map(([t, h, i]) => `<a href="${h}" class="sub">${ic(i, 18)}${t}</a>`).join('')}</details>${MORE.map(([t, h, i]) => `<a href="${h}">${ic(i, 20)}${t}</a>`).join('')}
        <a href="index.html" target="_blank" rel="noopener">${ic('external', 20)}View public website</a><button data-out>${ic('logout', 20)}Log out</button></div>`;
      const close = () => s.remove();
      s.onclick = e => { if (e.target === s || e.target.closest('a')) close(); if (e.target.closest('[data-out]')) { close(); document.getElementById('aLogout').click(); } };
      document.body.appendChild(s); s.querySelector('a').focus();
    };
    return content;
  };
})();
