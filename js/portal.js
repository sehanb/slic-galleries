/* SLIC General — Employee Uploads portal (portal.html) — shared pages for desktop, tablet and phone
   #/dashboard · #/events · #/upload[?event=<id>] · #/entry[?competition=<id>] · #/history[?status=…]
   Upload Photographs and Competition Entry use the shared upload workspace (js/submit/upload-workspace.js) with the saved
   event / competition rules. Event QR codes open #/upload?event=<id>, internal-competition QR codes #/entry?competition=<id>;
   the destination stays in the address while the employee signs in, so they land on the same page afterwards (no redirect
   parameter is used). Open competitions use the public page (submit.html).
   Shared components: SearchBar (search · clear · Filters with count) · FilterSheet + removable filter chips · EventCard ·
   CompactRow · StatusTabs. Phone chrome (compact header, bottom navigation, sheets): js/portal.mobile.js + css/portal.mobile.css.
   PROTOTYPE: "signing in" picks an employee from data/GALLERY_EMPLOYEES.json; uploads are stored in this browser. */
(function () {
  const { esc } = SLIC, { ic, fmt } = ADM;
  const app = document.getElementById('app');
  const S = { ws: null, q: {}, evTab: 'All', cpTab: 'Active', hStatus: 'All', hType: 'all', hRec: '' };
  const NAV = [['Dashboard', 'dashboard'], ['Events', 'events'], ['Upload Photographs', 'upload'], ['Competition Entry', 'entry'], ['My Submissions', 'history']];
  const me = () => AUTH.user('employee');                                         // the signed-in employee (js/auth/auth.js)
  /* the employee's branch comes from the employee master data (branch_id); its region from js/data/org.js */
  const brIdOf = e => e.branchId || ORG.idOf(e.branch);
  const regionOf = e => (ORG.regionOf(brIdOf(e)) || {}).region_name || '';
  const whoOf = e => ({ by: e.name, empId: e.id, branch: e.branch, branchId: brIdOf(e), dept: e.dept });
  const initials = n => n.split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase();
  const PORTAL = window.PORTAL = window.PORTAL || {};
  PORTAL.regionOf = regionOf;
  PORTAL.me = me; PORTAL.initials = initials; PORTAL.signOut = () => { AUTH.signOut('employee'); location.replace('#/login'); };

  /* ---------- shell ---------- */
  function shell(active, body, o = {}) { const e = me();
    app.innerHTML = `<header class="site-header ep-dhead"><a class="brand" href="index.html"><img class="logo" src="images/branding/slic-logo.png" alt="SLIC General"><span class="sep"></span><span style="font:600 20px var(--serif);color:var(--navy);white-space:nowrap">Employee <em style="color:var(--accent-ink)">Uploads</em></span></a>
      <nav class="nav">${NAV.map(([n, r]) => `<a href="#/${r}" class="${r === active ? 'on' : ''}"${r === active ? ' aria-current="page"' : ''}>${n}</a>`).join('')}</nav>
      <div class="user" style="flex:none">${e ? `<span style="display:flex;flex-direction:column;align-items:flex-end;gap:3px"><b style="font-size:14px">${esc(e.name)}</b><small style="color:var(--muted)">${esc(e.branch || '')}</small></span><button class="avatar" data-profile title="Profile" aria-label="Profile" style="border:0;cursor:pointer;background:var(--sky);color:var(--teal)">${esc(initials(e.name))}</button>` : ''}</div></header>
      ${PORTAL.mHead ? PORTAL.mHead({ back: o.back }) : ''}
      ${o.ws ? `<div class="suw-app in-portal suw-root ep-anim"${o.acc ? ` style="--acc:${o.acc}"` : ''}>${body}</div>`
        : `<main class="ep-main suw-root ep-anim${o.cls ? ' ' + o.cls : ''}"><div class="ep-wrap">${body}</div></main>`}
      ${PORTAL.mNav && !o.ws ? PORTAL.mNav(active) : ''}`;
    document.body.classList.toggle('ep-ws', !!o.ws); document.body.classList.toggle('ep-home', active === 'dashboard' && !o.ws); }
  const pageHead = (t, sub) => `<div class="ep-ph"><h1>${t}</h1>${sub ? `<p>${sub}</p>` : ''}</div>`;

  /* pages are only reached with a session (see route); this is a safety net */
  const signIn = () => toLogin();

  /* ---------- data ---------- */
  const fits = (r, kind) => !r.archived && !r.incomplete && (kind === 'event' ? r.kind === 'event' : r.kind === 'competition' && r.ctype === 'internal');
  const visible = (kind, e) => ADM.store.all().map(r => ADM.ensurePart(r)).filter(r => fits(r, kind) && SUW.eligible(r, whoOf(e)).ok);    // never shows restricted events
  const stOf = r => r.part.online === false && ADM.subStatus(r) !== 'Closed' ? 'Off' : ADM.subStatus(r);
  const byClose = (a, b) => (a.sub.close || '').localeCompare(b.sub.close || ''), byOpen = (a, b) => (a.sub.open || '').localeCompare(b.sub.open || ''), byRecent = (a, b) => (b.sub.close || '').localeCompare(a.sub.close || '');
  const available = (kind, e) => visible(kind, e).filter(r => ['Open', 'Upcoming'].includes(stOf(r))).sort((a, b) => (stOf(a) === 'Open' ? 0 : 1) - (stOf(b) === 'Open' ? 0 : 1) || byClose(a, b));
  const param = k => new URLSearchParams(location.hash.split('?')[1] || '').get(k);
  const mine = e => ADM.store.all().flatMap(r => r.items.filter(i => i.empId ? i.empId === e.id : i.by === e.name).map(i => ({ r, i })));   // older sample items carry only the name (same rule as the allowance)
  const stLabel = i => i.status === 'Approved' ? (i.published ? 'In gallery' : 'Approved') : i.status === 'Rejected' ? 'Rejected' : 'Pending';
  const hrefOf = r => r.kind === 'event' ? `#/upload?event=${encodeURIComponent(r.id)}` : `#/entry?competition=${encodeURIComponent(r.id)}`;

  /* ---------- EventCard · CompactRow ---------- */
  const badge = s => `<span class="ep-st s-${s === 'Open' ? 'open' : s === 'Upcoming' ? 'up' : 'closed'}">${s === 'Open' ? 'Open' : s === 'Upcoming' ? 'Upcoming' : s === 'Off' ? 'Not online' : 'Closed'}</span>`;
  const card = (r, w) => { const s = stOf(r), a = SUW.allowance(r, w), ev = r.kind === 'event', href = hrefOf(r), cats = ADM.activeCats(r), shared = ({ branch: 'branch', department: 'department' })[r.uploads.scope];
    return `<article class="ep-card${ev ? '' : ' ep-comp'}" data-item>
      <a class="ep-cov${r.cover ? '' : ' none'}" href="${href}" tabindex="-1" aria-hidden="true">${r.cover ? `<img src="${ADM.src(r.cover, true)}" alt="" loading="lazy" decoding="async" onload="this.classList.add('in')">` : ic('image', 26)}${badge(s)}</a>
      <div class="ep-card-b"><h3><a href="${href}">${esc(r.name)}</a></h3>
        <p class="ep-dl">${ic('clock', 14)}${s === 'Upcoming' ? 'Opens ' + fmt(r.sub.open) : s === 'Open' ? 'Closes ' + fmt(r.sub.close) : 'Closed ' + fmt(r.sub.close)}</p>
        ${!ev && cats.length ? `<p class="ep-cats">${ic('award', 13)}${cats.slice(0, 3).map(c => esc(c.name)).join(' · ')}${cats.length > 3 ? ` +${cats.length - 3}` : ''}</p>` : ''}
        ${a && a.max && s === 'Open' ? `<div class="ep-al"><span>${a.used} of ${a.max} ${shared ? shared + ' ' : ''}${r.kind === 'event' ? 'photos' : 'entries'} submitted${shared ? ` <small title="Shared allowance — counts uploads by everyone in your ${shared}">· shared</small>` : ''}</span><b>${a.left} remaining</b><span class="suw-bar"><i style="width:${Math.round(a.used / a.max * 100)}%"></i></span></div>` : ''}
        ${s === 'Open' ? (a && a.max && !a.left ? `<span class="ep-done">${ic('check', 15)}All submitted</span>` : `<a class="suw-btn ep-go" href="${href}">${ic(ev ? 'camera' : 'award', 16)}${ev ? 'Upload Photos' : 'Submit Entry'}</a>`)
          : s === 'Closed' && r.pub === 'Published' ? `<a class="suw-btn ghost ep-go" href="${ADM.publicHref(r)}">${ic('photos', 15)}View gallery</a>` : `<a class="suw-btn ghost ep-go" href="${href}">View details</a>`}</div></article>`; };
  const row = r => { const s = stOf(r);
    return `<a class="ep-row${r.kind === 'event' ? '' : ' ep-comp'}" href="${s === 'Closed' && r.pub === 'Published' ? ADM.publicHref(r) : hrefOf(r)}" data-item>${r.cover ? `<img src="${ADM.src(r.cover, true)}" alt="" loading="lazy">` : `<span class="ep-row-ph">${ic('image', 18)}</span>`}
      <span class="ep-row-t"><b>${esc(r.name)}</b><small>${s === 'Upcoming' ? 'Opens ' + fmt(r.sub.open) : s === 'Open' ? 'Closes ' + fmt(r.sub.close) : 'Closed ' + fmt(r.sub.close)}${s === 'Closed' && r.pub === 'Published' ? ' · View gallery' : ''}</small></span>${badge(s)}${ic('next', 16)}</a>`; };
  const empty = (t, act = '') => `<div class="ep-empty">${ic('info', 18)}<span>${t}</span>${act}</div>`;

  /* ---------- SearchBar · FilterSheet ---------- */
  const searchBar = (key, ph, filters) => { const n = filters ? filters.filter(f => f.value !== f.def).length : 0;
    return `<div class="ep-sbar"><label class="ep-search">${ic('search', 17)}<input type="search" data-q="${key}" value="${esc(S.q[key] || '')}" placeholder="${ph}" aria-label="${ph}" enterkeyhint="search"><button type="button" class="ep-sx" data-qx aria-label="Clear search"${S.q[key] ? '' : ' hidden'}>${ic('x', 15)}</button></label>
      ${filters ? `<button type="button" class="ep-fbtn${n ? ' on' : ''}" data-filters aria-label="Filters${n ? ` (${n} active)` : ''}">${ic('filter', 17)}<span>Filters</span>${n ? `<em>${n}</em>` : ''}</button>` : ''}</div>
      ${n ? `<div class="ep-fchips">${filters.filter(f => f.value !== f.def).map(f => `<button type="button" class="ep-fchip" data-unf="${f.key}">${esc(f.label)}: ${esc((f.options.find(o => o[0] === f.value) || [, f.value])[1])}${ic('x', 13)}</button>`).join('')}<button type="button" class="ep-fclear" data-fclear>Clear all</button></div>` : ''}`; };
  const bindSearch = (key, onFilters) => { const i = app.querySelector(`[data-q="${key}"]`); if (!i) return; const x = i.parentNode.querySelector('[data-qx]');
    const apply = () => { S.q[key] = i.value; x.hidden = !i.value; const q = i.value.trim().toLowerCase(); let shown = 0;
      app.querySelectorAll('[data-item]').forEach(c => { c.hidden = !!q && !c.textContent.toLowerCase().includes(q); if (!c.hidden) shown++; });
      app.querySelectorAll('[data-sec]').forEach(s => { s.hidden = !s.querySelector('[data-item]:not([hidden])'); });
      const none = app.querySelector('[data-none]'); if (none) none.hidden = !q || shown > 0; };
    i.oninput = apply; x.onclick = () => { i.value = ''; apply(); i.focus(); }; apply();
    const fb = app.querySelector('[data-filters]'); if (fb && onFilters) fb.onclick = onFilters.open;
    app.querySelectorAll('[data-unf]').forEach(b => b.onclick = () => onFilters.set(b.dataset.unf, null));
    const fc = app.querySelector('[data-fclear]'); if (fc) fc.onclick = () => onFilters.clear(); };
  /* bottom sheet with chip groups; Apply commits, Close discards */
  const filterSheet = (filters, done) => { const pick = Object.fromEntries(filters.map(f => [f.key, f.value]));
    const html = () => `<div class="ep-fs-h"><h2>Filters</h2><button type="button" class="ep-mbtn" data-close aria-label="Close">${ic('x', 18)}</button></div>
      ${filters.map(f => `<fieldset class="ep-fs-g"><legend>${esc(f.label)}</legend><div>${f.options.map(([v, l]) => `<button type="button" class="ep-fs-o${pick[f.key] === v ? ' on' : ''}" data-fk="${f.key}" data-fv="${esc(v)}" aria-pressed="${pick[f.key] === v}">${esc(l)}</button>`).join('')}</div></fieldset>`).join('')}
      <div class="ep-fs-a"><button type="button" class="suw-btn ghost" data-fsclear>Clear all</button><button type="button" class="suw-btn" data-fsapply>Apply</button></div>`;
    const sh = PORTAL.sheet(html(), 'Filters', 'ep-fs');
    sh.el.addEventListener('click', e => { const o = e.target.closest('[data-fk]'); if (o) { pick[o.dataset.fk] = o.dataset.fv; sh.el.querySelector('.ep-sheet').innerHTML = '<i class="ep-grab" aria-hidden="true"></i>' + html(); return; }
      if (e.target.closest('[data-fsclear]')) { filters.forEach(f => { pick[f.key] = f.def; }); sh.close(); done(pick); }
      else if (e.target.closest('[data-fsapply]')) { sh.close(); done(pick); } }); };

  /* ---------- Home ---------- */
  function dashboard() { const e = me(); if (!e) return signIn('dashboard');
    ADM.store.load(); const w = whoOf(e), M = mine(e), evs = available('event', e), cps = available('competition', e);
    const evOpen = evs.filter(r => stOf(r) === 'Open'), cpOpen = cps.filter(r => stOf(r) === 'Open'), soon = [...evs, ...cps].filter(r => stOf(r) === 'Upcoming').sort(byOpen).slice(0, 8);
    const n = s => M.filter(x => s === 'all' || x.i.status === s).length, recent = M.slice().sort((a, b) => (b.i.date || '').localeCompare(a.i.date || '')).slice(0, 4);
    const hr = new Date().getHours(), greet = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
    const rail = (L, cls) => `<div class="ep-rail${L.length === 1 ? ' one' : L.length === 2 ? ' two' : ''}${cls ? ' ' + cls : ''}">${L.map(r => card(r, w)).join('')}</div>`;
    const more = (L, k, href) => L.length > k ? `<a href="${href}">View all ${L.length}</a>` : `<a href="${href}">View all</a>`;
    /* notifications: only real, actionable facts (closing soon with allowance left · rejected photos replaceable while open) */
    const days = d => Math.ceil((new Date(d.slice(0, 10) + 'T23:59:59') - Date.now()) / 864e5);
    const notes = [...evOpen, ...cpOpen].filter(r => r.sub.close && days(r.sub.close) <= 3 && (SUW.allowance(r, w) || {}).left !== 0).slice(0, 2)
      .map(r => { const d = days(r.sub.close); return [`<b>${esc(r.name)}</b> closes ${d <= 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`}`, 'clock', hrefOf(r), 'warn']; });
    const rej = M.filter(x => x.i.status === 'Rejected' && stOf(ADM.ensurePart(x.r)) === 'Open').length;
    if (rej) notes.push([`<b>${rej} photograph${rej > 1 ? 's' : ''}</b> can be replaced`, 'undo', '#/history?status=Rejected', 'bad']);
    const mini = r => `<a class="ep-mini${r.kind === 'event' ? '' : ' ep-comp'}" href="${hrefOf(r)}" data-item>${r.cover ? `<img src="${ADM.src(r.cover, true)}" alt="" loading="lazy">` : `<span class="ep-row-ph">${ic('image', 16)}</span>`}<span><b>${esc(r.name)}</b><small>Opens ${fmt(r.sub.open)}</small></span><em class="ep-st s-up">Upcoming</em></a>`;
    const cRow = r => { const a = SUW.allowance(r, w);
      return `<a class="ep-crow" href="${hrefOf(r)}">${r.cover ? `<img src="${ADM.src(r.cover, true)}" alt="" loading="lazy">` : `<span class="ep-row-ph">${ic('award', 16)}</span>`}<span><b>${esc(r.name)}</b><small>Closes ${fmt(r.sub.close)}${a && a.max ? ` · ${a.left} ${a.left === 1 ? 'entry' : 'entries'} left` : ''}</small></span><em>${a && a.max && !a.left ? 'Entered' : 'Submit'}</em></a>`; };
    const secH = (t, link = '') => `<div class="ep-sec-h"><h2>${t}</h2>${link}</div>`;
    shell('dashboard', `<section class="ep-hero"><div><small>${greet},</small><h1>${esc(e.name.split(' ')[0])}<span class="ep-hero-rest"> ${esc(e.name.split(' ').slice(1).join(' '))}</span></h1><p>${esc([e.branch, regionOf(e) && regionOf(e) + ' Region', e.dept].filter(Boolean).join(' · '))}</p></div>
        <button type="button" class="suw-btn ep-hero-up" data-upsheet aria-haspopup="dialog">${ic('plus', 18)}Upload Photos</button></section>
      <nav class="ep-stats ep-stats4" aria-label="My activity">${[['Active events', evOpen.length, 'events', 'events', '#/events'], ['Submitted', n('all'), 'all', 'photos', '#/history'], ['Pending', n('Pending'), 'pending', 'clock', '#/history?status=Pending'], ['Approved', n('Approved'), 'approved', 'check', '#/history?status=Approved']]
        .map(([l, v, s, i, h]) => `<a href="${h}" class="ep-stat t-${s}"><span>${ic(i, 18)}</span><b>${v}</b><small>${l}</small></a>`).join('')}</nav>
      <div class="ep-dash${evOpen.length ? '' : ' no-active'}">
        <div class="ep-dmain">
          ${evOpen.length ? `<section class="ep-sec ep-o1">${secH('Active events', more(evOpen, 3, '#/events'))}${rail(evOpen.slice(0, 3))}</section>`
            : `<section class="ep-sec ep-o1">${secH('Active events', '<a href="#/events">All events</a>')}${empty(soon.length ? 'No events are accepting photographs right now — see what is coming up next.' : 'No events are accepting photographs right now.')}</section>`}
          ${cpOpen.length ? `<section class="ep-sec ep-panel ep-comps-p ep-o4">${secH('Internal Competitions', more(cpOpen, 3, '#/entry'))}<div class="ep-clist${cpOpen.length > 1 ? ' multi' : ''}">${cpOpen.slice(0, 3).map(cRow).join('')}</div></section>` : ''}
        </div>
        <aside class="ep-dside">
          ${notes.length ? `<section class="ep-notes ep-o2" aria-label="Needs your attention">${notes.map(([t, i, h, tone]) => `<a class="ep-note n-${tone}" href="${h}">${ic(i, 16)}<span>${t}</span>${ic('next', 14)}</a>`).join('')}</section>` : ''}
          ${soon.length ? `<section class="ep-sec ep-panel ep-o3">${secH('Coming Up Next', soon.length > 3 ? `<a href="#/events?tab=Upcoming">View all ${soon.length}</a>` : '')}<div class="ep-soon">${soon.slice(0, 3).map(mini).join('')}</div></section>` : ''}
          <section class="ep-sec ep-panel ep-o5">${secH('Recent submissions', M.length ? '<a href="#/history">View all</a>' : '')}
            ${recent.length ? `<div class="ep-rlist">${recent.map((x, k) => `<button type="button" class="ep-rrow" data-rv="${k}"><span class="ep-th"><img src="${ADM.src(x.i.media, true)}" alt="" loading="lazy" onload="this.classList.add('in')"></span><span class="ep-rrow-t"><b>${esc(x.r.name)}</b><small>${fmt(x.i.date)}</small></span><em class="ep-tst s-${x.i.status.toLowerCase()}${x.i.published ? ' s-pub' : ''}">${stLabel(x.i)}</em></button>`).join('')}</div>`
              : `<button type="button" class="ep-first" data-upsheet>${ic('camera', 20)}<span><b>Share your first photographs</b><small>Upload to an open event or enter a competition</small></span>${ic('next', 16)}</button>`}</section>
        </aside></div>`);
    app.querySelectorAll('[data-rv]').forEach(b => b.onclick = () => SUW.viewer(recent.map(x => ({ src: ADM.src(x.i.media), caption: x.i.title || x.r.name, status: stLabel(x.i), meta: `${x.r.name} · ${fmt(x.i.date)}` })), +b.dataset.rv)); }

  /* ---------- Events / Internal Competitions (shared list page) ---------- */
  function listPage(active, kind) { const e = me(); if (!e) return signIn(active); ADM.store.load(); const w = whoOf(e), ev = kind === 'event', key = ev ? 'evTab' : 'cpTab';
    const all = visible(kind, e), G = { Active: all.filter(r => stOf(r) === 'Open').sort(byClose), Upcoming: all.filter(r => stOf(r) === 'Upcoming').sort(byOpen), Completed: all.filter(r => ['Closed', 'Off'].includes(stOf(r))).sort(byRecent) };
    if (['All', 'Active', 'Upcoming', 'Completed'].includes(param('tab'))) S[key] = param('tab');
    const tabs = ev ? ['All', 'Active', 'Upcoming', 'Completed'] : ['Active', 'Upcoming', 'Completed'], t = S[key];
    const sec = (title, L, big) => L.length ? `<section class="ep-sec" data-sec>${t === 'All' ? `<div class="ep-sec-h"><h2>${title}</h2></div>` : ''}${big ? `<div class="ep-grid">${L.map(r => card(r, w)).join('')}</div>` : `<div class="ep-rows">${L.map(row).join('')}</div>`}</section>` : '';
    const body = t === 'All' ? sec('Active', G.Active, true) + sec('Upcoming', G.Upcoming) + sec('Completed', G.Completed) : sec(t, G[t], t === 'Active');
    const id = param(ev ? 'event' : 'competition');
    shell(active, pageHead(ev ? 'Events' : 'Internal Competitions', ev ? 'Events you can take part in' : 'Competitions open to SLIC General employees')
      + (id ? `<div class="ep-empty warn">${ic('info', 18)}<span>That ${ev ? 'event' : 'competition'} is not available — the link may be incomplete, or it is not open to you.</span></div>` : '')
      + `<div class="ep-tools">${searchBar(active, ev ? 'Search events' : 'Search competitions')}<div class="ep-seg" role="tablist">${tabs.map(k => `<button role="tab" aria-selected="${t === k}" class="${t === k ? 'on' : ''}" data-tab="${k}">${k}${k !== 'All' ? `<em>${G[k].length}</em>` : ''}</button>`).join('')}</div></div>
      ${body || empty(t === 'Active' ? `Nothing is open right now.${G.Upcoming.length ? ' See Upcoming.' : ''}` : `No ${t.toLowerCase()} ${ev ? 'events' : 'competitions'}.`)}<p class="ep-empty" data-none hidden>${ic('search', 16)}<span>No matches.</span></p>
      ${ev ? '' : '<p class="suw-mute ep-note">Open competitions for customers and families are entered on their public competition page.</p>'}`, { cls: ev ? '' : 'ep-comps' });
    app.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { S[key] = b.dataset.tab; listPage(active, kind); }); bindSearch(active); }
  const events = () => listPage('events', 'event');

  /* ---------- Upload destination list + the upload workspace ---------- */
  function workspacePage(active, kind, key) {
    ADM.store.load(); const id = param(key), e = me(), r0 = id ? ADM.store.get(kind === 'event' ? 'event' : 'competition', id) : null;
    if (r0 && r0.kind === 'competition' && r0.ctype === 'open') { location.replace(`submit.html#/open-competition/${encodeURIComponent(r0.id)}`); return; }
    const r = r0 && fits(r0, kind) ? ADM.ensurePart(r0) : null, One = kind === 'event' ? 'event' : 'competition';
    if (!e) return signIn(active, r);
    const w = whoOf(e), L = available(kind, e);
    if (!r) { if (kind !== 'event') return listPage('entry', 'competition');
      const open = L.filter(x => stOf(x) === 'Open');
      shell(active, pageHead('Upload Event Photos', 'Choose an event to add your photographs')
        + (id ? `<div class="ep-empty warn">${ic('info', 18)}<span>That event is not available — the link may be incomplete, or it is not open to you.</span></div>` : '')
        + `<div class="ep-tools">${searchBar('upload', 'Search events')}</div>`
        + (open.length ? `<div class="ep-rows ep-pick">${open.map(x => { const a = SUW.allowance(x, w); return `<a class="ep-row" href="${hrefOf(x)}" data-item>${x.cover ? `<img src="${ADM.src(x.cover, true)}" alt="" loading="lazy">` : `<span class="ep-row-ph">${ic('image', 18)}</span>`}<span class="ep-row-t"><b>${esc(x.name)}</b><small>Closes ${fmt(x.sub.close)}${a && a.max ? ` · ${a.left} of ${a.max} remaining` : ''}</small></span>${ic('next', 16)}</a>`; }).join('')}</div>` : empty('No events are accepting photographs right now.', '<a href="#/events">See upcoming events</a>'))
        + '<p class="ep-empty" data-none hidden>' + ic('search', 16) + '<span>No matches.</span></p>');
      bindSearch('upload'); return; }
    const others = L.filter(x => x.id !== r.id);
    const change = others.length ? `<div class="suw-chg"><label for="suwChg">Change ${One}</label><select id="suwChg" data-change><option value="">${esc(r.name)}</option>${others.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></div>` : '';
    const el = SUW.eligible(r, w), open = SUW.status(r) === 'Open';
    shell(active, SUW.header(r, { side: change }) + `<main class="suw-main" id="suwBody"></main><footer class="suw-actbar" id="suwBar"></footer>`, { ws: true, acc: SUW.theme(r).acc, back: kind === 'event' ? '#/upload' : '#/entry' });
    const body = app.querySelector('#suwBody'), bar = app.querySelector('#suwBar');
    const summary = `<div class="suw-who-h">${ic('user', 15)}<b>${esc(e.name)}</b></div><dl><div><dt>Branch</dt><dd>${esc(e.branch || '—')}</dd></div>${regionOf(e) ? `<div><dt>Region</dt><dd>${esc(regionOf(e))}</dd></div>` : ''}<div><dt>Department</dt><dd>${esc(e.dept || '—')}</dd></div></dl>`;
    const noun = n => kind === 'event' ? (n === 1 ? 'Photo' : 'Photos') : (n === 1 ? 'Entry' : 'Entries');
    const mount = () => { S.ws = SUW.mount(body, { r, w, bar, summary, submitLabel: n => n ? `Submit ${n} ${noun(n)}` : 'Submit for Approval', onDone: res => { S.ws = null;
      bar.innerHTML = ''; SUW.success(body, { r: ADM.ensurePart(ADM.store.get(r.kind, r.id)), done: res, actions: `<button type="button" class="suw-btn" data-more>${kind === 'event' ? 'Upload more photographs' : 'Submit another entry'}</button><a class="suw-btn ghost" href="#/history">View My Entries</a>` });
      body.onclick = ev => { if (ev.target.closest('[data-more]')) { body.onclick = null; mount(); } }; } }); };
    if (!el.ok) { bar.remove(); body.innerHTML = `<div class="suw-gate"><section class="suw-gate-c"><span class="suw-gate-ic">${ic('alert', 26)}</span><h2>You can’t submit to this ${One}</h2><p>${esc(el.msg)}</p></section></div>`; }
    else if (!open) { bar.remove(); body.innerHTML = SUW.gate(r); }
    else mount();
    const chg = app.querySelector('[data-change]');
    if (chg) chg.onchange = () => { const v = chg.value; if (!v) return; location.hash = `#/${active}?${key}=${encodeURIComponent(v)}`; }; }
  const upload = () => workspacePage('upload', 'event', 'event');
  const entry = () => workspacePage('entry', 'competition', 'competition');

  /* ---------- My Entries ---------- */
  function history() { const e = me(); if (!e) return signIn('history'); ADM.store.load();
    const qs = param('status'); if (qs && ['All', 'Pending', 'Approved', 'Rejected'].includes(qs)) S.hStatus = qs;
    const all = mine(e), recs = [...new Map(all.map(x => [x.r.kind + ':' + x.r.id, x.r])).values()];
    if (S.hRec && !recs.some(r => r.kind + ':' + r.id === S.hRec)) S.hRec = '';
    const L = all.filter(x => (S.hStatus === 'All' || x.i.status === S.hStatus) && (S.hType === 'all' || x.r.kind === S.hType) && (!S.hRec || x.r.kind + ':' + x.r.id === S.hRec)).sort((a, b) => (b.i.date || '').localeCompare(a.i.date || ''));
    const cnt = s => all.filter(x => s === 'All' || x.i.status === s).length;
    const filters = [{ key: 'hType', label: 'Type', def: 'all', value: S.hType, options: [['all', 'All'], ['event', 'Events'], ['competition', 'Internal Competitions']] },
      { key: 'hRec', label: 'Event or competition', def: '', value: S.hRec, options: [['', 'All'], ...recs.filter(r => S.hType === 'all' || r.kind === S.hType).map(r => [r.kind + ':' + r.id, r.name])] }];
    shell('history', pageHead('My Entries', 'Your photographs and competition entries') + `<div class="ep-tools">${searchBar('history', 'Search my entries', filters)}
        <div class="ep-seg" role="tablist">${['All', 'Pending', 'Approved', 'Rejected'].map(k => `<button role="tab" aria-selected="${S.hStatus === k}" class="${S.hStatus === k ? 'on' : ''}" data-hs="${k}">${k}<em>${cnt(k)}</em></button>`).join('')}</div></div>
      ${L.length ? `<div class="ep-gal">${L.map((x, k) => { const c = (ADM.activeCats(x.r).find(y => y.id === x.i.cat) || {}).name, open = stOf(ADM.ensurePart(x.r)) === 'Open';
          return `<article class="ep-en" data-item><button type="button" class="ep-th" data-hv="${k}" aria-label="View ${esc(x.r.name)} photograph"><img src="${ADM.src(x.i.media, true)}" alt="" loading="lazy" onload="this.classList.add('in')"><span class="ep-tst s-${x.i.status.toLowerCase()}">${stLabel(x.i)}</span></button>
            <div class="ep-en-b"><b>${esc(x.r.name)}</b><small>${fmt(x.i.date)}${c ? ' · ' + esc(c) : ''}</small>
              ${x.i.status === 'Rejected' ? `${x.i.reason ? `<p class="ep-why">${ic('info', 13)}${esc(x.i.reason)}</p>` : ''}${open ? `<a class="suw-link" href="${hrefOf(x.r)}">Upload a replacement</a>` : ''}` : ''}</div></article>`; }).join('')}</div>`
        : empty(all.length ? 'Nothing matches these filters.' : 'You have not submitted anything yet.', all.length ? '' : '<button type="button" class="suw-link" data-upsheet>Upload photos</button>')}<p class="ep-empty" data-none hidden>${ic('search', 16)}<span>No matches.</span></p>`);
    app.querySelectorAll('[data-hs]').forEach(b => b.onclick = () => { S.hStatus = b.dataset.hs; if (param('status')) location.hash = '#/history'; else history(); });
    const set = (k, v) => { const f = filters.find(x => x.key === k); S[k] = v == null ? f.def : v; if (k === 'hType') S.hRec = ''; history(); };
    bindSearch('history', { open: () => filterSheet(filters, pick => { Object.assign(S, pick); history(); }), set, clear: () => { S.hType = 'all'; S.hRec = ''; history(); } });
    app.querySelectorAll('[data-hv]').forEach(b => b.onclick = () => SUW.viewer(L.map(x => ({ src: ADM.src(x.i.media), caption: x.i.title || x.r.name, status: stLabel(x.i), meta: `${x.r.name} · ${fmt(x.i.date)}${x.i.reason ? ' · ' + x.i.reason : ''}` })), +b.dataset.hv)); }

  /* ---------- router + unfinished-upload guard ---------- */
  const R = { dashboard, events, upload, entry, history };
  let cur = location.hash, skip = false;
  /* sign-in gate: no navigation or page content before a session; the requested page is kept as ?next= */
  const here = () => location.hash.replace(/^#/, '') || '/dashboard';
  function toLogin(reason) { const next = AUTH.safeNext('employee', here()); window.history.replaceState(null, '', '#/login?next=' + encodeURIComponent(next)); cur = location.hash; PORTAL.loginPage(next, reason); }
  const route = () => { S.ws = null; const p = location.hash.replace(/^#\/?/, '').split('?')[0];
    if (p === 'login') { const next = AUTH.safeNext('employee', param('next')); cur = location.hash;
      if (AUTH.session('employee')) return location.replace('#' + next); return PORTAL.loginPage(next, AUTH.endedReason('employee')); }
    if (!AUTH.session('employee')) { ADM.store.load(); const c = p === 'entry' && param('competition') && ADM.store.get('competition', param('competition'));
      if (c && c.ctype === 'open') return location.replace(`submit.html#/open-competition/${encodeURIComponent(c.id)}`);   // public participants never use EPF sign-in
      return toLogin(AUTH.endedReason('employee')); }
    PORTAL.leaveLogin(); (R[p] || dashboard)(); window.scrollTo(0, 0); cur = location.hash; };
  AUTH.watch('employee', reason => { if (!(S.ws && S.ws.selected())) toLogin(reason); });
  /* QR arrivals: what may be shown before sign-in — only an open or upcoming, unarchived event / internal competition */
  PORTAL.qrPreview = next => { const m = /^\/(upload\?event|entry\?competition)=([^&]+)/.exec(next || ''); if (!m) return null; ADM.store.load();
    const kind = m[1].startsWith('upload') ? 'event' : 'competition', r0 = ADM.store.get(kind, decodeURIComponent(m[2]));
    if (!r0 || !fits(r0, kind)) return null; const r = ADM.ensurePart(r0), s = stOf(r); if (!['Open', 'Upcoming'].includes(s)) return null;
    return { kind, name: r.name, cover: r.cover ? ADM.src(r.cover) : '', thumb: r.cover ? ADM.src(r.cover, true) : '', when: s === 'Open' ? 'Submissions close ' + fmt(r.sub.close) : 'Submissions open ' + fmt(r.sub.open) }; };
  PORTAL.route = route;
  addEventListener('hashchange', () => { if (skip) { skip = false; return; }
    if (S.ws && S.ws.selected() && !confirm('You have photographs selected that have not been submitted. Leave this page?')) { skip = true; location.hash = cur; return; }
    route(); });
  addEventListener('beforeunload', e => { if (S.ws && S.ws.selected()) { e.preventDefault(); e.returnValue = ''; } });
  app.addEventListener('click', e => { if (e.target.closest('[data-profile]') && PORTAL.profile) PORTAL.profile(); });
  route();
})();
