/* SLIC General — Gallery Administration · submission routing and branded QR codes
   SubmissionRoutingService  ADM.submitRoute(r)   where a submission QR leads:
                               Event                → Employee Uploads › Upload Photographs, event preselected
                               Internal Competition → Employee Uploads › Competition Entry, competition preselected
                               Open Competition     → public competition submission page
                             ADM.submitUrl(r)      the link encoded in the QR: this site's own domain (ADM.QR.base)
                             ADM.submitHref(r)     the same destination inside this prototype (for testing links)
                             Links use the record id, fixed when the event / competition is first saved, so names, dates,
                             appearance, categories and publication never change a QR destination. Earlier submit.html links
                             are forwarded by submit.js.
   QrGenerationService       ADM.QRS.get(url)      QR model (local library, error correction H) and the branded style that
                             still decodes (jsQR at several sizes, downsized and JPEG-compressed)
   BrandedQrCode             PNG / SVG, QR only or with an editable caption; every export is decoded before it is saved
   SubmissionQrPanel         ADM.linkPanel(r)      compact thumbnail + Download QR Code (Overview, Settings, wizard draft)
   QrDownloadDialog          ADM.qrDialog(r, o)    live preview, style, caption, format, Download
   Nothing is sent to an external service. The QR contains only the submission URL. */
(function () {
  const { esc, ic, fmt } = ADM;

  /* ---------- central configuration ---------- */
  ADM.QR = {
    base: location.origin + location.pathname.replace(/[^/]*$/, ''),   // the domain (and folder) this site is running on — encoded in every QR code
    logo: 'images/branding/slic-logo.png', logoAspect: 302 / 237,
    colors: { module: '#101827', finder: '#00A8B8', finderInner: '#EF4056', bg: '#FFFFFF' },
    deep: { module: '#101827', finder: '#007F8C', finderInner: '#C8243A', bg: '#FFFFFF' },
    navy: { module: '#101827', finder: '#101827', finderInner: '#C8243A', bg: '#FFFFFF' },   // last branded step for larger codes: navy markers, red centres, logo kept   // same hues, darker — used only if the bright markers do not decode reliably
    ecl: 'H', quiet: 4, checkPx: [300, 520, 800, 1100], logoRatios: [0.22, 0.19, 0.16],
    png: 2000, decoder: 'js/vendor/jsqr.js',
    formats: [['png', 'PNG'], ['svg', 'SVG']],
    headColors: ['#0E2A37', '#0B6F7C', '#1667A8', '#C8243A', '#FFFFFF'],
    bgColors: ['#FFFFFF', '#EAF6F8', '#EEF4FB', '#FFF6EC', '#0E2A37']
  };
  const C = ADM.QR;
  const DEV_HOST = /^(localhost|127\.|0\.0\.0\.0|\[::1\]|.*\.local$)/i;
  ADM.qrIsDev = () => { try { const u = new URL(C.base); return u.protocol !== 'https:' || DEV_HOST.test(u.hostname) || !!u.port; } catch (e) { return true; } };

  /* ---------- SubmissionRoutingService ---------- */
  ADM.submitId = r => r.id || r.slug || ADM.slug(r.name) || '';
  ADM.submitRoute = r => { const id = encodeURIComponent(ADM.submitId(r));
    return r.kind === 'event' ? `portal.html#/upload?event=${id}` : r.ctype === 'open' ? `submit.html#/open-competition/${id}` : `portal.html#/entry?competition=${id}`; };
  ADM.submitUrl = r => C.base + ADM.submitRoute(r);
  ADM.submitHref = r => ADM.submitRoute(r);
  ADM.submitFinal = r => !!r.id && !r.isNew && !r.incomplete;      // only created records have an active, permanent code
  const fileBase = r => (ADM.slug(r.name) || ADM.submitId(r) || 'submission') + '-upload-qr';

  /* ---------- QrGenerationService ---------- */
  const model = text => { const q = qrcode(0, C.ecl); q.addData(text); q.make(); const n = q.getModuleCount();
    return { n, dark: (r, c) => q.isDark(r, c) }; };
  let logoImg = null, logoData = null, jsQRp = null;
  const loadLogo = () => logoImg || (logoImg = new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = C.logo; }));
  const logoURI = () => logoData || (logoData = fetch(C.logo).then(r => r.blob()).then(b => new Promise(res => { const f = new FileReader(); f.onload = () => res(f.result); f.readAsDataURL(b); })));
  const decoder = () => jsQRp || (jsQRp = window.jsQR ? Promise.resolve(window.jsQR) : new Promise((res, rej) => { const s = document.createElement('script'); s.src = C.decoder; s.onload = () => res(window.jsQR); s.onerror = rej; document.head.appendChild(s); }));
  const PLAIN = { module: '#000000', finder: '#000000', finderInner: '#000000', bg: '#FFFFFF' };
  const inFinder = (n, r, c) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
  /* the logo window, in modules, snapped to whole modules and centred; includes a one-module white clearance */
  const logoBox = (n, ratio) => { const w = ratio * n, h = w / C.logoAspect, pad = 1, cw = Math.ceil(w + 2 * pad), ch = Math.ceil(h + 2 * pad), cx = Math.floor((n - cw) / 2), cy = Math.floor((n - ch) / 2);
    return { x: cx, y: cy, w: cw, h: ch, lw: w, lh: h }; };
  const covered = (b, r, c) => b && c >= b.x && c < b.x + b.w && r >= b.y && r < b.y + b.h;

  /* draw the symbol (with quiet zone) into a 2D context at (ox, oy) with module size u */
  function paint(g, M, u, ox, oy, o) { const n = M.n, q = C.quiet, K = o.plain ? PLAIN : o.K || C.colors, box = !o.plain && o.ratio ? logoBox(n, o.ratio) : null;
    g.fillStyle = K.bg; g.fillRect(ox, oy, (n + 2 * q) * u, (n + 2 * q) * u);
    const X = c => ox + (c + q) * u, Y = r => oy + (r + q) * u;
    g.fillStyle = K.module;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (M.dark(r, c) && !inFinder(n, r, c) && !covered(box, r, c)) g.fillRect(Math.floor(X(c)), Math.floor(Y(r)), Math.ceil(X(c + 1)) - Math.floor(X(c)), Math.ceil(Y(r + 1)) - Math.floor(Y(r)));
    const rr = (x, y, w, h, rad, col) => { g.fillStyle = col; g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, rad); else g.rect(x, y, w, h); g.fill(); };
    [[0, 0], [0, n - 7], [n - 7, 0]].forEach(([r, c]) => { const x = X(c), y = Y(r), R = o.plain ? 0 : u;
      rr(x, y, 7 * u, 7 * u, R * 1.9, K.finder); rr(x + u, y + u, 5 * u, 5 * u, R * 1.2, K.bg); rr(x + 2 * u, y + 2 * u, 3 * u, 3 * u, R * 0.8, K.finderInner); });
    if (box && o.logo) { rr(X(box.x), Y(box.y), box.w * u, box.h * u, u * 1.2, K.bg);
      const lw = box.lw * u, lh = box.lh * u; g.imageSmoothingQuality = 'high'; g.drawImage(o.logo, X(box.x) + (box.w * u - lw) / 2, Y(box.y) + (box.h * u - lh) / 2, lw, lh); } }
  const canvasOf = (M, px, o) => { const t = M.n + 2 * C.quiet, u = Math.max(1, Math.ceil(px / t)), cv = document.createElement('canvas'); cv.width = cv.height = u * t; paint(cv.getContext('2d'), M, u, 0, 0, o); return cv; };

  /* decode check: sharp, downsized (small screen / thumbnail) and JPEG-compressed (social media) renderings must all read back the URL */
  const reads = async (cv, text, jsQR) => { const g = cv.getContext('2d', { willReadFrequently: true }), d = g.getImageData(0, 0, cv.width, cv.height), r = jsQR(d.data, cv.width, cv.height, { inversionAttempts: 'dontInvert' }); return !!r && r.data === text; };
  const shrink = (cv, px) => { const s = document.createElement('canvas'); s.width = s.height = px; const g = s.getContext('2d'); g.imageSmoothingQuality = 'medium'; g.drawImage(cv, 0, 0, px, px); return s; };
  const jpeg = cv => new Promise(res => { const im = new Image(); im.onload = () => { const s = document.createElement('canvas'); s.width = im.width; s.height = im.height; s.getContext('2d').drawImage(im, 0, 0); res(s); }; im.src = cv.toDataURL('image/jpeg', 0.45); });
  const cache = new Map();
  const get = text => { if (cache.has(text)) return cache.get(text);
    const p = (async () => { const M = model(text); let logo = null, jsQR = null;
      try { logo = await loadLogo(); } catch (e) {} try { jsQR = await decoder(); } catch (e) {}
      if (!jsQR) return { M, text, ratio: 0, logo, K: PLAIN, plain: true, checked: false };
      const ok = async o => { for (const px of C.checkPx) if (!await reads(canvasOf(M, px, o), text, jsQR)) return false; const big = canvasOf(M, 520, o);
        const hi = canvasOf(M, 1400, o);
        return await reads(shrink(big, Math.max(180, (M.n + 2 * C.quiet) * 4)), text, jsQR) && await reads(await jpeg(shrink(big, Math.max(300, (M.n + 2 * C.quiet) * 7))), text, jsQR) && await reads(shrink(hi, 690), text, jsQR) && await reads(shrink(hi, 1010), text, jsQR); };
      for (const [K, tone] of [[C.colors, 'brand'], [C.deep, 'deep'], [C.navy, 'navy']]) for (const ratio of logo ? C.logoRatios : [0]) if (await ok({ K, ratio, logo })) return { M, text, ratio, logo, K, tone, plain: false, checked: true };
      const plainOk = await reads(canvasOf(M, 400, { plain: true }), text, jsQR);
      return { M, text, ratio: 0, logo, K: PLAIN, plain: true, checked: plainOk, fallback: true }; })();
    cache.set(text, p); return p; };

  const svgSymbol = (Q, plain, ox, oy, u, uri) => { const n = Q.M.n, q = C.quiet, K = plain ? PLAIN : Q.K || C.colors, box = !plain && Q.ratio ? logoBox(n, Q.ratio) : null;
    let d = ''; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { if (!(Q.M.dark(r, c) && !inFinder(n, r, c) && !covered(box, r, c))) continue; let e = c; while (e + 1 < n && Q.M.dark(r, e + 1) && !inFinder(n, r, e + 1) && !covered(box, r, e + 1)) e++; d += `M${c + q} ${r + q}h${e - c + 1.03}v1.03h-${e - c + 1.03}z`; c = e; }
    const R = (x, y, s, rad, col) => `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${plain ? 0 : rad}" fill="${col}"/>`;
    const F = [[0, 0], [0, n - 7], [n - 7, 0]].map(([r, c]) => R(c + q, r + q, 7, 1.9, K.finder) + R(c + q + 1, r + q + 1, 5, 1.2, K.bg) + R(c + q + 2, r + q + 2, 3, 0.8, K.finderInner)).join('');
    const L = box && uri ? `<rect x="${box.x + q}" y="${box.y + q}" width="${box.w}" height="${box.h}" rx="1.2" fill="${K.bg}"/><image href="${uri}" x="${box.x + q + (box.w - box.lw) / 2}" y="${box.y + q + (box.h - box.lh) / 2}" width="${box.lw}" height="${box.lh}" preserveAspectRatio="xMidYMid meet"/>` : '';
    return `<g transform="translate(${ox} ${oy}) scale(${u})"><rect width="${n + 2 * q}" height="${n + 2 * q}" fill="${K.bg}"/><path d="${d}" fill="${K.module}"/>${F}${L}</g>`; };

  /* ---------- caption ---------- */
  const longDate = v => { const d = new Date(v.slice(0, 10) + 'T00:00:00'); return isNaN(d) ? fmt(v) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }); };
  const FONT = '"DM Sans", Arial, Helvetica, sans-serif';
  const lum = h => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  ADM.qrCaption = r => ({ heading: r.name || '', cta: r.kind === 'event' ? 'Scan to Upload Photos' : 'Scan to Submit Your Entry', msg: '', showClose: !!(r.sub && r.sub.close), headColor: C.headColors[0], bg: C.bgColors[0] });
  const wrap = (g, text, max, lines) => { const words = String(text).trim().split(/\s+/).filter(Boolean), L = []; let cur = '';
    words.forEach(w => { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > max && cur) { L.push(cur); cur = w; } else cur = t; }); if (cur) L.push(cur);
    if (L.length > lines) { L.length = lines; while (g.measureText(L[lines - 1] + '…').width > max && L[lines - 1].length) L[lines - 1] = L[lines - 1].slice(0, -1); L[lines - 1] += '…'; } return L; };
  /* layout on a 2000-wide artboard; the height follows the edited text, the QR keeps its full size and quiet zone */
  const layout = (r, cap) => { const g = document.createElement('canvas').getContext('2d'), W = 2000, max = W - 300, dark = lum(cap.bg) < 0.45, rows = [];
    let y = 160; const add = (text, size, weight, color, lines, lh) => { g.font = `${weight} ${size}px ${FONT}`; wrap(g, text, max, lines).forEach(t => { rows.push({ t, y: y + size * 0.86, size, weight, color }); y += size * lh; }); };
    if (cap.heading.trim()) { add(cap.heading, 96, 700, cap.headColor, 3, 1.2); y += 50; }
    const qr = { x: (W - 1500) / 2, y, s: 1500 }; y += 1500 + 56;
    if (cap.cta.trim()) { add(cap.cta.toUpperCase(), 66, 800, dark ? '#7FE3EC' : '#0B6F7C', 2, 1.22); y += 8; }
    if (cap.msg.trim()) add(cap.msg, 46, 500, dark ? '#E6F1F5' : '#304B5A', 3, 1.35);
    if (cap.showClose && r.sub && r.sub.close) { y += 6; add(`Submissions close: ${longDate(r.sub.close)}`, 46, 500, dark ? '#C9DCE4' : '#4E6977', 1, 1.35); }
    return { W, H: Math.round(y + 150), qr, rows, bg: cap.bg }; };

  async function pngBlob(r, o = {}) { const Q = await get(ADM.submitUrl(r)), opt = { plain: Q.plain, ratio: Q.ratio, logo: Q.logo, K: Q.K }, t = Q.M.n + 2 * C.quiet;
    if (!o.caption) { const cv = canvasOf(Q.M, Math.max(C.png, o.px || 0), opt); return new Promise(res => cv.toBlob(res, 'image/png')); }
    const L = layout(r, o.cap), cv = document.createElement('canvas'); cv.width = L.W; cv.height = L.H; const g = cv.getContext('2d');
    g.fillStyle = L.bg; g.fillRect(0, 0, L.W, L.H); g.textAlign = 'center';
    L.rows.forEach(x => { g.fillStyle = x.color; g.font = `${x.weight} ${x.size}px ${FONT}`; g.fillText(x.t, L.W / 2, x.y); });
    const u = Math.floor(L.qr.s / t), off = (L.qr.s - u * t) / 2; paint(g, Q.M, u, L.qr.x + off, L.qr.y + off, opt);
    return new Promise(res => cv.toBlob(res, 'image/png')); }
  async function svgBlob(r, o = {}) { const Q = await get(ADM.submitUrl(r)), uri = Q.plain ? '' : await logoURI().catch(() => ''), t = Q.M.n + 2 * C.quiet;
    let svg;
    if (!o.caption) svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${t} ${t}" width="${t * 20}" height="${t * 20}">${svgSymbol(Q, Q.plain, 0, 0, 1, uri)}</svg>`;
    else { const L = layout(r, o.cap), u = Math.floor(L.qr.s / t), off = (L.qr.s - u * t) / 2;
      svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${L.W} ${L.H}" width="${L.W}" height="${L.H}"><rect width="${L.W}" height="${L.H}" fill="${L.bg}"/>`
        + L.rows.map(x => `<text x="${L.W / 2}" y="${x.y}" text-anchor="middle" font-family="DM Sans, Arial, Helvetica, sans-serif" font-size="${x.size}" font-weight="${x.weight}" fill="${x.color}">${esc(x.t)}</text>`).join('')
        + svgSymbol(Q, Q.plain, L.qr.x + off, L.qr.y + off, u, uri) + '</svg>'; }
    return new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n` + svg], { type: 'image/svg+xml' }); }

  /* decode an actual export (PNG or SVG) — nothing is offered for download unless it reads back the submission URL */
  const decodeBlob = async (blob, text) => { const jsQR = await decoder(), u = URL.createObjectURL(blob);
    try { const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = u; });
      for (const w of [1000, 640]) { const h = Math.round(w * im.naturalHeight / im.naturalWidth), cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d', { willReadFrequently: true });
        g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(im, 0, 0, w, h); const d = g.getImageData(0, 0, w, h), r = jsQR(d.data, w, h); if (r && r.data === text) return true; }
      return false; } catch (e) { return false; } finally { URL.revokeObjectURL(u); } };
  const save = (blob, name) => { const a = document.createElement('a'), u = URL.createObjectURL(blob); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); };
  ADM.qrDownload = async (r, fmtKey, o = {}) => { if (ADM.qrIsDev()) { ADM.toast('QR codes can only be downloaded when the site runs on its public HTTPS address, not a local or test address.', 'bad'); return null; }
    try { const name = fileBase(r) + (o.caption ? '-caption' : '') + '.' + fmtKey, b = fmtKey === 'svg' ? await svgBlob(r, o) : await pngBlob(r, o);
      if (!(await decodeBlob(b, ADM.submitUrl(r)))) { ADM.toast('This QR design could not be verified, so it was not downloaded. Try a shorter caption or a lighter background.', 'bad'); return null; }
      save(b, name); ADM.toast(`Downloaded ${esc(name)}`, 'ok'); return b; }
    catch (e) { ADM.toast('The QR code could not be created in this browser.', 'bad'); return null; } };
  ADM.QRS = { get, model, canvasOf, pngBlob, svgBlob, decodeBlob, layout };

  /* thumbnails: any <img data-qrimg="<url>"> in the page is filled automatically (small, cached) */
  const thumbs = new Map();
  const thumb = url => thumbs.get(url) || (thumbs.set(url, get(url).then(Q => canvasOf(Q.M, 300, { plain: Q.plain, ratio: Q.ratio, logo: Q.logo, K: Q.K }).toDataURL('image/png'))), thumbs.get(url));
  const fill = () => document.querySelectorAll('img[data-qrimg]:not([data-qrdone])').forEach(img => { img.dataset.qrdone = '1';
    thumb(img.dataset.qrimg).then(src => { img.src = src; img.closest('.a-lp-qr')?.classList.add('ready'); }).catch(() => { img.alt = 'QR code unavailable'; }); });
  new MutationObserver(fill).observe(document.documentElement, { childList: true, subtree: true });

  /* ---------- SubmissionQrPanel ---------- */
  const stChip = r => { const s = ADM.subStatus(r), off = r.part && r.part.online === false; return `<span class="a-lp-st s-${off ? 'closed' : s === 'Open' ? 'open' : s === 'Closed' ? 'closed' : 'up'}">${off ? 'Off' : s}</span>`; };
  ADM.linkPanel = (r, o = {}) => { const live = ADM.submitFinal(r) && !o.draft, has = !!ADM.submitId(r);
    return `<section class="a-lp${live ? '' : ' draft'}" data-lp="${esc(r.kind + ':' + (r.id || ''))}"><header><h3>${ic('qr', 15)}Submission QR Code</h3>${live ? stChip(r) : '<span class="a-lp-st s-draft">Draft</span>'}</header>
      <div class="a-lp-b">${has ? `<button type="button" class="a-lp-qr"${live ? ' data-qrexp' : ' disabled'} aria-label="${live ? 'Open the QR download options' : 'Draft preview — not for distribution'}"><img data-qrimg="${esc(ADM.submitUrl(r))}" alt="Submission QR code for ${esc(r.name || 'this ' + r.kind)}">${live ? '' : '<em>Draft</em>'}</button>` : `<span class="a-lp-qr empty">${ic('qr', 30)}</span>`}
        ${live ? `<button type="button" class="a-btn sm" data-qrexp>${ic('download', 15)}Download QR Code</button>` : `<small class="a-lp-d">Available once the ${r.kind === 'event' ? 'event' : 'competition'} is created.</small>`}</div></section>`; };
  let lpT = 0;
  ADM.lpRefresh = (root, r) => { clearTimeout(lpT); lpT = setTimeout(() => { const p = root.querySelector('.a-lp.draft'); if (p) p.outerHTML = ADM.linkPanel(r, { draft: true }); }, 250); };

  /* the complete URL is copied (the field may show it truncated) */
  const copyText = async text => { try { await navigator.clipboard.writeText(text); return true; } catch (e) { const t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (er) {} t.remove(); return ok; } };

  /* ---------- QrDownloadDialog ---------- */
  ADM.qrDialog = (r, o = {}) => { const S = { caption: false, fmt: 'png', cap: ADM.qrCaption(r) }, url = ADM.submitUrl(r), dev = ADM.qrIsDev();
    const d = document.createElement('div'); d.className = 'a-modal-bg adm a-qrd-bg'; d.dataset.pg = ADM.theme ? ADM.theme() : 'events';
    const seg = (k, opts, v) => `<div class="a-seg a-qrd-seg" role="radiogroup">${opts.map(([x, n]) => `<button type="button" role="radio" aria-checked="${v === x}" class="${v === x ? 'on' : ''}" data-qs="${k}" data-v="${x}">${n}</button>`).join('')}</div>`;
    const sw = (k, list, v) => `<div class="a-qrd-sw" role="radiogroup">${list.map(c => `<button type="button" role="radio" aria-checked="${v === c}" aria-label="${c}" class="${v === c ? 'on' : ''}" style="--c:${c}" data-sw="${k}" data-v="${c}"></button>`).join('')}</div>`;
    const capForm = () => `<div class="a-qrd-cap">
      <label class="a-qrd-f2">Heading<input data-cap="heading" value="${esc(S.cap.heading)}" maxlength="90"></label>
      <label class="a-qrd-f2">Call to action<input data-cap="cta" value="${esc(S.cap.cta)}" maxlength="60"></label>
      <label class="a-qrd-f2">Additional message <small>Optional</small><input data-cap="msg" value="${esc(S.cap.msg)}" maxlength="120" placeholder="e.g. Share your best moments from the day"></label>
      ${r.sub && r.sub.close ? `<label class="a-check a-qrd-chk2"><input type="checkbox" data-capclose${S.cap.showClose ? ' checked' : ''}> Show closing date <small>${fmt(r.sub.close)}</small></label>` : ''}
      <div class="a-qrd-cols"><div><span>Heading colour</span>${sw('headColor', C.headColors, S.cap.headColor)}</div><div><span>Background</span>${sw('bg', C.bgColors, S.cap.bg)}</div></div></div>`;
    const paint0 = () => { d.innerHTML = `<div class="a-modal a-qrd" role="dialog" aria-modal="true" aria-labelledby="qrdT">
      <div class="a-qrd-pv${S.caption ? ' cap' : ''}"><img data-qrpv alt="QR code preview for ${esc(r.name)}"><span class="a-qrd-v" data-qrv></span></div>
      <div class="a-qrd-f"><header><div>${o.created ? `<small class="ok">${ic('check', 14)}${r.kind === 'event' ? 'Event' : 'Competition'} created successfully</small>` : '<small>Submission QR code</small>'}<h3 id="qrdT">${esc(r.name)}</h3></div><button type="button" class="a-ibtn" data-qclose aria-label="Close">${ic('x', 18)}</button></header>
        <div class="a-qrd-link"><label for="qrdUrl">Submission Link</label><div><input id="qrdUrl" readonly value="${esc(url)}" title="${esc(url)}"><button type="button" class="a-qrd-copy" data-qcopy aria-label="Copy submission link">${ic('copy', 15)}<span>Copy</span></button></div></div>
        ${dev ? `<p class="a-qrd-dev">${ic('alert', 14)}Development address — not for distribution.</p>` : ''}
        <div class="a-qrd-opt"><span>Style</span>${seg('caption', [['0', 'QR Code Only'], ['1', 'QR Code with Caption']], S.caption ? '1' : '0')}</div>
        ${S.caption ? capForm() : ''}
        <div class="a-qrd-opt"><span>Format</span>${seg('fmt', C.formats, S.fmt)}</div>
        <footer><button type="button" class="a-btn a-qrd-go" data-qgo${dev ? ' disabled' : ''}>${ic('download', 16)}Download ${S.fmt.toUpperCase()}</button></footer></div></div>`;
      refresh(); };
    /* live preview: the same renderer as the export; the check mark appears only after this exact image decodes */
    let seq = 0, pvURL = '';
    const refresh = () => { const n = ++seq, img = d.querySelector('[data-qrpv]'), v = d.querySelector('[data-qrv]'); if (v) { v.className = 'a-qrd-v'; v.textContent = ''; }
      clearTimeout(refresh.t); refresh.t = setTimeout(async () => { const b = await pngBlob(r, { caption: S.caption, cap: S.cap }); if (n !== seq) return;
        if (pvURL) URL.revokeObjectURL(pvURL); pvURL = URL.createObjectURL(b); img.src = pvURL;
        const ok = await decodeBlob(b, url); if (n !== seq) return; const vv = d.querySelector('[data-qrv]'); if (!vv) return;
        vv.className = 'a-qrd-v ' + (ok ? 'ok' : 'bad'); vv.innerHTML = ok ? `${ic('check', 13)}Scan-tested` : `${ic('alert', 13)}Not readable — adjust the caption or background`; }, S.caption ? 220 : 0); };
    const close = () => { if (pvURL) URL.revokeObjectURL(pvURL); d.remove(); document.removeEventListener('keydown', key); o.onClose && o.onClose(); };
    const key = e => { if (e.key === 'Escape') close(); };
    d.addEventListener('click', e => { if (e.target === d) return close(); const b = e.target.closest('[data-qs],[data-sw],[data-qclose],[data-qgo],[data-qcopy]'); if (!b || b.disabled) return;
      if ('qclose' in b.dataset) return close();
      if ('qcopy' in b.dataset) { copyText(url).then(ok => { const t = b.querySelector('span'); t.textContent = ok ? 'Copied!' : 'Copy failed'; b.classList.toggle('done', ok); clearTimeout(b._t); b._t = setTimeout(() => { t.textContent = 'Copy'; b.classList.remove('done'); }, 1800); }); return; }
      if ('qgo' in b.dataset) { b.disabled = true; ADM.qrDownload(r, S.fmt, { caption: S.caption, cap: S.cap }).finally(() => { b.disabled = false; }); return; }
      if (b.dataset.qs === 'caption') S.caption = b.dataset.v === '1'; else if (b.dataset.qs === 'fmt') { S.fmt = b.dataset.v; d.querySelectorAll('[data-qs=fmt]').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); }); d.querySelector('[data-qgo]').lastChild.textContent = 'Download ' + S.fmt.toUpperCase(); return; }
      else if (b.dataset.sw) { S.cap[b.dataset.sw] = b.dataset.v; b.parentNode.querySelectorAll('button').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); }); return refresh(); }
      paint0(); });
    d.addEventListener('input', e => { const k = e.target.dataset.cap; if (k) { S.cap[k] = e.target.value; refresh(); } });
    d.addEventListener('change', e => { if ('capclose' in e.target.dataset) { S.cap.showClose = e.target.checked; refresh(); } });
    document.addEventListener('keydown', key); paint0(); document.body.appendChild(d); (d.querySelector('[data-qgo]:not([disabled])') || d.querySelector('[data-qclose]')).focus(); return d; };

  document.addEventListener('click', e => { const b = e.target.closest('[data-qrexp]'); if (!b || b.closest('.a-qrd')) return;
    const k = b.closest('[data-lp]'); if (!k) return; const [kind, id] = k.dataset.lp.split(/:(.+)/), r = id && ADM.store.get(kind, id); if (r) ADM.qrDialog(r); });
})();
