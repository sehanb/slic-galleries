/* SLIC General — Gallery Administration · Settings
   Three tabs: Users & Permissions · Categories (main event / competition categories) · General Settings (public website filters).
   Departments, regions and branches stay in their master data files and are still used everywhere; they just aren't edited here.
   Prototype: categories and site settings are saved in this browser (SLIC.CAT_KEY / SLIC.SITE_KEY, read by js/common.js);
   production keeps them in the settings API so every visitor gets them. */
(function () {
  const { esc, ic } = ADM;
  const TABS = [['users', 'Users & Permissions', 'users'], ['categories', 'Categories', 'tag'], ['general', 'General Settings', 'settings']];
  const COLORS = ['#155E91', '#007F98', '#2F855A', '#B7791F', '#C05621', '#EF4056', '#9F3A8C', '#3B5BDB', '#4A5568', '#5B7385'];
  const ICONS = ['briefcase', 'lamp', 'trophy', 'heart', 'award', 'palette', 'users', 'book', 'star', 'camera', 'globe', 'tag'];
  const key = n => String(n || '').trim().toLowerCase();
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { ADM.toast('Could not save in this browser.', 'bad'); return false; } };

  /* main categories: SLIC.mainCategories() plus any name already used by a record in the admin store (no association is lost) */
  ADM.categories = () => SLIC.mainCategories(ADM.store.all().map(r => r.category));
  const usage = name => { const k = key(name), r = ADM.store.all().filter(x => key(x.category) === k);
    return { ev: r.filter(x => x.kind === 'event').length, cp: r.filter(x => x.kind === 'competition').length }; };
  /* searchable category picker for the event / competition forms: active categories only, plus the record's current one */
  ADM.categoryField = (current, attr) => { const L = ADM.categories().filter(c => c.active || key(c.name) === key(current));
    return `<input ${attr} value="${esc(current || '')}" list="cfCat" placeholder="Search categories" autocomplete="off"><datalist id="cfCat">${L.map(c => `<option value="${esc(c.name)}">`).join('')}</datalist>`; };
  ADM.categoryError = (v, current) => { const c = ADM.categories().find(x => key(x.name) === key(v));
    return !String(v || '').trim() ? 'Choose a category.' : !c ? 'Choose a category from the list.' : !c.active && key(v) !== key(current) ? 'This category is inactive.' : ''; };

  const head = (icon, title, tone, extra = '') => `<div class="st-h st-${tone}"><span class="st-hi">${ic(icon, 18)}</span><h3>${title}</h3>${extra}</div>`;
  const ST = { q: '', edit: null, draft: null };

  ADM.pages.settings = p => {
    if (p[0] === 'profile' || p[0] === 'regions' || p[0] === 'departments') { location.replace('#/settings'); return; }   // removed pages
    const tab = TABS.some(t => t[0] === p[0]) ? p[0] : 'users';
    const roleName = r => (ADM.ROLES.find(x => x[0] === r) || [, r])[1];
    const panes = {
      users: () => `<section class="a-card">${head('users', 'Users &amp; Permissions', 'blue', `<button class="a-btn sm" data-proto>${ic('plus', 16)}Add user</button>`)}
        <div class="a-table-wrap"><table class="a-table"><thead><tr><th>Name</th><th>Unit</th><th>Roles</th><th></th></tr></thead><tbody>${ADM.USERS.map(([i, n, u, R]) => `<tr><td data-l="Name"><span class="a-name"><i class="a-av">${i}</i><b>${n}</b></span></td><td data-l="Unit">${u}</td><td data-l="Roles"><div class="a-chips">${R.map(r => `<span class="a-chip">${roleName(r)}</span>`).join('')}</div></td><td class="a-row-act"><button class="a-btn ghost sm" data-proto>Edit roles</button></td></tr>`).join('')}</tbody></table></div></section>
        <section class="a-card">${head('lock', 'What each role can do', 'teal')}<div class="a-table-wrap"><table class="a-table compact"><thead><tr><th>Action</th>${ADM.ROLES.map(([, n]) => `<th class="c">${n}</th>`).join('')}</tr></thead><tbody>
          ${[['Create and edit events and competitions', 'MM--'], ['Review photographs and competition entries', 'MMM-'], ['Select winners', 'MMM-'], ['Publish and unpublish galleries', 'M--M'], ['Manage the homepage', 'M--M'], ['Manage users, categories and settings', 'M---']].map(([a, s]) => `<tr><td>${a}</td>${[...s].map(x => `<td class="c">${x === 'M' ? ic('check', 16) : '<span class="a-zero">—</span>'}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`,
      categories: () => `<section class="a-card st-cats">${head('tag', 'Main Categories', 'violet')}
        <div class="st-bar"><label class="a-search st-q">${ic('search', 16)}<input type="search" id="stQ" placeholder="Search categories" value="${esc(ST.q)}" aria-label="Search categories"></label>
          <button class="a-btn sm" data-cat-add>${ic('plus', 16)}Add Category</button></div>
        <div id="stList" class="st-list">${catList()}</div></section>`,
      general: () => { const s = SLIC.siteSettings();
        const tg = (k, t, d) => `<label class="st-tg"><span><b>${t}</b><small>${d}</small></span><input type="checkbox" role="switch" data-site="${k}"${s[k] ? ' checked' : ''}><i aria-hidden="true"></i><em>${s[k] ? 'On' : 'Off'}</em></label>`;
        return `<section class="a-card">${head('globe', 'Public Website Settings', 'teal')}<div class="st-tgs">
          ${tg('showDeptFilter', 'Show Department Filter', 'Department filter on public gallery and search pages')}
          ${tg('showCategoryFilter', 'Show Category Filter', 'Main category filter on public event and competition pages')}</div>
          <div class="st-save"><button class="a-btn" data-site-save>${ic('check', 16)}Save Settings</button></div></section>`; }
    };
    const c = ADM.shell('settings', [['Settings', '#/settings']], `${ADM.head('Settings', '')}
      <nav class="a-tabs st-tabs" role="tablist">${TABS.map(([k, n, i]) => `<a role="tab" href="#/settings/${k}" class="${tab === k ? 'on' : ''}" aria-selected="${tab === k}">${ic(i, 16)}<span>${n}</span></a>`).join('')}</nav>${panes[tab]()}`);
    const redraw = () => { const L = c.querySelector('#stList'); if (L) L.innerHTML = catList(); const f = L && L.querySelector('[data-cf=name]'); if (f) f.focus(); };

    c.addEventListener('click', async e => {
      if (e.target.closest('[data-proto]')) return ADM.toast('Not connected in this prototype — user changes need the HR directory and server.', 'warn');
      if (e.target.closest('[data-site-save]')) { const v = SLIC.siteSettings(); c.querySelectorAll('[data-site]').forEach(x => { v[x.dataset.site] = x.checked; });
        if (save(SLIC.SITE_KEY, v)) { ADM.store.log('Updated public website settings'); ADM.toast('Settings saved. Prototype: applies to the public website in this browser.'); } return; }
      const t = e.target.closest('[data-cat-add],[data-cat-edit],[data-cat-cancel],[data-cat-save],[data-cat-mv],[data-cat-del],[data-cat-col],[data-cat-ic]'); if (!t) return;
      const d = t.dataset, L = ADM.categories();
      if (d.catAdd != null) { ST.edit = 'new'; ST.draft = { name: '', color: COLORS[L.length % COLORS.length], icon: 'tag', active: true }; ST.q = ''; const q = c.querySelector('#stQ'); if (q) q.value = ''; }
      else if (d.catEdit) { const x = L.find(y => y.id === d.catEdit); ST.edit = x.id; ST.draft = { ...x }; }
      else if (d.catCancel != null) { ST.edit = null; ST.draft = null; }
      else if (d.catCol) { ST.draft.name = c.querySelector('[data-cf=name]').value; ST.draft.color = d.catCol; }
      else if (d.catIc) { ST.draft.name = c.querySelector('[data-cf=name]').value; ST.draft.icon = d.catIc; }
      else if (d.catSave != null) {
        const name = c.querySelector('[data-cf=name]').value.trim().replace(/\s+/g, ' ');
        if (!name) return err('Enter a category name.');
        if (L.some(x => x.id !== ST.edit && key(x.name) === key(name))) return err('A category with this name already exists.');
        if (ST.edit === 'new') { L.push({ ...ST.draft, id: 'cat-' + Date.now().toString(36), name }); ADM.store.log('Added category ' + name); }
        else { const x = L.find(y => y.id === ST.edit), old = x.name;
          if (key(old) !== key(name) || old !== name) ADM.store.all().filter(r => key(r.category) === key(old)).forEach(r => { r.category = name; ADM.store.put(r); });   // keep associations
          Object.assign(x, { name, color: ST.draft.color, icon: ST.draft.icon }); ADM.store.log(old === name ? 'Edited category ' + name : `Renamed category ${old} to ${name}`); }
        if (!save(SLIC.CAT_KEY, L)) return; ST.edit = null; ST.draft = null; ADM.toast('Category saved.');
      }
      else if (d.catMv) { const i = L.findIndex(x => x.id === d.id), j = i + +d.catMv; if (j < 0 || j >= L.length) return; [L[i], L[j]] = [L[j], L[i]]; save(SLIC.CAT_KEY, L); }
      else if (d.catDel) { const x = L.find(y => y.id === d.catDel), u = usage(x.name);
        if (u.ev + u.cp) return ADM.toast('This category is in use — deactivate it instead.', 'warn');
        if (!(await ADM.confirm('Delete category?', `<p><b>${esc(x.name)}</b> will be removed from the list.</p>`, 'Delete', 'danger'))) return;
        save(SLIC.CAT_KEY, L.filter(y => y !== x)); ADM.store.log('Deleted category ' + x.name); ADM.toast('Category deleted.'); }
      redraw();
      function err(m) { const b = c.querySelector('[data-cf=err]'); b.textContent = m; c.querySelector('[data-cf=name]').focus(); }
    });
    c.addEventListener('change', e => {
      const s = e.target.closest('[data-site]'); if (s) { s.parentElement.querySelector('em').textContent = s.checked ? 'On' : 'Off'; return; }
      const a = e.target.closest('[data-cat-on]'); if (!a) return;
      const L = ADM.categories(), x = L.find(y => y.id === a.dataset.catOn); x.active = a.checked;
      if (save(SLIC.CAT_KEY, L)) { ADM.store.log(`${x.active ? 'Activated' : 'Deactivated'} category ${x.name}`); ADM.toast(`${x.name} ${x.active ? 'activated' : 'deactivated'}.`); } redraw(); });
    c.addEventListener('input', e => { if (e.target.id === 'stQ') { ST.q = e.target.value; const L = c.querySelector('#stList'); L.innerHTML = catList(); }
      if (e.target.matches('[data-cf=name]')) { const b = c.querySelector('[data-cf=err]'); if (b) b.textContent = ''; } });
    c.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[data-cf=name]')) { e.preventDefault(); c.querySelector('[data-cat-save]').click(); }
      if (e.key === 'Escape' && ST.edit) c.querySelector('[data-cat-cancel]').click(); });
  };

  function form(x) {
    return `<div class="st-form" role="group" aria-label="${ST.edit === 'new' ? 'New category' : 'Edit category'}">
      <label class="a-field">Category name<input data-cf="name" value="${esc(x.name)}" maxlength="60" placeholder="e.g. Corporate Events"></label>
      <div class="st-pick"><span class="st-pl">Colour</span><div class="st-cols">${COLORS.map(k => `<button type="button" class="st-col${x.color === k ? ' on' : ''}" style="--c:${k}" data-cat-col="${k}" aria-label="Colour ${k}" aria-pressed="${x.color === k}"></button>`).join('')}</div></div>
      <div class="st-pick"><span class="st-pl">Icon</span><div class="st-ics">${ICONS.map(k => `<button type="button" class="st-icb${x.icon === k ? ' on' : ''}" style="--c:${x.color}" data-cat-ic="${k}" aria-label="Icon ${k}" aria-pressed="${x.icon === k}">${ic(k, 17)}</button>`).join('')}</div></div>
      <p class="st-err" data-cf="err" role="alert"></p>
      <div class="st-fact"><button type="button" class="a-btn ghost sm" data-cat-cancel>Cancel</button><button type="button" class="a-btn sm" data-cat-save>${ic('check', 15)}Save category</button></div></div>`;
  }
  function catList() {
    const L = ADM.categories(), q = key(ST.q), n = L.length;
    const rows = L.map((x, i) => [x, i]).filter(([x]) => !q || key(x.name).includes(q));
    const row = ([x, i]) => { if (ST.edit === x.id) return form(ST.draft);
      const u = usage(x.name), used = u.ev + u.cp;
      return `<div class="st-cat${x.active ? '' : ' off'}">
        <span class="st-ord">${q ? '' : `<button class="a-ibtn" data-cat-mv="-1" data-id="${x.id}" aria-label="Move ${esc(x.name)} up"${i ? '' : ' disabled'}>${ic('up', 15)}</button><button class="a-ibtn" data-cat-mv="1" data-id="${x.id}" aria-label="Move ${esc(x.name)} down"${i < n - 1 ? '' : ' disabled'}>${ic('down', 15)}</button>`}</span>
        <span class="st-sw" style="--c:${esc(x.color)}">${ic(x.icon || 'tag', 18)}</span>
        <span class="st-nm"><b>${esc(x.name)}</b><small>${u.ev} event${u.ev === 1 ? '' : 's'} · ${u.cp} competition${u.cp === 1 ? '' : 's'}</small></span>
        <label class="st-tg sm" title="${x.active ? 'Active' : 'Inactive'}"><input type="checkbox" role="switch" data-cat-on="${x.id}"${x.active ? ' checked' : ''} aria-label="${esc(x.name)} active"><i aria-hidden="true"></i><em>${x.active ? 'Active' : 'Inactive'}</em></label>
        <span class="st-act"><button class="a-ibtn" data-cat-edit="${x.id}" aria-label="Edit ${esc(x.name)}" title="Edit">${ic('edit', 16)}</button><button class="a-ibtn danger" data-cat-del="${x.id}" aria-label="Delete ${esc(x.name)}" title="${used ? 'In use — deactivate instead' : 'Delete'}"${used ? ' aria-disabled="true"' : ''}>${ic('trash', 16)}</button></span></div>`; };
    return (ST.edit === 'new' ? form(ST.draft) : '') + (rows.map(row).join('') || '<p class="st-none">No categories match.</p>');
  }
})();
