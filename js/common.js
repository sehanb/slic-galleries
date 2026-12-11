/* SLIC General Gallery — shared data + helpers */
(function () {
  /* ---- data: loaded from /data/*.json (needs to be served over http, e.g. `npx serve`) ---- */
  const load = f => { const x = new XMLHttpRequest(); x.open('GET', 'data/' + f, false); x.send(); if (x.status && x.status !== 200) throw new Error('Cannot load data/' + f); return JSON.parse(x.responseText); };
  const EVENTS = load('events.json');   // every event: details + its image folder + photos [[file, caption], ...]
  const HOME = load('home.json');       // homepage hero: which events show, their styling and which photos

  /* each event maps to one image folder; a photo id resolves to the folder of the event that owns it.
     "other-folder/id" in an event's photo list borrows a photo from another album. */
  const DIR = {};
  EVENTS.forEach(e => e.photos.forEach(([f]) => { if (!f.includes('/')) DIR[f] = e.folder; }));
  const id = f => f.split('/').pop();
  const src = (n, thumb) => (DIR[n] || 'images/albums') + '/' + n + (thumb ? '-t' : '') + '.jpg';
  const tuples = e => e.photos.map(([f, c]) => [id(f), c]);
  const byKey = Object.fromEntries(EVENTS.map(e => [e.key, e]));

  /* ALBUMS = events shown in the home hero (hero photos first, then the rest of the album); EXTRA = other albums */
  const ALBUMS = {}, EXTRA = {};
  HOME.hero.forEach(h => {
    const e = byKey[h.event], all = tuples(e);
    const first = h.photos.map(p => all.find(t => t[0] === p) || [p, '']);
    ALBUMS[e.key] = { ...e, ...h, key: e.key, name: h.label || e.name, show: h.photos.length, photos: first.concat(all.filter(t => !h.photos.includes(t[0]))) };
  });
  EVENTS.forEach(e => { if (!ALBUMS[e.key] && e.photos.length) EXTRA[e.key] = tuples(e); });
  /* Competition classifications: one place for ids, labels, routes and legacy aliases.
     Older data / stored configs may still say public / employee / staff (or PublicCompetition …) — compType() maps them. */
  const COMP_TYPES = {
    open: { id: 'OpenCompetition', showcase: 'openCompetition', label: 'Open Competitions', singular: 'Open Competition', short: 'Open',
      desc: 'Celebrating creativity and talent across our community.', route: 'competitions/open',
      icon: '<circle cx="12" cy="12" r="8.5"/><circle cx="8.5" cy="10" r="1.2"/><circle cx="12" cy="7.5" r="1.2"/><circle cx="15.5" cy="10" r="1.2"/><path d="M12 20.5c-1.5 0-2-1-2-2s1-1.8 2.2-1.8h1.6a3.2 3.2 0 0 0 3.2-3.2"/>' },
    internal: { id: 'InternalCompetition', showcase: 'internalCompetition', label: 'Internal Competitions', singular: 'Internal Competition', short: 'Internal',
      desc: 'Recognising creativity, excellence and achievements across our teams.', route: 'competitions/internal',
      icon: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20.5h7M10 17h4v3.5h-4z"/>' }
  };
  const LEGACY_COMP_TYPE = { public: 'open', employee: 'internal', staff: 'internal', OpenCompetition: 'open', InternalCompetition: 'internal', PublicCompetition: 'open', EmployeeCompetition: 'internal', StaffCompetition: 'internal' };
  const compType = t => COMP_TYPES[t] ? t : LEGACY_COMP_TYPE[t] || t;
  /* homepage showcase content types (legacy publicCompetition / employeeCompetition still accepted) */
  const SHOWCASE_TYPES = [['event', 'Event'], ...Object.values(COMP_TYPES).map(t => [t.showcase, t.singular])];
  const showcaseType = t => ({ publicCompetition: 'openCompetition', employeeCompetition: 'internalCompetition', staffCompetition: 'internalCompetition' })[t] || t;
  const DATA = {
    past: EVENTS.filter(e => e.date), branches: load('branches.json'), departments: load('departments.json'),
    explorer: load('explorer-photos.json'), branchDirectory: load('branch-directory.json'), branchMaster: load('branches-master.json').branches, competitions: load('competitions.json').competitions.map(c => ({ ...c, type: compType(c.type) })), submissions: load('submissions.json')
  };
  const ALL = [].concat(...Object.values(ALBUMS).map(a => a.photos), ...Object.values(EXTRA));

  const LAYOUTS = {
    3: ['1/1/3/5', '1/5/3/9', '1/9/3/13'], 4: ['1/1/3/5', '1/5/3/9', '1/9/2/13', '2/9/3/13'],
    5: ['1/1/3/7', '1/7/2/10', '1/10/2/13', '2/7/3/10', '2/10/3/13'], 6: ['1/1/2/6', '1/6/2/10', '1/10/2/13', '2/1/3/4', '2/4/3/8', '2/8/3/13'],
    7: ['1/1/3/6', '1/6/2/8', '1/8/2/10', '1/10/2/13', '2/6/3/9', '2/9/3/11', '2/11/3/13'],
    8: ['1/1/3/5', '1/5/2/7', '1/7/2/10', '1/10/2/13', '2/5/3/7', '2/7/3/9', '2/9/3/11', '2/11/3/13'],
    9: ['1/1/3/5', '1/5/2/7', '1/7/2/9', '1/9/2/11', '1/11/2/13', '2/5/3/7', '2/7/3/9', '2/9/3/11', '2/11/3/13']
  };

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* photo tile: name = photo id or '' for placeholder */
  function ph(name, o = {}) {
    const st = o.style ? ` style="${o.style}"` : '';
    const cls = 'ph' + (o.contain ? ' contain' : '') + (o.zoom ? ' zoom' : '') + (name ? '' : ' empty') + (o.cls ? ' ' + o.cls : '');
    const data = (o.zoom && name ? ` data-photo="${name}"` : '') + (o.attr ? ' ' + o.attr : '');
    if (!name) return `<div class="${cls}"${st}>${o.label ? `<span class="cap">${esc(o.label)}</span>` : ''}</div>`;
    const s = src(name, o.thumb);
    if (o.contain) return `<div class="${cls}"${st}${data}><img class="blur" src="${src(name, true)}" alt="" aria-hidden="true"><img class="main" src="${s}" alt="${esc(o.label || '')}"></div>`;
    if (o.responsive) return `<div class="${cls}"${st}${data}><img src="${src(name, true)}" srcset="${src(name, true)} 420w, ${src(name)} 1100w" sizes="${o.sizes || '(max-width:760px) 50vw, 30vw'}" alt="${esc(o.label || '')}" loading="${o.priority ? 'eager' : 'lazy'}" decoding="async"${o.priority ? ' fetchpriority="high"' : ''} onload="this.parentNode.classList.add('ok')" onerror="this.parentNode.classList.add('ok')"></div>`;
    return `<div class="${cls}"${st}${data}><img src="${s}" alt="${esc(o.label || '')}" loading="lazy" decoding="async"></div>`;
  }

  const imgCache = {};
  const preload = list => Promise.all(list.map(s => imgCache[s] || (imgCache[s] = new Promise(res => {
    const i = new Image(); i.onload = () => Promise.race([i.decode ? i.decode().catch(() => {}) : 0, new Promise(r => setTimeout(r, 250))]).then(res); i.onerror = res; i.src = s; setTimeout(res, 8000);
  }))));

  function header(active) {
    const items = [['Home', 'home'], ['Events', 'events'], ['Gallery', 'gallery'], ['Competitions', 'competitions']];
    const COMP = Object.values(COMP_TYPES).map(t => [t.label, t.desc, t.route, t.icon]);
    const ddIc = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
    const link = ([n, r]) => r === 'competitions'
      ? `<div class="nav-dd${n === active ? ' on' : ''}"><button type="button" class="nav-dd-t${n === active ? ' on' : ''}" aria-haspopup="true" aria-expanded="false">${n}<span class="nav-dd-chev" aria-hidden="true"></span></button>
          <div class="nav-dd-menu" role="menu">${COMP.map(([t, s, h, ic]) => `<a role="menuitem" href="#/${h}">${ddIc(ic)}<span><b>${t}</b><small>${s}</small></span></a>`).join('')}</div></div>`
      : `<a href="#/${r}" class="${n === active ? 'on' : ''}">${n}</a>`;
    const links = items.map(link).join('');
    const mlinks = items.map(([n, r]) => r === 'competitions'
      ? `<span class="m-group${n === active ? ' on' : ''}">Competitions</span>${COMP.map(([t, , h]) => `<a class="m-sub" href="#/${h}">${t}</a>`).join('')}`
      : `<a href="#/${r}" class="${n === active ? 'on' : ''}">${n}</a>`).join('');
    return `<header class="site-header">
      <a class="brand" href="#/home"><img class="logo" src="images/slic-logo.png" alt="SLIC General"><span class="sep"></span><img class="anniv" src="images/anniv65.png" alt="65th Anniversary — Years of Trust, Protection and Progress"></a>
      <nav class="nav">${links}</nav>
      <form class="search" onsubmit="event.preventDefault();location.hash='#/gallery'"><input placeholder="Search events, branches, photos…" aria-label="Search"><button class="go" aria-label="Search"></button></form>
      <button class="burger" aria-label="Menu" onclick="document.querySelector('.mobile-nav').classList.toggle('open')"><span></span><span></span><span></span></button>
    </header><nav class="mobile-nav">${mlinks}</nav>`;
  }
  /* Competitions dropdown: click toggles (hover also opens on desktop via CSS); outside click, Escape or choosing closes */
  document.addEventListener('click', e => {
    const t = e.target.closest('.nav-dd-t'), open = document.querySelector('.nav-dd.open');
    if (t) { const dd = t.parentNode, on = !dd.classList.contains('open'); open && open !== dd && open.classList.remove('open'); dd.classList.toggle('open', on); t.setAttribute('aria-expanded', on); if (on) dd.querySelector('a').focus({ preventScroll: true }); return; }
    if (open && (!open.contains(e.target) || e.target.closest('a'))) { open.classList.remove('open'); open.querySelector('.nav-dd-t').setAttribute('aria-expanded', 'false'); }
    if (e.target.closest('.mobile-nav a')) document.querySelector('.mobile-nav')?.classList.remove('open');
  });
  document.addEventListener('keydown', e => {
    const dd = document.querySelector('.nav-dd.open'); if (!dd) return;
    const items = [...dd.querySelectorAll('a')], i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { dd.classList.remove('open'); dd.querySelector('.nav-dd-t').setAttribute('aria-expanded', 'false'); dd.querySelector('.nav-dd-t').focus(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
  });
  const footer = () => `<footer class="site-footer">
    <img class="footer-waves" src="images/home-footer-waves.svg" alt="">
    <img class="footer-skyline" src="images/home-footer-skyline.svg" alt="SLIC building and Sri Lankan landmarks">
  </footer>`;

  /* ---- full-screen viewer (shared) ----
     openViewer(list, start, title, opts)
       list:  live array of [photoId, caption, info?]; info = { event, eventKey } (the gallery may append to it while open)
       title: heading shown top-left (e.g. "Photo Gallery" or the event name)
       opts.more():      load the next batch when nearing the end → Promise<boolean added>
       opts.eventLink:   show "View <event> Gallery" (Gallery page only)
     Keyboard: ← → navigate, Esc closes. No download control. */
  const VI = {
    prev: '<path d="m14.5 5-7 7 7 7"/>', next: '<path d="m9.5 5 7 7-7 7"/>', close: '<path d="M6 6l12 12M18 6 6 18"/>',
    play: '<path d="M8 5.5v13l10.5-6.5z"/>', pause: '<path d="M8.5 5.5v13M15.5 5.5v13"/>',
    fs: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', fsx: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
    album: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m20.5 16-4.5-4.5L7 19.5"/>'
  };
  const vic = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${VI[k]}</svg>`;

  function openViewer(list, start, title, opts = {}) {
    let i = Math.max(0, start), slide = null, fetching = false, drawnThumbs = 0;
    const el = document.createElement('div'); el.className = 'viewer'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', title || 'Photo viewer');
    el.innerHTML = `<div class="viewer-top">
        <div class="vt-left"><b class="v-count"></b><span class="v-title">${esc(title || '')}</span></div>
        <div class="tools">
          <button class="vt-btn" data-a="slide"></button>
          <button class="vt-btn" data-a="fs"></button>
          ${opts.eventLink ? '<a class="vt-event" data-a="event" href="#"></a>' : ''}
          <button class="vt-close" data-a="close" aria-label="Close gallery" title="Close (Esc)">${vic('close')}</button>
        </div></div>
      <div class="viewer-main">
        <button class="nav-btn prev" data-a="prev" aria-label="Previous photograph">${vic('prev')}</button>
        <img class="v-img" alt="" draggable="false">
        <button class="nav-btn next" data-a="next" aria-label="Next photograph">${vic('next')}</button>
      </div>
      <div class="viewer-info"><b class="v-cap"></b><span class="v-meta"></span></div>
      <div class="viewer-strip">
        <button class="strip-nav" data-a="sl" aria-label="Earlier thumbnails">${vic('prev')}</button>
        <div class="strip" role="listbox" aria-label="Photographs"></div>
        <button class="strip-nav" data-a="sr" aria-label="Later thumbnails">${vic('next')}</button>
      </div>`;
    const $ = s => el.querySelector(s), strip = $('.strip'), img = $('.v-img');
    const arrows = () => { const max = strip.scrollWidth - strip.clientWidth - 2; el.querySelector('[data-a=sl]').disabled = strip.scrollLeft <= 2; el.querySelector('[data-a=sr]').disabled = strip.scrollLeft >= max; };
    const syncThumbs = () => {                       // append thumbnails for photos the gallery added since last time
      if (drawnThumbs < list.length) {
        strip.insertAdjacentHTML('beforeend', list.slice(drawnThumbs).map(([m, l], k) => `<button data-i="${drawnThumbs + k}" role="option" aria-label="${esc(l || 'Photograph ' + (drawnThumbs + k + 1))}"><img src="${src(m, true)}" alt="" draggable="false" loading="lazy"></button>`).join(''));
        drawnThumbs = list.length;
      }
    };
    const toolbar = () => {
      const fsOn = !!document.fullscreenElement;
      $('[data-a=slide]').innerHTML = `${vic(slide ? 'pause' : 'play')}<span>${slide ? 'Pause slideshow' : 'Slideshow'}</span>`;
      $('[data-a=fs]').innerHTML = `${vic(fsOn ? 'fsx' : 'fs')}<span>${fsOn ? 'Exit full screen' : 'Full screen'}</span>`;
    };
    function draw() {
      syncThumbs();
      const [n, l, info = {}] = list[i];
      $('.v-count').innerHTML = `${i + 1} <span>/ ${list.length}</span>`;
      img.classList.add('swap');
      const next = new Image(); next.src = src(n);
      const show = () => { if (list[i][0] !== n) return; img.src = next.src; img.alt = l || ''; img.classList.remove('swap'); };
      next.decode ? next.decode().then(show, show) : (next.onload = show);
      $('.v-cap').textContent = l || '';
      $('.v-meta').textContent = info.event || '';
      $('.v-meta').hidden = !info.event;
      const ev = $('.vt-event');
      if (ev) { ev.hidden = !info.eventKey; ev.innerHTML = `${vic('album')}<span>View ${esc(info.event || 'Event')} Gallery</span><i aria-hidden="true">→</i>`; ev.href = '#/event?id=' + encodeURIComponent(info.eventKey || ''); ev.title = 'View ' + (info.event || 'event') + ' gallery'; ev.setAttribute('aria-label', ev.title); }
      strip.querySelectorAll('.on').forEach(b => { b.classList.remove('on'); b.setAttribute('aria-selected', 'false'); });
      const on = strip.querySelector(`[data-i="${i}"]`);
      if (on) { on.classList.add('on'); on.setAttribute('aria-selected', 'true'); strip.scrollTo({ left: on.offsetLeft - strip.clientWidth / 2 + on.offsetWidth / 2, behavior: 'smooth' }); }
      toolbar(); setTimeout(arrows, 350);
    }
    const go = d => {
      if (d > 0 && opts.more && !fetching && i >= list.length - 3) {   // near the end: ask the gallery for its next batch
        const atEnd = i === list.length - 1; fetching = true;
        opts.more().then(added => { fetching = false; if (added) { if (atEnd) i++; draw(); } else if (atEnd) { i = 0; draw(); } }, () => { fetching = false; });
        if (atEnd) return;
      }
      i = (i + d + list.length) % list.length; draw();
    };
    const close = () => { clearInterval(slide); slide = null; if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); el.remove(); document.removeEventListener('keydown', key); document.removeEventListener('fullscreenchange', toolbar); removeEventListener('hashchange', close); document.body.style.overflow = ''; };
    const key = e => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); if (e.key === 'Escape') close(); };
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-a],[data-i]'); if (!b) return;
      if (b.dataset.i) { i = +b.dataset.i; draw(); return; }
      const a = b.dataset.a;
      if (a === 'prev') go(-1); if (a === 'next') go(1); if (a === 'close') close();
      if (a === 'sl' || a === 'sr') strip.scrollBy({ left: (a === 'sl' ? -1 : 1) * strip.clientWidth * .8, behavior: 'smooth' });
      if (a === 'fs') (document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen && el.requestFullscreen());
      if (a === 'slide') { if (slide) { clearInterval(slide); slide = null; } else slide = setInterval(() => go(1), 3500); toolbar(); }
      if (a === 'event') { e.preventDefault(); const href = b.getAttribute('href'); close(); location.hash = href; }   // stops slideshow, leaves gallery filters behind
    });
    el.addEventListener('contextmenu', e => { if (e.target.tagName === 'IMG') e.preventDefault(); });
    strip.addEventListener('scroll', arrows, { passive: true });
    let x0 = null; $('.viewer-main').addEventListener('touchstart', e => x0 = e.touches[0].clientX, { passive: true });
    $('.viewer-main').addEventListener('touchend', e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); x0 = null; });
    document.addEventListener('keydown', key); document.addEventListener('fullscreenchange', toolbar); addEventListener('hashchange', close); document.body.style.overflow = 'hidden';   // leaving the page (e.g. Back) closes it
    document.body.appendChild(el); draw(); $('.vt-close').focus({ preventScroll: true });
  }

  /* ================= gallery loading: config, photo library, paged feed, infinite gallery ================= */
  const galleryConfig = {
    initialPhotoCount: 24,      // first batch
    loadMoreCount: 24,          // each further batch
    scrollTriggerOffset: 300,   // px before the end of the loaded photos that the next batch starts loading
    shuffleOnInitialLoad: true, // a new seed per page visit / reload / different event
    shuffleOnFilterChange: false,
    shuffleOnLoadMore: false,
    infiniteScroll: true,
    lazyLoadImages: true
  };

  /* one record per published photo (a photo listed in several events belongs to all of them) */
  const FEATURED = new Set(HOME.hero.flatMap(h => h.photos));
  const PHOTOS = (() => {
    const m = new Map();
    EVENTS.forEach(e => e.photos.forEach(([f, caption, category]) => {
      const pid = id(f), own = !f.includes('/');
      const r = m.get(pid) || m.set(pid, { id: pid, caption, category: '', events: [], year: e.year || 0, eventName: e.name, eventKey: e.key, featured: FEATURED.has(pid), published: true }).get(pid);
      if (!r.events.includes(e.key)) r.events.push(e.key);
      if (category) r.category = category;
      if (own) { r.year = e.year || 0; r.eventName = e.name; r.eventKey = e.key; r.caption = caption; }   // the album that holds the file
    }));
    return [...m.values()];
  })();

  const hash32 = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const newSeed = () => galleryConfig.shuffleOnInitialLoad ? ((window.crypto && crypto.getRandomValues) ? crypto.getRandomValues(new Uint32Array(1))[0] : Math.floor(Math.random() * 4294967296)).toString(36) : '0';
  /* Sample data has no branch/department on photos yet: until it does, a photo counts as belonging to ~55% of
     branches and departments, chosen deterministically so results stay stable. Replace with real ids. */
  const tagged = (p, key) => hash32(p.id + '|' + key) % 100 < 55;

  /* Client-side stand-in for  GET /api/gallery/photos?eventId&year&branchId&departmentId&category&featuredOnly&sort&seed&cursor&limit
     Order = sort key, then hash(seed, photo id), then photo id → the same seed always gives the same order, so pages never overlap.
     Swap the body for a fetch() to the real endpoint; the callers don't change. */
  function matchingGalleryPhotos(q) {
    return PHOTOS.filter(p => p.published
      && (!q.eventId || p.events.includes(q.eventId)) && (!q.year || p.year === +q.year)
      && (!q.branchId || tagged(p, 'b:' + q.branchId)) && (!q.departmentId || tagged(p, 'd:' + q.departmentId))
      && (!q.category || p.category === q.category) && (!q.featuredOnly || p.featured));
  }
  const countGalleryPhotos = q => matchingGalleryPhotos(q).length;

  function fetchGalleryPhotos(q) {
    const list = matchingGalleryPhotos(q);
    const rnd = p => hash32(q.seed + ':' + p.id);
    const by = { featured: (a, b) => b.featured - a.featured, newest: (a, b) => b.year - a.year, oldest: (a, b) => a.year - b.year, event: (a, b) => a.eventName.localeCompare(b.eventName) }[q.sort] || (() => 0);
    list.sort((a, b) => by(a, b) || rnd(a) - rnd(b) || (a.id < b.id ? -1 : 1));
    const start = +(q.cursor || 0), items = list.slice(start, start + q.limit), next = start + items.length;
    return Promise.resolve({ items, total: list.length, nextCursor: next < list.length ? String(next) : null });
  }

  /* masonry layout settings (one place; CSS reads the margins/gap/radius from the custom properties set below) */
  const galleryLayoutConfig = {
    columns: [[1140, 5], [880, 4], [640, 3], [280, 2], [0, 1]],   // [min gallery width (px), columns] — the gallery's own width, so narrower layouts (Explorer) get fewer columns
    desktopGap: 10, mobileGap: 6,
    desktopMargin: 28, mobileMargin: 10,
    borderRadius: 7,
    minRatio: 0.55, maxRatio: 1.7      // height / width limits for very wide or very tall photos (cropped centre)
  };
  const SIZES = load('photo-sizes.json');   // { id: [width, height] } so tiles are sized before the image loads

  /* infiniteGallery(host, { query: () => params, title, empty, onTotal, showEvent })
     showEvent: true shows the event name + description on every tile (Gallery); false keeps tiles bare (Event Gallery).
     Shared by the Gallery and Event Gallery pages. Loads batches through fetchGalleryPhotos as the visitor scrolls;
     call .reload() after filters change (pagination resets, the seed inside query stays, replies to an older filter are ignored).
     Layout: absolutely positioned masonry. Tiles stay in feed order in the DOM (keyboard / screen-reader order), each goes into
     the currently shortest column, and heights come from SIZES — so nothing moves when images finish loading. */
  function infiniteGallery(host, opts) {
    const C = galleryConfig, L = galleryLayoutConfig;
    let loaded = [], view = [], cursor = null, done = false, busy = false, failed = false, token = 0, total = 0;
    let cols = 0, cw = 0, gap = 0, colH = [];
    host.innerHTML = '<div class="ig-grid ig-masonry" role="list"></div><div class="ig-foot" aria-live="polite"></div><div class="ig-sentinel" aria-hidden="true"></div>';
    const grid = host.querySelector('.ig-grid'), foot = host.querySelector('.ig-foot'), sentinel = host.querySelector('.ig-sentinel');
    const vw = () => document.documentElement.clientWidth || innerWidth;   // layout width (innerWidth can be stale on mobile)
    const colCount = () => L.columns.find(([w]) => (grid.clientWidth || vw()) >= w)[1];
    const ratio = p => { const s = SIZES[p.id]; return Math.min(L.maxRatio, Math.max(L.minRatio, s ? s[1] / s[0] : 0.75)); };
    const info = p => [p.eventName, p.category].filter(Boolean).join(' · ');
    const tile = (p, k) => `<button class="ph zoom ig-tile" role="listitem" data-photo="${p.id}" data-k="${k}" aria-label="${esc(p.caption)}, ${esc(info(p))}. Open photograph">
        <img src="${src(p.id, true)}" srcset="${src(p.id, true)} 420w, ${src(p.id)} 1100w" sizes="(max-width:760px) ${Math.round(100 / Math.max(1, colCount()))}vw, ${Math.round(100 / colCount())}vw" alt="" loading="${k < 10 ? 'eager' : 'lazy'}" decoding="async"${k < 5 ? ' fetchpriority="high"' : ''} onload="this.parentNode.classList.add('ok')" onerror="this.parentNode.classList.add('ok')">
        ${opts.showEvent ? `<span class="ig-info"><b class="ig-event">${esc(p.eventName)}</b>${p.caption ? `<span class="ig-desc">${esc(p.caption)}</span>` : ''}</span>` : ''}</button>`;

    function measure() {
      cols = colCount(); gap = vw() >= 768 ? L.desktopGap : L.mobileGap;
      cw = (grid.clientWidth - gap * (cols - 1)) / cols; colH = Array(cols).fill(0);
    }
    function position(el, r) {                  // next tile into the shortest column
      const c = colH.indexOf(Math.min(...colH)), h = Math.round(cw * r);
      el.style.cssText = `width:${cw}px;height:${h}px;transform:translate(${Math.round(c * (cw + gap))}px,${colH[c]}px)`;
      colH[c] += h + gap; grid.style.height = Math.max(0, Math.max(...colH) - gap) + 'px';
    }
    function place(items, from) {               // append only: tiles already on screen keep their place
      if (!cols) measure();
      grid.insertAdjacentHTML('beforeend', items.map((p, j) => tile(p, from + j)).join(''));
      const els = grid.querySelectorAll('.ig-tile'); items.forEach((p, j) => position(els[from + j], ratio(p)));
    }
    function relayout() {                       // width changed: same photos, same order, new columns
      if (!loaded.length) return;
      measure(); grid.querySelectorAll('.ig-tile').forEach((el, k) => position(el, ratio(loaded[k])));
    }
    function skeleton() {
      grid.innerHTML = ''; measure();
      const rs = [.75, .56, .66, .75, .56, .75, .66, .56, .75, .66];
      for (let k = 0; k < cols * 2; k++) { grid.insertAdjacentHTML('beforeend', '<div class="ph ig-skel"></div>'); position(grid.lastChild, rs[k % rs.length]); }
      cols = 0;                                 // real tiles start from a fresh measurement
    }
    const fmt = n => n.toLocaleString('en-GB');
    function drawFoot() {
      if (!total && done) { grid.style.height = '0px'; foot.innerHTML = opts.empty || '<p class="ig-end">No photographs match.</p>'; return; }
      const prog = `<span class="ig-prog">Showing ${fmt(loaded.length)} of ${fmt(total)} photograph${total === 1 ? '' : 's'}</span>`;
      foot.innerHTML = failed ? `${prog}<span class="ig-err">Couldn’t load more photographs. <button class="btn sm ghost" data-ig-retry>Retry</button></span>`
        : busy ? `<span class="ig-loading"><i></i>Loading more moments…</span>`
        : done ? `${prog}<span class="ig-end">You’ve explored all the moments.</span>` : prog;
    }
    function loadMore() {
      if (busy || done) return Promise.resolve(false);
      const t = token, limit = loaded.length ? C.loadMoreCount : C.initialPhotoCount;
      busy = true; failed = false; if (loaded.length) drawFoot();
      return (opts.fetch || fetchGalleryPhotos)({ ...opts.query(), cursor, limit }).then(res => {   // opts.fetch: another source with the same reply shape (competition entries)
        if (t !== token) return false;                       // a newer filter selection replaced this request
        busy = false;
        if (!loaded.length) { grid.innerHTML = ''; cols = 0; }
        const fresh = res.items.filter(p => !loaded.some(x => x.id === p.id));   // never show a photo twice
        place(fresh, loaded.length); loaded.push(...fresh); view.push(...fresh.map(p => [p.id, p.caption, { event: opts.showEvent ? p.eventName : p.category, eventKey: p.eventKey }]));
        total = res.total; cursor = res.nextCursor; done = !cursor; opts.onTotal && opts.onTotal(total);
        drawFoot(); requestAnimationFrame(check);
        return fresh.length > 0;
      }, () => { if (t === token) { busy = false; failed = true; drawFoot(); } return false; });
    }
    const check = () => { if (!done && !busy && !failed && C.infiniteScroll && sentinel.getBoundingClientRect().top < innerHeight + C.scrollTriggerOffset) loadMore(); };
    const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es[0].isIntersecting && check(), { rootMargin: `0px 0px ${C.scrollTriggerOffset}px 0px` }) : null;
    io ? io.observe(sentinel) : addEventListener('scroll', check, { passive: true });
    let lastW = 0, rz = 0;
    const onWidth = () => { const w = grid.clientWidth; if (w && w !== lastW) { lastW = w; cancelAnimationFrame(rz); rz = requestAnimationFrame(relayout); } };
    'ResizeObserver' in window ? new ResizeObserver(onWidth).observe(grid) : addEventListener('resize', onWidth);
    host.addEventListener('click', e => {
      if (e.target.closest('[data-ig-retry]')) { failed = false; loadMore(); return; }
      const t = e.target.closest('[data-photo]'); if (!t) return;
      openViewer(view, view.findIndex(v => v[0] === t.dataset.photo), opts.title, { more: loadMore, eventLink: !!opts.showEvent });
    });
    function reload() {
      token++; loaded = []; view = []; cursor = null; done = false; busy = false; failed = false; total = 0;
      skeleton(); foot.innerHTML = '';
      const hh = document.querySelector('.site-header')?.offsetHeight || 0, top = host.getBoundingClientRect().top;
      if (top < hh) scrollBy(0, top - hh - 90);              // back to the start of the photos
      return loadMore();
    }
    reload();
    return { reload, get total() { return total; } };
  }

  /* ---- branch picker: quick-pick bar + "All branches" panel (provinces, search, 142 branches) ----
     branchPicker(host, { selected, onChange, bar = true, countFor, onOpenChange }) — renders into host; onChange(name | null).
     bar:false renders only the panel (open it with the returned .toggle()); countFor(name, count) adjusts counts for active filters */
  function branchPicker(host, opts) {
    const D = DATA.branchDirectory, all = D.provinces.reduce((n, p) => n + p.branches.length, 0);
    const S = { open: false, prov: -1, q: '' };
    const cnt = (n, c) => c && opts.countFor ? opts.countFor(n, c) : c;
    const sel = () => opts.selected || null;
    const bar = () => {
      const s = sel(), inQuick = !s || D.quick.includes(s);
      return `<div class="bp-bar"><button class="bp-toggle ${S.open ? 'open' : ''} ${s && !inQuick ? 'on' : ''}" data-bp="toggle" aria-expanded="${S.open}"><span class="pin-ic"></span>${esc(s && !inQuick ? s : 'All branches')}<span class="chev"></span></button>
        <div class="bp-quick">${D.quick.map(n => `<button class="${n === s ? 'on' : ''}" data-bp-pick="${esc(n)}">${esc(n)}</button>`).join('')}</div></div>`;
    };
    const list = () => {
      const q = S.q.trim().toLowerCase();
      const groups = D.provinces.map((p, i) => ({ p, i, b: p.branches.filter(([n]) => !q || n.toLowerCase().includes(q)) }))
        .filter(g => (S.prov < 0 || g.i === S.prov) && g.b.length);
      if (!groups.length) return `<p class="bp-empty">No branch matches “${esc(S.q)}”.</p>`;
      return groups.map(g => `<div class="bp-group"><h4>${esc(g.p.name)}</h4><div class="bp-grid">${g.b.map(([n, c0]) => { const c = cnt(n, c0); return `<button class="bp-item ${n === sel() ? 'on' : ''}" ${c ? `data-bp-pick="${esc(n)}"` : 'disabled'}><span>${esc(n)}</span><b>${c || '—'}</b></button>`; }).join('')}</div></div>`).join('');
    };
    const panel = () => `<div class="bp-panel" role="dialog" aria-label="Choose a branch">
      <div class="bp-head"><div><h3>Choose a branch</h3><small>Greyed-out branches have no photos yet${sel() ? ' · <button class="bp-all" data-bp-pick="">Show all branches</button>' : ''}</small></div>
        <label class="bp-search"><span class="mag"></span><input data-bp="q" placeholder="Type a branch name" value="${esc(S.q)}"><button class="bp-clear" data-bp="clear" aria-label="Clear search" ${S.q ? '' : 'hidden'}>×</button></label><button class="bp-close" data-bp="close" aria-label="Close">×</button></div>
      <div class="bp-body"><nav class="bp-provs"><button class="${S.prov < 0 ? 'on' : ''}" data-bp-prov="-1"><span>All provinces</span><b>${all}</b></button>${D.provinces.map((p, i) =>
        `<button class="${S.prov === i ? 'on' : ''}" data-bp-prov="${i}"><span>${esc(p.name)}</span><b>${p.branches.length}</b></button>`).join('')}</nav>
        <div class="bp-list">${list()}</div></div></div>`;
    const draw = () => { host.innerHTML = (opts.bar === false ? '' : bar()) + (S.open ? panel() : ''); };
    const setOpen = v => { S.open = v; draw(); if (v) host.querySelector('[data-bp="q"]').focus(); opts.onOpenChange && opts.onOpenChange(v); };
    const pick = n => { opts.selected = n; setOpen(false); opts.onChange && opts.onChange(n); };
    host.classList.add('branch-picker');
    host.onclick = e => {
      const t = e.target.closest('[data-bp],[data-bp-pick],[data-bp-prov]'); if (!t) return;
      if (t.dataset.bpPick != null) { const n = t.dataset.bpPick; pick(n === sel() ? null : n); return; }
      if (t.dataset.bpProv != null) { S.prov = +t.dataset.bpProv; host.querySelector('.bp-provs').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.bpProv === S.prov)); host.querySelector('.bp-list').innerHTML = list(); return; }
      const a = t.dataset.bp;
      if (a === 'toggle') { if (!S.open) setOpen(true); else if (sel() && !D.quick.includes(sel())) pick(null); else setOpen(false); }
      if (a === 'close') setOpen(false);
      if (a === 'clear') { S.q = ''; const i = host.querySelector('[data-bp="q"]'); i.value = ''; i.focus(); t.hidden = true; host.querySelector('.bp-list').innerHTML = list(); }
    };
    host.oninput = e => { if (e.target.dataset.bp === 'q') { S.q = e.target.value; host.querySelector('[data-bp="clear"]').hidden = !S.q; host.querySelector('.bp-list').innerHTML = list(); } };
    host.onkeydown = e => { if (e.key === 'Escape' && S.open) setOpen(false); };
    draw();
    return { toggle: () => setOpen(!S.open), close: () => S.open && setOpen(false), get isOpen() { return S.open; } };
  }

  /* ---- Homepage showcase: one ordered list of events and competitions (data/home.json "showcase").
     Each item references its record (ref) and may override label, title, sub, media, layout, theme, action, duration, start, end.
     The admin "Homepage Showcase" screen saves a draft / published copy in this browser (prototype stand-in for the publishing API);
     index.html?showcase=draft previews the draft. Unpublished, hidden, out-of-date or media-less items are always left out. ---- */
  const SHOWCASE_KEYS = { draft: 'slic.homeShowcase.draft', published: 'slic.homeShowcase.published' };
  const readStore = k => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } };
  function showcaseConfig() {
    const draft = /[?&]showcase=draft/.test(location.search);
    return (draft && readStore(SHOWCASE_KEYS.draft)) || readStore(SHOWCASE_KEYS.published) || HOME.showcase || HOME.hero.map((h, i) => ({ id: 'h' + i, type: 'event', ref: h.event, enabled: true }));
  }
  const TYPE_OF = { event: 'event', ...Object.fromEntries(Object.entries(COMP_TYPES).map(([k, t]) => [t.showcase, k])) };
  const todayLK = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  function resolveShowcaseItem(it) {          // → slide for the homepage slider, or { error } explaining why it can't be shown
    const today = todayLK();
    if (it.enabled === false) return { error: 'Disabled' };
    if (it.start && today < it.start) return { error: 'Starts ' + it.start };
    if (it.end && today > it.end) return { error: 'Ended ' + it.end };
    it = { ...it, type: showcaseType(it.type) };
    if (it.type === 'event') {
      const e = byKey[it.ref], p = (e && e.publishing) || {};
      if (!e || (p.status || 'published') !== 'published' || (p.visibility || 'public') !== 'public') return { error: 'Event not published' };
      const own = new Set(e.photos.map(([f]) => id(f))), A = ALBUMS[e.key] || {}, base = A.photos ? A.photos : tuples(e);
      const media = (it.media && it.media.length ? it.media.filter(m => own.has(m)) : base.map(t => t[0])).slice(0, 9);
      if (!media.length) return { error: 'No published photographs' };
      const th = { bg: 'linear-gradient(100deg,#DDF3FA 0%,#EDF8FA 55%,#F6EAC9 100%)', eye: '#B8861E', title: '#08465B', hiC: '#D49B22', sub: '#526C7A', btnBg: '#007F8A', btnFg: '#fff', ...A, ...(it.theme || {}) };
      const words = e.name.split(' ');
      return { key: e.key, kind: 'event', name: it.label || A.name || e.name, eyebrow: it.eyebrow || A.eyebrow || 'Event gallery', pre: it.title ? '' : A.pre ?? '', hi: it.title || A.hi || words[0], post: it.title ? '' : A.post ?? (words.length > 1 ? ' ' + words.slice(1).join(' ') : ''),
        slogan: it.sub || A.slogan || e.slogan || '', bg: th.bg, eye: th.eye, title: th.title, hiC: th.hiC, sub: th.sub, btn: it.action || A.btn || `View ${e.name} Gallery`, btnBg: th.btnBg, btnFg: th.btnFg,
        href: '#/event?id=' + encodeURIComponent(e.key), photos: media.map(m => [m, (base.find(t => t[0] === m) || [])[1] || '']), show: media.length, layout: it.layout || 0, duration: it.duration || 0 };
    }
    const type = TYPE_OF[it.type], c = DATA.competitions.find(x => x.slug === it.ref);
    if (!type || !c || c.type !== type || c.visibility !== 'public') return { error: 'Competition not published' };
    const ents = (c.entries || []).filter(x => x.visibility === 'public' && x.media), own = new Set([...ents.map(x => x.media), ...(c.highlights || [])]);
    const src0 = it.media && it.media.length ? it.media : (Array.isArray((c.collage || [])[0]) ? c.collage[0] : c.collage || []);
    const media = [...new Set(src0)].filter(m => own.has(m)).slice(0, 9);
    if (!media.length) return { error: 'No approved competition media' };
    const award = m => { const en = ents.find(x => x.media === m), r = en && (c.recognitions || []).find(x => x.entry === en.id); return r ? r.title : ''; };
    const d = c.display || {}, th = { ...(c.theme || {}), ...(it.theme || {}) };
    return { key: c.slug, kind: type, name: it.label || c.short || c.title, eyebrow: it.eyebrow || d.eyebrow || '', pre: it.title ? '' : d.pre || '', hi: it.title || d.hi || c.title, post: it.title ? '' : d.post || '',
      slogan: it.sub || d.sub || c.description || '', bg: th.bg, eye: th.eye, title: th.title, hiC: th.hiC, sub: th.sub, btnBg: th.btnBg, btnFg: th.btnFg,
      btn: it.action || (type === 'open' ? `Explore ${c.short || c.title} Competition` : 'View Competition Winners'),
      href: c.galleryUrl || '#/competition?id=' + encodeURIComponent(c.slug), photos: media.map(m => [m, award(m)]), show: media.length, awards: !!it.awardLabels,
      art: c.presentation === 'artwork', layout: it.layout || 0, duration: it.duration || 0 };
  }
  const showcaseSlides = items => (items || showcaseConfig()).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map(resolveShowcaseItem).filter(s => !s.error);

  window.SLIC = { galleryConfig, galleryLayoutConfig, PHOTOS, countGalleryPhotos, fetchGalleryPhotos, infiniteGallery, newSeed, branchPicker, EVENTS, HOME, DATA, ALBUMS, EXTRA, ALL, LAYOUTS, src, ph, esc, preload, header, footer, openViewer, photoSize: id => SIZES[id], showcaseConfig, resolveShowcaseItem, showcaseSlides, SHOWCASE_KEYS, COMP_TYPES, compType, SHOWCASE_TYPES, showcaseType };
})();
