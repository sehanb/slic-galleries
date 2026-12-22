/* SLIC General — Gallery Administration · AppearanceSettings (visual theme editor)
   ONE component for events and competitions — the workspace Appearance tab and step 3 of the creation wizard.
   The public title is always the record's name and the supporting text its description; appearance only controls
   presentation:  Standard theme (visual preset cards) · Custom colours (grouped swatches) · Custom header image.
   Data model (unchanged, so publishing and older records keep working):
     look.mode 'default' = Standard SLIC General · 'custom' = colours in look.c · 'image' = banner in look.image
     look.preset = index of the chosen preset card (UI hint only; colours always live in look.c)
   Live Desktop / Mobile preview uses the public page-hero markup (ADM.heroPreview). */
(function () {
  const { esc, ic } = ADM;
  const PRESETS = [
    ['SLIC Classic', { title: '#084C61', hi: '#EF4056', gA: '#D9F1FA', gB: '#FFF0F2', sub: '#52778B', eye: '#146C91', btn: '' }],
    ['Ocean Blue', { title: '#0A3550', hi: '#EF4056', gA: '#D3ECF7', gB: '#F5FAFC', sub: '#52778B', eye: '#146C91', btn: '#146C91' }],
    ['Turquoise', { title: '#084C61', hi: '#00838F', gA: '#CDEEFB', gB: '#F5FBFD', sub: '#52778B', eye: '#0A8FA3', btn: '#00A5B5' }],
    ['Evening Navy', { title: '#FFFFFF', hi: '#5FCFE0', gA: '#0F3A5C', gB: '#0A2740', sub: '#C5D6E3', eye: '#8FDDEB', btn: '#146C91' }],
    ['Festive Green', { title: '#F9FBFC', hi: '#FF8A94', gA: '#174B3A', gB: '#113A2D', sub: '#CBDCD2', eye: '#A3DCD8', btn: '#E04654' }],
    ['Soft Lavender', { title: '#3B2A6B', hi: '#D92842', gA: '#ECE6FA', gB: '#FFF0F2', sub: '#5E5A7A', eye: '#6A4FB3', btn: '#5B3FA6' }]
  ];
  const GROUPS = [['Background', [['gA', 'Gradient start'], ['gB', 'Gradient end']]], ['Text', [['title', 'Heading'], ['hi', 'Highlighted words'], ['sub', 'Description']]], ['Actions', [['btn', 'Button']]]];
  const NAMES = { title: 'Heading', hi: 'Highlighted words', sub: 'Description text', gA: 'Gradient start', gB: 'Gradient end', btn: 'Button' };
  const HEX = /^#[0-9a-f]{6}$/i;

  /* ---- colour contrast (WCAG relative luminance) ---- */
  const lum = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [.2126, .7152, .0722][i], 0); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const worst = (f, c) => Math.min(ratio(f, c.gA), ratio(f, c.gB));          // checked against BOTH ends of the gradient
  ADM.isDark = h => lum(h || '#ffffff') < .18;
  /* issues as [{k, msg}] — only for text that is actually shown (highlight only when words are highlighted, description only when there is one) */
  const issuesOf = (L, rec) => { if (L.mode !== 'custom') return []; const c = L.c, out = [];
    if (![c.title, c.hi, c.sub, c.gA, c.gB].every(v => HEX.test(v || ''))) return out;
    if (worst(c.title, c) < 3) out.push({ k: 'title', msg: 'Heading may be difficult to read.' });
    if (L.hi && worst(c.hi, c) < 3) out.push({ k: 'hi', msg: 'Highlighted words may be difficult to read.' });
    if ((!rec || rec.desc) && worst(c.sub, c) < 4.5) out.push({ k: 'sub', msg: 'Description text may be difficult to read.' });
    return out; };
  ADM.contrastIssues = (L, rec) => issuesOf(L, rec).map(x => x.msg);
  /* the most readable of white / dark ink / the brand ink against both gradient ends */
  const fixFor = (k, c) => ['#FFFFFF', '#0E2A37', '#084C61', '#000000'].map(v => [v, worst(v, c)]).sort((a, b) => b[1] - a[1])[0][0];

  /* resolved theme for a look — used by the previews (and later by publishing) */
  ADM.lookTheme = L => {
    if (L.mode === 'default') return { ...SLIC.THEMES.base };
    const c = L.c;
    const t = L.raw && !L.edited ? { ...L.raw } : { bg: `linear-gradient(110deg,${c.gA} 0%,${c.gB} 100%)`, eye: c.eye, title: c.title, hiC: c.hi, sub: c.sub, btnBg: c.btn || SLIC.THEMES.base.btnBg, btnFg: '#FFFFFF' };
    if (L.mode === 'image' && L.image) { const o = Math.round((L.overlayOp ?? 35) * 2.55).toString(16).padStart(2, '0');
      Object.assign(t, { bg: `linear-gradient(0deg,${L.overlay}${o},${L.overlay}${o}),url(${L.image}) ${L.pos}/${L.fit === 'contain' ? 'contain' : 'cover'} no-repeat`, title: '#FFFFFF', sub: '#E6F1F5', eye: '#BFEAF2', hiC: ADM.isDark(c.hi) ? '#7FE0EC' : c.hi }); }
    return t;
  };
  const split = (name, hi) => { const i = hi ? name.indexOf(hi) : -1; return i < 0 ? { pre: name, hi: '', post: '' } : { pre: name.slice(0, i), hi, post: name.slice(i + hi.length) }; };

  /* the public title block for a record: name + description from the record, presentation from rec.look */
  ADM.heroPreview = (rec, device) => {
    const L = rec.look, img = L.mode === 'image' && L.image, mob = device === 'mobile';
    const t = ADM.lookTheme(img && mob && L.imageMobile ? { ...L, image: L.imageMobile } : L), s = split(rec.name || 'Untitled', L.hi), showT = !(img && !L.showTitle);
    return `<section class="page-hero a-pv-hero${mob ? ' m' : ''}${img ? ' img' : ''}" style="--hero-bg:${esc(t.bg)}">
      ${showT ? `${L.eyebrow ? `<div class="eyebrow" style="color:${t.eye}">${esc(L.eyebrow)}</div>` : ''}
      <h1 style="color:${t.title}">${esc(s.pre)}${s.hi ? `<em style="${SLIC.hiStyle(t.hiC)}">${esc(s.hi)}</em>` : ''}${esc(s.post)}</h1>
      ${rec.desc ? `<p style="color:${t.sub}">${esc(rec.desc)}</p>` : ''}` : ''}
      <span class="a-pv-btn" style="background:${t.btnBg};color:${t.btnFg || '#fff'}">View gallery</span></section>`;
  };

  /* which preset card is selected: 'std' (Standard SLIC General), a preset index, or null (own colours) */
  const cardOf = L => { if (L.mode === 'default') return 'std'; if (L.preset != null && L.preset !== '') return +L.preset;
    const i = PRESETS.findIndex(([, p]) => ['title', 'hi', 'gA', 'gB', 'sub'].every(k => (p[k] || '').toLowerCase() === (L.c[k] || '').toLowerCase())); return i < 0 ? null : i; };
  const tabOf = L => L.mode === 'image' ? 'image' : L.mode === 'custom' && cardOf(L) === null ? 'custom' : 'theme';
  const card = (key, name, c, on) => `<button type="button" class="a-thc${on ? ' on' : ''}" data-theme="${key}" role="radio" aria-checked="${on}" title="${esc(name)}">
      <span class="a-thc-pv" style="background:linear-gradient(110deg,${c.gA},${c.gB})"><b style="color:${c.title}">Aa <em style="color:${c.hi}">Gallery</em></b><i style="background:${c.btn || '#00A5B5'}"></i></span>
      <span class="a-thc-n">${on ? ic('check', 12) : ''}${esc(name)}</span></button>`;
  const STD = () => ({ ...ADM.colours(SLIC.THEMES.base) });

  /* sample site around the title block: header bar, title, gallery thumbnails (real approved photos, else labelled samples) */
  const site = (rec, device) => { const real = (rec.items || []).filter(i => i.status === 'Approved').slice(0, device === 'mobile' ? 4 : 6);
    return `<div class="a-pv-site"><div class="a-pv-nav"><b>SLIC General</b><span>Galleries</span><span>Events</span><span>Competitions</span></div>${ADM.heroPreview(rec, device)}
      <div class="a-pv-grid${real.length ? '' : ' sample'}">${real.length ? real.map(i => ADM.ph(i.media, { thumb: true })).join('') : Array.from({ length: device === 'mobile' ? 4 : 6 }, () => '<span class="a-pv-ph"><small>Sample</small></span>').join('')}</div></div>`; };

  /* render into `el`; rec.look is edited in place; changed() marks unsaved.
     opts.extra() → HTML shown under the preview (wizard readiness checklist); opts.detailsHref → link to edit name/description */
  ADM.appearance = (el, rec, changed, opts = {}) => {
    const L = rec.look; let device = 'desktop', run = null, tab = tabOf(L), expanded = false;
    if (L.fit == null) L.fit = 'cover';
    const words = () => (rec.name || '').split(/\s+/).filter(Boolean);
    const isInHi = i => run && i >= run[0] && i <= run[1];
    const findRun = () => { const w = words(), h = (L.hi || '').split(/\s+/).filter(Boolean); run = null; if (!h.length) return;
      for (let i = 0; i + h.length <= w.length; i++) if (h.every((x, j) => w[i + j] === x)) { run = [i, i + h.length - 1]; return; } };
    const warnRow = x => `<p class="a-cw" role="status">${ic('alert', 13)}<span>${esc(x.msg)}</span><button type="button" class="a-link" data-fix="${x.k}">Improve contrast</button></p>`;
    const imgWarn = () => L.mode === 'image' && L.image && L.showTitle && L.overlayOp < 25 ? `<p class="a-cw" role="status">${ic('alert', 13)}<span>White title text may be hard to read on this image.</span><button type="button" class="a-link" data-darken>Darken image</button></p>` : '';
    const swatch = (k, n) => { const v = L.c[k] || '', iss = issuesOf(L, rec).find(x => x.k === k);
      return `<label class="a-sw${iss ? ' warn' : ''}"><span class="a-sw-c" style="background:${HEX.test(v) ? v : 'repeating-linear-gradient(45deg,#fff 0 4px,#E3ECF1 4px 8px)'}"><input type="color" data-c="${k}" value="${HEX.test(v) ? v : '#146C91'}" aria-label="${n} colour"></span>
        <span class="a-sw-t"><b>${n}</b><small>${k === 'btn' && !v ? 'Standard' : esc(v.toUpperCase())}</small></span>${iss ? `<em title="${esc(iss.msg)}">${ic('alert', 13)}</em>` : ''}</label>`; };

    const titleCtl = () => `<div class="a-lk-sec"><h4>Title <small>Uses the ${rec.kind === 'event' ? 'event' : 'competition'} name${opts.detailsHref ? ` · <a href="${opts.detailsHref}">edit</a>` : ''}</small></h4>
        ${L.legacy ? `<p class="a-cw">${ic('alert', 13)}<span>The current public page uses older wording: <b>“${esc(L.legacy.title || rec.name)}”</b>. The name shown here is used when you next publish.</span><button type="button" class="a-link" data-legacy>Use older wording</button></p>` : ''}
        <div class="a-words" aria-label="Highlight words in the title">${words().map((w, i) => `<button type="button" class="a-word${isInHi(i) ? ' on' : ''}" data-w="${i}" aria-pressed="${!!isInHi(i)}">${esc(w)}</button>`).join('') || '<small class="a-note">Enter a name first.</small>'}</div>
        <small class="a-note">Tap words to highlight them — up to 4 in a row.</small>
        <label class="a-field a-lk-eye">Small introductory heading <small>Optional</small><input data-k="eyebrow" value="${esc(L.eyebrow || '')}" placeholder="e.g. CELEBRATING OUR LEGACY" maxlength="60"></label>
        ${L.mode === 'image' && L.image ? `<label class="a-check sm"><input type="checkbox" data-k="showTitle"${L.showTitle ? ' checked' : ''}> Show the title and description on the image</label>` : ''}</div>`;

    const themeCtl = () => { const cur = cardOf(L);
      return `<div class="a-thg" role="radiogroup" aria-label="Theme">${card('std', 'Standard SLIC General', STD(), cur === 'std')}${PRESETS.map(([n, c], i) => card(i, n, c, cur === i)).join('')}</div>`; };
    const colourCtl = () => { const iss = issuesOf(L, rec);
      return `<div class="a-lk-sec"><h4>Colours <small>Based on ${cardOf(L) === null && L.base != null ? esc(L.base === 'std' ? 'Standard SLIC General' : PRESETS[L.base][0]) : 'the selected theme'}</small><button type="button" class="a-link a-lk-reset" data-reset>${ic('history', 13)}Reset colours</button></h4>
        <div class="a-swg">${GROUPS.map(([g, F]) => `<div class="a-swgrp"><small>${g}</small>${F.map(([k, n]) => swatch(k, n)).join('')}</div>`).join('')}</div>
        <div id="lkWarn">${iss.map(warnRow).join('')}</div></div>`; };
    const imageCtl = () => `<div class="a-lk-sec">
        ${L.image ? `<div class="a-drop has"><div class="a-drop-img" style="background:url(${esc(L.image)}) ${L.pos}/${L.fit === 'contain' ? 'contain' : 'cover'} no-repeat #0E2A37"></div>
            <div class="a-drop-a"><label class="a-btn ghost sm">${ic('upload', 15)}Replace image<input type="file" accept="image/jpeg,image/png,image/webp" data-up="image" hidden></label><button type="button" class="a-btn ghost sm danger-t" data-rm="image">${ic('trash', 15)}Remove</button></div></div>`
          : `<label class="a-drop" data-drop="image">${ic('image', 26)}<b>Drag a banner image here</b><small>or <u>select an image</u> · JPG, PNG or WebP · about 2000 × 600 px works best</small><input type="file" accept="image/jpeg,image/png,image/webp" data-up="image" hidden></label>`}
        ${L.image ? `<div class="a-lk-row"><div class="a-field">Position${segH('pos', L.pos, [['left', 'Left'], ['center', 'Centre'], ['right', 'Right'], ['top', 'Top'], ['bottom', 'Bottom']])}</div>
            <div class="a-field">Fit${segH('fit', L.fit, [['cover', 'Fill (crop)'], ['contain', 'Show whole image']])}</div></div>
          <div class="a-lk-row"><label class="a-field">Darken image <span class="a-range"><input type="range" min="0" max="80" step="5" data-k="overlayOp" value="${L.overlayOp}"><output>${L.overlayOp}%</output></span></label>
            <label class="a-sw sm"><span class="a-sw-c" style="background:${L.overlay}"><input type="color" data-k="overlay" value="${L.overlay}" aria-label="Shade colour"></span><span class="a-sw-t"><b>Shade</b><small>${esc(L.overlay.toUpperCase())}</small></span></label></div>
          <div id="lkWarn">${imgWarn()}</div>
          <div class="a-lk-mob">${L.imageMobile ? `<span class="a-lk-mthumb" style="background:url(${esc(L.imageMobile)}) center/cover"></span><span>Separate phone image</span><button type="button" class="a-link" data-rm="imageMobile">Remove</button>`
            : `<label class="a-link">${ic('mobile', 14)}Add a separate phone image (optional)<input type="file" accept="image/jpeg,image/png,image/webp" data-up="imageMobile" hidden></label>`}</div>` : ''}</div>`;
    const segH = (k, v, opts2) => `<div class="a-seg sm" role="radiogroup">${opts2.map(([x, n]) => `<button type="button" class="${v === x ? 'on' : ''}" data-set="${k}" data-v="${x}" aria-pressed="${v === x}">${n}</button>`).join('')}</div>`;

    const preview = () => `<div class="a-pv-bar"><b>Live preview</b><div class="a-seg sm">${[['desktop', 'Desktop'], ['mobile', 'Mobile']].map(([k, n]) => `<button type="button" class="${device === k ? 'on' : ''}" data-dev="${k}" aria-pressed="${device === k}">${ic(k, 15)}${n}</button>`).join('')}</div>
        <button type="button" class="a-ibtn" data-expand title="Expand preview" aria-label="Expand preview">${ic('expand', 15)}</button></div>
      <div class="a-pv-frame ${device}">${site(rec, device)}</div>
      ${rec.created && !rec.id ? '' : `<a class="a-link a-pv-open" href="${ADM.publicHref(rec)}" target="_blank" rel="noopener">${ic('external', 13)}Open current public page</a>`}`;

    const draw = () => { tab = tab || tabOf(L);
      el.innerHTML = `<div class="a-look v2">
        <div class="a-look-set"><section class="a-card a-lk">
          <div class="a-lk-modes" role="radiogroup" aria-label="Appearance">${[['theme', 'palette', 'Standard theme'], ['custom', 'edit', 'Custom colours'], ['image', 'image', 'Header image']].map(([k, i, n]) => `<button type="button" role="radio" aria-checked="${tab === k}" class="${tab === k ? 'on' : ''}" data-lkm="${k}">${ic(i, 15)}<span>${n}</span></button>`).join('')}</div>
          ${tab === 'theme' ? themeCtl() : tab === 'custom' ? colourCtl() : imageCtl()}
          ${titleCtl()}</section></div>
        <aside class="a-look-pv"><div class="a-pv-box">${preview()}</div><div class="a-look-extra">${opts.extra ? opts.extra() : ''}</div></aside></div>
        ${expanded ? `<div class="a-pv-modal" role="dialog" aria-modal="true" aria-label="Preview"><div class="a-pv-mbox"><div class="a-pv-bar"><b>Preview · ${device === 'mobile' ? 'Mobile' : 'Desktop'}</b><button type="button" class="a-ibtn" data-close aria-label="Close preview">${ic('x', 16)}</button></div><div class="a-pv-frame big ${device}">${site(rec, device)}</div></div></div>` : ''}`;
    };
    /* light refresh while typing / dragging a colour: preview, swatch labels, warnings, checklist */
    const pv = () => { el.querySelectorAll('.a-pv-hero').forEach(f => { f.outerHTML = ADM.heroPreview(rec, device); });
      const w = el.querySelector('#lkWarn'); if (w) w.innerHTML = L.mode === 'image' ? imgWarn() : issuesOf(L, rec).map(warnRow).join('');
      el.querySelectorAll('.a-sw[data-k],.a-swg .a-sw').forEach(s => { const i = s.querySelector('[data-c]'); if (!i) return; const k = i.dataset.c, v = L.c[k] || '', bad = issuesOf(L, rec).some(x => x.k === k);
        s.querySelector('.a-sw-c').style.background = v; s.querySelector('small').textContent = v.toUpperCase(); s.classList.toggle('warn', bad); });
      const x = el.querySelector('.a-look-extra'); if (x && opts.extra) x.innerHTML = opts.extra(); };
    const edit = () => { changed(); pv(); };
    const load = (f, key) => { if (!f) return; if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { ADM.toast('Please choose a JPG, PNG or WebP image.', 'bad'); return; }
      if (f.size > 15e6) { ADM.toast('That image is larger than 15 MB. Please use a smaller copy.', 'bad'); return; }
      ADM.shrink(f, 2000).then(url => { L[key] = url; L.mode = 'image'; changed(); draw(); }).catch(() => ADM.toast('That image could not be read.', 'bad')); };
    el.oninput = e => { const t = e.target, d = t.dataset;
      if (d.k) { L[d.k] = t.type === 'checkbox' ? t.checked : t.type === 'range' ? +t.value : t.value; if (t.type === 'range') t.nextElementSibling.value = t.value + '%'; if (d.k === 'overlay') { t.parentNode.style.background = t.value; t.closest('.a-sw').querySelector('small').textContent = t.value.toUpperCase(); } edit(); }
      else if (d.c) { if (cardOf(L) !== null && L.base == null) L.base = cardOf(L); L.c[d.c] = t.value; L.edited = true; L.preset = null; edit(); } };
    el.onchange = e => { const t = e.target;
      if (t.dataset.k === 'showTitle' || t.dataset.k === 'overlayOp') draw();
      if (t.dataset.up) load(t.files[0], t.dataset.up); };
    el.ondragover = e => { const z = e.target.closest('[data-drop]'); if (z) { e.preventDefault(); z.classList.add('over'); } };
    el.ondragleave = e => { const z = e.target.closest('[data-drop]'); if (z) z.classList.remove('over'); };
    el.ondrop = e => { const z = e.target.closest('[data-drop]'); if (!z) return; e.preventDefault(); load(e.dataTransfer.files[0], z.dataset.drop); };
    el.onclick = e => { const b = e.target.closest('[data-lkm],[data-theme],[data-reset],[data-rm],[data-dev],[data-w],[data-legacy],[data-fix],[data-darken],[data-set],[data-expand],[data-close],.a-pv-modal'); if (!b) return; const d = b.dataset;
      if (b.classList.contains('a-pv-modal') && e.target !== b) return;
      if (d.lkm) { tab = d.lkm;
        if (tab === 'custom' && L.mode !== 'custom') { L.base = cardOf(L) ?? 'std'; if (L.mode === 'default' || L.mode === 'image') L.c = L.mode === 'default' ? STD() : L.c; L.mode = 'custom'; L.preset = null; L.edited = true; changed(); }
        else if (tab === 'custom') { L.base = L.base ?? cardOf(L) ?? 'std'; L.preset = null; changed(); }
        else if (tab === 'theme' && L.mode === 'image') { L.mode = L.preset != null || cardOf({ ...L, mode: 'custom' }) !== null ? 'custom' : 'default'; changed(); }
        else if (tab === 'image') { L.mode = L.image ? 'image' : L.mode; if (L.image) changed(); } }
      else if ('theme' in d) { if (d.theme === 'std') { L.mode = 'default'; L.c = STD(); L.preset = null; L.raw = null; L.edited = false; }
        else { L.mode = 'custom'; L.c = { ...PRESETS[+d.theme][1] }; L.preset = +d.theme; L.edited = true; L.raw = null; } L.base = null; changed(); }
      else if ('reset' in d) { const base = L.base ?? cardOf(L) ?? 'std'; L.c = base === 'std' ? STD() : { ...PRESETS[+base][1] }; L.edited = true; changed(); }
      else if (d.rm) { L[d.rm] = ''; changed(); }
      else if (d.dev) device = d.dev;
      else if ('expand' in d) expanded = true;
      else if ('close' in d || b.classList.contains('a-pv-modal')) expanded = false;
      else if (d.fix) { L.c[d.fix] = fixFor(d.fix, L.c); L.edited = true; L.preset = null; changed(); }
      else if ('darken' in d) { L.overlayOp = 45; changed(); }
      else if (d.set) { L[d.set] = d.v; changed(); }
      else if ('legacy' in d) { if (L.legacy.title) rec.name = L.legacy.title; if (L.legacy.sub) rec.desc = L.legacy.sub; delete L.legacy; findRun(); changed(); ADM.toast('Name and description updated — save to keep the change.'); }
      else if (d.w) { const i = +d.w, w = words();
        if (!run) run = [i, i]; else if (isInHi(i)) run = i === run[0] ? (run[0] === run[1] ? null : [i + 1, run[1]]) : [run[0], i - 1];
        else if (i === run[1] + 1 && run[1] - run[0] < 3) run = [run[0], i]; else if (i === run[0] - 1 && run[1] - run[0] < 3) run = [i, run[1]]; else run = [i, i];
        L.hi = run ? w.slice(run[0], run[1] + 1).join(' ') : ''; changed(); }
      draw(); if ('expand' in d) el.querySelector('[data-close]')?.focus(); };
    el.onkeydown = e => { if (e.key === 'Escape' && expanded) { expanded = false; draw(); } };
    findRun(); draw();
    return { refresh: () => { findRun(); if (L.hi && !run) L.hi = ''; draw(); } };
  };

  /* downscale an image file to at most `max` px on its longest side (keeps the browser responsive and storage small) */
  ADM.shrink = (file, max = 1200, q = .82) => new Promise((res, rej) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => { const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), cv = document.createElement('canvas');
      cv.width = Math.round(im.naturalWidth * k); cv.height = Math.round(im.naturalHeight * k); cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url); res(cv.toDataURL(file.type === 'image/png' && max >= 2000 ? 'image/png' : 'image/jpeg', q)); };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('unreadable')); }; im.src = url; });
})();
