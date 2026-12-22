/* SLIC General — mobile universal "Search & Explore" sheet (≤767px), opened by the centre Search button or a page's
   Filter button. It is only a mobile UI: options come from the published data and results are applied through
   SLIC.search (public.js), which writes into the existing page filters and opens the existing page. */
(function () {
  const { ic, I } = window.SLICM;
  const esc = SLIC.esc;
  const CATS = [['all', 'All'], ['events', 'Events'], ['photos', 'Photos'], ['branches', 'Branches'], ['departments', 'Departments'], ['competitions', 'Competitions']];
  const PH = { all: 'Search events, photos, branches…', events: 'Search event name…', photos: 'Search branch or department…', branches: 'Search branch or region…', departments: 'Search departments…', competitions: 'Search competitions…' };
  const scopeOf = c => c === 'competitions' ? 'competitions' : /^(photos|branches|departments)$/.test(c) ? 'gallery' : 'events';
  const IC = { ev: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>', pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
    dept: '<path d="M4 20.5V6l8-3 8 3v14.5M2.5 20.5h19M8 9h2M14 9h2M8 13h2M14 13h2"/>', arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>' };
  const ico = d => ic(d);
  let S = null, O = null, sh = null, t = null;

  function openSearch(cat) {
    O = SLIC.search.options(); const st = SLIC.search.state();
    const r = (location.hash.replace('#/', '') || 'home').split('?')[0];
    cat = cat || (r === 'gallery' ? 'photos' : /^competition/.test(r) ? 'competitions' : r === 'events' ? 'events' : 'all');
    S = { cat, prov: '', more: false, ev: { ...st.events }, g: { ...st.gallery }, c: { ...st.competitions } };
    if (!/^competitions\/(open|internal)/.test(r) && !/^competition$/.test(r)) S.c.type = S.c.type || 'open';
    const m = r.match(/^competitions\/(open|internal)/); if (m) S.c.type = m[1];
    sh = SLICM.openSheet(`<div class="m-sh-head"><h2>Search &amp; Explore</h2><span style="display:flex;gap:4px;align-items:center"><button class="m-link" data-clear>Clear All</button><button class="m-sh-x" data-m-close aria-label="Close search">${ic(I.x)}</button></span></div>
      <div class="m-sh-body" id="mBody"></div><div class="m-sh-foot"><button class="m-primary" data-go></button></div>`, { label: 'Search and explore', focus: '#mq', onClose: () => { sh = null; } });
    sh.addEventListener('click', onClick); sh.addEventListener('input', onInput);
    sh.addEventListener('focusin', e => { if (e.target.id === 'mq') sh.classList.add('full'); });     // room for the keyboard
    draw();
  }
  const q = () => (S.cat === 'competitions' ? S.c.q : /^(all|events)$/.test(S.cat) ? S.ev.q : S.g.q) || '';
  const setQ = v => { if (S.cat === 'competitions') S.c.q = v; else if (/^(all|events)$/.test(S.cat)) S.ev.q = v; else S.g.q = v; };
  const chips = (key, list, val, label = x => x, all = 'All') => `<div class="m-chips" role="radiogroup">${[['', all], ...list.map(x => [x, label(x)])].map(([v, l]) => `<button class="m-chip${String(val || '') === String(v) ? ' on' : ''}" role="radio" aria-checked="${String(val || '') === String(v)}" data-k="${key}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;

  function body() {
    const c = S.cat, qq = q().trim().toLowerCase();
    let h = `<label class="m-field"><span class="sr-only" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">${PH[c]}</span>${ico(I.search)}<input id="mq" type="search" inputmode="search" enterkeyhint="search" autocomplete="off" placeholder="${PH[c]}" value="${esc(q())}" aria-label="${PH[c]}">${q() ? `<button class="m-clear" data-clearq aria-label="Clear search text">${ic(I.x)}</button>` : ''}</label>
      <div class="m-sec m-cats" style="margin-top:12px">${`<div class="m-chips">${CATS.filter(([k]) => k !== 'departments' || O.showDept).map(([k, l]) => `<button class="m-chip${S.cat === k ? ' on' : ''}" data-cat="${k}" aria-pressed="${S.cat === k}">${l}</button>`).join('')}</div>`}</div>`;
    if (c === 'all' || c === 'events') {
      if (qq.length > 1) { const hits = O.galleryEvents.filter(e => e.name.toLowerCase().includes(qq)).slice(0, 5);
        if (hits.length) h += `<div class="m-sec"><h3>Suggestions</h3><div class="m-rows">${hits.map(e => `<a class="m-row" href="#/event?id=${encodeURIComponent(e.key)}" data-sugg>${ico(IC.ev)}<span>${esc(e.name)}<small>${e.year || ''} · event gallery</small></span>${ico(IC.arrow)}</a>`).join('')}</div></div>`; }
      h += `<div class="m-sec"><h3>Show</h3><div class="m-seg">${[['', 'All Events'], ['active', 'Active'], ['past', 'Past']].map(([v, l]) => `<button class="${(S.ev.status || '') === v ? 'on' : ''}" data-k="ev.status" data-v="${v}">${l}</button>`).join('')}</div></div>
        <div class="m-sec"><h3>Year</h3>${chips('ev.year', O.years, S.ev.year, x => x, 'All years')}</div>
        <div class="m-sec"><h3>Month</h3>${chips('ev.month', O.months, S.ev.month, x => O.monthNames[+x - 1], 'All months')}</div>
        ${O.eventCats.length ? `<div class="m-sec"><h3>Event category</h3>${chips('ev.cat', O.eventCats, S.ev.cat, x => x, 'All categories')}</div>` : ''}`;
    }
    if (c === 'photos' || c === 'branches' || c === 'departments') {
      const evs = O.galleryEvents;
      h += `<div class="m-sec"><h3>Event &amp; year</h3>${chips('g.event', evs.map(e => e.key), S.g.event, k => (evs.find(e => e.key === k) || {}).name, 'All events')}</div>`;
      if (c !== 'departments') {
        const BG = O.branchGroups, provs = BG.groups, inProv = S.prov ? provs.filter(p => p.name === S.prov) : provs;
        let list = inProv.flatMap(p => p.branches.map(b => [b, p.name])).filter(([b, p]) => !qq || b.toLowerCase().includes(qq) || p.toLowerCase().includes(qq));
        const total = list.length; if (!S.more) list = list.slice(0, 12);
        h += `<div class="m-sec"><h3>${BG.label}</h3>${chips('prov', provs.map(p => p.name), S.prov, x => x.replace(' Province', ''), BG.all)}</div>
          <div class="m-sec"><h3>Branch ${S.g.branch ? `<button class="m-link" data-k="g.branch" data-v="">Any branch</button>` : ''}</h3><div class="m-rows">${list.map(([b, p]) => `<button class="m-row${S.g.branch === b ? ' on' : ''}" data-k="g.branch" data-v="${esc(b)}">${ico(IC.pin)}<span>${esc(b)}<small>${esc(p)}</small></span></button>`).join('') || '<div class="m-row"><span>No branches match.</span></div>'}</div>
          ${total > list.length ? `<button class="m-more" data-more>Show all ${total} branches</button>` : ''}</div>`;
      }
      if (c !== 'branches' && O.showDept) {
        const ds = O.departments.filter(d => !qq || c !== 'departments' || d.toLowerCase().includes(qq));
        h += `<div class="m-sec"><h3>Department ${S.g.dept ? `<button class="m-link" data-k="g.dept" data-v="">Any department</button>` : ''}</h3><div class="m-rows">${ds.map(d => `<button class="m-row${S.g.dept === d ? ' on' : ''}" data-k="g.dept" data-v="${esc(d)}">${ico(IC.dept)}<span>${esc(d)}</span></button>`).join('')}</div></div>`;
      }
    }
    if (c === 'competitions') {
      h += `<div class="m-sec"><h3>Competitions</h3><div class="m-seg">${O.compTypes.map(([k, l]) => `<button class="${S.c.type === k ? 'on' : ''}" data-k="c.type" data-v="${k}">${l}</button>`).join('')}</div></div>
        <div class="m-sec"><h3>Year</h3>${chips('c.year', O.compYears, S.c.year, x => x, 'All years')}</div>
        ${O.compCats.length ? `<div class="m-sec"><h3>Competition category</h3>${chips('c.cat', O.compCats, S.c.cat, x => x, 'All categories')}</div>` : ''}`;
    }
    const sel = selected();
    if (sel.length) h += `<div class="m-sel" aria-label="Selected filters">${sel.map(([k, l]) => `<span class="m-tag">${esc(l)}<button data-k="${k}" data-v="" aria-label="Remove ${esc(l)}">${ic(I.x)}</button></span>`).join('')}</div>`;
    return h;
  }
  function selected() {
    const s = [], sc = scopeOf(S.cat);
    if (sc === 'events') { if (S.ev.year) s.push(['ev.year', S.ev.year]); if (S.ev.month) s.push(['ev.month', O.monthNames[+S.ev.month - 1]]); if (S.ev.cat) s.push(['ev.cat', S.ev.cat]); }
    if (sc === 'gallery') { const e = O.galleryEvents.find(x => x.key === S.g.event); if (e) s.push(['g.event', e.name]); if (S.g.branch) s.push(['g.branch', S.g.branch]); if (S.g.dept) s.push(['g.dept', S.g.dept]); }
    if (sc === 'competitions') { if (S.c.year) s.push(['c.year', S.c.year]); if (S.c.cat) s.push(['c.cat', S.c.cat]); }
    return s;
  }
  function payload() {
    const sc = scopeOf(S.cat);
    if (sc === 'gallery') return [sc, { event: S.g.event, year: S.g.event ? '' : S.g.year, branch: S.cat === 'departments' ? '' : S.g.branch, dept: S.cat === 'branches' ? '' : S.g.dept }];
    if (sc === 'competitions') return [sc, S.c];
    return [sc, S.ev];
  }
  function foot() {
    const [sc, o] = payload(), n = SLIC.search.count(sc, o), noun = sc === 'gallery' ? 'photograph' : sc === 'competitions' ? 'competition' : 'event';
    const b = sh.querySelector('[data-go]'); b.innerHTML = `${n ? `Show ${n.toLocaleString('en-GB')} ${noun}${n === 1 ? '' : 's'}` : 'No matching results'}${ico(IC.arrow)}`; b.disabled = !n; b.style.opacity = n ? '' : '.55';
  }
  function draw(keepFocus) {
    const body = sh.querySelector('#mBody'), st = body.scrollTop, a = document.activeElement, pos = a && a.id === 'mq' ? a.selectionStart : null;
    body.innerHTML = body ? bodyHTML() : ''; body.scrollTop = st;
    if (keepFocus && pos != null) { const i = sh.querySelector('#mq'); i.focus({ preventScroll: true }); i.setSelectionRange(pos, pos); }
    foot();
  }
  const bodyHTML = () => body();
  function onInput(e) { if (e.target.id !== 'mq') return; setQ(e.target.value); clearTimeout(t); t = setTimeout(() => draw(true), 160); }
  function onClick(e) {
    const el = e.target.closest('[data-cat],[data-k],[data-clear],[data-clearq],[data-more],[data-go],[data-sugg]'); if (!el) return;
    const d = el.dataset;
    if (d.sugg != null) { e.preventDefault(); const h = el.getAttribute('href'); SLICM.closeSheet(true, () => { location.hash = h; }); return; }
    if (d.go != null) { const [sc, o] = payload(); SLICM.closeSheet(true, () => SLIC.search.apply(sc, o)); return; }
    if (d.cat) { S.cat = d.cat; S.more = false; }
    else if (d.k) { const [g, k] = d.k.split('.'); if (!k) S[g] = d.v; else { const tgt = g === 'ev' ? S.ev : g === 'g' ? S.g : S.c; tgt[k] = d.v; if (d.k === 'g.event') S.g.year = ''; } S.more = d.k === 'prov' ? false : S.more; }
    else if (d.clear != null) { S.ev = { q: '', status: '', year: '', month: '', cat: '' }; S.g = { event: '', year: '', mode: 'branch', branch: '', dept: '', q: '' }; S.c = { q: '', type: S.c.type, year: '', cat: '' }; S.prov = ''; }
    else if (d.clearq != null) setQ('');
    else if (d.more != null) S.more = true;
    draw(d.clearq != null);
    if (d.clearq != null) sh.querySelector('#mq').focus();
  }
  window.SLICM.openSearch = openSearch;
})();
