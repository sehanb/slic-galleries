/* SLIC General — Gallery Administration · MediaUploader (Upload Media workspace)
   Administrative uploads to any event / open competition / internal competition the user may manage (#/upload, or
   #/upload?to=<kind>:<id> from a workspace, which preselects the destination).
     header        · Upload Media + the chosen destination
     .a-upw        · left: Upload Destination · Submission Information · Categories & Limits (scrolls on its own)
                     right: Photographs — drop zone, then a compact toolbar + thumbnail grid (scrolls on its own)
     .a-u-bar      · selection summary, what is still missing, Clear / Upload n Photos (always visible)
   Files are checked against the application-level rules (ADM.UPLOAD) and turned into small previews one at a time.
   Photo enhancement (js/photo-editor.js): Auto Enhance when the destination allows it, bulk toolbar, per-photograph editor;
   each accepted file is produced locally (PE.exportFile) just before it is uploaded.
   Shared details apply to the whole batch; any photograph can override its caption, description, category and
   attribution. Limits use ADM.uploadCheck (same rule as the participant page) and are re-checked per file at upload.
   Uploads are recorded as "Administrative upload" by the signed-in administrator, wait in Approvals unless an authorised
   reviewer explicitly approves them on upload, and are never published automatically.
   PROTOTYPE: "uploading" stores the preview in this browser via ADM.store — replace sendOne() with the media API, which
   must confirm each file before it is shown as done. */
(function () {
  const { esc, ic, fmt } = ADM;
  const TYPES = [['event', 'Event', 'events'], ['open', 'Open competition', 'competitions'], ['internal', 'Internal competition', 'user']];
  const UP = ADM.UPLOAD, OK_TYPES = UP.types, MAX_MB = UP.maxMB, MIN_PX = UP.minPx;          // application-level rules (admin-config.js)
  const typeOf = r => r.kind === 'event' ? 'event' : r.ctype;
  const size = b => b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.round(b / 1e3) + ' KB';
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const ST_CLS = { Open: 'open', Upcoming: 'soon', Closed: 'closed' };
  const stChip = st => `<span class="a-u-st s-${ST_CLS[st] || 'closed'}">${st === 'Open' ? 'Submissions open' : st === 'Upcoming' ? 'Opens soon' : 'Submissions closed'}</span>`;
  const STATE = { reading: ['Preparing', 'mute'], ready: ['Ready', 'ok'], invalid: ['Invalid file', 'bad'], sending: ['Uploading', 'info'], done: ['Uploaded', 'ok'], failed: ['Failed', 'bad'], cancelled: ['Cancelled', 'mute'] };

  ADM.pages.upload = (p, q) => {
    if (!ADM.can('upload')) { ADM.shell('upload', [], ADM.head('Upload Media') + ADM.empty('Your role does not include uploading media. Please ask an Event or Competition Manager.')); return; }
    const [k0, id0] = (q.to || '').split(/:(.+)/), pre = k0 && ADM.store.get(k0, id0);
    const U = { type: pre ? typeOf(pre) : 'event', rec: pre ? pre.kind + ':' + pre.id : '', files: [], approve: false, override: false, running: false, cancel: false, pick: false, last: null,
      shared: { emp: '', other: '', by: '', pid: '', grp: '', branch: '', dept: '', cat: '', desc: '', why: '' } };
    const c = ADM.shell('upload', [], `<div id="aUpH"></div><div class="a-upw" id="aUp"></div><div class="a-u-bar" id="aUpBar" role="region" aria-label="Upload actions"></div>`);
    const el = c.querySelector('#aUp'), bar = c.querySelector('#aUpBar'), hd = c.querySelector('#aUpH');

    /* ---------- data ---------- */
    const recs = () => ADM.store.all().filter(r => !r.archived && typeOf(r) === U.type)
      .sort((a, b) => ['Open', 'Upcoming', 'Closed'].indexOf(ADM.subStatus(a)) - ['Open', 'Upcoming', 'Closed'].indexOf(ADM.subStatus(b)) || String(b.date).localeCompare(String(a.date)));
    const rec = () => { const [k, id] = U.rec.split(/:(.+)/); return k ? ADM.store.get(k, id) : null; };
    const master = SLIC.DATA.branchMaster.filter(b => b.isActive !== false);
    const G = SLIC.branchGroups();                                // official regions once data/GALLERY_REGION_BRANCH.json has them — never provinces here
    const regions = G.kind === 'region' ? G.groups : null;
    const branchOpts = grp => { const g = regions && grp && regions.find(x => x.name === grp), names = g ? g.branches.map(b => b[0]) : master.map(b => b.branchName); return [...new Set(names)].sort().map(n => [n, n]); };
    const deptOpts = SLIC.DATA.departments.map(d => [d.name, d.name]);
    const empOpts = ADM.EMPLOYEES.map(e => [e.id, e.name + (e.branch ? ' · ' + e.branch : '')]).concat([['__other', 'Someone not in the directory…']]);
    const ready = () => U.files.filter(f => f.state === 'ready');
    const cats = r => r ? ADM.activeCats(ADM.ensurePart(r)) : [];
    const catName = (r, id) => (cats(r).find(x => x.id === id) || {}).name || '';
    const canOverride = () => ADM.user.roles.includes('admin');
    const canApprove = r => ADM.can(r && r.kind === 'competition' ? 'judge' : 'review');
    const noun = (n, cap) => { const w = U.type === 'event' ? 'photograph' : 'entry', s = n === 1 ? w : w === 'entry' ? 'entries' : w + 's'; return cap ? s[0].toUpperCase() + s.slice(1) : s; };

    /* attributed submitter (separate from the administrator who uploads): a photograph's own value wins over the batch */
    const pidOf = v => (v || '').trim().toLowerCase().replace(/\s+/g, '');
    const eff = (f, k) => (f && f.meta[k]) || U.shared[k];
    const who = f => { const emp = eff(f, 'emp'), e = emp && emp !== '__other' ? ADM.EMPLOYEES.find(x => x.id === emp) : null, open = U.type === 'open';
      const branch = open ? '' : eff(f, 'branch'), b = master.find(x => x.branchName === branch);
      const me = ADM.EMPLOYEES.find(x => x.name === ADM.user.name), named = e ? e.name : emp === '__other' ? eff(f, 'other') : '';
      return { by: open ? eff(f, 'by') : named || ADM.user.name, empId: e ? e.id : named ? '' : me ? me.id : '', branch, branchId: b ? b.branchId : '',
        region: b ? (regions ? (regions.find(g => g.branches.some(x => x[0] === branch)) || {}).name || '' : b.province || '') : '', dept: open ? '' : eff(f, 'dept'), pid: open && eff(f, 'pid') ? 'p:' + pidOf(eff(f, 'pid')) : '' }; };
    const own = f => ['title', 'desc', 'cat', 'emp', 'other', 'by', 'pid', 'branch', 'dept'].some(k => f.meta[k]);
    /* which attribution field carries the upload limit (the record's limit scope) and which fields are required */
    const limited = r => r.uploads.mode === 'category' || +r.part.max > 0;
    const unitField = r => U.type === 'open' ? 'by' : ({ employee: 'emp', branch: 'branch', department: 'dept' })[ADM.ensurePart(r).uploads.scope] || 'emp';
    /* only the field the configured limit counts against is required; employee attribution is asked for only under an employee-level limit
       (otherwise the signed-in administrator is recorded) */
    const need = (r, k) => { if (!r) return false; if (U.type === 'open') return k === 'by' || (k === 'pid' && limited(r));
      return unitField(r) === k && limited(r); };
    const askEmp = r => !!r && U.type !== 'open' && unitField(r) === 'emp' && limited(r);
    const unitName = (r, w) => ({ by: w.by, emp: w.by, branch: w.branch && !/branch$/i.test(w.branch) ? w.branch + ' Branch' : w.branch, dept: w.dept })[unitField(r)] || '';

    /* allowance per (submitter, category) group of the selected photographs */
    const groups = r => { const m = new Map(); ready().forEach(f => { const w = who(f), cat = eff(f, 'cat'), u = ADM.unitKey(r, w); if (!u) return; const k = u + '|' + cat;
      if (!m.has(k)) m.set(k, { w, cat, n: 0, chk: ADM.uploadCheck(r, w, cat) }); m.get(k).n++; }); return [...m.values()]; };
    const overs = r => groups(r).filter(g => g.chk.max && g.chk.max !== Infinity && g.n > g.chk.left);
    const issues = () => { const r = rec(), S = U.shared, out = [];
      if (!r) return ['Select an event or competition to continue.'];
      if (!ready().length) out.push(U.files.length ? 'Add at least one valid photograph.' : 'Add photographs.');
      const lab = { emp: 'employee this is submitted on behalf of', by: U.type === 'open' ? 'participant name' : 'name', pid: 'participant e-mail or phone', branch: 'branch', dept: 'department' };
      ['by', 'pid', 'emp', 'branch', 'dept'].forEach(k => { if (need(r, k) && ready().some(f => !eff(f, k))) out.push(`Choose the ${lab[k]}.`); });
      if (askEmp(r) && S.emp === '__other' && !S.other.trim()) out.push('Enter the name of the person not in the directory.');
      if (r.uploads.mode === 'category' && ready().some(f => !eff(f, 'cat'))) out.push('Choose an upload category.');
      const o = overs(r);
      if (o.length && !(U.override && canOverride() && S.why.trim())) out.push(`Over the upload limit: ${o.map(g => `${unitName(r, g.w) || 'this submitter'}${g.cat ? ' · ' + catName(r, g.cat) : ''} can add ${g.chk.left}, ${g.n} selected`).join('; ')}.`);
      if (U.override && !S.why.trim()) out.push('Give a reason for overriding the upload limit.');
      return out; };

    /* ---------- header ---------- */
    const head = () => { const r = rec();
      hd.innerHTML = ADM.head('Upload Media', '', r ? `<a class="a-btn ghost sm" href="${ADM.href(r)}">${ic(r.kind === 'event' ? 'events' : 'competitions', 15)}<span class="t">Open ${r.kind === 'event' ? 'event' : 'competition'}</span></a>` : '', '',
        r ? `<span class="a-u-hd">${ADM.thumb(r.cover, 'a-u-hdth')}<b>${esc(r.name)}</b>${stChip(ADM.subStatus(r))}</span>` : ''); };

    /* ---------- left: destination ---------- */
    const destItem = (x, on) => `<li><button type="button" data-dest="${x.kind}:${esc(x.id)}"${on ? ' aria-current="true" class="on"' : ''}>${ADM.thumb(x.cover, 'a-u-cov')}
      <span class="a-u-di"><b>${esc(x.name)}</b><small>${x.kind === 'event' ? fmt(x.date) : (x.sub && x.sub.close ? 'Closes ' + fmt(x.sub.close) : fmt(x.date))}</small></span>${stChip(ADM.subStatus(x))}</button></li>`;
    const TWORD = { event: 'Event', open: 'Open Competition', internal: 'Internal Competition' };
    const destSec = r => { const t = U.type, L = recs(), word = t === 'event' ? 'event' : 'competition';
      return `<section class="a-cfs a-u-sec a-u-dest"><header><span class="a-cfs-ic">${ic('upload', 16)}</span><h3>Upload Destination</h3></header>
        <div class="a-u-types" role="radiogroup" aria-label="Destination type">${TYPES.map(([k, n, i]) => `<button type="button" role="radio" aria-checked="${t === k}" class="${t === k ? 'on' : ''}" data-type="${k}"${U.running ? ' disabled' : ''}>${ic(i, 16)}<span>${n}</span></button>`).join('')}</div>
        <div class="a-u-f"><span class="a-u-lb" id="aUpSelL">Select ${TWORD[t]} <i class="req">*</i></span>
        <div class="a-u-pick${U.pick ? ' open' : ''}">
          <button type="button" class="a-u-pickb${r ? ' set' : ''}" data-pickopen aria-haspopup="listbox" aria-expanded="${U.pick}" aria-labelledby="aUpSelL"${U.running ? ' disabled' : ''}>
            ${r ? `${ADM.thumb(r.cover, 'a-u-cov lg')}<span class="a-u-di"><b>${esc(r.name)}</b><small>${fmt(r.date)}${r.sub && r.sub.close ? ' · closes ' + fmt(r.sub.close) : ''}</small>${stChip(ADM.subStatus(r))}</span><span class="a-u-chg">${ic('edit', 13)}Change</span>`
              : `<span class="a-u-cov empty">${ic('search', 18)}</span><span class="a-u-di"><b class="plh">Search and select ${word === 'event' ? 'an event' : 'a competition'}</b><small>${L.length} available</small></span>${ic('down', 18)}`}</button>
          ${U.pick ? `<div class="a-u-popbg" data-pickclose></div><div class="a-u-pop" role="dialog" aria-label="Select ${TWORD[t]}"><div class="a-u-poph"><b>Select ${TWORD[t]}</b><button type="button" class="a-ibtn" data-pickclose aria-label="Close">${ic('x', 16)}</button></div>
            <label class="a-search">${ic('search', 15)}<input type="search" data-pq placeholder="Search ${word}s" aria-label="Search ${word}s"></label>
            <ul class="a-u-dl" role="listbox">${L.map(x => destItem(x, U.rec === x.kind + ':' + x.id)).join('') || `<li class="a-u-none">No ${word}s to upload to.</li>`}</ul><p class="a-u-none" hidden>No matches.</p></div>` : ''}
        </div></div>
        ${r && ADM.subStatus(r) === 'Closed' ? `<p class="a-u-note warn">${ic('clock', 15)}<span>Submissions closed on ${fmt(r.sub.close)}. You can still add media; it is recorded as an administrative upload after the deadline.</span></p>` : ''}</section>`; };

    /* ---------- left: submission information ---------- */
    const lbl = (text, req) => `<span class="a-u-lb">${text}${req ? ' <i class="req">*</i>' : ''}</span>`;
    const field = (text, req, inner, cls = '') => `<div class="a-u-f ${cls}">${lbl(text, req)}${inner}</div>`;
    /* before a destination is chosen the section stays readable; only its controls are disabled */
    const off = (html, on) => on ? html : html.replace(/class="a-dd-b"/g, 'class="a-dd-b" disabled').replace(/<(input|textarea) /g, '<$1 disabled ');
    const catField = r => { const C = cats(r), S = U.shared, mode = r.uploads.mode, w = who(null), unit = ADM.unitKey(r, w); if (!C.length) return '';
      return `<div class="a-u-f wide">${lbl(mode === 'category' ? 'Upload category' : 'Category', mode === 'category')}<div class="a-u-cats" role="radiogroup" aria-label="Upload category">${C.map(x => {
        const k = unit && mode === 'category' ? ADM.uploadCheck(r, w, x.id) : null;
        return `<button type="button" role="radio" aria-checked="${S.cat === x.id}" class="${S.cat === x.id ? 'on' : ''}${k && !k.left ? ' full' : ''}" data-cat="${esc(x.id)}"><b>${esc(x.name)}</b><small>${k ? `${k.used} of ${k.max} used` : mode === 'category' ? `Up to ${+x.max || 1}` : 'Optional'}</small></button>`; }).join('')}</div></div>`; };
    const infoSec = r => { const t = U.type, S = U.shared, on = !!r && !U.running;
      const unit = r ? unitField(r) : '', tag = k => r && unit === k && limited(r) ? 'On behalf of · ' : '';
      const branchF = field(tag('branch') + 'Branch', need(r, 'branch'), (regions ? ADM.dd('grp', 'filter', 'All regions', regions.map(g => [g.name, g.name]), S.grp) : '') + ADM.dd('branch', 'events', need(r, 'branch') ? 'Choose a branch' : 'Optional', branchOpts(S.grp), S.branch));
      const deptF = field(tag('dept') + 'Department', need(r, 'dept'), ADM.dd('dept', 'list', need(r, 'dept') ? 'Choose a department' : 'Optional', deptOpts, S.dept));
      const empF = askEmp(r) ? field('Submitting on behalf of · Employee', true, ADM.dd('emp', 'user', 'Choose an employee', empOpts, S.emp)
        + (S.emp === '__other' ? `<input class="a-u-in" data-sh="other" value="${esc(S.other)}" placeholder="Full name">` : ''), 'wide') : '';
      const people = t === 'open'
        ? field('Participant', true, `<input class="a-u-in" data-sh="by" value="${esc(S.by)}" placeholder="Participant’s full name" autocomplete="off">`)
          + field('Participant e-mail or phone', need(r, 'pid'), `<input class="a-u-in" data-sh="pid" value="${esc(S.pid)}" placeholder="${need(r, 'pid') ? 'Used for entry limits' : 'Optional'}" autocomplete="off" inputmode="email">`)
        : empF + (unit === 'dept' ? deptF + branchF : branchF + deptF);
      return `<section class="a-cfs t-corp a-u-sec"><header><span class="a-cfs-ic">${ic('user', 15)}</span><h3>Submission Information</h3></header>
        ${r ? '' : `<p class="a-u-note">${ic('info', 15)}<span>Select an event or competition to continue.</span></p>`}
        <div class="a-u-form">${off(people + (r ? catField(r) : '') + field('Description or caption', false, `<textarea class="a-u-in" data-sh="desc" rows="2" maxlength="200" placeholder="Optional — applies to all selected photographs">${esc(S.desc)}</textarea>`, 'wide'), on)}</div></section>`; };

    /* ---------- left: categories, limits and approval ---------- */
    const meter = (used, max) => `<span class="a-u-meter" role="img" aria-label="${used} of ${max} used"><i style="width:${Math.min(100, Math.round(used / Math.max(1, max) * 100))}%"></i></span>`;
    const limSec = r => { if (!r) return '';
      const S = U.shared, C = cats(r), mode = r.uploads.mode, w = who(null), unit = ADM.unitKey(r, w), sel = ready().filter(f => !f.meta.cat || f.meta.cat === S.cat).length;
      let allow;
      if (mode === 'category' && !S.cat) allow = `<p class="a-u-note">${ic('info', 15)}<span>Choose a category to see the remaining allowance.</span></p>`;
      else if (!unit) allow = `<p class="a-u-note">${ic('info', 15)}<span>${limited(r) ? `Choose the ${U.type === 'open' ? 'participant' : ({ emp: 'employee', branch: 'branch', dept: 'department' })[unitField(r)]} to see the remaining allowance.` : 'No upload limit for this ' + (r.kind === 'event' ? 'event.' : 'competition.')}</span></p>`;
      else { const k = ADM.uploadCheck(r, w, S.cat);
        allow = !k.max || k.max === Infinity ? `<p class="a-u-note">${ic('check', 15)}<span>No upload limit · ${k.used} already submitted by ${esc(unitName(r, w))}.</span></p>`
          : `<div class="a-u-allow${k.left < sel ? ' over' : ''}"><dl><dt>Submitting on behalf of</dt><dd>${esc(unitName(r, w))}</dd>${S.cat ? `<dt>Category</dt><dd>${esc(catName(r, S.cat))}</dd>` : ''}
              <dt>Submitted</dt><dd>${k.used} of ${k.max}</dd><dt>Remaining</dt><dd><b>${plural(k.left, 'photograph')}</b></dd>${sel ? `<dt>Selected now</dt><dd>${sel}</dd>` : ''}</dl>${meter(k.used + Math.min(sel, k.left), k.max)}
              ${k.left < sel ? `<p>${ic('alert', 14)}Only ${k.left} more can be added${canOverride() ? ' unless the limit is overridden' : ''}.</p>` : ''}</div>`; }
      const indiv = ready().filter(f => f.meta.cat || f.meta.emp || f.meta.by || f.meta.branch || f.meta.dept || f.meta.pid).length;
      const o = overs(r).length;
      return `<section class="a-cfs t-turq a-u-sec" id="aUpLim"><header><span class="a-cfs-ic">${ic('award', 15)}</span><h3>Upload Allowance</h3><span class="a-cfs-side"><small>${mode === 'category' ? 'Category-based' : 'General'} · ${esc(ADM.scopeLabel(r))}</small></span></header>
        ${allow}
        ${indiv ? `<p class="a-u-note">${ic('info', 15)}<span>${plural(indiv, 'photograph')} ${indiv === 1 ? 'has' : 'have'} individual details and ${indiv === 1 ? 'is' : 'are'} checked against ${indiv === 1 ? 'its' : 'their'} own allowance.</span></p>` : ''}
        ${canOverride() && (o || U.override) ? `<label class="a-check"><input type="checkbox" data-override${U.override ? ' checked' : ''}> Override the upload limit <small>System Administrators · recorded in the history</small></label>
          ${U.override ? field('Reason for the override', true, `<input class="a-u-in" data-sh="why" value="${esc(S.why)}" placeholder="e.g. Late entries agreed by HR">`) : ''}` : ''}
        <div class="a-u-appr">${canApprove(r) ? `<label class="a-check"><input type="checkbox" data-approve${U.approve ? ' checked' : ''}> Approve on upload <small>Explicit reviewer action · recorded</small></label>` : ''}
          <p class="a-u-note">${ic('lock', 15)}<span>${U.approve ? 'These will be approved but not published. Publishing stays a separate step.' : 'Uploads wait in Approvals. Nothing is published automatically.'}</span></p></div></section>`; };

    /* ---------- right: photographs ---------- */
    /* the shared photograph card (PE.card); the caption here is the photograph's own title (also in Edit details) */
    const tile = f => { const [st, tone] = STATE[f.state] || ['', 'mute'], busy = U.running || f.state === 'sending', editable = PC().manual && f.state === 'ready';
      return PE.card(f, { cfg: PC(), locked: busy || !!U.enh, open: editable ? 'Edit' : 'Open', removable: !busy && f.state !== 'done',
        status: f.state === 'ready' ? (own(f) ? { text: 'Own details', tone: 'info' } : null) : { text: st, tone },
        progress: f.state === 'sending' ? f.pct || 0 : null, caption: { show: f.state === 'ready' && !busy, value: f.meta.title },
        note: f.err && ['invalid', 'failed'].includes(f.state) ? { text: f.err, bad: true } : null,
        actions: busy ? '' : `${f.state === 'ready' ? `<button type="button" class="a-link" data-view="${f.id}">${ic('edit', 13)}Edit details</button>` : ''}
          ${f.state === 'invalid' ? `<label class="a-link">${ic('undo', 13)}Replace<input type="file" accept="${UP.accept}" data-replace="${f.id}" hidden></label>` : ''}
          ${f.state === 'failed' || f.state === 'cancelled' ? `<button type="button" class="a-link" data-retry="${f.id}">${ic('undo', 13)}Retry</button>` : ''}` }); };
    const picker = (cls, label, icon, capture) => `<label class="a-btn ${cls}">${ic(icon, 16)}<span>${label}</span><input type="file" accept="${capture ? 'image/*' : UP.accept}"${capture ? ' capture="environment"' : ' multiple'} data-pick hidden${U.running ? ' disabled' : ''}></label>`;
    const done0 = () => { const L = U.last, r = L && ADM.store.get(L.kind, L.id); if (!L || !r || U.running) return '';
      const appr = L.kind === 'event' ? `#/approvals/event/${encodeURIComponent(r.id)}` : `#/approvals/competition/${encodeURIComponent(r.id)}/approve`;
      return `<div class="a-u-done${L.failed ? ' part' : ''}" role="status"><span class="a-u-done-ic">${ic(L.failed ? 'alert' : 'check', 20)}</span>
        <div><b>${L.n} ${L.n === 1 ? L.w1 : L.wn} uploaded successfully${L.failed ? `, ${L.failed} failed` : ''}.</b>
          <small>${L.approved ? 'Approved on upload' : 'Pending approval'}: ${L.n} · Failed uploads: ${L.failed}${L.failed ? ' — kept below so you can retry' : ''}</small>
          <span class="a-u-done-a"><button type="button" class="a-btn sm" data-more>${ic('plus', 15)}Upload more</button>
            <a class="a-btn ghost sm" href="${ADM.href(r)}?tab=${r.kind === 'event' ? 'photographs' : 'entries'}">View uploaded ${L.wn}</a>
            <a class="a-btn ghost sm" href="${ADM.href(r)}">Go to ${r.kind === 'event' ? 'event' : 'competition'}</a>
            ${!L.approved && ADM.can(r.kind === 'competition' ? 'judge' : 'review') ? `<a class="a-btn ghost sm" href="${appr}">Review pending</a>` : ''}</span></div>
        <button type="button" class="a-ibtn" data-more aria-label="Dismiss">${ic('x', 15)}</button></div>`; };
    const photoSec = r => { const F = U.files, bad = F.filter(f => f.state === 'invalid').length, removable = !U.running && F.some(f => f.state !== 'done');
      return `<section class="a-u-r${F.length ? ' has' : ''}" id="aUpR" aria-label="Photographs">
        <header class="a-u-rh"><span class="a-cfs-ic">${ic('photos', 15)}</span><h3>Your Photographs</h3>
          ${F.length ? `<span class="a-u-cnt">${F.length} selected${bad ? ` · <em>${bad} invalid</em>` : ''}</span>` : ''}</header>
        ${done0()}
        ${F.length ? `${U.running ? '' : PE.toolbar(F.filter(f => f.state === 'ready'), PC(), U.enh, {                      // one toolbar: add · enhance · select · remove
            lead: `<label class="pe-add">${ic('plus', 16)}<span>Add Photos</span><input type="file" accept="${UP.accept}" multiple data-pick hidden></label><label class="pe-add cam">${ic('camera', 16)}<span>Take Photo</span><input type="file" accept="image/*" capture="environment" data-pick hidden></label>`,
            extra: removable ? `<button type="button" class="pe-chip danger" data-clearall>${ic('trash', 14)}Remove all</button>` : '' })}<div class="a-u-scroll"><div class="a-u-grid">${F.map(tile).join('')}</div></div>`
          : `<div class="a-u-drop" id="aDrop"><span class="a-u-drop-ic">${ic('cloud', 34)}</span><b>Drag and drop photographs here</b>
              <span class="a-u-drop-a">${picker('', 'Browse photos', 'photos')}${picker('ghost a-u-cam', 'Take a photo', 'camera', true)}</span>
              <small>${UP.label} · up to ${MAX_MB} MB each · at least ${MIN_PX} px on the shorter side</small></div>`}
      </section>`; };

    /* ---------- bottom action bar ---------- */
    const drawBar = () => { const r = rec(), R = ready(), n = R.length, F = U.files, bytes = R.reduce((s, f) => s + f.size, 0);
      if (U.running) { const tot = F.filter(f => ['sending', 'done', 'ready', 'failed'].includes(f.state) && f.run).length, dn = F.filter(f => f.run && f.state === 'done').length,
          fl = F.filter(f => f.run && f.state === 'failed').length, pct = Math.round((dn + fl) / Math.max(1, tot) * 100);
        bar.innerHTML = `<div class="a-u-bl"><b>Uploading ${Math.min(tot, dn + fl + 1)} of ${tot}</b><span class="a-u-prog"><i style="width:${pct}%"></i></span>
          <small>${dn} completed · ${tot - dn - fl} remaining${fl ? ` · <em>${fl} failed</em>` : ''}</small></div>
          <div class="a-u-br"><button type="button" class="a-btn ghost" data-cancel>Cancel remaining</button></div>`; return; }
      const iss = issues(), ok = n && !iss.length, bad = F.filter(f => f.state === 'invalid').length, failed = F.filter(f => f.state === 'failed').length;
      bar.innerHTML = `<div class="a-u-bl"><b>${n ? `${plural(n, U.type === 'event' ? 'photograph' : 'entry').replace('entrys', 'entries')} selected` : 'No photographs selected'}${r ? ` · ${U.approve ? 'Approved on upload' : 'Pending approval'}` : ''}</b>
          <small class="${ok ? 'ok' : 'warn'}">${ok ? `${ic('check', 13)}Ready to upload to ${esc(r.name)}${bad ? ` · ${bad} invalid ${bad === 1 ? 'file is' : 'files are'} not uploaded` : ''}` : `${ic('info', 13)}${esc(iss[0] || '')}${iss.length > 1 ? ` <span>+${iss.length - 1} more</span>` : ''}`}</small></div>
        <div class="a-u-br">${failed ? `<button type="button" class="a-btn ghost" data-retryall>${ic('undo', 15)}Retry ${failed} failed</button>` : ''}
          <button type="button" class="a-btn ghost" data-clearall${F.some(f => f.state !== 'done') ? '' : ' disabled'}>Clear</button>
          <button type="button" class="a-btn a-u-go" data-send${ok ? '' : ' disabled'} title="${ok ? '' : esc(iss.join(' '))}">${ic('upload', 16)}Upload ${n || ''} ${noun(n || 2, true)}</button></div>`; };

    /* ---------- render ---------- */
    const draw = () => { const r = rec(), L = el.querySelector('.a-u-l'), top = L ? L.scrollTop : 0, G2 = el.querySelector('.a-u-scroll'), gt = G2 ? G2.scrollTop : 0;
      head();
      el.innerHTML = `<div class="a-u-l">${destSec(r)}${infoSec(r)}${limSec(r)}</div>${photoSec(r)}`;
      const L2 = el.querySelector('.a-u-l'); if (L2) L2.scrollTop = top; const G3 = el.querySelector('.a-u-scroll'); if (G3) G3.scrollTop = gt;
      drawBar(); bindDrop();
      if (U.pick) { const i = el.querySelector('[data-pq]'); i && i.focus({ preventScroll: true }); } };
    /* light refresh while typing (keeps focus): only the limits section and the bar */
    const soft = () => { const r = rec(), s = el.querySelector('#aUpLim'); if (s && r) s.outerHTML = limSec(r); drawBar(); };

    /* ---------- add files: validate, then make previews one at a time ---------- */
    let queue = Promise.resolve();
    const mk = file => { const f = { id: 'f' + Math.random().toString(36).slice(2, 9), name: file.name, size: file.size, file, state: 'reading', meta: {} };
      if (!OK_TYPES.test(file.type)) Object.assign(f, { state: 'invalid', err: `Not a ${UP.label} image` });
      else if (file.size > MAX_MB * 1e6) Object.assign(f, { state: 'invalid', err: `Larger than ${MAX_MB} MB` });
      if (f.state === 'reading') queue = queue.then(() => prepare(f)); return f; };
    const add = list => { if (U.running) return; const L = [...list]; if (!L.length) return; if (U.last) U.last = null;
      const fresh = L.map(mk); U.files.push(...fresh);
      queue = queue.then(() => PC().enabled ? enhance(fresh.filter(f => f.state === 'ready'), PC().auto) : 0); draw(); };
    /* photo enhancement rules of the chosen destination (events: on + automatic; competitions: as configured) */
    const PC = () => PE.settings(rec());
    const enhance = async (list, auto = true) => { if (!list.length) return; U.enhStop = false;
      await PE.enhanceAll(list, { auto, cancelled: () => U.enhStop, onProgress: (i, n) => { U.enh = n ? [i, n, auto ? 'Enhancing photographs' : 'Preparing photographs'] : null; draw(); } }); U.enh = null; draw(); };
    const prepare = f => new Promise(res => { const url = URL.createObjectURL(f.file), im = new Image();
      im.onload = () => { f.w = im.naturalWidth; f.h = im.naturalHeight; URL.revokeObjectURL(url);
        if (Math.min(f.w, f.h) < MIN_PX) { Object.assign(f, { state: 'invalid', err: `Too small (${f.w}×${f.h}) — at least ${MIN_PX} px needed` }); draw(); return res(); }
        ADM.shrink(f.file, UP.thumbPx, UP.quality).then(t => { f.thumb = t; f.state = 'ready'; }).catch(() => Object.assign(f, { state: 'invalid', err: 'Could not be read' })).then(() => { draw(); setTimeout(res, 0); }); };
      im.onerror = () => { URL.revokeObjectURL(url); Object.assign(f, { state: 'invalid', err: 'Could not be read as an image' }); draw(); res(); }; im.src = url; });

    /* ---------- upload: one file at a time, per-file + batch progress, cancel, retry ---------- */
    const sendOne = (f, r) => new Promise(res => { f.state = 'sending'; f.pct = 0; draw();
      const tick = setInterval(() => { f.pct = Math.min(95, f.pct + 35); const b = el.querySelector(`[data-id="${f.id}"] .pc-prog i`); if (b) b.style.width = f.pct + '%'; }, 120);
      setTimeout(() => { clearInterval(tick); const S = U.shared, m = f.meta, W = who(f), late = ADM.subStatus(r) === 'Closed', cat = eff(f, 'cat'), now = () => new Date().toISOString();
        const item = { id: 'up-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), media: f.media || f.thumb, title: m.title || '', by: W.by || ADM.user.name, empId: W.empId, branchId: W.branchId, pid: W.pid,
          branch: W.branch, region: W.region, dept: W.dept, cat, date: ADM.TODAY, uploadedAt: now(), desc: m.desc || S.desc || '', source: 'Administrative upload',
          uploadedBy: ADM.user.name, status: U.approve ? 'Approved' : 'Pending', published: false,
          history: [{ at: now(), who: ADM.user.name, action: 'Uploaded by an administrator' + (late ? ' after the submission deadline' : '') }].concat(U.approve ? [{ at: now(), who: ADM.user.name, action: 'Approved on upload' }] : []) };
        const lim = ADM.uploadCheck(r, W, cat);                                       // checked again per file, against everything already stored
        if (!lim.ok && !(U.override && canOverride() && S.why.trim())) { Object.assign(f, { state: 'failed', err: lim.msg || 'Upload limit reached' }); return res(); }
        if (!lim.ok) { item.history.push({ at: now(), who: ADM.user.name, action: 'Upload limit overridden', note: S.why.trim() }); item.override = S.why.trim(); }
        r.items.unshift(item);
        if (ADM.store.put(r)) { f.state = 'done'; f.err = ''; } else { r.items.shift(); Object.assign(f, { state: 'failed', err: 'Could not be saved — browser storage is full' }); }
        res(); }, 420); });
    const run = async () => { if (U.running) return; const r = rec(), iss = issues(); if (!r || iss.length) { drawBar(); return; }
      U.running = true; U.cancel = false; U.last = null; let n = 0;
      const batch = ready(); U.files.forEach(f => { f.run = batch.includes(f); });
      for (const f of batch) { if (U.cancel) { f.state = 'cancelled'; continue; }
        const out = await PE.exportFile(f, PC()); f.media = f.thumb;                      // the accepted version, made on this device
        if (out !== f.file) { try { f.media = await ADM.shrink(out, UP.thumbPx, UP.quality); } catch (e) {} }   // prototype: stored preview from that file
        await sendOne(f, r); if (f.state === 'done') PE.release(f); if (f.state === 'done') n++; draw(); }
      U.running = false; const failed = batch.filter(f => f.state === 'failed').length, S = U.shared;
      if (n) ADM.store.log(`Uploaded ${n} ${n === 1 ? 'item' : 'items'} (administrative upload${ADM.subStatus(r) === 'Closed' ? ', after the deadline' : ''}${U.approve ? ', approved on upload' : ''}${U.override ? ', upload limit overridden — ' + S.why.trim() : ''})`, r);
      U.last = { kind: r.kind, id: r.id, n, failed, approved: U.approve, w1: U.type === 'event' ? 'photograph' : 'entry', wn: U.type === 'event' ? 'photographs' : 'entries' };
      U.files = U.files.filter(f => f.state !== 'done');                                // only completed items are cleared; failed ones stay for retry
      U.files.forEach(f => { delete f.run; });
      ADM.refreshBadges(); draw();
      ADM.toast(`${n} ${n === 1 ? U.last.w1 : U.last.wn} uploaded (prototype — stored in this browser).${failed ? ` ${failed} failed — use Retry.` : ''}${U.cancel ? ' Remaining uploads cancelled.' : ''}`, failed || U.cancel ? 'warn' : 'ok'); };

    /* ---------- photograph details dialog ---------- */
    const dlg = id => { const f = U.files.find(x => x.id === id); if (!f || !f.thumb) return; const r = rec();
      const d = document.createElement('div'); d.className = 'a-modal-bg adm a-u-dlgbg'; d.dataset.pg = 'upload';
      const same = k => { const v = U.shared[k]; if (k === 'emp') { const e = ADM.EMPLOYEES.find(x => x.id === v); return 'Same as batch' + (e ? ` (${e.name})` : v === '__other' && U.shared.other ? ` (${U.shared.other})` : ''); } return 'Same as batch' + (v ? ` (${k === 'cat' ? catName(r, v) : v})` : ''); };
      const body = () => { const C = cats(r), m = f.meta, w = who(f), k = r && ADM.unitKey(r, w) ? ADM.uploadCheck(r, w, eff(f, 'cat')) : null, i = U.files.indexOf(f);
        return `<div class="a-modal a-u-dlg" role="dialog" aria-modal="true" aria-labelledby="auT">
          <div class="a-u-dlg-img"><img src="${PE.cardSrc(f)}" alt="${esc(m.title || f.name)}"><span class="a-u-dlg-nav">${i > 0 ? `<button type="button" class="a-ibtn" data-go="-1" aria-label="Previous photograph">${ic('back', 18)}</button>` : '<i></i>'}<small>${i + 1} of ${U.files.length}</small>${i < U.files.length - 1 ? `<button type="button" class="a-ibtn" data-go="1" aria-label="Next photograph">${ic('next', 18)}</button>` : '<i></i>'}</span></div>
          <div class="a-u-dlg-f"><header><h3 id="auT" title="${esc(f.name)}">${esc(f.name)}</h3><button type="button" class="a-ibtn" data-close aria-label="Close">${ic('x', 18)}</button></header>
            <small class="a-u-dlg-m">${size(f.size)} · ${f.w}×${f.h} px · leave a field empty to use the batch details</small>
            <div class="a-u-form one">
              ${field('Photograph caption', false, `<input class="a-u-in" data-fm="title" value="${esc(m.title || '')}" placeholder="Optional">`)}
              ${field('Description', false, `<textarea class="a-u-in" data-fm="desc" rows="2" maxlength="200" placeholder="${esc(U.shared.desc || 'Optional')}">${esc(m.desc || '')}</textarea>`)}
              ${C.length ? field('Category', false, ADM.dd('cat', 'award', same('cat'), C.map(x => [x.id, x.name]), m.cat || '')) : ''}
              ${U.type === 'open' ? field('Participant', false, `<input class="a-u-in" data-fm="by" value="${esc(m.by || '')}" placeholder="${esc(U.shared.by || 'Same as batch')}">`) + field('Participant e-mail or phone', false, `<input class="a-u-in" data-fm="pid" value="${esc(m.pid || '')}" placeholder="${esc(U.shared.pid || 'Same as batch')}">`)
                : (askEmp(r) ? field('Attributed employee', false, ADM.dd('emp', 'user', same('emp'), empOpts, m.emp || '') + (m.emp === '__other' ? `<input class="a-u-in" data-fm="other" value="${esc(m.other || '')}" placeholder="Full name">` : '')) : '')
                  + field('Branch', false, ADM.dd('branch', 'events', same('branch'), branchOpts(''), m.branch || '')) + field('Department', false, ADM.dd('dept', 'list', same('dept'), deptOpts, m.dept || ''))}
            </div>
            ${k && k.max && k.max !== Infinity ? `<p class="a-u-note${k.left ? '' : ' warn'}">${ic(k.left ? 'check' : 'alert', 15)}<span>${esc(unitName(r, w) || 'Submitter')}${eff(f, 'cat') ? ' · ' + esc(catName(r, eff(f, 'cat'))) : ''}: ${k.used} of ${k.max} submitted · ${k.left} remaining</span></p>` : k && k.msg ? `<p class="a-u-note warn">${ic('alert', 15)}<span>${esc(k.msg)}</span></p>` : ''}
            <footer>${own(f) ? '<button type="button" class="a-link" data-reset>Use batch details</button>' : '<span></span>'}<span><button type="button" class="a-btn ghost" data-rmone>${ic('trash', 15)}Remove</button><button type="button" class="a-btn" data-close>Done</button></span></footer></div></div>`; };
      const paint = () => { d.innerHTML = body(); };
      const close = () => { d.remove(); document.removeEventListener('keydown', key); draw(); const t = el.querySelector(`[data-id="${f.id}"] .a-u-im`); t && t.focus(); };
      const key = e => { if (e.key === 'Escape' && !document.querySelector('.a-u-dlg .a-dd.open')) close(); };
      d.addEventListener('input', e => { const t = e.target; if (t.dataset.fm) { f.meta[t.dataset.fm] = t.value; } });
      d.addEventListener('change', e => { if (e.target.dataset.fm) paint(); });
      d.addEventListener('ddchange', e => { f.meta[e.detail.key] = e.detail.value; paint(); });
      d.addEventListener('click', e => { if (e.target === d) return close(); const b = e.target.closest('[data-close],[data-go],[data-reset],[data-rmone]'); if (!b) return;
        if ('close' in b.dataset) close();
        else if (b.dataset.go) { const n = U.files[U.files.indexOf(f) + +b.dataset.go]; close(); if (n) dlg(n.id); }
        else if ('reset' in b.dataset) { f.meta = {}; paint(); }
        else if ('rmone' in b.dataset) { U.files = U.files.filter(x => x !== f); close(); } });
      document.addEventListener('keydown', key); paint(); document.body.appendChild(d); (d.querySelector('[data-fm]') || d.querySelector('[data-close]')).focus(); };

    /* ---------- events ---------- */
    const bindDrop = () => { const d = el.querySelector('#aUpR'); if (!d) return;
      d.ondragover = e => { if (U.running) return; e.preventDefault(); d.classList.add('over'); };
      d.ondragleave = e => { if (!d.contains(e.relatedTarget)) d.classList.remove('over'); };
      d.ondrop = e => { e.preventDefault(); d.classList.remove('over'); add(e.dataTransfer.files); }; };
    const setType = t => { if (t === U.type) return; U.type = t; U.rec = ''; U.pick = true; Object.assign(U.shared, { cat: '', by: '', pid: '' }); U.files.forEach(f => { ['cat', 'by', 'pid'].forEach(k => delete f.meta[k]); }); };
    const setRec = v => { U.rec = v; U.pick = false; U.shared.cat = ''; U.override = false; U.files.forEach(f => delete f.meta.cat);
      const r = rec(); if (r) { const C = cats(r); if (r.uploads.mode === 'category' && C.length === 1) U.shared.cat = C[0].id; } };
    el.addEventListener('ddchange', e => { const S = U.shared, k = e.detail.key, v = e.detail.value; S[k] = v;
      if (k === 'emp' && v && v !== '__other') { const x = ADM.EMPLOYEES.find(y => y.id === v);                 // fill branch / department from the directory where it matches
        if (x) { if (!S.branch && master.some(b => b.branchName === x.branch)) S.branch = x.branch; if (!S.dept && deptOpts.some(d => d[0] === x.dept)) S.dept = x.dept; } }
      if (k === 'grp' && v && S.branch && !branchOpts(v).some(b => b[0] === S.branch)) S.branch = '';
      draw(); });
    el.addEventListener('change', e => { const t = e.target, d = t.dataset;
      if (d.pesel) { const f = U.files.find(x => x.id === d.pesel); if (f) f.peSel = t.checked; draw(); return; }
      if ('pick' in d) { add(t.files); t.value = ''; }
      else if (d.replace) { const i = U.files.findIndex(x => x.id === d.replace), file = t.files[0]; if (i < 0 || !file) return; const n = mk(file); n.meta = U.files[i].meta; U.files[i] = n; draw(); }
      else if ('approve' in d) { U.approve = t.checked; draw(); }
      else if ('override' in d) { U.override = t.checked; draw(); } });
    el.addEventListener('input', e => { const t = e.target, d = t.dataset;
      if ('pq' in d) { const q = t.value.trim().toLowerCase(), L = [...el.querySelectorAll('.a-u-dl li')]; L.forEach(li => { li.hidden = !!q && !li.textContent.toLowerCase().includes(q); });
        const none = el.querySelector('.a-u-pop>.a-u-none'); if (none) none.hidden = L.some(li => !li.hidden); return; }
      if (d.capid) { const f = U.files.find(x => x.id === d.capid); if (f) { if (t.value.trim()) f.meta.title = t.value; else delete f.meta.title; } return; }
      if (d.sh) { U.shared[d.sh] = t.value; soft(); } });
    el.addEventListener('keydown', e => { if (e.key === 'Escape' && U.pick) { U.pick = false; draw(); el.querySelector('[data-pickopen]').focus(); }
      if (e.key === 'Enter' && e.target.matches('[data-pq]')) { e.preventDefault(); const b = el.querySelector('.a-u-dl li:not([hidden]) [data-dest]'); b && b.click(); } });
    el.addEventListener('click', async e => { const b = e.target.closest('[data-type],[data-pickopen],[data-pickclose],[data-dest],[data-cat],[data-rm],[data-retry],[data-view],[data-clearall],[data-more],[data-pe],[data-peedit],[data-open]'); if (!b || b.disabled) return; const d = b.dataset;
      if (d.open) { const f = U.files.find(x => x.id === d.open); if (!f || U.running) return;          // the photograph opens its editor, or the details view when editing is off
        if (!(PC().manual && f.state === 'ready') || U.enh) return dlg(d.open); const L = U.files.filter(x => x.state === 'ready'), sel = L.filter(x => x.peSel); await PE.open(f, PC(), sel.length > 1 && sel.includes(f) ? sel : L); return draw(); }
      if (d.pe || d.peedit) { if (U.running) return; if (d.pe === 'cancel') { U.enhStop = true; return; } if (U.enh) return; const R = U.files.filter(f => f.state === 'ready');
        if (d.pe === 'all') return enhance(R);
        if (d.pe === 'restore') { if (!PE.confirmRestore(R)) return; for (const f of R) await PE.restore(f); }
        else if (d.pe === 'select') { const all = R.every(f => f.peSel); R.forEach(f => { f.peSel = !all; }); }
        else if (d.pe === 'remove') { U.files.filter(f => f.peSel).forEach(PE.release); U.files = U.files.filter(f => !f.peSel); }
        else if (d.peedit) { const f = U.files.find(x => x.id === d.peedit); if (f) { const L = U.files.filter(x => x.state === 'ready'), sel = L.filter(x => x.peSel); await PE.open(f, PC(), sel.length > 1 && sel.includes(f) ? sel : L); } }
        return draw(); }
      if (d.type) setType(d.type);
      else if ('pickopen' in d) U.pick = !U.pick;
      else if ('pickclose' in d) U.pick = false;
      else if (d.dest) setRec(d.dest);
      else if (d.cat) U.shared.cat = U.shared.cat === d.cat && rec().uploads.mode !== 'category' ? '' : d.cat;
      else if (d.rm) { U.files.filter(f => f.id === d.rm).forEach(PE.release); U.files = U.files.filter(f => f.id !== d.rm); }
      else if (d.retry) { const f = U.files.find(x => x.id === d.retry); f.state = f.thumb ? 'ready' : 'invalid'; f.err = ''; }
      else if (d.view) return dlg(d.view);
      else if ('clearall' in d) return clearAll();
      else if ('more' in d) U.last = null;
      draw(); });
    const clearAll = async () => { if (U.running) return; const left = U.files.filter(f => f.state !== 'done');
      if (left.length && !(await ADM.confirm(`Remove ${plural(left.length, 'selected file')}?`, '<p>Nothing has been uploaded for these files. The submission details you entered are kept.</p>', 'Remove'))) return;
      U.files.filter(f => f.state !== 'done').forEach(PE.release); U.files = U.files.filter(f => f.state === 'done'); draw(); };
    bar.addEventListener('click', e => { const b = e.target.closest('[data-send],[data-cancel],[data-clearall],[data-retryall]'); if (!b || b.disabled) return;
      if ('send' in b.dataset) run();
      else if ('cancel' in b.dataset) { U.cancel = true; b.disabled = true; b.textContent = 'Cancelling…'; }
      else if ('clearall' in b.dataset) clearAll();
      else if ('retryall' in b.dataset) { U.files.forEach(f => { if (f.state === 'failed') { f.state = 'ready'; f.err = ''; } }); draw(); } });
    /* phones: keep the focused field above the on-screen keyboard */
    el.addEventListener('focusin', e => { if (innerWidth <= 760 && e.target.matches('input:not([type=checkbox]):not([type=file]),textarea')) setTimeout(() => e.target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300); });
    if (pre) setRec(U.rec);
    draw();
  };
})();
