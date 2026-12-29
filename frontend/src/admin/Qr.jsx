import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fmt } from './store.js';
import { subStatus } from './ConfigForm.jsx';
import { Ic, useUi } from './ui.jsx';

/* Submission links and branded QR codes (as in the static admin, js/admin/admin-qr.js).
   The link uses the record id, fixed when the record is created, so names, dates, appearance and publication never change a
   QR destination. Old printed codes (portal.html#/upload?event=…, submit.html#/open-competition/…) keep working through
   the legacy redirects. Every PNG / SVG is decoded (jsQR) before it is offered for download; nothing is sent anywhere. */
export const C = {
  logo: '/media/branding/slic-logo.png', logoAspect: 302 / 237,
  colors: { module: '#101827', finder: '#00A8B8', finderInner: '#EF4056', bg: '#FFFFFF' },
  deep: { module: '#101827', finder: '#007F8C', finderInner: '#C8243A', bg: '#FFFFFF' },
  navy: { module: '#101827', finder: '#101827', finderInner: '#C8243A', bg: '#FFFFFF' },
  ecl: 'H', quiet: 4, checkPx: [300, 520, 800, 1100], logoRatios: [0.22, 0.19, 0.16], png: 2000,
  headColors: ['#0E2A37', '#0B6F7C', '#1667A8', '#C8243A', '#FFFFFF'], bgColors: ['#FFFFFF', '#EAF6F8', '#EEF4FB', '#FFF6EC', '#0E2A37']
};
const PLAIN = { module: '#000000', finder: '#000000', finderInner: '#000000', bg: '#FFFFFF' };
const DEV_HOST = /^(localhost|127\.|0\.0\.0\.0|\[::1\]|.*\.local$)/i;
export const qrIsDev = () => location.protocol !== 'https:' || DEV_HOST.test(location.hostname) || !!location.port;

export const submitRoute = r => r.kind === 'event' ? `/employee/upload?event=${encodeURIComponent(r.id)}`
  : r.ctype === 'open' ? `/submit/open-competition/${encodeURIComponent(r.id)}` : `/employee/entry?competition=${encodeURIComponent(r.id)}`;
export const submitUrl = r => location.origin + submitRoute(r);
export const publicUrl = r => location.origin + (r.kind === 'event' ? '/event/' : `/${r.ctype}-competition/`) + (r.slug || '');
const fileBase = r => ((r.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || r.id || 'submission') + '-upload-qr';

/* ---------- QrGenerationService ---------- */
const script = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
let libs = null;
const loadLibs = () => libs || (libs = Promise.all([window.qrcode ? 0 : script('/vendor/qrcode-generator.js'), window.jsQR ? 0 : script('/vendor/jsqr.js')]));
const model = text => { const q = window.qrcode(0, C.ecl); q.addData(text); q.make(); return { n: q.getModuleCount(), dark: (r, c) => q.isDark(r, c) }; };
let logoImg = null, logoData = null;
const loadLogo = () => logoImg || (logoImg = new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = C.logo; }));
const logoURI = () => logoData || (logoData = fetch(C.logo).then(r => r.blob()).then(b => new Promise(res => { const f = new FileReader(); f.onload = () => res(f.result); f.readAsDataURL(b); })));
const inFinder = (n, r, c) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
const logoBox = (n, ratio) => { const w = ratio * n, h = w / C.logoAspect, pad = 1, cw = Math.ceil(w + 2 * pad), ch = Math.ceil(h + 2 * pad); return { x: Math.floor((n - cw) / 2), y: Math.floor((n - ch) / 2), w: cw, h: ch, lw: w, lh: h }; };
const covered = (b, r, c) => b && c >= b.x && c < b.x + b.w && r >= b.y && r < b.y + b.h;
function paint(g, M, u, ox, oy, o) {
  const n = M.n, q = C.quiet, K = o.plain ? PLAIN : o.K || C.colors, box = !o.plain && o.ratio ? logoBox(n, o.ratio) : null;
  g.fillStyle = K.bg; g.fillRect(ox, oy, (n + 2 * q) * u, (n + 2 * q) * u);
  const X = c => ox + (c + q) * u, Y = r => oy + (r + q) * u;
  g.fillStyle = K.module;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (M.dark(r, c) && !inFinder(n, r, c) && !covered(box, r, c)) g.fillRect(Math.floor(X(c)), Math.floor(Y(r)), Math.ceil(X(c + 1)) - Math.floor(X(c)), Math.ceil(Y(r + 1)) - Math.floor(Y(r)));
  const rr = (x, y, w, h, rad, col) => { g.fillStyle = col; g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, rad); else g.rect(x, y, w, h); g.fill(); };
  [[0, 0], [0, n - 7], [n - 7, 0]].forEach(([r, c]) => { const x = X(c), y = Y(r), R = o.plain ? 0 : u; rr(x, y, 7 * u, 7 * u, R * 1.9, K.finder); rr(x + u, y + u, 5 * u, 5 * u, R * 1.2, K.bg); rr(x + 2 * u, y + 2 * u, 3 * u, 3 * u, R * 0.8, K.finderInner); });
  if (box && o.logo) { rr(X(box.x), Y(box.y), box.w * u, box.h * u, u * 1.2, K.bg); const lw = box.lw * u, lh = box.lh * u; g.imageSmoothingQuality = 'high'; g.drawImage(o.logo, X(box.x) + (box.w * u - lw) / 2, Y(box.y) + (box.h * u - lh) / 2, lw, lh); }
}
const canvasOf = (M, px, o) => { const t = M.n + 2 * C.quiet, u = Math.max(1, Math.ceil(px / t)), cv = document.createElement('canvas'); cv.width = cv.height = u * t; paint(cv.getContext('2d'), M, u, 0, 0, o); return cv; };
const reads = (cv, text) => { const g = cv.getContext('2d', { willReadFrequently: true }), d = g.getImageData(0, 0, cv.width, cv.height), r = window.jsQR(d.data, cv.width, cv.height, { inversionAttempts: 'dontInvert' }); return !!r && r.data === text; };
const shrink = (cv, px) => { const s = document.createElement('canvas'); s.width = s.height = px; const g = s.getContext('2d'); g.imageSmoothingQuality = 'medium'; g.drawImage(cv, 0, 0, px, px); return s; };
const jpeg = cv => new Promise(res => { const im = new Image(); im.onload = () => { const s = document.createElement('canvas'); s.width = im.width; s.height = im.height; s.getContext('2d').drawImage(im, 0, 0); res(s); }; im.src = cv.toDataURL('image/jpeg', 0.45); });
const cache = new Map();
/** The QR for a URL in the most branded style that still decodes reliably (bright → deep → navy markers, smaller logo, plain). */
export const getQr = text => { if (cache.has(text)) return cache.get(text);
  const p = (async () => { await loadLibs(); const M = model(text); let logo = null; try { logo = await loadLogo(); } catch { /* plain */ }
    const ok = async o => { for (const px of C.checkPx) if (!reads(canvasOf(M, px, o), text)) return false; const big = canvasOf(M, 520, o), hi = canvasOf(M, 1400, o);
      return reads(shrink(big, Math.max(180, (M.n + 2 * C.quiet) * 4)), text) && reads(await jpeg(shrink(big, Math.max(300, (M.n + 2 * C.quiet) * 7))), text) && reads(shrink(hi, 690), text) && reads(shrink(hi, 1010), text); };
    for (const K of [C.colors, C.deep, C.navy]) for (const ratio of logo ? C.logoRatios : [0]) if (await ok({ K, ratio, logo })) return { M, text, ratio, logo, K, plain: false };
    return { M, text, ratio: 0, logo, K: PLAIN, plain: true }; })();
  cache.set(text, p); return p; };

const svgSymbol = (Q, ox, oy, u, uri) => { const n = Q.M.n, q = C.quiet, K = Q.plain ? PLAIN : Q.K, box = !Q.plain && Q.ratio ? logoBox(n, Q.ratio) : null; let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { if (!(Q.M.dark(r, c) && !inFinder(n, r, c) && !covered(box, r, c))) continue; let e = c;
    while (e + 1 < n && Q.M.dark(r, e + 1) && !inFinder(n, r, e + 1) && !covered(box, r, e + 1)) e++; d += `M${c + q} ${r + q}h${e - c + 1.03}v1.03h-${e - c + 1.03}z`; c = e; }
  const R = (x, y, s, rad, col) => `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${Q.plain ? 0 : rad}" fill="${col}"/>`;
  const F = [[0, 0], [0, n - 7], [n - 7, 0]].map(([r, c]) => R(c + q, r + q, 7, 1.9, K.finder) + R(c + q + 1, r + q + 1, 5, 1.2, K.bg) + R(c + q + 2, r + q + 2, 3, 0.8, K.finderInner)).join('');
  const L = box && uri ? `<rect x="${box.x + q}" y="${box.y + q}" width="${box.w}" height="${box.h}" rx="1.2" fill="${K.bg}"/><image href="${uri}" x="${box.x + q + (box.w - box.lw) / 2}" y="${box.y + q + (box.h - box.lh) / 2}" width="${box.lw}" height="${box.lh}" preserveAspectRatio="xMidYMid meet"/>` : '';
  return `<g transform="translate(${ox} ${oy}) scale(${u})"><rect width="${n + 2 * q}" height="${n + 2 * q}" fill="${K.bg}"/><path d="${d}" fill="${K.module}"/>${F}${L}</g>`; };

/* ---------- caption artboard (2000 wide; the QR keeps its full size and quiet zone) ---------- */
const longDate = v => { const d = new Date(v.slice(0, 10) + 'T00:00:00'); return isNaN(d) ? fmt(v) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }); };
const FONT = '"DM Sans", Arial, Helvetica, sans-serif';
const lum = h => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const qrCaption = r => ({ heading: r.name || '', cta: r.kind === 'event' ? 'Scan to Upload Photos' : 'Scan to Submit Your Entry', msg: '', showClose: !!r.sub?.close, headColor: C.headColors[0], bg: C.bgColors[0] });
const wrap = (g, text, max, lines) => { const words = String(text).trim().split(/\s+/).filter(Boolean), L = []; let cur = '';
  words.forEach(w => { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > max && cur) { L.push(cur); cur = w; } else cur = t; }); if (cur) L.push(cur);
  if (L.length > lines) { L.length = lines; while (g.measureText(L[lines - 1] + '…').width > max && L[lines - 1].length) L[lines - 1] = L[lines - 1].slice(0, -1); L[lines - 1] += '…'; } return L; };
const layout = (r, cap) => { const g = document.createElement('canvas').getContext('2d'), W = 2000, max = W - 300, dark = lum(cap.bg) < 0.45, rows = [];
  let y = 160; const add = (text, size, weight, color, lines, lh) => { g.font = `${weight} ${size}px ${FONT}`; wrap(g, text, max, lines).forEach(t => { rows.push({ t, y: y + size * 0.86, size, weight, color }); y += size * lh; }); };
  if (cap.heading.trim()) { add(cap.heading, 96, 700, cap.headColor, 3, 1.2); y += 50; }
  const qr = { x: (W - 1500) / 2, y, s: 1500 }; y += 1500 + 56;
  if (cap.cta.trim()) { add(cap.cta.toUpperCase(), 66, 800, dark ? '#7FE3EC' : '#0B6F7C', 2, 1.22); y += 8; }
  if (cap.msg.trim()) add(cap.msg, 46, 500, dark ? '#E6F1F5' : '#304B5A', 3, 1.35);
  if (cap.showClose && r.sub?.close) { y += 6; add(`Submissions close: ${longDate(r.sub.close)}`, 46, 500, dark ? '#C9DCE4' : '#4E6977', 1, 1.35); }
  return { W, H: Math.round(y + 150), qr, rows, bg: cap.bg }; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export async function pngBlob(r, o = {}) { const Q = await getQr(submitUrl(r)), opt = { plain: Q.plain, ratio: Q.ratio, logo: Q.logo, K: Q.K }, t = Q.M.n + 2 * C.quiet;
  if (!o.caption) { const cv = canvasOf(Q.M, C.png, opt); return new Promise(res => cv.toBlob(res, 'image/png')); }
  const L = layout(r, o.cap), cv = document.createElement('canvas'); cv.width = L.W; cv.height = L.H; const g = cv.getContext('2d');
  g.fillStyle = L.bg; g.fillRect(0, 0, L.W, L.H); g.textAlign = 'center';
  L.rows.forEach(x => { g.fillStyle = x.color; g.font = `${x.weight} ${x.size}px ${FONT}`; g.fillText(x.t, L.W / 2, x.y); });
  const u = Math.floor(L.qr.s / t), off = (L.qr.s - u * t) / 2; paint(g, Q.M, u, L.qr.x + off, L.qr.y + off, opt);
  return new Promise(res => cv.toBlob(res, 'image/png')); }
export async function svgBlob(r, o = {}) { const Q = await getQr(submitUrl(r)), uri = Q.plain ? '' : await logoURI().catch(() => ''), t = Q.M.n + 2 * C.quiet; let svg;
  if (!o.caption) svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${t} ${t}" width="${t * 20}" height="${t * 20}">${svgSymbol(Q, 0, 0, 1, uri)}</svg>`;
  else { const L = layout(r, o.cap), u = Math.floor(L.qr.s / t), off = (L.qr.s - u * t) / 2;
    svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${L.W} ${L.H}" width="${L.W}" height="${L.H}"><rect width="${L.W}" height="${L.H}" fill="${L.bg}"/>`
      + L.rows.map(x => `<text x="${L.W / 2}" y="${x.y}" text-anchor="middle" font-family="DM Sans, Arial, Helvetica, sans-serif" font-size="${x.size}" font-weight="${x.weight}" fill="${x.color}">${esc(x.t)}</text>`).join('')
      + svgSymbol(Q, L.qr.x + off, L.qr.y + off, u, uri) + '</svg>'; }
  return new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n' + svg], { type: 'image/svg+xml' }); }
/** Nothing is offered for download unless the actual export reads back the submission URL. */
export const decodeBlob = async (blob, text) => { await loadLibs(); const u = URL.createObjectURL(blob);
  try { const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = u; });
    for (const w of [1000, 640]) { const h = Math.round(w * im.naturalHeight / im.naturalWidth), cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d', { willReadFrequently: true });
      g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(im, 0, 0, w, h); const d = g.getImageData(0, 0, w, h), res = window.jsQR(d.data, w, h); if (res && res.data === text) return true; }
    return false; } catch { return false; } finally { URL.revokeObjectURL(u); } };
const saveFile = (blob, name) => { const a = document.createElement('a'), u = URL.createObjectURL(blob); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); };
const thumbs = new Map();
const qrThumb = url => thumbs.get(url) || (thumbs.set(url, getQr(url).then(Q => canvasOf(Q.M, 300, { plain: Q.plain, ratio: Q.ratio, logo: Q.logo, K: Q.K }).toDataURL('image/png'))), thumbs.get(url));

/* ---------- SubmissionQrPanel ---------- */
export function LinkPanel({ r, draft }) {
  const [src, setSrc] = useState(''), [open, setOpen] = useState(false), live = !!r.id && !draft && !r.isNew, has = !!r.id;
  useEffect(() => { let on = true; if (has) qrThumb(submitUrl(r)).then(s => on && setSrc(s), () => {}); return () => { on = false; }; }, [r.id, r.kind, r.ctype]);   // eslint-disable-line react-hooks/exhaustive-deps
  const s = subStatus(r), off = false;   // submissions follow the dates only (no separate on/off switch)
  return <section className={'a-lp' + (live ? '' : ' draft')}><header><h3><Ic n="qr" s={15} />Submission QR Code</h3>
      {live ? <span className={'a-lp-st s-' + (off ? 'closed' : s === 'Open' ? 'open' : s === 'Closed' ? 'closed' : 'up')}>{r.archived ? 'Archived' : off ? 'Off' : s}</span> : <span className="a-lp-st s-draft">Draft</span>}</header>
    <div className="a-lp-b">{has ? <button type="button" className={'a-lp-qr' + (src ? ' ready' : '')} disabled={!live} aria-label={live ? 'Open the QR download options' : 'Draft preview — not for distribution'} onClick={() => setOpen(true)}>
        <img src={src || undefined} alt={'Submission QR code for ' + (r.name || 'this ' + r.kind)} />{!live && <em>Draft</em>}</button> : <span className="a-lp-qr empty"><Ic n="qr" s={30} /></span>}
      {live ? <button type="button" className="a-btn sm" onClick={() => setOpen(true)}><Ic n="download" s={15} />Download QR Code</button> : <small className="a-lp-d">Available once the {r.kind === 'event' ? 'event' : 'competition'} is created.</small>}</div>
    {open && <QrDialog r={r} onClose={() => setOpen(false)} />}</section>;
}

/* ---------- QrDownloadDialog ---------- */
export function QrDialog({ r, created, onClose }) {
  const { toast } = useUi();
  const [caption, setCaption] = useState(false), [fmtK, setFmt] = useState('png'), [cap, setCap] = useState(qrCaption(r)), [pv, setPv] = useState(''), [ok, setOk] = useState(null), [copied, setCopied] = useState(''), [busy, setBusy] = useState(false);
  const url = submitUrl(r), dev = qrIsDev(), seq = useRef(0);
  useEffect(() => { const key = e => e.key === 'Escape' && onClose(); document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key); }, [onClose]);
  // live preview: the same renderer as the export; "Scan-tested" only after this exact image decodes
  useEffect(() => { const n = ++seq.current; setOk(null); let u = '';
    const t = setTimeout(async () => { const b = await pngBlob(r, { caption, cap }); if (n !== seq.current) return; u = URL.createObjectURL(b); setPv(u); const good = await decodeBlob(b, url); if (n === seq.current) setOk(good); }, caption ? 220 : 0);
    return () => { clearTimeout(t); if (u) setTimeout(() => URL.revokeObjectURL(u), 1000); }; }, [caption, cap]);   // eslint-disable-line react-hooks/exhaustive-deps
  const download = async () => { if (dev) { toast('QR codes can only be downloaded when the site runs on its public HTTPS address, not a local or test address.', 'bad'); return; }
    setBusy(true); try { const name = fileBase(r) + (caption ? '-caption' : '') + '.' + fmtK, b = fmtK === 'svg' ? await svgBlob(r, { caption, cap }) : await pngBlob(r, { caption, cap });
      if (!await decodeBlob(b, url)) { toast('This QR design could not be verified, so it was not downloaded. Try a shorter caption or a lighter background.', 'bad'); return; }
      saveFile(b, name); toast('Downloaded ' + name); } catch { toast('The QR code could not be created in this browser.', 'bad'); } finally { setBusy(false); } };
  const copy = async () => { let done = false; try { await navigator.clipboard.writeText(url); done = true; } catch { /* not allowed */ } setCopied(done ? 'Copied!' : 'Copy failed'); setTimeout(() => setCopied(''), 1800); };
  const seg = (v, opts, set) => <div className="a-seg a-qrd-seg" role="radiogroup">{opts.map(([x, n]) => <button key={x} type="button" role="radio" aria-checked={v === x} className={v === x ? 'on' : ''} onClick={() => set(x)}>{n}</button>)}</div>;
  const sw = (k, list) => <div className="a-qrd-sw" role="radiogroup">{list.map(c => <button key={c} type="button" role="radio" aria-checked={cap[k] === c} aria-label={c} className={cap[k] === c ? 'on' : ''} style={{ '--c': c }} onClick={() => setCap({ ...cap, [k]: c })} />)}</div>;
  return createPortal(<div className="a-modal-bg adm a-qrd-bg" onClick={e => e.target === e.currentTarget && onClose()}>
    <div className="a-modal a-qrd" role="dialog" aria-modal="true" aria-labelledby="qrdT">
      <div className={'a-qrd-pv' + (caption ? ' cap' : '')}><img src={pv || undefined} alt={'QR code preview for ' + r.name} />
        <span className={'a-qrd-v' + (ok == null ? '' : ok ? ' ok' : ' bad')}>{ok == null ? '' : ok ? <><Ic n="check" s={13} />Scan-tested</> : <><Ic n="alert" s={13} />Not readable — adjust the caption or background</>}</span></div>
      <div className="a-qrd-f"><header><div>{created ? <small className="ok"><Ic n="check" s={14} />{r.kind === 'event' ? 'Event' : 'Competition'} created successfully</small> : <small>Submission QR code</small>}<h3 id="qrdT">{r.name}</h3></div>
          <button type="button" className="a-ibtn" aria-label="Close" onClick={onClose}><Ic n="x" /></button></header>
        <div className="a-qrd-link"><label htmlFor="qrdUrl">Submission Link</label><div><input id="qrdUrl" readOnly value={url} title={url} />
          <button type="button" className={'a-qrd-copy' + (copied === 'Copied!' ? ' done' : '')} aria-label="Copy submission link" onClick={copy}><Ic n="copy" s={15} /><span>{copied || 'Copy'}</span></button></div></div>
        {dev && <p className="a-qrd-dev"><Ic n="alert" s={14} />Development address — not for distribution.</p>}
        <div className="a-qrd-opt"><span>Style</span>{seg(caption ? '1' : '0', [['0', 'QR Code Only'], ['1', 'QR Code with Caption']], v => setCaption(v === '1'))}</div>
        {caption && <div className="a-qrd-cap">
          <label className="a-qrd-f2">Heading<input value={cap.heading} maxLength={90} onChange={e => setCap({ ...cap, heading: e.target.value })} /></label>
          <label className="a-qrd-f2">Call to action<input value={cap.cta} maxLength={60} onChange={e => setCap({ ...cap, cta: e.target.value })} /></label>
          <label className="a-qrd-f2">Additional message <small>Optional</small><input value={cap.msg} maxLength={120} placeholder="e.g. Share your best moments from the day" onChange={e => setCap({ ...cap, msg: e.target.value })} /></label>
          {r.sub?.close && <label className="a-check a-qrd-chk2"><input type="checkbox" checked={cap.showClose} onChange={e => setCap({ ...cap, showClose: e.target.checked })} /> Show closing date <small>{fmt(r.sub.close)}</small></label>}
          <div className="a-qrd-cols"><div><span>Heading colour</span>{sw('headColor', C.headColors)}</div><div><span>Background</span>{sw('bg', C.bgColors)}</div></div></div>}
        <div className="a-qrd-opt"><span>Format</span>{seg(fmtK, [['png', 'PNG'], ['svg', 'SVG']], setFmt)}</div>
        <footer><button type="button" className="a-btn a-qrd-go" disabled={dev || busy} onClick={download}><Ic n="download" s={16} />Download {fmtK.toUpperCase()}</button></footer></div></div>
  </div>, document.body);
}
