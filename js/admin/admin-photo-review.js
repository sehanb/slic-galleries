/* SLIC General — Gallery Administration · PhotoReviewer (reusable full-screen viewer)
   One component for event approvals, competition entry approvals, selection rounds, scoring and final winner selection.
   The caller supplies the queue and the workflow; the viewer supplies the screen, navigation, zoom/pan, full-screen,
   swipe + pinch, preloading, keyboard shortcuts, undo, the decision sheet and the completion summary.

   ADM.viewer({
     title, sub,                         // top bar text
     keys, index,                        // a fixed snapshot of item keys (the queue never reshuffles during a session)
     item(k) -> { src, thumb, label, cat, info, badges }   // info: HTML for the details panel
     actions(k) -> [{ id, label, icon, tone, key, disabled, hint }]
     act(k, id, api) -> Promise<false | { advance?, undo?(), count? }>   // undo: restores the previous state
     panel?(k, el, api)                  // custom side panel (scoring / awards); replaces the details panel
     panelOpen?, progress?() -> { done, total, label }, remaining?() -> number,
     help: [[key, text]], onCtrlEnter?(api), onClose?({ key, pos, tally })
   })
   Swipes only navigate — decisions always need an explicit button or key. */
(function () {
  const { esc, ic } = ADM;
  const AUTO = 'slic.admin.autoAdvance';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  ADM.viewer = o => {
    const keys = o.keys.slice(); if (!keys.length) { ADM.toast('Nothing to review here.', 'warn'); return; }
    let pos = Math.max(0, Math.min(keys.length - 1, o.index || 0)), busy = false, strip = false, help = false, sheet = null, done = false;
    let panelOpen = o.panelOpen != null ? o.panelOpen : innerWidth > 760;
    let auto = (() => { try { return localStorage.getItem(AUTO) !== '0'; } catch (e) { return true; } })();
    let Z = { s: 1, x: 0, y: 0 };
    const undo = [], tally = {}, skipped = new Set(), prevFocus = document.activeElement;

    const root = document.createElement('div'); root.className = 'a-fs'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', o.title);
    root.innerHTML = `<header class="a-fs-top"><button class="a-fs-btn" data-v="close" aria-label="Exit review" title="Exit (Esc)">${ic('back', 20)}<span>Exit</span></button>
        <div class="a-fs-t"><b>${esc(o.title)}</b><small id="fsSub"></small></div><span class="a-fs-pos" id="fsPos" aria-live="polite"></span>
        <span class="a-fs-prog" id="fsProg"></span>
        <label class="a-fs-auto" title="Move to the next item after each decision"><input type="checkbox" data-v="auto"${auto ? ' checked' : ''}><span>Auto advance</span></label>
        <button class="a-fs-btn icon" data-v="strip" aria-label="Thumbnails" title="Thumbnails">${ic('strip', 19)}</button>
        <button class="a-fs-btn icon" data-v="panel" aria-label="${o.panel ? 'Show or hide the panel' : 'Show or hide details'}" title="Details">${ic(o.panel ? 'list' : 'info', 19)}</button>
        <button class="a-fs-btn icon hide-m" data-v="help" aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)">${ic('key', 19)}</button>
        <button class="a-fs-btn icon hide-m" data-v="full" aria-label="Full screen" title="Full screen (F)">${ic('full', 19)}</button></header>
      <div class="a-fs-main"><div class="a-fs-stage" id="fsStage"><img class="a-fs-img" id="fsImg" alt="" draggable="false"><span class="a-fs-load" id="fsLoad"></span>
          <button class="a-fs-nav prev" data-v="prev" aria-label="Previous (Left arrow)">${ic('back', 26)}</button><button class="a-fs-nav next" data-v="next" aria-label="Next (Right arrow)">${ic('next', 26)}</button>
          <div class="a-fs-zoom"><button data-v="zout" aria-label="Zoom out">${ic('zoomout', 17)}</button><button data-v="fit" id="fsFit" aria-label="Fit to screen or actual size (Z)">Fit</button><button data-v="zin" aria-label="Zoom in">${ic('zoomin', 17)}</button></div>
          <span class="a-fs-badges" id="fsBadges"></span></div>
        <aside class="a-fs-panel" id="fsPanel" aria-label="Details"></aside></div>
      <div class="a-fs-strip" id="fsStrip" hidden></div>
      <footer class="a-fs-bar" id="fsBar"></footer><div class="a-fs-over" id="fsOver" hidden></div>`;
    document.body.appendChild(root); document.body.classList.add('a-locked');
    const $ = s => root.querySelector(s), img = $('#fsImg'), stage = $('#fsStage');

    /* ---------- painting ---------- */
    const cur = () => keys[pos];
    const paintTop = () => { const it = o.item(cur()) || {};
      $('#fsSub').textContent = [o.sub, it.cat].filter(Boolean).join(' · ');
      $('#fsPos').textContent = `${pos + 1} / ${keys.length}`;
      const p = o.progress && o.progress(); $('#fsProg').innerHTML = p ? `<i><b style="width:${p.total ? Math.round(p.done / p.total * 100) : 0}%"></b></i><small>${esc(p.label || `${p.done} of ${p.total} reviewed`)}</small>` : '';
      $('#fsBadges').innerHTML = it.badges || '';
      root.querySelector('[data-v="prev"]').disabled = pos === 0; root.querySelector('[data-v="next"]').disabled = pos >= keys.length - 1; };
    const paintImg = () => { const kk = cur(), it = o.item(kk); if (!it) return; Z = { s: 1, x: 0, y: 0 }; applyZ(); $('#fsLoad').hidden = false;
      img.alt = it.label || ''; img.classList.add('swap'); img.src = it.thumb || it.src;      // thumbnail first, full resolution when it arrives
      const full = new Image(); full.onload = () => { if (cur() !== kk) return; img.src = it.src; img.classList.remove('swap'); $('#fsLoad').hidden = true; };
      full.onerror = () => { $('#fsLoad').hidden = true; img.classList.remove('swap'); }; full.src = it.src;
      [pos + 1, pos + 2, pos - 1].forEach(i => { const n = keys[i] && o.item(keys[i]); if (n) new Image().src = n.src; }); };
    const paintPanel = () => { const el = $('#fsPanel'); root.classList.toggle('no-panel', !panelOpen); if (!panelOpen) { el.innerHTML = ''; return; }
      if (o.panel) o.panel(cur(), el, api); else el.innerHTML = `<div class="a-fs-info">${(o.item(cur()) || {}).info || ''}</div>`; };
    const paintBar = () => { const A = o.actions(cur());
      $('#fsBar').innerHTML = `<button class="a-fs-act ghost" data-v="prev" aria-label="Previous"${pos === 0 ? ' disabled' : ''}>${ic('back', 18)}<span>Previous</span></button>
        <span class="a-fs-acts">${A.map(a => `<button class="a-fs-act ${a.tone || ''}${a.on ? ' on' : ''}" data-a="${a.id}"${a.disabled || busy ? ' disabled' : ''} title="${esc(a.hint || a.label)}${a.key ? ` (${a.key.toUpperCase()})` : ''}">${a.icon ? ic(a.icon, 19) : ''}<span>${esc(a.label)}</span>${a.key ? `<kbd>${esc(a.key.toUpperCase())}</kbd>` : ''}</button>`).join('')}</span>
        ${undo.length ? `<button class="a-fs-act ghost" data-v="undo" title="Undo the last decision (U)"${busy ? ' disabled' : ''}>${ic('undo', 18)}<span>Undo</span></button>` : ''}
        <button class="a-fs-act ghost" data-v="next" aria-label="Next"${pos >= keys.length - 1 ? ' disabled' : ''}><span>Next</span>${ic('next', 18)}</button>`; };
    const paintStrip = () => { const s = $('#fsStrip'); s.hidden = !strip; if (!strip) return;
      s.innerHTML = keys.map((k, i) => { const it = o.item(k) || {}; return `<button data-go="${i}" class="${i === pos ? 'on' : ''}" aria-label="Item ${i + 1}"><img src="${it.thumb || it.src}" alt="" loading="lazy">${it.mark ? `<i class="${it.mark}"></i>` : ''}</button>`; }).join('');
      const on = s.querySelector('.on'); on && on.scrollIntoView({ inline: 'center', block: 'nearest', behavior: reduce ? 'auto' : 'smooth' }); };
    const paint = (imgToo = true) => { if (imgToo) paintImg(); paintTop(); paintPanel(); paintBar(); paintStrip(); };

    /* ---------- zoom / pan / pinch / swipe ---------- */
    function applyZ() { img.style.transform = Z.s === 1 ? '' : `translate(${Z.x}px,${Z.y}px) scale(${Z.s})`; stage.classList.toggle('zoomed', Z.s > 1); const f = $('#fsFit'); if (f) f.textContent = Z.s === 1 ? 'Fit' : Math.round(Z.s * fitRatio() * 100) + '%'; }
    const fitRatio = () => img.naturalWidth ? img.getBoundingClientRect().width / Z.s / img.naturalWidth : 1;
    const zoomTo = s => { Z.s = Math.max(1, Math.min(8, s)); if (Z.s === 1) { Z.x = Z.y = 0; } applyZ(); };
    const toggleZoom = () => zoomTo(Z.s > 1 ? 1 : Math.max(1.6, 1 / (fitRatio() || 1)));   // Z: fit ↔ actual size (at least 160%)
    const P = new Map(); let g = null;
    stage.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; stage.setPointerCapture(e.pointerId); P.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const pts = [...P.values()]; g = pts.length === 2 ? { pinch: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), s: Z.s } : { x: e.clientX, y: e.clientY, ox: Z.x, oy: Z.y, t: Date.now() }; });
    stage.addEventListener('pointermove', e => { if (!P.has(e.pointerId) || !g) return; P.set(e.pointerId, { x: e.clientX, y: e.clientY }); const pts = [...P.values()];
      if (g.pinch && pts.length === 2) { zoomTo(g.s * Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) / g.pinch); }
      else if (!g.pinch && Z.s > 1) { Z.x = g.ox + e.clientX - g.x; Z.y = g.oy + e.clientY - g.y; applyZ(); } });
    const up = e => { if (!P.has(e.pointerId)) return; P.delete(e.pointerId);
      if (g && !g.pinch && Z.s === 1 && P.size === 0) { const dx = e.clientX - g.x, dy = e.clientY - g.y; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - g.t < 800) step(dx < 0 ? 1 : -1); }
      if (!P.size) g = null; };
    stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
    stage.addEventListener('dblclick', toggleZoom);
    stage.addEventListener('wheel', e => { if (!e.ctrlKey && Z.s === 1) return; e.preventDefault(); zoomTo(Z.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15)); }, { passive: false });

    /* ---------- navigation, decisions, undo, summary ---------- */
    const step = n => { if (sheet || done) return; const p = pos + n; if (p < 0 || p >= keys.length) return; pos = p; paint(); };
    const go = i => { pos = Math.max(0, Math.min(keys.length - 1, i)); paint(); };
    const run = async id => { if (busy || sheet || done) return; const A = o.actions(cur()).find(a => a.id === id) || ((o.hidden || []).includes(id) ? { id } : null); if (!A || A.disabled) return;   // hidden: panel-only actions (e.g. Save draft)
      busy = true; paintBar(); const k = cur(), at = pos; let res;
      try { res = await o.act(k, id, api); } catch (err) { res = false; ADM.toast('That could not be saved. Please try again.', 'bad'); }
      busy = false; if (!res) { paint(false); return; }
      if (res.count !== false) tally[id] = (tally[id] || 0) + 1;
      if (id === 'skip') skipped.add(k); else skipped.delete(k);
      if (res.undo) undo.push({ k, at, id, fn: res.undo, skip: id === 'skip' });
      if ((res.advance !== false && auto) || id === 'skip') { if (pos < keys.length - 1) { pos++; paint(); } else finish(); } else paint(false); };
    const doUndo = async () => { if (busy || !undo.length) return; const u = undo.pop(); busy = true;
      try { await u.fn(); } catch (e) { ADM.toast('Undo failed.', 'bad'); }
      busy = false; tally[u.id] = Math.max(0, (tally[u.id] || 1) - 1); if (u.skip) skipped.delete(u.k); done = false; $('#fsOver').hidden = true;
      pos = u.at; paint(); ADM.toast('Last decision undone.'); };
    const finish = () => { done = true; const rem = o.remaining ? o.remaining() : null, L = o.labels || {};
      const rows = Object.entries(tally).filter(([k, v]) => v && k !== 'skip').map(([k, v]) => `<div><b>${v}</b><small>${esc(L[k] || k)}</small></div>`).join('');
      const total = Object.entries(tally).filter(([k]) => k !== 'skip').reduce((n, [, v]) => n + v, 0);
      const ov = $('#fsOver'); ov.hidden = false;
      ov.innerHTML = `<div class="a-fs-sum" role="alertdialog" aria-label="Review complete"><h2>${ic('check', 22)} End of the queue</h2>
        <div class="a-fs-tally"><div><b>${total}</b><small>Reviewed</small></div>${rows}<div><b>${skipped.size}</b><small>Skipped</small></div>${rem != null ? `<div><b>${rem}</b><small>${esc(o.remainingLabel || 'Still pending')}</small></div>` : ''}</div>
        <div class="a-fs-sumact">${skipped.size ? `<button class="a-fs-act" data-v="skipped">${ic('skip', 18)}<span>Review skipped (${skipped.size})</span></button>` : ''}
          ${undo.length ? `<button class="a-fs-act ghost" data-v="undo">${ic('undo', 18)}<span>Undo last</span></button>` : ''}<button class="a-fs-act ok" data-v="close"><span>Back to gallery</span></button></div></div>`;
      ov.querySelector('[data-v="close"]').focus(); };
    const close = () => { if (!root.isConnected) return; if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); document.removeEventListener('keydown', key, true); removeEventListener('hashchange', close);
      root.remove(); document.body.classList.remove('a-locked'); o.onClose && o.onClose({ key: cur(), pos, tally }); prevFocus && prevFocus.focus && prevFocus.focus({ preventScroll: true }); };
    const full = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else if (root.requestFullscreen) root.requestFullscreen().catch(() => ADM.toast('Full screen is not available here — the review already fills the window.', 'warn')); };

    /* decision sheet (reject reasons, award choice, override reason …) — a bottom sheet on phones */
    const ask = ({ title, options = [], note = '', placeholder = 'Comment (optional)', ok = 'Confirm', tone = '', require = false, value = '' }) => new Promise(res => {
      const ov = $('#fsOver'); ov.hidden = false; let pick = value || '';
      ov.innerHTML = `<form class="a-fs-sheet" role="dialog" aria-label="${esc(title)}"><h3>${esc(title)}</h3>${note ? `<p>${note}</p>` : ''}
        ${options.length ? `<div class="a-fs-opts">${options.map((x, i) => `<label><input type="radio" name="o" value="${esc(x)}"${pick === x ? ' checked' : ''}><kbd>${i + 1}</kbd>${esc(x)}</label>`).join('')}</div>` : ''}
        <textarea rows="2" placeholder="${esc(placeholder)}" maxlength="300"></textarea><p class="a-fs-err" hidden></p>
        <div class="a-fs-sumact"><button type="button" class="a-fs-act ghost" data-c>Cancel</button><button class="a-fs-act ${tone}">${esc(ok)}</button></div></form>`;
      const f = ov.querySelector('form'), ta = f.querySelector('textarea');
      const end = v => { sheet = null; ov.hidden = true; ov.innerHTML = ''; res(v); };
      sheet = { cancel: () => end(false), submit: () => f.requestSubmit(), pickN: n => { const r = f.querySelectorAll('input[name=o]')[n]; if (r) { r.checked = true; pick = r.value; } } };
      f.onchange = e => { if (e.target.name === 'o') pick = e.target.value; };
      f.onsubmit = e => { e.preventDefault(); const n = ta.value.trim(); if (require && !pick && !n) { const er = f.querySelector('.a-fs-err'); er.hidden = false; er.textContent = options.length ? 'Choose a reason or add a comment.' : 'Please add a reason.'; return; } end({ choice: pick, note: n, text: [pick, n].filter(Boolean).join(' — ') }); };
      f.querySelector('[data-c]').onclick = () => end(false);
      (f.querySelector('input[name=o]') || ta).focus(); });

    /* ---------- keyboard ---------- */
    function key(e) {
      if (!document.body.contains(root)) return;
      if (help && (e.key === 'Escape' || e.key === '?')) { e.preventDefault(); toggleHelp(); return; }
      if (sheet) { if (e.key === 'Escape') { e.preventDefault(); sheet.cancel(); } else if (e.key === 'Enter' && !e.target.matches('textarea,button')) { e.preventDefault(); sheet.submit(); } else if (/^[1-9]$/.test(e.key) && !e.target.matches('textarea')) { e.preventDefault(); sheet.pickN(+e.key - 1); } return; }
      const typing = e.target.matches('input:not([type=checkbox]):not([type=radio]),textarea,select,[contenteditable]');
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (o.onCtrlEnter && !busy) o.onCtrlEnter(api); return; }
      if (typing) { if (e.key === 'Escape') { e.preventDefault(); e.target.blur(); } return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (done) { if (e.key === 'Escape') { e.preventDefault(); close(); } else if (e.key.toLowerCase() === 'u') { e.preventDefault(); doUndo(); } return; }
      const k = e.key;
      if (k === 'ArrowLeft') { e.preventDefault(); step(-1); }
      else if (k === 'ArrowRight') { e.preventDefault(); step(1); }
      else if (k === 'Escape') { e.preventDefault(); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else close(); }
      else if (k === '?') { e.preventDefault(); toggleHelp(); }
      else if (e.repeat) return;                                   // a held key never submits a decision twice
      else if (k.toLowerCase() === 'f') { e.preventDefault(); full(); }
      else if (k.toLowerCase() === 'z') { e.preventDefault(); toggleZoom(); }
      else if (k.toLowerCase() === 'u') { e.preventDefault(); doUndo(); }
      else { const A = o.actions(cur()).find(a => a.key && a.key.toLowerCase() === k.toLowerCase()); if (A) { e.preventDefault(); run(A.id); } }
    }
    const toggleHelp = () => { help = !help; const ov = $('#fsOver'); ov.hidden = !help; if (!help) { ov.innerHTML = ''; return; }
      const H = [['←  →', 'Previous / next'], ...o.help, ['U', 'Undo last decision'], ['F', 'Full screen'], ['Z', 'Fit ↔ actual size'], ['Esc', 'Close dialog or exit'], ['?', 'Show or hide this guide']];
      ov.innerHTML = `<div class="a-fs-help" role="dialog" aria-label="Keyboard shortcuts"><h3>${ic('key', 18)} Keyboard shortcuts</h3><dl>${H.map(([k, t]) => `<dt><kbd>${esc(k)}</kbd></dt><dd>${esc(t)}</dd>`).join('')}</dl><p>Shortcuts are paused while you type in a field.</p><button class="a-fs-act ghost" data-v="help">Close</button></div>`; };
    document.addEventListener('keydown', key, true);
    addEventListener('hashchange', close);                                     // leaving the page always closes the viewer

    root.addEventListener('click', e => { const b = e.target.closest('[data-v],[data-a],[data-go]'); if (!b) return; const v = b.dataset.v;
      if (b.dataset.a) return run(b.dataset.a);
      if (b.dataset.go) return go(+b.dataset.go);
      if (v === 'close') close(); else if (v === 'prev') step(-1); else if (v === 'next') step(1); else if (v === 'undo') doUndo();
      else if (v === 'strip') { strip = !strip; paintStrip(); } else if (v === 'panel') { panelOpen = !panelOpen; paintPanel(); } else if (v === 'help') toggleHelp(); else if (v === 'full') full();
      else if (v === 'zin') zoomTo(Z.s * 1.3); else if (v === 'zout') zoomTo(Z.s / 1.3); else if (v === 'fit') toggleZoom();
      else if (v === 'skipped') { const s = keys.filter(k => skipped.has(k)); keys.length = 0; keys.push(...s); skipped.clear(); done = false; $('#fsOver').hidden = true; pos = 0; paint(); } });
    /* phones: keep the focused mark/comment field above the on-screen keyboard */
    root.addEventListener('focusin', e => { if (innerWidth <= 760 && e.target.matches('input,textarea')) setTimeout(() => e.target.scrollIntoView({ block: 'center', behavior: 'auto' }), 250); });
    root.addEventListener('change', e => { if (e.target.dataset.v === 'auto') { auto = e.target.checked; try { localStorage.setItem(AUTO, auto ? '1' : '0'); } catch (err) {} } });

    const api = { get key() { return cur(); }, get pos() { return pos; }, next: () => { if (pos < keys.length - 1) { pos++; paint(); } else finish(); }, prev: () => step(-1), go, run,
      repaint: () => paint(false), refreshTop: () => { paintTop(); paintBar(); }, close, ask, get busy() { return busy; }, set busy(v) { busy = v; paintBar(); } };
    paint(); root.querySelector('[data-v="close"]').focus();
    return api;
  };
})();
