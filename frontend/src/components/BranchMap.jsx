import { useEffect, useRef, useState } from 'react';

/* Sri Lanka branch map (React port of the static site's js/branch-map.js — same look, pins, clusters, zoom and pan).
   Land outline: /maps/sri-lanka-provinces.json (unlabelled; not company regions), loaded once, only when a map is shown.
   Branch positions: GALLERY_REGION_BRANCH.location ([latitude, longitude]) from /api/branches — a new branch gets its
   region's centre at the next directory sync. Branches without a position are left off the map but stay in every list.
   Pins: available (turquoise) · selected (red) · no photographs (grey). */
const radians = Math.PI / 180;
const project = (lon, lat) => [lon * radians, -Math.log(Math.tan(Math.PI / 4 + lat * radians / 2))];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const inLanka = l => Array.isArray(l) && l.length === 2 && l[0] >= 5.8 && l[0] <= 10 && l[1] >= 79.4 && l[1] <= 82;
/* map pin: teardrop in the state colour (--pin-color) with a white centre; the tip marks the branch position */
const MARKER = '<svg viewBox="0 0 24 32" aria-hidden="true"><path d="M12 31c-.5 0-.9-.3-1.2-.7C7.5 25.6 2 18.6 2 12.2 2 6.6 6.5 2 12 2s10 4.6 10 10.2c0 6.4-5.5 13.4-8.8 18.1-.3.4-.7.7-1.2.7z"/><circle cx="12" cy="12" r="4.2"/></svg>';
const REGION_ZOOM = 2.2;   // below this (and with no branch selected) branches are shown as region bubbles
let outline;
const loadOutline = () => outline ||= fetch('/maps/sri-lanka-provinces.json').then(r => { if (!r.ok) throw new Error('Map outline unavailable'); return r.json(); })
  .catch(e => { outline = null; throw e; });

function draw(el, geo, located, onSelect) {
  const svgNS = 'http://www.w3.org/2000/svg', bounds = [Infinity, Infinity, -Infinity, -Infinity];
  const paths = geo.features.map(({ geometry }) => {
    const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    return polys.flatMap(poly => poly.map(ring => ring.map(([lon, lat], i) => {
      const [x, y] = project(lon, lat);
      bounds[0] = Math.min(bounds[0], x); bounds[1] = Math.min(bounds[1], y); bounds[2] = Math.max(bounds[2], x); bounds[3] = Math.max(bounds[3], y);
      return (i ? 'L' : 'M') + x + ',' + y;
    }).join('') + 'Z')).join('');
  });
  const [left, top, right, bottom] = bounds, home = [(left + right) / 2, (top + bottom) / 2];
  const points = located.map(b => ({ b, xy: project(b.lon, b.lat) }));
  el.innerHTML = `<svg class="xp-vector" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><g></g></svg><div class="xp-pins"></div>
    <div class="xp-map-controls" role="group" aria-label="Map controls"><button type="button" data-map="in" title="Zoom in" aria-label="Zoom in">+</button>
      <button type="button" data-map="out" title="Zoom out" aria-label="Zoom out">−</button><button type="button" data-map="reset" title="Fit Sri Lanka" aria-label="Fit Sri Lanka">↺</button></div>
    <div class="xp-map-tip" hidden></div><div class="xp-map-group" hidden></div>`;
  const svg = el.querySelector('svg'), land = svg.querySelector('g');
  for (const d of paths) { const p = document.createElementNS(svgNS, 'path'); p.setAttribute('d', d); land.append(p); }
  const pins = el.querySelector('.xp-pins'), tip = el.querySelector('.xp-map-tip'), group = el.querySelector('.xp-map-group');
  const zIn = el.querySelector('[data-map="in"]'), zOut = el.querySelector('[data-map="out"]');
  let center = [...home], zoom = 1, scale = 1, selected = null, countFor = () => 0, drag; const maxZoom = 24;
  const byRegion = new Map(); for (const p of points) if (p.b.region) (byRegion.get(p.b.region) || byRegion.set(p.b.region, []).get(p.b.region)).push(p);
  const regions = [...byRegion].map(([name, ps]) => ({ name, points: ps, xy: [0, 1].map(i => ps.reduce((t, p) => t + p.xy[i], 0) / ps.length) }));
  const label = p => { const c = countFor(p.b.id); return [p.b.name, (p.b.region ? p.b.region + ' Region · ' : '') + c.toLocaleString('en-GB') + (c === 1 ? ' photograph' : ' photographs')]; };

  function render() {
    const { clientWidth: width, clientHeight: height } = el; if (!width || !height) return;
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    scale = zoom * Math.min((width - 42) / (right - left), (height - 34) / (bottom - top));
    const tx = width / 2 - center[0] * scale, ty = height / 2 - center[1] * scale;
    land.setAttribute('transform', `matrix(${scale} 0 0 ${scale} ${tx} ${ty})`);
    tip.hidden = true; group.hidden = true; zIn.disabled = zoom >= maxZoom; zOut.disabled = zoom <= 1;
    const at = xy => [xy[0] * scale + tx, xy[1] * scale + ty];
    const tipAt = (cap, x, y, above) => { tip.replaceChildren(...cap.map((t, i) => { const l = document.createElement(i ? 'span' : 'b'); l.textContent = t; return l; }));
      tip.hidden = false; const half = tip.offsetWidth / 2, t = y - above;
      tip.style.left = clamp(x, half + 5, width - half - 5) + 'px'; tip.style.top = (t < tip.offsetHeight + 10 ? y + above + 6 : t - tip.offsetHeight - 6) + 'px'; };
    const hover = (btn, cap, x, y, above) => { const show = () => tipAt(cap, x, y, above), hide = () => { tip.hidden = true; };
      btn.addEventListener('pointerenter', show); btn.addEventListener('pointerleave', hide); btn.addEventListener('focus', show); btn.addEventListener('blur', hide); };

    // overview (whole island, nothing selected): one numbered bubble per operational region at the centre of its branches;
    // branches without a region (Head Office) keep their own pin. Zoomed in: one pin per branch.
    const regionMode = zoom < REGION_ZOOM && !selected;
    const size = Math.round(clamp(11 + Math.log2(zoom) * 4, 11, 24));
    pins.style.setProperty('--mk', size + 'px');
    const branchPins = regionMode ? points.filter(p => !p.b.region) : points;
    const shown = branchPins.map(p => { const [x, y] = at(p.xy); return { p, x, y }; })
      .filter(({ x, y }) => x >= -12 && x <= width + 12 && y >= -4 && y <= height + size * 1.4)
      .sort((a, b) => (a.p.b.id === selected) - (b.p.b.id === selected) || a.y - b.y);
    const nodes = shown.map(({ p, x, y }) => {
      const active = p.b.id === selected;
      const btn = document.createElement('button'); btn.type = 'button';
      btn.className = 'xp-pin mk ' + (active ? 'sel' : countFor(p.b.id) ? 'on' : 'off');
      btn.style.left = x + 'px'; btn.style.top = y + 'px'; btn.innerHTML = MARKER;
      const cap = label(p); btn.setAttribute('aria-label', cap.join(', ')); btn.setAttribute('aria-pressed', String(active));
      hover(btn, cap, x, y, size * 1.3); btn.addEventListener('click', () => onSelect.current(p.b.id));
      return btn;
    });
    // bubbles whose region centres are close (the Western regions around Colombo) are nudged apart on screen
    const spots = regionMode ? regions.map(r => at(r.xy)) : [], gap = 38;
    for (let it = 0; it < 120; it++) { let moved = false;
      for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
        const a = spots[i], b = spots[j], dx = b[0] - a[0] || 0.01, dy = b[1] - a[1], d = Math.hypot(dx, dy);
        if (d < gap) { const k = (gap - d) / 2 / d; a[0] -= dx * k; a[1] -= dy * k; b[0] += dx * k; b[1] += dy * k; moved = true; }
      }
      if (!moved) break; }
    if (regionMode) for (const [ri, r] of regions.entries()) {
      const [x, y] = spots[ri], photos = r.points.reduce((t, p) => t + countFor(p.b.id), 0), n = r.points.length;
      const btn = document.createElement('button'); btn.type = 'button';
      btn.className = 'xp-pin rg ' + (photos ? 'on' : 'off'); btn.textContent = n;
      btn.style.left = x + 'px'; btn.style.top = y + 'px';
      const cap = [r.name + ' Region', `${n} branch${n === 1 ? '' : 'es'} · ${photos.toLocaleString('en-GB')} photograph${photos === 1 ? '' : 's'}`];
      btn.setAttribute('aria-label', cap.join(', ') + '. Show its branches');
      hover(btn, cap, x, y, 16); btn.addEventListener('click', () => fitRegion(r));
      nodes.push(btn);
    }
    pins.replaceChildren(...nodes);
  }
  // zoom to a region so all its branches fit, which switches to branch pins
  function fitRegion(r) {
    const { clientWidth: w, clientHeight: h } = el, base = scale / zoom, xs = r.points.map(p => p.xy[0]), ys = r.points.map(p => p.xy[1]);
    const bw = Math.max(...xs) - Math.min(...xs) || 1e-3, bh = Math.max(...ys) - Math.min(...ys) || 1e-3;
    center = [(Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2];
    zoom = clamp(Math.min((w - 70) / (bw * base), (h - 80) / (bh * base)), REGION_ZOOM, 14); render();
  }
  const reset = () => { center = [...home]; zoom = 1; render(); };
  const changeZoom = k => { zoom = clamp(zoom * k, 1, maxZoom); zoom === 1 ? reset() : render(); };
  zIn.onclick = () => changeZoom(1.6); zOut.onclick = () => changeZoom(1 / 1.6); el.querySelector('[data-map="reset"]').onclick = reset;
  const down = e => { if (e.button !== 0 || e.target.closest('button, .xp-map-group')) return; group.hidden = true; if (zoom === 1 || drag) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, center: [...center] }; el.setPointerCapture(e.pointerId); el.classList.add('is-panning'); };
  const move = e => { if (drag?.id !== e.pointerId) return; center = [clamp(drag.center[0] + (drag.x - e.clientX) / scale, left, right), clamp(drag.center[1] + (drag.y - e.clientY) / scale, top, bottom)]; render(); };
  const lost = () => { drag = null; el.classList.remove('is-panning'); };
  const key = e => { if (e.key === 'Escape') group.hidden = true; };
  el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('lostpointercapture', lost); el.addEventListener('keydown', key);
  let raf = 0; const ro = new ResizeObserver(() => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); }); }); ro.observe(el);
  return {
    update(count, id) { countFor = count; selected = id; render(); },
    focus(id) { const p = points.find(x => x.b.id === id); if (!p) return reset(); center = [...p.xy]; zoom = Math.max(zoom, 9); render(); },
    reset,
    destroy() { ro.disconnect(); cancelAnimationFrame(raf); el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('lostpointercapture', lost); el.removeEventListener('keydown', key); el.innerHTML = ''; }
  };
}

/** branches: [{ branch_id, branch_code, branch_name, region_name }] · counts: { [branch_id]: n } · selected: branch_id · onSelect(id) */
export default function BranchMap({ branches, counts, selected, onSelect }) {
  const el = useRef(null), map = useRef(null), pick = useRef(onSelect), last = useRef(selected);
  const [state, setState] = useState({ status: 'loading', located: 0 });
  pick.current = onSelect;
  useEffect(() => {
    let live = true;
    loadOutline().then(geo => {
      if (!live || !el.current) return;
      const located = branches.filter(b => inLanka(b.location)).map(b => ({ id: b.branch_id, name: b.branch_name, region: b.region_name, lat: b.location[0], lon: b.location[1] }));
      map.current = draw(el.current, geo, located, pick);
      setState({ status: 'ready', located: located.length });
    }, () => live && setState({ status: 'error', located: 0 }));
    return () => { live = false; map.current?.destroy(); map.current = null; };
  }, [branches]);
  useEffect(() => { map.current?.update(id => counts?.[id] || 0, selected || null); }, [counts, selected, state.status]);
  useEffect(() => { if (!map.current || last.current === selected) return; last.current = selected; selected ? map.current.focus(selected) : map.current.reset(); }, [selected, state.status]);
  return <div className="xp-map-content">
    <div className={'xp-map' + (state.status === 'ready' ? ' is-ready' : '')} role="region" aria-label="Map of SLIC General branches in Sri Lanka" aria-busy={state.status === 'loading'}>
      <div ref={el} className="xp-map-canvas" />
      {state.status !== 'ready' && <div className={'xp-map-msg' + (state.status === 'loading' ? ' sk-shim' : '')}>{state.status === 'loading' ? 'Loading map…' : 'The map could not be loaded.'}</div>}
    </div>
    <div className="xp-legend g2-legend"><span><i className="bpin on" />Available</span><span><i className="bpin sel" />Selected</span><span><i className="bpin off" />No photos</span></div>
    <p className="g2-attrib">{state.status === 'ready' && <span className="g2-mapnote">{`${state.located} of ${branches.length} locations shown`}</span>}
      Boundaries: <a href="https://www.geoboundaries.org" target="_blank" rel="noopener noreferrer">geoBoundaries</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors (ODbL)</p>
  </div>;
}
