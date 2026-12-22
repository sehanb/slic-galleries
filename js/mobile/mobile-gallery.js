/* SLIC General — mobile Gallery + Event Gallery filters (≤767px). The Gallery's own filter panel (Branch / Department, Event & year,
   region-wise (or, until official regions are loaded, province-wise) branch directory with search, department search, Sri Lanka map) and its Sort control are moved into the
   Search & Filter bottom sheet while it is open, and put back when it closes. Nothing is re-implemented: every control
   keeps the shared explorer logic in public.js, so selections apply to the page as they are made.
   An Event Gallery's shared filter toolbar (Branch · Department · Sort) is moved into the same kind of sheet the same way. */
(function () {
  const { ic, I } = window.SLICM;
  const page = () => (location.hash.replace('#/', '') || 'home').split('?')[0];
  const ARROW = '<path d="M5 12h14M13 6l6 6-6 6"/>';
  const universal = window.SLICM.openSearch;           // the all-site Search & Explore sheet (mobile-search.js)
  let moved = null, obs = null;

  function count() {
    const g = SLIC.search.state().gallery;
    return SLIC.search.count('gallery', { event: g.event, year: g.year, branch: g.mode === 'branch' ? g.branch : '', dept: g.mode === 'dept' ? g.dept : '' });
  }
  function foot(sh) {
    const n = count(), b = sh.querySelector('[data-go]');
    b.innerHTML = `${n ? `Show ${n.toLocaleString('en-GB')} photograph${n === 1 ? '' : 's'}` : 'No photographs match'}${ic(ARROW)}`;
  }
  function putBack() {
    if (!moved) return;
    moved.forEach(([el, mark]) => { if (mark.parentNode) mark.replaceWith(el); });
    moved = null; obs && obs.disconnect(); obs = null;
    const mb = document.querySelector('.g2 .xp-mapbox'); if (mb) mb.open = false;      // the map opens only on request
    SLICM.summary();
  }

  function gallerySheet() {
    const panel = document.querySelector('.g2 .g2-panel'), sort = document.getElementById('xs');
    if (!panel) return universal('photos');
    const sh = SLICM.openSheet(`<div class="m-sh-head"><h2>Search &amp; Filter</h2><span style="display:flex;gap:4px;align-items:center"><button class="m-link" data-clear>Clear All</button><button class="m-sh-x" data-m-close aria-label="Close filters">${ic(I.x)}</button></span></div>
      <div class="m-sh-body m-gsheet"><div class="g2 m-g2"><div class="m-gslot"></div><div class="m-sec m-gsort"><h3>Sort</h3><div class="m-gslot2"></div></div></div>
        <button class="m-more" data-all>${ic(I.search)}Search events, competitions and more</button></div>
      <div class="m-sh-foot"><button class="m-primary" data-go></button></div>`, { label: 'Search and filter photographs', cls: 'm-tall', onClose: putBack });
    document.getElementById('app').append(sh);          // the shared explorer finds its controls inside #app
    moved = [[panel, document.createComment('g2-panel')], [sort, document.createComment('g2-sort')]];
    moved.forEach(([el, mark]) => el.replaceWith(mark));
    sh.querySelector('.m-gslot').replaceWith(panel); sh.querySelector('.m-gslot2').replaceWith(sort);
    /* heading text changes after every selection: refresh the button count */
    obs = new MutationObserver(() => foot(sh)); obs.observe(document.getElementById('xSub'), { childList: true, characterData: true, subtree: true });
    foot(sh);
    sh.addEventListener('click', e => {
      if (e.target.closest('[data-go]')) { SLICM.closeSheet(); scrollTo({ top: document.querySelector('.g2').offsetTop - 8, behavior: 'smooth' }); }
      else if (e.target.closest('[data-clear]')) SLICM.closeSheet(true, () => SLIC.search.apply('gallery', {}));
      else if (e.target.closest('[data-all]')) SLICM.closeSheet(true, () => universal('all'));
    });
  }

  function eventSheet() {
    const bar = document.getElementById('egf'); if (!bar) return universal('all');
    const sh = SLICM.openSheet(`<div class="m-sh-head"><h2>Filter photographs</h2><span style="display:flex;gap:4px;align-items:center"><button class="m-link" data-clear>Clear All</button><button class="m-sh-x" data-m-close aria-label="Close filters">${ic(I.x)}</button></span></div>
      <div class="m-sh-body m-esheet"><div class="m-gslot"></div></div>
      <div class="m-sh-foot"><button class="m-primary" data-go></button></div>`, { label: 'Filter event photographs', cls: 'm-tall', onClose: putBack });
    document.getElementById('app').append(sh);
    moved = [[bar, document.createComment('eg-filters')]]; bar.replaceWith(moved[0][1]); sh.querySelector('.m-gslot').replaceWith(bar);
    const cnt = document.getElementById('egCount'), upd = () => { sh.querySelector('[data-go]').innerHTML = `Show ${cnt.textContent || 'photographs'}${ic(ARROW)}`; };
    obs = new MutationObserver(upd); obs.observe(cnt, { childList: true, characterData: true, subtree: true }); upd();
    sh.addEventListener('click', e => {
      if (e.target.closest('[data-go]')) SLICM.closeSheet();
      else if (e.target.closest('[data-clear]')) bar.querySelector('[data-fp-clearall]')?.click();
    });
  }

  window.SLICM.openSearch = cat => (page() === 'gallery' && (!cat || cat === 'photos') ? gallerySheet() : page() === 'event' && !cat ? eventSheet() : universal(cat));
  /* keep the title chips / filter icon current when a selection is made inside the sheet */
  document.addEventListener('click', e => { if (moved && e.target.closest('.m-sheet')) setTimeout(SLICM.summary, 30); });
})();
