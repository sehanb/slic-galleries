/* SLIC General Galleries — data-access layer (the only code that knows where data and photographs live).
   Pages ask DB for rows, photograph URLs and counts, so the JSON files can later be swapped for the Oracle-backed API by
   changing this file only. Business rules (who may see what, limits, approvals) stay in the pages and the storage service.

   Tables: data/<table>.json — one JSON array of rows per future database table (see docs/database-schema.md).
   Photographs: <parent>.<status>_folder_path + '/' + file_name; a thumbnail <name>-t.<ext> sits next to each photograph.

   Which approved photographs exist comes from the approved folder itself, listed by the storage service
   (GET api/storage/approved — server/storage-service.mjs; only published, approved folders). When the site is served as plain
   static files there is no listing service, and the seed submission records stand in for the folder listing (DB.mode 'seed').
   The browser never writes to data/ or images/: admin and portal edits in this prototype stay in the browser's own storage. */
(function () {
  const TABLES = GALLERY_DATA.TABLES;                         // data/GALLERY_<NAME>.json — names from js/data/data-files.js
  /* review_history is read only by the admin screens that need it (never by the public pages); tables load on first use. */
  const PRIVATE = ['review_history'];
  const get = url => { try { const x = new XMLHttpRequest(); x.open('GET', url, false); x.send(); return x.status === 200 || (x.status === 0 && x.responseText) ? JSON.parse(x.responseText) : null; } catch (e) { return null; } };
  const cache = {};
  const table = name => { if (!TABLES.includes(name)) throw new Error('Unknown table ' + name);
    if (!cache[name]) { const rows = get(GALLERY_DATA.DIR + GALLERY_DATA.fileOf(name));
      if (!Array.isArray(rows) && PRIVATE.includes(name)) return cache[name] = [];   // blocked from static access (web.config / storage service): read through the admin API
      if (!Array.isArray(rows)) throw new Error('Cannot load ' + GALLERY_DATA.DIR + GALLERY_DATA.fileOf(name)); cache[name] = rows; }
    return cache[name]; };

  /* snake_case (stored) ↔ camelCase (in-page) for configuration objects */
  const camelKey = k => k.replace(/_([a-z0-9])/g, (m, c) => c.toUpperCase());
  const snakeKey = k => k.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
  const deep = f => function conv(v) { return Array.isArray(v) ? v.map(conv) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [f(k), conv(x)])) : v; };
  const camel = deep(camelKey), snake = deep(snakeKey);

  /* ---- parents and their submissions ---- */
  const SUB_TABLE = { event: 'event_submissions', OPEN: 'open_submissions', INTERNAL: 'internal_submissions' };
  const kindOf = p => p.event_id ? 'event' : p.competition_type;
  const idOf = p => p.event_id || p.competition_id;
  const submissionsOf = p => table(SUB_TABLE[kindOf(p)]).filter(s => (s.event_id || s.competition_id) === idOf(p));
  const STATUS = ['pending', 'approved', 'rejected'];
  const filePath = (p, status, fileName) => p[status + '_folder_path'] + '/' + fileName;
  const thumbOf = path => String(path).replace(/(\.[a-z0-9]+)$/i, '-t$1');
  const baseName = f => String(f || '').split('/').pop().replace(/\.[a-z0-9]+$/i, '');   // photo id used by the pages

  /* every photograph of a parent: { img, sub, status, path } (admin and portal views; never shown publicly as is) */
  const imagesOf = (p, statuses = STATUS) => submissionsOf(p).flatMap(sub => statuses.flatMap(status =>
    (sub[status + '_images_json'] || []).map(img => ({ img, sub, status, path: filePath(p, status, img.file_name) }))));

  /* ---- public visibility: published parent + approved folder ---- */
  let listing;                                                // folder → Set(file names), from the storage service; null = seed mode
  const approvedListing = () => { if (listing === undefined) { const r = get('api/storage/approved'); listing = r && r.folders ? Object.fromEntries(Object.entries(r.folders).map(([k, v]) => [k, new Set(v)])) : null; } return listing; };
  const isPublished = p => p.publish_status === 'PUBLISHED';
  const publicImages = p => { if (!isPublished(p)) return [];
    const L = approvedListing(), files = L ? L[p.approved_folder_path] || new Set() : null;
    return imagesOf(p, ['approved']).filter(x => !files || files.has(x.img.file_name)); };

  /* ---- competition winners: competitions.winners_json, resolved against the approved folder (never by scanning entries for flags).
     A reference whose photograph is no longer approved is skipped (the storage service also removes it when that happens). ---- */
  const winnersOf = (c, onlyPublic = true) => { const imgs = onlyPublic ? publicImages(c) : imagesOf(c, ['approved']);
    const byKey = new Map(imgs.map(x => [x.sub.submission_id + '|' + x.img.file_name, x]));
    return (c.winners_json || []).map((w, position) => ({ w, position, ...(byKey.get(w.submission_id + '|' + w.file_name) || {}) })).filter(x => x.img); };

  /* ---- website content (one row per page: HOME, OPEN_COMPETITIONS, INTERNAL_COMPETITIONS) ---- */
  const SLIDER_DIR = { HOME: 'images/website-sliders/home', OPEN_COMPETITIONS: 'images/website-sliders/open-competitions', INTERNAL_COMPETITIONS: 'images/website-sliders/internal-competitions' };
  const content = key => table('website_content').find(r => r.page_key === key) || null;
  const sourceOf = (type, id) => type === 'EVENT' ? find('events', 'event_id', id) : find('competitions', 'competition_id', id);

  /* ---- counts are always calculated, never stored ---- */
  const counts = subs => { const c = { pending: 0, approved: 0, rejected: 0, total: 0 };
    subs.forEach(s => STATUS.forEach(st => { const n = (s[st + '_images_json'] || []).length; c[st] += n; c.total += n; })); return c; };

  /* photograph URL. Approved photographs of published records are public files; pending / rejected (and anything else an
     administrator opens) go through the authorised storage service when it is running. */
  const API = () => DB.config.api;
  const isPublicPath = p => /^images\/(covers|banners|branding|website-sliders)\//.test(p)
    || [...table('events'), ...table('competitions')].some(r => isPublished(r) && p.startsWith(r.approved_folder_path + '/'));
  const fileUrl = (path, thumb) => { const p = thumb ? thumbOf(path) : path;
    return API() && !isPublicPath(p) ? API() + '/file?path=' + encodeURIComponent(p) : p; };

  function find(name, key, val) { return table(name).find(r => r[key] === val) || null; }
  const DB = {
    config: { api: '' },                                      // 'api/storage' when served by server/storage-service.mjs
    get mode() { return approvedListing() ? 'folders' : 'seed'; },
    TABLES, table, camel, snake,
    find, winnersOf, content, sourceOf, SLIDER_DIR,
    submissionsOf, imagesOf, publicImages, isPublished, counts, filePath, fileUrl, thumbOf, baseName, kindOf, idOf
  };
  if (approvedListing()) DB.config.api = 'api/storage';
  window.DB = DB;
})();
