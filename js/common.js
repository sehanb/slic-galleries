/* SLIC General Gallery — shared data + helpers */
(function () {
  /* ---- data: the tables in data/*.json, read through the data-access layer (js/data/db.js, needs http, e.g. `npx serve`).
     Below, the rows are turned into the shapes the pages use: events with their published photographs, competitions with their
     approved entries and winners (competitions.winners_json), and the website content (sliders). Only approved photographs of
     published records are included; review_history is never loaded here. ---- */
  const T = name => DB.table(name);
  const catName = cid => (T('categories').find(c => c.category_id === cid) || {}).category_name || '';
  const dateOnly = ts => ts ? String(ts).slice(0, 10) : undefined;
  const BRANCH = Object.fromEntries(T('region_branch').map(b => [b.branch_id, b]));
  const DEPT = Object.fromEntries(T('departments').map(d => [d.department_id, d]));
  const EMPNAME = Object.fromEntries(T('employees').map(e => [e.epf_no, e.employee_name]));
  const subCat = (r, cid) => cid == null ? undefined : (((r.submission_settings_json || {}).categories || []).find(c => c.id === cid) || {}).name;   // a submission category's name
  const EVENTS = T('events').map(r => {
    const a = DB.camel(r.appearance_settings_json || {}), L = a.listing || {}, imgs = DB.publicImages(r);
    const subs = DB.submissionsOf(r), branchCount = new Set(subs.filter(s => s.approved_images_json.length && s.branch_id).map(s => s.branch_id)).size;
    return { key: r.event_id, name: r.event_name, year: a.year ?? (r.event_start_date ? +r.event_start_date.slice(0, 4) : undefined), date: a.dateCaption || undefined,
      ...(a.dateLabel ? { dateLabel: a.dateLabel } : {}), ...(a.venue ? { venue: a.venue } : {}), slogan: r.description || '',
      cover: r.cover_image_path ? DB.baseName(r.cover_image_path) : undefined, folder: r.approved_folder_path, category: catName(r.category_id),
      startDate: r.event_start_date || undefined, endDate: r.event_end_date || undefined,
      publishing: { status: r.publish_status === 'PUBLISHED' ? 'published' : 'draft', visibility: L.visibility || 'public', featured: !!L.featured, priority: L.priority ?? 99,
        ...(L.title ? { title: L.title } : {}), ...(L.cover ? { cover: DB.baseName(L.cover) } : {}), ...(r.submission_start_at ? { uploadOpen: dateOnly(r.submission_start_at) } : {}),
        ...(r.submission_end_at ? { uploadClose: dateOnly(r.submission_end_at) } : {}), ...(r.published_at ? { publishedOn: dateOnly(r.published_at) } : {}), ...(branchCount ? { branchCount } : {}) },
      photoCount: imgs.length,
      photos: imgs.map(({ img }) => [DB.baseName(img.file_name), img.caption || '', subCat(r, img.category_id)].filter(x => x !== undefined)),
      _meta: Object.fromEntries(imgs.map(({ img, sub }) => [DB.baseName(img.file_name), { branch: (BRANCH[sub.branch_id] || {}).branch_name || '', dept: (DEPT[sub.department_id] || {}).department_name || '', w: img.width, h: img.height }])) };
  });
  /* ---- website content: data/GALLERY_WEBSITE_CONTENT.json, one row per page (HOME, OPEN_COMPETITIONS, INTERNAL_COMPETITIONS).
     Admin → Website Content saves a draft / published copy in this browser (prototype stand-in for the content API);
     ?showcase=draft previews the draft. ---- */
  const CONTENT_KEYS = { draft: 'slic.websiteContent.draft', published: 'slic.websiteContent.published' };
  const readStore = k => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } };
  const DRAFT = /[?&]showcase=draft/.test(location.search);
  const EMPTY_ROW = key => ({ page_key: key, slider_enabled: true, slider_settings_json: {}, slider_images_json: [], featured_content_json: { slides: [] }, section_settings_json: {}, appearance_settings_json: {} });
  const contentRow = (key, draft = DRAFT) => ((draft && readStore(CONTENT_KEYS.draft)) || {})[key] || (readStore(CONTENT_KEYS.published) || {})[key] || DB.content(key) || EMPTY_ROW(key);
  const HOME_ROW = contentRow('HOME');
  /* home hero styling per event; its photographs are the manually chosen home slider photographs of that event */
  const HOME = { hero: Object.entries((HOME_ROW.appearance_settings_json || {}).event_styles || {}).map(([event, s]) => ({ event, ...DB.camel(s),
    photos: (HOME_ROW.slider_images_json || []).filter(i => i.source_type === 'EVENT' && i.source_id === event).map(i => DB.baseName(i.file_name)) })) };

  /* photo id → its folder: approved photographs of published records, then presentation assets (covers, collages) */
  const DIR = {};
  const assetDir = p => { if (p) { const id = DB.baseName(p); if (!DIR[id]) DIR[id] = p.slice(0, p.lastIndexOf('/')); } };
  EVENTS.forEach(e => e.photos.forEach(([f]) => { DIR[f] = e.folder; }));
  const id = f => f.split('/').pop();
  const src = (n, thumb) => String(n).includes('/') ? DB.fileUrl(n, thumb)                     // a full storage path (admin: pending / rejected)
    : (DIR[n] || 'images/covers') + '/' + n + (thumb ? '-t' : '') + '.jpg';
  const tuples = e => e.photos.map(([f, c]) => [id(f), c]);
  const byKey = Object.fromEntries(EVENTS.map(e => [e.key, e]));

  /* ALBUMS = events shown in the home hero (hero photos first, then the rest of the album); EXTRA = other albums */
  const ALBUMS = {}, EXTRA = {};
  HOME.hero.forEach(h => {
    const e = byKey[h.event]; if (!e) return; const all = tuples(e);
    const first = h.photos.map(p => all.find(t => t[0] === p) || [p, '']);
    ALBUMS[e.key] = { ...e, ...h, key: e.key, name: h.label || e.name, show: h.photos.length, photos: first.concat(all.filter(t => !h.photos.includes(t[0]))) };
  });
  EVENTS.forEach(e => { if (!ALBUMS[e.key] && e.photos.length) EXTRA[e.key] = tuples(e); });
  /* Brand colour themes: one place for page / slide presets (the CSS tokens live in :root of css/slic.css).
     A theme = { bg, eye, title, hiC, sub, btnBg, btnFg }; hiC may be a colour or a gradient (drawn as gradient text by hiStyle).
     Event and competition data may carry their own theme; these are the defaults and the brand presets. */
  const RED_HI = 'linear-gradient(135deg,#D92842,#EF4056)', BTN = 'linear-gradient(135deg,#087C9A,#00A5B5)';
  const THEMES = {
    base:     { bg: 'linear-gradient(110deg,#D9F1FA 0%,#E8F6FC 45%,#F7FAFC 80%,#FFF0F2 100%)', eye: '#146C91', title: '#084C61', hiC: RED_HI, sub: '#52778B', btnBg: BTN, btnFg: '#FFFFFF' },
    awards:   { bg: 'linear-gradient(180deg,#0F3A5C 0%,#0A2740 100%)', eye: '#8FDDEB', title: '#FFFFFF', hiC: 'linear-gradient(135deg,#A6EAF3,#5FCFE0)', sub: '#C5D6E3', btnBg: 'linear-gradient(135deg,#146C91,#00A5B5)', btnFg: '#FFFFFF' },
    family:   { bg: 'linear-gradient(110deg,#CDEEFB 0%,#E1F6F8 48%,#F5FBFD 82%,#FFF0F2 100%)', eye: '#0A8FA3', title: '#084C61', hiC: RED_HI, sub: '#52778B', btnBg: BTN, btnFg: '#FFFFFF' },
    xmas:     { bg: 'linear-gradient(180deg,#174B3A 0%,#113A2D 100%)', eye: '#A3DCD8', title: '#F9FBFC', hiC: 'linear-gradient(135deg,#FF9A9A,#FF6B78)', sub: '#CBDCD2', btnBg: 'linear-gradient(135deg,#B42C3B,#E04654)', btnFg: '#FFFFFF' },
    open:     { bg: 'linear-gradient(110deg,#D9EEFB 0%,#E7EBFA 48%,#F6F8FD 82%,#FFF0F2 100%)', eye: '#146C91', title: '#1F3A6B', hiC: RED_HI, sub: '#596A8A', btnBg: 'linear-gradient(135deg,#1F3A6B,#146C91)', btnFg: '#FFFFFF' },
    internal: { bg: 'linear-gradient(110deg,#D3ECF7 0%,#E6F4F9 55%,#F5FAFC 85%,#FFF0F2 100%)', eye: '#146C91', title: '#0A3550', hiC: RED_HI, sub: '#52778B', btnBg: 'linear-gradient(135deg,#0A3550,#146C91)', btnFg: '#FFFFFF' },
    navy:     { bg: 'linear-gradient(180deg,#0F3A5C 0%,#0A2740 100%)', eye: '#8FDDEB', title: '#FFFFFF', hiC: 'linear-gradient(135deg,#A6EAF3,#5FCFE0)', sub: '#C5D6E3', btnBg: 'linear-gradient(135deg,#146C91,#00A5B5)', btnFg: '#FFFFFF' }
  };
  /* inline style for a highlighted title word: plain colour, or gradient text (padding keeps the italic tail unclipped) */
  const hiStyle = v => /gradient/.test(v || '') ? `background:${v};-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;color:transparent;padding-right:.08em;margin-right:-.08em` : v ? `color:${v};-webkit-text-fill-color:currentColor;background:none` : '';
  /* Competition classifications: one place for ids, labels, routes and legacy aliases.
     Older data / stored configs may still say public / employee / staff (or PublicCompetition …) — compType() maps them. */
  const COMP_TYPES = {
    open: { id: 'OpenCompetition', showcase: 'openCompetition', label: 'Open Competitions', singular: 'Open Competition', short: 'Open',
      desc: 'Celebrating creativity and talent across our community.', route: 'competitions/open',
      icon: '<circle cx="12" cy="12" r="8.5"/><circle cx="8.5" cy="10" r="1.2"/><circle cx="12" cy="7.5" r="1.2"/><circle cx="15.5" cy="10" r="1.2"/><path d="M12 20.5c-1.5 0-2-1-2-2s1-1.8 2.2-1.8h1.6a3.2 3.2 0 0 0 3.2-3.2"/>' },
    internal: { id: 'InternalCompetition', showcase: 'internalCompetition', label: 'Internal Competitions', singular: 'Internal Competition', short: 'Internal',
      desc: 'Recognising creativity, excellence and achievements across our teams.', route: 'competitions/internal',
      icon: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20.5h7M10 17h4v3.5h-4z"/>' }
  };
  const LEGACY_COMP_TYPE = { public: 'open', employee: 'internal', staff: 'internal', OpenCompetition: 'open', InternalCompetition: 'internal', PublicCompetition: 'open', EmployeeCompetition: 'internal', StaffCompetition: 'internal' };
  const compType = t => COMP_TYPES[t] ? t : LEGACY_COMP_TYPE[t] || t;
  /* homepage showcase content types (legacy publicCompetition / employeeCompetition still accepted) */
  const SHOWCASE_TYPES = [['event', 'Event'], ...Object.values(COMP_TYPES).map(t => [t.showcase, t.singular])];
  const showcaseType = t => ({ publicCompetition: 'openCompetition', employeeCompetition: 'internalCompetition', staffCompetition: 'internalCompetition' })[t] || t;
  /* competitions with their approved, visible entries and winners (from the photograph objects in the submission rows) */
  const competitionOf = r => {
    const a = DB.camel(r.appearance_settings_json || {}), open = r.competition_type === 'OPEN';
    const groups = DB.camel(r.judging_settings_json || {}).awardGroups || [];
    const imgs = DB.publicImages(r);
    const entries = imgs.map(({ img, sub }) => { const b = BRANCH[sub.branch_id], p = sub.participant_details_json || {}, type = p.entrant_type && p.entrant_type !== 'employee' ? p.entrant_type : '';
      return { id: DB.baseName(img.file_name), media: DB.baseName(img.file_name), name: (open ? sub.participant_name : p.entrant_name || EMPNAME[sub.epf_no]) || '', title: img.caption || '',
        category: img.category_id ?? null, ...(type ? { type } : {}),
        ...(!open && b && type !== 'branch' ? { branch: b.branch_name } : {}), ...(p.region || (!open && b && type === 'branch') ? { region: p.region || (b.province_name ? b.province_name + ' Province' : '') } : {}),
        ...(p.members ? { members: p.members } : {}), visibility: 'public' }; });
    /* winners come straight from competitions.winners_json (array order = display order), shown only while the results are public */
    const perCat = {};                                           // order = place among the winners of the same category
    const recognitions = (r.judging_settings_json || {}).results_public === false ? [] : DB.winnersOf(r).map(({ w, img }) => ({ entry: DB.baseName(img.file_name), title: w.award_name || '', group: w.award_group,
      ...(w.award_rank != null ? { rank: w.award_rank } : {}), order: perCat[w.category_id ?? ''] = (perCat[w.category_id ?? ''] || 0) + 1, ...(w.is_featured ? { pinned: true } : {}) }));
    imgs.forEach(({ img }) => { DIR[DB.baseName(img.file_name)] = DIR[DB.baseName(img.file_name)] || r.approved_folder_path; });
    assetDir(r.cover_image_path);
    return { id: r.competition_id, slug: r.slug, title: r.competition_name, ...(a.short ? { short: a.short } : {}), type: open ? 'open' : 'internal', category: catName(r.category_id),
      year: a.year, date: r.competition_start_date || undefined, ...(a.dateLabel ? { dateLabel: a.dateLabel } : {}), description: r.description || '',
      visibility: DB.isPublished(r) ? 'public' : 'draft', galleryUrl: a.galleryUrl ?? null, ...(a.presentation ? { presentation: a.presentation } : {}),
      display: a.display || {}, theme: a.theme || undefined, cover: r.cover_image_path ? DB.baseName(r.cover_image_path) : undefined,
      labels: a.labels || {}, stats: a.stats || [], showEntries: a.showEntries !== false, showEntryInfo: a.showEntryInfo !== false,
      categories: DB.camel((r.submission_settings_json || {}).categories || []), groups, entries, recognitions };
  };
  EVENTS.forEach(e => { const r = T('events').find(x => x.event_id === e.key); if (r) assetDir(r.cover_image_path); });
  const DATA = {
    past: EVENTS.filter(e => e.date),
    departments: T('departments').map(d => ({ id: d.department_id, name: d.department_name, short: d.department_short_name || d.department_name, get photoCount() { return PHOTOS.filter(p => p.dept === d.department_name).length; } })),
    branchMaster: T('region_branch').map(b => ({ branchId: b.branch_id, branchCode: b.branch_code, branchName: b.branch_name, province: b.province_name, region: b.district_name,
      regionId: b.region_id, regionName: b.region_name, latitude: b.latitude, longitude: b.longitude, isActive: b.is_active !== false, verified: b.location_verified === true })),
    competitions: T('competitions').map(competitionOf)
  };
  /* ---- branch grouping for every branch selector (one shared source: data/GALLERY_REGION_BRANCH.json) ----
     Official operational regions (region_id / region_name) are used once they are complete (16 active regions, every active
     branch assigned); until then selectors group by province. Counts = published photographs whose submission names the branch. ---- */
  function branchGroups() {
    const active = DATA.branchMaster.filter(b => b.isActive), cnt = name => PHOTOS.filter(p => p.branch === name).length;
    const R = [...new Map(active.filter(b => b.regionId).map(b => [b.regionId, b.regionName || b.regionId])).entries()];
    if (R.length >= 16 && active.every(b => b.regionId))
      return { kind: 'region', label: 'Region', all: 'All regions', groups: R.map(([k, n]) => ({ key: k, name: n, branches: active.filter(b => b.regionId === k).map(b => [b.branchName, cnt(b.branchName)]) })) };
    const prov = [...new Set(active.map(b => b.province).filter(Boolean))];
    return { kind: 'province', label: 'Province', all: 'All provinces', groups: prov.map(p => ({ key: p, name: p, branches: active.filter(b => b.province === p).map(b => [b.branchName, cnt(b.branchName)]) })) };
  }
  const ALL = [].concat(...Object.values(ALBUMS).map(a => a.photos), ...Object.values(EXTRA));

  const LAYOUTS = {
    3: ['1/1/3/5', '1/5/3/9', '1/9/3/13'], 4: ['1/1/3/5', '1/5/3/9', '1/9/2/13', '2/9/3/13'],
    5: ['1/1/3/7', '1/7/2/10', '1/10/2/13', '2/7/3/10', '2/10/3/13'], 6: ['1/1/2/6', '1/6/2/10', '1/10/2/13', '2/1/3/4', '2/4/3/8', '2/8/3/13'],
    7: ['1/1/3/6', '1/6/2/8', '1/8/2/10', '1/10/2/13', '2/6/3/9', '2/9/3/11', '2/11/3/13'],
    8: ['1/1/3/5', '1/5/2/7', '1/7/2/10', '1/10/2/13', '2/5/3/7', '2/7/3/9', '2/9/3/11', '2/11/3/13'],
    9: ['1/1/3/5', '1/5/2/7', '1/7/2/9', '1/9/2/11', '1/11/2/13', '2/5/3/7', '2/7/3/9', '2/9/3/11', '2/11/3/13']
  };

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* photo tile: name = photo id or '' for placeholder */
  function ph(name, o = {}) {
    const st = o.style ? ` style="${o.style}"` : '';
    const cls = 'ph' + (o.contain ? ' contain' : '') + (o.zoom ? ' zoom' : '') + (name ? '' : ' empty') + (o.cls ? ' ' + o.cls : '');
    const data = (o.zoom && name ? ` data-photo="${name}"` : '') + (o.attr ? ' ' + o.attr : '');
    if (!name) return `<div class="${cls}"${st}>${o.label ? `<span class="cap">${esc(o.label)}</span>` : ''}</div>`;
    const s = src(name, o.thumb);
    if (o.contain) return `<div class="${cls}"${st}${data}><img class="blur" src="${src(name, true)}" alt="" aria-hidden="true"><img class="main" src="${s}" alt="${esc(o.label || '')}"></div>`;
    if (o.responsive) return `<div class="${cls}"${st}${data}><img src="${src(name, true)}" srcset="${src(name, true)} 420w, ${src(name)} 1100w" sizes="${o.sizes || '(max-width:760px) 50vw, 30vw'}" alt="${esc(o.label || '')}" loading="${o.priority ? 'eager' : 'lazy'}" decoding="async"${o.priority ? ' fetchpriority="high"' : ''} onload="this.parentNode.classList.add('ok')" onerror="this.parentNode.classList.add('ok')"></div>`;
    return `<div class="${cls}"${st}${data}><img src="${s}" alt="${esc(o.label || '')}" loading="lazy" decoding="async"></div>`;
  }

  const imgCache = {};
  const preload = list => Promise.all(list.map(s => imgCache[s] || (imgCache[s] = new Promise(res => {
    const i = new Image(); i.onload = () => Promise.race([i.decode ? i.decode().catch(() => {}) : 0, new Promise(r => setTimeout(r, 250))]).then(res); i.onerror = res; i.src = s; setTimeout(res, 8000);
  }))));

  function header(active) {
    const items = [['Home', 'home'], ['Events', 'events'], ['Gallery', 'gallery'], ['Competitions', 'competitions']];
    const COMP = Object.values(COMP_TYPES).map(t => [t.label, t.desc, t.route, t.icon]);
    const ddIc = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
    const link = ([n, r]) => r === 'competitions'
      ? `<div class="nav-dd${n === active ? ' on' : ''}"><button type="button" class="nav-dd-t${n === active ? ' on' : ''}" aria-haspopup="true" aria-expanded="false">${n}<span class="nav-dd-chev" aria-hidden="true"></span></button>
          <div class="nav-dd-menu" role="menu">${COMP.map(([t, s, h, ic]) => `<a role="menuitem" href="#/${h}">${ddIc(ic)}<span><b>${t}</b><small>${s}</small></span></a>`).join('')}</div></div>`
      : `<a href="#/${r}" class="${n === active ? 'on' : ''}">${n}</a>`;
    const links = items.map(link).join('');
    const mlinks = items.map(([n, r]) => r === 'competitions'
      ? `<span class="m-group${n === active ? ' on' : ''}">Competitions</span>${COMP.map(([t, , h]) => `<a class="m-sub" href="#/${h}">${t}</a>`).join('')}`
      : `<a href="#/${r}" class="${n === active ? 'on' : ''}">${n}</a>`).join('');
    return `<header class="site-header">
      <a class="brand" href="#/home"><img class="logo" src="images/branding/slic-logo.png" alt="SLIC General"><span class="sep"></span><img class="anniv" src="images/branding/anniv65.png" alt="65th Anniversary — Years of Trust, Protection and Progress"></a>
      <nav class="nav">${links}</nav>
      <form class="search" onsubmit="event.preventDefault();location.hash='#/gallery'"><input placeholder="Search events, branches, photos…" aria-label="Search"><button class="go" aria-label="Search"></button></form>
      <button class="burger" aria-label="Menu" onclick="document.querySelector('.mobile-nav').classList.toggle('open')"><span></span><span></span><span></span></button>
    </header><nav class="mobile-nav">${mlinks}</nav>`;
  }
  /* Competitions dropdown: click toggles (hover also opens on desktop via CSS); outside click, Escape or choosing closes */
  document.addEventListener('click', e => {
    const t = e.target.closest('.nav-dd-t'), open = document.querySelector('.nav-dd.open');
    if (t) { const dd = t.parentNode, on = !dd.classList.contains('open'); open && open !== dd && open.classList.remove('open'); dd.classList.toggle('open', on); t.setAttribute('aria-expanded', on); if (on) dd.querySelector('a').focus({ preventScroll: true }); return; }
    if (open && (!open.contains(e.target) || e.target.closest('a'))) { open.classList.remove('open'); open.querySelector('.nav-dd-t').setAttribute('aria-expanded', 'false'); }
    if (e.target.closest('.mobile-nav a')) document.querySelector('.mobile-nav')?.classList.remove('open');
  });
  document.addEventListener('keydown', e => {
    const dd = document.querySelector('.nav-dd.open'); if (!dd) return;
    const items = [...dd.querySelectorAll('a')], i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { dd.classList.remove('open'); dd.querySelector('.nav-dd-t').setAttribute('aria-expanded', 'false'); dd.querySelector('.nav-dd-t').focus(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
  });
  const footer = () => `<footer class="site-footer">
    <img class="footer-waves" src="images/branding/home-footer-waves.svg" alt="">
    <img class="footer-skyline" src="images/branding/home-footer-skyline.svg" alt="SLIC building and Sri Lankan landmarks">
  </footer>`;

  /* ---- full-screen viewer (shared) ----
     openViewer(list, start, title, opts)
       list:  live array of [photoId, caption, info?]; info = { event, eventKey } (the gallery may append to it while open)
       title: heading shown top-left (e.g. "Photo Gallery" or the event name)
       opts.more():      load the next batch when nearing the end → Promise<boolean added>
       opts.eventLink:   show "View <event> Gallery" (Gallery page only)
     Keyboard: ← → navigate, Esc closes. No download control. */
  const VI = {
    prev: '<path d="m14.5 5-7 7 7 7"/>', next: '<path d="m9.5 5 7 7-7 7"/>', close: '<path d="M6 6l12 12M18 6 6 18"/>',
    play: '<path d="M8 5.5v13l10.5-6.5z"/>', pause: '<path d="M8.5 5.5v13M15.5 5.5v13"/>',
    fs: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', fsx: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
    album: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m20.5 16-4.5-4.5L7 19.5"/>'
  };
  const vic = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${VI[k]}</svg>`;

  function openViewer(list, start, title, opts = {}) {
    let i = Math.max(0, start), slide = null, fetching = false, drawnThumbs = 0;
    const el = document.createElement('div'); el.className = 'viewer'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', title || 'Photo viewer');
    el.innerHTML = `<div class="viewer-top">
        <div class="vt-left"><b class="v-count"></b><span class="v-title">${esc(title || '')}</span></div>
        <div class="tools">
          <button class="vt-btn" data-a="slide"></button>
          <button class="vt-btn" data-a="fs"></button>
          ${opts.eventLink ? '<a class="vt-event" data-a="event" href="#"></a>' : ''}
          <button class="vt-close" data-a="close" aria-label="Close gallery" title="Close (Esc)">${vic('close')}</button>
        </div></div>
      <div class="viewer-main">
        <button class="nav-btn prev" data-a="prev" aria-label="Previous photograph">${vic('prev')}</button>
        <img class="v-img" alt="" draggable="false">
        <button class="nav-btn next" data-a="next" aria-label="Next photograph">${vic('next')}</button>
      </div>
      <div class="viewer-info"><b class="v-cap"></b><span class="v-meta"></span></div>
      <div class="viewer-strip">
        <button class="strip-nav" data-a="sl" aria-label="Earlier thumbnails">${vic('prev')}</button>
        <div class="strip" role="listbox" aria-label="Photographs"></div>
        <button class="strip-nav" data-a="sr" aria-label="Later thumbnails">${vic('next')}</button>
      </div>`;
    const $ = s => el.querySelector(s), strip = $('.strip'), img = $('.v-img');
    const arrows = () => { const max = strip.scrollWidth - strip.clientWidth - 2; el.querySelector('[data-a=sl]').disabled = strip.scrollLeft <= 2; el.querySelector('[data-a=sr]').disabled = strip.scrollLeft >= max; };
    const syncThumbs = () => {                       // append thumbnails for photos the gallery added since last time
      if (drawnThumbs < list.length) {
        strip.insertAdjacentHTML('beforeend', list.slice(drawnThumbs).map(([m, l], k) => `<button data-i="${drawnThumbs + k}" role="option" aria-label="${esc(l || 'Photograph ' + (drawnThumbs + k + 1))}"><img src="${src(m, true)}" alt="" draggable="false" loading="lazy"></button>`).join(''));
        drawnThumbs = list.length;
      }
    };
    const toolbar = () => {
      const fsOn = !!document.fullscreenElement;
      $('[data-a=slide]').innerHTML = `${vic(slide ? 'pause' : 'play')}<span>${slide ? 'Pause slideshow' : 'Slideshow'}</span>`;
      $('[data-a=fs]').innerHTML = `${vic(fsOn ? 'fsx' : 'fs')}<span>${fsOn ? 'Exit full screen' : 'Full screen'}</span>`;
    };
    function draw() {
      syncThumbs();
      const [n, l, info = {}] = list[i];
      $('.v-count').innerHTML = `${i + 1} <span>/ ${list.length}</span>`;
      img.classList.add('swap');
      const next = new Image(); next.src = src(n);
      const show = () => { if (list[i][0] !== n) return; img.src = next.src; img.alt = l || ''; img.classList.remove('swap'); };
      next.decode ? next.decode().then(show, show) : (next.onload = show);
      $('.v-cap').textContent = l || '';
      $('.v-meta').textContent = info.event || '';
      $('.v-meta').hidden = !info.event;
      const ev = $('.vt-event');
      if (ev) { ev.hidden = !info.eventKey; ev.innerHTML = `${vic('album')}<span>View ${esc(info.event || 'Event')} Gallery</span><i aria-hidden="true">→</i>`; ev.href = '#/event?id=' + encodeURIComponent(info.eventKey || ''); ev.title = 'View ' + (info.event || 'event') + ' gallery'; ev.setAttribute('aria-label', ev.title); }
      strip.querySelectorAll('.on').forEach(b => { b.classList.remove('on'); b.setAttribute('aria-selected', 'false'); });
      const on = strip.querySelector(`[data-i="${i}"]`);
      if (on) { on.classList.add('on'); on.setAttribute('aria-selected', 'true'); strip.scrollTo({ left: on.offsetLeft - strip.clientWidth / 2 + on.offsetWidth / 2, behavior: 'smooth' }); }
      toolbar(); setTimeout(arrows, 350);
    }
    const go = d => {
      if (d > 0 && opts.more && !fetching && i >= list.length - 3) {   // near the end: ask the gallery for its next batch
        const atEnd = i === list.length - 1; fetching = true;
        opts.more().then(added => { fetching = false; if (added) { if (atEnd) i++; draw(); } else if (atEnd) { i = 0; draw(); } }, () => { fetching = false; });
        if (atEnd) return;
      }
      i = (i + d + list.length) % list.length; draw();
    };
    const close = () => { clearInterval(slide); slide = null; if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); el.remove(); document.removeEventListener('keydown', key); document.removeEventListener('fullscreenchange', toolbar); removeEventListener('hashchange', close); document.body.style.overflow = ''; };
    const key = e => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); if (e.key === 'Escape') close(); };
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-a],[data-i]'); if (!b) return;
      if (b.dataset.i) { i = +b.dataset.i; draw(); return; }
      const a = b.dataset.a;
      if (a === 'prev') go(-1); if (a === 'next') go(1); if (a === 'close') close();
      if (a === 'sl' || a === 'sr') strip.scrollBy({ left: (a === 'sl' ? -1 : 1) * strip.clientWidth * .8, behavior: 'smooth' });
      if (a === 'fs') (document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen && el.requestFullscreen());
      if (a === 'slide') { if (slide) { clearInterval(slide); slide = null; } else slide = setInterval(() => go(1), 3500); toolbar(); }
      if (a === 'event') { e.preventDefault(); const href = b.getAttribute('href'); close(); location.hash = href; }   // stops slideshow, leaves gallery filters behind
    });
    el.addEventListener('contextmenu', e => { if (e.target.tagName === 'IMG') e.preventDefault(); });
    strip.addEventListener('scroll', arrows, { passive: true });
    let x0 = null; $('.viewer-main').addEventListener('touchstart', e => x0 = e.touches[0].clientX, { passive: true });
    $('.viewer-main').addEventListener('touchend', e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); x0 = null; });
    document.addEventListener('keydown', key); document.addEventListener('fullscreenchange', toolbar); addEventListener('hashchange', close); document.body.style.overflow = 'hidden';   // leaving the page (e.g. Back) closes it
    document.body.appendChild(el); draw(); $('.vt-close').focus({ preventScroll: true });
  }

  /* ================= gallery loading: config, photo library, paged feed, infinite gallery ================= */
  const galleryConfig = {
    initialPhotoCount: 24,      // first batch
    loadMoreCount: 24,          // each further batch
    scrollTriggerOffset: 300,   // px before the end of the loaded photos that the next batch starts loading
    shuffleOnInitialLoad: true, // a new seed per page visit / reload / different event
    shuffleOnFilterChange: false,
    shuffleOnLoadMore: false,
    infiniteScroll: true,
    lazyLoadImages: true
  };

  /* one record per published photo (a photo listed in several events belongs to all of them) */
  const FEATURED = new Set(HOME.hero.flatMap(h => h.photos));
  const PHOTOS = (() => {
    const m = new Map();
    EVENTS.forEach(e => e.photos.forEach(([f, caption, category]) => {
      const pid = id(f), own = !f.includes('/'), meta = e._meta[pid] || {};
      const r = m.get(pid) || m.set(pid, { id: pid, caption, category: '', events: [], year: e.year || 0, eventName: e.name, eventKey: e.key, featured: FEATURED.has(pid), published: true,
        branch: meta.branch || '', dept: meta.dept || '' }).get(pid);   // branch / department at the time of submission ('' when never recorded)
      if (!r.events.includes(e.key)) r.events.push(e.key);
      if (category) r.category = category;
      if (own) { r.year = e.year || 0; r.eventName = e.name; r.eventKey = e.key; r.caption = caption; }   // the album that holds the file
    }));
    return [...m.values()];
  })();

  const hash32 = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const newSeed = () => galleryConfig.shuffleOnInitialLoad ? ((window.crypto && crypto.getRandomValues) ? crypto.getRandomValues(new Uint32Array(1))[0] : Math.floor(Math.random() * 4294967296)).toString(36) : '0';

  /* Client-side stand-in for  GET /api/gallery/photos?eventId&year&branchId&departmentId&category&featuredOnly&sort&seed&cursor&limit
     Order = sort key, then hash(seed, photo id), then photo id → the same seed always gives the same order, so pages never overlap.
     Swap the body for a fetch() to the real endpoint; the callers don't change. */
  function matchingGalleryPhotos(q) {
    return PHOTOS.filter(p => p.published
      && (!q.eventId || p.events.includes(q.eventId)) && (!q.year || p.year === +q.year)
      && (!q.branchId || p.branch === q.branchId) && (!q.departmentId || p.dept === q.departmentId)
      && (!q.category || p.category === q.category) && (!q.featuredOnly || p.featured));
  }
  const countGalleryPhotos = q => matchingGalleryPhotos(q).length;

  function fetchGalleryPhotos(q) {
    const list = matchingGalleryPhotos(q);
    const rnd = p => hash32(q.seed + ':' + p.id);
    const by = { featured: (a, b) => b.featured - a.featured, newest: (a, b) => b.year - a.year, oldest: (a, b) => a.year - b.year, event: (a, b) => a.eventName.localeCompare(b.eventName) }[q.sort] || (() => 0);
    list.sort((a, b) => by(a, b) || rnd(a) - rnd(b) || (a.id < b.id ? -1 : 1));
    const start = +(q.cursor || 0), items = list.slice(start, start + q.limit), next = start + items.length;
    return Promise.resolve({ items, total: list.length, nextCursor: next < list.length ? String(next) : null });
  }

  /* masonry layout settings (one place; CSS reads the margins/gap/radius from the custom properties set below) */
  const galleryLayoutConfig = {
    columns: [[1140, 5], [880, 4], [640, 3], [280, 2], [0, 1]],   // [min gallery width (px), columns] — the gallery's own width, so narrower layouts (Explorer) get fewer columns
    desktopGap: 10, mobileGap: 6,
    desktopMargin: 28, mobileMargin: 10,
    borderRadius: 7,
    minRatio: 0.55, maxRatio: 1.7      // height / width limits for very wide or very tall photos (cropped centre)
  };
  const SIZES = Object.fromEntries(EVENTS.flatMap(e => Object.entries(e._meta).filter(([, m]) => m.w && m.h).map(([k, m]) => [k, [m.w, m.h]])));   // { id: [width, height] } from the photograph objects, so tiles are sized before the image loads

  /* infiniteGallery(host, { query: () => params, title, empty, onTotal, showEvent })
     showEvent: true shows the event name + description on every tile (Gallery); false keeps tiles bare (Event Gallery).
     Shared by the Gallery and Event Gallery pages. Loads batches through fetchGalleryPhotos as the visitor scrolls;
     call .reload() after filters change (pagination resets, the seed inside query stays, replies to an older filter are ignored).
     Layout: absolutely positioned masonry. Tiles stay in feed order in the DOM (keyboard / screen-reader order), each goes into
     the currently shortest column, and heights come from SIZES — so nothing moves when images finish loading. */
  function infiniteGallery(host, opts) {
    const C = galleryConfig, L = galleryLayoutConfig;
    let loaded = [], view = [], cursor = null, done = false, busy = false, failed = false, token = 0, total = 0;
    let cols = 0, cw = 0, gap = 0, colH = [];
    host.innerHTML = '<div class="ig-grid ig-masonry" role="list"></div><div class="ig-foot" aria-live="polite"></div><div class="ig-sentinel" aria-hidden="true"></div>';
    const grid = host.querySelector('.ig-grid'), foot = host.querySelector('.ig-foot'), sentinel = host.querySelector('.ig-sentinel');
    const vw = () => document.documentElement.clientWidth || innerWidth;   // layout width (innerWidth can be stale on mobile)
    const colCount = () => L.columns.find(([w]) => (grid.clientWidth || vw()) >= w)[1];
    const ratio = p => { const s = SIZES[p.id]; return Math.min(L.maxRatio, Math.max(L.minRatio, s ? s[1] / s[0] : 0.75)); };
    const info = p => [p.eventName, p.category].filter(Boolean).join(' · ');
    const tile = (p, k) => `<button class="ph zoom ig-tile" role="listitem" data-photo="${p.id}" data-k="${k}" aria-label="${esc(p.caption)}, ${esc(info(p))}. Open photograph">
        <img src="${src(p.id, true)}" srcset="${src(p.id, true)} 420w, ${src(p.id)} 1100w" sizes="(max-width:760px) ${Math.round(100 / Math.max(1, colCount()))}vw, ${Math.round(100 / colCount())}vw" alt="" loading="${k < 10 ? 'eager' : 'lazy'}" decoding="async"${k < 5 ? ' fetchpriority="high"' : ''} onload="this.parentNode.classList.add('ok')" onerror="this.parentNode.classList.add('ok')">
        ${opts.showEvent ? `<span class="ig-info"><b class="ig-event">${esc(p.eventName)}</b>${p.caption ? `<span class="ig-desc">${esc(p.caption)}</span>` : ''}</span>` : ''}</button>`;

    function measure() {
      cols = colCount(); gap = vw() >= 768 ? L.desktopGap : L.mobileGap;
      cw = (grid.clientWidth - gap * (cols - 1)) / cols; colH = Array(cols).fill(0);
    }
    function position(el, r) {                  // next tile into the shortest column
      const c = colH.indexOf(Math.min(...colH)), h = Math.round(cw * r);
      el.style.cssText = `width:${cw}px;height:${h}px;transform:translate(${Math.round(c * (cw + gap))}px,${colH[c]}px)`;
      colH[c] += h + gap; grid.style.height = Math.max(0, Math.max(...colH) - gap) + 'px';
    }
    function place(items, from) {               // append only: tiles already on screen keep their place
      if (!cols) measure();
      grid.insertAdjacentHTML('beforeend', items.map((p, j) => tile(p, from + j)).join(''));
      const els = grid.querySelectorAll('.ig-tile'); items.forEach((p, j) => position(els[from + j], ratio(p)));
    }
    function relayout() {                       // width changed: same photos, same order, new columns
      if (!loaded.length) return;
      measure(); grid.querySelectorAll('.ig-tile').forEach((el, k) => position(el, ratio(loaded[k])));
    }
    function skeleton() {
      grid.innerHTML = ''; measure();
      const rs = [.75, .56, .66, .75, .56, .75, .66, .56, .75, .66];
      for (let k = 0; k < cols * 2; k++) { grid.insertAdjacentHTML('beforeend', '<div class="ph ig-skel"></div>'); position(grid.lastChild, rs[k % rs.length]); }
      cols = 0;                                 // real tiles start from a fresh measurement
    }
    const fmt = n => n.toLocaleString('en-GB');
    function drawFoot() {
      if (!total && done) { grid.style.height = '0px'; foot.innerHTML = opts.empty || '<p class="ig-end">No photographs match.</p>'; return; }
      const prog = `<span class="ig-prog">Showing ${fmt(loaded.length)} of ${fmt(total)} photograph${total === 1 ? '' : 's'}</span>`;
      foot.innerHTML = failed ? `${prog}<span class="ig-err">Couldn’t load more photographs. <button class="btn sm ghost" data-ig-retry>Retry</button></span>`
        : busy ? `<span class="ig-loading"><i></i>Loading more moments…</span>`
        : done ? `${prog}<span class="ig-end">You’ve explored all the moments.</span>` : prog;
    }
    function loadMore() {
      if (busy || done) return Promise.resolve(false);
      const t = token, limit = loaded.length ? C.loadMoreCount : C.initialPhotoCount;
      busy = true; failed = false; if (loaded.length) drawFoot();
      return (opts.fetch || fetchGalleryPhotos)({ ...opts.query(), cursor, limit }).then(res => {   // opts.fetch: another source with the same reply shape (competition entries)
        if (t !== token) return false;                       // a newer filter selection replaced this request
        busy = false;
        if (!loaded.length) { grid.innerHTML = ''; cols = 0; }
        const fresh = res.items.filter(p => !loaded.some(x => x.id === p.id));   // never show a photo twice
        place(fresh, loaded.length); loaded.push(...fresh); view.push(...fresh.map(p => [p.id, p.caption, { event: opts.showEvent ? p.eventName : p.category, eventKey: p.eventKey }]));
        total = res.total; cursor = res.nextCursor; done = !cursor; opts.onTotal && opts.onTotal(total);
        drawFoot(); requestAnimationFrame(check);
        return fresh.length > 0;
      }, () => { if (t === token) { busy = false; failed = true; drawFoot(); } return false; });
    }
    const check = () => { if (!done && !busy && !failed && C.infiniteScroll && sentinel.getBoundingClientRect().top < innerHeight + C.scrollTriggerOffset) loadMore(); };
    const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es[0].isIntersecting && check(), { rootMargin: `0px 0px ${C.scrollTriggerOffset}px 0px` }) : null;
    io ? io.observe(sentinel) : addEventListener('scroll', check, { passive: true });
    let lastW = 0, rz = 0;
    const onWidth = () => { const w = grid.clientWidth; if (w && w !== lastW) { lastW = w; cancelAnimationFrame(rz); rz = requestAnimationFrame(relayout); } };
    'ResizeObserver' in window ? new ResizeObserver(onWidth).observe(grid) : addEventListener('resize', onWidth);
    host.addEventListener('click', e => {
      if (e.target.closest('[data-ig-retry]')) { failed = false; loadMore(); return; }
      const t = e.target.closest('[data-photo]'); if (!t) return;
      openViewer(view, view.findIndex(v => v[0] === t.dataset.photo), opts.title, { more: loadMore, eventLink: !!opts.showEvent });
    });
    function reload() {
      token++; loaded = []; view = []; cursor = null; done = false; busy = false; failed = false; total = 0;
      skeleton(); foot.innerHTML = '';
      const hh = document.querySelector('.site-header')?.offsetHeight || 0, top = host.getBoundingClientRect().top;
      if (top < hh) scrollBy(0, top - hh - 90);              // back to the start of the photos
      return loadMore();
    }
    reload();
    return { reload, get total() { return total; } };
  }


  /* ---- Sliders (home page and the two competition landing pages), from website_content.
     A slide names an event or competition (featured_content_json.slides). Its photographs: in MANUAL mode the chosen
     slider_images_json references of that source (plus CUSTOM promotional images of that slide); in AUTO mode, or when nothing was
     chosen, winners (winners_json) and / or approved photographs, newest first or shuffled once per page load. A reference whose
     photograph is no longer approved / published, or a WINNER pick that lost its award, is left out, and so are unpublished,
     disabled, out-of-date or photo-less slides. ---- */
  const SRC_KIND = { EVENT: 'event', OPEN_COMPETITION: 'open', INTERNAL_COMPETITION: 'internal' };
  const PAGE_OF = { open: 'OPEN_COMPETITIONS', internal: 'INTERNAL_COMPETITIONS' };
  const todayLK = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const LOAD_SEED = Math.floor(Math.random() * 2147483646) + 1, shuffled = new Map();
  const shuffleOnce = (key, list) => { if (!shuffled.has(key)) { let s = LOAD_SEED; const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) { s = s * 16807 % 2147483647; const j = s % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } shuffled.set(key, a); } return shuffled.get(key); };
  /* the approved, published photographs a slide may use: { ids (newest first), winners (winners_json order), label(id) } */
  function sliderSource(type, id) {
    const kind = SRC_KIND[type];
    if (kind === 'event') { const e = byKey[id], p = (e && e.publishing) || {};
      if (!e || (p.status || 'published') !== 'published' || (p.visibility || 'public') !== 'public') return null;
      const A = ALBUMS[e.key], t = A && A.photos ? A.photos : tuples(e);
      return { kind, rec: e, ids: tuples(e).map(x => x[0]).reverse(), winners: [], label: m => (t.find(x => x[0] === m) || [])[1] || '' }; }
    const c = DATA.competitions.find(x => x.id === id || x.slug === id);
    if (!kind || !c || c.type !== kind || c.visibility !== 'public') return null;
    const media = en => (c.entries.find(x => x.id === en) || {}).media;
    return { kind, rec: c, ids: c.entries.map(x => x.media).reverse(), winners: [...new Set(c.recognitions.map(r => media(r.entry)).filter(Boolean))],
      label: m => { const en = c.entries.find(x => x.media === m), r = en && c.recognitions.find(x => x.entry === en.id); return r ? r.title : ''; } };
  }
  function slidePhotos(row, slide, src0) {
    const S = row.slider_settings_json || {}, max = Math.max(1, Math.min(9, +slide.layout || +S.max_photos || 9));
    const pick = r => (r.slider_images_json || []).filter(i => i.source_type === 'CUSTOM' ? i.slide_id === slide.slide_id : i.source_type === slide.source_type && i.source_id === slide.source_id)
      .map(i => { if (i.source_type === 'CUSTOM') return DB.SLIDER_DIR[r.page_key] + '/' + i.file_name;
        const m = DB.baseName(i.file_name); return src0.ids.includes(m) && (i.selected_as !== 'WINNER' || src0.winners.includes(m)) ? m : null; }).filter(Boolean);
    let list = S.mode === 'AUTO' ? [] : pick(row);
    if (!list.length && S.mode !== 'AUTO' && row.page_key === 'HOME' && src0.kind !== 'event') list = pick(contentRow(PAGE_OF[src0.kind]));   // the competition page's own selection
    if (!list.length) { const pool = [...new Set([...(S.include_winners !== false ? src0.winners : []), ...(S.include_approved !== false ? src0.ids : [])])];
      list = S.selection === 'RANDOM' ? shuffleOnce(row.page_key + '|' + slide.slide_id, pool) : pool; }
    return [...new Set(list)].slice(0, max);
  }
  function resolveShowcaseItem(it, row = HOME_ROW) {          // → slide for a slider, or { error } explaining why it can't be shown
    const today = todayLK(), S = row.slider_settings_json || {};
    if (it.enabled === false) return { error: 'Disabled' };
    if (it.start && today < it.start) return { error: 'Starts ' + it.start };
    if (it.end && today > it.end) return { error: 'Ended ' + it.end };
    if (row.page_key === 'HOME' && it.source_type !== 'EVENT' && S.include_competitions === false) return { error: 'Competitions are switched off for this slider' };
    const so = sliderSource(it.source_type, it.source_id);
    if (!so) return { error: it.source_type === 'EVENT' ? 'Event not published' : 'Competition not published' };
    const media = slidePhotos(row, it, so);
    if (!media.length) return { error: 'No published photographs' };
    const photos = media.map(m => [m, so.label(m)]), duration = it.duration || S.interval_ms || 0;
    if (so.kind === 'event') {
      const e = so.rec, A = ALBUMS[e.key] || {}, th = { ...THEMES.base, ...A, ...(it.theme || {}) }, words = e.name.split(' ');
      return { key: e.key, kind: 'event', name: it.label || A.name || e.name, eyebrow: it.eyebrow || A.eyebrow || 'Event gallery', pre: it.title ? '' : A.pre ?? '', hi: it.title || A.hi || words[0], post: it.title ? '' : A.post ?? (words.length > 1 ? ' ' + words.slice(1).join(' ') : ''),
        slogan: it.sub || A.slogan || e.slogan || '', bg: th.bg, eye: th.eye, title: th.title, hiC: th.hiC, sub: th.sub, btn: it.action || A.btn || `View ${e.name} Gallery`, btnBg: th.btnBg, btnFg: th.btnFg,
        href: '#/event?id=' + encodeURIComponent(e.key), photos, show: media.length, layout: it.layout || 0, duration };
    }
    const c = so.rec, d = c.display || {}, th = { ...(c.theme || {}), ...(it.theme || {}) };
    return { key: c.slug, id: c.id, kind: so.kind, rec: c, name: it.label || c.short || c.title, eyebrow: it.eyebrow || d.eyebrow || '', pre: it.title ? '' : d.pre || '', hi: it.title || d.hi || c.title, post: it.title ? '' : d.post || '',
      slogan: it.sub || d.sub || c.description || '', bg: th.bg, eye: th.eye, title: th.title, hiC: th.hiC, sub: th.sub, btnBg: th.btnBg, btnFg: th.btnFg,
      btn: it.action || (so.kind === 'open' ? `Explore ${c.short || c.title} Competition` : 'View Competition Winners'),
      href: c.galleryUrl || '#/competition?id=' + encodeURIComponent(c.slug), photos, show: media.length, awards: !!it.award_labels,
      art: c.presentation === 'artwork', layout: it.layout || 0, duration };
  }
  /* resolved slides of a page: 'HOME', 'OPEN_COMPETITIONS' or 'INTERNAL_COMPETITIONS' (row: an unsaved admin copy, for previews) */
  const pageSlides = (key = 'HOME', row = contentRow(key)) => row.slider_enabled === false ? [] : ((row.featured_content_json || {}).slides || []).map(s => resolveShowcaseItem(s, row)).filter(s => !s.error);
  const showcaseSlides = row => pageSlides('HOME', row || HOME_ROW);

  /* ---- Site settings (Admin → Settings → General) and the main category list (Admin → Settings → Categories).
     Stored in data/GALLERY_SETTINGS.json and data/GALLERY_CATEGORIES.json. Prototype: changes made in Admin are saved in this browser and override the
     files for this browser only; production saves them through the settings API so every visitor gets them. ---- */
  const SITE_KEY = 'slic.siteSettings', CAT_KEY = 'slic.mainCategories';
  const SET = T('settings')[0] || {};
  const siteSettings = () => ({ showDeptFilter: SET.show_department_filter !== false, showCategoryFilter: SET.show_category_filter !== false, ...(readStore(SITE_KEY) || {}) });
  const catKey = n => String(n || '').trim().toLowerCase();
  /* the saved list, or data/GALLERY_CATEGORIES.json; any category already used by an event or competition is added (migration keeps every association) */
  function mainCategories(extraNames = []) {
    const L = (readStore(CAT_KEY) || T('categories').slice().sort((a, b) => a.display_order - b.display_order)
      .map(c => ({ id: 'cat-' + c.category_id, name: c.category_name, color: c.category_color, icon: c.category_icon, active: c.is_active !== false }))).map((c, i) => ({ id: c.id || 'cat-' + i, ...c }));
    const have = new Set(L.map(c => catKey(c.name)));
    [...EVENTS.map(e => e.category), ...DATA.competitions.map(c => c.category), ...extraNames].forEach(n => { n = String(n || '').trim();
      if (n && !have.has(catKey(n))) { have.add(catKey(n)); L.push({ id: 'cat-m' + L.length, name: n, color: '#5B7385', icon: 'tag', active: true }); } });
    return L; }
  const sortByCategory = names => { const o = mainCategories().map(c => catKey(c.name)); const i = n => { const k = o.indexOf(catKey(n)); return k < 0 ? 999 : k; }; return [...names].sort((a, b) => i(a) - i(b) || String(a).localeCompare(b)); };

  EVENTS.forEach(e => delete e._meta);
  /* employee directory: data/GALLERY_EMPLOYEES.json + roles from data/GALLERY_ADMIN_USERS.json (contact details only ever come from employees).
     The prototype people have no EPF numbers yet (keyed SAMPLE-<initials>), so empNo stays blank for them. */
  const employeeDirectory = () => { const roles = Object.fromEntries(T('admin_users').filter(a => a.is_active !== false).map(a => [a.epf_no, (a.permissions_json || {}).roles || [a.role]]));
    return T('employees').map(e => ({ id: e.epf_no, empNo: /^SAMPLE-/.test(e.epf_no) ? '' : e.epf_no, name: e.employee_name, initials: e.employee_name.split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase(),
      designation: '', branch: (BRANCH[e.branch_id] || {}).branch_name || '', dept: (DEPT[e.department_id] || {}).department_name || '', roles: roles[e.epf_no] || [],
      active: e.employee_status === 'ACTIVE', email: e.email || '', mobile: e.mobile_no || '' })); };
  window.SLIC = { employeeDirectory, siteSettings, mainCategories, sortByCategory, SITE_KEY, CAT_KEY, galleryConfig, galleryLayoutConfig, PHOTOS, countGalleryPhotos, fetchGalleryPhotos, infiniteGallery, newSeed, branchGroups, EVENTS, HOME, DATA, ALBUMS, EXTRA, ALL, LAYOUTS, src, ph, esc, preload, header, footer, openViewer, photoSize: id => SIZES[id], contentRow, CONTENT_KEYS, sliderSource, slidePhotos, pageSlides, resolveShowcaseItem, showcaseSlides, COMP_TYPES, compType, SHOWCASE_TYPES, showcaseType, THEMES, hiStyle };
})();
