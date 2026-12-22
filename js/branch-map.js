/* SLIC General branch map: the Sri Lanka land outline (unlabelled; not company regions) and verified branch coordinates.
   Branches without verified coordinates are left off the map but stay in every list and filter. */
(function () {
  const svgNS = 'http://www.w3.org/2000/svg';
  const radians = Math.PI / 180;
  const project = (longitude, latitude) => [
    longitude * radians,
    -Math.log(Math.tan(Math.PI / 4 + latitude * radians / 2))
  ];
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  let geography;

  async function branchMap(el, branches, onSelect) {
    geography ||= fetch('assets/maps/sri-lanka-provinces.geojson').then(response => {
      if (!response.ok) throw new Error('Could not load province boundaries');
      return response.json();
    }).catch(error => { geography = null; throw error; });
    const geo = await geography;
    if (!el.isConnected) return null;

    const bounds = [Infinity, Infinity, -Infinity, -Infinity];
    const paths = geo.features.map(({ geometry }) => {
      const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
      return polygons.flatMap(polygon => polygon.map(ring => ring.map(([lon, lat], i) => {
        const [x, y] = project(lon, lat);
        bounds[0] = Math.min(bounds[0], x); bounds[1] = Math.min(bounds[1], y);
        bounds[2] = Math.max(bounds[2], x); bounds[3] = Math.max(bounds[3], y);
        return (i ? 'L' : 'M') + x + ',' + y;
      }).join('') + 'Z')).join('');
    });
    const [left, top, right, bottom] = bounds;
    const home = [(left + right) / 2, (top + bottom) / 2];
    const points = branches.filter(b => b.isActive && b.verified === true &&
      Number.isFinite(b.latitude) && Number.isFinite(b.longitude) &&
      b.latitude >= 5.8 && b.latitude <= 10 && b.longitude >= 79.4 && b.longitude <= 82)
      .map(branch => ({ branch, xy: project(branch.longitude, branch.latitude) }));

    el.innerHTML = `<svg class="xp-vector" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><g></g></svg>
      <div class="xp-pins"></div>
      <div class="xp-map-controls" role="group" aria-label="Map controls">
        <button type="button" data-map="in" title="Zoom in" aria-label="Zoom in">+</button>
        <button type="button" data-map="out" title="Zoom out" aria-label="Zoom out">−</button>
        <button type="button" data-map="reset" title="Fit Sri Lanka" aria-label="Fit Sri Lanka">↺</button>
      </div>
      <div class="xp-map-tip" hidden></div>
      <div class="xp-map-group" hidden></div>`;
    const svg = el.querySelector('svg'), land = svg.querySelector('g');
    for (const d of paths) {
      const shape = document.createElementNS(svgNS, 'path');
      shape.setAttribute('d', d);
      land.append(shape);
    }
    const pins = el.querySelector('.xp-pins'), tip = el.querySelector('.xp-map-tip');
    const groupList = el.querySelector('.xp-map-group');
    const zoomIn = el.querySelector('[data-map="in"]'), zoomOut = el.querySelector('[data-map="out"]');
    let center = [...home], zoom = 1, scale = 1, selected = null, countFor = () => 0, drag;
    const maxZoom = 24;

    function label(point) {
      const { branchName, regionName } = point.branch;
      const count = countFor(branchName);
      return [branchName, regionName + ' Region · ' + count.toLocaleString('en-GB') +
        (count === 1 ? ' photograph' : ' photographs')];
    }

    function render() {
      const { clientWidth: width, clientHeight: height } = el;
      if (!width || !height) return;
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      scale = zoom * Math.min((width - 42) / (right - left), (height - 34) / (bottom - top));
      const tx = width / 2 - center[0] * scale, ty = height / 2 - center[1] * scale;
      land.setAttribute('transform', `matrix(${scale} 0 0 ${scale} ${tx} ${ty})`);
      tip.hidden = true;
      groupList.hidden = true;
      zoomIn.disabled = zoom >= maxZoom;
      zoomOut.disabled = zoom <= 1;
      const clusters = [];
      for (const point of points) {
        const [x, y] = point.xy.map((value, i) => value * scale + (i ? ty : tx));
        if (x < -12 || x > width + 12 || y < -12 || y > height + 12) continue;
        const hit = clusters.find(cluster => Math.hypot(x - cluster.x, y - cluster.y) < 30);
        if (hit) hit.points.push(point);
        else clusters.push({ x, y, points: [point] });
      }
      pins.replaceChildren(...clusters.map(cluster => {
        const { x, y, points: members } = cluster;
        const isCluster = members.length > 1;
        const active = members.some(p => p.branch.branchName === selected);
        const available = members.some(p => countFor(p.branch.branchName));
        const marker = document.createElement('button');
        marker.type = 'button';
        marker.className = 'xp-pin ' + (isCluster ? 'cluster ' : '') + (active ? 'sel' : available ? 'on' : 'off');
        marker.style.left = x + 'px';
        marker.style.top = y + 'px';
        const captions = isCluster ? [members.length + ' nearby branches', 'Select to explore'] : label(members[0]);
        if (isCluster) marker.textContent = members.length;
        marker.setAttribute('aria-label', captions.join(', '));
        if (!isCluster) marker.setAttribute('aria-pressed', String(active));
        const showTip = () => {
          tip.replaceChildren(...captions.map((caption, i) => {
            const line = document.createElement(i ? 'span' : 'b');
            line.textContent = caption;
            return line;
          }));
          tip.hidden = false;
          const half = tip.offsetWidth / 2;
          tip.style.left = clamp(x, half + 5, width - half - 5) + 'px';
          tip.style.top = (y < 60 ? y + 18 : y - tip.offsetHeight - 18) + 'px';
        };
        marker.addEventListener('pointerenter', showTip);
        marker.addEventListener('pointerleave', () => { tip.hidden = true; });
        marker.addEventListener('focus', showTip);
        marker.addEventListener('blur', () => { tip.hidden = true; });
        marker.addEventListener('click', () => {
          if (!isCluster) return onSelect(members[0].branch.branchName);
          const first = members[0].xy;
          if (zoom < maxZoom && members.some(p => Math.hypot(p.xy[0] - first[0], p.xy[1] - first[1]) > 1e-9)) {
            center = [0, 1].map(i => members.reduce((sum, p) => sum + p.xy[i], 0) / members.length);
            changeZoom(2);
            return;
          }
          groupList.replaceChildren(...members.map(point => {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = label(point).join(' · ');
            button.onclick = () => onSelect(point.branch.branchName);
            return button;
          }));
          tip.hidden = true;
          groupList.hidden = false;
          groupList.firstElementChild?.focus();
        });
        return marker;
      }));
    }

    function reset() { center = [...home]; zoom = 1; render(); }
    function changeZoom(multiplier) {
      zoom = clamp(zoom * multiplier, 1, maxZoom);
      if (zoom === 1) reset();
      else render();
    }

    zoomIn.onclick = () => changeZoom(1.6);
    zoomOut.onclick = () => changeZoom(1 / 1.6);
    el.querySelector('[data-map="reset"]').onclick = reset;
    el.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.target.closest('button, .xp-map-group')) return;
      groupList.hidden = true;
      if (zoom === 1 || drag) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, center: [...center] };
      el.setPointerCapture(event.pointerId);
      el.classList.add('is-panning');
    });
    el.addEventListener('pointermove', event => {
      if (drag?.id !== event.pointerId) return;
      center = [
        clamp(drag.center[0] + (drag.x - event.clientX) / scale, left, right),
        clamp(drag.center[1] + (drag.y - event.clientY) / scale, top, bottom)
      ];
      render();
    });
    el.addEventListener('lostpointercapture', () => {
      drag = null;
      el.classList.remove('is-panning');
    });
    el.addEventListener('keydown', event => {
      if (event.key === 'Escape') groupList.hidden = true;
    });
    const observer = new ResizeObserver(render);
    observer.observe(el);
    return {
      located: points.length,
      update(count, name) { countFor = count; selected = name; render(); },
      focus(name) {
        const point = points.find(p => p.branch.branchName === name);
        if (!point) return reset();
        center = [...point.xy];
        zoom = Math.max(zoom, 9);
        render();
      },
      reset,
      destroy() { observer.disconnect(); }
    };
  }

  SLIC.branchMap = branchMap;
})();
