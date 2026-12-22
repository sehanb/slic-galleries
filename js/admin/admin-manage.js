/* SLIC General — Gallery Administration · Event & Competition management workspace
   One shared workspace for events, open competitions and internal competitions (#/events/:id, #/competitions/:id).
   Components: ManagementHeader · ManagementActionMenu · ManagementTabs · MediaStatisticsBar · NeedsAttentionPanel ·
   RecentMediaGrid · PublicGalleryPreview · ActivityTimeline · MediaManagementWorkspace (ADM.review) ·
   Judging & Winners (ADM.compFlow) · AppearanceEditor (ADM.appearance) · ManagementSettings (ADM.detailsForm).
   Content type decides tabs, wording, actions and statistics; the page theme (accent colours) comes from ADM.theme(). */
(function () {
  const { esc, ic, pill, fmt } = ADM;
  const clone = o => JSON.parse(JSON.stringify(o));
  const when = iso => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const NOUN = { event: ['Event', 'Events', 'events'], competition: ['Competition', 'Competitions', 'competitions'] };
  const words = comp => comp ? { one: 'entry', many: 'entries', Many: 'Entries', tab: 'entries' } : { one: 'photograph', many: 'photographs', Many: 'Photos', tab: 'photographs' };
  const n = (k, w) => `${k} ${k === 1 ? w.one : w.many}`;
  const TABS = comp => [['overview', 'Overview', 'dashboard'], [comp ? 'entries' : 'photographs', comp ? 'Entries' : 'Photos', 'image'],
    ...(comp ? [['judging', 'Judging & Winners', 'award', 'Judging']] : []), ['appearance', 'Appearance', 'palette'], ['settings', 'Settings', 'settings']];
  /* older links: ?tab=details · ?tab=judging&stage=approve · ?tab=winners · ?tab=photographs on a competition */
  const legacyTab = (comp, q) => { const t = q.tab;
    if (t === 'details') return 'settings';
    if (comp && (t === 'photographs' || (t === 'judging' && q.stage === 'approve'))) return 'entries';
    if (comp && t === 'winners') { q.stage = 'winners'; return 'judging'; }
    if (!comp && t === 'entries') return 'photographs';
    return t; };
  const galleryState = r => r.archived ? ['Archived', 'arch'] : r.pub === 'Published' ? (r.draft ? ['Live · unpublished changes', 'chg'] : ['Live', 'live']) : ['Not published', 'draft'];
  const lastPublished = r => ((r.audit || []).find(a => /^Published/.test(a.action)) || {}).at;

  function manage(kind, id, q) {
    const [One, Many, many] = NOUN[kind], comp = kind === 'competition', W = words(comp);
    const stored = ADM.store.get(kind, id);
    if (!stored) { ADM.shell(many, [], ADM.head('Not found', '', '', '#/' + (comp ? 'competitions' : 'events')) + ADM.empty(`This ${One.toLowerCase()} could not be found.`)); return; }
    const T = TABS(comp); let tab = legacyTab(comp, q); tab = T.some(t => t[0] === tab) ? tab : 'overview';
    let w = clone(stored), unsaved = false, saving = false;
    const back = comp ? `#/competitions?f=${stored.ctype}` : '#/events';
    const c = ADM.shell(many, [], `<div class="a-mws"><header class="a-mh" id="mHead"></header><nav class="a-mtabs" id="mTabs" role="tablist" aria-label="${One} sections"></nav><div id="wsErr"></div><div id="wsBody" class="a-mbody"></div></div>`);
    const body = c.querySelector('#wsBody'), R = () => ADM.store.get(kind, id);
    const changed = () => { if (!unsaved) { unsaved = true; ADM.dirty = true; head(); saveBar(); } };

    /* ---------- ManagementHeader ---------- */
    const head = () => { const r = R(), st = r.incomplete ? 'Setup incomplete' : ADM.subStatus(w), [gl, gt] = galleryState(r), live = r.pub === 'Published' && !r.draft;
      const canPub = ADM.can('publish') && !r.archived && (r.pub !== 'Published' || r.draft);
      const cover = w.cover ? `<span class="a-mh-cover"><img src="${ADM.src(w.cover, true)}" alt=""></span>` : `<span class="a-mh-cover none">${ic('image', 20)}</span>`;
      c.querySelector('#mHead').innerHTML = `<a class="a-iback" href="${back}" aria-label="Back to ${comp ? (stored.ctype === 'open' ? 'Open' : 'Internal') + ' Competitions' : 'Events'}" title="Back">${ic('back', 18)}</a>${cover}
        <div class="a-mh-t"><h1 title="${esc(w.name)}">${esc(w.name || 'Untitled')}</h1>
          <div class="a-mh-meta">${comp ? `<span class="a-mh-type">${w.ctype === 'open' ? 'Open Competition' : 'Internal Competition'}</span>` : ''}
            <span class="a-mh-m" title="Submission period">${ic('clock', 14)}${r.sub && r.sub.open ? `${fmt(w.sub.open)} – ${fmt(w.sub.close)}` : 'Dates not set'}</span>
            <span class="a-mst s-${st === 'Open' ? 'open' : st === 'Closed' ? 'closed' : 'up'}" title="Submissions">${st === 'Open' ? 'Submissions open' : st === 'Closed' ? 'Submissions closed' : st === 'Upcoming' ? 'Opens ' + fmt(w.sub.open) : st}</span>
            <span class="a-mst g-${gt}" title="Public gallery"><i></i>${gl}</span></div></div>
        <div class="a-mh-act">${unsaved ? `<span class="a-unsaved">Unsaved changes</span>${(ADM.can('edit') || ADM.can('judge')) && tab !== 'settings' ? `<button class="a-btn ghost" data-ws="discard">Discard</button><button class="a-btn" data-ws="save">${ic('check', 16)}Save changes</button>` : ''}`
          : `${ADM.can('upload') && !r.archived ? `<a class="a-btn ghost hide-m" title="Upload ${comp ? 'entries' : 'photos'}" href="#/upload?to=${kind}:${encodeURIComponent(id)}">${ic('upload', 16)}<span class="t">Upload ${comp ? 'Entries' : 'Photos'}</span></a>` : ''}
            ${live ? `<a class="a-btn ghost hide-m" title="View live gallery" href="${ADM.publicHref(r)}" target="_blank" rel="noopener">${ic('external', 16)}<span class="t">View Live Gallery</span></a>` : `<button class="a-btn ghost hide-m" title="Preview gallery" data-ws="preview">${ic('eye', 16)}<span class="t">${r.pub === 'Published' ? 'Preview Changes' : 'Preview Gallery'}</span></button>`}
            ${canPub ? `<button class="a-btn" data-ws="publish">${ic('publish', 16)}${r.pub === 'Published' ? 'Publish Changes' : comp ? 'Publish Results' : 'Publish'}</button>` : ''}`}
          <span class="a-more"><button class="a-btn ghost icon" data-ws="more" aria-label="More actions" aria-haspopup="true" title="More actions">⋯</button></span></div>`;
      tabs(); };

    /* ---------- ManagementTabs ---------- */
    const tabs = () => { const pc = ADM.counts(R()).Pending;
      c.querySelector('#mTabs').innerHTML = T.map(([k, name, icon, short]) => `<button role="tab" class="a-mtab${tab === k ? ' on' : ''}" aria-selected="${tab === k}" data-tab="${k}" title="${name}">${ic(icon, 16)}<span class="l">${name}</span><span class="s" aria-hidden="true">${short || name}</span>${(k === 'photographs' || k === 'entries') && pc ? `<em title="${pc} pending">${pc}</em>` : ''}</button>`).join(''); };

    /* ---------- ManagementActionMenu (less frequent + consequential actions; each confirms where it matters) ---------- */
    const menu = (anchor) => { const r = R(), st = ADM.subStatus(r), m = document.createElement('div'); m.className = 'a-menu a-mmenu'; m.setAttribute('role', 'menu');
      const live = r.pub === 'Published' && !r.draft;
      const items = [
        ['upload', 'upload', `Upload ${comp ? 'entries' : 'photos'}`, ADM.can('upload') && !r.archived, 'm-only'],
        [live ? 'live' : 'preview', live ? 'external' : 'eye', live ? 'View live gallery' : 'Preview gallery', true, 'm-only'],
        r.pub === 'Published' && r.draft ? ['live', 'external', 'Open current public page', true] : null,
        ['edit', 'edit', 'Edit details', ADM.can('edit')], ['dates', 'clock', 'Change submission dates', ADM.can('edit')],
        st === 'Open' ? ['closeSub', 'x', 'Close submissions now', ADM.can('edit') && !r.incomplete] : ['openSub', 'upload', 'Open submissions now', ADM.can('edit') && !r.archived && !r.incomplete],
        ['dup', 'copy', `Duplicate ${One.toLowerCase()}`, ADM.can('create')], ['history', 'history', 'View activity history', true], ['submitpg', 'external', 'Open submission page', !r.incomplete], '-',
        ['unpublish', 'eye', 'Unpublish', ADM.can('publish') && r.pub === 'Published'], ['archive', 'archive', r.archived ? 'Restore from archive' : 'Archive', ADM.can('edit')],
        ['delete', 'trash', `Delete ${One.toLowerCase()}`, ADM.can('settings') && r.created && r.pub !== 'Published', 'bad']].filter(x => x === '-' || (x && x[3]));
      m.innerHTML = items.map(x => x === '-' ? '<hr>' : `<button role="menuitem" class="${x[4] || ''}" data-wsm="${x[0]}">${ic(x[1], 15)}${x[2]}</button>`).join('').replace(/^<hr>|<hr>$/g, '');
      anchor.parentNode.appendChild(m); };

    const go = (t, extra = {}) => { tab = t; Object.keys(q).forEach(k => delete q[k]); Object.assign(q, extra); history.replaceState(null, '', ADM.href(w) + '?tab=' + t + (extra.stage ? '&stage=' + extra.stage : '') + (extra.status ? '&status=' + extra.status : '')); draw(); scrollTo(0, 0); };
    const saveBar = () => { const b = c.querySelector('.a-savebar'); if (b) b.hidden = !unsaved; };

    /* ---------- tab bodies ---------- */
    const draw = () => { head(); body.innerHTML = ''; const r = R();
      if (tab === 'overview') overview(body, r, { go, viewer: viewerFor(r) });
      else if (tab === 'photographs' || tab === 'entries') { body.innerHTML = '<div id="mMedia"></div>'; ADM.review(body.querySelector('#mMedia'), [r], q, { single: true, scope: kind + ':' + id, onChange: () => { head(); } }); }
      else if (tab === 'judging') { if (unsaved) { body.innerHTML = ADM.empty('Save or discard your changes first.'); return; }
        ADM.compFlow(body, id, q.stage, { hide: ['approve', 'publish'], href: s => ADM.href(w) + '?tab=judging&stage=' + s }); }
      else if (tab === 'appearance') { if (!ADM.can('edit')) { body.innerHTML = ADM.empty('Your role can view but not change the appearance.'); return; }
        const box = document.createElement('div'); body.appendChild(box); ADM.appearance(box, w, changed, { detailsHref: ADM.href(w) + '?tab=settings' }); body.insertAdjacentHTML('beforeend', saveBarHtml()); }
      else if (tab === 'settings') settings(body); };
    const saveBarHtml = () => `<div class="a-savebar"${unsaved ? '' : ' hidden'}><span>Unsaved changes</span><button class="a-btn ghost" data-ws="discard">Discard</button><button class="a-btn" data-ws="save">${ic('check', 16)}Save changes</button></div>`;

    /* ---------- ManagementSettings: the shared ConfigurationForm (two columns) + sticky Cancel / Save footer ---------- */
    /* sticky footer: Save row, then the compact permanent-link bar (published at least once) */
    const cfbar = () => { const r = R(), url = ADM.publicUrl(r), live = r.pub === 'Published' && !r.archived;
      return `<div class="a-cfbar${unsaved ? ' dirty' : ''}" id="cfBar"><div class="a-cfbar-r"><span>${unsaved ? `<b>${ic('edit', 14)}Unsaved changes</b><small>${r.pub === 'Published' ? 'Name, description, cover and dates go live when you publish changes; other settings apply on save.' : 'Nothing is public until the gallery is published.'}</small>` : '<small>All changes saved</small>'}</span>
        <button class="a-btn ghost a-cf-discard" data-ws="discard"${unsaved ? '' : ' disabled'}><span class="a-d-lbl">Cancel</span><span class="a-m-lbl">Discard changes</span></button><button class="a-btn a-cf-save" data-ws="save"${unsaved ? '' : ' disabled'}>${ic('check', 16)}Save Changes</button></div>
        ${ADM.urlLocked(r) ? `<div class="a-urlbar"><span class="a-urlbar-l" title="Permanent link — never changes">${ic('lock', 14)}</span><span class="a-mst ${live ? 'g-live' : 'g-draft'}"><i></i>${live ? 'Published' : 'Unpublished'}</span><code>${esc(url)}</code>
          <button class="a-ibtn" data-copy="${esc(url)}" title="Copy link" aria-label="Copy link">${ic('copy', 15)}</button><a class="a-ibtn" href="${ADM.publicHref(r)}" target="_blank" rel="noopener" title="Open website" aria-label="Open website">${ic('external', 15)}</a></div>` : ''}</div>`; };
    const settings = el => {
      const f = document.createElement('div'); f.className = 'a-mset'; el.appendChild(f);
      const rd = () => { f.innerHTML = ADM.configForm(w, { isNew: false }) + cfbar();
        if (!ADM.can('edit')) f.querySelectorAll('input,textarea,select,button:not([data-copy])').forEach(x => { x.disabled = true; }); };
      ADM.bindConfig(f, w, () => { changed(); const b = f.querySelector('#cfBar'); if (b) b.outerHTML = cfbar(); }, rd); rd();
      if (q.focus === 'dates') setTimeout(() => { const s = f.querySelector('#cfSub'); s && s.scrollIntoView({ block: 'start' }); }); };

    const save = () => { const err = ADM.validate(w, !w.incomplete); c.querySelector('#wsErr').innerHTML = ADM.errBox(err); if (err.length) { if (tab !== 'settings') { tab = 'settings'; draw(); } ADM.fieldErrs(c.querySelector('#cfSub'), err); const x = c.querySelector('#wsErr'); if (x && x.firstChild) x.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); return false; }
      const r = R(), keep = { items: r.items, audit: r.audit, pub: r.pub, archived: r.archived, ...(comp ? { winners: r.winners, results: r.results, stageState: r.stageState } : {}) };
      (w.items || []).forEach(x => { const s = keep.items.find(i => i.id === x.id); if (s) s.by = x.by; });
      const PUBF = ['name', 'desc', 'cover', 'look', 'date', 'endDate', 'category', 'awards'], pubChange = PUBF.some(k => JSON.stringify(w[k]) !== JSON.stringify(r[k]));
      const next = { ...w, ...keep, draft: r.pub === 'Published' ? r.draft || pubChange : r.draft, incomplete: w.incomplete && ADM.validate(w, true).length > 0 };
      ADM.store.put(next, tab === 'appearance' ? 'Updated the appearance' : 'Updated the details'); w = clone(next); unsaved = false; ADM.dirty = false;
      ADM.toast(r.pub === 'Published' && pubChange ? 'Saved. The public page is unchanged until you publish the changes.' : 'Changes saved.', 'ok'); return true; };
    ADM.refreshHeader = () => { const r = R(); w.cover = r.cover; w.draft = r.draft; head(); };

    /* consequential menu actions */
    const ACT = {
      async openSub(r) { if (!(await ADM.confirm('Open submissions now?', `<p>Submissions open immediately${r.sub.close && r.sub.close > ADM.nowLocal() ? ` and close ${fmt(r.sub.close)}` : ' for 14 days'}. This does not publish the gallery.</p>`, 'Open submissions'))) return;
        const now = ADM.nowLocal(); r.sub.open = now; if (!r.sub.close || r.sub.close <= now) r.sub.close = ADM.addDays(now.slice(0, 10), 14) + 'T23:59'; ADM.store.put(r, 'Opened submissions'); ADM.toast('Submissions are open.'); },
      async closeSub(r) { if (!(await ADM.confirm('Close submissions now?', '<p>No new photographs or entries can be submitted. Items already received are kept, and you can reopen submissions later.</p>', 'Close submissions', 'danger'))) return;
        r.sub.close = new Date(Date.now() - 60000).toISOString().slice(0, 16); ADM.store.put(r, 'Closed submissions'); ADM.toast('Submissions closed.'); },
      async dup(r) { if (!(await ADM.confirm(`Duplicate ${esc(r.name)}?`, `<p>A new draft ${One.toLowerCase()} is created with the same settings, appearance${comp ? ', categories and judging setup' : ''}. Photographs, entries, results and history are not copied. Nothing is published.</p>`, 'Duplicate'))) return;
        let slug = ADM.slug(r.name + ' copy'), k = 2; while (ADM.store.get(kind, slug)) slug = ADM.slug(r.name + ' copy ' + k++);
        const d = { ...clone(r), id: slug, slug, name: 'Copy of ' + r.name, items: [], audit: [], pub: 'Unpublished', draft: false, archived: false, created: true, photoCount: 0, ...(comp ? { winners: [], results: { status: 'draft' }, stageState: {} } : {}) };
        ADM.store.put(d, 'Duplicated from ' + r.name); ADM.dirty = false; location.hash = ADM.href(d) + '?tab=settings'; return 'nav'; },
      async history(r) { await ADM.confirm('Activity history', `<div class="a-mact a-modal-list">${(r.audit || []).map(actRow).join('') || '<p class="a-note">No activity recorded yet.</p>'}</div>`, 'Close'); return 'keep'; },
      async delete(r) { if (!(await ADM.confirm(`Delete ${esc(r.name)}?`, `<p>This ${One.toLowerCase()} and its ${W.many} are removed from this browser. This cannot be undone.</p><p class="a-note">Prototype: only items created here can be deleted.</p>`, 'Delete', 'danger'))) return;
        ADM.store.remove(r); ADM.dirty = false; ADM.toast('Deleted.'); location.hash = back; return 'nav'; } };

    c.addEventListener('click', async e => {
      const t = e.target.closest('[data-tab]'); if (t) { if (t.dataset.tab === tab) return; if (unsaved) { const ok = await ADM.confirm('Save your changes first?', 'You have unsaved changes on this tab.', 'Save changes'); if (!ok || !save()) return; } go(t.dataset.tab); return; }
      const g = e.target.closest('[data-go]'); if (g) { const [tb, v] = g.dataset.go.split(':'); go(tb, tb === 'judging' ? { stage: v } : tb === 'settings' ? { focus: v } : v ? { status: v } : {}); return; }
      const b = e.target.closest('[data-ws],[data-wsm]'); if (!(b && b.dataset.ws === 'more')) document.querySelectorAll('.a-mmenu').forEach(m => m.remove()); if (!b) return;
      const a = b.dataset.ws || b.dataset.wsm, r = R();
      if (a === 'more') { e.stopPropagation(); if (b.parentNode.querySelector('.a-mmenu')) { b.parentNode.querySelector('.a-mmenu').remove(); return; } menu(b); return; }
      if (a === 'save') { if (saving) return; saving = true; b.disabled = true; try { if (save()) draw(); } finally { saving = false; } }
      else if (a === 'discard') { if (await ADM.confirm('Discard changes?', 'Your unsaved changes will be lost.', 'Discard', 'danger')) { w = clone(R()); unsaved = false; ADM.dirty = false; c.querySelector('#wsErr').innerHTML = ''; draw(); } }
      else if (a === 'preview') ADM.openPreview({ ...r, look: w.look, name: w.name, desc: w.desc });
      else if (a === 'live') open(ADM.publicHref(r), '_blank', 'noopener');
      else if (a === 'submitpg') open(ADM.submitHref(ADM.store.get(kind, id)), '_blank', 'noopener');
      else if (a === 'upload') location.hash = `#/upload?to=${kind}:${encodeURIComponent(id)}`;
      else if (a === 'edit') go('settings');
      else if (a === 'dates') go('settings', { focus: 'dates' });
      else if (ACT[a]) { if (unsaved && a !== 'history') { ADM.toast('Save or discard your changes first.', 'warn'); return; } const res = await ACT[a](r); if (res === 'nav' || res === 'keep') return; w = clone(R()); draw(); }
      else if (ADM.PUB[a]) { if (unsaved) { ADM.toast('Save or discard your changes first.', 'warn'); return; } if (await ADM.PUB[a](r)) { w.draft = r.draft; w.archived = r.archived; draw(); } } });
    draw();
  }

  /* full-screen review straight from the overview (the shared PhotoReviewer, through a detached ApprovalGrid) */
  const viewerFor = r => (k, pendingOnly, onClose) => { const host = document.createElement('div');
    const rv = ADM.review(host, [r], { status: 'All' }, { single: true, embed: true, scope: 'ov:' + r.kind + ':' + r.id, onChange: () => ADM.refreshHeader && ADM.refreshHeader(), onClose });
    rv.start(k, pendingOnly); };

  /* ---------- Overview: statistics · needs attention · recent media · public gallery · recent activity ---------- */
  function overview(el, r, ctx) {
    const comp = r.kind === 'competition', W = words(comp), c = ADM.counts(r), J = comp && ADM.J, tb = W.tab;
    const canRev = ADM.can(comp ? 'judge' : 'review'), done = c.Approved + c.Rejected, pct = c.total ? Math.round(done / c.total * 100) : null;
    /* MediaStatisticsBar */
    const S = [['Total ' + (comp ? 'Entries' : 'Photos'), c.total, 'photos', 'all', tb + ':All'], ['Pending', c.Pending, 'clock', 'pend', tb + ':Pending'], ['Approved', c.Approved, 'check', 'ok', tb + ':Approved'],
      ['Rejected', c.Rejected, 'x', 'bad', tb + ':Rejected'], ...(comp ? [['Winners', r.winners.length, 'award', 'win', 'judging:winners']] : []), ['Published', c.published, 'external', 'pub', tb + ':Published']];
    const stats = `<section class="a-msb" aria-label="${comp ? 'Entry' : 'Photograph'} statistics"><div class="a-msb-row">${S.map(([l, v, i, t, g]) => `<button class="a-msb-i t-${t}${v ? '' : ' zero'}" data-go="${g}" title="Open ${l.toLowerCase()}"><span class="a-msb-ic">${ic(i, 17)}</span><span class="a-msb-v"><b>${v}</b><small>${l}</small></span></button>`).join('')}</div>
      ${c.total ? `<div class="a-msb-p"><span class="a-pbar${c.Pending ? '' : ' done'}" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Review progress"><i style="width:${pct}%"></i></span><small>${done} of ${n(c.total, W)} reviewed · ${pct}%</small></div>` : ''}</section>`;
    /* NeedsAttentionPanel — only real, actionable items */
    const A = [], st = ADM.subStatus(r);
    if (r.incomplete) A.push(['bad', 'alert', 'Setup is not finished — this ' + (comp ? 'competition' : 'event') + ' cannot open or be published yet.', 'Continue setup', `href="#/create/${r.kind}?resume=${encodeURIComponent(r.id)}"`]);
    if (c.Pending && canRev) A.push(['warn', 'clock', `${n(c.Pending, W)} awaiting approval`, 'Review now', 'data-rvp']);
    if (comp) { const cur = J.current(r);
      if ((cur.kind === 'round' || cur.kind === 'score') && (c.Approved > 0)) { const p = J.progress(r); A.push(['info', 'award', `${cur.full || cur.name} is incomplete${p.pct != null ? ` · ${p.pct}%` : ''}`, 'Continue', `data-go="judging:${cur.id}"`]); }
      if (cur.kind === 'winners' && st === 'Closed' && c.Approved) A.push(['info', 'award', r.winners.length ? `${r.winners.length} winners selected — not confirmed yet` : 'Final winners have not been selected', 'Select winners', `data-go="judging:${cur.id}"`]); }
    const unsel = c.Approved - c.published;
    if (!comp && unsel > 0 && c.published === 0) A.push(['info', 'star', `${n(unsel, W)} approved — choose which appear in the gallery`, 'Choose photos', `data-go="${tb}:Approved"`]);
    if (ADM.can('publish') && !r.archived && !r.incomplete && r.pub !== 'Published' && c.published > 0 && (!comp || J.done(r))) A.push(['ok', 'publish', `${n(c.published, W)} selected and ready to publish`, comp ? 'Publish results' : 'Publish', 'data-ws="publish"']);
    if (ADM.can('publish') && !r.archived && r.pub === 'Published' && r.draft) A.push(['ok', 'publish', 'Saved changes are waiting to be published', 'Publish changes', 'data-ws="publish"']);
    if (st === 'Open' && r.sub.close && r.sub.close.slice(0, 10) <= ADM.addDays(ADM.TODAY, 7)) A.push(['bad', 'clock', `Submissions close ${fmt(r.sub.close)}`, 'Change dates', 'data-go="settings:dates"']);
    const attention = A.length ? `<section class="a-matt" aria-label="Needs attention"><h2 class="a-msec">Needs attention</h2>${A.map(([t, i, m, b, at]) => `<div class="a-matt-i t-${t}"><span class="a-matt-ic">${ic(i, 16)}</span><p>${esc(m)}</p>${at.startsWith('href') ? `<a class="a-btn sm" ${at}>${b}</a>` : `<button class="a-btn sm${t === 'warn' ? '' : ' ghost'}" ${at}>${b}</button>`}</div>`).join('')}</section>` : '';
    /* RecentMediaGrid — one row, pending first */
    const order = { Pending: 0, Approved: 1, Rejected: 2 }, R6 = r.items.slice().sort((a, b) => (order[a.status] - order[b.status]) || (b.date || '').localeCompare(a.date || '')).slice(0, 6);
    const ST = i => i.status === 'Approved' && i.published ? ['In gallery', 'pub'] : i.status === 'Approved' ? ['Approved', 'ok'] : i.status === 'Rejected' ? ['Rejected', 'bad'] : ['Pending', 'pend'];
    const recent = `<section class="a-mrec"><div class="a-msec-h"><h2 class="a-msec">Recent ${comp ? 'entries' : 'photos'}</h2>${r.items.length ? `<button class="a-link" data-go="${tb}:All">View all ${r.items.length}</button>` : ''}</div>
      ${R6.length ? `<div class="a-mrec-g">${R6.map(i => { const [l, t] = ST(i); return `<button class="a-mrec-t" data-rv="${r.kind}:${r.id}:${i.id}" aria-label="Open ${comp ? ADM.ref(i) : esc(i.desc || 'photograph')} full screen (${l})"><img src="${ADM.src(i.media, true)}" alt="" loading="lazy" decoding="async"><span class="a-mrec-s s-${t}" title="${l}"><i></i>${l}</span></button>`; }).join('')}</div>`
        : `<p class="a-mnone">${ic('image', 18)}No ${W.many} yet.${ADM.can('upload') ? ` <a href="#/upload?to=${r.kind}:${encodeURIComponent(r.id)}">Upload ${W.many}</a>` : ''}</p>`}</section>`;
    /* PublicGalleryPreview — static: hero in the saved (draft) appearance + a small collage of the selection */
    const [, gt] = galleryState(r), sel = r.items.filter(i => i.status === 'Approved' && i.published), lp = lastPublished(r), live = r.pub === 'Published' && !r.draft;
    const gallery = `<section class="a-mgal"><div class="a-mgal-pv" aria-hidden="true"><div class="a-mgal-hero">${ADM.heroPreview(r, 'desktop')}</div>
        <div class="a-mgal-col">${(sel.length ? sel : r.items.filter(i => i.status === 'Approved')).slice(0, 4).map(i => `<img src="${ADM.src(i.media, true)}" alt="" loading="lazy">`).join('') || '<span>No photographs selected yet</span>'}</div>
        <span class="a-mgal-badge g-${gt}">${live ? '<i></i>Live' : r.pub === 'Published' ? 'Draft changes' : 'Draft'}</span></div>
      <div class="a-mgal-b"><h2 class="a-msec">Public gallery</h2>
        <dl><div><dt>In gallery</dt><dd>${n(c.published, W)}</dd></div>${lp ? `<div><dt>Last published</dt><dd>${fmt(lp.slice(0, 10))}</dd></div>` : ''}${comp && J.done(r) ? `<div><dt>Results</dt><dd>Confirmed</dd></div>` : ''}</dl>
        ${r.pub === 'Published' && r.draft ? `<p class="a-mgal-n">${ic('info', 14)}The preview shows your saved changes — the live page is unchanged until you publish them.</p>` : !live ? `<p class="a-mgal-n">${ic('info', 14)}Draft — visible to administrators only.</p>` : ''}
        <div class="a-mgal-url"><small>${ADM.urlLocked(r) ? ic('lock', 12) + 'Permanent link' : 'Proposed website address'}</small><code>${esc(ADM.publicUrl(r))}</code></div>
        <div class="a-mgal-a"><button class="a-btn ghost sm" data-copy="${esc(ADM.publicUrl(r))}">${ic('copy', 15)}Copy link</button>${live ? `<a class="a-btn ghost sm" href="${ADM.publicHref(r)}" target="_blank" rel="noopener">${ic('external', 15)}View live gallery</a>` : `<button class="a-btn ghost sm" data-ws="preview">${ic('eye', 15)}${r.pub === 'Published' ? 'Preview changes' : 'Preview gallery'}</button>`}</div></div></section>`;
    /* ActivityTimeline — latest five, only when there is any */
    const act = (r.audit || []).slice(0, 5);
    const activity = act.length ? `<section class="a-mrecact"><div class="a-msec-h"><h2 class="a-msec">Recent activity</h2><button class="a-link" data-wsm="history">View history</button></div><div class="a-mact">${act.map(actRow).join('')}</div></section>` : '';
    el.innerHTML = `<div class="a-mov">${stats}<div class="a-mov-g"><div class="a-mov-main">${attention}${recent}${activity}</div><aside class="a-mov-side">${gallery}${ADM.linkPanel ? ADM.linkPanel(r) : ''}</aside></div></div>`;
    el.onclick = e => { const t = e.target.closest('[data-rv],[data-rvp]'); if (!t) return; const redraw = () => { overview(el, ADM.store.get(r.kind, r.id), ctx); ADM.refreshHeader && ADM.refreshHeader(); };
      if ('rvp' in t.dataset) ctx.viewer(null, true, redraw); else ctx.viewer(t.dataset.rv, false, redraw); };
  }
  const ACT_IC = [[/approv/i, 'check', 'ok'], [/reject/i, 'x', 'bad'], [/unpublish/i, 'eye', 'mute'], [/publish/i, 'publish', 'pub'], [/appearance/i, 'palette', 'info'], [/winner|result|round|judg|score|shortlist/i, 'award', 'win'], [/gallery/i, 'star', 'pub'], [/submission|date/i, 'clock', 'info'], [/upload|added/i, 'upload', 'info'], [/archiv|restor/i, 'archive', 'mute']];
  const actRow = a => { const [, i, t] = ACT_IC.find(([re]) => re.test(a.action)) || [0, 'edit', 'info'];
    return `<div class="a-mact-i"><span class="a-mact-ic t-${t}">${ic(i, 14)}</span><p><span>${esc(a.action)}</span><small>${esc(a.who)} · ${when(a.at)}</small></p></div>`; };

  ['event', 'competition'].forEach(kind => { const k = NOUN[kind][2], list = ADM.pages[k];
    ADM.pages[k] = (p, q) => p[0] && p[0] !== 'new' ? manage(kind, p[0], q) : list(p, q); });
  ADM.manage = manage;
})();
