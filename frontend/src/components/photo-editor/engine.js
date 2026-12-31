/* SLIC General — shared client-side photo optimisation + enhancement engine (ported unchanged from js/photo-editor.js).
   Everything runs in this browser on the main thread with the Canvas 2D API: no workers, WebGL, libraries or servers.

   Two separate operations:
   1. OPTIMISATION (once, on selection): the photograph is decoded once (browsers apply the camera orientation), its web working
      size is fixed — at most 2560 px on the long edge, never upscaled, never cropped — and a sharp 1024 px card preview is made.
      The working size never changes afterwards: Auto Enhance, presets, sliders and Before / After all use exactly these pixels.
   2. ENHANCEMENT (colour only): exposure, brightness, contrast, highlights, shadows, vibrance, saturation and warmth, calculated
      per photograph from a 128 px analysis copy (used for the numbers only, never displayed or exported) and applied to the
      untouched working pixels every time — never to an already adjusted or compressed image.
   Export (policy.js): one high-quality resize of the original (at most IMAGE.maxEdge), the accepted adjustments — none when the
   record forbids editing — then a JPEG encode with adaptive quality (0.85 → 0.64) to reach the target size; only if still too
   large are the dimensions reduced. ALWAYS a new JPEG: the original file (and its EXIF / GPS) is never uploaded. Transparent
   areas become white.
   A photograph item is a plain object { id, file, name, thumb, card, big, pe, peErr, peSel, state } kept by the upload screen;
   the functions below mutate it (as the static version did) and the screen re-renders afterwards.
   Edit settings are temporary page state (f.pe); nothing is kept in browser storage, JSON or the database. */
import { purposeOf } from './policy.js';
import { IMAGE, kb } from './policy.js';
export const MAX_EDGE = IMAGE.maxEdge, CARD = 1024, ANALYSE = 128;
export const KEYS = ['brightness', 'contrast', 'vibrance', 'saturation', 'highlights', 'shadows', 'warmth'];
export const LABEL = { auto: 'Auto', brightness: 'Brightness', contrast: 'Contrast', vibrance: 'Vibrance', saturation: 'Saturation', highlights: 'Highlights', shadows: 'Shadows', warmth: 'Warmth' };
export const PRESETS = [['original', 'Original'], ['auto', 'Auto'], ['natural', 'Natural'], ['vibrant', 'Vibrant'], ['bright', 'Bright']];
const OFFSET = { vibrant: { vibrance: 22, saturation: 8, contrast: 8 }, bright: { exposure: 10, brightness: 8, shadows: 16, highlights: -6 } };
export const ALL = ['exposure', ...KEYS], zero = () => Object.fromEntries(ALL.map(k => [k, 0]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const tick = () => new Promise(r => setTimeout(r, 0));


/* ---------- rules per event / competition (submission_settings_json) ---------- */
export const settings = r => { const s = (r && r.uploads && r.uploads.enhance) || {};
  const art = r && r.kind === 'competition' && (/^(art|photography)$/i.test(r.category || '') || r.presentation === 'artwork');
  const d = !r || r.kind === 'event' ? { enabled: true, auto: true, manual: true } : art ? { enabled: false, auto: false, manual: false } : { enabled: true, auto: false, manual: true };
  const o = { ...d, ...s }; if (!o.enabled) { o.auto = false; o.manual = false; } return o; };

/* ---------- decoding and high-quality resizing ---------- */
const load = file => new Promise((res, rej) => { const u = URL.createObjectURL(file), im = new Image(); im.decoding = 'async';
  im.onload = () => res({ im, url: u }); im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('This browser cannot read this image format.')); }; im.src = u; });
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
export const free = c => { if (c && c.getContext) { c.width = 0; c.height = 0; } };
/* halve in steps while the reduction is large (keeps detail, avoids aliasing), then one final high-quality draw */
export function resample(src, W, H) {
  let cur = src, cw = src.naturalWidth || src.width, ch = src.naturalHeight || src.height; const tmp = [];
  while (cw / 2 >= W * 1.05 && ch / 2 >= H * 1.05) { const c = canvas(cw / 2, ch / 2), x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(cur, 0, 0, c.width, c.height); tmp.push(c); cur = c; cw = c.width; ch = c.height; }
  const out = canvas(W, H), x = out.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(cur, 0, 0, W, H); tmp.forEach(free); return out; }
export const fitSize = (w, h, max) => { const k = Math.min(1, max / Math.max(w, h)); return [Math.round(w * k), Math.round(h * k)]; };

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
export function total(pe) { const t = zero(), s = (pe.strength ?? 100) / 100;
  if (pe.preset && pe.preset !== 'original') { const k = pe.preset === 'natural' ? 0.6 : 1, o = OFFSET[pe.preset] || {};
    ALL.forEach(key => { t[key] = (pe.auto[key] || 0) * s * k + (o[key] || 0) * s; }); }
  KEYS.forEach(k => { t[k] = clamp(t[k] + (pe.manual[k] || 0), -100, 100); }); t.exposure = clamp(t.exposure, -100, 100); return t; }
export const neutral = t => ALL.every(k => Math.abs(t[k]) < 0.5);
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
export function apply(src, dst, t) {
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

/* ---------- geometry: rotation + a simple fixed-ratio crop (non-destructive) ----------
   pe.geo = { rot: 0|90|180|270 (clockwise), ratio: 'original' | '4:3' | '3:4', zoom ≥ 1, cx, cy (crop centre, 0…1 of the rotated
   working image), manual (the person moved / zoomed it) }. Nothing is cut until a preview card, the viewer image or the final
   file is rendered — always from the original file, so the crop can be changed any number of times without losing quality. */
export const MIN_SIDE = 600, MAX_ZOOM = 4;
export const RATIOS = [['original', 'Original'], ['4:3', '4:3 Landscape'], ['3:4', '3:4 Portrait']];
/* "Auto Crop" preference for this browser-tab session (sessionStorage: survives a reload, gone when the tab closes) */
export const session = { get autoCrop() { try { return sessionStorage.getItem('slic.pe.autoCrop') === '1'; } catch { return false; } },
  set autoCrop(v) { try { sessionStorage.setItem('slic.pe.autoCrop', v ? '1' : '0'); } catch { /* storage unavailable */ } } };
export const geoIdentity = () => ({ rot: 0, ratio: 'original', zoom: 1, cx: 0.5, cy: 0.5, manual: false });
export const plainGeo = g => !g || (!g.rot && g.ratio === 'original');
export const rotDims = pe => (pe.geo?.rot || 0) % 180 ? [pe.H, pe.W] : [pe.W, pe.H];
const RV = { '4:3': 4 / 3, '3:4': 3 / 4 };
/** the crop rectangle in rotated working-pixel coordinates */
export function cropBox(pe) { const g = pe.geo || geoIdentity(), [Rw, Rh] = rotDims(pe), r = RV[g.ratio];
  let bw = Rw, bh = Rh; if (r) { if (Rw / Rh > r) { bh = Rh; bw = Rh * r; } else { bw = Rw; bh = Rw / r; } }
  const w = bw / (g.zoom || 1), h = bh / (g.zoom || 1), x = clamp(g.cx * Rw - w / 2, 0, Rw - w), y = clamp(g.cy * Rh - h / 2, 0, Rh - h);
  return { x, y, w, h, Rw, Rh }; }
/** the most zoom that still leaves at least MIN_SIDE original pixels on the short side (never below 100 %) */
export function zoomMax(pe) { const g = { ...(pe.geo || geoIdentity()), zoom: 1 }, b = cropBox({ ...pe, geo: g }), k = pe.w0 / pe.W;
  return clamp(Math.min(b.w, b.h) * k / MIN_SIDE, 1, MAX_ZOOM); }
/** automatic suggestion from the (rotated) orientation: landscape → 4:3, portrait → 3:4, square → 4:3; largest centred frame */
export const suggestGeo = (pe, rot = pe.geo?.rot || 0) => { const [Rw, Rh] = rot % 180 ? [pe.H, pe.W] : [pe.W, pe.H];
  return { rot, ratio: Rh > Rw ? '3:4' : '4:3', zoom: 1, cx: 0.5, cy: 0.5, manual: false }; };
/* rotated rectangle → the same area in the unrotated source (90° steps; rot is clockwise) */
function unrotate(b, rot, w, h) { const { x, y, w: bw, h: bh } = b;
  return rot === 90 ? { x: y, y: h - x - bw, w: bh, h: bw } : rot === 180 ? { x: w - x - bw, y: h - y - bh, w: bw, h: bh } : rot === 270 ? { x: w - y - bh, y: x, w: bh, h: bw } : { x, y, w: bw, h: bh }; }
/** the photograph with its geometry (and colour) at most maxEdge px, rendered from the original image: the crop area is taken at
    full resolution, resized once with the high-quality resampler, then rotated without any further scaling */
export function render(im, pe, maxEdge, colour = true) {
  const g = pe.geo || geoIdentity(), b = cropBox(pe), k = pe.w0 / pe.W;
  const src = unrotate({ x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k }, g.rot || 0, pe.w0, pe.h0);
  const sx = Math.max(0, Math.round(src.x)), sy = Math.max(0, Math.round(src.y)), sw = Math.min(pe.w0 - sx, Math.round(src.w)), sh = Math.min(pe.h0 - sy, Math.round(src.h));
  const [tw, th] = fitSize(g.rot % 180 ? sh : sw, g.rot % 180 ? sw : sh, maxEdge), [uw, uh] = g.rot % 180 ? [th, tw] : [tw, th];
  let part = null, cut;
  if (sx === 0 && sy === 0 && sw === pe.w0 && sh === pe.h0) cut = resample(im, uw, uh);
  else { part = canvas(sw, sh); const x = part.getContext('2d'); x.drawImage(im, sx, sy, sw, sh, 0, 0, sw, sh); cut = resample(part, uw, uh); free(part); }
  if (g.rot) { const o = canvas(tw, th), x = o.getContext('2d'); x.translate(tw / 2, th / 2); x.rotate(g.rot * Math.PI / 180); x.drawImage(cut, -uw / 2, -uh / 2); free(cut); cut = o; }
  return colour ? adjusted(cut, total(pe)) : cut; }

/* ---------- per photograph ---------- */
export const fresh = auto => ({ preset: auto ? 'auto' : 'original', strength: 100, manual: zero() });
async function card(f, im) {                    // sharp 1024 px preview of the current settings (from the original, never from a preview)
  const c = render(im, f.pe, CARD), b = await blobOf(c, 'image/jpeg', 0.9); free(c);
  if (f.card) URL.revokeObjectURL(f.card); f.card = URL.createObjectURL(b); if (f.big) { URL.revokeObjectURL(f.big); f.big = null; } }
export async function withImage(f, fn) { let L = null; try { L = await load(f.file); return await fn(L.im); } finally { if (L) URL.revokeObjectURL(L.url); } }
export async function prepare(f, auto) {
  if (f.pe) { if (auto != null) f.pe.preset = auto ? 'auto' : 'original'; return refresh(f); }
  try { await withImage(f, async im => { const w0 = im.naturalWidth, h0 = im.naturalHeight, [W, H] = fitSize(w0, h0, MAX_EDGE), A = analyse(im);
      f.pe = { w0, h0, W, H, auto: A.auto, transparent: A.transparent, ...fresh(auto), geo: geoIdentity() };
      if (session.autoCrop) f.pe.geo = suggestGeo(f.pe, 0);                    // suggestion only: reviewable, changeable, removable
      await card(f, im); }); delete f.peErr; }
  catch (e) { f.peErr = 'This photograph could not be prepared on this device. The original file will be uploaded.'; delete f.pe; }
  return f; }
export const refresh = f => f.pe ? withImage(f, im => card(f, im)).catch(() => { f.peErr = 'Preview could not be updated on this device.'; }).then(() => f) : Promise.resolve(f);
export const isAuto = f => !!(f.pe && f.pe.preset !== 'original');
export const isEdited = f => !!(f.pe && (!neutral(total(f.pe)) || !plainGeo(f.pe.geo)));
export const isCropped = f => !!(f.pe && !plainGeo(f.pe.geo));
export const restore = f => { if (f.pe) Object.assign(f.pe, { preset: 'original', strength: 100, manual: zero(), geo: geoIdentity() }); return refresh(f); };
export const release = f => { if (!f) return; ['card', 'big'].forEach(k => { if (f[k]) { URL.revokeObjectURL(f[k]); f[k] = null; } }); };
export const cardSrc = f => f.card || f.thumb;
export async function viewSrc(f) { if (!f.pe || !isEdited(f)) return f.card || f.thumb;
  if (!f.big) { const edge = Math.min(2048, Math.max(screen.width, screen.height, innerWidth, innerHeight) * (devicePixelRatio || 1));
    await withImage(f, async im => { const c = render(im, f.pe, edge); f.big = URL.createObjectURL(await blobOf(c, 'image/jpeg', 0.92)); free(c); }); }
  return f.big; }

/* bulk: one photograph at a time; the preset / strength are synchronised, the automatic values stay individual */
export async function enhanceAll(list, o = {}) { let i = 0;
  for (const f of list) { if (o.cancelled && o.cancelled()) break; i++; o.onProgress && o.onProgress(i, list.length);
    if (!f.pe) await prepare(f, o.auto !== false); else { if (o.auto !== undefined) f.pe.preset = o.auto ? (o.preset || 'auto') : 'original'; if (o.strength) f.pe.strength = o.strength; await refresh(f); }
    await tick(); }
  o.onProgress && o.onProgress(0, 0); }

/* final file: one resize from the original, the accepted adjustments, one adaptive JPEG encode — always a new file */
const onWhite = c => { const o = canvas(c.width, c.height), x = o.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, o.width, o.height); x.drawImage(c, 0, 0); return o; };
const basicPe = im => { const w0 = im.naturalWidth, h0 = im.naturalHeight, [W, H] = fitSize(w0, h0, Math.max(w0, h0)); return { w0, h0, W, H, ...fresh(false), geo: geoIdentity() }; };
export async function exportFile(f, cfg = { enabled: true }, purpose = 'photo') {
  const P = purposeOf(purpose), edit = !!(cfg.enabled && f.pe), name = (f.file.name || 'photo').replace(/.[a-z0-9]+$/i, '') + '.jpg';
  return withImage(f, async im => {
    // the largest long edge that keeps the (edited) image within the purpose's width / height limits — never upscaled
    const w = edit ? f.pe.w0 : im.naturalWidth, h = edit ? f.pe.h0 : im.naturalHeight;
    const start = Math.round(Math.max(w, h) * Math.min(1, P.maxW / w, P.maxH / h));
    for (let edge = start; ; edge = Math.round(edge * IMAGE.edgeStep)) {
      const c = render(im, edit ? f.pe : basicPe(im), edge, edit), flat = onWhite(c); free(c);
      let q = IMAGE.quality, b = await blobOf(flat, 'image/jpeg', q);
      while (b.size > P.target && q - IMAGE.qualityStep >= IMAGE.minQuality - 1e-9) { q -= IMAGE.qualityStep; b = await blobOf(flat, 'image/jpeg', q); }
      free(flat);
      if (b.size <= IMAGE.maxBytes) return new File([b], name, { type: 'image/jpeg', lastModified: Date.now() });
      if (Math.round(edge * IMAGE.edgeStep) < Math.min(P.floor, start))
        throw new Error(`This photograph cannot be reduced to ${kb(IMAGE.maxBytes)} without visible quality loss. Please choose another photograph.`);
    }
  });
}

export const confirmRestore = list => !list.some(f => f.pe && KEYS.some(k => f.pe.manual[k])) || confirm('Some photographs have your own adjustments. Restore all photographs to their original appearance?');
export const dimNote = f => f.pe && f.pe.W !== f.pe.w0 ? `web ${f.pe.W}×${f.pe.H}` : '';
/** bulk automatic crop: each photograph gets its own suggestion from its own orientation (never the same rectangle) */
export async function autoCropAll(list, o = {}) { let i = 0;
  for (const f of list) { if (!f.pe) continue; i++; o.onProgress && o.onProgress(i, list.length); f.pe.geo = suggestGeo(f.pe, f.pe.geo?.rot || 0); await refresh(f); await tick(); }
  o.onProgress && o.onProgress(0, 0); }
