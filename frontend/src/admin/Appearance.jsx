import { useState } from 'react';
import { api } from '../services/api.js';
import { THEMES } from '../public/theme.js';
import { hiStyle } from '../utils/format.js';
import { colours, lookTheme } from './model.js';
import { publicUrl } from './Qr.jsx';
import { Ic, useUi } from './ui.jsx';

/* AppearanceSettings — one editor for events and competitions (workspace Appearance tab, creation wizard step 3), as in the
   static admin (js/admin/admin-appearance.js): Standard theme (preset cards) · Custom colours (grouped swatches with contrast
   warnings) · Header image (uploaded through the API). The title is always the record's name; words can be highlighted.
   r.look is edited through set(r => …). */
const PRESETS = [
  ['SLIC Classic', { title: '#084C61', hi: '#EF4056', gA: '#D9F1FA', gB: '#FFF0F2', sub: '#52778B', eye: '#146C91', btn: '' }],
  ['Ocean Blue', { title: '#0A3550', hi: '#EF4056', gA: '#D3ECF7', gB: '#F5FAFC', sub: '#52778B', eye: '#146C91', btn: '#146C91' }],
  ['Turquoise', { title: '#084C61', hi: '#00838F', gA: '#CDEEFB', gB: '#F5FBFD', sub: '#52778B', eye: '#0A8FA3', btn: '#00A5B5' }],
  ['Evening Navy', { title: '#FFFFFF', hi: '#5FCFE0', gA: '#0F3A5C', gB: '#0A2740', sub: '#C5D6E3', eye: '#8FDDEB', btn: '#146C91' }],
  ['Festive Green', { title: '#F9FBFC', hi: '#FF8A94', gA: '#174B3A', gB: '#113A2D', sub: '#CBDCD2', eye: '#A3DCD8', btn: '#E04654' }],
  ['Soft Lavender', { title: '#3B2A6B', hi: '#D92842', gA: '#ECE6FA', gB: '#FFF0F2', sub: '#5E5A7A', eye: '#6A4FB3', btn: '#5B3FA6' }]
];
const GROUPS = [['Background', [['gA', 'Gradient start'], ['gB', 'Gradient end']]], ['Text', [['title', 'Heading'], ['hi', 'Highlighted words'], ['sub', 'Description']]], ['Actions', [['btn', 'Button']]]];
const HEX = /^#[0-9a-f]{6}$/i;
const lum = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [.2126, .7152, .0722][i], 0); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const worst = (f, c) => Math.min(ratio(f, c.gA), ratio(f, c.gB));
export const issuesOf = (L, rec) => { if (L.mode !== 'custom') return []; const c = L.c, out = [];
  if (![c.title, c.hi, c.sub, c.gA, c.gB].every(v => HEX.test(v || ''))) return out;
  if (worst(c.title, c) < 3) out.push({ k: 'title', msg: 'Heading may be difficult to read.' });
  if (L.hi && worst(c.hi, c) < 3) out.push({ k: 'hi', msg: 'Highlighted words may be difficult to read.' });
  if ((!rec || rec.desc) && worst(c.sub, c) < 4.5) out.push({ k: 'sub', msg: 'Description text may be difficult to read.' });
  return out; };
const fixFor = c => ['#FFFFFF', '#0E2A37', '#084C61', '#000000'].map(v => [v, worst(v, c)]).sort((a, b) => b[1] - a[1])[0][0];
const split = (name, hi) => { const i = hi ? name.indexOf(hi) : -1; return i < 0 ? { pre: name, hi: '', post: '' } : { pre: name.slice(0, i), hi, post: name.slice(i + hi.length) }; };
const STD = () => colours(THEMES.base);
const cardOf = L => { if (L.mode === 'default') return 'std'; if (L.preset != null && L.preset !== '') return +L.preset;
  const i = PRESETS.findIndex(([, p]) => ['title', 'hi', 'gA', 'gB', 'sub'].every(k => (p[k] || '').toLowerCase() === (L.c[k] || '').toLowerCase())); return i < 0 ? null : i; };
const tabOf = L => L.mode === 'image' ? 'image' : L.mode === 'custom' && cardOf(L) === null ? 'custom' : 'theme';

/** The public title block for a record, in its look (also used on the Overview). */
export function HeroPreview({ r, device }) {
  const L = r.look || { mode: 'default' }, img = L.mode === 'image' && L.image, mob = device === 'mobile';
  const t = lookTheme(img && mob && L.imageMobile ? { ...L, image: L.imageMobile } : L), s = split(r.name || 'Untitled', L.hi), showT = !(img && !L.showTitle);
  return <section className={'page-hero a-pv-hero' + (mob ? ' m' : '') + (img ? ' img' : '')} style={{ '--hero-bg': t.bg }}>
    {showT && <>{L.eyebrow && <div className="eyebrow" style={{ color: t.eye }}>{L.eyebrow}</div>}
      <h1 style={{ color: t.title }}>{s.pre}{s.hi && <em style={hiStyle(t.hiC)}>{s.hi}</em>}{s.post}</h1>{r.desc && <p style={{ color: t.sub }}>{r.desc}</p>}</>}
    <span className="a-pv-btn" style={{ background: t.btnBg, color: t.btnFg || '#fff' }}>View gallery</span></section>;
}
const Site = ({ r, device }) => { const real = (r.items || []).filter(i => i.status === 'Approved').slice(0, device === 'mobile' ? 4 : 6);
  return <div className="a-pv-site"><div className="a-pv-nav"><b>SLIC General</b><span>Galleries</span><span>Events</span><span>Competitions</span></div><HeroPreview r={r} device={device} />
    <div className={'a-pv-grid' + (real.length ? '' : ' sample')}>{real.length ? real.map(i => <div key={i.id} className="ph"><img src={i.thumb} alt="" loading="lazy" /></div>)
      : Array.from({ length: device === 'mobile' ? 4 : 6 }, (_, k) => <span key={k} className="a-pv-ph"><small>Sample</small></span>)}</div></div>; };

export default function Appearance({ r, set, extra }) {
  const { toast } = useUi();
  const L = { fit: 'cover', ...r.look };   // never mutate the record while rendering (it would count as an unsaved change)
  const [device, setDevice] = useState('desktop'), [tab, setTab] = useState(tabOf(L)), [expanded, setExpanded] = useState(false);
  const upL = f => set(x => { const n = structuredClone(x); f(n.look); n.look.edited = true; return n; });
  const words = (r.name || '').split(/\s+/).filter(Boolean), hw = (L.hi || '').split(/\s+/).filter(Boolean);
  let run = null; if (hw.length) for (let i = 0; i + hw.length <= words.length; i++) if (hw.every((x, j) => words[i + j] === x)) { run = [i, i + hw.length - 1]; break; }
  const clickWord = i => upL(l => { let a = run ? [...run] : null;
    if (!a) a = [i, i]; else if (i >= a[0] && i <= a[1]) { if (a[0] === a[1]) a = null; else if (i === a[0]) a[0]++; else if (i === a[1]) a[1]--; else a = [i, i]; }
    else if (i === a[0] - 1 && a[1] - a[0] < 3) a[0] = i; else if (i === a[1] + 1 && a[1] - a[0] < 3) a[1] = i; else a = [i, i];
    l.hi = a ? words.slice(a[0], a[1] + 1).join(' ') : ''; });
  const iss = issuesOf(L, r);
  const upload = async (key, f) => { const fd = new FormData(); fd.append('file', f);
    try { const res = await api.upload('/api/records/assets/banners', fd); upL(l => { l[key] = res.url; if (key === 'image') l.mode = 'image'; }); } catch (e) { toast(e.message, 'bad'); } };
  const segH = (k, v, opts) => <div className="a-seg sm" role="radiogroup">{opts.map(([x, n]) => <button key={x} type="button" className={v === x ? 'on' : ''} aria-pressed={v === x} onClick={() => upL(l => { l[k] = x; })}>{n}</button>)}</div>;
  const card = (key, name, c, on) => <button key={key} type="button" className={'a-thc' + (on ? ' on' : '')} role="radio" aria-checked={on} title={name}
    onClick={() => upL(l => { if (key === 'std') { l.mode = 'default'; l.preset = null; l.c = STD(); } else { l.mode = 'custom'; l.preset = key; l.c = { ...PRESETS[key][1] }; } })}>
    <span className="a-thc-pv" style={{ background: `linear-gradient(110deg,${c.gA},${c.gB})` }}><b style={{ color: c.title }}>Aa <em style={{ color: c.hi }}>Gallery</em></b><i style={{ background: c.btn || '#00A5B5' }} /></span>
    <span className="a-thc-n">{on && <Ic n="check" s={12} />}{name}</span></button>;
  const swatch = (k, n) => { const v = L.c[k] || '', w = iss.find(x => x.k === k);
    return <label key={k} className={'a-sw' + (w ? ' warn' : '')}><span className="a-sw-c" style={{ background: HEX.test(v) ? v : 'repeating-linear-gradient(45deg,#fff 0 4px,#E3ECF1 4px 8px)' }}>
      <input type="color" value={HEX.test(v) ? v : '#146C91'} aria-label={n + ' colour'} onChange={e => upL(l => { l.mode = 'custom'; l.base = l.base ?? cardOf(l); l.preset = null; l.c[k] = e.target.value; })} /></span>
      <span className="a-sw-t"><b>{n}</b><small>{k === 'btn' && !v ? 'Standard' : v.toUpperCase()}</small></span>{w && <em title={w.msg}><Ic n="alert" s={13} /></em>}</label>; };
  const cur = cardOf(L);

  const pv = <><div className="a-pv-bar"><b>Live preview</b><div className="a-seg sm">{[['desktop', 'Desktop'], ['mobile', 'Mobile']].map(([k, n]) =>
      <button key={k} type="button" className={device === k ? 'on' : ''} aria-pressed={device === k} onClick={() => setDevice(k)}><Ic n={k} s={15} />{n}</button>)}</div>
      <button type="button" className="a-ibtn" title="Expand preview" aria-label="Expand preview" onClick={() => setExpanded(true)}><Ic n="expand" s={15} /></button></div>
    <div className={'a-pv-frame ' + device}><Site r={r} device={device} /></div>
    {r.id && !r.isNew && <a className="a-link a-pv-open" href={publicUrl(r)} target="_blank" rel="noopener"><Ic n="external" s={13} />Open current public page</a>}</>;
  return <div className="a-look v2">
    <div className="a-look-set"><section className="a-card a-lk">
      <div className="a-lk-modes" role="radiogroup" aria-label="Appearance">{[['theme', 'palette', 'Standard theme'], ['custom', 'edit', 'Custom colours'], ['image', 'image', 'Header image']].map(([k, i, n]) =>
        <button key={k} type="button" role="radio" aria-checked={tab === k} className={tab === k ? 'on' : ''} onClick={() => { setTab(k); if (k === 'custom' && L.mode !== 'custom') upL(l => { l.mode = 'custom'; l.base = cardOf(l); l.preset = null; });
          if (k === 'theme' && L.mode === 'image') upL(l => { l.mode = l.preset != null ? 'custom' : 'default'; }); if (k === 'image' && L.image) upL(l => { l.mode = 'image'; }); }}><Ic n={i} s={15} /><span>{n}</span></button>)}</div>
      {tab === 'theme' && <div className="a-thg" role="radiogroup" aria-label="Theme">{card('std', 'Standard SLIC General', STD(), cur === 'std')}{PRESETS.map(([nm, c], i) => card(i, nm, c, cur === i))}</div>}
      {tab === 'custom' && <div className="a-lk-sec"><h4>Colours <small>Based on {L.base != null && L.base !== 'std' && PRESETS[L.base] ? PRESETS[L.base][0] : 'Standard SLIC General'}</small>
          <button type="button" className="a-link a-lk-reset" onClick={() => upL(l => { l.c = l.base != null && l.base !== 'std' && PRESETS[l.base] ? { ...PRESETS[l.base][1] } : STD(); })}><Ic n="history" s={13} />Reset colours</button></h4>
        <div className="a-swg">{GROUPS.map(([g, F]) => <div key={g} className="a-swgrp"><small>{g}</small>{F.map(([k, n]) => swatch(k, n))}</div>)}</div>
        <div>{iss.map(x => <p key={x.k} className="a-cw" role="status"><Ic n="alert" s={13} /><span>{x.msg}</span><button type="button" className="a-link" onClick={() => upL(l => { l.c[x.k] = fixFor(l.c); })}>Improve contrast</button></p>)}</div></div>}
      {tab === 'image' && <div className="a-lk-sec">
        {L.image ? <div className="a-drop has"><div className="a-drop-img" style={{ background: `url(${L.image}) ${L.pos}/${L.fit === 'contain' ? 'contain' : 'cover'} no-repeat #0E2A37` }} />
            <div className="a-drop-a"><label className="a-btn ghost sm"><Ic n="upload" s={15} />Replace image<input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => e.target.files[0] && upload('image', e.target.files[0])} /></label>
              <button type="button" className="a-btn ghost sm danger-t" onClick={() => upL(l => { l.image = ''; l.mode = l.preset != null ? 'custom' : 'default'; })}><Ic n="trash" s={15} />Remove</button></div></div>
          : <label className="a-drop" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; f && upload('image', f); }}><Ic n="image" s={26} /><b>Drag a banner image here</b>
            <small>or <u>select an image</u> · JPG, PNG or WebP · about 2000 × 600 px works best</small><input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => e.target.files[0] && upload('image', e.target.files[0])} /></label>}
        {L.image && <><div className="a-lk-row"><div className="a-field">Position{segH('pos', L.pos, [['left', 'Left'], ['center', 'Centre'], ['right', 'Right'], ['top', 'Top'], ['bottom', 'Bottom']])}</div>
            <div className="a-field">Fit{segH('fit', L.fit, [['cover', 'Fill (crop)'], ['contain', 'Show whole image']])}</div></div>
          <div className="a-lk-row"><label className="a-field">Darken image <span className="a-range"><input type="range" min="0" max="80" step="5" value={L.overlayOp} onChange={e => upL(l => { l.overlayOp = +e.target.value; })} /><output>{L.overlayOp}%</output></span></label>
            <label className="a-sw sm"><span className="a-sw-c" style={{ background: L.overlay }}><input type="color" value={L.overlay} aria-label="Shade colour" onChange={e => upL(l => { l.overlay = e.target.value; })} /></span><span className="a-sw-t"><b>Shade</b><small>{L.overlay.toUpperCase()}</small></span></label></div>
          {L.showTitle && L.overlayOp < 25 && <p className="a-cw" role="status"><Ic n="alert" s={13} /><span>White title text may be hard to read on this image.</span><button type="button" className="a-link" onClick={() => upL(l => { l.overlayOp = 40; })}>Darken image</button></p>}
          <div className="a-lk-mob">{L.imageMobile ? <><span className="a-lk-mthumb" style={{ background: `url(${L.imageMobile}) center/cover` }} /><span>Separate phone image</span><button type="button" className="a-link" onClick={() => upL(l => { l.imageMobile = ''; })}>Remove</button></>
            : <label className="a-link"><Ic n="mobile" s={14} />Add a separate phone image (optional)<input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => e.target.files[0] && upload('imageMobile', e.target.files[0])} /></label>}</div></>}</div>}
      <div className="a-lk-sec"><h4>Title <small>Uses the {r.kind === 'event' ? 'event' : 'competition'} name</small></h4>
        {L.legacy && <p className="a-cw"><Ic n="alert" s={13} /><span>The current public page uses older wording: <b>“{L.legacy.title || r.name}”</b>. The name shown here is used when you next publish.</span>
          <button type="button" className="a-link" onClick={() => set(x => { const n = structuredClone(x); if (L.legacy.title) n.name = L.legacy.title; if (L.legacy.sub) n.desc = L.legacy.sub; delete n.look.legacy; return n; })}>Use older wording</button></p>}
        <div className="a-words" aria-label="Highlight words in the title">{words.length ? words.map((w, i) => { const on = run && i >= run[0] && i <= run[1];
          return <button key={i} type="button" className={'a-word' + (on ? ' on' : '')} aria-pressed={!!on} onClick={() => clickWord(i)}>{w}</button>; }) : <small className="a-note">Enter a name first.</small>}</div>
        <small className="a-note">Tap words to highlight them — up to 4 in a row.</small>
        <label className="a-field a-lk-eye">Small introductory heading <small>Optional</small><input value={L.eyebrow || ''} placeholder="e.g. CELEBRATING OUR LEGACY" maxLength={60} onChange={e => upL(l => { l.eyebrow = e.target.value; })} /></label>
        {L.mode === 'image' && L.image && <label className="a-check sm"><input type="checkbox" checked={!!L.showTitle} onChange={e => upL(l => { l.showTitle = e.target.checked; })} /> Show the title and description on the image</label>}</div>
    </section></div>
    <div className="a-look-pv"><section className="a-card a-pv">{pv}{extra}</section></div>
    {expanded && <div className="a-modal-bg adm" onClick={e => e.target === e.currentTarget && setExpanded(false)}><div className="a-modal wide a-pv-big" role="dialog" aria-modal="true" aria-label="Preview"><h3>Preview</h3>
      <div className={'a-pv-frame ' + device}><Site r={r} device={device} /></div><div className="a-modal-act"><button className="a-btn" onClick={() => setExpanded(false)}>Close</button></div></div></div>}
  </div>;
}
