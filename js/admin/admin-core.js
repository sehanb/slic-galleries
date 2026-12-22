/* SLIC General — Gallery Administration · core
   AdminSidebar shell, router, prototype data store, permissions, shared UI helpers (dialogs, toasts, status pills).
   Everything that would be a backend call lives in ADM.store — swap its load/save/record methods for the real API. */
(function () {
  const { esc, ph } = SLIC;
  const ADM = window.ADM = { pages: {}, esc };
  /* thumbnails: library media ids go through the shared SLIC.ph; uploaded items carry their own small data-URL thumbnail */
  ADM.ph = (m, o = {}) => /^data:/.test(m || '') ? `<div class="ph a-upimg"${o.style ? ` style="${o.style}"` : ''}><img src="${m}" alt="" loading="lazy"></div>` : ph(m, o);
  const TODAY = new Date().toISOString().slice(0, 10);
  ADM.TODAY = TODAY;

  /* ---------- outline icons (24px grid, stroke) ---------- */
  const P = {
    dashboard: '<rect x="3.5" y="3.5" width="7" height="8" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="5" rx="1.5"/><rect x="13.5" y="11.5" width="7" height="9" rx="1.5"/><rect x="3.5" y="14.5" width="7" height="6" rx="1.5"/>',
    events: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/><path d="m9 14.5 2 2 4-4"/>',
    competitions: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20.5h7M10 17h4v3.5h-4z"/>',
    homepage: '<path d="M4 11 12 4l8 7"/><path d="M6 9.5V20h12V9.5"/><path d="M10 20v-5h4v5"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 19V7.5A1.5 1.5 0 0 1 5.5 6H10"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c1.2-3.6 4-5.5 7.5-5.5s6.3 1.9 7.5 5.5"/>',
    logout: '<path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14M10 16l-4-4 4-4M6 12h10"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
    back: '<path d="M15 5 8 12l7 7"/>', menu: '<path d="M4 7h16M4 12h16M4 17h16"/>', collapse: '<path d="M15 5 8 12l7 7M20 4v16"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="m4 18 5-5 4 4 3-3 4 4"/>',
    star: '<path d="m12 3.8 2.5 5.1 5.6.8-4 3.9 1 5.6-5.1-2.7-5 2.7.9-5.6-4-3.9 5.6-.8z"/>', clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    alert: '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17v.5"/>', upload: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M4.5 15v3.5A1.5 1.5 0 0 0 6 20h12a1.5 1.5 0 0 0 1.5-1.5V15"/>',
    trash: '<path d="M5 7h14M10 7V4.5h4V7M6.5 7l1 13h9l1-13"/>', up: '<path d="m6 14 6-6 6 6"/>', down: '<path d="m6 10 6 6 6-6"/>',
    publish: '<path d="M12 16V5M7.5 9.5 12 5l4.5 4.5"/><path d="M4.5 19.5h15"/>', archive: '<rect x="3.5" y="4.5" width="17" height="4.5" rx="1"/><path d="M5 9v10.5h14V9M10 13h4"/>',
    photos: '<rect x="6.5" y="3.5" width="14" height="13" rx="1.5"/><path d="M3.5 7v12.5a1 1 0 0 0 1 1H17"/><path d="m8 14 3.5-3.5L14 13l2-2 3 3"/>',
    skip: '<path d="m5 6 7 6-7 6zM13 6l7 6-7 6z"/>', undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>', next: '<path d="m9 5 7 7-7 7"/>',
    zoomin: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5M8 11h6M11 8v6"/>', zoomout: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5M8 11h6"/>',
    full: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>', key: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h1M9.5 10h1M13 10h1M16.5 10h1M7 14h10"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3M12 14.5v2"/>', expand: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>', palette: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.3 0 1.8-.9 1.4-1.9-.5-1.2.3-2.3 1.6-2.3H17a3.5 3.5 0 0 0 3.5-3.5c0-5.2-3.8-9.3-8.5-9.3z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="14.5" cy="7" r="1"/>', copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="2"/><path d="M15.5 8.5V5.5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3"/>', history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.5-6L3.5 8.5"/><path d="M3.5 4v4.5H8M12 7.5V12l3 2"/>',
    award: '<circle cx="12" cy="9" r="5.5"/><path d="m8.5 13.5-1.5 7 5-2.5 5 2.5-1.5-7"/>', filter: '<path d="M4 5h16l-6 7.5V19l-4 1.5v-8z"/>', info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.5v.5"/>',
    strip: '<rect x="3" y="7" width="5" height="10" rx="1"/><rect x="9.5" y="7" width="5" height="10" rx="1"/><rect x="16" y="7" width="5" height="10" rx="1"/>', grid: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.5M4.5 12h.5M4.5 18h.5"/>', thumbup: '<path d="M7 11v9H4v-9zM7 11l4-7a2 2 0 0 1 2.5 2.3L13 10h5.5a2 2 0 0 1 2 2.4l-1.3 6A2 2 0 0 1 17.2 20H7"/>',
    desktop: '<rect x="3" y="4.5" width="18" height="12" rx="1.5"/><path d="M9 20h6M12 16.5V20"/>', mobile: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>',
    qr: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2.5v2.5H14zM18 18h2v2h-2zM14 19.5h1.5M19.5 14v1.5"/>', share: '<circle cx="6" cy="12" r="2.5"/><circle cx="17.5" cy="6" r="2.5"/><circle cx="17.5" cy="18" r="2.5"/><path d="m8.3 10.8 7-3.6M8.3 13.2l7 3.6"/>', download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M4.5 16v2.5A1.5 1.5 0 0 0 6 20h12a1.5 1.5 0 0 0 1.5-1.5V16"/>',
    briefcase: '<rect x="3.5" y="7.5" width="17" height="12" rx="2"/><path d="M9 7.5V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5v2M3.5 12.5h17"/>', lamp: '<path d="M12 3c2 2.5 3 4.2 3 5.8a3 3 0 0 1-6 0C9 7.2 10 5.5 12 3z"/><path d="M5 14h14l-2 4H7zM9 20.5h6"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20.5h7M10 17h4v3.5h-4z"/>', heart: '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>',
    users: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 19.5c.9-3 3.4-4.8 6.5-4.8s5.6 1.8 6.5 4.8M16 5.2a3.5 3.5 0 0 1 0 6.6M18 14.9c1.7.6 2.9 2.2 3.5 4.6"/>', book: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5zM20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5z"/>',
    tag: '<path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1 1 0 0 1 0 1.4l-7.3 7.3a1 1 0 0 1-1.4 0z"/><circle cx="8" cy="8" r="1.4"/>', globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.3 2.4 3.4 5.2 3.4 8.5s-1.1 6.1-3.4 8.5c-2.3-2.4-3.4-5.2-3.4-8.5S9.7 5.9 12 3.5z"/>',
    drag: '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" stroke-width="3"/>',
    cloud: '<path d="M7 18.5a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9.5z"/><path d="M12 16v-5.5M9.5 13 12 10.5l2.5 2.5"/>', camera: '<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2.3l1.5-2h5.4l1.5 2h2.3A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="13" r="3.2"/>'
  };
  ADM.ic = (n, s = 18) => `<svg class="ai" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || ''}</svg>`;

  /* ---------- formatting ---------- */
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  ADM.fmt = d => { if (!d) return '—'; const [y, m, dd] = d.slice(0, 10).split('-'); return `${+dd} ${MON[+m - 1]} ${y}`; };
  ADM.addDays = (d, n) => { const x = new Date(d.slice(0, 10) + 'T00:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
  ADM.slug = s => (s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-');
  const TONE = { Open: 'ok', Upcoming: 'info', Closed: 'mute', Draft: 'mute', Published: 'ok', Unpublished: 'warn', Archived: 'mute', Pending: 'warn', Approved: 'ok', Rejected: 'bad', 'Draft changes': 'warn' };
  ADM.pill = (s, tone) => `<span class="a-pill a-${tone || TONE[s] || 'mute'}">${esc(s)}</span>`;

  /* ---------- permissions (UI mirror only — the backend must enforce the same rules) ---------- */
  ADM.ROLES = [['admin', 'System Administrator'], ['manager', 'Event or Competition Manager'], ['reviewer', 'Reviewer or Judge'], ['publisher', 'Publisher']];
  const RULES = { create: ['manager'], edit: ['manager'], upload: ['manager'], review: ['manager', 'reviewer'], judge: ['manager', 'reviewer'], publish: ['publisher'], homepage: ['publisher'], settings: [] };
  ADM.user = { id: '', name: '', initials: '', unit: '', roles: [] };   // set from the signed-in employee (js/admin/admin-login.js)
  ADM.can = a => ADM.user.roles.includes('admin') || (RULES[a] || []).some(r => ADM.user.roles.includes(r));

  /* ---------- PROTOTYPE STORE ----------
     Builds management records from the data tables (events, competitions, their submission rows, review_history) and keeps edits in
     this browser only. Nothing here changes the public website or any server. Replace with the gallery API. */
  const STORE_KEY = 'slic.admin.prototype.v2';                       // v2: records are built from the submission tables
  const BRANCH = { get: id => { const b = ORG.branch(id); return b && { branchName: b.branch_name, regionName: b.region_name || '' }; } };   // legacy rows resolve too
  const DEPT = Object.fromEntries(SLIC.DATA.departments.map(d => [d.id, d.name]));
  const EMP = Object.fromEntries(SLIC.employeeDirectory().map(e => [e.id, e]));
  const hexes = s => (String(s || '').match(/#[0-9a-f]{6}/gi) || []);
  const colours = (t = {}) => { const g = hexes(t.bg), b = hexes(t.btnBg); return { title: hexes(t.title)[0] || '#084C61', hi: hexes(t.hiC)[1] || hexes(t.hiC)[0] || '#EF4056', gA: g[0] || '#D9F1FA', gB: g[g.length - 1] || '#FFF0F2', sub: hexes(t.sub)[0] || '#52778B', eye: hexes(t.eye)[0] || '#146C91', btn: b[b.length - 1] || '' }; };
  ADM.colours = colours;
  const sameTheme = (a, b) => ['bg', 'title', 'hiC', 'sub'].every(k => (a || {})[k] === (b || {})[k]);
  const look = (theme, d) => ({ mode: !theme || sameTheme(theme, SLIC.THEMES.base) ? 'default' : 'custom', c: colours(theme || SLIC.THEMES.base), raw: theme || null,
    eyebrow: d.eyebrow || '', title: (d.pre || '') + (d.hi || '') + (d.post || ''), hi: d.hi || '', sub: d.sub || '', image: '', imageMobile: '', pos: 'center', showTitle: true, overlay: '#062E3D', overlayOp: 35 });

  /* one management item per photograph object in the submission rows. Approved photographs are referred to by id (public file);
     pending and rejected ones by their full path, which only the authorised storage service serves. Uploader, branch and
     department are shown as recorded at submission; imported photographs never had them, so they stay blank. */
  const STATUS = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' };
  /* review_history (admin only): the latest rejection remark per photograph */
  const SUBTYPE = { event: 'EVENT', OPEN: 'OPEN', INTERNAL: 'INTERNAL' };
  const REASON = {};
  DB.table('review_history').forEach(h => { if (h.review_type === 'APPROVAL' && h.decision === 'REJECTED' && h.remarks) REASON[h.submission_type + '|' + h.submission_id + '|' + h.file_name] = h.remarks; });
  ADM.itemId = (submissionId, fileName) => submissionId + ':' + fileName;          // a photograph = its submission + its permanent file name
  const itemOf = (row, { img, sub, status, path }, fallbackDate) => { const b = BRANCH.get(sub.branch_id), e = EMP[sub.epf_no], p = sub.participant_details_json || {};
    const reason = status === 'rejected' && REASON[SUBTYPE[DB.kindOf(row)] + '|' + sub.submission_id + '|' + img.file_name];
    return { id: ADM.itemId(sub.submission_id, img.file_name), file: img.file_name, submissionId: sub.submission_id,
      media: status === 'approved' && DB.isPublished(row) ? DB.baseName(img.file_name) : path, by: sub.participant_name || p.entrant_name || (e ? e.name : '') || 'Not recorded', empId: sub.epf_no || '',
      branch: b ? b.branchName : '', branchId: sub.branch_id || '', region: b ? b.regionName : '', dept: DEPT[sub.department_id] || '',
      date: (sub.submitted_at || '').slice(0, 10) || fallbackDate, desc: img.caption || '', source: sub.submitted_at ? 'Online submission' : 'Imported',
      status: STATUS[status], published: status === 'approved',
      ...(status === 'pending' ? { level: img.approval_level || 1 } : {}), ...(reason ? { reason } : {}) }; };

  /* photo enhancement rules (submission_settings_json) → r.uploads.enhance, read by PE.settings (js/photo-editor.js) */
  const enhanceOf = row => { const s = row.submission_settings_json || {}; return 'photo_enhancement_enabled' in s
    ? { uploads: { enhance: { enabled: s.photo_enhancement_enabled !== false, auto: !!s.auto_enhance_default, manual: s.manual_editing_enabled !== false } } } : {}; };
  ADM.enhanceJson = r => { const e = PE.settings(r); return { photo_enhancement_enabled: e.enabled, auto_enhance_default: e.auto, manual_editing_enabled: e.manual }; };
  function baseEvent(row) {
    const e = SLIC.EVENTS.find(x => x.key === row.event_id), h = (SLIC.HOME.hero || []).find(x => x.event === e.key), start = e.startDate || `${e.year}-01-01`;
    const items = DB.imagesOf(row).map(x => itemOf(row, x, start));
    return { kind: 'event', id: e.key, name: e.name, desc: e.slogan || '', category: e.category || 'Corporate', date: start, endDate: e.endDate || '', slug: row.slug, cover: e.cover, year: e.year,
      sub: { open: row.submission_start_at ? row.submission_start_at.slice(0, 16) : start + 'T09:00', close: row.submission_end_at ? row.submission_end_at.slice(0, 16) : ADM.addDays(start, 30) + 'T17:00' },
      pub: row.publish_status === 'PUBLISHED' && (e.publishing.visibility || 'public') === 'public' ? 'Published' : 'Draft', draft: false,
      updated: (row.updated_at || '').slice(0, 10) || ADM.addDays(start, 32), photoCount: items.length,
      part: { branches: 'all', regions: [], branchList: [], depts: 'all', deptList: [], max: 20, reviewers: ['Ruwani Silva'], ...DB.camel(row.participation_settings_json || {}) },
      look: look(h ? { bg: h.bg, eye: h.eye, title: h.title, hiC: h.hiC, sub: h.sub, btnBg: h.btnBg } : null, h ? { eyebrow: h.eyebrow, pre: h.pre, hi: h.hi, post: h.post, sub: e.slogan } : { title: e.name, hi: '', sub: e.slogan }),
      items, audit: [], ...enhanceOf(row) };
  }
  function baseComp(row) {
    const c = SLIC.DATA.competitions.find(x => x.id === row.competition_id), d = c.display || {}, date = c.date || `${c.year}-01-01`;
    const all = DB.imagesOf(row), items = all.map(x => ({ ...itemOf(row, x, date), title: x.img.caption || '', cat: x.img.category_id || '' }));
    const wins = DB.winnersOf(row, false);                                       // competitions.winners_json, approved photographs only
    return { kind: 'competition', id: c.slug, name: c.title, ctype: c.type, desc: c.description || '', category: c.category || '', date, slug: c.slug, cover: c.cover || (items[0] || {}).media, year: c.year,
      sub: { open: row.submission_start_at ? row.submission_start_at.slice(0, 16) : ADM.addDays(date, -45) + 'T09:00', close: row.submission_end_at ? row.submission_end_at.slice(0, 16) : ADM.addDays(date, -5) + 'T17:00' },
      pub: c.visibility === 'public' ? 'Published' : 'Draft', draft: false, updated: (row.updated_at || '').slice(0, 10) || date,
      part: { who: c.type === 'open' ? 'Public — customers and families' : 'All employees', rules: '', judges: ['Ruwani Silva'], upload: 'JPG or PNG, up to 10 MB, one entry per person', ...DB.camel(row.participation_settings_json || {}) },
      categories: (c.categories || []).map(x => ({ id: x.id, name: x.name, type: x.type || 'custom', ...(x.ageMin != null ? { ageMin: x.ageMin, ageMax: x.ageMax } : {}) })),
      awards: [...new Set(wins.map(x => x.w.award_name).filter(Boolean))],
      winners: wins.map(({ w }, i) => ({ entry: ADM.itemId(w.submission_id, w.file_name), award: w.award_name || '', rank: w.award_rank ?? '', order: i + 1,
        ...(w.award_group ? { group: w.award_group } : {}), ...(w.is_featured ? { featured: true } : {}) })),
      look: look(c.theme || null, { ...d, sub: d.sub || c.description }), items, audit: [], ...enhanceOf(row) };
  }
  /* One title source: the public title is always the record's name and the supporting text its description. Older records whose
     published display title / subtitle differ keep that wording in look.legacy (shown to the editor, never silently overwritten). */
  /* a record's winners in the competitions.winners_json shape (what the storage service / API saves; array order = display order) */
  ADM.winnersJson = r => (r.winners || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0)).map(w => { const i = (r.items || []).find(x => x.id === w.entry);
    if (!i || i.status !== 'Approved') return null;
    return Object.fromEntries(Object.entries({ submission_id: i.submissionId, file_name: i.file, category_id: i.cat || null, award_name: w.award, award_rank: w.rank === '' ? null : w.rank,
      award_group: w.group || null, is_featured: w.featured || null }).filter(([, v]) => v != null && v !== '')); }).filter(Boolean);
  ADM.syncLook = r => { const L = r.look; if (!L) return r;
    if ('title' in L || 'sub' in L) { if ((L.title && L.title !== r.name) || (L.sub && L.sub !== r.desc)) L.legacy = L.legacy || { title: L.title || '', sub: L.sub || '' }; delete L.title; delete L.sub; }
    if (L.hi && !(r.name || '').includes(L.hi)) L.hi = ''; return r; };
  const base = () => [...DB.table('events').map(baseEvent), ...DB.table('competitions').map(baseComp)];
  const S = { recs: [], log: [] };
  ADM.store = {
    load() { let saved = null; try { saved = JSON.parse(localStorage.getItem(STORE_KEY)); } catch (e) {}
      const b = base(), over = (saved && saved.recs) || {};
      S.recs = [...b.map(r => over[r.kind + ':' + r.id] || r), ...Object.values(over).filter(r => r.created && !b.some(x => x.kind === r.kind && x.id === r.id))].map(ADM.syncLook);
      S.log = (saved && saved.log) || [];
      S.saved = over; },
    all: kind => S.recs.filter(r => !kind || r.kind === kind),
    get: (kind, id) => S.recs.find(r => r.kind === kind && r.id === id),
    put(r, action) { r.updated = TODAY;
      if (r.winners) r.winners = r.winners.filter(w => (r.items || []).some(i => i.id === w.entry && i.status === 'Approved'));   // rejected / deleted / reopened → no longer a winner const i = S.recs.findIndex(x => x.kind === r.kind && x.id === r.id); if (i < 0) S.recs.unshift(r); else S.recs[i] = r;
      S.saved[r.kind + ':' + r.id] = r; if (action) ADM.store.log(action, r); return persist(); },
    log(action, r) { const e = { at: new Date().toISOString(), who: ADM.user.name, action, kind: r && r.kind, id: r && r.id, name: r && r.name }; S.log.unshift(e); S.log = S.log.slice(0, 200);
      if (r) { r.audit = [e, ...(r.audit || [])].slice(0, 50); } persist(); },
    remove(r) { S.recs = S.recs.filter(x => x !== r); delete S.saved[r.kind + ':' + r.id]; ADM.store.log('Deleted ' + r.name); },   // prototype: only records created in this browser
    activity: () => S.log,
    reset() { try { localStorage.removeItem(STORE_KEY); } catch (e) {} ADM.store.load(); }
  };
  function persist() { try { localStorage.setItem(STORE_KEY, JSON.stringify({ recs: S.saved, log: S.log })); return true; }
    catch (e) { ADM.toast('Could not save in this browser — storage is full (large header images use the most space).', 'bad'); return false; } }

  /* ---------- derived status ---------- */
  ADM.subStatus = r => { const now = new Date().toISOString().slice(0, 16); return !r.sub || !r.sub.open ? 'Upcoming' : now < r.sub.open ? 'Upcoming' : r.sub.close && now > r.sub.close ? 'Closed' : 'Open'; };
  ADM.counts = r => { const c = { total: r.items.length, Pending: 0, Approved: 0, Rejected: 0, published: 0 };
    r.items.forEach(i => { c[i.status]++; if (i.published && i.status === 'Approved') c.published++; }); return c; };
  ADM.pubLabel = r => r.pub === 'Published' && r.draft ? 'Draft changes' : r.pub;
  ADM.href = r => `#/${r.kind === 'event' ? 'events' : 'competitions'}/${encodeURIComponent(r.id)}`;
  ADM.publicHref = r => `index.html#/${r.kind}?id=${encodeURIComponent(r.id)}`;
  ADM.nowLocal = () => new Date().toISOString().slice(0, 16);   // same clock as ADM.subStatus
  ADM.pending = kind => ADM.store.all(kind).filter(r => !r.archived).reduce((n, r) => n + ADM.counts(r).Pending, 0);

  /* ---------- toasts, dialogs, unsaved-change guard ---------- */
  ADM.toast = (msg, tone = 'ok') => { let t = document.getElementById('aToast'); if (!t) { t = document.createElement('div'); t.id = 'aToast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.className = 'a-toast a-' + tone + ' in'; t.innerHTML = msg; clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('in'), 4200); };
  ADM.confirm = (title, body, ok = 'Confirm', tone = '') => new Promise(res => {
    const d = document.createElement('div'); d.className = 'a-modal-bg adm';
    d.innerHTML = `<div class="a-modal" role="dialog" aria-modal="true" aria-labelledby="amT"><h3 id="amT">${title}</h3><div class="a-modal-body">${body}</div>
      <div class="a-modal-act"><button class="a-btn ghost" data-r="0">Cancel</button><button class="a-btn ${tone}" data-r="1">${ok}</button></div></div>`;
    const close = v => { d.remove(); document.removeEventListener('keydown', key); res(v); };
    const key = e => { if (e.key === 'Escape') close(false); };
    d.addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (b) close(b.dataset.r === '1' ? (d.querySelector('[data-val]') ? d.querySelector('[data-val]').value : true) : false); else if (e.target === d) close(false); });
    document.addEventListener('keydown', key); document.body.appendChild(d); d.querySelector('[data-r="1"]').focus();
  });
  ADM.dirty = false;
  window.addEventListener('beforeunload', e => { if (ADM.dirty) { e.preventDefault(); e.returnValue = ''; } });

  /* ---------- AdminSidebar + page shell ----------
     Two levels at most: Events › (All Events, Event Approvals) · Competitions › (Open, Internal, Competition Approvals).
     Accordion groups (one open at a time); the group holding the current page opens automatically. Approval statuses and
     competition stages (rounds, judging, winners, publish) are filters / tabs inside their pages — never sidebar items. */
  const NAV = [['Dashboard', 'dashboard', 'dashboard'],
    ['Events', '', 'events', null, [['All Events', 'events', 'list'], ['Event Approvals', 'approvals/events', 'check', () => ADM.pending('event')]]],
    ['Competitions', '', 'competitions', null, [['Open Competitions', 'competitions?f=open', 'user'], ['Internal Competitions', 'competitions?f=internal', 'homepage'], ['Competition Approvals', 'approvals/competitions', 'award', () => ADM.pending('competition')]]],
    ['Upload Media', 'upload', 'upload'], ['Website Content', 'homepage', 'homepage'], ['Settings', 'settings', 'settings']];
  const NAV_OPEN = 'slic.admin.navGroup';
  let navOpen = (() => { try { return localStorage.getItem(NAV_OPEN) || ''; } catch (e) { return ''; } })(), lastGroup = null;
  const saveOpen = () => { try { localStorage.setItem(NAV_OPEN, navOpen); } catch (e) {} };
  /* the sidebar item the current route belongs to (workspaces and detail pages map to their list or approval page) */
  ADM.navRoute = () => { const [path, qs = ''] = location.hash.replace(/^#\/?/, '').split('?'), p = path.split('/').map(decodeURIComponent), f = new URLSearchParams(qs).get('f');
    if (p[0] === 'approvals') return /^competition/.test(p[1] || '') ? 'approvals/competitions' : 'approvals/events';
    if (p[0] === 'events' || (p[0] === 'create' && p[1] === 'event')) return 'events';
    if (p[0] === 'competitions' || p[0] === 'create') { const r = p[0] === 'competitions' && p[1] && ADM.store.get('competition', p[1]), t = r ? r.ctype : p[0] === 'create' ? (['open', 'internal'].includes(p[1]) ? p[1] : '') : f;
      return ['open', 'internal'].includes(t) ? 'competitions?f=' + t : 'competitions'; }
    return p[0] || 'dashboard'; };
  const short = n => n > 99 ? '99+' : n;
  const navHtml = () => { const cur = ADM.navRoute();
    const grp = NAV.find(g => g[4] && (g[4].some(k => k[1] === cur) || g[2] === cur.split('?')[0]));
    const gName = grp ? grp[0] : '';
    if (gName !== lastGroup) { if (gName) navOpen = gName; lastGroup = gName; saveOpen(); }      // visiting a section opens its group
    const leaf = ([n, r, i, b], sub) => { const c = b ? b() : 0, on = r === cur;
      return `<a href="#/${r}" class="${sub ? 'sub' : 'top'}${on ? ' on' : ''}" data-tip="${n}"${on ? ' aria-current="page"' : ''}>${ADM.ic(i, sub ? 15 : 18)}<span>${n}</span>${c ? `<em class="a-badge" title="${c} pending">${short(c)}</em>` : ''}</a>`; };
    return NAV.map(g => { if (!g[4]) return leaf(g);
      const [n, , i, , kids] = g, open = navOpen === n, act = grp === g, sum = kids.reduce((s, k) => s + (k[3] ? k[3]() : 0), 0);
      return `<div class="a-ng${open ? ' open' : ''}${act ? ' act' : ''}"><button class="top" data-ng="${n}" aria-expanded="${open}" data-tip="${n}">${ADM.ic(i, 18)}<span>${n}</span>${sum ? `<i class="a-ndot" title="${sum} pending"></i>` : ''}<i class="a-chev">${ADM.ic('down', 14)}</i></button>
        <div class="a-ng-c" role="group" aria-label="${n}"><div><b class="a-fly-h">${n}</b>${kids.map(k => leaf(k, 1)).join('')}</div></div></div>`; }).join(''); };
  ADM.renderNav = () => { const n = document.querySelector('.adm .a-nav'); if (n) n.innerHTML = navHtml(); };
  const app = document.getElementById('app');
  let collapsed = (() => { try { return localStorage.getItem('slic.admin.sidebar') === '1'; } catch (e) { return false; } })();
  document.addEventListener('click', e => { if (!e.target.closest('.a-ng')) document.querySelectorAll('.a-ng.fly').forEach(x => x.classList.remove('fly')); });
  ADM.shell = (section, crumbs, body) => {
    const roleNames = ADM.user.roles.map(r => (ADM.ROLES.find(x => x[0] === r) || [, r])[1]).join(' · ');
    app.innerHTML = `<div class="adm${collapsed ? ' collapsed' : ''}" data-pg="${ADM.theme()}"><aside class="a-side" id="aSide" aria-label="Administration">
        <div class="a-brand"><img src="images/branding/slic-logo.png" alt="SLIC General"><span><b>Gallery Admin</b><small>SLIC General</small></span>
          <button class="a-collapse" id="aCollapse" aria-label="${collapsed ? 'Expand' : 'Collapse'} sidebar" title="${collapsed ? 'Expand' : 'Collapse'} sidebar">${ADM.ic('collapse')}</button></div>
        <nav class="a-nav" aria-label="Main">${navHtml()}</nav>
        <div class="a-side-foot"><span class="a-proto side" title="Approvals, judging, publishing and saved changes in this prototype stay in this browser. They do not change the public website or any server.">Prototype · stored in this browser</span>
          <a href="index.html" target="_blank" rel="noopener" class="top" data-tip="View public website">${ADM.ic('external', 18)}<span>View public website</span></a>
          <div class="a-me"><span class="a-me-p" data-tip="${esc(ADM.user.name)}"><i class="a-av">${esc(ADM.user.initials)}</i><span><b>${esc(ADM.user.name)}</b><small>${esc(roleNames)}</small></span></span>
            <button id="aLogout" class="a-me-out" aria-label="Log out" data-tip="Log out">${ADM.ic('logout', 18)}</button></div></div></aside>
      <div class="a-scrim" id="aScrim"></div>
      <div class="a-main"><header class="a-top"><button class="a-burger" id="aBurger" aria-label="Open menu">${ADM.ic('menu', 22)}</button>
          <span class="a-proto" title="Approvals, judging, publishing and saved changes in this prototype stay in this browser. They do not change the public website or any server.">Prototype · changes stay in this browser</span></header>
        <main class="a-content" id="aContent">${body}</main></div></div>`;
    const side = app.querySelector('.adm');
    app.querySelector('#aCollapse').onclick = e => { collapsed = !collapsed; side.classList.toggle('collapsed', collapsed); e.currentTarget.setAttribute('aria-label', (collapsed ? 'Expand' : 'Collapse') + ' sidebar'); try { localStorage.setItem('slic.admin.sidebar', collapsed ? '1' : '0'); } catch (err) {} };
    app.querySelector('.a-nav').addEventListener('click', e => { const b = e.target.closest('[data-ng]'); if (!b) return;
      if (side.classList.contains('collapsed') && innerWidth > 900) { const g = b.parentNode, on = !g.classList.contains('fly'); app.querySelectorAll('.a-ng.fly').forEach(x => x.classList.remove('fly')); g.classList.toggle('fly', on); return; }   // collapsed rail: flyout
      const name = b.dataset.ng; navOpen = navOpen === name ? '' : name; saveOpen();                      // accordion: one group open
      app.querySelectorAll('.a-ng').forEach(g => { const o = g.querySelector('[data-ng]').dataset.ng === navOpen; g.classList.toggle('open', o); g.querySelector('[data-ng]').setAttribute('aria-expanded', o); }); });
    app.querySelector('#aBurger').onclick = () => side.classList.add('nav-open');
    app.querySelector('#aScrim').onclick = () => side.classList.remove('nav-open');
    app.querySelector('#aLogout').onclick = async () => { if (await ADM.confirm('Log out?', 'You will need your EPF number, email and a new verification code to sign in again.', 'Log out')) ADM.signOut(); };
    return app.querySelector('#aContent');
  };

  /* page header: the title appears once, actions sit beside it; `back` adds a compact back button (detail pages).
     The old explanatory subtitle argument is accepted for compatibility but no longer shown. */
  /* AdminPageHeader: tinted header in the page's theme — icon, title once, optional count/status chip, actions on the right.
     Page themes (accent + tint) come from the route: see ADM.theme() and the [data-pg] tokens in admin-theme.css. */
  const THEME = { dashboard: ['dash', 'dashboard'], events: ['events', 'events'], 'approvals/events': ['evappr', 'check'], 'competitions?f=open': ['open', 'competitions'],
    'competitions?f=internal': ['internal', 'user'], competitions: ['open', 'competitions'], 'approvals/competitions': ['compappr', 'award'], upload: ['upload', 'upload'],
    homepage: ['home', 'homepage'], settings: ['settings', 'settings'] };
  ADM.theme = () => (THEME[ADM.navRoute()] || THEME.dashboard)[0];
  ADM.pageIcon = () => (THEME[ADM.navRoute()] || THEME.dashboard)[1];
  ADM.head = (title, sub, actions = '', back = '', chip = '') => `<header class="a-head">${back ? `<a class="a-iback" href="${back}" aria-label="Back" title="Back">${ADM.ic('back', 18)}</a>` : `<span class="a-head-ic" aria-hidden="true">${ADM.ic(ADM.pageIcon(), 19)}</span>`}<h1>${title}</h1>${chip ? `<span class="a-head-chip">${chip}</span>` : ''}${actions ? `<div class="a-actions">${actions}</div>` : ''}</header>`;
  ADM.chip = (text, tone = '') => `<span class="a-hchip ${tone}">${text}</span>`;
  /* AdminSearchField: every .a-search gets a clear (×) button while it has a value */
  const syncClear = l => { const i = l.querySelector('input'); if (!i) return; let b = l.querySelector('.a-sx');
    if (!b) { b = document.createElement('button'); b.type = 'button'; b.className = 'a-sx'; b.setAttribute('aria-label', 'Clear search'); b.innerHTML = ADM.ic('x', 14); l.appendChild(b); }
    b.hidden = !i.value; };
  document.addEventListener('input', e => { const l = e.target.closest && e.target.closest('.a-search'); if (l) syncClear(l); });
  document.addEventListener('click', e => { const b = e.target.closest('.a-sx'); if (!b) return; e.preventDefault(); const i = b.parentNode.querySelector('input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); i.focus(); });
  new MutationObserver(() => document.querySelectorAll('.adm .a-search').forEach(l => { if (!l.querySelector('.a-sx') || l.querySelector('input').value) syncClear(l); })).observe(document.getElementById('app'), { childList: true, subtree: true });
  /* AdminToolbar fit: tabs + filters share one row. When the row is too narrow, [data-sec] filters move
     (last first) into the toolbar's "More filters" panel; if that is still not enough the filter group wraps below. */
  ADM.fitBar = bar => { const L = bar.querySelector(':scope>.a-xbar-l'), R = bar.querySelector(':scope>.a-tbar,:scope>.a-fbar'); if (!L || !R) return;
    (bar._moved || []).forEach(([el, ph]) => ph.replaceWith(el)); bar._moved = []; if (bar._more) { bar._more.remove(); bar._more = null; }
    bar.classList.remove('wrap', 'tight'); if (innerWidth <= 760) return;
    const tight = () => R.scrollWidth > R.clientWidth + 1 || R.offsetTop > L.offsetTop + 2;
    if (!tight()) return; bar.classList.add('tight');
    let more = R.querySelector('.a-more-p'); const secs = [...R.querySelectorAll('[data-sec]')].filter(e => !(more && more.contains(e))).sort((a, b) => (a.dataset.sec === '' ? 1 : +a.dataset.sec) - (b.dataset.sec === '' ? 1 : +b.dataset.sec));   // pops from the end: filters (last first), sort (0) last
    while (tight() && secs.length) {
      if (!more) { const anchor = R.querySelector('.a-fsel>.a-dd[data-sec="0"]') || R.lastElementChild, m = document.createElement('div');   // on-demand "More filters"
        m.className = 'a-dd a-more'; m.dataset.dd = 'more'; m.innerHTML = `<button type="button" class="a-dd-b" aria-haspopup="true" aria-expanded="false">${ADM.ic('filter', 15)}<span>More filters</span>${ADM.ic('down', 14)}</button><div class="a-dd-l a-more-p" hidden></div>`;
        anchor.before(m); bar._more = m; more = m.lastElementChild; }
      const el = secs.pop(), ph = document.createComment('sec'); el.replaceWith(ph); el.dataset.sec === '0' ? more.append(el) : more.prepend(el); bar._moved.push([el, ph]); }
    if (bar._more) { const n = bar._moved.filter(([el]) => el.classList.contains('on')).length; bar._more.classList.toggle('on', n > 0); bar._more.querySelector('span').textContent = 'More filters' + (n ? ` (${n})` : ''); }
    if (tight()) bar.classList.add('wrap'); };
  let fitQ = 0; const fitAll = () => { cancelAnimationFrame(fitQ); fitQ = requestAnimationFrame(() => { document.querySelectorAll('.adm .a-xbar').forEach(ADM.fitBar); fitMO.takeRecords(); }); };
  const fitRO = new ResizeObserver(es => { if (es.some(e => { const w = Math.round(e.contentRect.width), ch = e.target._w !== w; e.target._w = w; return ch; })) fitAll(); });
  const fitMO = new MutationObserver(recs => { if (recs.some(r => [...r.addedNodes].some(n => n.nodeType === 1 && (n.matches('.a-xbar,.a-tbar,.a-fbar') || n.querySelector('.a-xbar'))))) { document.querySelectorAll('.adm .a-xbar').forEach(b => fitRO.observe(b)); fitAll(); } });
  fitMO.observe(document.getElementById('app'), { childList: true, subtree: true });
  ADM.refit = fitAll;
  ADM.empty = (msg) => `<div class="a-empty">${msg}</div>`;

  /* ---------- router ---------- */
  let last = location.hash;
  async function route() {
    if (ADM.dirty && location.hash !== last) {
      if (!(await ADM.confirm('Leave without saving?', 'You have unsaved changes on this page. If you leave now they will be lost.', 'Leave page', 'danger'))) { history.replaceState(null, '', last); return; }
      ADM.dirty = false;
    }
    last = location.hash;
    const parts = location.hash.replace(/^#\/?/, '').split('?')[0].split('/').map(decodeURIComponent);
    const q = Object.fromEntries(new URLSearchParams(location.hash.split('?')[1] || ''));
    if (ADM.authGate && !ADM.authGate(parts, q)) return;
    (ADM.pages[parts[0]] || ADM.pages.dashboard)(parts.slice(1), q);
    window.scrollTo(0, 0);
  }
  /* the element that scrolls the page: the content area on desktop/tablet (viewport shell), the document on phones */
  ADM.scroller = () => { const c = document.getElementById('aContent'); return c && /auto|scroll/.test(getComputedStyle(c).overflowY) ? c : document.scrollingElement; };
  /* phones: mark when the on-screen keyboard is open (visual viewport much shorter than the layout viewport) */
  if (window.visualViewport) visualViewport.addEventListener('resize', () => { const a = document.querySelector('.adm'); if (a) a.classList.toggle('kb', innerWidth <= 760 && innerHeight - visualViewport.height > 140); });
  ADM.start = () => { ADM.store.load(); window.addEventListener('hashchange', route); route(); };
  ADM.rerender = () => { last = location.hash; route(); };
})();
