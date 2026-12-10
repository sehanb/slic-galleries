/* SLIC General — Gallery 2: alternative editorial design of the Branch & Department Explorer (route #/gallery-2).
   Temporary, for comparing designs. It only supplies markup + wording; all behaviour (filters, map, shuffle,
   infinite scrolling, viewer) is the shared explorer in public.js, and all styling is scoped under .g2 in css/gallery2.css.
   To remove: delete this file, css/gallery2.css, their two tags in index.html and the 'Gallery 2' nav item in common.js.
   Load order: after common.js / branch-map.js, before public.js. */
(function () {
  const ic = (d, cls = 'ic') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const I = {
    pin: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
    dept: '<path d="M4 20.5V6l8-3 8 3v14.5M2.5 20.5h19M8 9h2M14 9h2M8 13h2M14 13h2M10.5 20.5v-4h3v4"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>'
  };
  const hero = {
    cls: 'hero-tight g2-hero', eyebrow: 'One island · countless memories', hi: 'Discover', post: ' Our Moments',
    sub: 'Explore the people, places and celebrations that connect us.',
    bg: 'linear-gradient(180deg,rgba(255,255,255,0) 58%,#FFFFFF 100%),linear-gradient(110deg,#D9F1F8 0%,#EAF6FA 65%,#F5EEE0 100%)',   /* blue-dominant; fades to white behind the top of the panel/toolbar */
    eye: '#C49B4A', title: '#123F4A', hiC: '#C49B4A', subC: '#71858A'
  };

  SLIC.pageVariants = SLIC.pageVariants || {};
  SLIC.pageVariants['gallery-2'] = {
    key: 'g2', nav: 'Gallery 2', bodyClass: 'is-g2', allEvents: 'All events',
    branchLabel: (b, total) => b || `All ${total} branches`,
    mapStatus: (n, total) => n ? `${n} of ${total} locations shown` : 'Map locations unavailable',
    /* same element ids / data attributes as the Branch Explorer, so the shared logic drives it */
    markup: () => SLIC.pageHero(hero) + `
      <div class="wrap wide overlap xp g2">
        <aside class="xp-panel g2-panel" aria-label="Choose what to explore">
          <div class="g2-sec">
            <span class="g2-label" id="g2-by">Explore by</span>
            <div class="xp-toggle g2-toggle" role="tablist" aria-labelledby="g2-by">
              <button role="tab" data-xm="branch">${ic(I.pin)}Branch</button><button role="tab" data-xm="dept">${ic(I.dept)}Department</button>
            </div>
          </div>
          <div class="gf-wrap xp-event g2-event" id="xf"></div>
          <section class="xp-branch">
            <div class="xp-directory g2-row">
              <button type="button" class="xp-directory-button" data-xall aria-haspopup="dialog" aria-expanded="false">${ic(I.pin)}<span id="xBranchLabel">All branches</span>${ic(I.arrow, 'ic g2-arrow')}</button>
              <button type="button" class="xp-directory-clear" data-xreset aria-label="Clear branch selection" hidden>${ic(I.x)}</button>
            </div>
            <details class="xp-mapbox" open><summary>Choose on the map</summary>
              <div class="xp-map-content">
                <div class="xp-map" id="xmap" role="region" aria-label="Map of SLIC General branches in Sri Lanka"><div class="xp-map-msg">Loading map…</div></div>
                <div class="xp-legend g2-legend"><span><i class="bpin on"></i>Available</span><span><i class="bpin sel"></i>Selected</span><span><i class="bpin off"></i>No photos</span></div>
                <p class="g2-attrib"><span class="g2-mapnote" id="xmap-status" hidden></span>Boundaries: <a href="https://www.geoboundaries.org" target="_blank" rel="noopener">geoBoundaries</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors (ODbL)</p>
              </div>
            </details>
          </section>
          <section class="xp-dept" hidden>
            <div class="xp-search g2-search"><label class="fp-search">${ic(I.search)}<input id="xdq" placeholder="Search departments" autocomplete="off" aria-label="Search departments"><button class="fp-clear-q" data-xclear="d" aria-label="Clear search" hidden>${ic(I.x)}</button></label></div>
            <div class="xp-dirlist g2-dirlist" id="xdl" role="listbox" aria-label="Departments"></div>
          </section>
        </aside>
        <section class="xp-main">
          <div class="xp-head g2-toolbar"><div class="xp-info"><h2 id="xTitle"></h2><p id="xSub"></p></div><div class="gf-wrap xp-sort" id="xs"></div></div>
          <div id="xg"></div>
        </section>
      </div>`
  };
})();
