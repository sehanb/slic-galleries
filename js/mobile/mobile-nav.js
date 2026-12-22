/* SLIC General — mobile app shell (≤767px): fixed bottom navigation, bottom-sheet helper, competitions chooser and
   compact filter summaries. Mounted only while the mobile media query matches, removed again on wider screens, so the
   desktop site is untouched. Loaded after public.js; the search sheet is js/mobile/mobile-search.js. */
(function () {
  const MQ = matchMedia('(max-width:767px)');
  const ic = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I = {
    home: '<path d="M3.5 11 12 4l8.5 7"/><path d="M5.5 9.5V20h13V9.5M10 20v-5.5h4V20"/>',
    events: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
    gallery: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m20.5 16-4.5-4.5L7 19.5"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20.5h7M10 17h4v3.5h-4z"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>', chev: '<path d="m9 5 7 7-7 7"/>', filter: '<path d="M4 6h16M7 12h10M10 18h4"/>'
  };
  const page = () => (location.hash.replace('#/', '') || 'home').split('?')[0];
  const section = r => r === 'home' ? 'home' : /^(events|event)$/.test(r) ? 'events' : r === 'gallery' ? 'gallery' : /^competition/.test(r) ? 'competitions' : '';

  /* ---- bottom sheet helper: backdrop, slide-up, swipe-down / backdrop / Back to close, focus return ---- */
  let cur = null;
  function openSheet(html, o = {}) {
    closeSheet(true);
    const back = document.createElement('div'); back.className = 'm-backdrop';
    const sh = document.createElement('section'); sh.className = 'm-sheet' + (o.cls ? ' ' + o.cls : ''); sh.setAttribute('role', 'dialog'); sh.setAttribute('aria-modal', 'true'); sh.setAttribute('aria-label', o.label || 'Panel');
    sh.innerHTML = `<div class="m-grab" aria-hidden="true"></div>${html}`;
    document.body.append(back, sh); document.body.classList.add('m-sheet-open');
    cur = { back, sh, ret: document.activeElement, onClose: o.onClose };
    history.pushState({ mSheet: 1 }, '');                 // Back closes the sheet instead of leaving the page
    requestAnimationFrame(() => { back.classList.add('in'); sh.classList.add('in'); (sh.querySelector(o.focus || 'button,input,a') || sh).focus({ preventScroll: true }); });
    back.addEventListener('click', () => closeSheet());
    sh.addEventListener('click', e => { if (e.target.closest('[data-m-close]')) closeSheet(); });
    /* swipe down on the handle / header */
    let y0 = null, dy = 0;
    sh.addEventListener('touchstart', e => { if (!e.target.closest('.m-grab,.m-sh-head')) return; y0 = e.touches[0].clientY; dy = 0; sh.classList.add('dragging'); }, { passive: true });
    sh.addEventListener('touchmove', e => { if (y0 == null) return; dy = Math.max(0, e.touches[0].clientY - y0); sh.style.transform = `translateY(${dy}px)`; }, { passive: true });
    sh.addEventListener('touchend', () => { if (y0 == null) return; y0 = null; sh.classList.remove('dragging'); sh.style.transform = ''; if (dy > 90) closeSheet(); });
    sh.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); closeSheet(); }
      if (e.key === 'Tab') { const f = [...sh.querySelectorAll('button,input,a,[tabindex]')].filter(x => !x.disabled && x.offsetParent); if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); } }
    });
    return sh;
  }
  /* close: then = function to run once the sheet's history entry is gone (e.g. navigate to results) */
  function closeSheet(silent, then) {
    if (!cur) { then && then(); return; }
    const c = cur; cur = null;
    c.back.classList.remove('in'); c.sh.classList.remove('in'); document.body.classList.remove('m-sheet-open');
    setTimeout(() => { c.back.remove(); c.sh.remove(); }, 320);
    c.onClose && c.onClose();
    if (!silent && c.ret && c.ret.focus) c.ret.focus({ preventScroll: true });
    if (history.state && history.state.mSheet) { if (then) addEventListener('popstate', () => setTimeout(then), { once: true }); history.back(); }
    else then && then();
  }
  addEventListener('popstate', () => { if (cur) { const c = cur; cur = null; c.back.remove(); c.sh.remove(); document.body.classList.remove('m-sheet-open'); c.onClose && c.onClose(); } });

  /* ---- competitions chooser ---- */
  function compSheet() {
    const T = SLIC.COMP_TYPES;
    openSheet(`<div class="m-sh-head"><h2>Competitions</h2><button class="m-sh-x" data-m-close aria-label="Close">${ic(I.x)}</button></div>
      <div class="m-sh-body">${Object.entries(T).map(([k, t]) => `<a class="m-choice ${k}" href="#/${t.route}" data-m-go><span class="m-ic">${ic(t.icon)}</span><span><b>${t.label}</b><small>${t.desc}</small></span>${ic(I.chev)}</a>`).join('')}</div>`, { label: 'Competitions' })
      .addEventListener('click', e => { const a = e.target.closest('[data-m-go]'); if (!a) return; e.preventDefault(); const h = a.getAttribute('href'); closeSheet(true, () => { location.hash = h; }); });
  }

  /* ---- bottom navigation ---- */
  let nav = null;
  function mountNav() {
    if (nav) return;
    nav = document.createElement('nav'); nav.className = 'm-nav'; nav.setAttribute('aria-label', 'Main');
    nav.innerHTML = `<a class="m-nav-i" data-s="home" href="#/home">${ic(I.home)}<span>Home</span></a>
      <a class="m-nav-i" data-s="events" href="#/events">${ic(I.events)}<span>Events</span></a>
      <button class="m-nav-i m-nav-s" data-s="search" type="button" aria-label="Search and filter" aria-haspopup="dialog"><span class="m-fab">${ic(I.search)}</span><span>Search</span></button>
      <a class="m-nav-i" data-s="gallery" href="#/gallery">${ic(I.gallery)}<span>Gallery</span></a>
      <button class="m-nav-i" data-s="competitions" type="button" aria-haspopup="dialog">${ic(I.trophy)}<span>Competitions</span></button>`;
    nav.addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (!b) return;
      if (b.dataset.s === 'search') { e.preventDefault(); SLICM.openSearch && SLICM.openSearch(); }
      else if (b.dataset.s === 'competitions') { e.preventDefault(); compSheet(); } });
    document.body.append(nav); document.body.classList.add('m-app');
  }
  function unmountNav() { bandObs && bandObs.disconnect(); bandObs = null; const hd = document.querySelector('.site-header'); if (hd) { hd.style.removeProperty('--m-top-bg'); hd.style.removeProperty('--m-prev-bg'); hd.classList.remove('m-dark', 'm-swap'); }
    closeSheet(true); nav && nav.remove(); nav = null; document.body.classList.remove('m-app'); document.querySelectorAll('.m-summary,.m-gfilter').forEach(x => x.remove()); }
  function activeNav() { if (!nav) return; const s = section(page()); nav.querySelectorAll('[data-s]').forEach(b => { const on = b.dataset.s === s; b.classList.toggle('on', on); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); }); }

  /* ---- compact filter summary + Filter button (Events, Gallery, competition directories) ---- */
  function summary() {
    document.querySelectorAll('.m-summary').forEach(x => x.remove());
    if (!nav || !SLIC.search) return;
    const r = page(), st = SLIC.search.state(), O = SLIC.search.options(), tags = [];
    let host, scope;
    if (r === 'events') { host = document.getElementById('evf'); scope = 'events'; const s = st.events;
      if (s.q) tags.push(['q', `“${s.q}”`]); if (s.year) tags.push(['year', s.year]); if (s.month) tags.push(['month', O.monthNames[+s.month - 1]]); if (s.cat) tags.push(['cat', s.cat]); }
    else if (r === 'gallery') { host = document.querySelector('.g2 .g2-toolbar'); scope = 'photos'; const s = st.gallery;
      const ev = s.event && O.galleryEvents.find(e => e.key === s.event); if (ev) tags.push(['event', ev.name]); else if (s.year) tags.push(['year', 'All events · ' + s.year]);
      if (s.mode === 'branch' && s.branch) tags.push(['branch', s.branch]); if (s.mode === 'dept' && s.dept) tags.push(['dept', s.dept]); }
    else if (/^competitions\/(open|internal)\/all$/.test(r)) { host = document.getElementById('cpf'); scope = 'competitions'; const s = st.competitions;
      if (s.q) tags.push(['q', `“${s.q}”`]); if (s.year) tags.push(['year', s.year]); if (s.cat) tags.push(['cat', s.cat]); }
    else if (r === 'event') { host = document.querySelector('.eg-tabs'); scope = 'event';
      document.querySelectorAll('#egf .gfs.on').forEach(s => { if (s.dataset.seg !== 'sort') tags.push(['eg:' + s.dataset.seg, s.querySelector('.gfs-v').textContent]); }); }
    if (!host) return;
    if (r === 'gallery' || r === 'event') {                                  // compact heading: small filter icon + chips only when filters are on
      let fb = host.querySelector('.m-gfilter');
      if (!fb) { fb = document.createElement('button'); fb.className = 'm-gfilter'; fb.setAttribute('aria-haspopup', 'dialog'); fb.innerHTML = `${ic(I.filter)}<span>Filter</span><i class="m-dot" aria-hidden="true"></i>`; fb.addEventListener('click', () => SLICM.openSearch(r === 'event' ? undefined : 'photos')); host.append(fb); }
      fb.classList.toggle('on', !!tags.length); fb.setAttribute('aria-label', tags.length ? `Filters (${tags.length} applied)` : 'Search and filter photographs');
      if (!tags.length) return;
    }
    const el = document.createElement('div'); el.className = 'm-summary' + (r === 'gallery' || r === 'event' ? ' m-gsum' : '');
    el.innerHTML = `${tags.length ? `<div class="m-chips">${tags.map(([k, t]) => `<span class="m-tag">${SLIC.esc(t)}<button data-m-untag="${k}" aria-label="Remove ${SLIC.esc(t)}">${ic(I.x)}</button></span>`).join('')}</div>` : `<span class="m-none">${scope === 'photos' ? 'All events · all branches' : 'No filters applied'}</span>`}
      ${r === 'gallery' || r === 'event' ? '' : `<button class="m-filter" data-m-filter aria-haspopup="dialog">${ic(I.filter)}Filter</button>`}`;
    host.insertAdjacentElement(r === 'gallery' ? 'afterend' : 'afterend', el);
    el.addEventListener('click', e => {
      if (e.target.closest('[data-m-filter]')) { SLICM.openSearch(scope); return; }
      const u = e.target.closest('[data-m-untag]'); if (!u) return; const k = u.dataset.mUntag;
      if (k.startsWith('eg:')) { document.querySelector(`#egf [data-fp-clear="${k.slice(3)}"]`)?.click(); setTimeout(summary, 30); return; }
      const sc = scope === 'photos' ? 'gallery' : scope, s = { ...st[sc === 'competitions' ? 'competitions' : sc] };
      if (k === 'event') { s.event = ''; s.year = ''; } else s[k] = '';
      SLIC.search.apply(sc, s);
    });
  }

  /* ---- seamless top: copy the title section's colour layer into the header (and follow slide changes) ---- */
  const DEFAULT_TOP = 'linear-gradient(110deg, rgb(217, 241, 250) 0%, rgb(232, 246, 252) 45%, rgb(247, 250, 252) 80%, rgb(255, 240, 242) 100%)';
  const layers = s => { const out = []; let d = 0, st = 0; for (let i = 0; i < s.length; i++) { const ch = s[i]; if (ch === '(') d++; else if (ch === ')') d--; else if (ch === ',' && !d) { out.push(s.slice(st, i).trim()); st = i + 1; } } out.push(s.slice(st).trim()); return out.filter(Boolean); };
  const isDark = s => { const m = s.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/); if (!m) return false; const [r, g, b] = m.slice(1).map(Number); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.45; };
  let bandObs = null;
  function syncTop(animate) {
    const hd = document.querySelector('.site-header'); if (!hd) return;
    const band = document.querySelector('.home-band, .page-hero');
    const bg = band ? getComputedStyle(band).backgroundImage : 'none';
    /* the title's own fade-to-white layer is left out: the header only takes the colour layer (the last one) */
    const top = bg && bg !== 'none' ? layers(bg).filter(l => /gradient/.test(l)).pop() || DEFAULT_TOP : DEFAULT_TOP;
    const prev = hd.style.getPropertyValue('--m-top-bg');
    if (prev === top) return;
    if (animate && prev) { hd.style.setProperty('--m-prev-bg', prev); hd.classList.remove('m-swap'); void hd.offsetWidth; hd.classList.add('m-swap'); }
    hd.style.setProperty('--m-top-bg', top); hd.classList.toggle('m-dark', isDark(top));
  }
  function watchBand() {                                   // homepage / competition showcase: the band's style changes with each slide
    bandObs && bandObs.disconnect(); bandObs = null;
    const band = document.querySelector('.home-band'); if (!band) return;
    bandObs = new MutationObserver(() => syncTop(true)); bandObs.observe(band, { attributes: true, attributeFilter: ['style'] });
  }

  /* ---- per-page touches: collapse the map on first open, keep the nav state current ---- */
  function decorate() {
    if (!MQ.matches) return;
    activeNav(); summary(); syncTop(false); watchBand();
    const mb = document.querySelector('.g2 .xp-mapbox'); if (mb && !mb.dataset.m) { mb.dataset.m = 1; mb.open = false; }
  }
  /* results applied from a sheet or a chip can re-render the same page without a hashchange: refresh the touches */
  if (SLIC.search) { const ap = SLIC.search.apply; SLIC.search.apply = (...a) => { ap(...a); setTimeout(decorate); }; }
  function sync() { if (MQ.matches) { mountNav(); decorate(); } else unmountNav(); }
  addEventListener('hashchange', () => setTimeout(decorate));
  document.addEventListener('click', e => { if (MQ.matches && e.target.closest('.fp-item,[data-fp-clear],[data-fp-clearall],[data-evs],[data-xm],[data-xreset]')) setTimeout(summary, 30); });
  (MQ.addEventListener ? MQ.addEventListener('change', sync) : MQ.addListener(sync));
  window.SLICM = { openSheet, closeSheet, MQ, ic, I, summary };
  sync();
})();
