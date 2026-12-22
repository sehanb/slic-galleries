/* SLIC General — Gallery Administration · pages
   AdminDashboard, ManagementList (events + competitions), create forms, Event / Competition workspaces with
   PublicationControls. Website Content: admin-website.js. Settings: admin-settings.js. Data comes from ADM.store (prototype — see admin-core.js). */
(function () {
  const { esc, ic, pill, fmt } = ADM;
  const NOUN = { event: ['Event', 'Events', 'events'], competition: ['Competition', 'Competitions', 'competitions'] };
  const thumb = (m, cls = 'a-thumb') => /^data:/.test(m || '') ? `<span class="${cls}"><img src="${m}" alt=""></span>` : m ? `<span class="${cls}">${ADM.ph(m, { thumb: true })}</span>` : `<span class="${cls} none">${ic('image', 18)}</span>`;
  ADM.thumb = thumb;
  const clone = o => JSON.parse(JSON.stringify(o));
  const ctypeName = t => (SLIC.COMP_TYPES[t] || {}).short || t;
  const USERS = ADM.USERS;                                          // from data/GALLERY_EMPLOYEES.json (admin-config.js)
  ADM.refreshBadges = () => { ADM.renderNav && ADM.renderNav(); const n = ADM.pending(); document.querySelectorAll('.a-mnav [data-mapr]').forEach(a => { let b = a.querySelector('.a-badge'); if (!n) { if (b) b.remove(); return; } if (!b) { b = document.createElement('em'); b.className = 'a-badge'; a.querySelector('span').appendChild(b); } b.textContent = n; }); };

  /* =========================== DASHBOARD =========================== */
  ADM.pages.dashboard = () => {
    const all = ADM.store.all().filter(r => !r.archived), ev = all.filter(r => r.kind === 'event'), cp = all.filter(r => r.kind === 'competition');
    const stats = [['Active events', ev.filter(r => ADM.subStatus(r) === 'Open').length, 'events', '#/events?f=active'], ['Active competitions', cp.filter(r => ADM.subStatus(r) === 'Open').length, 'competitions', '#/competitions?f=active'],
      ['Pending approvals', ADM.pending(), 'check', '#/approvals/events', 'warn'], ['Ready to publish', all.filter(ADM.ready).length, 'publish', '#/events?f=ready'], ['Published galleries', all.filter(r => r.pub === 'Published').length, 'eye', '#/events?f=published']];
    const tasks = ADM.tasks(all), act = ADM.store.activity();
    const rows = innerHeight >= 1000 ? 6 : innerHeight >= 860 ? 4 : 3;
    const recent = all.slice().sort((a, b) => (b.updated || '').localeCompare(a.updated || '')).slice(0, rows);
    const c = ADM.shell('dashboard', [['Dashboard']], `<div class="a-dash2">
      ${ADM.head('Dashboard', `Welcome back, ${esc(ADM.user.name.split(' ')[0])}.`, ADM.can('create') ? `<a class="a-btn ghost" href="#/create/competition">${ic('plus', 16)}Create Competition</a><a class="a-btn" href="#/create/event">${ic('plus', 16)}Create Event</a>` : '')}
      <div class="a-stats">${stats.map(([n, v, i, h, t]) => `<a class="a-stat${t && v ? ' ' + t : ''}" href="${h}"><span class="a-stat-ic">${ic(i, 18)}</span><b>${v}</b><small>${n}</small></a>`).join('')}</div>
      <div class="a-dash">
        <section class="a-card a-panel"><div class="a-cardhead"><h2>Needs attention <em class="a-count">${tasks.length}</em></h2>${tasks.length > 5 ? '<button class="a-link" data-all="tasks">View all tasks</button>' : ''}</div>
          <div class="a-att a-scroll">${tasks.slice(0, 5).map(taskRow).join('') || ADM.empty('Nothing needs attention right now.')}</div></section>
        <section class="a-card a-panel"><div class="a-cardhead"><h2>Recent activity</h2>${act.length > 5 ? '<button class="a-link" data-all="act">View all activity</button>' : ''}</div>
          <div class="a-act a-scroll">${act.slice(0, 5).map(actRow).join('') || '<p class="a-note">Approvals, uploads, edits and publishing will be listed here.</p>'}</div></section>
      </div>
      <section class="a-card a-recent"><div class="a-cardhead"><h2>Recent events &amp; competitions</h2><span class="a-actions"><a class="a-link" href="#/events">All events</a><a class="a-link" href="#/competitions">All competitions</a></span></div>${table(recent, true)}${cards(recent)}</section></div>`);
    /* fit: give the two panels whatever height is left above the recent table (lists scroll inside; phones scroll naturally) */
    const fit = () => { const L = c.querySelectorAll('.a-panel .a-scroll'); if (innerWidth <= 760) { L.forEach(l => { l.style.maxHeight = ''; }); return; }
      const rec = c.querySelector('.a-recent'), top = L[0].getBoundingClientRect().top + scrollY, avail = innerHeight - top - rec.offsetHeight - 14 - 26;
      L.forEach(l => { l.style.maxHeight = Math.max(150, avail) + 'px'; }); };
    fit(); window.addEventListener('resize', fit, { passive: true });
    c.addEventListener('click', e => { const b = e.target.closest('[data-all]'); if (!b) return listMenu(e);
      ADM.confirm(b.dataset.all === 'tasks' ? `All tasks (${tasks.length})` : 'All activity', `<div class="a-att a-modal-list">${b.dataset.all === 'tasks' ? tasks.map(taskRow).join('') : `<div class="a-act">${act.map(actRow).join('')}</div>`}</div>`, 'Close'); });
  };
  ADM.ready = r => (r.pub !== 'Published' && ADM.counts(r).published > 0 && !r.incomplete) || (r.pub === 'Published' && r.draft);
  /* one task per event / competition, combining its open items, most urgent first */
  ADM.tasks = list => list.map(r => { const c = ADM.counts(r), st = ADM.subStatus(r), comp = r.kind === 'competition', base = ADM.href(r), t = [];
      if (st === 'Open' && r.sub.close && r.sub.close.slice(0, 10) <= ADM.addDays(ADM.TODAY, 14)) t.push([1, 'bad', `Submissions close ${fmt(r.sub.close)}`, `${base}?tab=details`]);
      if (c.Pending) t.push([2, 'warn', `${c.Pending} ${comp ? (c.Pending === 1 ? 'entry' : 'entries') : (c.Pending === 1 ? 'photograph' : 'photographs')} pending`, `#/approvals?status=Pending&rec=${r.kind}:${encodeURIComponent(r.id)}`]);
      if (comp && st === 'Closed' && !r.winners.length) t.push([3, 'info', 'Winners not selected', `${base}?tab=judging&stage=winners`]);
      if (r.pub !== 'Published' && c.published && !r.incomplete) t.push([4, 'ok', 'Ready to publish', `${base}?tab=overview`]);
      if (r.pub === 'Published' && r.draft) t.push([4, 'ok', 'Draft changes available', `${base}?tab=overview`]);
      if (r.incomplete) t.push([5, 'mute', 'Setup not finished', `#/create/${r.kind}?resume=${encodeURIComponent(r.id)}`]);
      return t.length ? { r, p: Math.min(...t.map(x => x[0])), t: t.sort((a, b) => a[0] - b[0]) } : null; }).filter(Boolean).sort((a, b) => a.p - b.p);
  const taskRow = ({ r, t }) => `<a href="${t[0][3]}" class="a-att-row">${thumb(r.cover)}<span><b>${esc(r.name)}</b><small>${t.map(([, tone, m]) => `<i class="a-t-${tone}">${esc(m)}</i>`).join(' · ')}</small></span><em>${ic('back', 16)}</em></a>`;
  const actRow = a => `<div><span class="a-dot"></span><p><span><b>${esc(a.who)}</b> ${esc(a.action.charAt(0).toLowerCase() + a.action.slice(1))}${a.name ? ` · <a href="#/${a.kind === 'event' ? 'events' : 'competitions'}/${encodeURIComponent(a.id)}">${esc(a.name)}</a>` : ''}</span><small>${new Date(a.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</small></p></div>`;
  /* phone layout for record lists: compact cards instead of a wide table */
  function cards(list) {
    return `<div class="a-cards">${list.map(r => { const c = ADM.counts(r); return `<a class="a-rcard" href="${ADM.href(r)}">${thumb(r.cover, 'a-thumb lg')}<span><b>${esc(r.name)}</b>
      <small>${r.kind === 'event' ? 'Event' : ctypeName(r.ctype) + ' competition'} · ${fmt(r.date)}</small><span class="a-ws-pills">${pill(ADM.subStatus(r))}${pill(ADM.pubLabel(r))}${c.Pending ? pill(c.Pending + ' pending', 'warn') : ''}</span></span><em>Manage</em></a>`; }).join('') || ADM.empty('Nothing matches these filters.')}</div>`;
  }

  /* =========================== MANAGEMENT LIST =========================== */
  function table(list, compact) {
    if (!list.length) return ADM.empty('Nothing matches these filters.');
    return `<div class="a-table-wrap"><table class="a-table${compact ? ' compact' : ''}"><thead><tr><th>Name</th>${compact ? '<th>Type</th>' : ''}<th>Submissions</th><th class="n">${compact ? 'Items' : 'Total'}</th><th class="n">Pending</th>${!compact && list[0] && list[0].kind === 'competition' ? '<th class="n">Winners</th>' : ''}<th>Public gallery</th>${compact ? '' : '<th>Updated</th>'}<th></th></tr></thead><tbody>
      ${list.map(r => { const c = ADM.counts(r), st = ADM.subStatus(r); return `<tr>
        <td data-l="Name"><a class="a-name" href="${ADM.href(r)}">${thumb(r.cover)}<span><b>${esc(r.name)}</b><small>${r.kind === 'competition' ? ctypeName(r.ctype) + ' · ' : ''}${fmt(r.date)}</small></span></a></td>
        ${compact ? `<td data-l="Type">${r.kind === 'event' ? 'Event' : ctypeName(r.ctype) + ' competition'}</td>` : ''}
        <td data-l="Submissions">${r.incomplete ? pill('Setup incomplete', 'mute') : pill(st)}${compact ? '' : `<small class="a-sub">${fmt(r.sub.open)} – ${fmt(r.sub.close)}</small>`}</td>
        <td data-l="Total" class="n">${r.kind === 'event' ? Math.max(r.photoCount || 0, c.total) : c.total}</td><td data-l="Pending" class="n">${c.Pending ? `<a class="a-pend" href="#/approvals?status=Pending&rec=${r.kind}:${encodeURIComponent(r.id)}">${c.Pending}</a>` : '<span class="a-zero">0</span>'}</td>
        ${!compact && r.kind === 'competition' ? `<td data-l="Winners" class="n">${r.winners.length}</td>` : ''}
        <td data-l="Public gallery">${r.archived ? pill('Archived') : pill(ADM.pubLabel(r))}</td>${compact ? '' : `<td data-l="Updated">${fmt(r.updated)}</td>`}
        <td class="a-row-act"><a class="a-btn ghost sm" href="${ADM.href(r)}">Manage</a><span class="a-more"><button class="a-btn ghost sm icon" data-lm="${r.kind}:${esc(r.id)}" aria-label="More actions for ${esc(r.name)}" aria-haspopup="true">⋯</button></span></td></tr>`; }).join('')}</tbody></table></div>`;
  }
  /* row overflow menu: preview / publish / unpublish / archive — only what the role allows */
  async function listMenu(e) {
    const b = e.target.closest('[data-lm],[data-lma]'); document.querySelectorAll('.a-menu').forEach(m => m.remove()); if (!b) return;
    if (b.dataset.lm) { e.stopPropagation(); const [k, id] = b.dataset.lm.split(/:(.+)/), r = ADM.store.get(k, id), m = document.createElement('div'); m.className = 'a-menu'; m.setAttribute('role', 'menu');
      m.innerHTML = [['preview', 'Preview'], ADM.can('publish') && !r.archived && (r.pub !== 'Published' || r.draft) ? ['publish', r.pub === 'Published' ? 'Publish changes' : 'Publish'] : null, ADM.can('publish') && r.pub === 'Published' ? ['unpublish', 'Unpublish'] : null, ADM.can('edit') ? ['archive', r.archived ? 'Restore from archive' : 'Archive'] : null]
        .filter(Boolean).map(([a, n]) => `<button role="menuitem" data-lma="${a}" data-k="${k}" data-id="${esc(id)}">${n}</button>`).join(''); b.parentNode.appendChild(m); return; }
    const r = ADM.store.get(b.dataset.k, b.dataset.id);
    if (await PUB[b.dataset.lma](r)) ADM.rerender();
  }
  /* ManagementList: AdminPageHeader + AdminStatusTabs + AdminFilterToolbar + table / cards.
     Competitions are split into Open Competitions and Internal Competitions (#/competitions?f=open | internal). */
  const LST = {};
  function listPage(kind, q) {
    const [One, Many, many] = NOUN[kind], comp = kind === 'competition';
    const type = comp && ['open', 'internal'].includes(q.f) ? q.f : '';
    const key = kind + ':' + type, F = LST[key] || (LST[key] = { f: 'all', cat: '', sort: 'new', t: '' });
    if (q.f && !['open', 'internal'].includes(q.f)) F.f = q.f;
    const title = comp ? (type === 'open' ? 'Open Competitions' : type === 'internal' ? 'Internal Competitions' : 'Competitions') : 'Events';
    const pool = ADM.store.all(kind).filter(r => !type || r.ctype === type);
    const cats = SLIC.sortByCategory([...new Set(pool.map(r => r.category).filter(Boolean))]);   // main categories, in the Settings order
    const TABS = [['all', comp ? 'All' : 'All Events', comp ? 'grid' : 'events', 'all'], ['active', 'Active', 'clock', 'active'], ['published', 'Published', 'external', 'pub'], ['draft', 'Draft', 'edit', 'draft'], ['archived', 'Archived', 'archive', 'arch']];
    if (q.f === 'pending') TABS.push(['pending', 'Pending review', 'clock', 'pend']); if (q.f === 'ready') TABS.push(['ready', 'Ready to publish', 'publish', 'pub']);
    const test = { all: () => 1, archived: () => 1, active: r => ADM.subStatus(r) === 'Open', published: r => r.pub === 'Published', draft: r => r.pub !== 'Published', pending: r => ADM.counts(r).Pending > 0, ready: r => ADM.ready(r) };
    const inTab = (r, f) => (f === 'archived' ? r.archived : !r.archived) && test[f](r);
    const pass = r => inTab(r, F.f) && (!F.cat || r.category === F.cat) && (!F.t || r.name.toLowerCase().includes(F.t.toLowerCase()));
    const SORT = { new: (a, b) => (b.date || '').localeCompare(a.date || ''), old: (a, b) => (a.date || '').localeCompare(b.date || ''), name: (a, b) => a.name.localeCompare(b.name), pending: (a, b) => ADM.counts(b).Pending - ADM.counts(a).Pending };
    const create = comp ? `#/create/${type || 'competition'}` : '#/create/event';
    const c = ADM.shell(many, [], `${ADM.head(title, '', ADM.can('create') ? `<a class="a-btn" href="${create}">${ic('plus', 16)}Create ${One}</a>` : '', '', ADM.chip(`${pool.filter(r => !r.archived).length} ${pool.length === 1 ? One.toLowerCase() : many}`))}
      <div class="a-xbar"><div class="a-xbar-l a-stabs" role="tablist" aria-label="Status" id="lsTabs"></div><div class="a-tbar" id="fbar"></div></div><div class="a-tmeta" id="lsMeta"></div><div class="a-card flush"><div id="aList"></div></div>`);
    const LBL = { cat: v => 'Category: ' + v };
    const tool = () => { const act = ['cat'].filter(k => F[k]);
      return `<label class="a-search">${ic('search', 16)}<input data-t value="${esc(F.t)}" placeholder="Search ${many}" aria-label="Search ${many}"></label>
        <button class="a-btn ghost a-fbtn" data-fopen>${ic('filter', 16)}Filters${act.length ? ` <em class="a-badge">${act.length}</em>` : ''}</button>
        <div class="a-fsel"><div class="a-fsel-h"><b>Filters</b><button class="a-link" data-fclose>Done</button></div>
          ${cats.length ? ADM.dd('cat', 'grid', 'All categories', cats.map(x => [x, x]), F.cat).replace('<div class', '<div data-sec class') : ''}
          ${ADM.dd('sort', 'down', 'Sort', [['new', 'Newest first'], ['old', 'Oldest first'], ['name', 'Name A–Z'], ['pending', 'Most pending']], F.sort, true).replace('<div class', '<div data-sec="0" class')}</div>`; };
    const meta = L => { const act = ['cat'].filter(k => F[k]);
      return `<span>${L.length} ${L.length === 1 ? One.toLowerCase() : many}</span>${act.length || F.t ? `<span class="a-chips2">${act.map(k => `<button class="a-chip2" data-unf="${k}" aria-label="Remove ${esc(LBL[k](F[k]))}">${esc(LBL[k](F[k]))}${ic('x', 13)}</button>`).join('')}<button class="a-link" data-clear>Clear all</button></span>` : ''}`; };
    const draw = (toolToo = true) => {
      c.querySelector('#lsTabs').innerHTML = TABS.map(([k, n, i, tone]) => { const cnt = pool.filter(r => inTab(r, k)).length;
        return `<button role="tab" aria-selected="${F.f === k}" class="a-stab s-${tone}${F.f === k ? ' on' : ''}" data-lf="${k}">${ic(i, 15)}<span>${n}</span><em>${cnt}</em></button>`; }).join('');
      if (toolToo) { c.querySelector('#fbar').innerHTML = tool(); ADM.refit(); }
      const L = pool.filter(pass).sort(SORT[F.sort] || SORT.new); c.querySelector('#aList').innerHTML = table(L) + cards(L); c.querySelector('#lsMeta').innerHTML = meta(L); };
    c.addEventListener('click', e => { const b = e.target.closest('[data-lf],[data-unf],[data-clear],[data-fopen],[data-fclose]');
      if (!b) return listMenu(e); const d = b.dataset;
      if ('fopen' in d) return c.querySelector('#fbar').classList.add('open'); if ('fclose' in d) return c.querySelector('#fbar').classList.remove('open');
      if (d.lf) F.f = d.lf; else if (d.unf) F[d.unf] = ''; else Object.assign(F, { cat: '', t: '' }); draw(); });
    c.addEventListener('ddchange', e => { F[e.detail.key] = e.detail.value; draw(); });
    c.addEventListener('input', e => { if ('t' in e.target.dataset) { F.t = e.target.value; draw(false); } });
    draw();
  }

  /* =========================== PUBLICATION CONTROLS =========================== */
  const PUB = {
    async preview(r) { openPreview(r); return false; },
    async publish(r) {
      const c = ADM.counts(r), miss = [!r.name && 'a name', !r.cover && 'a cover photograph', !c.published && `at least one approved ${r.kind === 'event' ? 'photograph' : 'entry'} added to the gallery`].filter(Boolean);
      if (miss.length) { await ADM.confirm('Not ready to publish yet', `<p>Before publishing, please add:</p><ul>${miss.map(m => `<li>${m}</li>`).join('')}</ul>`, 'OK'); return false; }
      const again = r.pub === 'Published';
      if (!(await ADM.confirm(again ? 'Publish changes?' : `Publish ${esc(r.name)}?`, `<p>${again ? 'The public page will be updated with your saved changes.' : 'The gallery will become visible on the public website.'}</p><p><b>${c.published}</b> approved ${r.kind === 'event' ? 'photographs' : 'entries'} will be shown${r.kind === 'competition' ? `, with <b>${r.winners.length}</b> winners` : ''}. Pending and rejected items stay private.</p><p class="a-note">Prototype: this is recorded in this browser only — the live website is not changed.</p>`, again ? 'Publish changes' : 'Publish'))) return false;
      r.pub = 'Published'; r.draft = false; r.archived = false; ADM.store.put(r, again ? 'Published changes' : 'Published the gallery'); ADM.toast(again ? 'Changes published (prototype).' : 'Gallery published (prototype).'); return true; },
    async unpublish(r) {
      if (!(await ADM.confirm(`Unpublish ${esc(r.name)}?`, '<p>The gallery will be removed from the public website. Its photographs, entries and settings are kept, and you can publish it again at any time.</p>', 'Unpublish', 'danger'))) return false;
      r.pub = 'Unpublished'; r.draft = false; ADM.store.put(r, 'Unpublished the gallery'); ADM.toast('Gallery unpublished (prototype).'); return true; },
    async archive(r) {
      if (!r.archived && !(await ADM.confirm(`Archive ${esc(r.name)}?`, `<p>It will move to the Archived list${r.pub === 'Published' ? ' and be unpublished' : ''}. Nothing is deleted.</p>`, 'Archive', 'danger'))) return false;
      r.archived = !r.archived; if (r.archived && r.pub === 'Published') r.pub = 'Unpublished'; ADM.store.put(r, r.archived ? 'Archived' : 'Restored from archive'); ADM.toast(r.archived ? 'Archived.' : 'Restored.'); return true; }
  };
  /* PublicGalleryPreview: the proposed page (draft appearance + gallery selection) — desktop and mobile widths */
  function openPreview(r) {
    let dev = 'desktop'; const d = document.createElement('div'); d.className = 'a-modal-bg adm a-pvfull';
    const draw = () => { const sel = r.items.filter(i => i.status === 'Approved' && i.published);
      d.innerHTML = `<div class="a-modal wide" role="dialog" aria-modal="true" aria-label="Preview"><div class="a-pv-bar"><b>Preview — ${esc(r.name)} <small>${r.pub === 'Published' && !r.draft ? 'Same as the published page' : 'Not public yet — visible to administrators only'}</small></b>
        <div class="a-seg">${[['desktop', 'Desktop'], ['mobile', 'Mobile']].map(([k, n]) => `<button class="${dev === k ? 'on' : ''}" data-dev="${k}">${ic(k, 16)}${n}</button>`).join('')}</div><button class="a-btn ghost sm icon" data-x aria-label="Close preview">${ic('x', 18)}</button></div>
        <div class="a-pv-frame ${dev}"><div class="a-pv-site">${ADM.heroPreview(r, dev)}<div class="a-pv-grid big">${sel.map(i => ADM.ph(i.media, { thumb: true })).join('') || '<p class="a-note">No photographs added to the gallery yet.</p>'}</div></div></div></div>`; };
    d.onclick = e => { const b = e.target.closest('[data-dev],[data-x]'); if (e.target === d || (b && 'x' in b.dataset)) { d.remove(); return; } if (b) { dev = b.dataset.dev; draw(); } };
    document.addEventListener('keydown', function k(e) { if (e.key === 'Escape') { d.remove(); document.removeEventListener('keydown', k); } });
    draw(); document.body.appendChild(d);
  }

  /* The configuration form (create + Settings), validation and ensurePart live in admin-config.js. */
  /* Event / Competition management workspaces live in admin-manage.js (wraps these list routes). */
  ['event', 'competition'].forEach(kind => {
    ADM.pages[NOUN[kind][2]] = (p, q) => p[0] === 'new' ? (location.hash = '#/create/' + kind) : listPage(kind, q);
  });

  Object.assign(ADM, { openPreview, NOUN, PUB });

  /* Website Content (home page and competition sliders): admin-website.js */

  document.addEventListener('DOMContentLoaded', () => ADM.start());   // after every admin module has loaded
})();
