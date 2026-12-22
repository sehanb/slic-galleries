/* SLIC General — public site (hash router) */
(function () {
  const { ALBUMS, EXTRA, ALL, LAYOUTS, src, ph, esc, preload, header, footer, openViewer } = SLIC;
  const app = document.getElementById('app');
  const state = { ev: 0, shown: -1, playing: true, timer: null, tok: 0, year: 2026, egTab: 0, branch: null, exMode: 'branch', exSel: 4, exDept: 2, exEv: 0, comp: 0, cTab: 0, cAge: 2 };
  let EVS = [];                                   // homepage slides: events + competitions from the showcase configuration (SLIC.showcaseSlides)
  /* Public page title, same design as the homepage band. The next element gets class "overlap" so the top of the
     page content sits over the gradient. Theme colours come from event data (bg/eye/title/hiC/sub) or default to the anniversary look. */
  const pageHero = o => `<section class="page-hero${o.cls ? ' ' + o.cls : ''}"${o.bg ? ` style="--hero-bg:${o.bg}"` : ''}>${o.back ? `<a class="hero-back" href="${o.back[0]}" style="${o.subC ? `color:${o.subC}` : ''}">← ${esc(o.back[1])}</a>` : ''}
      <div class="eyebrow"${o.eye ? ` style="color:${o.eye}"` : ''}>${esc(o.eyebrow)}</div>
      <h1${o.title ? ` style="color:${o.title}"` : ''}>${esc(o.pre || '')}<em${o.hiC ? ` style="${SLIC.hiStyle(o.hiC)}"` : ''}>${esc(o.hi || '')}</em>${esc(o.post || '')}</h1>
      ${o.sub ? `<p${o.subC ? ` style="color:${o.subC}"` : ''}>${esc(o.sub)}</p>` : ''}${o.meta && o.meta.length ? `<div class="hero-meta"${o.subC ? ` style="color:${o.subC}"` : ''}>${o.meta.map(esc).join('<span class="dia"></span>')}</div>` : ''}${o.extra || ''}</section>`;
  SLIC.pageHero = pageHero;                     // shared with alternative page designs (js/gallery2.js)
  const bindZoom = (root, list, title) => root.querySelectorAll('[data-photo]').forEach(el => el.addEventListener('click', () => {
    const i = list.findIndex(p => p[0] === el.dataset.photo); openViewer(list, i < 0 ? 0 : i, title);
  }));

  /* ---------------- HOME ---------------- */
  function home() {
    const HR = SLIC.contentRow('HOME');               // slider switched off in Website Content: the first slide only, standing still
    EVS = SLIC.pageSlides('HOME', { ...HR, slider_enabled: true }); if (HR.slider_enabled === false) { EVS = EVS.slice(0, 1); state.playing = false; }
    if (!EVS.length) EVS = [ALBUMS.ann, ALBUMS.awards, ALBUMS.family, ALBUMS.xmas].filter(Boolean).map(a => ({ ...a, href: '#/event?id=' + a.key }));
    if (state.ev >= EVS.length) state.ev = 0;
    app.innerHTML = header('Home') + `<div class="home-screen">
      <section class="band home-band" id="hb"><div class="eyebrow" id="hEye"></div><h1 id="hTitle"></h1><p id="hSub"></p></section>
      <section class="stage"><div class="stage-frame"><div class="collage fade" id="collage"></div><div class="loader hidden" id="loader"><span>Loading photographs</span></div></div>
        <button class="arrow prev" id="prev" aria-label="Previous">‹</button><button class="arrow next" id="next" aria-label="Next">›</button></section>
      <div class="home-bar"><div class="bar-left">
        <div class="ev-nav" id="evNav"></div><span style="width:1px;height:26px;background:#D7E3E7"></span><div class="dots" id="dots"></div><button class="play" id="play" aria-label="Pause or play"></button></div>
        <a class="btn" id="cta" href="#/event"></a></div></div>` + footer();
    const $ = id => document.getElementById(id);
    $('prev').onclick = () => show(state.ev - 1); $('next').onclick = () => show(state.ev + 1);
    $('play').onclick = () => { state.playing = !state.playing; paint(); };
    let x0; $('collage').addEventListener('touchstart', e => x0 = e.touches[0].clientX); $('collage').addEventListener('touchend', e => { const d = e.changedTouches[0].clientX - x0; if (Math.abs(d) > 50) show(state.ev + (d < 0 ? 1 : -1)); });
    state.keys = e => { if (!document.getElementById('collage') || document.querySelector('.viewer,.nav-dd.open') || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') show(state.ev + (e.key === 'ArrowRight' ? 1 : -1)); };
    state.shown = -1; show(state.ev, true);
  }
  function paint() {
    const ev = EVS[state.ev], $ = id => document.getElementById(id); if (!$('hb')) return;
    $('hb').style.background = ev.bg; $('hEye').textContent = ev.eyebrow; $('hEye').style.color = ev.eye;
    $('hTitle').innerHTML = `${esc(ev.pre)}<em style="font-style:italic;${SLIC.hiStyle(ev.hiC)}">${esc(ev.hi)}</em>${esc(ev.post)}`; $('hTitle').style.color = ev.title;
    $('hSub').textContent = ev.slogan; $('hSub').style.color = ev.sub;
    $('evNav').innerHTML = EVS.map((e, i) => (i ? '<span class="dia"></span>' : '') + `<button class="${i === state.ev ? 'on' : ''}" data-i="${i}">${e.name}</button>`).join('');
    $('evNav').querySelectorAll('button').forEach(b => b.onclick = () => show(+b.dataset.i));
    $('dots').innerHTML = EVS.map((_, i) => `<span class="${i === state.ev ? 'on' : ''}"></span>`).join('');
    $('play').textContent = state.playing ? '❚❚' : '▶';
    $('cta').innerHTML = `${esc(ev.btn)} <span>→</span>`; $('cta').href = ev.href || '#/event?id=' + ev.key; $('cta').style.background = ev.btnBg; $('cta').style.color = ev.btnFg;
  }
  function show(i, first) {
    i = (i + EVS.length) % EVS.length; state.ev = i; const tok = ++state.tok; const ev = EVS[i];
    paint(); const col = document.getElementById('collage'); if (!col) return; col.classList.add('fade');
    clearInterval(state.timer); state.timer = setInterval(() => { if (state.playing && document.getElementById('collage') && !document.body.classList.contains('m-sheet-open')) show(state.ev + 1); }, ev.duration || 6500);   // per-slide duration, else the page interval (website_content)
    const n = Math.max(1, Math.min(9, ev.show, ev.photos.length)), list = ev.photos.slice(0, n), L = LAYOUTS[n] || { 1: ['1/1/3/13'], 2: ['1/1/3/8', '1/8/3/13'] }[n];
    const slow = setTimeout(() => tok === state.tok && document.getElementById('loader')?.classList.remove('hidden'), first ? 0 : 350);
    Promise.all([preload(list.flatMap(([p]) => [src(p), src(p, true)])), new Promise(r => setTimeout(r, first ? 0 : 420))]).then(() => {
      clearTimeout(slow); if (tok !== state.tok || !document.getElementById('collage')) return;
      document.getElementById('loader').classList.add('hidden');
      col.classList.toggle('hs-art', !!ev.art);
      col.innerHTML = list.map(([p, l], k) => ph(p, { contain: true, zoom: true, label: l, style: `grid-area:${L[k]}` }).replace(/<\/div>$/, ev.awards && l ? `<span class="hs-award">${esc(l)}</span></div>` : '</div>')).join('');
      bindZoom(col, ev.photos, ev.name);
      setTimeout(() => tok === state.tok && col.classList.remove('fade'), 60);
      const nx = EVS[(i + 1) % EVS.length]; setTimeout(() => preload(nx.photos.slice(0, nx.show).map(([p]) => src(p))), 1200);
    });
  }

  /* ---------------- EVENT GALLERY ---------------- */
  /* #/event?id=<event key>. A fresh shuffle seed is made in route() each time an event gallery is opened. */
  /* E is also this page's filter state (F = E) for the shared toolbar: Branch · Department · Sort (the event is fixed). */
  const E = { seed: '', key: '', tab: 'all', feed: null, event: '', year: '', branch: null, dept: '', sort: 'featured', countFn: null };
  function eventGallery() {
    const key = new URLSearchParams(location.hash.split('?')[1] || '').get('id') || 'awards';
    const e = SLIC.EVENTS.find(x => x.key === key) || SLIC.EVENTS.find(x => x.key === 'awards');
    const A = ALBUMS[e.key];                                        // homepage events keep their own theme
    const cats = [...new Set(e.photos.map(p => p[2]).filter(Boolean))];
    const hasFeatured = SLIC.PHOTOS.some(p => p.featured && p.events.includes(e.key));
    const tabs = [['all', 'All photographs'], ...(hasFeatured ? [['featured', 'Featured']] : []), ...cats.map(c => ['cat:' + c, c])];
    if (!tabs.some(t => t[0] === E.tab)) E.tab = 'all';
    const NAVY = SLIC.THEMES.navy;
    const th = A || NAVY, words = e.name.split(' ');
    const meta = [e.dateLabel || (e.date ? e.date.charAt(0) + e.date.slice(1).toLowerCase() : e.year), e.venue, e.photoCount ? `${e.photoCount.toLocaleString('en-GB')} photographs` : ''].filter(Boolean);
    app.innerHTML = header('Events') + pageHero({ back: ['#/events', 'All events'], eyebrow: A ? A.eyebrow : 'Event gallery',
        pre: A ? A.pre : '', hi: A ? A.hi : words[0], post: A ? A.post : (words.length > 1 ? ' ' + words.slice(1).join(' ') : ''), sub: e.slogan || '', meta,
        bg: th.bg, eye: th.eye, title: th.title, hiC: th.hiC, subC: th.sub })
      + `<main class="wrap wide overlap eg-main" style="padding-bottom:40px"><div class="gf-wrap eg-filters" id="egf"></div>
        <div class="eg-tabs"><div class="tabs">${tabs.map(([k, t]) => `<button class="${k === E.tab ? 'on' : ''}" data-t="${esc(k)}">${esc(t)}</button>`).join('')}</div><span id="egCount"></span></div>
        <div id="eg"></div></main>` + footer();
    E.key = e.key; FP.active = null; FP.ui = {}; MOUNTS = []; F = E;
    /* counts for the toolbar panels: this event's published photographs, narrowed by the other filters */
    E.countFn = (o = {}) => SLIC.countGalleryPhotos({ eventId: E.key, branchId: 'branch' in o ? o.branch : E.branch, departmentId: 'dept' in o ? o.dept : E.dept });
    E.feed = SLIC.infiniteGallery(document.getElementById('eg'), {
      title: A ? A.pre + A.hi + A.post : e.name,
      query: () => ({ eventId: E.key, branchId: E.branch, departmentId: E.dept, featuredOnly: E.tab === 'featured', category: E.tab.startsWith('cat:') ? E.tab.slice(4) : '', sort: E.sort, seed: E.seed }),
      onTotal: n => { const c = document.getElementById('egCount'); if (c) c.textContent = `${n.toLocaleString('en-GB')} photograph${n === 1 ? '' : 's'}`; },
      empty: `<div class="gf-empty"><h3>No photographs here yet</h3><p>${E.branch || E.dept || E.tab !== 'all' ? 'Try another branch, department or tab.' : 'Photographs for this event will appear once they are published.'}</p></div>`
    });
    app.querySelectorAll('[data-t]').forEach(b => b.onclick = () => {          // tabs filter the same shuffled order
      E.tab = b.dataset.t; app.querySelectorAll('[data-t]').forEach(x => x.classList.toggle('on', x === b)); E.feed.reload();
    });
    onApplied = () => E.feed.reload();                                      // same seed → stable order while filtering
    mountFilters(document.getElementById('egf'), ['branch', 'dept', 'sort'], { count: false, label: 'Event gallery filters',
      end: (d, anyOn) => anyOn ? `<div class="gfs-end"><button class="gfs-reset" data-fp-clearall>${icon('reset')}Clear all</button></div>` : '' });
    renderFilters();
  }

  /* ---------------- GALLERY ---------------- */
  /* outline icons (stroke = currentColor) */
  const ICON = {
    event: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M8.5 14l2 2 4-4"/>',
    album: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m20.5 16-4.5-4.5L7 19.5"/>',
    branch: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
    dept: '<path d="M4 20.5V6l8-3 8 3v14.5M2.5 20.5h19M8 9h2M14 9h2M8 13h2M14 13h2M10.5 20.5v-4h3v4"/>',
    sort: '<path d="M7 4v16M3.5 16.5 7 20l3.5-3.5M17 20V4M13.5 7.5 17 4l3.5 3.5"/>',
    star: '<path d="m12 3.5 2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/>',
    down: '<path d="M12 4v15M6 13l6 6 6-6"/>', up: '<path d="M12 20V5M6 11l6-6 6 6"/>',
    az: '<path d="M4 18 7.5 6 11 18M5.2 14h4.6M14 6h6l-6 12h6"/>',
    reset: '<path d="M4 4v6h6"/><path d="M5.5 15a7 7 0 1 0 1.6-7.3L4 10"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
    year: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    month: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h2M12 14h2M16 14h.5M8 17h2M12 17h2"/>',
    cat: '<path d="m12 3.5 9 4.5-9 4.5L3 8z"/><path d="m3 12 9 4.5 9-4.5M3 16l9 4.5 9-4.5"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>', trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20.5h7M10 17h4v3.5h-4z"/>', users: '<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0M16 5.8a3 3 0 0 1 0 5.6M17.5 14.2a5.5 5.5 0 0 1 3 4.8"/>'
  };
  const icon = (k, cls = 'ic') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;

  /* filter state ('' = all). A single shared FP.active means only one panel can ever be open. */
  const G = { event: '', year: '', dept: '', sort: 'featured', seed: '', feed: null };
  const FP = { active: null, ui: {} };          // ui[panel] = { q, nav }: search text / left-nav selection
  const SORTS = [['featured', 'Featured first', 'star'], ['newest', 'Newest first', 'down'], ['oldest', 'Oldest first', 'up'], ['event', 'Event name A–Z', 'az']];
  const DEFAULTS = { event: () => { F.event = ''; F.year = ''; }, branch: () => { F.branch = null; }, dept: () => { F.dept = ''; }, sort: () => { F.sort = 'featured'; },
    year: () => { F.year = ''; }, month: () => { F.month = ''; }, cat: () => { F.cat = ''; } };
  const fmt = n => n.toLocaleString('en-GB');

  /* ---- data + counts. Branch and department counts come from the submission each published photograph belongs to. ---- */
  function GD() {
    const EV = SLIC.EVENTS, DEP = SLIC.DATA.departments, BG = SLIC.branchGroups(), PROV = BG.groups;
    const evMatch = (ev, yr) => EV.filter(e => (!ev || e.key === ev) && (!yr || e.year === +yr));
    const count = (o = {}) => F.countFn ? F.countFn(o) : count0(o);    // a page may count something else (Events page counts events)
    const count0 = ({ event = F.event, year = F.year, branch = F.branch, dept = F.dept } = {}) =>
      SLIC.countGalleryPhotos({ eventId: event, year, branchId: branch, departmentId: dept });   // published photographs only
    const years = [...new Set(EV.map(e => e.year).filter(Boolean))].sort((a, b) => b - a);
    return { EV, DEP, BG, PROV, count, years, evMatch };
  }

  /* ---- generic selection panel shared by Event & Year, Branch and Department ---- */
  function selPanel(o) {
    const ui = FP.ui[o.id] || (FP.ui[o.id] = { q: '', nav: '' }), q = ui.q.trim().toLowerCase();
    const item = it => `<button class="fp-item ${it.on ? 'on' : ''}" ${it.disabled ? 'disabled' : `data-fp-pick="${esc(it.id)}"`} role="option" aria-selected="${!!it.on}">${it.thumb ? `<img class="fp-thumb" src="${it.thumb}" alt="">` : it.icon ? icon(it.icon, 'ic fp-ic') : ''}<span class="fp-name">${esc(it.label)}</span><b class="fp-count">${it.count ? fmt(it.count) : '—'}</b>${it.on ? icon('check', 'ic fp-check') : ''}</button>`;
    const groups = o.groups.filter(g => !o.nav || !ui.nav || g.key === ui.nav)
      .map(g => ({ ...g, items: g.items.filter(it => !q || it.label.toLowerCase().includes(q) || (g.title || '').toLowerCase().includes(q)) }))   // matches branch or region / group name
      .filter(g => g.items.length || (g.all && !q));
    const body = groups.length
      ? groups.map(g => `<div class="fp-group">${g.title ? `<h4>${esc(g.title)}</h4>` : ''}<div class="fp-grid" style="--cols:${o.cols || 4}">${g.all && !q ? item(g.all) : ''}${g.items.map(item).join('')}</div></div>`).join('')
      : `<p class="fp-empty">Nothing matches “${esc(ui.q)}”.</p>`;
    return `<div class="fp-panel fp-${o.id}" role="dialog" aria-label="${esc(o.title)}">
      <div class="fp-head">${icon(o.icon, 'ic fp-head-ic')}<div class="fp-title"><h3>${esc(o.title)}</h3><small>${o.sub}</small></div>
        <label class="fp-search">${icon('search')}<input data-fp-q placeholder="${esc(o.search)}" value="${esc(ui.q)}" aria-label="${esc(o.search)}"><button class="fp-clear-q" data-fp-clearq aria-label="Clear search" ${ui.q ? '' : 'hidden'}>${icon('x')}</button></label>
        <button class="fp-close" data-fp-close aria-label="Close">${icon('x')}</button></div>
      <div class="fp-body ${o.nav ? '' : 'no-nav'}">${o.nav ? `<nav class="fp-nav">${o.nav.map(n => `<button class="${n.key === ui.nav ? 'on' : ''}" data-fp-nav="${esc(n.key)}"><span>${esc(n.label)}</span><b>${n.count}</b></button>`).join('')}</nav>` : ''}
        <div class="fp-list" role="listbox">${body}</div></div></div>`;
  }

  const PANELS = {
    event: d => {
      const browsingYear = FP.ui.event && FP.ui.event.nav;
      const groups = d.years.map(y => ({
        key: String(y), title: String(y),
        all: { id: 'year:' + y, label: `All events in ${y}`, icon: 'event', count: d.count({ event: '', year: y }), on: !F.event && F.year === String(y) },
        items: d.EV.filter(e => e.year === y).map(e => {
          const c = d.count({ event: e.key, year: '' });
          return { id: 'ev:' + e.key, label: e.name, count: c, disabled: F === X ? !e.photos.length : !c, on: F.event === e.key, thumb: e.photos.length ? SLIC.src(e.cover, true) : '', icon: 'album' };
        })
      }));
      if (!browsingYear) groups.unshift({ key: '*', all: { id: 'year:', label: 'All events · all years', icon: 'event', count: d.count({ event: '', year: '' }), on: !F.event && !F.year }, items: [] });
      return selPanel({ id: 'event', icon: 'event', title: 'Choose an event', sub: 'Albums by year · greyed-out albums have no published photos yet', search: 'Search events', cols: 3,
        nav: [{ key: '', label: 'All years', count: fmt(d.count({ event: '', year: '' })) }, ...d.years.map(y => ({ key: String(y), label: String(y), count: fmt(d.count({ event: '', year: y })) }))], groups });
    },
    branch: d => {
      const groups = d.PROV.map(p => ({ key: p.name, title: p.name, items: p.branches.map(([n]) => { const c = d.count({ branch: n }); return { id: n, label: n, count: c, disabled: F !== X && !c, on: F.branch === n }; }) }));
      if (!(FP.ui.branch && FP.ui.branch.nav)) groups.unshift({ key: '*', all: { id: '', label: 'All branches', icon: 'branch', count: d.count({ branch: null }), on: !F.branch }, items: [] });
      return selPanel({ id: 'branch', icon: 'branch', title: 'Choose a branch', sub: F === X ? 'Photo counts reflect the selected event and year' : 'Greyed-out branches have no photos for the current filters', search: `Search branch or ${d.BG.label.toLowerCase()}`, cols: 4,
        nav: [{ key: '', label: d.BG.all, count: d.PROV.reduce((n, p) => n + p.branches.length, 0) }, ...d.PROV.map(p => ({ key: p.name, label: p.name, count: p.branches.length }))], groups });
    },
    dept: d => selPanel({ id: 'dept', icon: 'dept', title: 'Choose a department', sub: 'Photograph counts reflect the other filters', search: 'Search departments', cols: 3,
      groups: [{ key: '*', all: { id: '', label: 'All departments', icon: 'dept', count: d.count({ dept: '' }), on: !F.dept },
        items: d.DEP.map(x => { const c = d.count({ dept: x.name }); return { id: x.name, label: x.name, icon: 'dept', count: c, disabled: !c, on: F.dept === x.name }; }) }] }),
    /* Events page: simple one-level lists; options come from the published event data (F.options) */
    year: d => simplePanel(d, 'year', 'Choose a year', 'Years with published events', F.options.years.map(String), 'All years', 4),
    month: d => simplePanel(d, 'month', 'Choose a month', 'Months with published events', F.options.months, 'All months', 4),
    cat: d => simplePanel(d, 'cat', 'Choose a category', 'Event categories', F.options.cats, 'All categories', 3),
    sort: () => `<div class="fp-panel fp-sort fp-menu" role="listbox" aria-label="Sort">${SORTS.map(([k, l, ic]) => `<button class="fp-item ${F.sort === k ? 'on' : ''}" data-fp-pick="${k}" role="option" aria-selected="${F.sort === k}">${icon(ic, 'ic fp-ic')}<span class="fp-name">${l}</span>${F.sort === k ? icon('check', 'ic fp-check') : ''}</button>`).join('')}</div>`
  };

  function simplePanel(d, k, title, sub, opts, allLabel, cols) {
    const label = v => k === 'month' ? MONTHS[+v - 1] : v;
    return selPanel({ id: k, icon: k, title, sub: sub + ' · counts reflect the other filters', search: 'Search', cols,
      groups: [{ key: '*', all: { id: '', label: allLabel, icon: k, count: d.count({ [k]: '' }), on: !F[k] },
        items: opts.map(v => { const c = d.count({ [k]: v }); return { id: v, label: label(v), icon: k, count: c, disabled: !c, on: F[k] === v }; }) }] });
  }
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const PICK = {
    year: id => { F.year = id; }, month: id => { F.month = id; }, cat: id => { F.cat = id; },
    event: id => { if (id.startsWith('ev:')) { const e = SLIC.EVENTS.find(x => x.key === id.slice(3)); F.event = e.key; F.year = String(e.year || ''); } else { F.event = ''; F.year = id.slice(5); } },
    branch: id => { F.branch = id || null; }, dept: id => { F.dept = id; }, sort: id => { F.sort = id; }
  };

  function filterBar(d, m = { segs: ['event', 'branch', 'dept', 'sort'], panels: ['event', 'branch', 'dept', 'sort'], count: true }) {
    const ev = F.event && d.EV.find(e => e.key === F.event);
    const segs = [
      ['event', 'Event & Year', ev ? `${ev.name}${ev.year && !ev.name.includes(ev.year) ? ' · ' + ev.year : ''}` : F.year ? `All events · ${F.year}` : 'All events', !!(F.event || F.year)],
      ['branch', 'Branch', F.branch || 'All branches', !!F.branch],
      ['dept', 'Department', F.dept || 'All departments', !!F.dept],
      ['sort', 'Sort', SORTS.find(s => s[0] === F.sort)[1], F.sort !== 'featured'],
      ['year', 'Year', F.year || 'All years', !!F.year], ['month', 'Month', F.month ? MONTHS[+F.month - 1] : 'All months', !!F.month],
      ['cat', 'Category', F.cat || 'All categories', !!F.cat]
    ].sort((a, b) => m.segs.indexOf(a[0]) - m.segs.indexOf(b[0]));
    const anyOn = segs.some(s => s[3]), shown = segs.filter(s => m.segs.includes(s[0]));
    return `<div class="gfs-bar" role="toolbar" aria-label="${m.label || 'Gallery filters'}">${m.lead ? m.lead() : ''}${shown.map(([k, label, val, on]) => `<div class="gfs ${on ? 'on' : ''} ${FP.active === k ? 'open' : ''}" data-seg="${k}">
        <button class="gfs-t" data-fp-open="${k}" aria-expanded="${FP.active === k}" aria-haspopup="dialog">${icon(k)}<span class="gfs-txt"><span class="gfs-l">${label}</span><span class="gfs-v">${esc(val)}</span></span><span class="gf-chev"></span></button>
        ${on ? `<button class="gfs-x" data-fp-clear="${k}" aria-label="Clear ${label}">${icon('x')}</button>` : ''}</div>`).join('')}
      ${m.end ? m.end(d, anyOn) : m.count ? `<div class="gfs-end">${anyOn ? `<button class="gfs-reset" data-fp-clearall>${icon('reset')}Clear all filters</button>` : ''}<span class="gfs-count"><b>${fmt(d.count())}</b> photograph${d.count() === 1 ? '' : 's'}</span></div>` : ''}</div>
      ${FP.active && m.panels.includes(FP.active) ? PANELS[FP.active](d) : ''}`;
  }

  /* A page mounts one or more filter bars; all share FP.active, so only one panel is ever open. */
  let MOUNTS = [], onApplied = null;
  /* Admin → Settings → General can hide the Department and Category filters on every public page (the bar closes up) */
  const offFilters = () => { const s = SLIC.siteSettings(); return [!s.showDeptFilter && 'dept', !s.showCategoryFilter && 'cat'].filter(Boolean); };
  function mountFilters(el, segs, o = {}) {
    const off = offFilters(), keep = k => !off.includes(k); segs = segs.filter(keep);
    const m = { el, segs, panels: (o.panels || segs).filter(keep), count: o.count !== false, lead: o.lead, end: o.end, label: o.label };
    MOUNTS.push(m);
    el.addEventListener('click', e => {
      const t = e.target.closest('[data-fp-open],[data-fp-clear],[data-fp-clearall],[data-fp-close],[data-fp-pick],[data-fp-nav],[data-fp-clearq]'); if (!t) return;
      e.stopPropagation();
      const ds = t.dataset;
      if (ds.fpOpen) setPanel(FP.active === ds.fpOpen ? null : ds.fpOpen);   // toggle; opening one closes any other
      else if (ds.fpClear) { DEFAULTS[ds.fpClear](); applied(); }            // clear only this filter
      else if (ds.fpClearall != null) clearAll();
      else if (ds.fpClose != null || ds.fpPick != null) {
        const directoryButton = FP.active === 'branch' && app.querySelector('[data-xall]');
        if (ds.fpPick != null) { PICK[FP.active](ds.fpPick); applied(); }
        else setPanel(null);
        if (directoryButton) directoryButton.focus({ preventScroll: true });
      }
      else if (ds.fpNav != null) { FP.ui[FP.active].nav = ds.fpNav; renderFilters(); }
      else if (ds.fpClearq != null) { FP.ui[FP.active].q = ''; renderFilters(); }
    });
    el.addEventListener('input', e => {
      if (e.target.dataset.fpQ == null) return;
      FP.ui[FP.active].q = e.target.value;
      const tmp = document.createElement('div'); tmp.innerHTML = PANELS[FP.active](GD());
      el.querySelector('.fp-list').replaceWith(tmp.querySelector('.fp-list'));
      el.querySelector('[data-fp-clearq]').hidden = !e.target.value;
    });
    el.addEventListener('keydown', e => {          // arrow keys move between options
      if (!['ArrowDown', 'ArrowUp'].includes(e.key) || !FP.active) return;
      const items = [...el.querySelectorAll('.fp-item:not([disabled])')]; if (!items.length) return;
      e.preventDefault(); const i = items.indexOf(document.activeElement);
      items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
    });
    return m;
  }
  function renderFilters() {
    app.querySelector('[data-xall]')?.setAttribute('aria-expanded', String(FP.active === 'branch'));
    MOUNTS = MOUNTS.filter(m => document.body.contains(m.el));
    const d = GD();
    MOUNTS.forEach(m => {
      m.el.innerHTML = filterBar(d, m);
      const p = m.el.querySelector('.fp-panel'); if (!p) return;
      const seg = m.el.querySelector(`[data-seg="${FP.active}"]`), bar = m.el.querySelector('.gfs-bar');
      if (p.classList.contains('fp-menu') && seg && innerWidth > 760) p.style.left = Math.max(0, Math.min(seg.offsetLeft, m.el.clientWidth - 280)) + 'px';
      if (innerWidth > 760) {      // keep the floating panel inside the viewport, below the sticky header
        const hh = document.querySelector('.site-header')?.offsetHeight || 72;
        let room = innerHeight - bar.getBoundingClientRect().bottom - 20;
        if (room < 340) { scrollBy(0, Math.min(340 - room, m.el.getBoundingClientRect().top - hh - 12)); room = innerHeight - bar.getBoundingClientRect().bottom - 20; }
        if (!p.classList.contains('fp-menu')) p.style.maxHeight = Math.max(260, Math.min(420, room)) + 'px';
      }
      (p.querySelector('[data-fp-q]') || p.querySelector('.fp-item.on') || p.querySelector('.fp-item'))?.focus({ preventScroll: true });
    });
  }
  const setPanel = k => { FP.active = k; renderFilters(); };
  const applied = () => { FP.active = null; renderFilters(); onApplied && onApplied(); };
  const clearAll = () => { Object.values(DEFAULTS).forEach(f => f()); applied(); };

  /* outside click / Escape close the active panel; the selection is kept */
  document.addEventListener('click', e => { if (FP.active && MOUNTS.some(m => document.body.contains(m.el)) && !MOUNTS.some(m => m.el.contains(e.target))) setPanel(null); });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !FP.active || !MOUNTS.some(m => document.body.contains(m.el))) return;
    const key = FP.active;
    setPanel(null);
    const trigger = key === 'branch' ? '[data-xall], [data-fp-open="branch"]' : `[data-fp-open="${key}"]`;
    app.querySelector(trigger)?.focus();
  });

  document.addEventListener('keydown', e => state.keys && state.keys(e));

  /* ---------------- EVENTS ---------------- */
  /* Album directory. What is featured / active comes from each event's "publishing" settings in data/GALLERY_EVENTS.json
     (status, visibility, featured, priority, title, cover, uploadOpen, uploadClose, publishedOn, branchCount), so the
     team can change the featured event without touching code. Uses the shared filter toolbar (F = EVP). */
  const EVP = { status: '', year: '', month: '', cat: '', branch: null, dept: '', q: '', event: '', sort: 'featured', shown: 0, options: null, countFn: null };
  const EV_PAGE = 15, RECENT_DAYS = 45;
  Object.assign(DEFAULTS, { status: () => { F.status = ''; }, q: () => { F.q = ''; } });
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' });
  const longDate = (iso, o = { day: 'numeric', month: 'long', year: 'numeric' }) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
  function eventModel() {
    const today = ymd.format(new Date());                      // YYYY-MM-DD in Sri Lanka time
    return SLIC.EVENTS.filter(e => { const p = e.publishing || {}; return e.startDate && (p.status || 'published') === 'published' && (p.visibility || 'public') === 'public'; })
      .map(e => {
        const p = e.publishing || {}, [year, month] = e.startDate.split('-');
        const uploadsOpen = !!(p.uploadOpen && p.uploadClose && today >= p.uploadOpen && today <= p.uploadClose);
        const recent = !!(p.publishedOn && p.publishedOn <= today && (Date.parse(today) - Date.parse(p.publishedOn)) / 864e5 <= RECENT_DAYS);
        const badges = [p.featured && ['Featured', 'feat'], uploadsOpen && [`Uploads open · Until ${longDate(p.uploadClose)}`, 'open'],
          recent && ['Recently published', 'recent'], !uploadsOpen && p.uploadClose && today > p.uploadClose && !recent && ['Uploads closed', 'closed']].filter(Boolean);
        const when = e.dateLabel || (e.endDate ? `${longDate(e.startDate, { day: 'numeric', month: 'short', year: 'numeric' })} – ${longDate(e.endDate, { day: 'numeric', month: 'short', year: 'numeric' })}` : e.date ? `${MONTHS[+month - 1]} ${year}` : longDate(e.startDate));
        return { e, key: e.key, title: p.title || e.name, desc: e.slogan || '', cover: p.cover || e.cover, year, month, cat: e.category || '',
          photos: e.photoCount || 0, branches: p.branchCount, active: !!(p.featured || uploadsOpen || recent), featured: !!p.featured, priority: p.priority ?? 99, badges, when,
          monthLabel: `${MONTHS[+month - 1]} ${year}` };
      });
  }
  /* a search term naming a branch or department matches events with published photos from it */
  const evPeopleMatch = (v, q) => q.length > 2 && (
    SLIC.branchGroups().groups.some(p => p.branches.some(([n]) => n.toLowerCase().includes(q) && SLIC.countGalleryPhotos({ eventId: v.key, branchId: n }) > 0))
    || SLIC.DATA.departments.some(d => d.name.toLowerCase().includes(q) && SLIC.countGalleryPhotos({ eventId: v.key, departmentId: d.name }) > 0));
  const evMatch = (v, o = {}) => {
    const f = { ...EVP, ...o }, q = (f.q || '').trim().toLowerCase();
    return (!f.status || (f.status === 'active') === v.active) && (!f.year || v.year === f.year) && (!f.month || v.month === f.month) && (!f.cat || v.cat === f.cat)
      && (!q || `${v.title} ${v.e.name} ${v.desc} ${v.cat} ${v.year}`.toLowerCase().includes(q) || evPeopleMatch(v, q))
      && (!f.branch || SLIC.countGalleryPhotos({ eventId: v.key, branchId: f.branch }) > 0)       // events with matching published photos
      && (!f.dept || SLIC.countGalleryPhotos({ eventId: v.key, departmentId: f.dept }) > 0);
  };

  function events() {
    FP.active = null; FP.ui = {}; MOUNTS = []; F = EVP; EVP.shown = EV_PAGE;
    const V = eventModel();
    EVP.countFn = o => V.filter(v => evMatch(v, o)).length;
    EVP.options = { years: [...new Set(V.map(v => v.year))].sort().reverse(), months: [...new Set(V.map(v => v.month))].sort(), cats: SLIC.sortByCategory([...new Set(V.map(v => v.cat).filter(Boolean))]) };
    app.innerHTML = header('Events') + pageHero({ cls: 'hero-tight evp-hero', eyebrow: 'Explore our moments', pre: '', hi: 'Our', post: ' Event Galleries', sub: 'Discover memorable celebrations, achievements and experiences across Sri Lanka.' })
      + `<main class="wrap wide overlap evp"><div class="gf-wrap evp-filters" id="evf"></div><div id="evr"></div></main>` + footer();
    const $ = id => document.getElementById(id), host = $('evf');
    const STAT = [['', 'All Events'], ['active', 'Active Events'], ['past', 'Past Events']];
    mountFilters(host, ['year', 'month', 'cat', 'branch', 'dept'], {
      label: 'Event filters',
      lead: () => `<div class="evp-status" role="radiogroup" aria-label="Event status">${STAT.map(([k, l]) => `<button role="radio" aria-checked="${EVP.status === k}" class="${EVP.status === k ? 'on' : ''}" data-evs="${k}">${l}</button>`).join('')}</div>`,
      end: () => ''                                           // counts are shown in the section headings
    });
    host.addEventListener('click', e => { const b = e.target.closest('[data-evs]'); if (b) { EVP.status = b.dataset.evs; FP.active = null; renderFilters(); onApplied(); } });
    /* the header search filters events while on this page (other pages keep its normal behaviour) */
    const hs = app.querySelector('.site-header form.search, form.search'), hq = hs && hs.querySelector('input');
    if (hq) {
      let t; hq.type = 'search'; hq.placeholder = 'Search events, branches, departments…'; hq.value = EVP.q;
      hq.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { EVP.q = hq.value; EVP.shown = EV_PAGE; paint(); }, 180); });
      hs.onsubmit = e => { e.preventDefault(); clearTimeout(t); EVP.q = hq.value; EVP.shown = EV_PAGE; paint(); };
    }
    const reset = () => { clearAll(); if (hq) hq.value = ''; };
    $('evr').addEventListener('click', e => { if (e.target.closest('[data-evclear]')) reset(); });
    onApplied = () => { EVP.shown = EV_PAGE; paint(); };

    const img = (v, cls, full) => `<img class="${cls}" src="${SLIC.src(v.cover, !full)}" alt="" ${full ? '' : 'loading="lazy"'} decoding="async" onload="this.classList.add('in')">`;
    const badges = (v, max = 3) => v.badges.slice(0, max).map(([t, k]) => `<span class="evp-badge ${k}">${esc(t)}</span>`).join('');
    const go = `<span class="evp-go">View Gallery${icon('arrow')}</span>`;
    const href = v => `#/event?id=${encodeURIComponent(v.key)}`;
    const feature = v => `<a class="evp-feat" href="${href(v)}" aria-label="${esc(v.title)} — view gallery"><div class="evp-feat-img">${img(v, '', true)}</div>
      <div class="evp-feat-info"><div class="evp-badges">${badges(v)}</div><h3>${esc(v.title)}</h3>${v.desc ? `<p>${esc(v.desc)}</p>` : ''}
        <ul class="evp-stats"><li>${icon('year')}${esc(v.when)}</li><li>${icon('album')}${fmt(v.photos)} photographs</li>${v.branches ? `<li>${icon('branch')}${fmt(v.branches)} branches</li>` : ''}</ul>
        <span class="evp-btn">View Gallery${icon('arrow')}</span></div></a>`;
    const card = (v, active) => `<a class="evp-card${active ? ' evp-mini' : ''}" href="${href(v)}"><div class="evp-cover">${img(v, '')}<span class="evp-chip">${icon('album')}${fmt(v.photos)}</span></div>
      <div class="evp-body">${active ? `<div class="evp-badges">${badges(v, 2)}</div>` : ''}<span class="evp-date">${esc(active ? v.when : v.monthLabel)}</span><h3>${esc(v.title)}</h3>${!active && v.desc ? `<p>${esc(v.desc)}</p>` : ''}${go}</div></a>`;
    const head = (t, n) => `<div class="evp-head"><h2>${t}</h2><span class="evp-n">${n} ${n === 1 ? 'event' : 'events'}</span></div>`;

    let io = null;
    function paint() {
      const list = V.filter(v => evMatch(v));
      const act = list.filter(v => v.active).sort((a, b) => b.featured - a.featured || a.priority - b.priority || b.e.startDate.localeCompare(a.e.startDate));
      const past = list.filter(v => !v.active).sort((a, b) => b.e.startDate.localeCompare(a.e.startDate) || a.title.localeCompare(b.title));
      let h = '';
      if (act.length) {
        const [main, ...rest] = act;
        h += `<section class="evp-sec">${head('Featured &amp; Active Events', act.length)}<div class="evp-feat-row${rest.length ? '' : ' solo'}${rest.length > 1 ? ' many' : ''}">${feature(main)}${rest.length ? `<div class="evp-side">${rest.map(v => card(v, true)).join('')}</div>` : ''}</div></section>`;
      }
      if (past.length) {
        const shown = past.slice(0, EVP.shown), grid = vs => `<div class="evp-grid">${vs.map(v => card(v)).join('')}</div>`;
        const body = EVP.year ? grid(shown) : [...new Set(shown.map(v => v.year))].map(y => `<div class="evp-year"><h3>${y}</h3></div>${grid(shown.filter(v => v.year === y))}`).join('');
        h += `<section class="evp-sec">${head('Explore Past Events', past.length)}${body}${past.length > shown.length ? `<div class="evp-more" id="evmore"><span class="evp-skel"></span><span class="evp-skel"></span><span class="evp-skel"></span></div>` : ''}</section>`;
      }
      if (!list.length) h = `<div class="gf-empty evp-empty">${icon('album')}<h3>No matching events found.</h3><p>Try changing your selected year, category or branch.</p><button class="btn ghost" data-evclear>Clear filters</button></div>`;
      $('evr').innerHTML = h;
      io && io.disconnect();
      const more = $('evmore');
      if (more) { io = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) { io.disconnect(); EVP.shown += EV_PAGE; paint(); } }, { rootMargin: '400px' }); io.observe(more); }
    }
    renderFilters(); paint();
  }


  /* ---------------- BRANCH & DEPARTMENT EXPLORER ---------------- */
  /* Filter state for this page. Branch and department are remembered separately; only the one for the current mode applies. */
  const makeX = () => ({
    event: '', year: '', sort: 'featured', mode: 'branch', _b: null, _d: '', seed: '', feed: null, map: null, dq: '',
    get branch() { return this.mode === 'branch' ? this._b : null; }, set branch(v) { this._b = v || null; this.focused = undefined; },
    get dept() { return this.mode === 'dept' ? this._d : ''; }, set dept(v) { this._d = v || ''; }
  });
  const XS = {};                                              // state per explorer page, so designs don't share selections
  let X = XS.explorer = makeX();
  const MASTER = SLIC.DATA.branchMaster;                       // official branches (js/data/org.js); the map shows those with verified coordinates
  const byName = Object.fromEntries(MASTER.map(b => [b.branchName, b]));

  function explorerPage(V) {
    X = XS[V.key] || (XS[V.key] = makeX());
    FP.active = null; FP.ui = {}; MOUNTS = []; F = X; X.focused = null;
    const allEvents = V.allEvents || 'Across all events';
    let loadingMap = false;
    app.innerHTML = header(V.nav) + V.markup() + footer();
    if (offFilters().includes('dept')) { X.mode = 'branch'; X._d = ''; const tg = app.querySelector('.xp-toggle'); if (tg) (tg.closest('.g2-sec') || tg).remove(); }
    const $ = id => document.getElementById(id), panel = app.querySelector('.xp-panel');
    const mapBox = panel.querySelector('.xp-mapbox');
    const hero = app.querySelector('.page-hero');
    const sizePanel = () => {
      if (innerWidth <= 900) return;
      mapBox.open = true;
      const initialTop = panel.parentElement.getBoundingClientRect().top + scrollY;
      panel.style.setProperty('--xp-panel-height', Math.max(185, innerHeight - initialTop - 12) + 'px');
    };
    const panelObserver = new ResizeObserver(sizePanel);
    panelObserver.observe(hero);
    addEventListener('resize', sizePanel);
    sizePanel();
    X.disposePanel = () => {
      panelObserver.disconnect();
      removeEventListener('resize', sizePanel);
    };

    onApplied = () => update(true);
    mountFilters($('xf'), ['event'], { panels: ['event', 'branch'], count: false });
    mountFilters($('xs'), ['sort'], { count: false });

    const d0 = () => GD();
    const branchCount = (d, n) => d.count({ branch: n, dept: '' });
    const evLabel = d => { const ev = X.event && d.EV.find(e => e.key === X.event); return ev ? `${ev.name}${ev.year && !ev.name.includes(ev.year) ? ' ' + ev.year : ''}` : X.year ? `All events in ${X.year}` : allEvents; };

    function heading(d) {
      const n = d.count(), ph = `${n.toLocaleString('en-GB')} photograph${n === 1 ? '' : 's'}`;
      const ev = X.event || X.year ? evLabel(d) : '';
      if (X.mode === 'branch') {
        const b = X._b && byName[X._b];
        $('xTitle').textContent = b ? (/office/i.test(b.branchName) ? b.branchName : b.branchName + ' Branch') : 'All Branches';
        $('xSub').textContent = b ? [`${b.regionName} Region`, ph, ev].filter(Boolean).join(' · ') : `${ph} · ${ev || allEvents}`;
      } else {
        const evs = d.evMatch(X.event, X.year).filter(e => e.photos.length).length;
        $('xTitle').textContent = X._d || 'All Departments';
        $('xSub').textContent = `${ph} · ${X.event ? ev : `Across ${evs} event${evs === 1 ? '' : 's'}${X.year ? ' in ' + X.year : ''}`}`;
      }
    }
    function deptList(d) {
      const q = X.dq.trim().toLowerCase();
      const rows = [{ name: '', label: 'All Departments', c: d.count({ dept: '', branch: null }) }, ...d.DEP.map(x => ({ name: x.name, label: x.name, c: d.count({ dept: x.name, branch: null }) }))].filter(r => !q || r.label.toLowerCase().includes(q));
      $('xdl').innerHTML = rows.length ? rows.map(r => `<button class="fp-item ${r.name === X._d ? 'on' : ''}" ${r.c || !r.name ? `data-xd="${esc(r.name)}"` : 'disabled'} role="option" aria-selected="${r.name === X._d}">${icon('dept', 'ic fp-ic')}<span class="fp-name">${esc(r.label)}</span><b class="fp-count">${r.c ? r.c.toLocaleString('en-GB') : '—'}</b>${r.name === X._d ? icon('check', 'ic fp-check') : ''}</button>`).join('') : '<p class="fp-empty">No department matches.</p>';
    }
    /* everything after a selection: counts, heading, map colours, photos (same seed → same order) */
    function update(reload) {
      const d = d0();
      heading(d);
      app.querySelectorAll('[data-xm]').forEach(b => { b.classList.toggle('on', b.dataset.xm === X.mode); b.setAttribute('aria-selected', b.dataset.xm === X.mode); });
      app.querySelector('.xp-branch').hidden = X.mode !== 'branch'; app.querySelector('.xp-dept').hidden = X.mode !== 'dept';
      app.querySelector('[data-xreset]').hidden = !X._b;
      $('xBranchLabel').textContent = V.branchLabel ? V.branchLabel(X._b, ORG.totalBranches()) : X._b || `View all ${ORG.totalBranches()} branches`;
      if (X.mode === 'dept') deptList(d);
      if (X.map) X.map.update(n => branchCount(d, n), X._b);
      if (X.map && X._b !== X.focused) {
        X._b ? X.map.focus(X._b) : X.map.reset();
        X.focused = X._b;
      }
      if (reload && X.feed) X.feed.reload();
    }
    function ensureMap() {
      if (X.map || loadingMap || X.mode !== 'branch') return;
      const mapEl = $('xmap'), status = $('xmap-status');
      loadingMap = true;
      SLIC.branchMap(mapEl, MASTER, selectBranch).then(map => {
        if (!map) return;
        X.map = map;
        status.hidden = map.located === MASTER.length;
        status.textContent = V.mapStatus ? V.mapStatus(map.located, MASTER.length)
          : map.located ? `${map.located} of ${MASTER.length} branches mapped from official directions.` : 'Verified map locations are unavailable.';
        if (map.located < MASTER.length) console.info(`[${V.nav}] map shows ${map.located} of ${MASTER.length} branches; the rest have no verified coordinates yet.`);
        update(false);
      }).catch(() => {
        const msg = mapEl.querySelector('.xp-map-msg');
        if (msg) msg.textContent = 'The map couldn’t load. Use the branch directory.';
      }).finally(() => { loadingMap = false; });
    }
    function selectBranch(n) {
      X.branch = n;
      FP.active = null; renderFilters(); update(true);
    }

    panel.addEventListener('click', e => {
      const t = e.target.closest('[data-xm],[data-xd],[data-xall],[data-xreset],[data-xclear]'); if (!t) return;
      const ds = t.dataset;
      if (ds.xm) { if (X.mode !== ds.xm) { X.mode = ds.xm; FP.active = null; renderFilters(); update(true); ensureMap(); } }
      else if (ds.xd != null) { X._d = ds.xd; update(true); }
      else if (ds.xall != null) { e.stopPropagation(); setPanel(FP.active === 'branch' ? null : 'branch'); }   // the shared region-wise selector
      else if (ds.xreset != null) { selectBranch(null); panel.querySelector('[data-xall]').focus(); }
      else if (ds.xclear === 'd') { X.dq = ''; $('xdq').value = ''; t.hidden = true; deptList(d0()); $('xdq').focus(); }
    });
    $('xdq').addEventListener('input', e => { X.dq = e.target.value; app.querySelector('[data-xclear="d"]').hidden = !X.dq; deptList(d0()); });

    X.feed = SLIC.infiniteGallery($('xg'), {
      showEvent: true, get title() { return $('xTitle') ? $('xTitle').textContent : 'Photo Gallery'; },
      query: () => ({ eventId: X.event, year: X.year, branchId: X.branch, departmentId: X.dept, sort: X.sort, seed: X.seed }),
      empty: `<div class="gf-empty">${icon('album')}<h3>No photographs here yet</h3><p>Try another event, branch or department.</p></div>`
    });
    renderFilters(); update(false); ensureMap();
  }

  /* ---------------- COMPETITIONS ---------------- */
  /* Public showcase only (no entry / judging / deadline status). Two experiences share every component:
       #/competitions/open · #/competitions/internal            full-screen featured slider
       #/competitions/open/all · #/competitions/internal/all    directory   (old /public and /employee links redirect)
       #/competition?id=<slug>                                    one reusable competition page
     Data: data/GALLERY_COMPETITIONS.json — details + presentation (display, theme, labels, galleryUrl) + categories + entries (approved
     public fields only) + recognitions (competitions.winners_json). Landing sliders: data/GALLERY_WEBSITE_CONTENT.json (OPEN_COMPETITIONS /
     INTERNAL_COMPETITIONS rows, resolved by SLIC.pageSlides). */
  const CTYPE = {
    open: { ...SLIC.COMP_TYPES.open, hi: 'Open', tag: SLIC.COMP_TYPES.open.desc, interval: 7000,
      theme: SLIC.THEMES.open },
    internal: { ...SLIC.COMP_TYPES.internal, hi: 'Internal', tag: SLIC.COMP_TYPES.internal.desc, interval: 7000,
      theme: SLIC.THEMES.internal }
  };
  const COMPS = SLIC.DATA.competitions.filter(c => c.visibility === 'public' && CTYPE[c.type]);
  /* a competition's own approved media only (its entries and highlights) — never photos borrowed from events */
  const ownMedia = c => new Set([...(c.entries || []).filter(e => e.visibility === 'public' && e.media).map(e => e.media), ...(c.highlights || [])]);
  /* featured slides of a landing page: the competition plus its slider photographs and interval (website_content) */
  const featured = type => SLIC.pageSlides(type === 'open' ? 'OPEN_COMPETITIONS' : 'INTERNAL_COMPETITIONS').map(s => ({ ...s.rec, slidePhotos: s.photos.map(p => p[0]), interval: s.duration }));
  const collageSets = c => [c.slidePhotos];
  const compHref = c => c.galleryUrl || `#/competition?id=${encodeURIComponent(c.slug)}`;      // galleryUrl keeps an existing gallery (e.g. the Art Gallery)
  const allHref = type => `#/competitions/${type}/all`;
  const coverOf = c => (ownMedia(c).has(c.cover) ? c.cover : [...ownMedia(c)][0]) || '';
  const compMeta = c => (c.stats || []).map(([n, l]) => `${n} ${l}`).join(' · ');
  const CL = { 1: ['1/1/3/13'], 2: ['1/1/3/8', '1/8/3/13'] };
  const CS = { type: '', i: 0, set: 0, playing: true, timer: null, tok: 0 };

  /* ---- landing: homepage full-screen layout (body.is-home), type theme, synced title + collage ---- */
  function compLanding(type) {
    const T = CTYPE[type], FEAT = featured(type);
    if (CS.type !== type) { CS.type = type; CS.i = 0; CS.set = 0; }
    app.innerHTML = header('Competitions') + `<div class="home-screen cp-landing cp-${type}">
      <section class="band home-band cp-band" id="cpBand" style="background:${T.theme.bg}">
        <a class="cp-kicker" href="${allHref(type)}" style="color:${T.theme.title}">${esc(T.label)}</a>
        <a class="cp-explore" href="${allHref(type)}" style="color:${T.theme.title}">Explore all competitions <span aria-hidden="true">→</span></a>
        <div class="eyebrow" id="cpEye"></div><h1 id="cpTitle"></h1><p id="cpSub"></p></section>
      ${FEAT.length ? `<section class="stage cp-stage" aria-roledescription="carousel" aria-label="Featured ${esc(T.label)}"><div class="stage-frame"><div class="collage fade" id="cpCollage"></div><div class="loader hidden" id="cpLoader"><span>Loading photographs</span></div></div>
        <button class="arrow prev" id="cpPrev" aria-label="Previous competition">‹</button><button class="arrow next" id="cpNext" aria-label="Next competition">›</button></section>
      <div class="home-bar cp-bar"><div class="bar-left"><div class="ev-nav" id="cpNav"></div><span class="cp-sep"></span><div class="dots" id="cpDots"></div><button class="play" id="cpPlay" aria-label="Pause or play"></button></div>
        <div class="cp-actions"><a class="cp-all" href="${allHref(type)}">Explore All Competitions</a><a class="btn" id="cpCta" href="#">View Competition Gallery <span>→</span></a></div></div>`
      : `<section class="cp-none"><p>Featured ${esc(T.label.toLowerCase())} will appear here once they are published.</p><a class="btn" href="${allHref(type)}" style="background:${T.theme.btnBg}">Explore All Competitions</a></section>`}
    </div>${latestSection(type)}` + footer();
    const $ = id => document.getElementById(id);
    const th = c => ({ ...T.theme, ...(c.theme || {}) });
    function paint() {                                    // title, theme, controls — called together with the collage swap
      const c = FEAT[CS.i], t = th(c), d = c.display || {};
      $('cpBand').style.background = t.bg; $('cpEye').textContent = d.eyebrow || ''; $('cpEye').style.color = t.eye;
      $('cpTitle').innerHTML = `${esc(d.pre || '')}<em style="font-style:italic;${SLIC.hiStyle(t.hiC)}">${esc(d.hi || c.title)}</em>${esc(d.post || '')}`; $('cpTitle').style.color = t.title;
      $('cpSub').textContent = d.sub || c.description || ''; $('cpSub').style.color = t.sub;
      app.querySelectorAll('.cp-kicker,.cp-explore').forEach(a => a.style.color = t.title);
      $('cpNav').innerHTML = FEAT.map((x, i) => (i ? '<span class="dia"></span>' : '') + `<button class="${i === CS.i ? 'on' : ''}" data-i="${i}" aria-current="${i === CS.i}">${esc(x.short || x.title)}</button>`).join('');
      $('cpNav').querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      $('cpDots').innerHTML = FEAT.map((_, i) => `<span class="${i === CS.i ? 'on' : ''}"></span>`).join('');
      $('cpPlay').textContent = CS.playing ? '❚❚' : '▶'; $('cpPlay').setAttribute('aria-label', CS.playing ? 'Pause slideshow' : 'Play slideshow');
      $('cpCta').href = compHref(c); $('cpCta').style.background = t.btnBg; $('cpCta').style.color = t.btnFg;
    }
    function show(i, set = 0, first) {
      CS.i = (i + FEAT.length) % FEAT.length; CS.set = set; const tok = ++CS.tok, c = FEAT[CS.i], imgs = collageSets(c)[set] || collageSets(c)[0];
      const col = $('cpCollage'); if (!col) return; col.classList.add('fade');
      const slow = setTimeout(() => tok === CS.tok && $('cpLoader')?.classList.remove('hidden'), first ? 0 : 400);
      Promise.all([preload(imgs.map(p => src(p))), new Promise(r => setTimeout(r, first ? 0 : 420))]).then(() => {
        clearTimeout(slow); if (tok !== CS.tok || !$('cpCollage')) return;
        $('cpLoader').classList.add('hidden'); paint();                                   // the title changes only with its photographs
        const n = imgs.length, L = CL[n] || LAYOUTS[n];
        col.className = `collage fade${c.presentation === 'artwork' ? ' cp-art' : ''} n${n}`;
        col.innerHTML = imgs.map((p, k) => ph(p, { contain: true, label: `${c.title}`, style: `grid-area:${L[k]}`, attr: `data-go="${esc(compHref(c))}"` })).join('');
        setTimeout(() => tok === CS.tok && col.classList.remove('fade'), 60);
        const nx = FEAT[(CS.i + 1) % FEAT.length]; setTimeout(() => preload(collageSets(nx)[0].map(p => src(p))), 1200);   // next slide ready before it is needed
      });
    }
    const step = d => { const sets = collageSets(FEAT[CS.i]); if (d > 0 && CS.set + 1 < sets.length) show(CS.i, CS.set + 1); else show(CS.i + d); };
    const restart = () => { clearInterval(CS.timer); CS.timer = setInterval(() => {
      if (!$('cpCollage')) return clearInterval(CS.timer);
      if (CS.playing && !document.querySelector('.viewer') && !document.body.classList.contains('m-sheet-open') && !matchMedia('(prefers-reduced-motion: reduce)').matches) step(1); }, (FEAT[CS.i] && FEAT[CS.i].interval) || T.interval); };
    const manual = fn => { fn(); restart(); };          // manual navigation restarts the countdown
    if (!FEAT.length) { const t = T.theme; $('cpEye').textContent = T.tag; $('cpEye').style.color = t.eye; $('cpTitle').innerHTML = `<em style="font-style:italic;${SLIC.hiStyle(t.hiC)}">${esc(T.hi)}</em> Competitions`; $('cpTitle').style.color = t.title; return; }
    $('cpPrev').onclick = () => manual(() => show(CS.i - 1)); $('cpNext').onclick = () => manual(() => show(CS.i + 1));
    $('cpPlay').onclick = () => { CS.playing = !CS.playing; paint(); };
    $('cpNav').addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) manual(() => show(+b.dataset.i)); });
    $('cpCollage').addEventListener('click', e => { const t = e.target.closest('[data-go]'); if (t) location.hash = t.dataset.go.replace(/^#/, ''); });
    let x0; $('cpCollage').addEventListener('touchstart', e => x0 = e.touches[0].clientX, { passive: true });
    $('cpCollage').addEventListener('touchend', e => { const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) manual(() => show(CS.i + (dx < 0 ? 1 : -1))); });
    CS.keys = e => { if (!$('cpCollage') || document.querySelector('.viewer,.nav-dd.open') || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') manual(() => show(CS.i + (e.key === 'ArrowRight' ? 1 : -1))); };
    show(Math.min(CS.i, FEAT.length - 1), 0, true); restart();
  }
  document.addEventListener('keydown', e => CS.keys && CS.keys(e));

  /* ---- Latest Competitions (landing pages): newest three of this type; latestOrder overrides the date order ---- */
  function latestSection(type) {
    const L = COMPS.filter(c => c.type === type).sort((a, b) => (a.latestOrder ?? 1e9) - (b.latestOrder ?? 1e9) || (b.date || '').localeCompare(a.date || '')).slice(0, 3);
    if (!L.length) return '';
    const img = (c, full) => { const cv = coverOf(c); return cv ? `<img src="${SLIC.src(cv, !full)}" alt="${esc(c.title)}" loading="lazy" decoding="async" onload="this.classList.add('in')">` : `<span class="cp-nocover" style="background:${(c.theme || CTYPE[type].theme).bg}"><em>${esc(c.short || c.title)}</em></span>`; };
    const [m, ...rest] = L;
    const main = `<a class="evp-feat cpl-main" href="${compHref(m)}" aria-label="${esc(m.title)}: view competition"><div class="evp-feat-img">${img(m, true)}</div>
      <div class="evp-feat-info"><span class="evp-date">${esc(m.dateLabel || m.year)}</span><h3>${esc(m.title)}</h3>${(m.display || {}).sub || m.description ? `<p>${esc((m.display || {}).sub || m.description)}</p>` : ''}
        ${compMeta(m) ? `<ul class="evp-stats"><li>${icon('album')}${esc(compMeta(m))}</li></ul>` : ''}<span class="evp-btn">View Competition${icon('arrow')}</span></div></a>`;
    const small = c => `<a class="evp-card cpl-card" href="${compHref(c)}"><div class="evp-cover">${img(c)}</div><div class="evp-body"><span class="evp-date">${esc(c.dateLabel || c.year)}</span><h3>${esc(c.title)}</h3>${compMeta(c) ? `<p class="cp-meta">${esc(compMeta(c))}</p>` : ''}<span class="evp-go">View Competition${icon('arrow')}</span></div></a>`;
    return `<main class="wrap wide evp cpl cp-${type}"><section class="evp-sec"><div class="evp-head"><h2>Latest Competitions</h2><a class="cpl-all" href="${allHref(type)}">View All Competitions${icon('arrow')}</a></div>
      <div class="cpl-grid n${L.length}">${main}${rest.map(small).join('')}</div></section></main>`;
  }

  /* ---- directory: one per type; Year · Month · Category; header search; count in the heading ---- */
  const CPF = { year: '', month: '', cat: '', q: '', branch: null, dept: '', event: '', sort: 'featured', options: null, countFn: null };
  function compDirectory(type) {
    const T = CTYPE[type], LIST = COMPS.filter(c => c.type === type);
    FP.active = null; FP.ui = {}; MOUNTS = []; F = CPF; if (CPF.type !== type) Object.assign(CPF, { type, year: '', month: '', cat: '' });
    app.innerHTML = header('Competitions') + pageHero({ cls: 'hero-tight cp-dir-hero', back: [`#/competitions/${type}`, 'Featured showcase'], eyebrow: T.label, pre: 'Explore ', hi: T.hi, post: ' Competitions', sub: T.tag,
        bg: `linear-gradient(180deg,rgba(255,255,255,0) 60%,#fff 100%),${T.theme.bg}`, eye: T.theme.eye, title: T.theme.title, hiC: T.theme.hiC, subC: T.theme.sub })
      + `<main class="wrap wide overlap evp cpp cp-${type}"><div class="gf-wrap evp-filters" id="cpf"></div><div id="cpr"></div></main>` + footer();
    const $ = id => document.getElementById(id), month = c => (c.date || '').slice(5, 7);
    const match = (c, o = {}) => { const f = { ...CPF, ...o }, q = (f.q || '').trim().toLowerCase();
      return (!f.year || String(c.year) === f.year) && (!f.month || month(c) === f.month) && (!f.cat || c.category === f.cat)
        && (!q || [c.title, c.short, c.description, c.category, c.year, c.dateLabel, ...(c.categories || []).map(x => x.name)].join(' ').toLowerCase().includes(q)); };
    CPF.countFn = o => LIST.filter(c => match(c, o)).length;
    CPF.options = { years: [...new Set(LIST.map(c => c.year))].sort().reverse(), months: [...new Set(LIST.map(month).filter(Boolean))].sort(), cats: SLIC.sortByCategory([...new Set(LIST.map(c => c.category).filter(Boolean))]) };
    mountFilters($('cpf'), ['year', 'month', ...(CPF.options.cats.length > 1 ? ['cat'] : [])], { label: 'Competition filters', end: () => '' });
    onApplied = () => list();
    const hs = app.querySelector('form.search'), hq = hs && hs.querySelector('input');
    if (hq) { let t; hq.type = 'search'; hq.placeholder = 'Search competitions…'; hq.value = CPF.q;
      hq.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { CPF.q = hq.value; list(); }, 180); });
      hs.onsubmit = e => { e.preventDefault(); clearTimeout(t); CPF.q = hq.value; list(); }; }
    $('cpr').addEventListener('click', e => { if (e.target.closest('[data-cpclear]')) { CPF.q = ''; if (hq) hq.value = ''; clearAll(); } });
    const card = c => { const cv = coverOf(c);
      return `<a class="evp-card cp-card" href="${compHref(c)}"><div class="evp-cover">${cv ? `<img src="${SLIC.src(cv, true)}" alt="${esc(c.title)}" loading="lazy" decoding="async" onload="this.classList.add('in')">` : `<span class="cp-nocover" style="background:${(c.theme || T.theme).bg}"><em style="${SLIC.hiStyle((c.theme || T.theme).hiC)}">${esc((c.display || {}).hi || c.short || c.title)}</em></span>`}</div>
      <div class="evp-body"><span class="evp-date">${esc(c.dateLabel || c.year)}</span><h3>${esc(c.title)}</h3>${compMeta(c) ? `<p class="cp-meta">${esc(compMeta(c))}</p>` : ''}<span class="evp-go">View Competition${icon('arrow')}</span></div></a>`; };
    function list() {
      const L = LIST.filter(c => match(c)).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      $('cpr').innerHTML = L.length ? `<section class="evp-sec"><div class="evp-head"><h2>All ${esc(T.label)}</h2><span class="evp-n">${L.length} ${L.length === 1 ? 'competition' : 'competitions'}</span></div><div class="evp-grid">${L.map(card).join('')}</div></section>`
        : `<div class="gf-empty evp-empty">${icon('album')}<h3>No matching competitions found.</h3><p>Try another year, month, category or search term.</p><button class="btn ghost" data-cpclear>Clear filters</button></div>`;
    }
    renderFilters(); list();
  }

  /* ---- competition page: left panel (mode + categories) · unified winner slider or entries masonry ---- */
  const CD = { seed: '', key: '', mode: '', cat: '', q: '', wi: 0 };
  function competition() {
    const id = new URLSearchParams(location.hash.split('?')[1] || '').get('id');
    const c = COMPS.find(x => x.slug === id);
    if (!c) { app.innerHTML = header('Competitions') + `<main class="wrap" style="padding:60px 0"><div class="gf-empty"><h3>Competition not found</h3><a class="btn ghost" href="#/competitions/open">${SLIC.COMP_TYPES.open.label}</a></div></main>` + footer(); return; }
    if (CD.key !== c.slug) Object.assign(CD, { key: c.slug, mode: '', cat: '', q: '', wi: 0 });
    const T = CTYPE[c.type], t = { ...T.theme, ...(c.theme || {}) }, d = c.display || {}, L = c.labels || {};
    const entries = (c.entries || []).filter(e => e.visibility === 'public' && e.media), byId = Object.fromEntries(entries.map(e => [e.id, e]));
    const cats = (c.categories || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0)), catOf = k => cats.find(x => x.id === k), catName = k => (catOf(k) || {}).name || '';
    const catIdx = k => k ? cats.findIndex(x => x.id === k) : -1;
    /* every published recognition in one list: category order, then the configured order, then official rank — never shuffled */
    const recs = (c.recognitions || []).filter(r => byId[r.entry]).slice()
      .sort((a, b) => catIdx(byId[a.entry].category) - catIdx(byId[b.entry].category) || (a.order || 0) - (b.order || 0) || (a.rank || 99) - (b.rank || 99));
    const award = e => (recs.find(r => r.entry === e.id) || {}).title || '';
    const modes = [recs.length && ['winners', 'Winners', 'star'], c.showEntries && entries.length && ['entries', L.entries || 'All Entries', 'album']].filter(Boolean);
    if (!modes.some(m => m[0] === CD.mode)) CD.mode = modes[0] ? modes[0][0] : '';
    const inCat = e => !CD.cat || e.category === CD.cat || (catOf(e.category) || {}).parent === CD.cat;
    const count = (mode, k) => (mode === 'winners' ? recs.map(r => byId[r.entry]) : entries).filter(e => !k || e.category === k || (catOf(e.category) || {}).parent === k).length;
    const who = e => [e.name, e.region || e.branch || '', e.members || ''].filter(Boolean).join(' · ');

    app.innerHTML = header('Competitions') + pageHero({ cls: 'hero-tight cpd-hero', back: [allHref(c.type), `All ${T.label.toLowerCase()}`], eyebrow: d.eyebrow || T.label,
        pre: d.pre || '', hi: d.hi || c.title, post: d.post || '', sub: d.sub || '', meta: [c.dateLabel || c.year, ...(c.stats || []).map(([n, l]) => `${n} ${l}`)],
        bg: `linear-gradient(180deg,rgba(255,255,255,0) 62%,#fff 100%),${t.bg}`, eye: t.eye, title: t.title, hiC: t.hiC, subC: t.sub })
      + `<main class="wrap wide overlap cpd cp-${c.type}${c.presentation === 'artwork' ? ' is-art' : ''}" style="--cp-accent:${T.theme.title}">
        <aside class="cpd-panel" aria-label="Explore competition"><h3 class="cpd-ph">Explore Competition</h3><div id="cpModes" class="cpd-modes" role="tablist"></div><div id="cpCats"></div></aside>
        <section class="cpd-main" id="cpMain" aria-live="polite"></section></main>` + footer();
    const $ = id => document.getElementById(id);

    function drawPanel() {
      $('cpModes').innerHTML = modes.map(([k, l, ic]) => `<button role="tab" aria-selected="${CD.mode === k}" class="cpd-mode${CD.mode === k ? ' on' : ''}" data-cm="${k}">${icon(ic)}<span>${esc(l)}</span><b>${count(k, '')}</b></button>`).join('');
      if (cats.length < 2) { $('cpCats').innerHTML = ''; return; }
      const q = CD.q.trim().toLowerCase(), many = cats.length > 8;
      const groups = [...new Set(cats.map(x => x.group || ''))];
      const item = x => `<button class="cpd-cat${CD.cat === x.id ? ' on' : ''}${x.parent ? ' sub' : ''}" data-cc="${esc(x.id)}" aria-pressed="${CD.cat === x.id}" ${count(CD.mode, x.id) ? '' : 'disabled'}><span>${esc(x.name)}</span><b>${count(CD.mode, x.id)}</b></button>`;
      $('cpCats').innerHTML = `<details class="cpd-catbox" ${matchMedia('(max-width:900px)').matches ? '' : 'open'}><summary><span>${esc(c.categoryLabel || 'Categories')}</span><em>${esc(CD.cat ? catName(CD.cat) : 'All categories')}</em></summary>
        ${many ? `<label class="cpd-search">${icon('search')}<input id="cpq" placeholder="Search categories" value="${esc(CD.q)}" aria-label="Search categories"></label>` : ''}
        <div class="cpd-catlist"><button class="cpd-cat${!CD.cat ? ' on' : ''}" data-cc="" aria-pressed="${!CD.cat}"><span>All Categories</span><b>${count(CD.mode, '')}</b></button>
        ${groups.map(g => { const xs = cats.filter(x => (x.group || '') === g && (!q || x.name.toLowerCase().includes(q))); return xs.length ? `${g ? `<h4>${esc(g)}</h4>` : ''}${xs.map(item).join('')}` : ''; }).join('')}</div>
        ${CD.cat ? `<button class="cpd-clear" data-cc="">${icon('x')}Clear selection</button>` : ''}</details>`;
    }
    $('cpModes').addEventListener('click', e => { const b = e.target.closest('[data-cm]'); if (!b || b.dataset.cm === CD.mode) return; CD.mode = b.dataset.cm; CD.wi = 0; drawPanel(); drawMain(); });
    $('cpCats').addEventListener('click', e => { const b = e.target.closest('[data-cc]'); if (!b) return; CD.cat = b.dataset.cc; CD.wi = 0; drawPanel(); drawMain(); });
    $('cpCats').addEventListener('input', e => { if (e.target.id !== 'cpq') return; CD.q = e.target.value; const pos = e.target.selectionStart; drawPanel(); const i = $('cpq'); i.focus(); i.setSelectionRange(pos, pos); });

    /* Winners Wall: every published recognition in one exhibition grid. Display order is shuffled once per page visit
       (CD.seed) around any pinned entries; award titles, ranks and identities always come from the data unchanged. */
    const hash = s => { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; };
    const wallOrder = recs.slice().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (a.pinned && b.pinned ? (a.order || 0) - (b.order || 0) : 0) || hash(CD.seed + a.entry) - hash(CD.seed + b.entry));
    const tier = r => /overall/i.test(r.title) ? 'overall' : r.rank === 1 ? 'gold' : r.rank === 2 ? 'silver' : r.rank === 3 ? 'bronze' : 'merit';
    function drawWinners() {
      const W = wallOrder.filter(r => inCat(byId[r.entry]));
      $('cpMain').onclick = null; $('cpMain').onkeydown = null;
      if (!W.length) { $('cpMain').innerHTML = `<div class="gf-empty">${icon('star')}<h3>No winners in this category</h3></div>`; return; }
      const ratio = m => { const s = SLIC.photoSize && SLIC.photoSize(m); return s ? `${s[0]} / ${s[1]}` : '4 / 3'; };
      $('cpMain').innerHTML = `<div class="evp-head cpw-head"><h2>${icon('trophy', 'ic cpw-hic')}Our Winners${CD.cat ? ` · <em>${esc(catName(CD.cat))}</em>` : ''}</h2><span class="evp-n">${W.length} ${W.length === 1 ? 'winning entry' : 'winning entries'}</span></div>
        <p class="cpw-lede">Celebrating outstanding creativity, talent and achievement.</p>
        <div class="cpw-wall${W.length < 3 ? ' few' : ''}" role="list">${W.map((r, k) => { const e = byId[r.entry];
          return `<figure class="cpw-card t-${tier(r)}" role="listitem"><button class="cpw-pic" data-wk="${k}" style="aspect-ratio:${ratio(e.media)}" aria-label="${esc(r.title)}: ${esc(e.title || e.name)}. Open photograph">
            <img src="${SLIC.src(e.media, true)}" srcset="${SLIC.src(e.media, true)} 420w, ${SLIC.src(e.media)} 1100w" sizes="(max-width:760px) 50vw, 33vw" alt="${esc([e.title, e.name].filter(Boolean).join(' — '))}" loading="${k < 6 ? 'eager' : 'lazy'}" decoding="async" onload="this.classList.add('in')">
            <span class="cpw-tag">${r.rank && tier(r) !== 'merit' && tier(r) !== 'overall' ? `<i>${r.rank}</i>` : ''}${esc(r.title)}</span></button>
            <figcaption>${e.title ? `<b class="cpw-t">“${esc(e.title)}”</b>` : ''}${who(e) ? `<span class="cpw-w">${esc(who(e))}</span>` : ''}${e.category && !CD.cat ? `<span class="cpw-c">${esc(catName(e.category))}</span>` : ''}</figcaption></figure>`; }).join('')}</div>`;
      $('cpMain').onclick = e => { const b = e.target.closest('[data-wk]'); if (!b) return;
        openViewer(W.map(r => { const x = byId[r.entry]; return [x.media, x.title || x.name, { event: [r.title, x.name, catName(x.category)].filter(Boolean).join(' · ') }]; }), +b.dataset.wk, c.title); };
    }
    /* all entries: shared masonry; shuffled once per visit (CD.seed), category changes keep that order */
    function drawEntries() {
      const h = s => { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return x >>> 0; };
      const items = entries.filter(inCat).sort((a, b) => h(CD.seed + a.media) - h(CD.seed + b.media))
        .map(e => ({ id: e.media, caption: c.showEntryInfo ? e.title || '' : '', category: catName(e.category), eventKey: '',
          eventName: c.showEntryInfo ? [e.name, award(e), CD.cat ? '' : catName(e.category)].filter(Boolean).join(' · ') : '' }));
      $('cpMain').onclick = null; $('cpMain').onkeydown = null;
      $('cpMain').innerHTML = `<div class="evp-head cpd-head"><h2>${esc(L.entries || 'All Entries')}${CD.cat ? ` · <em>${esc(catName(CD.cat))}</em>` : ''}</h2><span class="evp-n">${items.length} ${esc(L.entryNoun || 'entries')}</span></div><div id="cpg"></div>`;
      SLIC.infiniteGallery($('cpg'), { title: c.title, showEvent: !!c.showEntryInfo, query: () => ({}),
        fetch: q => { const s = +(q.cursor || 0), it = items.slice(s, s + q.limit), n = s + it.length; return Promise.resolve({ items: it, total: items.length, nextCursor: n < items.length ? String(n) : null }); },
        empty: `<div class="gf-empty">${icon('album')}<h3>Nothing published in this category yet</h3></div>` });
    }
    const drawMain = () => { CD.mode === 'winners' ? drawWinners() : CD.mode === 'entries' ? drawEntries() : ($('cpMain').innerHTML = `<div class="gf-empty"><h3>Content for this competition will appear once it is published.</h3></div>`); };
    drawPanel(); drawMain();
  }

  /* ---------------- router ---------------- */
  const ROUTES = { home, events, event: eventGallery, competition,
    explorer: () => location.replace('#/gallery'), 'gallery-2': () => location.replace('#/gallery'),   // old links → the Gallery
    competitions: () => location.replace('#/competitions/open'),
    'competitions/open': () => compLanding('open'), 'competitions/internal': () => compLanding('internal'),
    'competitions/open/all': () => compDirectory('open'), 'competitions/internal/all': () => compDirectory('internal') };
  /* backward-compatible aliases for the previous classification routes */
  [['public', 'open'], ['employee', 'internal'], ['staff', 'internal']].forEach(([o, n]) => {
    ROUTES['competitions/' + o] = () => location.replace('#/competitions/' + n);
    ROUTES['competitions/' + o + '/all'] = () => location.replace('#/competitions/' + n + '/all');
  });
  const VARIANTS = { ...(SLIC.pageVariants || {}) };   // the Gallery (js/gallery2.js) runs on the shared explorer page logic
  Object.entries(SLIC.pageVariants || {}).forEach(([route, V]) => { ROUTES[route] = () => explorerPage(V); });
  function route() {
    const r = (location.hash.replace('#/', '') || 'home').split('?')[0];
    X.map?.destroy();
    X.map = null;
    X.disposePanel?.();
    X.disposePanel = null;
    if (r !== 'home') clearInterval(state.timer);
    const landing = /^competitions\/(open|internal)$/.test(r);   // competition showcases use the homepage full-screen layout
    document.body.classList.toggle('is-home', !ROUTES[r] || r === 'home' || landing);
    document.body.classList.toggle('is-cp-landing', landing);
    if (r !== 'competition') document.body.classList.remove('cpd-fit');
    if (!landing) CS.keys = null;
    if (r !== 'home') state.keys = null;
    if (VARIANTS[r]) (XS[VARIANTS[r].key] || (XS[VARIANTS[r].key] = makeX())).seed = SLIC.newSeed();   // fresh shuffle per visit
    Object.values(VARIANTS).forEach(V => V.bodyClass && document.body.classList.toggle(V.bodyClass, VARIANTS[r] === V));
    if (r === 'event') { Object.assign(E, { seed: SLIC.newSeed(), tab: 'all', branch: null, dept: '', sort: 'featured' }); }
    if (r === 'competition') CD.seed = SLIC.newSeed();             // entries shuffle once per visit; winners keep their official order
    if (!landing) clearInterval(CS.timer);
    (ROUTES[r] || home)(); window.scrollTo(0, 0);
  }

  /* ---------------- shared search hook (used by the mobile search sheet, js/mobile/mobile-search.js) ----------------
     The sheet is only a different UI: it writes into the same page filter states (Events, Gallery, competition
     directories) and opens the existing page, so there is one search / filtering implementation. */
  SLIC.search = {
    options() {
      const V = eventModel(), off = offFilters(), cats = L => off.includes('cat') ? [] : SLIC.sortByCategory([...new Set(L.filter(Boolean))]);
      return {
        years: [...new Set(V.map(v => v.year))].sort().reverse(), months: [...new Set(V.map(v => v.month))].sort(), monthNames: MONTHS,
        eventCats: cats(V.map(v => v.cat)), showDept: !off.includes('dept'),
        galleryEvents: SLIC.EVENTS.filter(e => e.photos.length).map(e => ({ key: e.key, name: e.name, year: e.year })),
        branchGroups: (bg => ({ label: bg.label, all: bg.all, groups: bg.groups.map(p => ({ name: p.name, branches: p.branches.map(b => b[0]) })) }))(SLIC.branchGroups()),
        departments: off.includes('dept') ? [] : SLIC.DATA.departments.map(d => d.name),
        compTypes: Object.entries(SLIC.COMP_TYPES).map(([k, t]) => [k, t.label]),
        compYears: [...new Set(COMPS.map(c => String(c.year)))].sort().reverse(), compCats: cats(COMPS.map(c => c.category))
      };
    },
    state() {                                   // current selections, so the sheet opens with what is applied
      const g = XS.g2 || makeX();
      return { events: { q: EVP.q, status: EVP.status, year: EVP.year, month: EVP.month, cat: EVP.cat },
        gallery: { event: g.event, year: g.year, mode: g.mode, branch: g._b || '', dept: g._d || '' },
        competitions: { q: CPF.q || '', type: CPF.type || 'open', year: CPF.year || '', cat: CPF.cat || '' } };
    },
    apply(scope, o) {
      let to;
      if (scope === 'competitions') { Object.assign(CPF, { type: o.type || 'open', q: o.q || '', year: o.year || '', month: '', cat: o.cat || '' }); to = `#/competitions/${CPF.type}/all`; }
      else if (scope === 'gallery') {
        const g = XS.g2 || (XS.g2 = makeX());
        Object.assign(g, { event: o.event || '', year: o.event ? String((SLIC.EVENTS.find(e => e.key === o.event) || {}).year || '') : o.year || '', mode: o.dept && !o.branch ? 'dept' : 'branch' });
        g.branch = o.branch || null; g._d = o.dept || ''; to = '#/gallery';
      } else { Object.assign(EVP, { q: o.q || '', status: o.status || '', year: o.year || '', month: o.month || '', cat: o.cat || '' }); to = '#/events'; }
      if (location.hash === to) route(); else location.hash = to;
    },
    count(scope, o) {                            // live result count for the sheet's primary button
      if (scope === 'competitions') return COMPS.filter(c => c.type === (o.type || 'open') && (!o.year || String(c.year) === o.year) && (!o.cat || c.category === o.cat)
        && (!o.q || [c.title, c.short, c.description, c.category, c.year].join(' ').toLowerCase().includes(o.q.trim().toLowerCase()))).length;
      if (scope === 'gallery') return SLIC.countGalleryPhotos({ eventId: o.event || '', year: o.event ? '' : o.year || '', branchId: o.branch || null, departmentId: o.dept || '' });
      const V = eventModel(); return V.filter(v => evMatch(v, { q: o.q || '', status: o.status || '', year: o.year || '', month: o.month || '', cat: o.cat || '', branch: null, dept: '' })).length;
    }
  };

  window.addEventListener('hashchange', route); route();
})();
