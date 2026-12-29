import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Ic } from './ui.jsx';

/* PhotoReviewer — the reusable full-screen review screen (approvals, selection rounds, scoring, winners), as in the static
   admin (js/admin/admin-photo-review.js). The caller supplies the queue and the workflow; this supplies the screen,
   navigation, zoom / pan / pinch, swipe, preloading, keyboard shortcuts, undo, the decision sheet and the summary.
   props: title, sub, keys, index, item(k) → { src, thumb, label, cat, mark, badges(node) }, actions(k) → [{ id, label, icon, tone, key, disabled, on }],
          act(k, id, api) → Promise<false | { advance?, undo?(), count? }>, panel?(k, api) → node, progress?() → { done, total, label },
          remaining?() → number, labels, help: [[key, text]], onClose({ key, pos }) . Swipes only navigate. */
const AUTO = 'slic.admin.autoAdvance';
const LS = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* preference */ } } };

export default function FsReviewer(o) {
  const { keys } = o;
  const [pos, setPos] = useState(Math.max(0, Math.min(keys.length - 1, o.index || 0)));
  const [busy, setBusy] = useState(false), [strip, setStrip] = useState(false), [help, setHelp] = useState(false), [sheet, setSheet] = useState(null), [done, setDone] = useState(false);
  const [panelOpen, setPanelOpen] = useState(o.panelOpen ?? innerWidth > 760);
  const [auto, setAuto] = useState(LS.get(AUTO) !== '0');
  const [Z, setZ] = useState({ s: 1, x: 0, y: 0 }), [shown, setShown] = useState(null), [, tick] = useState(0);
  const undo = useRef([]), tally = useRef({}), skipped = useRef(new Set()), root = useRef(null), img = useRef(null), stage = useRef(null), prevFocus = useRef(document.activeElement);
  const cur = keys[pos], it = o.item(cur) || {};
  const refresh = () => tick(n => n + 1);

  // thumbnail first, full resolution when it arrives; preload neighbours
  useEffect(() => {
    setZ({ s: 1, x: 0, y: 0 }); setShown({ src: it.thumb || it.src, loading: true });
    const full = new Image(); let live = true;
    full.onload = () => live && setShown({ src: it.src, loading: false }); full.onerror = () => live && setShown(s => ({ ...s, loading: false })); full.src = it.src;
    [pos + 1, pos + 2, pos - 1].forEach(i => { const n = keys[i] && o.item(keys[i]); if (n) new Image().src = n.src; });
    return () => { live = false; };
  }, [cur]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { document.body.classList.add('a-locked'); return () => { document.body.classList.remove('a-locked'); prevFocus.current?.focus?.({ preventScroll: true }); }; }, []);

  const close = useCallback(() => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); o.onClose?.({ key: keys[pos], pos }); }, [pos]);   // eslint-disable-line react-hooks/exhaustive-deps
  const step = n => { if (sheet || done) return; const p = pos + n; if (p < 0 || p >= keys.length) return; setPos(p); };
  const ask = q => new Promise(res => setSheet({ ...q, pick: q.value || '', note: '', err: '', res }));
  const api = { ask, refresh };

  const finish = () => setDone(true);
  const run = async id => {
    if (busy || sheet || done) return;
    const A = o.actions(cur).find(a => a.id === id); if (!A || A.disabled) return;
    setBusy(true); const k = cur, at = pos; let res;
    try { res = await o.act(k, id, api); } catch { res = false; }
    setBusy(false); if (!res) { refresh(); return; }
    if (res.count !== false) tally.current[id] = (tally.current[id] || 0) + 1;
    if (id === 'skip') skipped.current.add(k); else skipped.current.delete(k);
    if (res.undo) undo.current.push({ k, at, id, fn: res.undo, skip: id === 'skip' });
    if ((res.advance !== false && auto) || id === 'skip') { if (pos < keys.length - 1) setPos(pos + 1); else finish(); } else refresh();
  };
  const doUndo = async () => {
    if (busy || !undo.current.length) return; const u = undo.current.pop(); setBusy(true);
    try { await u.fn(); } catch { /* reported by the caller */ }
    setBusy(false); tally.current[u.id] = Math.max(0, (tally.current[u.id] || 1) - 1); if (u.skip) skipped.current.delete(u.k); setDone(false); setPos(u.at); refresh();
  };
  const full = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else root.current.requestFullscreen?.().catch(() => {}); };
  const fitRatio = () => img.current?.naturalWidth ? img.current.getBoundingClientRect().width / Z.s / img.current.naturalWidth : 1;
  const zoomTo = s => setZ(z => { const n = Math.max(1, Math.min(8, s)); return n === 1 ? { s: 1, x: 0, y: 0 } : { ...z, s: n }; });
  const toggleZoom = () => zoomTo(Z.s > 1 ? 1 : Math.max(1.6, 1 / (fitRatio() || 1)));

  // keyboard
  useEffect(() => {
    const key = e => {
      if (help && (e.key === 'Escape' || e.key === '?')) { e.preventDefault(); setHelp(false); return; }
      if (sheet) { if (e.key === 'Escape') { e.preventDefault(); sheet.res(false); setSheet(null); }
        else if (/^[1-9]$/.test(e.key) && !e.target.matches?.('textarea')) { e.preventDefault(); const x = (sheet.options || [])[+e.key - 1]; if (x) setSheet(s => ({ ...s, pick: x })); } return; }
      if (e.target.matches?.('input:not([type=checkbox]):not([type=radio]),textarea,select')) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      else if (e.key === '?') setHelp(true); else if (e.key.toLowerCase() === 'u') doUndo(); else if (e.key.toLowerCase() === 'z') toggleZoom(); else if (e.key.toLowerCase() === 'f') full();
      else { const a = o.actions(cur).find(x => x.key && x.key === e.key.toLowerCase()); if (a) { e.preventDefault(); run(a.id); } }
    };
    document.addEventListener('keydown', key, true); return () => document.removeEventListener('keydown', key, true);
  });

  // pointer: pan when zoomed, pinch, swipe to navigate
  const P = useRef(new Map()), g = useRef(null);
  const down = e => { if (e.target.closest('button')) return; stage.current.setPointerCapture(e.pointerId); P.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...P.current.values()]; g.current = pts.length === 2 ? { pinch: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), s: Z.s } : { x: e.clientX, y: e.clientY, ox: Z.x, oy: Z.y, t: Date.now() }; };
  const move = e => { if (!P.current.has(e.pointerId) || !g.current) return; P.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); const pts = [...P.current.values()], G = g.current;
    if (G.pinch && pts.length === 2) zoomTo(G.s * Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) / G.pinch);
    else if (!G.pinch && Z.s > 1) setZ(z => ({ ...z, x: G.ox + e.clientX - G.x, y: G.oy + e.clientY - G.y })); };
  const up = e => { if (!P.current.has(e.pointerId)) return; P.current.delete(e.pointerId); const G = g.current;
    if (G && !G.pinch && Z.s === 1 && P.current.size === 0) { const dx = e.clientX - G.x, dy = e.clientY - G.y; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - G.t < 800) step(dx < 0 ? 1 : -1); }
    if (!P.current.size) g.current = null; };

  const A = o.actions(cur), p = o.progress?.();
  const T = Object.entries(tally.current).filter(([k, v]) => v && k !== 'skip'), total = T.reduce((n, [, v]) => n + v, 0), rem = o.remaining?.();
  return createPortal(<div className={'a-fs' + (panelOpen ? '' : ' no-panel')} role="dialog" aria-modal="true" aria-label={o.title} ref={root}>
    <header className="a-fs-top"><button className="a-fs-btn" aria-label="Exit review" title="Exit (Esc)" onClick={close}><Ic n="back" s={20} /><span>Exit</span></button>
      <div className="a-fs-t"><b>{o.title}</b><small>{[o.sub, it.cat].filter(Boolean).join(' · ')}</small></div><span className="a-fs-pos" aria-live="polite">{pos + 1} / {keys.length}</span>
      <span className="a-fs-prog">{p && <><i><b style={{ width: (p.total ? Math.round(p.done / p.total * 100) : 0) + '%' }} /></i><small>{p.label || `${p.done} of ${p.total} reviewed`}</small></>}</span>
      <label className="a-fs-auto" title="Move to the next item after each decision"><input type="checkbox" checked={auto} onChange={e => { setAuto(e.target.checked); LS.set(AUTO, e.target.checked ? '1' : '0'); }} /><span>Auto advance</span></label>
      <button className="a-fs-btn icon" aria-label="Thumbnails" title="Thumbnails" onClick={() => setStrip(!strip)}><Ic n="strip" s={19} /></button>
      <button className="a-fs-btn icon" aria-label={o.panel ? 'Show or hide the panel' : 'Show or hide details'} title="Details" onClick={() => setPanelOpen(!panelOpen)}><Ic n={o.panel ? 'list' : 'info'} s={19} /></button>
      <button className="a-fs-btn icon hide-m" aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" onClick={() => setHelp(true)}><Ic n="key" s={19} /></button>
      <button className="a-fs-btn icon hide-m" aria-label="Full screen" title="Full screen (F)" onClick={full}><Ic n="full" s={19} /></button></header>
    <div className="a-fs-main"><div className={'a-fs-stage' + (Z.s > 1 ? ' zoomed' : '')} ref={stage} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={toggleZoom}
        onWheel={e => { if (!e.ctrlKey && Z.s === 1) return; zoomTo(Z.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15)); }}>
        <img className={'a-fs-img' + (shown?.loading ? ' swap' : '')} ref={img} src={shown?.src} alt={it.label || ''} draggable="false" style={{ transform: Z.s === 1 ? '' : `translate(${Z.x}px,${Z.y}px) scale(${Z.s})` }} />
        <span className="a-fs-load" hidden={!shown?.loading} />
        <button className="a-fs-nav prev" aria-label="Previous (Left arrow)" disabled={pos === 0} onClick={() => step(-1)}><Ic n="back" s={26} /></button>
        <button className="a-fs-nav next" aria-label="Next (Right arrow)" disabled={pos >= keys.length - 1} onClick={() => step(1)}><Ic n="next" s={26} /></button>
        <div className="a-fs-zoom"><button aria-label="Zoom out" onClick={() => zoomTo(Z.s / 1.4)}><Ic n="zoomout" s={17} /></button>
          <button aria-label="Fit to screen or actual size (Z)" onClick={toggleZoom}>{Z.s === 1 ? 'Fit' : Math.round(Z.s * fitRatio() * 100) + '%'}</button>
          <button aria-label="Zoom in" onClick={() => zoomTo(Z.s * 1.4)}><Ic n="zoomin" s={17} /></button></div>
        <span className="a-fs-badges">{it.badges}</span></div>
      <aside className="a-fs-panel" aria-label="Details">{panelOpen && (o.panel ? o.panel(cur, api) : <div className="a-fs-info">{it.info}</div>)}</aside></div>
    {strip && <div className="a-fs-strip">{keys.map((k, i) => { const x = o.item(k) || {}; return <button key={k} className={i === pos ? 'on' : ''} aria-label={'Item ' + (i + 1)} onClick={() => setPos(i)}>
      <img src={x.thumb || x.src} alt="" loading="lazy" />{x.mark && <i className={x.mark} />}</button>; })}</div>}
    <footer className="a-fs-bar"><button className="a-fs-act ghost" aria-label="Previous" disabled={pos === 0} onClick={() => step(-1)}><Ic n="back" /><span>Previous</span></button>
      <span className="a-fs-acts">{A.map(a => <button key={a.id} className={`a-fs-act ${a.tone || ''}${a.on ? ' on' : ''}`} disabled={a.disabled || busy} title={(a.hint || a.label) + (a.key ? ` (${a.key.toUpperCase()})` : '')} onClick={() => run(a.id)}>
        {a.icon && <Ic n={a.icon} s={19} />}<span>{a.label}</span>{a.key && <kbd>{a.key.toUpperCase()}</kbd>}</button>)}</span>
      {undo.current.length > 0 && <button className="a-fs-act ghost" title="Undo the last decision (U)" disabled={busy} onClick={doUndo}><Ic n="undo" /><span>Undo</span></button>}
      <button className="a-fs-act ghost" aria-label="Next" disabled={pos >= keys.length - 1} onClick={() => step(1)}><span>Next</span><Ic n="next" /></button></footer>
    {(done || sheet || help) && <div className="a-fs-over">
      {sheet ? <form className="a-fs-sheet" role="dialog" aria-label={sheet.title} onSubmit={e => { e.preventDefault(); const n = sheet.note.trim();
          if (sheet.require && !sheet.pick && !n) { setSheet({ ...sheet, err: (sheet.options || []).length ? 'Choose a reason or add a comment.' : 'Please add a reason.' }); return; }
          sheet.res({ choice: sheet.pick, note: n, text: [sheet.pick, n].filter(Boolean).join(' — ') }); setSheet(null); }}>
        <h3>{sheet.title}</h3>{sheet.note0 && <p>{sheet.note0}</p>}
        {(sheet.options || []).length > 0 && <div className="a-fs-opts">{sheet.options.map((x, i) => <label key={x}><input type="radio" name="o" checked={sheet.pick === x} onChange={() => setSheet({ ...sheet, pick: x })} /><kbd>{i + 1}</kbd>{x}</label>)}</div>}
        <textarea rows={2} placeholder={sheet.placeholder || 'Comment (optional)'} maxLength={300} value={sheet.note} onChange={e => setSheet({ ...sheet, note: e.target.value, err: '' })} />
        <p className="a-fs-err" hidden={!sheet.err}>{sheet.err}</p>
        <div className="a-fs-sumact"><button type="button" className="a-fs-act ghost" onClick={() => { sheet.res(false); setSheet(null); }}>Cancel</button><button className={'a-fs-act ' + (sheet.tone || '')}>{sheet.ok || 'Confirm'}</button></div></form>
      : help ? <div className="a-fs-sum" role="dialog" aria-label="Keyboard shortcuts"><h2>Keyboard shortcuts</h2><div className="a-fs-keys">
          {[['←  →', 'Previous / next'], ...(o.help || []), ['U', 'Undo the last decision'], ['Z', 'Fit / actual size'], ['F', 'Full screen'], ['Esc', 'Exit']].map(([k, t]) => <p key={k}><kbd>{k}</kbd>{t}</p>)}</div>
          <div className="a-fs-sumact"><button className="a-fs-act ok" onClick={() => setHelp(false)}>Close</button></div></div>
      : <div className="a-fs-sum" role="alertdialog" aria-label="Review complete"><h2><Ic n="check" s={22} /> End of the queue</h2>
          <div className="a-fs-tally"><div><b>{total}</b><small>Reviewed</small></div>{T.map(([k, v]) => <div key={k}><b>{v}</b><small>{(o.labels || {})[k] || k}</small></div>)}
            <div><b>{skipped.current.size}</b><small>Skipped</small></div>{rem != null && <div><b>{rem}</b><small>{o.remainingLabel || 'Still pending'}</small></div>}</div>
          <div className="a-fs-sumact">{undo.current.length > 0 && <button className="a-fs-act ghost" onClick={doUndo}><Ic n="undo" /><span>Undo last</span></button>}
            <button className="a-fs-act ok" autoFocus onClick={close}><span>Back to gallery</span></button></div></div>}
    </div>}
  </div>, document.body);
}
