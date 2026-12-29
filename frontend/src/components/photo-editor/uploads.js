/* Shared upload helpers for every upload screen (Admin Upload Media, Employee Uploads, Open Competition page):
   application-level file rules, the photograph item, previews, the browser-made "-t" thumbnail and a per-file upload with
   progress. The server checks everything again (type, size, dimensions, limits) — these checks only give early feedback. */
import { exportFile, free, release, resample } from './engine.js';

/* the server limit is ImageStorage:MaxUploadBytes (15 MB); photographs are optimised to ≤ 2560 px before upload */
export const UPLOAD = { types: /^image\/(jpeg|png|webp)$/, accept: 'image/jpeg,image/png,image/webp', label: 'JPG, PNG or WebP', maxMB: 15, minPx: 600, thumbPx: 900, quality: 0.8 };
export const STATE = { reading: ['Preparing', 'mute'], ready: ['Ready', 'ok'], invalid: ['Invalid file', 'bad'], sending: ['Uploading', 'info'], done: ['Uploaded', 'ok'], failed: ['Failed', 'bad'], cancelled: ['Cancelled', 'mute'] };

/** resized JPEG of a file (object URL or Blob) — previews and the server thumbnail */
export function shrink(file, max = UPLOAD.thumbPx, q = UPLOAD.quality, asBlob = false) {
  return new Promise((res, rej) => { const u = URL.createObjectURL(file), im = new Image();
    im.onload = () => { const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), c = resample(im, Math.round(im.naturalWidth * k), Math.round(im.naturalHeight * k));
      URL.revokeObjectURL(u); c.toBlob(b => { free(c); if (!b) return rej(new Error('Could not be read')); res(asBlob ? b : URL.createObjectURL(b)); }, 'image/jpeg', q); };
    im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('Could not be read as an image')); }; im.src = u; });
}

/** a new photograph item, with the immediate file checks */
export function makeItem(file) {
  const f = { id: 'f' + Math.random().toString(36).slice(2, 9), name: file.name, size: file.size, file, state: 'reading', meta: {} };
  if (!UPLOAD.types.test(file.type)) Object.assign(f, { state: 'invalid', err: `Not a ${UPLOAD.label} image` });
  else if (file.size > UPLOAD.maxMB * 1e6 * 4) Object.assign(f, { state: 'invalid', err: `Larger than ${UPLOAD.maxMB * 4} MB` });   // originals are optimised first
  return f;
}

/** dimensions + preview (one at a time, so phones stay responsive) */
export function preview(f) {
  return new Promise(res => { const url = URL.createObjectURL(f.file), im = new Image();
    im.onload = () => { f.w = im.naturalWidth; f.h = im.naturalHeight; URL.revokeObjectURL(url);
      if (Math.min(f.w, f.h) < UPLOAD.minPx) { Object.assign(f, { state: 'invalid', err: `Too small (${f.w}×${f.h}) — at least ${UPLOAD.minPx} px needed` }); return res(f); }
      shrink(f.file).then(t => { f.thumb = t; f.state = 'ready'; }, () => Object.assign(f, { state: 'invalid', err: 'Could not be read' })).then(() => setTimeout(() => res(f), 0)); };
    im.onerror = () => { URL.revokeObjectURL(url); Object.assign(f, { state: 'invalid', err: 'Could not be read as an image' }); res(f); }; im.src = url; });
}

export const releaseItem = f => { release(f); if (f.thumb) { URL.revokeObjectURL(f.thumb); f.thumb = null; } };

/** POST one photograph (the accepted version made on this device + its thumbnail) with upload progress */
export async function sendItem(path, f, cfg, fields, onProgress) {
  const out = await exportFile(f, cfg);
  if (out.size > UPLOAD.maxMB * 1e6) throw new Error(`Larger than ${UPLOAD.maxMB} MB after optimisation`);
  const fd = new FormData(); fd.append('photo', out, out.name);
  try { fd.append('thumb', await shrink(out, 640, 0.82, true), 'thumb.jpg'); } catch { /* the server falls back to the photograph */ }
  fd.append('photos', JSON.stringify([{ caption: fields.caption || '', category_id: fields.category_id || null }]));
  Object.entries(fields.form || {}).forEach(([k, v]) => { if (v != null && v !== '') fd.append(k, v); });
  return new Promise((res, rej) => { const x = new XMLHttpRequest(); x.open(fields.method || 'POST', path); x.withCredentials = true;
    x.upload.onprogress = e => e.lengthComputable && onProgress?.(Math.round(e.loaded / e.total * 95));
    x.onload = () => { let j = null; try { j = JSON.parse(x.responseText); } catch { /* not JSON */ }
      if (x.status >= 200 && x.status < 300) res(j); else rej(Object.assign(new Error(j?.error || `Upload failed (${x.status})`), { status: x.status, code: j?.code, body: j })); };
    x.onerror = () => rej(new Error('Network error — check the connection and retry')); x.send(fd); });
}
