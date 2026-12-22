/* SLIC General — Gallery Administration · Website Content (route #/homepage, also #/website-content)
   One screen for the three public pages with a slider: Home Page, Open Competitions, Internal Competitions — one
   data/GALLERY_WEBSITE_CONTENT.json row each (see docs/database-schema.md). Left: slider settings and the slides (events / competitions
   with their wording overrides). Right: live preview (desktop / mobile). Below, in manual mode: the chosen photographs of the
   selected slide (add from approved photographs or winners, upload promotional images, drag or arrow to reorder, remove).
   Photographs are references ({ source_type, source_id, file_name }) to approved files — never copies.
   Prototype: drafts and published copies are kept in this browser (SLIC.CONTENT_KEYS). When the storage service is running and
   the administrator is authorised, Publish also saves the rows through POST api/storage/content, and promotional images are
   uploaded through api/storage/slider-upload; without it, uploading is unavailable (the browser never writes server files). */
(function () {
  const { esc, ic, pill } = ADM;
  const clone = o => JSON.parse(JSON.stringify(o));
  const PAGES = [['HOME', 'Home Page', 'wc-home', '#/home'], ['OPEN_COMPETITIONS', 'Open Competitions', 'wc-open', '#/competitions/open'], ['INTERNAL_COMPETITIONS', 'Internal Competitions', 'wc-int', '#/competitions/internal']];
  const SRC_LABEL = { EVENT: 'Event', OPEN_COMPETITION: 'Open competition', INTERNAL_COMPETITION: 'Internal competition' };
  const PAGE_SOURCES = { HOME: ['EVENT', 'OPEN_COMPETITION', 'INTERNAL_COMPETITION'], OPEN_COMPETITIONS: ['OPEN_COMPETITION'], INTERNAL_COMPETITIONS: ['INTERNAL_COMPETITION'] };
  const BATCH = 40;
  const store = { get: k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } } };
  const published = () => Object.fromEntries(PAGES.map(([k]) => [k, SLIC.contentRow(k, false)]));
  const W = { rows: null, tab: 'HOME', device: 'desktop', slide: {}, pv: 0, open: '' };
  const row = () => W.rows[W.tab];
  const S = () => row().slider_settings_json = row().slider_settings_json || {};
  const slides = () => (row().featured_content_json = row().featured_content_json || { slides: [] }).slides = row().featured_content_json.slides || [];

  /* approved photographs of a published event / competition, straight from its submission rows (one source at a time) */
  const parentRow = (type, id) => DB.sourceOf(type, id);
  const sources = key => PAGE_SOURCES[key].flatMap(t => t === 'EVENT'
    ? DB.table('events').filter(DB.isPublished).map(r => ({ type: t, id: r.event_id, title: r.event_name, cover: r.cover_image_path }))
    : DB.table('competitions').filter(r => DB.isPublished(r) && r.competition_type + '_COMPETITION' === t).map(r => ({ type: t, id: r.competition_id, title: r.competition_name, cover: r.cover_image_path })));
  const sourceTitle = (t, id) => { const r = parentRow(t, id); return r ? r.event_name || r.competition_name : id; };
  const photosOf = (t, id, winnersOnly) => { const r = parentRow(t, id); if (!r) return [];
    if (winnersOnly) return DB.winnersOf(r).map(({ w, img }) => ({ file: img.file_name, caption: img.caption || '', award: w.award_name, winner: true }));
    const win = new Set(DB.winnersOf(r).map(x => x.img.file_name));
    return DB.publicImages(r).reverse().map(({ img }) => ({ file: img.file_name, caption: img.caption || '', winner: win.has(img.file_name) })); };
  const thumbOf = (t, id, file) => { const r = parentRow(t, id); return r ? `<img src="${esc(DB.fileUrl(r.approved_folder_path + '/' + file, true))}" alt="" loading="lazy">` : ''; };
  const customThumb = file => `<img src="${esc(DB.SLIDER_DIR[W.tab] + '/' + file)}" alt="" loading="lazy">`;

  /* ---------- page ---------- */
  ADM.pages['website-content'] = (p, q) => ADM.pages.homepage(p, q);
  ADM.pages.homepage = () => {
    if (!W.rows) W.rows = clone(store.get(SLIC.CONTENT_KEYS.draft) || published());
    const can = ADM.can('homepage'), r = row(), s = S(), list = slides(), pub = published();
    const dirty = PAGES.some(([k]) => JSON.stringify(W.rows[k]) !== JSON.stringify(pub[k]));
    const res = list.map(x => SLIC.resolveShowcaseItem(x, r)), live = res.filter(x => !x.error);
    if (!list.some(x => x.slide_id === W.slide[W.tab])) W.slide[W.tab] = (list[0] || {}).slide_id;
    const cur = list.find(x => x.slide_id === W.slide[W.tab]);
    const [, label, cls, href] = PAGES.find(x => x[0] === W.tab), manual = s.mode !== 'AUTO', dis = can ? '' : ' disabled';
    const tabs = `<div class="wc-tabs" role="tablist" aria-label="Public page">${PAGES.map(([k, l, c]) => { const n = SLIC.pageSlides(k, W.rows[k]).length;
      return `<button role="tab" class="${c}${k === W.tab ? ' on' : ''}" aria-selected="${k === W.tab}" data-tab="${k}"><b>${l}</b><small>${W.rows[k].slider_enabled === false ? 'Slider off' : n + ' slide' + (n === 1 ? '' : 's') + ' showing'}</small></button>`; }).join('')}</div>`;

    const slideRow = (x, i) => { const rr = res[i], open = W.open === x.slide_id, kind = x.source_type === 'EVENT' ? 'event' : 'competition';
      return `<li class="wc-slide${x.enabled === false ? ' off' : ''}${cur === x ? ' sel' : ''}"><div class="wc-slide-row">
          <button class="wc-slide-t" data-sel="${esc(x.slide_id)}"><b>${esc(x.label || sourceTitle(x.source_type, x.source_id))}</b><small>${SRC_LABEL[x.source_type] || ''} · <span class="${rr.error ? 'a-t-bad' : 'a-t-ok'}">${rr.error ? esc(rr.error) : rr.show + ' photograph' + (rr.show === 1 ? '' : 's')}</span></small></button>
          <label class="a-switch" title="Show this slide"><input type="checkbox" data-sl="enabled" data-i="${i}"${x.enabled === false ? '' : ' checked'}${dis}><i></i><span class="sr">Show this slide</span></label>
          ${can ? `<button class="a-btn ghost sm icon" data-mv="-1" data-i="${i}"${i ? '' : ' disabled'} aria-label="Move up">${ic('up', 16)}</button><button class="a-btn ghost sm icon" data-mv="1" data-i="${i}"${i < list.length - 1 ? '' : ' disabled'} aria-label="Move down">${ic('down', 16)}</button>
          <button class="a-btn ghost sm icon" data-op="${esc(x.slide_id)}" aria-expanded="${open}" aria-label="Slide options">${ic('edit', 16)}</button><button class="a-btn ghost sm icon danger-t" data-del="${i}" aria-label="Remove slide">${ic('trash', 16)}</button>` : ''}</div>
        ${open ? `<div class="wc-slide-more"><p class="a-note">Colours and titles come from the ${kind}’s own Appearance settings. Fill these in only to change the wording on this page.</p>
          <div class="wc-grid2">${[['label', 'Short label'], ['eyebrow', 'Introductory heading'], ['title', 'Title'], ['sub', 'Subtitle'], ['action', 'Button text']].map(([k, l]) => `<label class="a-field sm">${l}<input data-sl="${k}" data-i="${i}" value="${esc(x[k] || '')}" placeholder="Same as the ${kind}"${dis}></label>`).join('')}
            <label class="a-field sm">Show from<input type="date" data-sl="start" data-i="${i}" value="${x.start || ''}"${dis}></label><label class="a-field sm">Show until<input type="date" data-sl="end" data-i="${i}" value="${x.end || ''}"${dis}></label>
            <label class="a-field sm">Seconds on screen<input type="number" min="3" max="30" step="0.5" data-sl="duration" data-i="${i}" value="${x.duration ? x.duration / 1000 : ''}" placeholder="Page setting"${dis}></label>
            <label class="a-field sm">Photographs in collage<select data-sl="layout" data-i="${i}"${dis}>${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<option value="${n}"${+(x.layout || 0) === n ? ' selected' : ''}>${n || 'Page setting'}</option>`).join('')}</select></label></div>
          ${kind === 'competition' ? `<label class="a-check"><input type="checkbox" data-sl="award_labels" data-i="${i}"${x.award_labels ? ' checked' : ''}${dis}>Show award labels on photographs</label>` : ''}</div>` : ''}</li>`; };
    const addable = sources(W.tab).filter(o => !list.some(x => x.source_type === o.type && x.source_id === o.id) && (W.tab !== 'HOME' || o.type === 'EVENT' || s.include_competitions !== false));

    const config = `<section class="a-card wc-config"><h2>Slider settings</h2>
        <label class="wc-toggle"><span><b>Show the slider</b><small>${W.tab === 'HOME' ? 'Off: the home page shows its first slide without moving.' : 'Off: the page shows its competition list only.'}</small></span><span class="a-switch"><input type="checkbox" data-set="slider_enabled"${r.slider_enabled === false ? '' : ' checked'}${dis}><i></i></span></label>
        <div class="a-field">Photograph selection<div class="a-seg wc-mode" role="radiogroup">${[['MANUAL', 'Manual'], ['AUTO', 'Automatic']].map(([v, l]) => `<button role="radio" aria-checked="${(s.mode || 'MANUAL') === v}" class="${(s.mode || 'MANUAL') === v ? 'on' : ''}" data-mode="${v}"${dis}>${l}</button>`).join('')}</div>
          <small>${manual ? 'You choose the photographs of each slide. A slide with none chosen uses the automatic choice.' : 'Each slide picks its own photographs from the sources below.'}</small></div>
        <fieldset class="wc-src"><legend>Photograph sources</legend>
          <label class="a-check"><input type="checkbox" data-set="include_approved"${s.include_approved === false ? '' : ' checked'}${dis}>Approved photographs</label>
          <label class="a-check"><input type="checkbox" data-set="include_winners"${s.include_winners === false ? '' : ' checked'}${dis}>Competition winners${W.tab === 'HOME' ? ' (competition slides)' : ''}</label>
          ${W.tab === 'HOME' ? `<label class="a-check"><input type="checkbox" data-set="include_competitions"${s.include_competitions === false ? '' : ' checked'}${dis}>Include competitions on the home page</label>` : ''}</fieldset>
        <div class="wc-grid3"><label class="a-field sm">Order<select data-set="selection"${dis}><option value="LATEST"${s.selection !== 'RANDOM' ? ' selected' : ''}>Latest first</option><option value="RANDOM"${s.selection === 'RANDOM' ? ' selected' : ''}>Random each visit</option></select></label>
          <label class="a-field sm">Photographs per slide<select data-set="max_photos"${dis}>${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<option${+(s.max_photos || 9) === n ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
          <label class="a-field sm">Seconds per slide<input type="number" min="3" max="30" step="0.5" data-set="interval_ms" value="${s.interval_ms ? s.interval_ms / 1000 : ''}" placeholder="${W.tab === 'HOME' ? '6.5' : '7'}"${dis}></label></div>
        <h3 class="wc-h3">Slides <em class="a-count">${live.length} of ${list.length} showing</em></h3>
        <ol class="wc-slides">${list.map(slideRow).join('') || `<li>${ADM.empty('No slides yet. Add a published ' + (W.tab === 'HOME' ? 'event or competition' : 'competition') + '.')}</li>`}</ol>
        ${can ? `<div class="wc-add"><select id="wcAdd" aria-label="Add a slide"><option value="">Add a slide…</option>${addable.map(o => `<option value="${o.type}|${esc(o.id)}">${esc(SRC_LABEL[o.type])}: ${esc(o.title)}</option>`).join('')}</select></div>` : ''}</section>`;

    /* live preview: the resolved slide, drawn with the public collage layouts */
    const pvList = live.length ? live : [];
    if (W.pv >= pvList.length) W.pv = 0;
    const pv = pvList[W.pv];
    const collage = sl => { const n = Math.max(1, Math.min(9, sl.photos.length)), L = SLIC.LAYOUTS[n] || { 1: ['1/1/3/13'], 2: ['1/1/3/8', '1/8/3/13'] }[n];
      return sl.photos.slice(0, n).map(([m], k) => `<span style="grid-area:${L[k]}"><img src="${esc(SLIC.src(m, true))}" alt="" loading="lazy"></span>`).join(''); };
    const preview = `<section class="a-card wc-preview"><div class="wc-pv-head"><h2>Live preview</h2><div class="a-seg" role="radiogroup" aria-label="Preview size">${[['desktop', 'Desktop'], ['mobile', 'Mobile']].map(([v, l]) => `<button role="radio" aria-checked="${W.device === v}" class="${W.device === v ? 'on' : ''}" data-dev="${v}">${l}</button>`).join('')}</div></div>
        <div class="wc-frame ${W.device}">${r.slider_enabled === false && W.tab !== 'HOME' ? '<p class="wc-pv-none">The slider is switched off.</p>' : pv ? `<div class="wc-pv-band" style="background:${esc(pv.bg || '#EAF6FC')}"><small style="color:${esc(pv.eye || '#146C91')}">${esc(pv.eyebrow)}</small>
            <b style="color:${esc(pv.title || '#084C61')}">${esc(pv.pre || '')}<em style="${SLIC.hiStyle(pv.hiC)}">${esc(pv.hi)}</em>${esc(pv.post || '')}</b><span style="color:${esc(pv.sub || '#52778B')}">${esc(pv.slogan || '')}</span></div>
          <div class="wc-pv-grid${pv.art ? ' art' : ''}">${collage(pv)}</div>` : '<p class="wc-pv-none">No slide can be shown yet.</p>'}</div>
        ${pvList.length > 1 ? `<div class="wc-pv-nav"><button class="a-btn ghost sm icon" data-pv="-1" aria-label="Previous slide">‹</button><span>${W.pv + 1} / ${pvList.length} · ${esc(pv.name)}</span><button class="a-btn ghost sm icon" data-pv="1" aria-label="Next slide">›</button></div>` : ''}
        <a class="a-btn ghost sm wc-open" href="index.html?showcase=draft${href}" target="_blank" rel="noopener" data-act="preview">${ic('eye', 16)}Open the page with this draft</a></section>`;

    /* chosen photographs of the selected slide (manual mode) */
    const picked = cur ? (r.slider_images_json || []).map((x, idx) => ({ x, idx })).filter(({ x }) => x.source_type === 'CUSTOM' ? x.slide_id === cur.slide_id : x.source_type === cur.source_type && x.source_id === cur.source_id) : [];
    const pickedHtml = !manual ? '' : `<section class="a-card wc-picked"><div class="wc-picked-head"><h2>Chosen photographs${cur ? ` <em class="a-count">${esc(cur.label || sourceTitle(cur.source_type, cur.source_id))}</em>` : ''}</h2>
        ${list.length > 1 ? `<label class="a-field sm wc-slidepick">Slide<select data-slide>${list.map(x => `<option value="${esc(x.slide_id)}"${x === cur ? ' selected' : ''}>${esc(x.label || sourceTitle(x.source_type, x.source_id))}</option>`).join('')}</select></label>` : ''}</div>
        ${!cur ? ADM.empty('Add a slide first.') : `<p class="a-note">${picked.length ? 'Drag, or use the arrows, to change the order. The first photographs fill the largest spaces.' : 'None chosen — this slide uses the automatic choice.'}</p>
        <ul class="wc-thumbs">${picked.map(({ x, idx }, k) => `<li draggable="${can}" data-idx="${idx}"><span class="wc-th">${x.source_type === 'CUSTOM' ? customThumb(x.file_name) : thumbOf(x.source_type, x.source_id, x.file_name)}</span>
            ${x.selected_as === 'WINNER' ? '<i class="wc-tag">Winner</i>' : x.source_type === 'CUSTOM' ? '<i class="wc-tag c">Promotional</i>' : ''}
            ${can ? `<span class="wc-th-a"><button class="a-btn ghost sm icon" data-pm="-1" data-idx="${idx}"${k ? '' : ' disabled'} aria-label="Move earlier">‹</button><button class="a-btn ghost sm icon danger-t" data-prm="${idx}" aria-label="Remove photograph">${ic('x', 16)}</button><button class="a-btn ghost sm icon" data-pm="1" data-idx="${idx}"${k < picked.length - 1 ? '' : ' disabled'} aria-label="Move later">›</button></span>` : ''}</li>`).join('')}</ul>
        ${can ? `<div class="wc-picked-act"><button class="a-btn ghost" data-act="add">${ic('plus', 16)}Add photographs</button><label class="a-btn ghost wc-upl">${ic('upload', 16)}Upload custom images<input type="file" accept="image/jpeg,image/png,image/webp" multiple data-upload hidden></label></div>` : ''}`}</section>`;

    const actions = can ? `<div class="wc-actions">${dirty ? '<button class="a-link" data-act="reset">Discard changes</button>' : ''}<button class="a-btn ghost" data-act="draft">Save draft</button><button class="a-btn" data-act="publish">${ic('publish', 16)}Publish changes</button></div>`
      : '<p class="a-note wc-actions">Your role can view the website content. A Publisher or System Administrator can change it.</p>';
    const c = ADM.shell('homepage', [['Website Content']], `${ADM.head('Website Content', '', pill(dirty ? 'Unpublished changes' : 'Published', dirty ? 'warn' : 'ok'))}
      <div class="wc ${cls}">${tabs}<div class="wc-main">${config}${preview}</div>${pickedHtml}${actions}</div>`);
    bind(c);
  };

  const redraw = () => ADM.pages.homepage();
  const setOpt = (o, k, v) => { if (v === '' || v == null || (v === false && k !== 'slider_enabled')) delete o[k]; else o[k] = v; };
  function bind(c) {
    c.addEventListener('change', e => { const t = e.target, r = row();
      if (t.dataset.set) { const k = t.dataset.set; if (k === 'slider_enabled') r.slider_enabled = t.checked;
        else S()[k] = t.type === 'checkbox' ? t.checked : k === 'interval_ms' ? (t.value ? Math.round(+t.value * 1000) : undefined) : k === 'max_photos' ? +t.value : t.value;
        if (S()[k] === undefined) delete S()[k]; }
      else if (t.dataset.sl) { const x = slides()[+t.dataset.i], k = t.dataset.sl;
        setOpt(x, k, t.type === 'checkbox' ? (k === 'enabled' ? (t.checked ? undefined : false) : t.checked) : k === 'duration' ? (t.value ? Math.round(+t.value * 1000) : '') : k === 'layout' ? +t.value || '' : t.value.trim());
        if (k === 'enabled' && t.checked) delete x.enabled; else if (k === 'enabled') x.enabled = false; }
      else if (t.id === 'wcAdd' && t.value) { const [type, id] = t.value.split('|'), sid = 'sl-' + Date.now().toString(36); slides().push({ slide_id: sid, source_type: type, source_id: id, enabled: true }); W.slide[W.tab] = sid; }
      else if ('slide' in t.dataset) W.slide[W.tab] = t.value;
      else if ('upload' in t.dataset) return upload([...t.files]);
      else return;
      redraw(); });
    c.addEventListener('click', async e => { const t = e.target.closest('[data-tab],[data-mode],[data-dev],[data-pv],[data-sel],[data-mv],[data-op],[data-del],[data-pm],[data-prm],[data-act]'); if (!t || t.disabled) return; const d = t.dataset, r = row();
      if (d.tab) { W.tab = d.tab; W.pv = 0; W.open = ''; }
      else if (d.mode) S().mode = d.mode;
      else if (d.dev) W.device = d.dev;
      else if (d.pv) W.pv += +d.pv + SLIC.pageSlides(W.tab, r).length;
      else if (d.sel) { W.slide[W.tab] = d.sel; const k = SLIC.pageSlides(W.tab, r).findIndex(x => (slides().find(s => s.slide_id === d.sel) || {}).source_id === (x.id || x.key)); if (k >= 0) W.pv = k; }
      else if (d.mv) { const L = slides(), i = +d.i, j = i + +d.mv; [L[i], L[j]] = [L[j], L[i]]; }
      else if (d.op) W.open = W.open === d.op ? '' : d.op;
      else if (d.del) { if (!(await ADM.confirm('Remove this slide?', 'The event or competition itself is not changed. Photographs chosen for this slide are removed from the slider.', 'Remove', 'danger'))) return;
        const x = slides().splice(+d.del, 1)[0]; r.slider_images_json = (r.slider_images_json || []).filter(p => p.source_type === 'CUSTOM' ? p.slide_id !== x.slide_id : !(p.source_type === x.source_type && p.source_id === x.source_id)); }
      else if (d.pm) move(+d.idx, +d.pm);
      else if (d.prm) r.slider_images_json.splice(+d.prm, 1);
      else if (d.act === 'add') return pickModal();
      else if (d.act === 'preview') { store.set(SLIC.CONTENT_KEYS.draft, W.rows); return; }
      else if (d.act === 'draft') { store.set(SLIC.CONTENT_KEYS.draft, W.rows); ADM.toast('Draft saved. Open the page with this draft to check it.'); }
      else if (d.act === 'reset') { try { localStorage.removeItem(SLIC.CONTENT_KEYS.draft); } catch (err) {} W.rows = null; }
      else if (d.act === 'publish') return publish();
      if (W.pv < 0) W.pv = 0;
      W.pv = W.pv % Math.max(1, SLIC.pageSlides(W.tab, row()).length);
      redraw(); });
    /* drag to reorder (desktop); the arrow buttons do the same on touch screens */
    let from = null;
    c.addEventListener('dragstart', e => { const li = e.target.closest('.wc-thumbs li'); if (li) { from = +li.dataset.idx; e.dataTransfer.effectAllowed = 'move'; li.classList.add('drag'); } });
    c.addEventListener('dragover', e => { if (from != null && e.target.closest('.wc-thumbs li')) e.preventDefault(); });
    c.addEventListener('drop', e => { const li = e.target.closest('.wc-thumbs li'); if (from == null || !li) return; e.preventDefault();
      const L = row().slider_images_json, to = +li.dataset.idx; if (to !== from) { const [x] = L.splice(from, 1); L.splice(to, 0, x); } from = null; redraw(); });
    c.addEventListener('dragend', () => { from = null; });
  }
  /* move a chosen photograph one place among the photographs of the same slide */
  function move(idx, dir) { const L = row().slider_images_json, x = L[idx], same = (a, b) => a.source_type === 'CUSTOM' ? a.slide_id === b.slide_id : a.source_type === b.source_type && a.source_id === b.source_id;
    const cur = slides().find(s => s.slide_id === W.slide[W.tab]), mine = L.map((p, i) => i).filter(i => cur && (L[i].source_type === 'CUSTOM' ? L[i].slide_id === cur.slide_id : same(L[i], cur)));
    const k = mine.indexOf(idx), j = mine[k + dir]; if (j == null || !x) return; [L[idx], L[j]] = [L[j], L[idx]]; }

  /* ---------- photograph picker: one event / competition at a time, approved photographs or winners, 40 at a time ---------- */
  function pickModal() {
    const r = row(), cur = slides().find(s => s.slide_id === W.slide[W.tab]); if (!cur) return;
    const M = { winners: false, q: '', shown: BATCH, sel: new Set() };
    const isComp = cur.source_type !== 'EVENT';
    const bg = document.createElement('div'); bg.className = 'a-modal-bg adm wc-modal-bg';
    const chosen = new Set((r.slider_images_json || []).filter(x => x.source_type === cur.source_type && x.source_id === cur.source_id).map(x => x.file_name));
    const draw = () => { const all = photosOf(cur.source_type, cur.source_id, M.winners).filter(p => !M.q || (p.caption + ' ' + (p.award || '')).toLowerCase().includes(M.q));
      bg.innerHTML = `<div class="a-modal wc-modal" role="dialog" aria-modal="true" aria-labelledby="wcmT"><div class="wc-m-head"><h3 id="wcmT">Add photographs · ${esc(sourceTitle(cur.source_type, cur.source_id))}</h3><button class="a-btn ghost sm icon" data-x aria-label="Close">${ic('x', 18)}</button></div>
        <div class="wc-m-tools">${isComp ? `<div class="a-seg" role="radiogroup" aria-label="Show">${[[false, 'All approved'], [true, 'Winners']].map(([v, l]) => `<button role="radio" aria-checked="${M.winners === v}" class="${M.winners === v ? 'on' : ''}" data-w="${v}">${l}</button>`).join('')}</div>` : ''}
          <label class="a-search"><span class="ai">${ic('search', 16)}</span><input type="search" placeholder="Search captions${isComp ? ' and awards' : ''}" value="${esc(M.q)}" data-q aria-label="Search"></label></div>
        <p class="a-note">${all.length} approved photograph${all.length === 1 ? '' : 's'} · only approved photographs of this ${isComp ? 'competition' : 'event'} can be chosen.</p>
        <ul class="wc-m-grid">${all.slice(0, M.shown).map(p => { const on = M.sel.has(p.file), have = chosen.has(p.file);
          return `<li><label class="${on ? 'on' : ''}${have ? ' have' : ''}"><span class="wc-th">${thumbOf(cur.source_type, cur.source_id, p.file)}</span><input type="checkbox" data-f="${esc(p.file)}"${on || have ? ' checked' : ''}${have ? ' disabled' : ''} aria-label="${esc(p.caption || p.file)}">
            ${p.award ? `<i class="wc-tag">${esc(p.award)}</i>` : p.winner ? '<i class="wc-tag">Winner</i>' : ''}${have ? '<i class="wc-tag c">Chosen</i>' : ''}<small>${esc(p.caption || '')}</small></label></li>`; }).join('') || `<li class="wc-m-empty">${M.winners ? 'No winners yet.' : 'No approved photographs.'}</li>`}</ul>
        ${all.length > M.shown ? `<button class="a-btn ghost wc-more" data-more>Show ${Math.min(BATCH, all.length - M.shown)} more</button>` : ''}
        <div class="a-modal-act"><button class="a-btn ghost" data-x>Cancel</button><button class="a-btn" data-ok${M.sel.size ? '' : ' disabled'}>Add ${M.sel.size || ''} photograph${M.sel.size === 1 ? '' : 's'}</button></div></div>`; };
    const close = () => { bg.remove(); document.removeEventListener('keydown', key); };
    const key = e => { if (e.key === 'Escape') close(); };
    bg.addEventListener('click', e => { const t = e.target.closest('[data-x],[data-w],[data-more],[data-ok]'); if (e.target === bg) return close(); if (!t) return;
      if ('x' in t.dataset) return close();
      if (t.dataset.w) { M.winners = t.dataset.w === 'true'; M.shown = BATCH; }
      else if ('more' in t.dataset) M.shown += BATCH;
      else if ('ok' in t.dataset) { const L = r.slider_images_json = r.slider_images_json || [];
        M.sel.forEach(f => L.push({ source_type: cur.source_type, source_id: cur.source_id, file_name: f, ...(M.winners ? { selected_as: 'WINNER' } : {}) }));
        close(); ADM.toast(`${M.sel.size} photograph${M.sel.size === 1 ? '' : 's'} added. Save a draft or publish when ready.`); return redraw(); }
      draw(); });
    bg.addEventListener('change', e => { const f = e.target.dataset.f; if (f) { e.target.checked ? M.sel.add(f) : M.sel.delete(f); draw(); } });
    bg.addEventListener('input', e => { if ('q' in e.target.dataset) { M.q = e.target.value.trim().toLowerCase(); M.shown = BATCH; draw(); const i = bg.querySelector('[data-q]'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); } });
    document.addEventListener('keydown', key); draw(); document.body.appendChild(bg); bg.querySelector('[data-x]').focus();
  }

  /* ---------- promotional images: only through the storage service (the browser never writes server files) ---------- */
  async function upload(files) {
    const cur = slides().find(s => s.slide_id === W.slide[W.tab]); if (!cur || !files.length) return;
    if (!DB.config.api) { await ADM.confirm('Upload needs the storage service', `<p>Promotional slider images are saved to <code>${esc(DB.SLIDER_DIR[W.tab])}/</code> by the storage service (<code>server/storage-service.mjs</code>).</p><p class="a-note">This copy of the site is served as plain files, so nothing can be uploaded here. Choose approved photographs instead, or run the storage service.</p>`, 'OK'); return; }
    let ok = 0, fail = '';
    for (const f of files) {
      if (f.size > 15 * 1024 * 1024) { fail = `${f.name} is larger than 15 MB.`; continue; }
      const data = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.readAsDataURL(f); });
      try { const x = await fetch(DB.config.api + '/slider-upload', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page_key: W.tab, name: f.name, ext: f.name.split('.').pop(), data }) });
        const j = await x.json(); if (!x.ok) { fail = j.error || 'Upload failed'; continue; }
        (row().slider_images_json = row().slider_images_json || []).push({ source_type: 'CUSTOM', slide_id: cur.slide_id, file_name: j.file_name }); ok++; }
      catch (e) { fail = 'The storage service could not be reached.'; }
    }
    ADM.toast(ok ? `${ok} image${ok === 1 ? '' : 's'} uploaded${fail ? ' · ' + fail : ''}. Publish to show ${ok === 1 ? 'it' : 'them'}.` : fail, ok ? 'ok' : 'bad'); redraw();
  }

  async function publish() {
    const issues = PAGES.flatMap(([k, l]) => { const R = W.rows[k], L = (R.featured_content_json || {}).slides || [];
      return L.filter(x => x.enabled !== false).map(x => [l, x, SLIC.resolveShowcaseItem(x, R)]).filter(([, , rr]) => rr.error && !/^Starts|^Ended|switched off/.test(rr.error)); });
    if (issues.length) { await ADM.confirm('Can’t publish yet', `<p>Fix or switch off these slides first:</p><ul>${issues.map(([l, x, rr]) => `<li>${esc(l)} · ${esc(x.label || sourceTitle(x.source_type, x.source_id))}: ${esc(rr.error)}</li>`).join('')}</ul>`, 'OK'); return; }
    const sum = PAGES.map(([k, l]) => `<li>${esc(l)}: ${W.rows[k].slider_enabled === false ? 'slider off' : SLIC.pageSlides(k, W.rows[k]).length + ' slide(s)'}</li>`).join('');
    if (!(await ADM.confirm('Publish website content?', `<ul>${sum}</ul><p class="a-note">Prototype: saved in this browser${DB.config.api ? ', and sent to the storage service when you are authorised there' : ''}.</p>`, 'Publish changes'))) return;
    const stamp = new Date().toISOString();
    PAGES.forEach(([k]) => { W.rows[k].updated_at = stamp; W.rows[k].updated_by = ADM.user.id || null; });
    store.set(SLIC.CONTENT_KEYS.published, W.rows); store.set(SLIC.CONTENT_KEYS.draft, W.rows);
    let server = '';
    if (DB.config.api) { const res = await Promise.all(PAGES.map(([k]) => fetch(DB.config.api + '/content', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page_key: k, row: W.rows[k], updated_by: ADM.user.id || null }) }).then(x => x.ok).catch(() => false)));
      server = res.every(Boolean) ? ' Saved on the server too.' : ' The server did not accept it (administrator sign-in to the storage service needed) — saved in this browser only.'; }
    ADM.store.log('Published the website content'); ADM.toast('Website content published.' + server); redraw();
  }
})();
