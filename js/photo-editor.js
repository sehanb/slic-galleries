/* SLIC General — shared client-side photo optimisation + editor (Admin Upload Media, Employee Uploads, Open Competition page).
   Everything runs in this browser on the main thread with the Canvas 2D API: no workers, WebGL, libraries or servers.

   Two separate operations:
   1. OPTIMISATION (once, on selection): the photograph is decoded once (browsers apply the camera orientation), its web working
      size is fixed — at most 2560 px on the long edge, never upscaled, never cropped — and a sharp 1024 px card preview is made.
      The working size never changes afterwards: Auto Enhance, presets, sliders and Before / After all use exactly these pixels.
   2. ENHANCEMENT (colour only): exposure, brightness, contrast, highlights, shadows, vibrance, saturation and warmth, calculated
      per photograph from a 128 px analysis copy (used for the numbers only, never displayed or exported) and applied to the
      untouched working pixels every time — never to an already adjusted or compressed image.
   Export: one high-quality resize of the original to the working size, the accepted adjustments, then a single JPEG encode (92 %).
   PNG / WebP with real transparency stays PNG. An unchanged photograph that needs no resizing is uploaded as the original file.
   When the record forbids editing (art / photography rules) the original file is uploaded untouched.

     PE.settings(r) · PE.prepare(f, auto) · PE.enhanceAll(list, o) · PE.restore(f) · PE.isEdited(f) · PE.isAuto(f)
     PE.open(f, cfg, list) · PE.exportFile(f, cfg) · PE.release(f) · PE.toolbar(...) · PE.cardBits(f, cfg) · PE.cardSrc(f)
     PE.viewSrc(f) — a large preview URL for the full-screen viewer (the sharp preview, or the edited version at screen size)
   Edit settings are temporary page state (f.pe); nothing is kept in browser storage, JSON or the database. */
(function () {
  const MAX_EDGE = 2560, QUALITY = 0.92, CARD = 1024, ANALYSE = 128;
  const KEYS = ['brightness', 'contrast', 'vibrance', 'saturation', 'highlights', 'shadows', 'warmth'];
  const LABEL = { auto: 'Auto', brightness: 'Brightness', contrast: 'Contrast', vibrance: 'Vibrance', saturation: 'Saturation', highlights: 'Highlights', shadows: 'Shadows', warmth: 'Warmth' };
  const PRESETS = [['original', 'Original'], ['auto', 'Auto'], ['natural', 'Natural'], ['vibrant', 'Vibrant'], ['bright', 'Bright']];
  const OFFSET = { vibrant: { vibrance: 22, saturation: 8, contrast: 8 }, bright: { exposure: 10, brightness: 8, shadows: 16, highlights: -6 } };
  const ALL = ['exposure', ...KEYS], zero = () => Object.fromEntries(ALL.map(k => [k, 0]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const tick = () => new Promise(r => setTimeout(r, 0));
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ---------- rules per event / competition (submission_settings_json) ---------- */
  const settings = r => { const s = (r && r.uploads && r.uploads.enhance) || {};
    const art = r && r.kind === 'competition' && (/^(art|photography)$/i.test(r.category || '') || r.presentation === 'artwork');
    const d = !r || r.kind === 'event' ? { enabled: true, auto: true, manual: true } : art ? { enabled: false, auto: false, manual: false } : { enabled: true, auto: false, manual: true };
    const o = { ...d, ...s }; if (!o.enabled) { o.auto = false; o.manual = false; } return o; };

  /* ---------- decoding and high-quality resizing ---------- */
  const load = file => new Promise((res, rej) => { const u = URL.createObjectURL(file), im = new Image(); im.decoding = 'async';
    im.onload = () => res({ im, url: u }); im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('This browser cannot read this image format.')); }; im.src = u; });
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  const free = c => { if (c && c.getContext) { c.width = 0; c.height = 0; } };
  /* halve in steps while the reduction is large (keeps detail, avoids aliasing), then one final high-quality draw */
  function resample(src, W, H) {
    let cur = src, cw = src.naturalWidth || src.width, ch = src.naturalHeight || src.height; const tmp = [];
    while (cw / 2 >= W * 1.05 && ch / 2 >= H * 1.05) { const c = canvas(cw / 2, ch / 2), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(cur, 0, 0, c.width, c.height); tmp.push(c); cur = c; cw = c.width; ch = c.height; }
    const out = canvas(W, H), x = out.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(cur, 0, 0, W, H); tmp.forEach(free); return out; }
  const fitSize = (w, h, max) => { const k = Math.min(1, max / Math.max(w, h)); return [Math.round(w * k), Math.round(h * k)]; };

  /* ---------- analysis → per-photograph automatic values ---------- */
  function analyse(im) {
    const [w, h] = fitSize(im.naturalWidth || im.width, im.naturalHeight || im.height, ANALYSE), c = resample(im, w, h), d = c.getContext('2d').getImageData(0, 0, w, h).data, hist = new Uint32Array(256);
    let n = 0, R = 0, B = 0, S = 0, transparent = false;
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 250) transparent = true; if (d[i + 3] < 128) continue;
      const r = d[i], g = d[i + 1], b = d[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      hist[(0.299 * r + 0.587 * g + 0.114 * b) | 0]++; R += r; B += b; S += mx ? (mx - mn) / mx : 0; n++; }
    free(c); if (!n) return { auto: zero(), transparent };
    const pct = p => { let s = 0; for (let i = 0; i < 256; i++) { s += hist[i]; if (s >= n * p) return i / 255; } return 1; };
    let mean = 0; for (let i = 0; i < 256; i++) mean += i * hist[i]; mean /= n * 255;
    const p5 = pct(0.05), p50 = pct(0.5), p95 = pct(0.95), p99 = pct(0.99), sat = S / n, cast = (R - B) / n / 255, r1 = v => Math.round(v);
    return { transparent, auto: {
      exposure: r1(mean < 0.42 ? clamp((0.47 - mean) * 110, 0, 30) : mean > 0.64 ? -clamp((mean - 0.6) * 80, 0, 18) : 0),   // lift dark photographs gently
      brightness: r1(clamp((0.5 - p50) * 50, -8, 14)),
      contrast: r1(clamp((0.78 - (p95 - p5)) * 55 + 8, 4, 24)),
      highlights: r1(p99 > 0.95 ? -clamp((p99 - 0.88) * 220, 0, 32) : 0),                                                     // protect bright areas
      shadows: r1(clamp((0.16 - p5) * 160, 0, 30)),                                                                            // open shadows, keep blacks
      vibrance: r1(clamp((0.45 - sat) * 85 + 12, 8, 40)),                                                                      // muted colours first
      saturation: r1(clamp((0.3 - sat) * 30, 0, 10)),                                                                          // never pushes colourful photographs
      warmth: r1(clamp(-cast * 70 + 2, -12, 12)) } };
  }

  /* ---------- the colour pipeline (values −100…100), identical for preview, cards and export ---------- */
  function total(pe) { const t = zero(), s = (pe.strength ?? 100) / 100;
    if (pe.preset && pe.preset !== 'original') { const k = pe.preset === 'natural' ? 0.6 : 1, o = OFFSET[pe.preset] || {};
      ALL.forEach(key => { t[key] = (pe.auto[key] || 0) * s * k + (o[key] || 0) * s; }); }
    KEYS.forEach(k => { t[k] = clamp(t[k] + (pe.manual[k] || 0), -100, 100); }); t.exposure = clamp(t.exposure, -100, 100); return t; }
  const neutral = t => ALL.every(k => Math.abs(t[k]) < 0.5);
  function luts(t) {
    const R = new Uint8ClampedArray(256), G = new Uint8ClampedArray(256), B = new Uint8ClampedArray(256);
    const gain = Math.pow(2, t.exposure / 100 * 0.8), gam = Math.pow(2, -t.brightness / 100 * 0.55), kc = t.contrast / 100 * 0.6, ks = t.shadows / 100 * 0.9, kh = t.highlights / 100 * 0.9, wm = t.warmth / 100 * 0.07;
    for (let v = 0; v < 256; v++) { let x = Math.min(1, v / 255 * gain);
      x = Math.pow(x, gam);
      x += ks * x * (1 - x) * (1 - x) * 1.6;                                  // shadows: lifts the dark range, black stays black
      x += kh * x * x * (1 - x) * 1.6;                                        // highlights: bright tones down / up, white stays white
      x += kc * (x - 0.5) * 4 * x * (1 - x);                                  // contrast: gentle S-curve
      x = clamp(x, 0, 1) * 255; R[v] = x * (1 + wm); G[v] = x; B[v] = x * (1 - wm); }
    return [R, G, B]; }
  function apply(src, dst, t) {
    const s = src.data, d = dst.data, [LR, LG, LB] = luts(t), sat = t.saturation / 100, vib = t.vibrance / 100, colour = sat || vib;
    for (let i = 0; i < s.length; i += 4) {
      let r = LR[s[i]], g = LG[s[i + 1]], b = LB[s[i + 2]];
      if (colour) { const mx = r > g ? (r > b ? r : b) : (g > b ? g : b), mn = r < g ? (r < b ? r : b) : (g < b ? g : b), cs = mx ? (mx - mn) / mx : 0;
        const skin = r > g && g > b && r - b > 25 && r - b < 150 ? 0.45 : 1;    // keep skin tones natural
        const f = 1 + sat + vib * (1 - cs) * (1 - cs) * skin, l = 0.299 * r + 0.587 * g + 0.114 * b;
        r = l + (r - l) * f; g = l + (g - l) * f; b = l + (b - l) * f; }
      d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = s[i + 3]; } }
  const adjusted = (c, t) => { if (neutral(t)) return c; const x = c.getContext('2d'), id = x.getImageData(0, 0, c.width, c.height); apply(id, id, t); x.putImageData(id, 0, 0); return c; };
  const blobOf = (c, type, q) => new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('Export failed')), type, q));

  /* ---------- per photograph ---------- */
  const fresh = auto => ({ preset: auto ? 'auto' : 'original', strength: 100, manual: zero() });
  async function card(f, im) {                    // sharp 1024 px preview of the current settings (from the original, never from a preview)
    const [w, h] = fitSize(f.pe.W, f.pe.H, CARD), c = adjusted(resample(im, w, h), total(f.pe)), b = await blobOf(c, 'image/jpeg', 0.9); free(c);
    if (f.card) URL.revokeObjectURL(f.card); f.card = URL.createObjectURL(b); if (f.big) { URL.revokeObjectURL(f.big); f.big = null; } }
  async function withImage(f, fn) { let L = null; try { L = await load(f.file); return await fn(L.im); } finally { if (L) URL.revokeObjectURL(L.url); } }
  async function prepare(f, auto) {
    if (f.pe) { if (auto != null) f.pe.preset = auto ? 'auto' : 'original'; return refresh(f); }
    try { await withImage(f, async im => { const w0 = im.naturalWidth, h0 = im.naturalHeight, [W, H] = fitSize(w0, h0, MAX_EDGE), A = analyse(im);
        f.pe = { w0, h0, W, H, auto: A.auto, transparent: A.transparent, ...fresh(auto) }; await card(f, im); }); delete f.peErr; }
    catch (e) { f.peErr = 'This photograph could not be prepared on this device. The original file will be uploaded.'; delete f.pe; }
    return f; }
  const refresh = f => f.pe ? withImage(f, im => card(f, im)).catch(() => { f.peErr = 'Preview could not be updated on this device.'; }).then(() => f) : Promise.resolve(f);
  const isAuto = f => !!(f.pe && f.pe.preset !== 'original');
  const isEdited = f => !!(f.pe && !neutral(total(f.pe)));
  const restore = f => { if (f.pe) Object.assign(f.pe, { preset: 'original', strength: 100, manual: zero() }); return refresh(f); };
  const release = f => { if (!f) return; ['card', 'big'].forEach(k => { if (f[k]) { URL.revokeObjectURL(f[k]); f[k] = null; } }); };
  const cardSrc = f => f.card || f.thumb;
  async function viewSrc(f) { if (!f.pe || !isEdited(f)) return f.card || f.thumb;
    if (!f.big) { const [w, h] = fitSize(f.pe.W, f.pe.H, Math.min(2048, Math.max(screen.width, screen.height, innerWidth, innerHeight) * (devicePixelRatio || 1)));
      await withImage(f, async im => { const c = adjusted(resample(im, w, h), total(f.pe)); f.big = URL.createObjectURL(await blobOf(c, 'image/jpeg', 0.92)); free(c); }); }
    return f.big; }

  /* bulk: one photograph at a time; the preset / strength are synchronised, the automatic values stay individual */
  async function enhanceAll(list, o = {}) { let i = 0;
    for (const f of list) { if (o.cancelled && o.cancelled()) break; i++; o.onProgress && o.onProgress(i, list.length);
      if (!f.pe) await prepare(f, o.auto !== false); else { if (o.auto !== undefined) f.pe.preset = o.auto ? (o.preset || 'auto') : 'original'; if (o.strength) f.pe.strength = o.strength; await refresh(f); }
      await tick(); }
    o.onProgress && o.onProgress(0, 0); }

  /* final file: one resize to the working size and one encode — or the original when nothing needs to change */
  async function exportFile(f, cfg = { enabled: true }) {
    const file = f.file; if (!cfg.enabled || !f.pe) return file;
    const t = total(f.pe), resize = f.pe.W !== f.pe.w0 || f.pe.H !== f.pe.h0;
    if (neutral(t) && !resize) return file;                                  // nothing to change: no re-encoding
    let c = null;
    try { return await withImage(f, async im => { c = adjusted(resample(im, f.pe.W, f.pe.H), t);
        const png = f.pe.transparent && /png|webp/.test(file.type), type = png ? 'image/png' : 'image/jpeg', b = await blobOf(c, type, QUALITY);
        return new File([b], file.name.replace(/\.[a-z0-9]+$/i, '') + (png ? '.png' : '.jpg'), { type, lastModified: Date.now() }); }); }
    catch (e) { f.peErr = 'This photograph could not be processed on this device. The original file was used.'; return file; }
    finally { free(c); } }

  /* ---------- icons ---------- */
  const P = { x: '<path d="M6 6l12 12M18 6 6 18"/>', l: '<path d="m15 5-7 7 7 7"/>', r: '<path d="m9 5 7 7-7 7"/>',
    wand: '<path d="m4 20 11-11"/><path d="m14 4 1.5 2.5L18 8l-2.5 1.5L14 12l-1.5-2.5L10 8l2.5-1.5z"/>',
    spark: '<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>', sync: '<path d="M4 12a8 8 0 0 1 14-5l2 2"/><path d="M20 4v5h-5"/><path d="M20 12a8 8 0 0 1-14 5l-2-2"/><path d="M4 20v-5h5"/>',
    check: '<path d="m5 12 5 5 9-10"/>', split: '<path d="M12 3v18"/><rect x="3" y="5" width="18" height="14" rx="2"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    contrast: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>',
    high: '<path d="M12 3v3M5.6 5.6l2.1 2.1M18.4 5.6l-2.1 2.1M3 14h3M18 14h3"/><path d="M7 18a5 5 0 0 1 10 0"/><path d="M3 21h18"/>',
    shadow: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
    vib: '<path d="M12 3c3 4 6 6.5 6 10a6 6 0 0 1-12 0c0-3.5 3-6 6-10z"/><path d="M9 14a3 3 0 0 0 3 3"/>',
    sat: '<circle cx="8.5" cy="9" r="4.5"/><circle cx="15.5" cy="9" r="4.5"/><circle cx="12" cy="15" r="4.5"/>',
    temp: '<path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z"/><path d="M12 9v7"/>',
    light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    colour: '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.8 1.6-1.6 0-1.2-1-1.4-1-2.6 0-.9.7-1.6 1.6-1.6H17a4 4 0 0 0 4-4c0-4.4-4-8.2-9-8.2z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10.5" cy="7" r="1.2"/><circle cx="15" cy="7.5" r="1.2"/>' };
  const svg = (n, s = 18) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>`;

  /* the controls: group, icon, colour (slider track / icon), tooltip */
  const CTL = {
    brightness: ['light', 'sun', 'Lightens or darkens the mid-tones'], contrast: ['light', 'contrast', 'Difference between light and dark areas'],
    highlights: ['light', 'high', 'Recovers or brightens the brightest areas'], shadows: ['light', 'shadow', 'Opens up or deepens the darkest areas'],
    vibrance: ['colour', 'vib', 'Boosts muted colours, protects skin tones'], saturation: ['colour', 'sat', 'Intensity of every colour'], warmth: ['colour', 'temp', 'Cooler (blue) or warmer (orange)'] };
  const GROUPS = [['auto', 'Auto', 'spark'], ['light', 'Light', 'light'], ['colour', 'Colour', 'colour']];
  const badge = f => !f.peErr && isEdited(f) ? `<span class="pe-tag">${svg('spark', 11)}Enhanced</span>` : '';

  /* ---------- the full-screen editor ---------- */
  async function open(f0, cfg = { enabled: true, manual: true }, list0) {
    const list = (list0 && list0.length ? list0 : [f0]).filter(f => f.file);
    if (!f0.pe) await prepare(f0, cfg.auto);
    if (!f0.pe) { alert(f0.peErr || 'This photograph cannot be edited on this device.'); return false; }
    let idx = Math.max(0, list.indexOf(f0)), before = false, group = matchMedia('(max-width:760px), (max-height:720px)').matches ? 'auto' : 'light', raf = 0, busy = '', done;
    const act = { light: 'brightness', colour: 'vibrance' };                // the one slider shown per group on phones
    const drafts = new Map();
    const draft = f => { if (!drafts.has(f)) drafts.set(f, JSON.parse(JSON.stringify(f.pe))); return drafts.get(f); };
    let WK = { src: null, out: null };                                       // working pixels of the photograph on screen (only one at a time)
    const bg = document.createElement('div'); bg.className = 'pe-bg'; bg.setAttribute('role', 'dialog'); bg.setAttribute('aria-modal', 'true'); bg.setAttribute('aria-label', 'Photo editor');
    const multi = list.length > 1;
    const row = k => { const [, ic, tip] = CTL[k]; return `<div class="pe-ctl c-${k}" data-ctl="${k}"><span class="pe-ci" title="${tip}">${svg(ic, 16)}</span><b>${LABEL[k]}</b><output data-o="${k}"></output>
        <button type="button" class="pe-rz" data-rz="${k}" aria-label="Reset ${LABEL[k]}" title="Reset ${LABEL[k]}">${svg('undo', 13)}</button><input type="range" min="-100" max="100" step="1" data-k="${k}" aria-label="${LABEL[k]}" title="${tip}"></div>`; };
    bg.innerHTML = `<div class="pe">
      <header class="pe-top"><button type="button" class="pe-ib" data-close aria-label="Close editor">${svg('x', 20)}</button><b class="pe-count" aria-live="polite"></b>
        <div class="pe-top-c"><button type="button" class="pe-tb" data-ba aria-pressed="false">${svg('split', 16)}<span>Before / After</span></button></div>
        <span class="pe-nav pe-dsk">${multi ? `<button type="button" class="pe-ib" data-go="-1" aria-label="Previous photograph">${svg('l', 20)}</button><button type="button" class="pe-ib" data-go="1" aria-label="Next photograph">${svg('r', 20)}</button>` : ''}</span></header>
      <div class="pe-main"><div class="pe-stage"><canvas class="pe-cv" aria-label="Photograph preview"></canvas><span class="pe-ba-tag" hidden>Before</span><span class="pe-busy" hidden></span></div>
        <aside class="pe-panel">
          <div class="pe-hero"><button type="button" class="pe-auto" data-autoe>${svg('wand', 17)}<span>Auto Enhance</span></button><button type="button" class="pe-orig" data-orig>${svg('undo', 16)}<span>Restore Original</span></button></div>
          <div class="pe-presets" role="radiogroup" aria-label="Enhancement preset">${PRESETS.map(([k, l]) => `<button type="button" role="radio" data-preset="${k}">${l}</button>`).join('')}</div>
          <div class="pe-cats" role="tablist" aria-label="Adjustments">${GROUPS.map(([k, l, ic]) => `<button type="button" role="tab" class="g-${k}" data-group="${k}">${svg(ic, 16)}${l}</button>`).join('')}</div>
          <div class="pe-groups">
            <section class="pe-g g-light" data-g="light"><h4>${svg('light', 13)}Light</h4><div class="pe-msel" role="tablist">${['brightness', 'contrast', 'highlights', 'shadows'].map(k => `<button type="button" class="c-${k}" data-pick="${k}">${svg(CTL[k][1], 15)}<span>${LABEL[k]}</span><em data-v="${k}"></em></button>`).join('')}</div>${['brightness', 'contrast', 'highlights', 'shadows'].map(row).join('')}</section>
            <section class="pe-g g-colour" data-g="colour"><h4>${svg('colour', 13)}Colour</h4><div class="pe-msel" role="tablist">${['vibrance', 'saturation', 'warmth'].map(k => `<button type="button" class="c-${k}" data-pick="${k}">${svg(CTL[k][1], 15)}<span>${LABEL[k]}</span><em data-v="${k}"></em></button>`).join('')}</div>${['vibrance', 'saturation', 'warmth'].map(row).join('')}</section>
            <section class="pe-g g-auto" data-g="auto"><h4>${svg('spark', 13)}Enhancement</h4><div class="pe-ctl c-strength"><span class="pe-ci" title="How strongly the automatic enhancement is applied">${svg('wand', 16)}</span><b>Auto Enhance strength</b><output data-o="strength"></output>
              <button type="button" class="pe-rz" data-rzs aria-label="Reset strength" title="Reset strength">${svg('undo', 13)}</button><input type="range" min="0" max="150" step="1" data-strength aria-label="Auto Enhance strength"></div></section>
          </div>
          <div class="pe-acts"><button type="button" class="pe-b apply" data-apply>${svg('check', 16)}<span class="pe-dsk">Apply to Current Photo</span><span class="pe-mob">Apply</span></button>
            ${multi ? `<button type="button" class="pe-b sync" data-sync>${svg('sync', 16)}<span class="pe-dsk">Sync to All Photos</span><span class="pe-mob">Sync All</span></button>` : ''}
            <button type="button" class="pe-b pri pe-mob" data-save>${svg('check', 16)}Done</button></div>
        </aside></div>
      <footer class="pe-foot${multi ? '' : ' solo'}">${multi ? '<div class="pe-film" role="listbox" aria-label="Selected photographs"></div>' : '<span></span>'}<button type="button" class="pe-b pri pe-dsk" data-save>${svg('check', 16)}Save Changes</button></footer></div>`;
    const $ = s => bg.querySelector(s), cv = $('.pe-cv'), ctx = cv.getContext('2d');
    const cur = () => list[idx];
    const setBusy = t => { busy = t; const b = $('.pe-busy'); b.hidden = !t; b.textContent = t; };
    const paint = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { if (!WK.src) return;
      if (before) ctx.putImageData(WK.src, 0, 0); else { apply(WK.src, WK.out, total(draft(cur()))); ctx.putImageData(WK.out, 0, 0); } }); };
    const fmt = v => (v > 0 ? '+' : '') + v;
    const effective = x => drafts.get(x) || x.pe;
    const syncUi = () => { const f = cur(), d = f.pe ? draft(f) : fresh(false), t = list.length;
      $('.pe-count').textContent = t > 1 ? `${idx + 1} of ${t}` : 'Edit photograph';
      $('[data-autoe]').classList.toggle('on', d.preset !== 'original'); $('[data-autoe]').setAttribute('aria-pressed', d.preset !== 'original');
      bg.querySelectorAll('[data-preset]').forEach(b => { const on = d.preset === b.dataset.preset; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
      $('[data-strength]').value = d.strength; $('[data-o=strength]').textContent = d.strength + '%'; $('[data-strength]').disabled = d.preset === 'original';
      $('.c-strength').classList.toggle('off', d.preset === 'original');
      KEYS.forEach(k => { $(`[data-k=${k}]`).value = d.manual[k]; $(`[data-o=${k}]`).textContent = fmt(d.manual[k]); $(`[data-v=${k}]`).textContent = fmt(d.manual[k]);
        $(`[data-ctl=${k}]`).classList.toggle('set', !!d.manual[k]); });
      bg.querySelectorAll('[data-group]').forEach(b => { const on = b.dataset.group === group; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
      bg.querySelectorAll('.pe-g').forEach(s => s.classList.toggle('on', s.dataset.g === group));
      bg.querySelectorAll('[data-pick]').forEach(b => b.classList.toggle('on', act[CTL[b.dataset.pick][0]] === b.dataset.pick));
      bg.querySelectorAll('[data-ctl]').forEach(r => r.classList.toggle('act', act[CTL[r.dataset.ctl][0]] === r.dataset.ctl));
      bg.querySelectorAll('[data-go]').forEach(b => { b.disabled = idx + +b.dataset.go < 0 || idx + +b.dataset.go >= t; });
      const film = $('.pe-film'); if (film) { film.innerHTML = list.map((x, i) => `<button type="button" role="option" aria-selected="${i === idx}" class="${i === idx ? 'on' : ''}" data-film="${i}" aria-label="Photograph ${i + 1}"><img src="${esc(cardSrc(x))}" alt="">${x.pe && !neutral(total(effective(x))) ? `<span class="pe-tag">${svg('spark', 9)}</span>` : ''}</button>`).join('');
        const on = film.querySelector('.on'); if (on) film.scrollLeft = on.offsetLeft - film.clientWidth / 2 + on.clientWidth / 2; } };
    /* the working pixels of the current photograph: the original, resized once to its working size */
    const show = async () => { const f = cur(); WK = { src: null, out: null }; setBusy('Loading photograph…');
      try { if (!f.pe) await prepare(f, cfg.auto); if (!f.pe) throw new Error('x');
        await withImage(f, async im => { const c = resample(im, f.pe.W, f.pe.H); cv.width = f.pe.W; cv.height = f.pe.H;          // canvas pixels = working size, never the CSS size
          WK = { src: c.getContext('2d').getImageData(0, 0, f.pe.W, f.pe.H), out: ctx.createImageData(f.pe.W, f.pe.H) }; free(c); });
        setBusy(''); syncUi(); paint(); }
      catch (e) { setBusy(f.peErr || 'This photograph cannot be edited on this device. The original will be uploaded.'); syncUi(); } };
    const changed = f => drafts.has(f) && f.pe && JSON.stringify(drafts.get(f)) !== JSON.stringify(f.pe);
    const commit = async f => { if (!changed(f)) { drafts.delete(f); return; } Object.assign(f.pe, drafts.get(f)); drafts.delete(f); await refresh(f); };
    const close = async save => {
      if (save) { setBusy('Saving changes…'); for (const f of [...drafts.keys()]) await commit(f); }
      else if (list.some(changed) && !confirm('Discard the changes you have not applied?')) return;
      cancelAnimationFrame(raf); WK = { src: null, out: null }; free(cv); bg.remove(); removeEventListener('keydown', key); document.body.classList.remove('pe-open'); done(!!save); };
    const setBa = () => { const b = $('[data-ba]'); b.setAttribute('aria-pressed', before); b.classList.toggle('on', before); $('.pe-ba-tag').hidden = !before; };
    const go = n => { const j = idx + n; if (j < 0 || j >= list.length || busy) return; idx = j; before = false; setBa(); show(); };
    const key = e => { if (e.target.matches && e.target.matches('input[type=range]')) return;
      if (e.key === 'Escape') close(false); else if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1); };
    bg.addEventListener('input', e => { const t = e.target; if (!cur().pe) return; const d = draft(cur());
      if (t.dataset.k) { const k = t.dataset.k; d.manual[k] = +t.value; $(`[data-o=${k}]`).textContent = fmt(+t.value); $(`[data-v=${k}]`).textContent = fmt(+t.value); $(`[data-ctl=${k}]`).classList.toggle('set', !!+t.value); }
      else if ('strength' in t.dataset) { d.strength = +t.value; $('[data-o=strength]').textContent = t.value + '%'; } else return;
      if (before) { before = false; setBa(); } paint(); });
    bg.addEventListener('click', async e => { const b = e.target.closest('button'); if (!b || (busy && !('close' in b.dataset))) return; const k = b.dataset, f = cur();
      if ('close' in k) return close(false);
      if ('save' in k) return close(true);
      if (k.go) return go(+k.go);
      if (k.film) { if (+k.film === idx) return; idx = +k.film; before = false; setBa(); return show(); }
      if (k.group) { group = k.group; return syncUi(); }
      if (k.pick) { act[CTL[k.pick][0]] = k.pick; return syncUi(); }
      if ('ba' in k) { before = !before; setBa(); return paint(); }
      if (!f.pe) return; const d = draft(f);
      if ('orig' in k) Object.assign(d, { preset: 'original', strength: 100, manual: zero() });     // the working size is kept
      else if ('autoe' in k) { d.preset = 'auto'; d.strength = 100; }
      else if (k.preset) d.preset = k.preset;
      else if (k.rz) d.manual[k.rz] = 0;
      else if ('rzs' in k) d.strength = 100;
      else if ('apply' in k) { setBusy('Applying…'); await commit(f); setBusy(''); syncUi(); return; }
      else if ('sync' in k) { const others = list.filter(x => x !== f && x.pe);
        if (others.some(x => KEYS.some(q => effective(x).manual[q])) && !confirm('Some other photographs already have their own adjustments. Replace them with these settings?')) return;
        if (drafts.has(f)) { Object.assign(f.pe, drafts.get(f)); drafts.delete(f); }
        let i = 0; for (const x of [f, ...others]) { setBusy(`Updating photographs… ${++i} of ${others.length + 1}`); drafts.delete(x);
          if (x !== f) Object.assign(x.pe, { preset: f.pe.preset, strength: f.pe.strength, manual: { ...f.pe.manual } });   // colour settings only; automatic values stay per photograph
          await refresh(x); await tick(); }
        setBusy(''); syncUi(); return; }
      else return;
      if (before) { before = false; setBa(); } syncUi(); paint(); });
    let x0 = null;                                                          // swipe between photographs on touch screens
    $('.pe-stage').addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') x0 = e.clientX; });
    $('.pe-stage').addEventListener('pointerup', e => { if (x0 == null) return; const dx = e.clientX - x0; x0 = null; if (Math.abs(dx) > 60) go(dx < 0 ? 1 : -1); });
    return new Promise(res => { done = res; addEventListener('keydown', key); document.body.appendChild(bg); document.body.classList.add('pe-open'); syncUi(); show(); $('[data-close]').focus(); });
  }

  /* ---------- bulk toolbar, card controls and badge shared by every upload screen ---------- */
  /* the one workspace toolbar: o.lead = Add Photos / Take Photo buttons (always first), then — where enhancement is allowed and
     photographs are selected — Auto Enhance All, Restore All Originals, the selection count, Select All and Remove Selected */
  const toolbar = (files, cfg, busy, o = {}) => { if (typeof o === 'string') o = { extra: o };
    const enh = cfg.enabled && files.length, lead = o.lead || '';
    if (!enh && !lead && !busy) return '';
    const sel = files.filter(f => f.peSel).length, all = sel && sel === files.length;
    return `<div class="pe-bar${busy ? ' busy' : ''}" role="toolbar" aria-label="Photographs">${busy ? `<span class="pe-prog" role="status">${svg('wand', 15)}${busy[2] || 'Enhancing photographs'}… ${busy[0]} of ${busy[1]}</span><button type="button" class="pe-chip" data-pe="cancel">Cancel</button>`
      : `${lead}${enh ? `<button type="button" class="pe-auto sm" data-pe="all">${svg('wand', 15)}<span>Auto Enhance All</span></button><button type="button" class="pe-orig sm" data-pe="restore">${svg('undo', 15)}<span>Restore All Originals</span></button>
        <span class="pe-sep"></span>${sel ? `<span class="pe-cnt"><b>${sel}</b> of ${files.length} selected</span>` : ''}
        <button type="button" class="pe-chip" data-pe="select" aria-pressed="${!!all}">${svg('check', 14)}${all ? 'Clear selection' : 'Select All'}</button>${sel ? `<button type="button" class="pe-chip danger" data-pe="remove">${svg('x', 13)}Remove Selected (${sel})</button>` : ''}` : '<span class="pe-sep"></span>'}${o.extra || ''}`}</div>`; };
  /* the selection box (top-left); the thumbnail itself opens the editor; the Enhanced badge goes inside the thumbnail (PE.badge) */
  const cardBits = (f, cfg) => !cfg.enabled ? '' : `<label class="pe-pick" title="Select"><input type="checkbox" data-pesel="${f.id}"${f.peSel ? ' checked' : ''} aria-label="Select ${esc(f.name)}"></label>
      ${f.peErr ? `<span class="pe-warn" title="${esc(f.peErr)}">Original used</span>` : ''}`;
  /* Restore All asks first when photographs carry their own slider adjustments */
  const confirmRestore = list => !list.some(f => f.pe && KEYS.some(k => f.pe.manual[k])) || confirm('Some photographs have your own adjustments. Restore all photographs to their original appearance?');
  const dimNote = f => f.pe && f.pe.W !== f.pe.w0 ? `web ${f.pe.W}×${f.pe.H}` : '';

  /* ---------- the photograph card shared by every upload screen ----------
     o: { cfg, locked (busy / enhancing), open (aria verb), removable, status: { text, tone }, progress (0–100 or null),
          caption: { value, show } , note: { text, bad }, actions (html), flat (details only, no photo) } */
  const photoCard = (f, o = {}) => { const cfg = o.cfg || { enabled: false }, ready = f.state === 'ready', sel = !!f.peSel && ready;
    const cap = o.caption && o.caption.show;
    return `<figure class="pc s-${f.state}${sel ? ' sel' : ''}${o.flat ? ' flat' : ''}" data-id="${f.id}">
      ${o.flat ? '' : `<div class="pc-ph"><button type="button" class="pc-im" data-open="${f.id}" aria-label="${o.open || 'Open'} ${esc(f.name)}"${f.thumb ? '' : ' disabled'}>${f.thumb ? `<img src="${esc(cardSrc(f))}" alt="" loading="lazy" decoding="async">${badge(f)}` : `<span class="pc-ph0">${svg('wand', 22)}</span>`}</button>
        ${cfg.enabled && ready && !o.locked ? `<label class="pc-sel" title="Select"><input type="checkbox" data-pesel="${f.id}"${sel ? ' checked' : ''} aria-label="Select ${esc(f.name)}"><i>${svg('check', 12)}</i></label>` : ''}
        ${o.removable ? `<button type="button" class="pc-x" data-rm="${f.id}" aria-label="Remove ${esc(f.name)}" title="Remove">${svg('x', 13)}</button>` : ''}
        ${o.status ? `<span class="pc-st t-${o.status.tone || 'mute'}">${esc(o.status.text)}</span>` : ''}
        ${f.peErr ? `<span class="pc-st t-warn pc-st2" title="${esc(f.peErr)}">Original used</span>` : ''}
        ${o.progress != null ? `<span class="pc-prog"><i style="width:${o.progress}%"></i></span>` : ''}</div>`}
      <figcaption class="pc-body">${cap ? `<label class="pc-cap"><span class="pc-cap-h"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg>Caption<em>Optional</em></span>
          <input data-capid="${f.id}" value="${esc(o.caption.value || '')}" placeholder="Add a caption..." maxlength="200" aria-label="Caption for ${esc(f.name)}"></label>`
        : `<b class="pc-name" title="${esc(f.name)}">${esc(f.name)}</b>`}
        ${o.note && o.note.text ? `<small class="pc-note${o.note.bad ? ' bad' : ''}">${esc(o.note.text)}</small>` : ''}
        ${o.actions ? `<span class="pc-acts">${o.actions}</span>` : ''}</figcaption></figure>`; };

  window.PE = { card: photoCard, settings, prepare, enhanceAll, restore, isEdited, isAuto, open, exportFile, release, toolbar, cardBits, badge, confirmRestore, cardSrc, viewSrc, dimNote, icon: (n, s) => svg(n, s), MAX_EDGE,
    _test: { total, apply, analyse, fitSize } };
})();
