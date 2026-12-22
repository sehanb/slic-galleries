/* SLIC General — Gallery Administration · Approvals
   ApprovalTabs (Event Approvals / Competition Approvals → Open Competitions / Internal Competitions), EventApprovalCards,
   CompetitionApprovalCards, the per-event approval workspace and ApprovalGrid (ADM.review: image-first thumbnail grid,
   filter toolbar, bulk actions, full-screen review through ADM.viewer).
   Item statuses are kept separate: i.status = approval (Pending / Approved / Rejected) · i.published = selected for the
   public gallery · selection, scores and awards live in the judging module. Approval never publishes anything. */
(function () {
  const { esc, ic, pill, fmt } = ADM;
  /* branch → group. Uses the official 16 operational regions once data/GALLERY_REGION_BRANCH.json has them; until then the
     province directory (SLIC.branchGroups) — never an invented mapping. */
  const groupOf = (() => { let m; return b => { if (!m) { const G = SLIC.branchGroups(); m = { label: G.label, map: {} }; G.groups.forEach(g => g.branches.forEach(([n]) => { m.map[n] = g.name; })); } return b === undefined ? m.label : m.map[b] || '—'; }; })();
  ADM.groupOf = groupOf;
  const typeOf = r => r.kind === 'event' ? 'event' : r.ctype;
  const TYPE_N = { event: 'Event', open: 'Open Competition', internal: 'Internal Competition' };
  const when = iso => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const hash = s => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
  ADM.ref = i => 'E-' + (hash(i.id) % 1679616).toString(36).toUpperCase().padStart(4, '0');
  ADM.catName = (r, id) => ((r.categories || []).find(c => c.id === id) || {}).name || '';
  ADM.src = (m, thumb) => /^data:/.test(m || '') ? m : SLIC.src(m, thumb);
  /* audit: every consequential change records who, what, previous → new value, when, and an optional reason */
  ADM.audit = (r, i, action, from, to, note, extra) => {
    if (i) i.history = [{ at: new Date().toISOString(), who: ADM.user.name, action, from: from ?? '', to: to ?? '', note: note || '', ...(extra || {}) }, ...(i.history || [])].slice(0, 40);
    ADM.store.put(r); ADM.store.log(action + (i ? ` · ${ADM.ref(i)}` : '') + (note ? ` (${note})` : ''), r);
  };
  const REASONS = ['Poor image quality', 'Not related to this event', 'Duplicate submission', 'Inappropriate content', 'Does not meet the submission rules'];
  const REASONS_C = ['Not eligible', 'Poor image quality', 'Off theme', 'Duplicate entry', 'Does not meet the competition rules'];
  const ST = { Pending: ['Pending', 'pend'], Approved: ['Approved', 'ok'], Rejected: ['Rejected', 'bad'] };
  const stOf = i => i.status === 'Approved' && i.published ? ['In gallery', 'pub'] : ST[i.status] || ST.Pending;
  const mem = {};                                   // per-scope filters, view and stable-queue state while the admin is open
  const posKey = s => 'slic.admin.rvpos.' + s;
  const LS = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };
  const canRev = r => ADM.can(r.kind === 'competition' ? 'judge' : 'review');
  const protectedItem = (r, i) => (r.results && r.results.status === 'confirmed' && (r.winners || []).some(w => w.entry === i.id)) || (i.published && r.pub === 'Published');

  /* ---------- FilterPanel: the internal, collapsible filter panel shared by photograph / entry workspaces ----------
     fields: html of ADM.fpf(label, control) rows · n: active filter count. Markup only — the host binds the filters.
     [data-fptoggle] collapse/expand (remembered) · [data-fpopen]/[data-fpclose] phone bottom sheet · [data-clear] reset. */
  ADM.fpf = (label, html) => `<div class="a-fp-f"><span class="a-fp-l">${label}</span>${html}</div>`;
  ADM.fpCollapsed = () => LS.get('slic.admin.fpCollapsed') === '1';
  ADM.fpanel = (fields, n) => `<div class="a-fp-bg" data-fpclose></div><aside class="a-fp" aria-label="Filters">
    <header class="a-fp-h"><button type="button" class="a-fp-rail" data-fptoggle aria-label="Show filters${n ? ` (${n} active)` : ''}" title="Show filters">${ic('filter', 17)}${n ? `<em class="a-badge">${n}</em>` : ''}</button>
      <b>${ic('filter', 15)}Filters${n ? ` <em>(${n})</em>` : ''}</b>
      <button type="button" class="a-ibtn a-fp-x" data-fptoggle aria-label="Collapse filters" title="Collapse filters">${ic('collapse', 15)}</button>
      <button type="button" class="a-ibtn a-fp-close" data-fpclose aria-label="Close filters">${ic('x', 16)}</button></header>
    <div class="a-fp-b">${fields}</div>
    <footer class="a-fp-foot"><button type="button" class="a-link" data-clear${n ? '' : ' disabled'}>${n ? 'Reset filters' : 'No filters applied'}</button><button type="button" class="a-btn sm a-fp-apply" data-fpclose>Apply filters</button></footer></aside>`;
  /* panel chrome for hosts that do not handle it themselves (marked data-fpgen) */
  document.addEventListener('click', e => { const b = e.target.closest('[data-fptoggle],[data-fpopen],[data-fpclose]'), ws = b && b.closest('.a-ws[data-fpgen]'); if (!ws) return;
    if ('fptoggle' in b.dataset) { const on = !ws.classList.contains('fpc'); ws.classList.toggle('fpc', on); LS.set('slic.admin.fpCollapsed', on ? '1' : '0'); }
    else ws.classList.toggle('sheet', 'fpopen' in b.dataset); });

  /* =========================== ApprovalGrid =========================== */
  ADM.review = (el, recs, q = {}, opts = {}) => {
    const single = recs.length === 1 && opts.single, comp = recs.every(r => r.kind === 'competition'), evOnly = recs.every(r => r.kind === 'event');
    const scope = opts.scope || (single ? recs[0].kind + ':' + recs[0].id : 'all'), anon = !!opts.anon;
    const noun = n => comp ? (n === 1 ? 'entry' : 'entries') : evOnly ? (n === 1 ? 'photograph' : 'photographs') : (n === 1 ? 'item' : 'items');
    const S = mem[scope] || (mem[scope] = { F: { status: 'Pending', rec: '', type: '', grp: '', branch: '', dept: '', date: '', by: '', text: '', cat: '', sort: 'new' }, stay: new Set(),
      view: LS.get('slic.admin.reviewView') || 'grid', fpc: ADM.fpCollapsed(), sheet: false });
    if (q.status) S.F.status = q.status; if (q.rec) S.F.rec = q.rec; if (q.type) S.F.type = q.type;
    S.sheet = false; const F = S.F, sel = new Set(), canPick = ADM.can('edit') || ADM.can('publish');
    const all = () => recs.filter(r => !r.archived).flatMap(r => r.items.map((i, n) => ({ r, i, n, k: r.kind + ':' + r.id + ':' + i.id })));
    const upl = i => i.uploadedBy ? i.uploadedBy : 'Online submission';
    const SORT = { new: (a, b) => (b.i.date || '').localeCompare(a.i.date || '') || a.n - b.n, old: (a, b) => (a.i.date || '').localeCompare(b.i.date || '') || a.n - b.n,
      by: (a, b) => (a.i.by || '').localeCompare(b.i.by || '') || a.n - b.n, branch: (a, b) => (a.i.branch || '').localeCompare(b.i.branch || '') || a.n - b.n, ref: (a, b) => ADM.ref(a.i).localeCompare(ADM.ref(b.i)) };
    const statusOk = (i, s) => s === 'All' || (s === 'Published' ? i.status === 'Approved' && i.published : i.status === s);
    const pass = (x, ignoreStatus) => { const { r, i, k } = x;
      return (ignoreStatus || statusOk(i, F.status) || S.stay.has(k))
        && (!F.type || typeOf(r) === F.type) && (!F.rec || r.kind + ':' + r.id === F.rec) && (!F.grp || groupOf(i.branch) === F.grp) && (!F.branch || i.branch === F.branch)
        && (!F.dept || i.dept === F.dept) && (!F.by || upl(i) === F.by) && (!F.cat || i.cat === F.cat) && (!F.date || i.date >= F.date)
        && (!F.text || (anon ? `${ADM.ref(i)} ${ADM.catName(r, i.cat)}` : `${i.by} ${i.desc} ${i.title || ''} ${i.branch} ${ADM.ref(i)} ${r.name}`).toLowerCase().includes(F.text.toLowerCase())); };
    const list = () => all().filter(x => pass(x)).sort(SORT[F.sort] || SORT.new);   // stable: sorted by a fixed key, never by status
    const get = k => all().find(x => x.k === k);
    const save = (r, action, i, from, to, note) => { ADM.audit(r, i, action, from, to, note); ADM.refreshBadges(); opts.onChange && opts.onChange(); };
    const caption = ({ r, i }) => anon ? `${ADM.ref(i)}${i.cat ? ' · ' + esc(ADM.catName(r, i.cat)) : ''}` : `${esc(i.by)}${i.branch ? ' · ' + esc(i.branch) : ''}${comp && i.cat ? ' · ' + esc(ADM.catName(r, i.cat)) : ''}`;

    /* ---- PhotoWorkspace: status toolbar · internal filter panel (desktop: collapsible left panel, phone: bottom sheet) · gallery ---- */
    const uniq = a => [...new Set(a.filter(Boolean))].sort();
    const FKEYS = ['text', 'type', 'rec', 'cat', 'age', 'round', 'jst', 'win', 'grp', 'branch', 'dept', 'by', 'date'];
    const r0 = recs[0], comp1 = single && comp, J1 = comp1 ? (ADM.J.ensure(r0), ADM.J.stages(r0)) : [];
    const ageKey = c => c && ((c.ageMin ?? '') !== '' || (c.ageMax ?? '') !== '') ? `${c.ageMin ?? ''}-${c.ageMax ?? ''}` : '';
    const ages = single ? uniq((r0.categories || []).map(ageKey)) : [];
    const ageLbl = v => { const [a, b] = v.split('-'); return a && b ? `Ages ${a}–${b}` : a ? `Ages ${a}+` : `Up to age ${b}`; };
    const rounds = J1.filter(s => s.kind === 'round'), scored = J1.some(s => s.kind === 'score');
    const JST = { done: 'Fully judged', part: 'Partly judged', none: 'Not judged yet' };
    const jst = (r, i) => { const a = ADM.J.agg(r, i); return a.n && a.complete ? 'done' : a.n ? 'part' : 'none'; };
    const isWin = (r, i) => (r.winners || []).some(w => w.entry === i.id);
    const GD = SLIC.branchGroups();                                   // official regions once data/GALLERY_REGION_BRANCH.json has them, provinces until then
    const SORTS = [['new', 'Newest first'], ['old', 'Oldest first'], ...(anon ? [['ref', 'Entry reference']] : [['by', 'Participant name'], ['branch', 'Branch']])];
    const CHIP = { text: v => `“${v}”`, rec: v => (recs.find(r => r.kind + ':' + r.id === v) || {}).name, type: v => TYPE_N[v], cat: v => ADM.catName(r0, v), age: ageLbl,
      round: v => 'Shortlisted · ' + ((rounds.find(s => s.id === v) || {}).name || ''), jst: v => JST[v], win: v => v === 'yes' ? 'Winners' : 'Not winners', date: v => 'From ' + fmt(v) };
    const active = () => FKEYS.filter(k => F[k]);
    const fpf = ADM.fpf;
    const panel = ctx => { const n = active().length, cats = single ? (r0.categories || []).filter(c => !c.archived || ctx.some(x => x.i.cat === c.id)) : [];
      const brs = uniq((F.grp ? GD.groups.filter(g => g.name === F.grp) : GD.groups).flatMap(g => g.branches.map(b => b[0]))), depts = uniq(ctx.map(x => x.i.dept)), ups = uniq(ctx.map(x => upl(x.i)));
      const f = [fpf(comp ? 'Search entries' : 'Search photographs', `<label class="a-search">${ic('search', 15)}<input data-f="text" data-fq="p" value="${esc(F.text)}" placeholder="${anon ? 'Entry reference' : 'Name, branch, reference'}" aria-label="Search"></label>`),
        single ? '' : fpf('Content', ADM.dd('type', 'grid', 'All content', ['event', 'open', 'internal'].map(v => [v, TYPE_N[v]]), F.type))
          + fpf('Event or competition', ADM.dd('rec', 'events', 'All events & competitions', recs.filter(r => !r.archived && (!F.type || typeOf(r) === F.type)).map(r => [r.kind + ':' + r.id, r.name]), F.rec)),
        cats.length ? fpf(comp ? 'Competition category' : 'Submission category', ADM.dd('cat', 'star', 'All categories', cats.map(c => [c.id, c.name]), F.cat)) : '',
        ages.length ? fpf('Age group', ADM.dd('age', 'user', 'All ages', ages.map(v => [v, ageLbl(v)]), F.age)) : '',
        rounds.length ? fpf('Selection round', ADM.dd('round', 'check', 'All entries', rounds.map(s => [s.id, 'Shortlisted · ' + s.name]), F.round)) : '',
        scored ? fpf('Judging status', ADM.dd('jst', 'award', 'Any judging status', Object.entries(JST), F.jst)) : '',
        comp1 && (r0.winners || []).length ? fpf('Winner status', ADM.dd('win', 'award', 'Winners and others', [['yes', 'Winners'], ['no', 'Not winners']], F.win)) : '',
        anon ? '' : fpf(GD.label, ADM.dd('grp', 'homepage', GD.all, GD.groups.map(g => [g.name, g.name]), F.grp)) + fpf('Branch', ADM.dd('branch', 'homepage', F.grp ? 'All branches in ' + F.grp : 'All branches', brs.map(b => [b, b]), F.branch))
          + (depts.length ? fpf('Department', ADM.dd('dept', 'user', 'All departments', depts.map(v => [v, v]), F.dept)) : '')
          + (ups.length > 1 || F.by ? fpf('Uploaded by', ADM.dd('by', 'upload', 'Anyone', ups.map(v => [v, v]), F.by)) : ''),
        fpf('Submitted from', `<label class="a-fp-date${F.date ? ' on' : ''}">${ic('clock', 15)}<input type="date" data-f="date" value="${F.date}" aria-label="Submitted on or after"></label>`),
        fpf('Sort order', ADM.dd('sort', 'down', 'Sort', SORTS, F.sort, true))].join('');
      return ADM.fpanel(f, n); };
    const chipRow = () => { const A = active(); return A.length ? `<div class="a-ws-chips">${A.map(k => `<button class="a-chip2" data-unf="${k}" aria-label="Remove filter ${esc((CHIP[k] || (v => v))(F[k]))}">${esc((CHIP[k] || (v => v))(F[k]))}${ic('x', 13)}</button>`).join('')}<button class="a-link" data-clear>Clear all</button></div>` : ''; };

    const tile = x => { const { r, i, k } = x, [sl, sc] = stOf(i), can = canRev(r);
      return `<figure class="a-tile${sel.has(k) ? ' sel' : ''} s-${sc}" data-k="${k}">
        <button class="a-tile-img" data-open="${k}" aria-label="Open ${esc(anon ? ADM.ref(i) : i.title || i.desc || 'photograph')} full screen"><img src="${ADM.src(i.media, true)}" alt="" loading="lazy" decoding="async"></button>
        <label class="a-tile-chk" title="Select"><input type="checkbox" data-sel="${k}"${sel.has(k) ? ' checked' : ''} aria-label="Select"></label>
        <span class="a-tile-st" title="${sl}"><i></i>${sl}</span>${opts.badge ? opts.badge(x) : ''}
        ${can ? `<span class="a-tile-q">${i.status !== 'Rejected' ? `<button data-do="Rejected" data-k="${k}" class="bad" aria-label="Reject" title="Reject">${ic('x', 16)}</button>` : ''}${i.status !== 'Approved' ? `<button data-do="Approved" data-k="${k}" class="ok" aria-label="Approve" title="Approve">${ic('check', 16)}</button>` : ''}${i.status === 'Approved' && canPick ? `<button data-do="pick" data-k="${k}" class="pub${i.published ? ' on' : ''}" aria-label="${i.published ? 'Remove from gallery' : 'Add to gallery'}" title="${i.published ? 'In the gallery selection — click to remove' : 'Add to the gallery selection'}">${ic('star', 16)}</button>` : ''}</span>` : ''}
        <figcaption>${caption(x)}${single ? '' : `<small>${esc(r.name)}</small>`}</figcaption></figure>`; };
    const row = x => { const { r, i, k } = x, [sl, sc] = stOf(i);
      return `<tr class="${sel.has(k) ? 'sel' : ''}"><td class="a-cb"><input type="checkbox" data-sel="${k}"${sel.has(k) ? ' checked' : ''} aria-label="Select"></td>
        <td><button class="a-name a-plain" data-open="${k}"><span class="a-thumb"><img src="${ADM.src(i.media, true)}" alt="" loading="lazy"></span><span><b>${anon ? ADM.ref(i) : esc(i.title || i.desc || 'No description')}</b><small>${single ? fmt(i.date) : esc(r.name)}</small></span></button></td>
        <td>${anon ? esc(ADM.catName(r, i.cat) || '—') : `${esc(i.by)}<small class="a-sub">${esc([i.branch, i.dept].filter(Boolean).join(' · '))}</small>`}</td><td>${fmt(i.date)}</td>
        <td>${i.uploadedBy ? 'Admin upload' : 'Online'}</td><td><span class="a-stt s-${sc}"><i></i>${sl}</span></td></tr>`; };

    /* re-render keeps the gallery / panel scroll positions and the focused search box; `top` = results changed, go back to the top */
    const draw = (top) => {
      const sc0 = el.querySelector('.a-ws-scroll'), y = top ? 0 : sc0 ? sc0.scrollTop : 0, fb = el.querySelector('.a-fp-b'), fy = fb ? fb.scrollTop : 0;
      const fq = document.activeElement && el.contains(document.activeElement) ? document.activeElement.dataset.fq : '';
      const base = all(), L = list(), ctx = base.filter(x => pass(x, true)), cnt = s => ctx.filter(x => statusOk(x.i, s)).length, n = active().length;
      const status = `<div class="a-xbar a-ws-st"><div class="a-xbar-l a-stabs" role="tablist" aria-label="Review status">${[['Pending', 'Pending', 'clock', 'pend'], ['Approved', 'Approved', 'check', 'ok'], ['Rejected', 'Rejected', 'x', 'bad'], ['Published', 'Published', 'external', 'pub'], ['All', 'All', 'grid', 'all']].map(([t, nm, i, tone]) => `<button role="tab" aria-selected="${F.status === t}" class="a-stab s-${tone}${F.status === t ? ' on' : ''}" data-st="${t}">${ic(i, 15)}<span>${nm}</span><em>${cnt(t)}</em></button>`).join('')}</div>
        <div class="a-ws-mq"><label class="a-search">${ic('search', 16)}<input data-f="text" data-fq="m" value="${esc(F.text)}" placeholder="Search ${comp ? 'entries' : 'photographs'}" aria-label="Search"></label><button type="button" class="a-btn ghost a-ws-fbtn" data-fpopen aria-label="Filters${n ? ` (${n} active)` : ''}">${ic('filter', 16)}${n ? `<em class="a-badge">${n}</em>` : ''}</button></div></div>`;
      const canR = L.length && base.some(x => canRev(x.r));
      const act = sel.size ? `<div class="a-ws-act a-bulk" role="region" aria-label="Bulk actions"><b>${sel.size} selected</b>
          <button class="a-btn ok sm" data-bulk="Approved">${ic('check', 15)}Approve</button><button class="a-btn ghost sm" data-bulk="Rejected">${ic('x', 15)}Reject</button>
          ${canPick ? `<button class="a-btn ghost sm" data-bulk="pick">${ic('star', 15)}Select for gallery</button><button class="a-btn ghost sm" data-bulk="unpick">Remove from gallery</button>` : ''}<button class="a-link" data-bulk="none">Clear selection</button></div>`
        : `<div class="a-ws-act"><div class="a-ws-al"><span><b>${L.length}</b> ${noun(L.length)}</span>${L.length ? `<button class="a-btn ghost sm" data-selall>${ic('check', 14)}Select all</button>` : ''}</div>
          <div class="a-ws-ar">${opts.extra || ''}<div class="a-seg" aria-label="View">${[['grid', 'grid', 'Thumbnails'], ['list', 'list', 'List']].map(([k, i, nm]) => `<button class="${S.view === k ? 'on' : ''}" data-view="${k}" aria-label="${nm}" title="${nm}">${ic(i, 16)}</button>`).join('')}</div>
          ${canR ? `<button class="a-btn sm" data-review>${ic('full', 15)}Review full screen</button>` : ''}</div></div>`;
      const body = !L.length ? ADM.empty(F.status === 'Pending' && !cnt('Pending') && !n ? 'All caught up — nothing is waiting for review.' : 'Nothing matches these filters.')
        : S.view === 'grid' ? `<div class="a-tiles">${L.map(tile).join('')}</div>`
        : `<div class="a-table-wrap"><table class="a-table compact a-rvlist"><thead><tr><th class="a-cb"></th><th>${anon ? 'Entry' : 'Item'}</th><th>${anon ? 'Category' : 'Submitted by'}</th><th>Date</th><th>Source</th><th>Status</th></tr></thead><tbody>${L.map(row).join('')}</tbody></table></div>`;
      el.innerHTML = `<div class="a-ws${opts.embed ? ' embed' : ''}${S.fpc ? ' fpc' : ''}${S.sheet ? ' sheet' : ''}">${status}<div class="a-ws-main">${panel(ctx)}<section class="a-ws-gal" aria-label="${comp ? 'Entries' : 'Photographs'}">${act}${chipRow()}<div class="a-ws-scroll">${body}</div></section></div></div>`;
      const sc1 = el.querySelector('.a-ws-scroll'); if (sc1) sc1.scrollTop = y; const fb1 = el.querySelector('.a-fp-b'); if (fb1) fb1.scrollTop = fy;
      if (fq) { const t = el.querySelector(`[data-fq="${fq}"]`); if (t) { t.focus({ preventScroll: true }); t.setSelectionRange(t.value.length, t.value.length); } }
    };

    /* ---- single + bulk decisions share one path; anything not done is reported ---- */
    const decide = async (keys, st, bulk) => {
      const xs = keys.map(get).filter(Boolean), ok = xs.filter(x => canRev(x.r) && x.i.status !== st && !(st === 'Rejected' && protectedItem(x.r, x.i))), skipped = xs.length - ok.length;
      if (!ok.length) { ADM.toast(skipped ? `Nothing changed — already ${st.toLowerCase()}, protected (published or a confirmed winner), or outside your permissions.` : 'Nothing selected.', 'warn'); return false; }
      let reason = '';
      if (st === 'Rejected') { reason = await ADM.confirm(`Reject ${ok.length} ${noun(ok.length)}?`, `<label class="a-field">Reason <small>Optional — recorded in the history</small><select data-val>${['', ...(comp ? REASONS_C : REASONS)].map(x => `<option>${x}</option>`).join('')}</select></label>`, 'Reject', 'danger'); if (reason === false) return false; }
      else if (bulk && !(await ADM.confirm(`Approve ${ok.length} ${noun(ok.length)}?`, `<p>${ok.length} selected ${noun(ok.length)} only — nothing outside your selection changes. Approved ${noun(2)} stay private until selected for the gallery and published.</p>`, 'Approve'))) return false;
      let partial = 0; ok.forEach(({ r, i, k }) => { if (st === 'Approved') { const v = ADM.recordApproval(r, i); if (!v.done) { partial++; S.stay.add(k); ADM.audit(r, i, `Approval recorded (${v.got} of ${v.need})`, i.status, i.status); return; } } else delete i.av; const from = i.status; i.status = st; if (st !== 'Approved') i.published = false; if (st === 'Rejected') i.reason = reason || ''; else delete i.reason; S.stay.add(k); ADM.audit(r, i, st === 'Approved' ? 'Approved' : 'Rejected', from, st, reason); });
      keys.forEach(k => sel.delete(k)); ADM.refreshBadges(); opts.onChange && opts.onChange();
      ADM.toast(`${ok.length - partial} ${noun(ok.length - partial)} ${st.toLowerCase()}.${partial ? ` Your approval was recorded for ${partial} more — they need approval from another reviewer.` : ''}${skipped ? ` ${skipped} skipped (already ${st.toLowerCase()}, protected or not permitted).` : ''}`, skipped ? 'warn' : 'ok'); return true;
    };
    const pick = (keys, on) => { const xs = keys.map(get).filter(Boolean), ok = xs.filter(x => x.i.status === 'Approved' && !!x.i.published !== on && canPick), skipped = xs.length - ok.length;
      ok.forEach(({ r, i, k }) => { i.published = on; S.stay.add(k); if (r.pub === 'Published') r.draft = true; ADM.audit(r, i, on ? 'Selected for the gallery' : 'Removed from the gallery', !on, on); });
      keys.forEach(k => sel.delete(k)); ADM.refreshBadges(); opts.onChange && opts.onChange();
      ADM.toast(ok.length ? `${ok.length} ${on ? 'selected for' : 'removed from'} the gallery.${ok.some(x => x.r.pub === 'Published') ? ' Publish changes to update the public page.' : ''}${skipped ? ` ${skipped} skipped — only approved items can be selected.` : ''}` : 'Only approved items can be selected for the gallery.', ok.length && !skipped ? 'ok' : 'warn'); };

    /* ---- full-screen review (shared PhotoReviewer) ---- */
    const start = (k0, pendingOnly) => {
      const L = pendingOnly ? all().filter(x => x.i.status === 'Pending' && pass(x, true)).sort(SORT[F.sort] || SORT.new) : list();
      if (!L.length) { ADM.toast(pendingOnly ? 'Nothing is pending review.' : 'Nothing to review with these filters.', 'warn'); return; }
      const keys = L.map(x => x.k); let index = k0 ? keys.indexOf(k0) : -1;
      if (index < 0 && pendingOnly) { const last = LS.get(posKey(scope)); index = Math.max(0, keys.indexOf(last)); }
      const scopeAll = () => all().filter(x => pass(x, true));
      const panel = (k, pe) => { const x = get(k); if (!x) return; const { r, i } = x, [sl, sc] = stOf(i);
        pe.innerHTML = `<div class="a-fs-info"><span class="a-stt s-${sc}"><i></i>${sl}</span>
          <dl>${anon ? `<dt>Entry</dt><dd>${ADM.ref(i)}</dd>` : ''}<dt>${TYPE_N[typeOf(r)]}</dt><dd>${esc(r.name)}</dd>${i.cat ? `<dt>Category</dt><dd>${esc(ADM.catName(r, i.cat))}</dd>` : ''}
            ${anon ? '' : `<dt>Submitted by</dt><dd>${esc(i.by)}</dd>${i.branch ? `<dt>Branch</dt><dd>${esc(i.branch)}<small>${esc(groupOf(i.branch))}</small></dd>` : ''}${i.dept ? `<dt>Department</dt><dd>${esc(i.dept)}</dd>` : ''}`}
            <dt>Submitted</dt><dd>${fmt(i.date)}</dd>${anon ? '' : `<dt>Source</dt><dd>${esc(i.source || 'Online submission')}${i.uploadedBy ? `<small>Uploaded by ${esc(i.uploadedBy)}</small>` : ''}</dd>`}
            ${i.reason ? `<dt>Reason</dt><dd>${esc(i.reason)}</dd>` : ''}</dl>
          ${anon ? '' : `<label>Public description<textarea rows="2" data-desc maxlength="200"${ADM.can('edit') ? '' : ' disabled'}>${esc(i.desc || '')}</textarea></label>`}
          <details class="a-fs-hist"><summary>History (${(i.history || []).length})</summary>${(i.history || []).map(h => `<p><b>${esc(h.action)}</b> · ${esc(h.who)}<small>${when(h.at)}${h.note ? ' — ' + esc(h.note) : ''}</small></p>`).join('') || `<p><small>Submitted ${fmt(i.date)}</small></p>`}</details></div>`;
        pe.onchange = e => { if ('desc' in e.target.dataset) { const from = i.desc; i.desc = e.target.value.trim(); if (r.pub === 'Published' && i.published) r.draft = true; save(r, 'Edited a public description', i, from, i.desc); ADM.toast('Description saved.'); } }; };
      const snap = i => JSON.stringify({ status: i.status, published: !!i.published, reason: i.reason, av: i.av });
      const restore = (r, i, s, k) => () => { const p = JSON.parse(s), from = i.status; Object.assign(i, p); if (!p.reason) delete i.reason; S.stay.add(k); save(r, 'Undid a decision', i, from, p.status); };
      ADM.viewer({ title: single ? recs[0].name : 'All photographs', sub: comp ? 'Entry approval' : 'Photograph approval', keys, index,
        item: k => { const x = get(k); if (!x) return null; const { r, i } = x, [sl, sc] = stOf(i);
          return { src: ADM.src(i.media), thumb: ADM.src(i.media, true), label: anon ? ADM.ref(i) : i.desc, cat: i.cat ? ADM.catName(r, i.cat) : (single ? '' : r.name), mark: 's-' + sc,
            badges: `<span class="a-stt s-${sc}"><i></i>${sl}</span>` }; },
        actions: k => { const x = get(k); if (!x || !canRev(x.r)) return [{ id: 'skip', label: 'Next', icon: 'skip', tone: 'ghost', key: 's' }]; const i = x.i;
          return [{ id: 'reject', label: 'Reject', icon: 'x', tone: 'bad', key: 'r', disabled: i.status === 'Rejected' }, { id: 'skip', label: 'Skip', icon: 'skip', tone: 'ghost', key: 's' },
            { id: 'approve', label: 'Approve', icon: 'check', tone: 'ok', key: 'a', disabled: i.status === 'Approved' },
            ...(i.status === 'Approved' && canPick ? [{ id: 'gallery', label: i.published ? 'In gallery' : 'Select for gallery', icon: 'star', tone: 'blue', key: 'g', on: i.published }] : [])]; },
        act: async (k, id, api) => { const x = get(k); if (!x) return false; const { r, i } = x, s = snap(i);
          if (id === 'skip') return { count: true };
          if (id === 'approve') { const v = ADM.recordApproval(r, i); if (!v.done) { S.stay.add(k); save(r, `Approval recorded (${v.got} of ${v.need})`, i, i.status, i.status); ADM.toast(`Approval recorded — ${v.need - v.got} more needed from other reviewers.`); return { undo: restore(r, i, s, k) }; } i.status = 'Approved'; delete i.reason; S.stay.add(k); save(r, 'Approved', i, JSON.parse(s).status, 'Approved'); return { undo: restore(r, i, s, k) }; }
          if (id === 'reject') { if (protectedItem(r, i)) { ADM.toast('This item is published or a confirmed winner — unpublish or reopen results first.', 'warn'); return false; }
            const a = await api.ask({ title: `Reject ${anon ? ADM.ref(i) : 'this ' + noun(1)}?`, options: comp ? REASONS_C : REASONS, ok: 'Reject', tone: 'bad', note: 'The reason is kept in the history.' }); if (!a) return false;
            i.status = 'Rejected'; delete i.av; i.published = false; i.reason = a.text; S.stay.add(k); save(r, 'Rejected', i, JSON.parse(s).status, 'Rejected', a.text); return { undo: restore(r, i, s, k) }; }
          if (id === 'gallery') { i.published = !i.published; if (r.pub === 'Published') r.draft = true; S.stay.add(k); save(r, i.published ? 'Selected for the gallery' : 'Removed from the gallery', i, !i.published, i.published); return { advance: false, undo: restore(r, i, s, k) }; }
          return false; },
        panel, labels: { approve: 'Approved', reject: 'Rejected', gallery: 'Gallery changes' },
        progress: () => { const A = scopeAll(); return { done: A.filter(x => x.i.status !== 'Pending').length, total: A.length, label: `${A.filter(x => x.i.status === 'Pending').length} pending` }; },
        remaining: () => scopeAll().filter(x => x.i.status === 'Pending').length,
        help: [['A', 'Approve'], ['R', 'Reject (choose a reason with 1–5)'], ['S', 'Skip — no change'], ['G', 'Select / remove from gallery (approved only)']],
        onClose: ({ key }) => { LS.set(posKey(scope), key); const sc = ADM.scroller(), y = sc.scrollTop; draw(); sc.scrollTop = y; opts.onClose && opts.onClose(); } });
    };

    if (el._dd) el.removeEventListener('ddchange', el._dd);
    el._dd = e => { const k = e.detail.key, v = e.detail.value; F[k] = v; if (k === 'type') F.rec = '';
      if (k === 'grp' && v && F.branch && groupOf(F.branch) !== v) F.branch = '';         // keep only branches inside the chosen region
      S.stay.clear(); draw(true); };
    el.addEventListener('ddchange', el._dd);
    el.oninput = e => { const t = e.target, f = t.dataset.f; if (!f) return; if (t.type === 'date' && e.type === 'input' && !t.value && F.date === '') return;
      F[f] = t.value; S.stay.clear(); draw(true); };
    const wsEl = () => el.querySelector('.a-ws');
    el.onclick = async e => { const b = e.target.closest('[data-st],[data-sel],[data-do],[data-bulk],[data-clear],[data-selall],[data-open],[data-view],[data-unf],[data-review],[data-fptoggle],[data-fpopen],[data-fpclose]'); if (!b || b.disabled) return; const d = b.dataset;
      if ('fptoggle' in d) { S.fpc = !S.fpc; LS.set('slic.admin.fpCollapsed', S.fpc ? '1' : '0'); wsEl().classList.toggle('fpc', S.fpc); return; }
      if ('fpopen' in d) { S.sheet = true; wsEl().classList.add('sheet'); return; }
      if ('fpclose' in d) { S.sheet = false; wsEl().classList.remove('sheet'); return; }
      let top = false;
      if (d.st) { F.status = d.st; sel.clear(); S.stay.clear(); top = true; }
      else if (d.view) { S.view = d.view; LS.set('slic.admin.reviewView', S.view); }
      else if (d.sel) { b.checked ? sel.add(d.sel) : sel.delete(d.sel); }
      else if ('selall' in d) list().forEach(x => sel.add(x.k));
      else if (d.unf) { F[d.unf] = ''; S.stay.clear(); top = true; }
      else if ('clear' in d) { FKEYS.forEach(k => { F[k] = ''; }); S.stay.clear(); top = true; }        // the status tab and sort order are kept
      else if (d.open) return start(d.open);
      else if ('review' in d) return start(null);
      else if (d.do === 'pick') { const x = get(d.k); pick([d.k], !x.i.published); }
      else if (d.do) await decide([d.k], d.do);
      else if (d.bulk === 'none') sel.clear();
      else if (d.bulk === 'Approved' || d.bulk === 'Rejected') await decide([...sel], d.bulk, true);
      else if (d.bulk) { if (!(await ADM.confirm(`${d.bulk === 'pick' ? 'Select' : 'Remove'} ${sel.size} ${noun(sel.size)} ${d.bulk === 'pick' ? 'for' : 'from'} the gallery?`, '<p>Only the selected items change. Nothing is published until the gallery is published.</p>', 'Continue'))) return; pick([...sel], d.bulk === 'pick'); }
      draw(top); };
    draw();
    return { start, pending: () => all().filter(x => x.i.status === 'Pending').length, resumable: () => !!LS.get(posKey(scope)) };
  };

  /* =========================== APPROVAL PAGES ===========================
     #/approvals/events (Show: pending / all / completed) · #/approvals/competitions (Open / Internal switch)
     Shared parts: page header, filter toolbar (ADM.dd dropdowns + chips), card grid, card stats, progress bar. */
  const sec = (h, p = 1) => h.replace('<div class="a-dd', `<div data-sec="${p}" class="a-dd`);   // secondary filter: may move into More filters when the toolbar is narrow
  const evStats = r => { const c = ADM.counts(r), done = c.Approved + c.Rejected; return { ...c, done, pct: c.total ? Math.round(done / c.total * 100) : null }; };
  /* one progress component everywhere; pct null = no meaningful percentage (shows the label only) */
  const progress = (pct, label, tone = '') => `<div class="a-ac-prog">${pct == null ? '' : `<span class="a-pbar ${tone}" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(label)}"><i style="width:${pct}%"></i></span>`}<small>${esc(label)}</small></div>`;
  const stats = list => `<dl class="a-ac-stats">${list.map(([n, v, t]) => `<div class="${t || ''}"><dd>${v}</dd><dt>${n}</dt></div>`).join('')}</dl>`;
  const cardTop = (r, meta) => `<div class="a-ac-top"><span class="a-ac-img">${r.cover ? `<img src="${ADM.src(r.cover, true)}" alt="" loading="lazy">` : ic('image', 20)}</span>
    <div class="a-ac-t"><h3 title="${esc(r.name)}">${esc(r.name)}</h3>${meta.map(m => `<small>${m}</small>`).join('')}</div></div>`;
  const PST = {};                                                    // filters per page — kept while moving around the admin
  const REVIEW = [['attention', 'Needs attention'], ['pending', 'Pending approval'], ['judging', 'Judging in progress'], ['final', 'Ready for final selection'], ['confirmed', 'Results confirmed'], ['published', 'Published']];
  const STAGE = [['approve', 'Entry approval'], ['round', 'Selection rounds'], ['score', 'Judging'], ['winners', 'Final winners'], ['publish', 'Preview & publish']];
  const reviewOf = (r, k) => { const cur = ADM.J.current(r).kind;
    return { attention: ADM.J.attention(r), pending: ADM.counts(r).Pending > 0, judging: cur === 'round' || cur === 'score', final: cur === 'winners', confirmed: ADM.J.done(r), published: r.pub === 'Published' && !r.draft }[k]; };

  ADM.pages.approvals = (p, q) => {
    if (q.rec) { const [k, id] = q.rec.split(/:(.+)/); location.replace(k === 'event' ? `#/approvals/event/${encodeURIComponent(id)}` : `#/approvals/competition/${encodeURIComponent(id)}`); return; }
    if (p[0] === 'event' && p[1]) return eventWorkspace(p[1], q);
    if (p[0] === 'competition' && p[1]) return ADM.compPage(p[1], p[2], q);
    if (p[0] === 'all') return allPhotos(q);
    if (!['events', 'competitions'].includes(p[0])) { location.replace('#/approvals/events'); return; }
    const comp = p[0] === 'competitions', key = p[0], title = comp ? 'Competition Approvals' : 'Event Approvals';
    const S = PST[key] || (PST[key] = { t: '', sub: '', rev: '', stage: '', view: 'pending', ct: 'open', sort: comp ? 'attention' : 'pending' });
    const LEG = { pending: 'pending', all: 'all', completed: 'done', open: 'open', internal: 'internal' };       // older links: #/approvals/events/pending …
    if (p[1] && LEG[p[1]]) { S[comp ? 'ct' : 'view'] = LEG[p[1]]; history.replaceState(null, '', '#/approvals/' + key); }
    if (['open', 'internal'].includes(q.ct)) S.ct = q.ct; if (['pending', 'all', 'done'].includes(q.view)) S.view = q.view;
    const pool = ADM.store.all(comp ? 'competition' : 'event').filter(r => !r.archived && ADM.can(comp ? 'judge' : 'review'));
    const pc = t => pool.filter(r => r.ctype === t).reduce((n, r) => n + ADM.counts(r).Pending, 0);
    let recs, view; const scope = () => { view = comp ? S.ct : S.view; recs = comp ? pool.filter(r => r.ctype === S.ct) : pool; }; scope();
    const c = ADM.shell('approvals', [], `${ADM.head(title, '', `
        ${!comp && ADM.can('review') ? `<a class="a-btn ghost" href="#/approvals/all">${ic('photos', 16)}All photographs</a>` : ''}${ADM.can('upload') ? `<a class="a-btn ghost" href="#/upload">${ic('upload', 16)}Upload media</a>` : ''}`, '', '<span id="apN"></span>')}
      <div id="apTool"></div><div id="apBody"></div>`);
    if (!recs.length && !ADM.can(comp ? 'judge' : 'review')) { c.querySelector('#apBody').innerHTML = ADM.empty('Your role does not include reviewing these submissions.'); return; }
    const SORTS = comp ? [['attention', 'Attention first'], ['new', 'Newest first'], ['old', 'Oldest first'], ['name', 'Name A–Z']] : [['pending', 'Most pending first'], ['new', 'Newest first'], ['old', 'Oldest first'], ['name', 'Name A–Z']];
    const LBL = { sub: v => 'Submissions ' + v.toLowerCase(), rev: v => (REVIEW.find(x => x[0] === v) || [])[1], stage: v => (STAGE.find(x => x[0] === v) || [])[1] };
    const pass = r => { const s = evStats(r);
      if (!comp && view === 'pending' && !s.Pending) return false; if (!comp && view === 'done' && (s.Pending || !s.total)) return false;
      return (!S.t || r.name.toLowerCase().includes(S.t.toLowerCase())) && (!S.sub || ADM.subStatus(r) === S.sub)
        && (!S.rev || reviewOf(r, S.rev)) && (!S.stage || ADM.J.current(r).kind === S.stage); };
    const SORT = { pending: (a, b) => ADM.counts(b).Pending - ADM.counts(a).Pending || (b.date || '').localeCompare(a.date || ''), attention: (a, b) => !!ADM.J.attention(b) - !!ADM.J.attention(a) || (b.date || '').localeCompare(a.date || ''),
      new: (a, b) => (b.date || '').localeCompare(a.date || ''), old: (a, b) => (a.date || '').localeCompare(b.date || ''), name: (a, b) => a.name.localeCompare(b.name) };
    const tool = () => { const active = ['sub', 'rev', 'stage'].filter(k => S[k]), n = active.length;
      return `<div class="a-xbar">${comp ? `<div class="a-xbar-l a-seg a-ctseg" role="tablist" aria-label="Competition type">${[['open', 'Open Competitions', 'user'], ['internal', 'Internal Competitions', 'homepage']].map(([k, t, ico]) => `<button role="tab" aria-selected="${S.ct === k}" class="${S.ct === k ? 'on' : ''}" data-ct="${k}">${ic(ico, 15)}${t}${pc(k) ? `<em class="a-badge" title="${pc(k)} pending">${pc(k)}</em>` : ''}</button>`).join('')}</div>`
          : `<div class="a-xbar-l a-stabs" role="tablist" aria-label="Show">${[['pending', 'Pending approvals', 'clock', 'pend', r => evStats(r).Pending > 0], ['done', 'Completed reviews', 'check', 'ok', r => { const x = evStats(r); return !x.Pending && x.total > 0; }], ['all', 'All events', 'events', 'all', () => 1]].map(([k, n, i, tone, f]) => `<button role="tab" aria-selected="${S.view === k}" class="a-stab s-${tone}${S.view === k ? ' on' : ''}" data-av="${k}">${ic(i, 15)}<span>${n}</span><em>${pool.filter(f).length}</em></button>`).join('')}</div>`}
        <div class="a-tbar" id="fbar"><label class="a-search">${ic('search', 16)}<input data-at value="${esc(S.t)}" placeholder="Search ${comp ? 'competitions' : 'events'}" aria-label="Search"></label>
        <button class="a-btn ghost a-fbtn" data-fopen>${ic('filter', 16)}Filters${n ? ` <em class="a-badge">${n}</em>` : ''}</button>
        <div class="a-fsel"><div class="a-fsel-h"><b>Filters</b><button class="a-link" data-fclose>Done</button></div>
          ${comp ? sec(ADM.dd('rev', 'check', 'All statuses', REVIEW, S.rev)) + sec(ADM.dd('stage', 'award', 'All stages', STAGE, S.stage)) : ''}
          ${comp ? '' : sec(ADM.dd('sub', 'upload', 'All submissions', [['Open', 'Open'], ['Closed', 'Closed'], ['Upcoming', 'Upcoming']], S.sub))}
          ${sec(ADM.dd('sort', 'down', 'Sort', SORTS, S.sort, true), 0)}</div></div></div>
        <div class="a-tmeta"><span id="apCount"></span>${n || S.t ? `<span class="a-chips2">${active.map(k => `<button class="a-chip2" data-unf="${k}" aria-label="Remove filter ${esc(LBL[k](S[k]))}">${esc(LBL[k](S[k]))}${ic('x', 13)}</button>`).join('')}<button class="a-link" data-clear>Clear all</button></span>` : ''}</div>`; };
    const draw = (toolToo = true) => { scope(); if (toolToo) c.querySelector('#apTool').innerHTML = tool();
      const L = recs.filter(pass).sort(SORT[S.sort] || SORT.new), noun = comp ? 'competition' : 'event';
      const pend = recs.reduce((n, r) => n + ADM.counts(r).Pending, 0); c.querySelector('#apN').innerHTML = pend ? ADM.chip(`${pend} ${comp ? (pend === 1 ? 'entry' : 'entries') : (pend === 1 ? 'photograph' : 'photographs')} pending`, 'pend') : ADM.chip('Nothing pending', 'ok');
      c.querySelector('#apCount').textContent = L.length === recs.length ? `${L.length} ${noun}${L.length === 1 ? '' : 's'}` : `Showing ${L.length} of ${recs.length} ${noun}s`;
      c.querySelector('#apBody').innerHTML = `<div class="a-acgrid">${L.map(comp ? compCard : eventCard).join('')}</div>${L.length ? '' : ADM.empty(view === 'pending' ? 'All caught up — no event has photographs waiting for review.' : 'Nothing matches these filters.')}`; };
    c.addEventListener('ddchange', e => { S[e.detail.key] = e.detail.value; draw(); });
    c.addEventListener('input', e => { if ('at' in e.target.dataset) { S.t = e.target.value; draw(false); } });
    c.addEventListener('click', e => { const b = e.target.closest('[data-unf],[data-clear],[data-fopen],[data-fclose],[data-ct],[data-av]'); if (!b) return;
      if (b.dataset.av) { S.view = b.dataset.av; return draw(); }
      if (b.dataset.ct) { S.ct = b.dataset.ct; history.replaceState(null, '', '#/approvals/competitions?ct=' + S.ct); return draw(); }
      if ('fopen' in b.dataset) return c.querySelector('#fbar').classList.add('open'); if ('fclose' in b.dataset) return c.querySelector('#fbar').classList.remove('open');
      if (b.dataset.unf) S[b.dataset.unf] = ''; else Object.assign(S, { t: '', sub: '', rev: '', stage: '' }); draw(); });
    draw();
  };
  function eventCard(r) { const s = evStats(r), st = ADM.subStatus(r), resume = (() => { try { return !!localStorage.getItem(posKey('event:' + r.id)); } catch (e) { return false; } })();
    return `<article class="a-ac${s.Pending ? ' need' : ''}">${cardTop(r, [fmt(r.date), `${st === 'Closed' ? 'Closed' : st === 'Upcoming' ? 'Opens' : 'Closes'} ${fmt(st === 'Upcoming' ? r.sub.open : r.sub.close)}`])}
      ${stats([['Total', s.total], ['Pending', s.Pending, 'pend'], ['Approved', s.Approved, 'ok'], ['Rejected', s.Rejected, 'bad']])}
      ${progress(s.pct, s.total ? `${s.done} of ${s.total} reviewed · ${s.pct}%` : 'No photographs submitted yet', s.Pending ? '' : 'done')}
      <div class="a-ac-foot">${s.Pending ? `<span class="a-need-t">${ic('clock', 14)}Needs review</span>` : `<span class="a-ok-t">${ic('check', 14)}${s.total ? 'Review complete' : 'Nothing to review'}</span>`}
        <a class="a-btn sm${s.Pending ? '' : ' ghost'}" href="#/approvals/event/${encodeURIComponent(r.id)}">${s.Pending ? (resume ? 'Continue review' : 'Review photos') : 'View photos'}</a></div></article>`; }
  const ACTION = { approve: 'Review entries', round: 'Continue selection', score: 'Continue judging', winners: 'Select winners', publish: 'Preview & publish' };
  function compCard(r) { const J = ADM.J, c = ADM.counts(r), cur = J.current(r), pr = J.progress(r), conf = J.done(r), pub = r.pub === 'Published' && !r.draft;
    const fourth = J.stages(r).some(s => s.kind === 'round') ? ['Shortlisted', J.shortlisted(r), 'sl'] : J.stages(r).some(s => s.kind === 'score') ? ['Judged', J.eligible(r, 'score').filter(i => J.agg(r, i).complete).length, 'sl'] : ['Winners', r.winners.length, 'gold'];
    const action = cur.kind === 'publish' && pub ? 'Manage competition' : ACTION[cur.kind];
    const result = conf ? (c.Pending ? `Results confirmed for earlier entries · ${c.Pending} new ${c.Pending === 1 ? 'entry' : 'entries'} pending` : `Results confirmed · ${r.winners.length} winner${r.winners.length === 1 ? '' : 's'}`) : r.winners.length ? `${r.winners.length} winner${r.winners.length === 1 ? '' : 's'} in draft` : 'Winners not selected';
    return `<article class="a-ac${J.attention(r) ? ' need' : ''}">${cardTop(r, [fmt(r.date), esc(J.methodName(r))])}
      ${stats([['Entries', c.total], ['Pending', c.Pending, 'pend'], ['Approved', c.Approved, 'ok'], fourth])}
      <div class="a-ac-stage"><span class="a-stage-t">${ic('next', 13)}${esc(cur.full || cur.name)}</span>${progress(pr.pct, pr.label, pr.pct === 100 ? 'done' : '')}</div>
      <div class="a-ac-foot"><span class="${conf ? 'a-gold-t' : 'a-mut-t'}">${ic('award', 14)}${esc(result)}${pub ? ' · Published' : ''}</span>
        <a class="a-btn sm${J.attention(r) ? '' : ' ghost'}" href="#/approvals/competition/${encodeURIComponent(r.id)}/${cur.id}">${action}</a></div></article>`; }

  /* ---------- AdminDropdown: shared filter dropdown (one open at a time, outside click / Esc closes, keyboard, checkmarks,
     internal scrolling, flips upwards near the bottom of the viewport). Emits a bubbling `ddchange` { key, value }. ---------- */
  ADM.dd = (key, icon, allLabel, opts, value, noAll, on) => { const O = noAll ? opts : [['', allLabel], ...opts], cur = (O.find(o => String(o[0]) === String(value ?? '')) || O[0] || ['', allLabel])[1];
    return `<div class="a-dd${(value && !noAll) || on ? ' on' : ''}" data-dd="${key}"><button type="button" class="a-dd-b" aria-haspopup="listbox" aria-expanded="false" title="${esc(allLabel)}">${ic(icon, 15)}<span>${esc(cur)}</span>${ic('down', 14)}</button>
      ${(() => { const ul = `<ul class="a-dd-l" role="listbox" aria-label="${esc(allLabel)}"${O.length > 8 ? '' : ' hidden'}>${O.map(([v, t]) => `<li role="option" tabindex="-1" data-v="${esc(v)}" aria-selected="${String(v) === String(value ?? '')}">${ic('check', 14)}<span>${esc(t)}</span></li>`).join('')}</ul>`;
        return O.length > 8 ? `<div class="a-dd-l a-dd-s" hidden><label class="a-dd-find">${ic('search', 14)}<input type="search" placeholder="Search" aria-label="Search ${esc(allLabel)}"></label>${ul.replace('class="a-dd-l"', 'class="a-dd-ul"')}</div>` : ul; })()}</div>`; };
  const ddClose = (except) => document.querySelectorAll('.a-dd.open').forEach(d => { if (except && (d === except || d.contains(except))) return; d.classList.remove('open', 'up'); d.querySelector('.a-dd-l').hidden = true; d.querySelector('.a-dd-b').setAttribute('aria-expanded', 'false'); });
  const ddOpen = d => { ddClose(d); const l = d.querySelector('.a-dd-l'); d.classList.add('open'); l.hidden = false; d.querySelector('.a-dd-b').setAttribute('aria-expanded', 'true');
    const b = l.getBoundingClientRect(); if (b.bottom > innerHeight - 8 && d.getBoundingClientRect().top > b.height + 16) d.classList.add('up');
    if (b.right > innerWidth - 8) l.style.right = '0'; const fi = l.querySelector('.a-dd-find input'); if (fi) { fi.value = ''; l.querySelectorAll('li').forEach(x => { x.hidden = false; }); }
    const sl = l.querySelector('[aria-selected="true"]'); if (sl) sl.scrollIntoView({ block: 'nearest' }); const ff = fi || sl || l.querySelector('li,button,input'); ff && ff.focus({ preventScroll: true }); };
  const ddPick = li => { const d = li.closest('.a-dd'); ddClose(); d.querySelector('.a-dd-b').focus(); d.dispatchEvent(new CustomEvent('ddchange', { bubbles: true, detail: { key: d.dataset.dd, value: li.dataset.v } })); };
  document.addEventListener('click', e => { const b = e.target.closest('.a-dd-b'), li = e.target.closest('.a-dd-l li');
    if (li) return ddPick(li); if (b) { const d = b.closest('.a-dd'); d.classList.contains('open') ? ddClose(d.parentNode.closest('.a-dd.open')) : ddOpen(d); return; } if (e.target.closest('.a-more-p,.a-dd-find')) return; ddClose(); });
  document.addEventListener('input', e => { const f = e.target.closest && e.target.closest('.a-dd-find'); if (!f) return; e.stopPropagation(); const q = e.target.value.trim().toLowerCase();
    f.parentNode.querySelectorAll('li').forEach(li => { li.hidden = !!q && !li.textContent.toLowerCase().includes(q); }); }, true);
  document.addEventListener('keydown', e => { const d = e.target.closest && e.target.closest('.a-dd'); if (!d) return;
    if (e.target.matches('.a-dd-b') && ['ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); ddOpen(d); return; }
    if (e.target.closest('.a-dd-find')) { if (e.key === 'ArrowDown') { e.preventDefault(); const f = d.querySelector('li:not([hidden])'); f && f.focus(); } else if (e.key === 'Escape') { e.stopPropagation(); ddClose(); d.querySelector('.a-dd-b').focus(); } else if (e.key === 'Enter') { e.preventDefault(); const f = d.querySelector('li:not([hidden])'); f && ddPick(f); } return; }
    if (!e.target.matches('li')) return; const L = [...d.querySelectorAll('li:not([hidden])')], i = L.indexOf(e.target);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); (L[i + (e.key === 'ArrowDown' ? 1 : -1)] || e.target).focus(); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); L[e.key === 'Home' ? 0 : L.length - 1].focus(); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ddPick(e.target); }
    else if (e.key === 'Escape' || e.key === 'Tab') { e.stopPropagation(); ddClose(); d.querySelector('.a-dd-b').focus(); } }, true);
  addEventListener('hashchange', () => ddClose());

  function eventWorkspace(id, q) {
    const r = ADM.store.get('event', id);
    if (!r) { ADM.shell('approvals', [], ADM.head('Not found', '', '', '#/approvals/events') + ADM.empty('This event could not be found.')); return; }
    const c = ADM.shell('approvals', [], `<div class="a-aphead" id="apHead"></div><div id="apGrid"></div>`);
    let api;
    const head = () => { const s = evStats(r), resume = api && api.resumable() && s.Pending;
      c.querySelector('#apHead').innerHTML = `<a class="a-iback" href="#/approvals/events" aria-label="Back to Event Approvals" title="Back">${ic('back', 18)}</a>
        <div class="a-aph-t"><h1>${esc(r.name)}</h1><span class="a-aph-m"><span>${s.total} photographs</span><span class="pend">${s.Pending} pending</span><span class="a-aph-p">${progress(s.pct, s.total ? s.pct + '% reviewed' : 'No photographs yet', s.Pending ? '' : 'done')}</span></span></div>
        <div class="a-actions"><a class="a-btn ghost sm" href="${ADM.href(r)}">${ic('events', 15)}Event workspace</a>${s.Pending && ADM.can('review') ? `<button class="a-btn" data-start>${ic('full', 16)}${resume ? 'Continue review' : 'Start review'}</button>` : ''}</div>`; };
    api = ADM.review(c.querySelector('#apGrid'), [r], q, { single: true, onChange: head, onClose: head });
    head();
    c.querySelector('#apHead').addEventListener('click', e => { if (e.target.closest('[data-start]')) api.start(null, true); });
  }
  function allPhotos(q) {
    const recs = ADM.store.all().filter(r => !r.archived && canRev(r));
    const c = ADM.shell('approvals', [], `${ADM.head('All photographs', '', '', '#/approvals')}<div id="aRv"></div>`);
    if (!recs.length) { c.querySelector('#aRv').innerHTML = ADM.empty('Your role does not include reviewing submissions.'); return; }
    ADM.review(c.querySelector('#aRv'), recs, q, { scope: 'all' });
  }
})();
