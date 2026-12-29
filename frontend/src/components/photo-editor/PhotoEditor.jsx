import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { apply, cardSrc, cropBox, free, fresh, geoIdentity, KEYS, LABEL, neutral, plainGeo, prepare, PRESETS, RATIOS, refresh, resample, rotDims, session, suggestGeo, tick, total, withImage, zero, zoomMax } from './engine.js';
import { PeIcon } from './icons.jsx';

/* The shared full-screen photo editor (js/photo-editor.js PE.open) — used by Admin Upload Media, Employee Uploads and the
   Open Competition page. Same markup / classes as the static editor (css/photo-editor.css).
   props: list (photograph items), index, cfg ({ enabled, manual, auto }), onClose(saved) — items are changed in place
   (f.pe) and the caller re-renders. The canvas holds the working pixels (≤ 2560 px) — never the CSS size. */
const CTL = {
  brightness: ['light', 'sun', 'Lightens or darkens the mid-tones'], contrast: ['light', 'contrast', 'Difference between light and dark areas'],
  highlights: ['light', 'high', 'Recovers or brightens the brightest areas'], shadows: ['light', 'shadow', 'Opens up or deepens the darkest areas'],
  vibrance: ['colour', 'vib', 'Boosts muted colours, protects skin tones'], saturation: ['colour', 'sat', 'Intensity of every colour'], warmth: ['colour', 'temp', 'Cooler (blue) or warmer (orange)'] };
const GROUPS = [['auto', 'Auto', 'spark'], ['light', 'Light', 'light'], ['colour', 'Colour', 'colour']];
const LIGHT = ['brightness', 'contrast', 'highlights', 'shadows'], COLOUR = ['vibrance', 'saturation', 'warmth'];
const fmt = v => (v > 0 ? '+' : '') + v;
const clone = o => JSON.parse(JSON.stringify(o));

/** The "Enhanced" badge inside a thumbnail (bottom-left, red). */
export const Badge = ({ f }) => { if (f.peErr || !f.pe) return null; const c = !plainGeo(f.pe.geo), e = !neutral(total(f.pe));
  return c || e ? <span className="pe-tag"><PeIcon n={e ? 'spark' : 'crop'} s={11} />{e && c ? 'Enhanced · Cropped' : e ? 'Enhanced' : 'Cropped'}</span> : null; };

export default function PhotoEditor({ list: list0, index = 0, cfg = { enabled: true, manual: true }, onClose }) {
  const list = (list0 || []).filter(f => f.file);
  const [idx, setIdx] = useState(Math.max(0, Math.min(list.length - 1, index)));
  const [before, setBefore] = useState(false), [busy, setBusy] = useState(''), [, rerender] = useState(0);
  const [mode, setMode] = useState('adjust'), [syncMenu, setSyncMenu] = useState(false), [autoCrop, setAutoCrop] = useState(session.autoCrop);
  const [group, setGroup] = useState(() => matchMedia('(max-width:760px), (max-height:720px)').matches ? 'auto' : 'light');
  const [act, setAct] = useState({ light: 'brightness', colour: 'vibrance' });           // the one slider shown per group on phones
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const drafts = useRef(new Map()), WK = useRef({ src: null, out: null, work: null }), cv = useRef(null), raf = useRef(0), film = useRef(null), x0 = useRef(null), st = useRef(null), ptr = useRef(new Map()), g0 = useRef(null);
  const multi = list.length > 1, cur = list[idx];
  const draft = f => { if (!drafts.current.has(f)) drafts.current.set(f, clone(f.pe)); const x = drafts.current.get(f); if (!x.geo) x.geo = geoIdentity(); return x; };
  const effective = x => drafts.current.get(x) || x.pe;
  const changed = f => drafts.current.has(f) && f.pe && JSON.stringify(drafts.current.get(f)) !== JSON.stringify(f.pe);
  const bump = () => rerender(n => n + 1);

  /* preview: colour on the untouched working pixels → offscreen canvas → rotated into the display canvas. The crop itself is only
     a view (CSS position / size of the canvas inside the frame), so dragging and zooming never re-process pixels. */
  const paint = (b = before) => { cancelAnimationFrame(raf.current); raf.current = requestAnimationFrame(() => { const W = WK.current, c = cv.current; if (!W.src || !c) return;
    const pe = draft(cur), rot = pe.geo.rot || 0, [Rw, Rh] = rotDims(pe);
    if (b) W.work.getContext('2d').putImageData(W.src, 0, 0); else { apply(W.src, W.out, total(pe)); W.work.getContext('2d').putImageData(W.out, 0, 0); }
    if (c.width !== Rw || c.height !== Rh) { c.width = Rw; c.height = Rh; }
    const ctx = c.getContext('2d'); ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (rot) { ctx.translate(Rw / 2, Rh / 2); ctx.rotate(rot * Math.PI / 180); ctx.drawImage(W.work, -pe.W / 2, -pe.H / 2); } else ctx.drawImage(W.work, 0, 0); }); };
  /* the working pixels of the current photograph: the original, resized once to its working size */
  useEffect(() => { let live = true; const f = cur; WK.current = { src: null, out: null, work: null }; setBusy('Loading photograph…');
    (async () => { try { if (!f.pe) await prepare(f, cfg.auto); if (!f.pe) throw new Error('x'); if (!f.pe.geo) f.pe.geo = geoIdentity();
        await withImage(f, async im => { const c = resample(im, f.pe.W, f.pe.H); if (!live || !cv.current) { free(c); return; }
          const work = document.createElement('canvas'); work.width = f.pe.W; work.height = f.pe.H;
          WK.current = { src: c.getContext('2d').getImageData(0, 0, f.pe.W, f.pe.H), out: work.getContext('2d').createImageData(f.pe.W, f.pe.H), work }; free(c); });
        if (live) { setBusy(''); bump(); paint(false); } }
      catch { if (live) setBusy(f.peErr || 'This photograph cannot be edited on this device. The original will be uploaded.'); } })();
    return () => { live = false; }; }, [idx]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { document.body.classList.add('pe-open'); return () => { cancelAnimationFrame(raf.current); free(WK.current.work); WK.current = { src: null, out: null, work: null }; free(cv.current); document.body.classList.remove('pe-open'); }; }, []);
  useEffect(() => { const on = film.current?.querySelector('.on'); if (on) film.current.scrollLeft = on.offsetLeft - film.current.clientWidth / 2 + on.clientWidth / 2; }, [idx]);
  useEffect(() => { const el = st.current; if (!el) return; const ro = new ResizeObserver(() => setStage({ w: el.clientWidth, h: el.clientHeight })); ro.observe(el); return () => ro.disconnect(); }, []);

  const commit = async f => { if (!changed(f)) { drafts.current.delete(f); return; } Object.assign(f.pe, drafts.current.get(f)); drafts.current.delete(f); await refresh(f); };
  const close = async save => {
    if (save) { setBusy('Saving changes…'); for (const f of [...drafts.current.keys()]) await commit(f); }
    else if (list.some(changed) && !window.confirm('Discard the changes you have not applied?')) return;
    onClose?.(!!save); };
  const go = n => { const j = idx + n; if (j < 0 || j >= list.length || busy) return; setBefore(false); setIdx(j); };
  useEffect(() => { const key = e => { if (e.target.matches?.('input[type=range]')) return;
      if (e.key === 'Escape') { if (syncMenu) setSyncMenu(false); else close(false); } else if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1); };
    addEventListener('keydown', key); return () => removeEventListener('keydown', key); });

  const edit = fn => { if (!cur.pe || busy) return; fn(draft(cur)); if (before) setBefore(false); bump(); paint(false); };
  /* geometry changes: no pixel work unless the rotation changes */
  const geo = (fn, repaint) => { if (!cur.pe || busy) return; const d0 = draft(cur); d0.geo = { ...d0.geo, ...fn(d0) }; bump(); if (repaint) paint(); };
  const slide = (k, v) => edit(d => { if (k === 'strength') d.strength = v; else d.manual[k] = v; });
  const applyNow = async () => { if (busy) return; setBusy('Applying…'); await commit(cur); setBusy(''); bump(); };
  /* Sync to All Photos: colour settings, the automatic crop (worked out per photograph), or both */
  const syncAll = async what => { setSyncMenu(false); if (busy || !cur.pe) return; const f = cur, others = list.filter(x => x !== f && x.pe);
    const col = what !== 'crop', crop = what !== 'colour';
    if (col && others.some(x => KEYS.some(q => effective(x).manual[q])) && !window.confirm('Some other photographs already have their own colour adjustments. Replace them with these settings?')) return;
    if (crop && others.some(x => effective(x).geo?.manual) && !window.confirm('Some photographs have a crop you positioned yourself. Replace it with an automatic crop?')) return;
    if (drafts.current.has(f)) { Object.assign(f.pe, drafts.current.get(f)); drafts.current.delete(f); }
    let i = 0; for (const x of [f, ...others]) { setBusy(`Updating photographs… ${++i} of ${others.length + 1}`); drafts.current.delete(x);
      if (col && x !== f) Object.assign(x.pe, { preset: f.pe.preset, strength: f.pe.strength, manual: { ...f.pe.manual } });   // colour only; automatic values stay per photograph
      if (crop) x.pe.geo = suggestGeo(x.pe, x.pe.geo?.rot || 0);                                                             // each photograph's own orientation and centre
      await refresh(x); await tick(); }
    setBusy(''); bump(); paint(false); };

  const d = cur?.pe ? draft(cur) : { ...fresh(false), geo: geoIdentity(), W: 1, H: 1, w0: 1, h0: 1 };
  const row = k => { const [, ic, tip] = CTL[k], v = d.manual[k];
    return <div key={k} className={`pe-ctl c-${k}${v ? ' set' : ''}${act[CTL[k][0]] === k ? ' act' : ''}`}><span className="pe-ci" title={tip}><PeIcon n={ic} s={16} /></span><b>{LABEL[k]}</b><output>{fmt(v)}</output>
      <button type="button" className="pe-rz" aria-label={'Reset ' + LABEL[k]} title={'Reset ' + LABEL[k]} onClick={() => edit(x => { x.manual[k] = 0; })}><PeIcon n="undo" s={13} /></button>
      <input type="range" min="-100" max="100" step="1" value={v} aria-label={LABEL[k]} title={tip} onChange={e => slide(k, +e.target.value)} /></div>; };
  const picks = keys => <div className="pe-msel" role="tablist">{keys.map(k => <button key={k} type="button" className={`c-${k}${act[CTL[k][0]] === k ? ' on' : ''}`} onClick={() => setAct(a => ({ ...a, [CTL[k][0]]: k }))}>
    <PeIcon n={CTL[k][1]} s={15} /><span>{LABEL[k]}</span><em>{fmt(d.manual[k])}</em></button>)}</div>;
  if (!cur) return null;

  /* the view: the crop frame fitted into the stage; the canvas (whole rotated photograph) is positioned behind it */
  const crop = mode === 'crop' && !before, box = cropBox(d), pad = crop ? (stage.w < 500 ? 22 : 40) : (stage.w < 500 ? 6 : 12);
  const aw = Math.max(1, stage.w - pad * 2), ah = Math.max(1, stage.h - pad * 2), kf = Math.min(aw / box.w, ah / box.h);
  const fw = box.w * kf, fh = box.h * kf, view = { width: fw, height: fh };
  const canvasStyle = { width: box.Rw * kf, height: box.Rh * kf, left: -box.x * kf, top: -box.y * kf };
  const zmax = zoomMax(d), zPct = Math.round((d.geo.zoom || 1) * 100);
  const setZoom = z => geo(x => ({ zoom: Math.max(1, Math.min(zmax, z)), manual: true }));
  /* drag the photograph within the frame (one pointer) and pinch to zoom (two pointers) */
  const down = e => { if (!crop) { if (e.pointerType !== 'mouse') x0.current = e.clientX; return; }
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* not an active pointer */ } ptr.current.set(e.pointerId, [e.clientX, e.clientY]);
    const P = [...ptr.current.values()]; g0.current = { cx: d.geo.cx, cy: d.geo.cy, zoom: d.geo.zoom || 1, at: P[0], dist: P.length > 1 ? Math.hypot(P[0][0] - P[1][0], P[0][1] - P[1][1]) : 0 }; };
  const move = e => { if (!crop || !ptr.current.has(e.pointerId) || !g0.current) return; ptr.current.set(e.pointerId, [e.clientX, e.clientY]); const P = [...ptr.current.values()], s = g0.current;
    if (P.length > 1 && s.dist) return setZoom(s.zoom * Math.hypot(P[0][0] - P[1][0], P[0][1] - P[1][1]) / s.dist);
    const dx = (P[0][0] - s.at[0]) / kf, dy = (P[0][1] - s.at[1]) / kf;
    geo(() => ({ cx: Math.max(0, Math.min(1, s.cx - dx / box.Rw)), cy: Math.max(0, Math.min(1, s.cy - dy / box.Rh)), manual: true })); };
  const up = e => { if (!crop) { if (x0.current == null) return; const dx = e.clientX - x0.current; x0.current = null; if (Math.abs(dx) > 60) go(dx < 0 ? 1 : -1); return; }
    ptr.current.delete(e.pointerId); if (!ptr.current.size) { g0.current = null; const b = cropBox(d), cx = (b.x + b.w / 2) / b.Rw, cy = (b.y + b.h / 2) / b.Rh; geo(() => ({ cx, cy })); }   // keep the centre inside after a drag
    else { const P = [...ptr.current.values()]; g0.current = { cx: d.geo.cx, cy: d.geo.cy, zoom: d.geo.zoom || 1, at: P[0], dist: 0 }; } };
  const rotate = step => geo(x => { const rot = ((x.geo.rot || 0) + step + 360) % 360; return x.geo.ratio === 'original' ? { rot, zoom: 1, cx: 0.5, cy: 0.5 } : suggestGeo(x, rot); }, true);
  const pickRatio = r => geo(x => r === 'original' ? { ratio: 'original', zoom: 1, cx: 0.5, cy: 0.5, manual: true } : { ratio: r, zoom: 1, cx: 0.5, cy: 0.5, manual: true });
  const toggleAuto = () => { const v = !autoCrop; session.autoCrop = v; setAutoCrop(v); if (v && d.geo.ratio === 'original') geo(x => suggestGeo(x, x.geo.rot || 0)); };

  const cropPanel = <section className="pe-crop" aria-label="Crop">
    <div className="pe-ratios" role="radiogroup" aria-label="Photograph shape">{RATIOS.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={d.geo.ratio === k} className={'pe-ratio r-' + k.replace(':', '') + (d.geo.ratio === k ? ' on' : '')} onClick={() => pickRatio(k)}>
      <i className="pe-ri" aria-hidden="true" /><b>{l.split(' ')[0]}</b><small>{k === 'original' ? 'Keep as taken' : l.split(' ')[1]}</small></button>)}</div>
    <label className="pe-autoc"><input type="checkbox" checked={autoCrop} onChange={toggleAuto} /><span className="pe-sw" aria-hidden="true" /><span><b>Auto Crop</b><small>Suggest 4:3 for landscape and 3:4 for portrait photographs</small></span></label>
    <div className={'pe-zoom' + (d.geo.ratio === 'original' && zmax <= 1 ? '' : '')}><button type="button" className="pe-ib sm" aria-label="Zoom out" disabled={(d.geo.zoom || 1) <= 1} onClick={() => setZoom((d.geo.zoom || 1) - 0.1)}><PeIcon n="zout" s={17} /></button>
      <input type="range" min="100" max={Math.round(zmax * 100)} step="1" value={zPct} aria-label="Zoom" disabled={zmax <= 1} onChange={e => setZoom(+e.target.value / 100)} />
      <button type="button" className="pe-ib sm" aria-label="Zoom in" disabled={(d.geo.zoom || 1) >= zmax} onClick={() => setZoom((d.geo.zoom || 1) + 0.1)}><PeIcon n="zin" s={17} /></button><output>{zPct}%</output></div>
    <div className="pe-cbtns"><button type="button" className="pe-chip" onClick={() => rotate(-90)} aria-label="Rotate left"><PeIcon n="rotl" s={15} /><span>Rotate left</span></button>
      <button type="button" className="pe-chip" onClick={() => rotate(90)} aria-label="Rotate right"><PeIcon n="rotr" s={15} /><span>Rotate right</span></button>
      <button type="button" className="pe-chip" onClick={() => geo(x => suggestGeo(x, x.geo.rot || 0))}><PeIcon n="undo" s={14} /><span>Reset Crop</span></button></div>
    <p className="pe-cnote">Drag the photograph to position it{matchMedia('(pointer:coarse)').matches ? ' · pinch to zoom' : ''}. Nothing is cut until you save.</p>
    <button type="button" className="pe-b apply pe-capply" onClick={applyNow}><PeIcon n="crop" s={16} />Apply Crop</button></section>;

  return createPortal(<div className="pe-bg" role="dialog" aria-modal="true" aria-label="Photo editor">
    <div className={'pe' + (crop ? ' m-crop' : '')}>
      <header className="pe-top"><button type="button" className="pe-ib" aria-label="Close editor" autoFocus onClick={() => close(false)}><PeIcon n="x" s={20} /></button><b className="pe-count" aria-live="polite">{multi ? `${idx + 1} of ${list.length}` : 'Edit photograph'}</b>
        <div className="pe-top-c"><button type="button" className={'pe-tb' + (before ? ' on' : '')} aria-pressed={before} onClick={() => { const b = !before; setBefore(b); paint(b); }}><PeIcon n="split" s={16} /><span>Before / After</span></button></div>
        <span className="pe-nav pe-dsk">{multi && <><button type="button" className="pe-ib" aria-label="Previous photograph" disabled={idx === 0} onClick={() => go(-1)}><PeIcon n="l" s={20} /></button>
          <button type="button" className="pe-ib" aria-label="Next photograph" disabled={idx >= list.length - 1} onClick={() => go(1)}><PeIcon n="r" s={20} /></button></>}</span></header>
      <div className="pe-main"><div className={'pe-stage' + (crop ? ' cropping' : '')} ref={st} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <div className={'pe-view' + (crop ? ' crop' : '')} style={view}><canvas ref={cv} className="pe-cv" aria-label="Photograph preview" style={canvasStyle} />
            {crop && <i className="pe-mask" aria-hidden="true"><b /><b /><b /><b /></i>}</div>
          <span className="pe-ba-tag" hidden={!before}>Before</span><span className="pe-busy" hidden={!busy}>{busy}</span></div>
        <aside className="pe-panel">
          <div className="pe-modes" role="tablist" aria-label="Editing mode">{[['adjust', 'Adjust', 'adjust'], ['crop', 'Crop', 'crop']].map(([k, l, ic]) =>
            <button key={k} type="button" role="tab" aria-selected={mode === k} className={mode === k ? 'on' : ''} onClick={() => { setMode(k); if (before) { setBefore(false); paint(false); } }}><PeIcon n={ic} s={16} />{l}</button>)}</div>
          {mode === 'crop' ? cropPanel : <>
          <div className="pe-hero"><button type="button" className={'pe-auto' + (d.preset !== 'original' ? ' on' : '')} aria-pressed={d.preset !== 'original'} onClick={() => edit(x => { x.preset = 'auto'; x.strength = 100; })}><PeIcon n="wand" s={17} /><span>Auto Enhance</span></button>
            <button type="button" className="pe-orig" onClick={() => edit(x => Object.assign(x, { preset: 'original', strength: 100, manual: zero(), geo: { ...geoIdentity() } }))} title="Removes colour changes and the crop"><PeIcon n="undo" s={16} /><span>Restore Original</span></button></div>
          <div className="pe-presets" role="radiogroup" aria-label="Enhancement preset">{PRESETS.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={d.preset === k} className={d.preset === k ? 'on' : ''} onClick={() => edit(x => { x.preset = k; })}>{l}</button>)}</div>
          <div className="pe-cats" role="tablist" aria-label="Adjustments">{GROUPS.map(([k, l, ic]) => <button key={k} type="button" role="tab" aria-selected={group === k} className={`g-${k}${group === k ? ' on' : ''}`} onClick={() => setGroup(k)}><PeIcon n={ic} s={16} />{l}</button>)}</div>
          <div className="pe-groups">
            <section className={'pe-g g-light' + (group === 'light' ? ' on' : '')}><h4><PeIcon n="light" s={13} />Light</h4>{picks(LIGHT)}{LIGHT.map(row)}</section>
            <section className={'pe-g g-colour' + (group === 'colour' ? ' on' : '')}><h4><PeIcon n="colour" s={13} />Colour</h4>{picks(COLOUR)}{COLOUR.map(row)}</section>
            <section className={'pe-g g-auto' + (group === 'auto' ? ' on' : '')}><h4><PeIcon n="spark" s={13} />Enhancement</h4>
              <div className={'pe-ctl c-strength' + (d.preset === 'original' ? ' off' : '')}><span className="pe-ci" title="How strongly the automatic enhancement is applied"><PeIcon n="wand" s={16} /></span><b>Auto Enhance strength</b><output>{d.strength}%</output>
                <button type="button" className="pe-rz" aria-label="Reset strength" title="Reset strength" onClick={() => edit(x => { x.strength = 100; })}><PeIcon n="undo" s={13} /></button>
                <input type="range" min="0" max="150" step="1" value={d.strength} disabled={d.preset === 'original'} aria-label="Auto Enhance strength" onChange={e => slide('strength', +e.target.value)} /></div></section>
          </div></>}
          <div className="pe-acts">{mode !== 'crop' && <button type="button" className="pe-b apply" onClick={applyNow}><PeIcon n="check" s={16} /><span className="pe-dsk">Apply to Current Photo</span><span className="pe-mob">Apply</span></button>}
            {multi && <span className="pe-syncw"><button type="button" className="pe-b sync" aria-haspopup="menu" aria-expanded={syncMenu} onClick={() => setSyncMenu(!syncMenu)}><PeIcon n="sync" s={16} /><span className="pe-dsk">Sync to All Photos</span><span className="pe-mob">Sync All</span></button>
              {syncMenu && <span className="pe-syncm" role="menu"><button type="button" role="menuitem" onClick={() => syncAll('colour')}><PeIcon n="colour" s={15} />Colour adjustments</button>
                <button type="button" role="menuitem" onClick={() => syncAll('crop')}><PeIcon n="crop" s={15} />Automatic crop</button><button type="button" role="menuitem" onClick={() => syncAll('both')}><PeIcon n="sync" s={15} />Both</button></span>}</span>}
            <button type="button" className="pe-b pri pe-mob" onClick={() => close(true)}><PeIcon n="check" s={16} />Done</button></div>
          <a className="pe-help" href={'/employee-guide#step-' + (mode === 'crop' ? 9 : 8)} target="_blank" rel="noopener noreferrer">{mode === 'crop' ? 'How to crop photographs' : 'How to enhance photographs'} ↗</a>
        </aside></div>
      <footer className={'pe-foot' + (multi ? '' : ' solo')}>{multi ? <div className="pe-film" ref={film} role="listbox" aria-label="Selected photographs">{list.map((x, i) =>
          <button key={x.id ?? i} type="button" role="option" aria-selected={i === idx} className={i === idx ? 'on' : ''} aria-label={'Photograph ' + (i + 1)} onClick={() => { if (i !== idx && !busy) { setBefore(false); setIdx(i); } }}>
            <img src={cardSrc(x)} alt="" />{x.pe && (!neutral(total(effective(x))) || !plainGeo(effective(x).geo)) && <span className="pe-tag"><PeIcon n={!plainGeo(effective(x).geo) ? 'crop' : 'spark'} s={9} /></span>}</button>)}</div> : <span />}
        <button type="button" className="pe-b pri pe-dsk" onClick={() => close(true)}><PeIcon n="check" s={16} />Save Changes</button></footer></div>
  </div>, document.body);
}

/* ---------- the bulk toolbar shared by every upload screen (PE.toolbar) ----------
   lead = Add Photos / Take Photo buttons (always first), then — where enhancement is allowed and photographs are selected —
   Auto Enhance All, Restore All Originals, the selection count, Select All and Remove Selected. */
export function PeToolbar({ files, cfg, busy, lead, extra, onAll, onRestore, onSelect, onRemove, onCancel }) {
  const enh = cfg.enabled && files.length;
  if (!enh && !lead && !busy) return null;
  const sel = files.filter(f => f.peSel).length, all = sel && sel === files.length;
  return <div className={'pe-bar' + (busy ? ' busy' : '')} role="toolbar" aria-label="Photographs">{busy
    ? <><span className="pe-prog" role="status"><PeIcon n="wand" s={15} />{busy[2] || 'Enhancing photographs'}… {busy[0]} of {busy[1]}</span><button type="button" className="pe-chip" onClick={onCancel}>Cancel</button></>
    : <>{lead}{enh ? <><button type="button" className="pe-auto sm" onClick={onAll}><PeIcon n="wand" s={15} /><span>Auto Enhance All</span></button><button type="button" className="pe-orig sm" onClick={onRestore}><PeIcon n="undo" s={15} /><span>Restore All Originals</span></button>
        <span className="pe-sep" />{sel > 0 && <span className="pe-cnt"><b>{sel}</b> of {files.length} selected</span>}
        <button type="button" className="pe-chip" aria-pressed={!!all} onClick={() => onSelect(!all)}><PeIcon n="check" s={14} />{all ? 'Clear selection' : 'Select All'}</button>
        {sel > 0 && <button type="button" className="pe-chip danger" onClick={onRemove}><PeIcon n="x" s={13} />Remove Selected ({sel})</button>}</> : <span className="pe-sep" />}{extra}</>}</div>;
}

/* ---------- the photograph card shared by every upload screen (PE.card) ----------
   o: cfg, locked, open (aria verb), removable, status { text, tone }, progress (0–100 | null), caption { value, show, onChange },
      note { text, bad }, actions (node), flat; handlers onOpen, onSelect, onRemove */
export function PhotoCard({ f, cfg = { enabled: false }, locked, open = 'Open', removable, status, progress, caption, note, actions, flat, onOpen, onSelect, onRemove }) {
  const ready = f.state === 'ready', sel = !!f.peSel && ready;
  return <figure className={`pc s-${f.state}${sel ? ' sel' : ''}${flat ? ' flat' : ''}`} data-id={f.id}>
    {!flat && <div className="pc-ph"><button type="button" className="pc-im" aria-label={`${open} ${f.name}`} disabled={!f.thumb} onClick={() => onOpen?.(f)}>
        {f.thumb ? <><img src={cardSrc(f)} alt="" loading="lazy" decoding="async" /><Badge f={f} /></> : <span className="pc-ph0"><PeIcon n="wand" s={22} /></span>}</button>
      {cfg.enabled && ready && !locked && <label className="pc-sel" title="Select"><input type="checkbox" checked={sel} aria-label={'Select ' + f.name} onChange={e => onSelect?.(f, e.target.checked)} /><i><PeIcon n="check" s={12} /></i></label>}
      {removable && <button type="button" className="pc-x" aria-label={'Remove ' + f.name} title="Remove" onClick={() => onRemove?.(f)}><PeIcon n="x" s={13} /></button>}
      {status && <span className={`pc-st t-${status.tone || 'mute'}`}>{status.text}</span>}
      {f.peErr && <span className="pc-st t-warn pc-st2" title={f.peErr}>Original used</span>}
      {progress != null && <span className="pc-prog"><i style={{ width: progress + '%' }} /></span>}</div>}
    <figcaption className="pc-body">{caption && caption.show ? <label className="pc-cap"><span className="pc-cap-h"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10" /></svg>Caption<em>Optional</em></span>
        <input value={caption.value || ''} placeholder="Add a caption..." maxLength={200} aria-label={'Caption for ' + f.name} onChange={e => caption.onChange?.(e.target.value)} /></label>
      : <b className="pc-name" title={f.name}>{f.name}</b>}
      {note?.text && <small className={'pc-note' + (note.bad ? ' bad' : '')}>{note.text}</small>}
      {actions && <span className="pc-acts">{actions}</span>}</figcaption></figure>;
}
