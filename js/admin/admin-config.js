/* SLIC General — Gallery Administration · ConfigurationForm (shared by the creation wizard and the Settings tab)
   Sections: General details · Public website · Participation · Submission period | Approval team · Selection & judging ·
   Upload categories & limits · Submission instructions. One set of section builders, one binder, one validator.
   Also: site/URL configuration and the permanent-link lock, Asia/Colombo time, the employee directory and the
   shared upload-limit rule (ADM.uploadCheck).
   PROTOTYPE: the "server" is ADM.store in this browser. The URL lock and the upload rule are enforced in that store
   layer / shared function, not just in the form — a real backend must apply the same rules. */
(function () {
  const { esc, ic, fmt } = ADM;

  /* ---------- environment: public site address (one place) ---------- */
  ADM.src = ADM.src || ((m, thumb) => /^data:/.test(m || '') ? m : SLIC.src(m, thumb));   // shared with the submission page
  ADM.SITE = { base: (location.origin + location.pathname.replace(/[^/]*$/, '')).replace(/\/$/, ''), tz: 'Asia/Colombo', routes: { event: 'event', open: 'open-competition', internal: 'internal-competition' } };
  const routeOf = r => r.kind === 'event' ? 'event' : r.ctype === 'open' ? 'open' : 'internal';
  ADM.routeOf = routeOf;
  ADM.urlPrefix = r => `${ADM.SITE.base}/${ADM.SITE.routes[routeOf(r)]}/`;
  ADM.urlLocked = r => !!(r.url && r.url.locked);
  ADM.publicUrl = r => ADM.urlPrefix(r) + (ADM.urlLocked(r) ? r.url.slug : r.slug || ADM.slug(r.name) || '');

  /* ---------- Asia/Colombo clock (submission windows are entered and compared in Colombo time) ---------- */
  const TZF = new Intl.DateTimeFormat('sv-SE', { timeZone: ADM.SITE.tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  ADM.colomboAt = ms => TZF.format(new Date(ms)).replace(' ', 'T').slice(0, 16);
  ADM.nowLocal = () => ADM.colomboAt(Date.now());
  /* submission availability: from the Colombo-time window and the "accept online" switch — independent of publication */
  ADM.subStatus = r => { const now = ADM.nowLocal(), S = r.sub || {}; if (r.part && r.part.online === false) return 'Closed';
    return !S.open || now < S.open ? 'Upcoming' : S.close && now > S.close ? 'Closed' : 'Open'; };
  /* one rule for the submission window, shared by create, edit and the live check in the panel */
  ADM.periodErrs = (r, strict) => { const S = r.sub || {}, e = [];
    if (strict && !S.open) e.push(['open', 'Enter the opening date and time.']);
    if (strict && !S.close) e.push(['close', 'Enter the closing date and time.']);
    if (S.open && S.close && S.close <= S.open) e.push(['close', 'Closing date and time must be later than the opening date and time.']);
    return e; };
  /* show errors directly below their fields (the submission dates) */
  ADM.fieldErrs = (el, err) => { if (!el) return; el.querySelectorAll('.a-ferr').forEach(x => x.remove()); el.querySelectorAll('[data-s]').forEach(i => i.removeAttribute('aria-invalid'));
    err.forEach(([k, m]) => { const i = el.querySelector(`[data-s="${k}"]`); if (!i || i.parentNode.querySelector('.a-ferr')) return; i.setAttribute('aria-invalid', 'true');
      i.insertAdjacentHTML('afterend', `<small class="a-ferr" role="alert">${m}</small>`); }); };
  const dt = v => v ? `${fmt(v.slice(0, 10))}, ${v.slice(11, 16)}` : '—';

  /* ---------- employee directory (data/GALLERY_EMPLOYEES.json + data/GALLERY_ADMIN_USERS.json — replace with the HR master) ---------- */
  ADM.EMPLOYEES = SLIC.employeeDirectory();
  ADM.USERS = ADM.EMPLOYEES.map(e => [e.initials, e.name, [e.branch, e.dept].filter(Boolean).join(' · '), e.roles]);
  const emp = n => ADM.EMPLOYEES.find(e => e.name === n) || { name: n, initials: n.split(' ').map(w => w[0]).join('').slice(0, 2), branch: '', dept: '' };
  const eligibleStaff = role => ADM.EMPLOYEES.filter(e => role === 'judge' ? e.roles.some(x => ['admin', 'manager', 'reviewer'].includes(x)) : role === 'confirm' ? e.roles.some(x => ['admin', 'manager'].includes(x)) : e.roles.some(x => ['admin', 'manager', 'reviewer'].includes(x)));

  /* ---------- safe defaults for older records ---------- */
  ADM.ensurePart = r => {
    const comp = r.kind === 'competition';
    r.part = Object.assign({ branches: 'all', regions: [], branchList: [], depts: 'all', deptList: [], max: r.kind === 'event' ? 20 : 1, reviewers: [], judges: [], online: true, instructions: '',
      aud: 'all', people: [], openAud: ['public'], ageMin: '', ageMax: '', approval: { mode: 'any', min: 2 }, upload: comp ? 'JPG or PNG, up to 10 MB' : 'JPG, PNG or WebP, up to 25 MB' }, r.part || {});
    if (!r.part.approval) r.part.approval = { mode: 'any', min: 2 };
    /* branches and regions are kept by id (js/data/org.js); older settings that saved a branch name are converted, unknown values are kept as they are */
    r.part.branchList = (r.part.branchList || []).map(v => ORG.idOf(v) || v); r.part.regions = (r.part.regions || []).map(String);
    r.categories = r.categories || []; r.awards = r.awards || (comp ? ['Winner'] : []);
    r.categories.forEach(c => { if (c.max === undefined) Object.assign(c, { min: 0, max: comp ? 1 : 10, required: false, note: '' }); });
    r.uploads = Object.assign({ mode: r.categories.length ? 'category' : 'general', scope: comp ? 'participant' : 'participant' }, r.uploads || {});
    if (!Array.isArray(r.notes)) { r.notes = []; if (r.part.instructions) r.notes.push({ id: 'n0', title: '', text: r.part.instructions, type: 'info', vis: ['upload'], cat: '' }); if (r.part.rules) r.notes.push({ id: 'n1', title: 'Rules', text: r.part.rules, type: 'rule', vis: ['upload', 'public'], cat: '' }); }
    return r; };
  /* records already public keep their current working address, locked */
  const load0 = ADM.store.load;
  ADM.store.load = function () { load0.apply(this, arguments); ADM.store.all().forEach(r => { if (r.pub === 'Published' && !ADM.urlLocked(r)) r.url = { slug: r.slug || r.id, route: routeOf(r), locked: true, firstPublishedAt: null, existing: true }; }); };
  /* store-level guard: once locked, the permanent address cannot change through any save */
  const put0 = ADM.store.put;
  ADM.store.put = function (r, action) { const old = ADM.store.get(r.kind, r.id), L = old && ADM.urlLocked(old) ? { ...old.url } : ADM.urlLocked(r) ? { ...r.url } : null;
    if (L) { if (r.slug !== L.slug) { r.slug = L.slug; ADM.store.log('Kept the permanent web address — a change was refused', r); } r.url = L; }
    return put0.call(this, r, action); };
  /* lock on first publication (unpublishing never unlocks) */
  document.addEventListener('DOMContentLoaded', () => { if (!ADM.PUB) return; const pub0 = ADM.PUB.publish;
    ADM.PUB.publish = async r => { const ok = await pub0(r); if (ok && !ADM.urlLocked(r)) { r.slug = r.slug || ADM.slug(r.name); r.url = { slug: r.slug, route: routeOf(r), locked: true, firstPublishedAt: new Date().toISOString() }; ADM.store.put(r, 'Locked the permanent web address'); } return ok; }; });

  /* ---------- simple, safe formatting for instructions: **bold**, "- " bullets, "1. " numbered, line breaks ---------- */
  ADM.fmtNote = s => { const lines = esc(s || '').split(/\r?\n/), out = []; let list = null;
    const inline = t => t.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    lines.forEach(l => { const b = l.match(/^\s*[-•]\s+(.*)/), n = l.match(/^\s*\d+[.)]\s+(.*)/), tag = b ? 'ul' : n ? 'ol' : null;
      if (list && list !== tag) { out.push(`</${list}>`); list = null; }
      if (tag) { if (!list) { out.push(`<${tag}>`); list = tag; } out.push(`<li>${inline((b || n)[1])}</li>`); } else if (l.trim()) out.push(`<p>${inline(l)}</p>`); });
    if (list) out.push(`</${list}>`); return out.join(''); };
  const NOTE_T = { info: ['General', 'info'], important: ['Important', 'alert'], upload: ['Upload requirement', 'upload'], rule: ['Competition rule', 'award'] };
  const NOTE_VIS = [['upload', 'Submission page', ['upload']], ['both', 'Submission + public page', ['upload', 'public']], ['public', 'Public page only', ['public']], ['admin', 'Admin only (private)', ['admin']]];
  const visKey = n => (n.vis || []).includes('admin') ? 'admin' : (n.vis || []).includes('upload') && (n.vis || []).includes('public') ? 'both' : (n.vis || []).includes('public') ? 'public' : 'upload';
  /* participant-facing notes only — "admin" notes never leave the admin */
  ADM.notesFor = (r, where, cat = '') => (r.notes || []).filter(n => (n.vis || []).includes(where) && !(n.vis || []).includes('admin') && (n.text || '').trim() && (cat ? n.cat === cat : !n.cat));
  ADM.NOTE_T = NOTE_T;

  /* ---------- application-level upload rules (not configured per event) ---------- */
  ADM.UPLOAD = { types: /^image\/(jpeg|png|webp)$/, accept: 'image/jpeg,image/png,image/webp', label: 'JPG, PNG or WebP', maxMB: 25, minPx: 600, thumbPx: 900, quality: .8 };

  /* ---------- upload limits: one rule for the participant submission page and Upload media ----------
     Scope keys use stable identifiers: employee id, branch id (region_branch), department name, participant id
     (normalised e-mail / phone). Older items without ids fall back to the recorded name.
     Allowance policy (documented default): every stored submission counts — pending and approved — except
     rejected ones, which give the allowance back. Nothing is deleted when limits are lowered. */
  const brId = x => x.branchId || ((SLIC.DATA.branchMaster || []).find(b => b.branchName === x.branch) || {}).branchId || x.branch || '';
  const SCOPES = { participant: ['Participant', i => i.pid || (i.by ? 'name:' + i.by : '')], employee: ['Employee', i => i.empId || (i.by ? 'name:' + i.by : '')], branch: ['Branch', brId], department: ['Department', i => i.deptId || i.dept || ''] };
  const scopesFor = r => r.kind === 'competition' && r.ctype === 'open' ? ['participant'] : ['employee', 'branch', 'department'];
  ADM.scopesFor = scopesFor;
  ADM.unitKey = (r, who) => (SCOPES[ADM.ensurePart(r).uploads.scope] || SCOPES.employee)[1](who || {});
  ADM.activeCats = r => (r.categories || []).filter(c => !c.archived);
  ADM.eligibleCats = (r, age) => ADM.activeCats(r).filter(c => !age || c.ageMin === '' || c.ageMin == null || (+age >= +c.ageMin && (!c.ageMax || +age <= +c.ageMax)));
  const reached = r => ({ participant: 'You have', employee: 'You have', branch: 'Your branch has', department: 'Your department has' })[r.uploads.scope] || 'You have';
  /* who = { empId, by, branch, branchId, dept, pid, age }; returns { ok, used, max, left, msg, mine } */
  ADM.uploadCheck = (r, who, cat) => { ADM.ensurePart(r); const U = r.uploads, key = (SCOPES[U.scope] || SCOPES.employee)[1], unit = key(who || {});
    const mine = unit ? r.items.filter(i => i.status !== 'Rejected' && key(i) === unit) : [];
    if (U.mode === 'category') { const C = ADM.activeCats(r).find(c => c.id === cat);
      if (!C) return { ok: false, mine, msg: cat ? 'This category is not open for uploads.' : 'Choose one of the upload categories.' };
      if (who && who.age && !ADM.eligibleCats(r, who.age).includes(C)) return { ok: false, mine, msg: `${C.name} is for ages ${C.ageMin}–${C.ageMax}.` };
      const M = mine.filter(i => i.cat === cat), used = M.length, max = +C.max || 1;
      return { ok: used < max, used, max, left: Math.max(0, max - used), mine: M, msg: used < max ? '' : `${reached(r)} reached the limit of ${max} for ${C.name}.` }; }
    const max = +r.part.max || 0, used = mine.length;
    return { ok: !max || used < max, used, max, left: max ? Math.max(0, max - used) : Infinity, mine, msg: !max || used < max ? '' : `${reached(r)} reached the maximum submission limit.` }; };
  /* units already above a (newly lowered) limit — shown as a warning, never deleted */
  const overLimit = (r, cat, max) => { const key = (SCOPES[r.uploads.scope] || SCOPES.employee)[1], n = {};
    r.items.filter(i => i.status !== 'Rejected' && (!cat || i.cat === cat)).forEach(i => { const k = key(i); if (k) n[k] = (n[k] || 0) + 1; }); return Object.values(n).filter(v => max && v > max).length; };
  /* approval decision rule: any / all assigned reviewers / minimum number — each reviewer's approval is recorded on the item */
  ADM.approvalsNeeded = r => { ADM.ensurePart(r); const A = r.part.approval, n = r.part.reviewers.length; return A.mode === 'all' ? Math.max(1, n) : A.mode === 'min' ? Math.max(1, +A.min || 1) : 1; };
  ADM.recordApproval = (r, i) => { const need = ADM.approvalsNeeded(r); if (need <= 1) { delete i.av; return { done: true, got: 1, need }; }
    i.av = i.av || {}; i.av[ADM.user.name] = new Date().toISOString(); const got = Object.keys(i.av).length; return { done: got >= need, got, need }; };
  ADM.scopeLabel = r => 'Per ' + (SCOPES[r.uploads.scope] || SCOPES.employee)[0].toLowerCase();

  /* ======================= COMPONENTS ======================= */
  const UI = { pp: new Set(), ms: new Set(), q: {} };                       // open pickers / searches survive redraws
  const sec = (id, tone, icon, title, side, body) => `<section class="a-cfs t-${tone}" id="${id}"><header><span class="a-cfs-ic">${ic(icon, 15)}</span><h3>${title}</h3>${side ? `<span class="a-cfs-side">${side}</span>` : ''}</header>${body}</section>`;
  const fld = (label, inner, cls = '', hint = '') => `<label class="a-field ${cls}">${label}${hint ? ` <small>${hint}</small>` : ''}${inner}</label>`;
  const req = '<i class="req">*</i>';

  /* EmployeePicker — selected people + searchable directory (name, number, department, branch, designation) */
  const picker = (key, sel, role = 'review', label = 'Add people') => { const open = UI.pp.has(key), q = UI.q[key] || {}, list = eligibleStaff(role);
    const depts = [...new Set(list.map(e => e.dept).filter(Boolean))].sort(), brs = [...new Set(list.map(e => e.branch).filter(Boolean))].sort();
    const match = e => (!q.t || `${e.name} ${e.empNo} ${e.dept} ${e.branch} ${e.designation}`.toLowerCase().includes(q.t.toLowerCase())) && (!q.d || e.dept === q.d) && (!q.b || e.branch === q.b);
    const av = e => `<i class="a-av sm">${esc(e.initials)}</i>`;
    return `<div class="a-pp" data-pp="${key}"><div class="a-pp-sel">${sel.map(n => { const e = emp(n); return `<span class="a-pp-chip">${av(e)}<span><b>${esc(e.name)}</b><small>${esc([e.designation, e.dept, e.branch].filter(Boolean).join(' · '))}</small></span><button type="button" data-pprm="${key}" data-v="${esc(n)}" aria-label="Remove ${esc(e.name)}">${ic('x', 13)}</button></span>`; }).join('') || '<small class="a-pp-none">Nobody assigned yet</small>'}
        <button type="button" class="a-btn ghost sm" data-ppopen="${key}" aria-expanded="${open}">${ic(open ? 'up' : 'plus', 14)}${open ? 'Done' : label}</button><em class="a-pp-n">${sel.length}</em></div>
      ${open ? `<div class="a-pp-find"><div class="a-pp-bar"><label class="a-search">${ic('search', 15)}<input data-ppq="${key}" value="${esc(q.t || '')}" placeholder="Search name, number, department, branch" aria-label="Search employees"></label>
          <select data-ppd="${key}" aria-label="Department"><option value="">All departments</option>${depts.map(d => `<option${q.d === d ? ' selected' : ''}>${esc(d)}</option>`).join('')}</select>
          <select data-ppb="${key}" aria-label="Branch"><option value="">All branches</option>${brs.map(b => `<option${q.b === b ? ' selected' : ''}>${esc(b)}</option>`).join('')}</select></div>
        <div class="a-pp-list" role="listbox" aria-multiselectable="true">${list.filter(match).map(e => `<label class="a-pp-row">${av(e)}<span><b>${esc(e.name)}</b><small>${esc([e.empNo, e.designation, e.dept, e.branch].filter(Boolean).join(' · '))}</small></span><input type="checkbox" data-ppv="${key}" value="${esc(e.name)}"${sel.includes(e.name) ? ' checked' : ''}></label>`).join('') || '<small class="a-pp-none">No employees match.</small>'}</div></div>` : ''}</div>`; };

  /* MultiSelect — compact chips + searchable list (branches, departments, regions) */
  const msel = (key, opts, sel, ph) => { const open = UI.ms.has(key), q = (UI.q[key] || {}).t || '';
    return `<div class="a-ms" data-ms="${key}"><div class="a-ms-sel">${sel.map(v => `<span class="a-chip">${esc((opts.find(o => o[0] === v) || [v, v])[1])}<button type="button" data-msrm="${key}" data-v="${esc(v)}" aria-label="Remove">${ic('x', 12)}</button></span>`).join('') || `<small class="a-pp-none">${ph}</small>`}
      <button type="button" class="a-btn ghost sm" data-msopen="${key}">${ic(open ? 'up' : 'plus', 14)}${open ? 'Done' : 'Choose'}</button><em class="a-pp-n">${sel.length}</em></div>
      ${open ? `<div class="a-ms-find"><label class="a-search">${ic('search', 15)}<input data-msq="${key}" value="${esc(q)}" placeholder="Search" aria-label="Search"></label>
        <div class="a-ms-list">${opts.filter(o => !q || (o[1] + ' ' + (o[2] || '')).toLowerCase().includes(q.toLowerCase())).map(([v, n, s]) => `<label class="a-check"><input type="checkbox" data-msv="${key}" value="${esc(v)}"${sel.includes(v) ? ' checked' : ''}>${esc(n)}${s ? `<small>${esc(s)}</small>` : ''}</label>`).join('') || '<small class="a-pp-none">No matches.</small>'}</div></div>` : ''}</div>`; };

  const seg = (data, val, opts) => `<div class="a-seg a-cfseg" role="radiogroup">${opts.map(([v, n, dis, t]) => `<button type="button" role="radio" aria-checked="${val === v}" class="${val === v ? 'on' : ''}" data-${data}="${v}"${dis ? ' disabled' : ''}${t ? ` title="${esc(t)}"` : ''}>${n}</button>`).join('')}</div>`;

  /* ======================= SECTIONS ======================= */
  const S = {};
  S.general = (r, o) => { const comp = r.kind === 'competition', One = comp ? 'Competition' : 'Event';
    return sec('cfGen', 'ocean', 'edit', `${One} details`, '',
      `${comp && o.isNew ? `<div class="a-field">Classification ${req}${seg('ctype', r.ctype, [['open', 'Open competition'], ['internal', 'Internal competition']])}</div>` : ''}
      ${fld(`${One} name ${req}`, `<input data-r="name" value="${esc(r.name)}" maxlength="90" placeholder="${comp ? 'e.g. Road Safety Art 2027' : 'e.g. Christmas 2026'}">`)}
      ${ADM.urlLocked(r) ? '' : `<div class="a-field">Website address <small>Only the ending can change, until first published</small><div class="a-url-in"><span>${esc(ADM.urlPrefix(r))}</span><input data-slug value="${esc(r.slug || ADM.slug(r.name))}" aria-label="Web address ending" spellcheck="false" autocomplete="off"></div>
        <small class="a-url-prev"><b data-urlprev>${esc(ADM.publicUrl(r))}</b> <button type="button" class="a-ibtn" data-copy="${esc(ADM.publicUrl(r))}" title="Copy link" aria-label="Copy link">${ic('copy', 13)}</button></small></div>`}
      <label class="a-field">Description <small class="a-cnt" data-cnt="desc">${(r.desc || '').length}/240</small><textarea data-r="desc" rows="2" maxlength="240" placeholder="One or two sentences shown on the public page">${esc(r.desc)}</textarea></label>
      <div class="a-g3">${fld(`Start date ${req}`, `<input type="date" data-r="date" value="${r.date || ''}">`)}${fld('End date', `<input type="date" data-r="endDate" value="${r.endDate || ''}" min="${r.date || ''}">`)}
        ${fld('Main category', ADM.categoryField(r.category, 'data-r="category"'))}</div>
      <div class="a-field">Cover photograph <div class="a-cover">${r.cover ? `<img src="${ADM.src(r.cover, true)}" alt="Current cover photograph">` : `<span class="a-cover-none">${ic('image', 20)}</span>`}
        <div class="a-cover-a"><label class="a-btn ghost sm">${ic('upload', 15)}${r.cover ? 'Replace' : 'Upload'}<input type="file" accept="${ADM.UPLOAD.accept}" data-cover hidden></label>
          ${(r.items || []).some(i => i.status === 'Approved') ? `<button type="button" class="a-btn ghost sm" data-coverpick>${ic('photos', 15)}Choose from photos</button>` : ''}
          ${r.cover ? `<button type="button" class="a-link danger-t" data-coverrm>Remove</button>` : ''}</div></div></div>`); };

  S.part = (r) => { const P = r.part, comp = r.kind === 'competition', open = comp && r.ctype === 'open';
    if (open) return sec('cfPart', 'corp', 'user', 'Participation & eligibility', '',
      `<div class="a-field">Eligible participants<div class="a-tgl">${[['public', 'General public'], ['customers', 'Customers'], ['families', 'Employee families'], ['children', 'Children'], ['age', 'Specified age groups']].map(([v, n]) => `<label class="a-tg${P.openAud.includes(v) ? ' on' : ''}"><input type="checkbox" data-oa value="${v}"${P.openAud.includes(v) ? ' checked' : ''}>${n}</label>`).join('')}</div></div>
      ${P.openAud.includes('age') || P.openAud.includes('children') ? `<div class="a-g2">${fld('Minimum age', `<input type="number" min="0" max="120" data-p2="ageMin" value="${esc(P.ageMin)}">`)}${fld('Maximum age', `<input type="number" min="0" max="120" data-p2="ageMax" value="${esc(P.ageMax)}">`)}</div>` : ''}
      ${fld('Eligibility note', `<input data-p2="who" value="${esc(P.who || '')}" placeholder="e.g. Children aged 3–15 of customers and employees">`, '', 'Shown to participants')}`);
    const AUD = [['all', 'All employees'], ['branches', 'All branches'], ['regions', 'Selected regions'], ['selbranches', 'Selected branches'], ['depts', 'Selected departments'], ['ho', 'Head Office'], ['people', 'Authorised employees']];
    const brOpts = ORG.selectable().map(b => [b.branch_id, b.branch_name, (b.region_name || 'Common') + ' · ' + b.branch_code]);   // A–Z, searchable by name, region or code
    return sec('cfPart', 'corp', 'user', 'Participation & eligibility', '',
      `<div class="a-field">Participants<div class="a-tgl r">${AUD.map(([v, n, dis, t]) => `<label class="a-tg${P.aud === v ? ' on' : ''}${dis ? ' dis' : ''}"${t ? ` title="${t}"` : ''}><input type="radio" name="cfaud" data-aud value="${v}"${P.aud === v ? ' checked' : ''}${dis ? ' disabled' : ''}>${n}</label>`).join('')}</div></div>
      ${P.aud === 'regions' ? `<div class="a-field">Regions${msel('regions', ORG.regions().map(g => [String(g.region_id), g.region_name, ORG.countsByRegion()[g.region_id] + ' branches']), P.regions, 'No regions selected')}</div>` : ''}
      ${P.aud === 'selbranches' ? `<div class="a-field">Branches${msel('branchList', brOpts, P.branchList, 'No branches selected')}</div>` : ''}
      ${P.aud === 'depts' ? `<div class="a-field">Departments${msel('deptList', SLIC.DATA.departments.map(d => [d.name, d.name]), P.deptList, 'No departments selected')}</div>` : ''}
      ${P.aud === 'people' ? `<div class="a-field">Authorised employees${picker('people', P.people, 'any', 'Add employees')}</div>` : ''}`); };

  const subChip = st => `<span class="a-mst s-${st === 'Open' ? 'open' : st === 'Closed' ? 'closed' : 'up'}" data-substat>${st}</span>`;
  const subLine = r => { const st = ADM.subStatus(r); return (r.part.online === false ? 'Online submissions are switched off'
    : st === 'Upcoming' ? (r.sub.open ? 'Opens ' + dt(r.sub.open) : 'Set the submission period') : st === 'Open' ? 'Closes ' + dt(r.sub.close) : 'Closed ' + dt(r.sub.close)) + ' · Sri Lanka time'; };
  S.sub = (r) => { const st = ADM.subStatus(r), P = r.part, comp = r.kind === 'competition';
    return sec('cfSub', 'corp', 'clock', 'Submission period', subChip(st),
      `<div class="a-g2">${fld(`Opening date &amp; time ${req}`, `<input type="datetime-local" data-s="open" required value="${r.sub.open || ''}">`)}${fld(`Closing date &amp; time ${req}`, `<input type="datetime-local" data-s="close" required value="${r.sub.close || ''}" min="${r.sub.open || ''}">`)}</div>
      <div class="a-sub-st"><small data-subline>${subLine(r)}</small>
        <label class="a-check sm"><input type="checkbox" data-p2c="online"${P.online !== false ? ' checked' : ''}> Accept online ${comp ? 'entries' : 'submissions'}</label></div>`); };

  S.team = (r) => { const P = r.part, A = P.approval, comp = r.kind === 'competition', n = P.reviewers.length, need = A.mode === 'all' ? Math.max(1, n) : A.mode === 'min' ? +A.min || 1 : 1;
    return sec('cfTeam', 'turq', 'check', comp ? 'Approval team · entry approval' : 'Approval team', '',
      `<div class="a-field">${comp ? 'Entry reviewers' : 'Photo reviewers'} <small>Leave empty to let any reviewer or manager decide</small>${picker('reviewers', P.reviewers, 'review', 'Add reviewers')}</div>
      <div class="a-field">Decision rule${seg('apm', A.mode, [['any', 'Any assigned reviewer'], ['all', 'All assigned reviewers', !n], ['min', 'Minimum approvals', n < 2]])}</div>
      ${A.mode === 'min' ? `<div class="a-g2">${fld('Approvals needed', `<input type="number" min="1" max="${Math.max(1, n)}" data-apmin value="${esc(A.min)}">`)}<span></span></div>` : ''}
      <small class="a-note a-cf-short">${need === 1 ? 'One approval is enough.' : `Needs <b>${need}</b> approvals from different reviewers.`} One rejection rejects it.</small>`); };

  S.judging = (r) => { ADM.J.ensure(r); const J = ADM.J.cfg(r), m = J.method, ss = r.stageState || {}, closedAny = Object.keys(ss).some(k => /^r\d/.test(k) && ss[k].closed) || !!(ss.score || {}).started;
    const mode = m === 'direct' ? 'direct' : (m === 'shortlist' && J.rounds === 2) || m === 'combined' ? 'two' : 'one';
    const rounds = mode === 'direct' ? [] : mode === 'one' ? [{ n: 1, type: m === 'points' ? 'points' : 'shortlist', fixed: false }] : [{ n: 1, type: 'shortlist', fixed: true }, { n: 2, type: m === 'combined' ? 'points' : 'shortlist', fixed: false }];
    const crit = () => { const locked = !!(ss.score || {}).started && !UI.unlock, tot = J.criteria.reduce((s, c) => s + (+c.max || 0), 0);
      return `<div class="a-crt"><div class="a-crt-h"><span>Criterion</span><span>Guideline</span><span>Max</span><span></span></div>
        ${J.criteria.map((c, i) => `<div class="a-crt-r"><input data-cf="name" data-ci="${i}" value="${esc(c.name)}" placeholder="e.g. Creativity" aria-label="Criterion"${locked ? ' disabled' : ''}><input data-cf="desc" data-ci="${i}" value="${esc(c.desc || '')}" placeholder="Short guideline" aria-label="Guideline"${locked ? ' disabled' : ''}><input type="number" min="1" data-cf="max" data-ci="${i}" value="${esc(c.max)}" aria-label="Maximum marks"${locked ? ' disabled' : ''}>
          <span class="a-rowb">${locked ? '' : `<button type="button" data-cmv="${i}:-1" aria-label="Move up"${i ? '' : ' disabled'}>${ic('up', 13)}</button><button type="button" data-cmv="${i}:1" aria-label="Move down"${i < J.criteria.length - 1 ? '' : ' disabled'}>${ic('down', 13)}</button><button type="button" data-crm="${i}" aria-label="Remove">${ic('trash', 13)}</button>`}</span></div>`).join('') || '<p class="a-pp-none">No criteria yet — add the first one.</p>'}
        <div class="a-crt-f">${locked ? `<small>${ic('key', 12)} Locked — judging has started. ${ADM.user.roles.includes('admin') ? '<button type="button" class="a-link" data-junlock>Change criteria (new version)</button>' : ''}</small>` : `<button type="button" class="a-btn ghost sm" data-cadd>${ic('plus', 14)}Add criterion</button>`}<span>Total <b data-crtot>${tot}</b></span></div></div>`; };
    const panel = (x) => x.type === 'points' ? ['scoreJudges', J.scoreJudges] : ['roundJudges.' + (x.n - 1), J.roundJudges[x.n - 1] || []];
    return sec('cfJudge', 'indigo', 'award', 'Selection & judging', '',
      `${closedAny ? `<p class="a-cf-rule warn">${ic('alert', 14)}<span>A judging round is already under way, so the structure is locked. Reopen the round in Judging &amp; Winners first — completed rounds are never changed silently.</span></p>` : ''}
      <div class="a-field">Judging structure${seg('jmode', mode, [['direct', 'Direct winner selection', closedAny], ['one', 'One selection round', closedAny], ['two', 'Two selection rounds', closedAny]])}</div>
      ${rounds.map(x => { const [pk, pl] = panel(x), ru = x.n - 1;
        return `<div class="a-jr"><div class="a-jr-h"><b>Round ${x.n}</b>${x.fixed ? '<span class="a-jr-t">Shortlisting</span>' : seg('jtype', x.type, [['shortlist', 'Shortlisting', closedAny], ['points', 'Points-based judging', closedAny]])}<em class="a-pp-n" title="Assigned">${pl.length}</em></div>
          <div class="a-field">${x.type === 'points' ? 'Judging panel' : 'Selection panel'} <small>Leave empty to use any judge</small>${picker(pk, pl, 'judge', 'Add judges')}</div>
          ${x.type === 'shortlist' ? `<div class="a-g2">${fld('Advancement', `<select data-jv="advance.${ru}">${[['manual', 'Administrator confirms'], ['majority', 'Majority of judges'], ['min', 'Minimum recommendations']].map(([k, t]) => `<option value="${k}"${J.advance[ru] === k ? ' selected' : ''}>${t}</option>`).join('')}</select>`)}
              ${J.advance[ru] === 'min' ? fld('Recommendations needed', `<input type="number" min="1" data-jv="minVotes.${ru}" value="${esc(J.minVotes[ru])}">`) : fld('Shortlist size', `<input type="number" min="1" data-jv="shortlistN.${ru}" value="${esc(J.shortlistN[ru])}" placeholder="Any">`, '', 'Optional')}</div>`
            : `<div class="a-field">Marking criteria${crit()}</div><div class="a-g2">${fld('Minimum qualifying score', `<input type="number" min="0" data-jv="minScore" value="${esc(J.minScore)}" placeholder="None">`, '', 'Optional')}<span></span></div>`}</div>`; }).join('')}
      ${mode !== 'direct' ? `<label class="a-check"><input type="checkbox" data-jc="anonymous"${J.anonymous ? ' checked' : ''}> Anonymous judging <small>Judges see an entry reference and category only.</small></label>` : ''}
      <div class="a-jr fin"><div class="a-jr-h"><b>Final winner confirmation</b><em class="a-pp-n">${(J.confirmers || []).length}</em></div>
        <div class="a-field">Decision makers <small>Leave empty to allow ${J.confirmBy === 'manager' ? 'competition managers' : 'system administrators'}</small>${picker('confirmers', J.confirmers || [], 'confirm', 'Add decision makers')}</div>
        <div class="a-g2">${fld('Winners per category', `<input type="number" min="1" data-jv="winnersN" value="${esc(J.winnersN)}" placeholder="No fixed number">`)}${fld('Winner format', `<select data-jv="winnerMode"><option value="ranked"${J.winnerMode === 'ranked' ? ' selected' : ''}>Ranked (1st, 2nd, 3rd …)</option><option value="equal"${J.winnerMode === 'equal' ? ' selected' : ''}>Equal recognition</option></select>`)}</div>
        <div class="a-field">Award titles<div class="a-chips">${r.awards.map((a, i) => `<span class="a-chip">${esc(a)}<button type="button" data-rmaw="${i}" aria-label="Remove ${esc(a)}">${ic('x', 12)}</button></span>`).join('')}<span class="a-addrow sm"><input data-newaw list="awSug" placeholder="Add award" maxlength="40"><datalist id="awSug">${['Overall Winner', 'First Place', 'Second Place', 'Third Place', 'Merit Award', 'Special Recognition'].filter(a => !r.awards.includes(a)).map(a => `<option value="${a}">`).join('')}</datalist><button type="button" class="a-btn ghost sm" data-addaw>Add</button></span></div></div></div>`); };

  const explainOf = r => { const U = r.uploads, comp = r.kind === 'competition', noun = comp ? 'entries' : 'photographs', max = +r.part.max || 0, C = ADM.activeCats(r), unit = (SCOPES[U.scope] || SCOPES.employee)[0].toLowerCase();
    const totMax = C.reduce((s, c) => s + (+c.max || 0), 0), totMin = C.filter(c => c.required).reduce((s, c) => s + (+c.min || 0), 0);
    return U.mode === 'general' ? (max ? ({ employee: `Each employee can submit a maximum of ${max} ${noun}.`, branch: `Each branch can submit a combined maximum of ${max} ${noun}, however many employees upload.`, department: `Each department can submit a combined maximum of ${max} ${noun}.`, participant: `Each registered participant can submit a maximum of ${max} ${noun}.` })[U.scope] : `No limit on the number of ${noun}.`)
      : `Each ${unit} can submit up to ${totMax} ${noun} across these categories${totMin ? `, including at least ${totMin} in required categories` : ''}. Each category is counted separately.`; };
  S.cats = (r) => { const U = r.uploads, comp = r.kind === 'competition', open = comp && r.ctype === 'open', C = ADM.activeCats(r), sc = scopesFor(r);
    if (!sc.includes(U.scope)) U.scope = sc[0];
    const noun = comp ? 'entries' : 'photographs', unit = SCOPES[U.scope][0].toLowerCase(), max = +r.part.max || 0;
    const used = c => r.items.filter(i => i.cat === c.id && i.status !== 'Rejected').length, totMax = C.reduce((s, c) => s + (+c.max || 0), 0), totMin = C.reduce((s, c) => s + (+c.min || 0), 0);
    const explain = explainOf(r);
    const over = U.mode === 'general' ? overLimit(r, '', max) : C.reduce((n, c) => n + overLimit(r, c.id, +c.max), 0);
    return sec('cfCats', 'sky', 'grid', 'Upload categories &amp; limits', '',
      `<div class="a-cf-row"><div class="a-field">Upload mode${seg('umode', U.mode, [['general', 'General upload'], ['category', 'Category-based upload']])}</div>
        <div class="a-field">Limit applies per${seg('uscope', U.scope, sc.map(k => [k, SCOPES[k][0]]))}</div>
        ${U.mode === 'general' ? fld(`Maximum ${noun}`, `<input type="number" min="1" step="1" data-p2="max" value="${esc(r.part.max || '')}" placeholder="No limit">`, 'a-cf-max') : ''}</div>
      ${U.mode === 'category' ? `<div class="a-ct" role="table"><div class="a-ct-h" role="row"><span>Category</span><span>Min</span><span>Max</span>${open ? '<span>Ages</span>' : '<span>Required</span>'}<span></span></div>
          ${C.map((c, i) => `<div class="a-ct-r" role="row"><input data-cc="name" data-cid="${c.id}" value="${esc(c.name)}" placeholder="Category name" aria-label="Category name">
            <label class="a-ct-n"><small>Min</small><input type="number" min="0" step="1" data-cc="min" data-cid="${c.id}" value="${esc(c.min)}" aria-label="Minimum photographs"></label><label class="a-ct-n"><small>Max</small><input type="number" min="1" step="1" data-cc="max" data-cid="${c.id}" value="${esc(c.max)}" aria-label="Maximum photographs"></label>
            ${open ? `<span class="a-ct-age"><input type="number" min="0" data-cc="ageMin" data-cid="${c.id}" value="${esc(c.ageMin ?? '')}" placeholder="Age" aria-label="Minimum age"><input type="number" min="0" data-cc="ageMax" data-cid="${c.id}" value="${esc(c.ageMax ?? '')}" placeholder="to" aria-label="Maximum age"></span>`
              : `<label class="a-ct-req"><input type="checkbox" data-ccr="${c.id}"${c.required ? ' checked' : ''}><em class="a-m-lbl">Required</em><span>${c.required ? 'Yes' : 'No'}</span></label>`}
            <span class="a-rowb"><button type="button" data-catmv="${i}:-1" aria-label="Move up"${i ? '' : ' disabled'}>${ic('up', 13)}</button><button type="button" data-catmv="${i}:1" aria-label="Move down"${i < C.length - 1 ? '' : ' disabled'}>${ic('down', 13)}</button><button type="button" data-catrm="${c.id}" aria-label="Remove ${esc(c.name)}">${ic('trash', 13)}</button></span>
            <input class="a-ct-note" data-cc="note" data-cid="${c.id}" value="${esc(c.note || '')}" placeholder="Instruction for this category (optional)" aria-label="Category instruction">
            ${used(c) ? `<small class="a-ct-used">${used(c)} ${noun} received</small>` : ''}</div>`).join('') || '<p class="a-pp-none">No categories yet.</p>'}
          <div class="a-crt-f"><button type="button" class="a-btn ghost sm" data-catadd>${ic('plus', 14)}Add category</button><span>Maximum possible total <b data-cattot>${totMax}</b></span></div></div>` : ''}
      <p class="a-cf-rule" data-explain>${ic('info', 14)}<span>${explain}</span></p>
      ${over ? `<p class="a-cf-rule warn">${ic('alert', 14)}<span>${over} ${over === 1 ? unit + ' has' : unit + 's have'} already submitted more than this limit. Nothing is deleted — they cannot upload more until they are back within the allowance.</span></p>` : ''}
      <a class="a-link a-cf-open" href="${ADM.submitHref ? ADM.submitHref(r) : ''}" target="_blank" rel="noopener"${r.id && !r.isNew ? '' : ' hidden'}>${ic('external', 14)} Open the participant submission page</a>`); };

  S.notes = (r) => { const N = r.notes, C = ADM.activeCats(r);
    return sec('cfNotes', 'amber', 'info', 'Submission instructions', '',
      `${N.map((n, i) => `<div class="a-nt t-${n.type === 'important' ? 'important' : 'info'}"><div class="a-nt-h">
          <select data-nf="type" data-ni="${i}" aria-label="Classification">${[['info', 'General'], ['important', 'Important'], ...(['upload', 'rule'].includes(n.type) ? [[n.type, NOTE_T[n.type][0]]] : [])].map(([k, t]) => `<option value="${k}"${n.type === k ? ' selected' : ''}>${t}</option>`).join('')}</select>
          <select data-nvis2="${i}" aria-label="Visibility">${NOTE_VIS.map(([k, t]) => `<option value="${k}"${visKey(n) === k ? ' selected' : ''}>${t}</option>`).join('')}</select>
          ${C.length ? `<select data-nf="cat" data-ni="${i}" aria-label="Category"><option value="">All categories</option>${C.map(c => `<option value="${c.id}"${n.cat === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>` : ''}
          <span class="a-rowb"><button type="button" data-nmv="${i}:-1" aria-label="Move up"${i ? '' : ' disabled'}>${ic('up', 13)}</button><button type="button" data-nmv="${i}:1" aria-label="Move down"${i < N.length - 1 ? '' : ' disabled'}>${ic('down', 13)}</button><button type="button" data-nrm="${i}" aria-label="Remove instruction">${ic('trash', 13)}</button></span></div>
        <textarea data-nf="text" data-ni="${i}" rows="2" placeholder="e.g. Please upload photographs of your branch celebrations." aria-label="Instruction text">${esc(n.text || '')}</textarea></div>`).join('')}
      <button type="button" class="a-btn ghost sm a-nt-add" data-nadd>${ic('plus', 14)}Add instruction</button><small class="a-note">Use **bold**, "- " bullets or "1. " numbered lines.</small>`); };

  /* Photo enhancement (shown under the upload settings; saved as submission_settings_json photo_enhancement_enabled /
     auto_enhance_default / manual_editing_enabled). Art and photography competitions start with originals only. */
  const catsSec = S.cats;
  S.cats = (r, o) => catsSec(r, o) + (() => { const e = PE.settings(r), comp = r.kind === 'competition';
    const box = (k, l, s, dis) => `<label class="a-check a-pe-opt"><input type="checkbox" data-pe-set="${k}"${e[k] ? ' checked' : ''}${dis ? ' disabled' : ''}><span><b>${l}</b><small>${s}</small></span></label>`;
    return sec('cfEnh', 'sky', 'image', 'Photo enhancement', '', `<div class="a-pe-opts">${box('enabled', 'Allow photo enhancement', comp ? 'Switch off when the rules require the original file, unchanged (e.g. artwork or photography judging).' : 'Recommended for event photographs.')}
      ${box('auto', 'Auto Enhance by default', 'Gentle brightness, contrast, colour and warmth, calculated for each photograph. Participants can switch it off.', !e.enabled)}
      ${box('manual', 'Allow manual editing', 'Brightness, contrast, saturation, warmth, rotate and simple crop.', !e.enabled)}</div>
      <p class="a-note">${e.enabled ? 'Editing happens on the participant’s device; only the final photograph is uploaded (at most 2400 px on the long edge).' : 'The original file is uploaded exactly as chosen; no editing tools are shown.'}</p>`); })();
  /* the two-column workspace; `only` limits it to a list of section keys (wizard steps) */
  ADM.configForm = (r, o = {}) => { ADM.ensurePart(r); const comp = r.kind === 'competition', has = k => !o.only || o.only.includes(k);
    /* left: details · participation · submission period; right: instructions · categories · approvals · judging */
    let L = ['general', 'part', 'sub'].filter(has), R = ['notes', 'cats', 'team', ...(comp ? ['judging'] : [])].filter(has);
    if (o.only && o.only.includes('team')) { L = ['notes', 'cats']; R = ['team', ...(comp ? ['judging'] : [])]; }   // wizard step 2: submissions left, approvals right
    else if (o.only && o.only.length > 1) { L = [o.only[0]]; R = o.only.slice(1); }   // wizard step 1: details | participation, period below
    const col = ks => ks.map(k => S[k === 'judging' ? 'judging' : k](r, o) + (k === 'sub' && ADM.linkPanel ? ADM.linkPanel(r, { draft: !!o.isNew }) : '')).join('');
    return `<div class="a-cfg${L.length && R.length ? '' : ' one'}">${L.length ? `<div class="a-cfg-c">${col(L)}</div>` : ''}${R.length ? `<div class="a-cfg-c">${col(R)}</div>` : ''}</div>`; };

  /* ======================= BINDER ======================= */
  ADM.bindConfig = (el, r, changed, redraw, o = {}) => {
    const J = () => ADM.J.cfg(r), P = () => r.part, list = (k) => { const [a, b] = k.split('.'); if (a === 'reviewers' || a === 'people') return P()[a]; if (a === 'confirmers') return (J().confirmers = J().confirmers || []);
      if (a === 'roundJudges') return (J().roundJudges[+b] = J().roundJudges[+b] || []); if (a === 'scoreJudges') return J().scoreJudges; return P()[a]; };
    const cat = id => r.categories.find(c => c.id === id), act = () => ADM.activeCats(r), explain = () => { const x = el.querySelector('[data-explain] span'); if (x) x.textContent = explainOf(r); };
    /* live status chip + inline date errors: the order rule while typing; "required" stays on a field that is still empty */
    const subRefresh = () => { const sp = el.querySelector('#cfSub'); if (!sp) return; sp.querySelector('[data-substat]').outerHTML = subChip(ADM.subStatus(r)); sp.querySelector('[data-subline]').textContent = subLine(r);
      const flagged = [...sp.querySelectorAll('[aria-invalid]')].map(i => i.dataset.s);
      ADM.fieldErrs(sp, [...ADM.periodErrs(r, true).filter(([k, m]) => !r.sub[k] && flagged.includes(k)), ...ADM.periodErrs(r, false)]); };
    const urlUpdate = () => { ADM.lpRefresh && ADM.lpRefresh(el, r); const p = el.querySelector('[data-urlprev]'); if (p) p.textContent = ADM.publicUrl(r); const cp = el.querySelector('[data-copy]'); if (cp) cp.dataset.copy = ADM.publicUrl(r); };
    el.addEventListener('input', e => { const t = e.target, d = t.dataset;
      if (d.r) { r[d.r] = t.value; if (d.r === 'name' && !ADM.urlLocked(r) && !r.slugEdited) { r.slug = ADM.slug(t.value); const s = el.querySelector('[data-slug]'); if (s) s.value = r.slug; urlUpdate(); }
        if (d.r === 'desc') { const c = el.querySelector('[data-cnt=desc]'); if (c) c.textContent = t.value.length + '/240'; } changed(); }
      else if ('slug' in d) { if (ADM.urlLocked(r)) return; const v = t.value.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-'); if (v !== t.value) { const p = t.selectionStart; t.value = v; t.setSelectionRange(p, p); } r.slug = v.replace(/^-|-$/g, ''); r.slugEdited = true; urlUpdate(); changed(); }
      else if (d.s) { r.sub[d.s] = t.value; if (d.s === 'open') { const c = el.querySelector('[data-s=close]'); if (c) c.min = t.value; } subRefresh(); changed(); }
      else if (d.p2) { P()[d.p2] = t.type === 'number' ? (t.value === '' ? '' : +t.value) : t.value; changed(); if (d.p2 === 'max') explain(); }
      else if ('apmin' in d) { P().approval.min = +t.value || ''; changed(); }
      else if (d.cc) { const c = cat(d.cid); c[d.cc] = t.type === 'number' ? (t.value === '' ? '' : +t.value) : t.value; const tt = el.querySelector('[data-cattot]'); if (tt) tt.textContent = act().reduce((s, x) => s + (+x.max || 0), 0); explain(); changed(); }
      else if (d.cf) { const c = J().criteria[+d.ci]; c[d.cf] = t.type === 'number' ? (t.value === '' ? '' : +t.value) : t.value; const tot = el.querySelector('[data-crtot]'); if (tot) tot.textContent = J().criteria.reduce((s, x) => s + (+x.max || 0), 0); changed(); }
      else if (d.jv && t.tagName === 'INPUT') { const [a, b] = d.jv.split('.'); const v = t.value === '' ? '' : +t.value; if (b != null) J()[a][+b] = v; else J()[a] = v; changed(); }
      else if (d.nf && t.tagName !== 'SELECT') { r.notes[+d.ni][d.nf] = t.value; changed(); }
      else if (d.ppq || d.msq) { const k = d.ppq || d.msq; UI.q[k] = { ...(UI.q[k] || {}), t: t.value }; const pos = t.selectionStart; redraw(); const n = el.querySelector(`[data-${d.ppq ? 'ppq' : 'msq'}="${k}"]`); if (n) { n.focus(); n.setSelectionRange(pos, pos); } } });
    el.addEventListener('change', e => { const t = e.target, d = t.dataset;
      if (d.peSet) { r.uploads.enhance = { ...PE.settings(r), [d.peSet]: t.checked }; if (d.peSet === 'enabled' && t.checked && r.kind === 'event') Object.assign(r.uploads.enhance, { auto: true, manual: true }); changed(); redraw(); return; }
      if ('aud' in d) { const v = t.value, p = P(); p.aud = v; p.branches = v === 'regions' ? 'regions' : v === 'selbranches' ? 'branches' : 'all'; p.depts = v === 'depts' ? 'selected' : 'all'; changed(); redraw(); }
      else if ('oa' in d) { const L = P().openAud, i = L.indexOf(t.value); if (t.checked && i < 0) L.push(t.value); if (!t.checked && i >= 0) L.splice(i, 1); changed(); redraw(); }
      else if ('p2c' in d) { P()[d.p2c] = t.checked; subRefresh(); changed(); }
      else if (d.ppv || d.msv) { const L = d.ppv ? list(d.ppv) : P()[d.msv], i = L.indexOf(t.value); if (t.checked && i < 0) L.push(t.value); if (!t.checked && i >= 0) L.splice(i, 1); changed(); redraw(); }
      else if (d.ppd || d.ppb) { const k = d.ppd || d.ppb; UI.q[k] = { ...(UI.q[k] || {}), [d.ppd ? 'd' : 'b']: t.value }; redraw(); }
      else if (d.ccr) { cat(d.ccr).required = t.checked; if (t.checked && !(+cat(d.ccr).min)) cat(d.ccr).min = 1; changed(); redraw(); }
      else if (d.cc === 'unit') { cat(d.cid).unit = t.value; changed(); }
      else if (d.jv && t.tagName === 'SELECT') { const [a, b] = d.jv.split('.'); const v = /^\d+$/.test(t.value) ? +t.value : t.value; if (b != null) J()[a][+b] = v; else J()[a] = v; changed(); redraw(); }
      else if (d.jc) { J()[d.jc] = t.checked; changed(); }
      else if (d.nf && t.tagName === 'SELECT') { r.notes[+d.ni][d.nf] = t.value; changed(); redraw(); }
      else if (d.nvis2) { r.notes[+d.nvis2].vis = NOTE_VIS.find(v => v[0] === t.value)[2].slice(); changed(); }
      else if (d.nvis) { const n = r.notes[+d.nvis], V = n.vis = n.vis || []; if (t.value === 'admin' && t.checked) n.vis = ['admin']; else { const i = V.indexOf(t.value); if (t.checked && i < 0) V.push(t.value); if (!t.checked && i >= 0) V.splice(i, 1); n.vis = n.vis.filter(x => t.value === 'admin' || x !== 'admin'); } changed(); redraw(); }
      else if ('cover' in d) { const f = t.files[0]; if (!f) return; if (!/^image\/(jpeg|png|webp)$/.test(f.type) || f.size > 15e6) { ADM.toast('Please choose a JPG, PNG or WebP image under 15 MB.', 'bad'); return; } ADM.shrink(f, 1600).then(u => { r.cover = u; changed(); redraw(); }); } });
    el.addEventListener('click', async e => { const b = e.target.closest('button,[data-copy]'); if (!b || b.disabled) return; const d = b.dataset, C = J().criteria;
      const mv = (L, s) => { const [i, k] = s.split(':').map(Number), x = L.splice(i, 1)[0]; L.splice(Math.max(0, Math.min(L.length, i + k)), 0, x); };
      if (d.ppopen) { UI.pp.has(d.ppopen) ? UI.pp.delete(d.ppopen) : UI.pp.add(d.ppopen); redraw(); return; }
      if (d.msopen) { UI.ms.has(d.msopen) ? UI.ms.delete(d.msopen) : UI.ms.add(d.msopen); redraw(); return; }
      if (d.copy) return;
      if ('coverpick' in d) { const ph = r.items.filter(i => i.status === 'Approved'); const host = await coverPick(ph); if (host) { r.cover = host; changed(); redraw(); } return; }
      if (d.ctype) { r.ctype = d.ctype; ADM.ensurePart(r); }
      else if (d.pprm) { const L = list(d.pprm), i = L.indexOf(d.v); if (i >= 0) L.splice(i, 1); }
      else if (d.msrm) { const L = P()[d.msrm], i = L.indexOf(d.v); if (i >= 0) L.splice(i, 1); }
      else if ('coverrm' in d) r.cover = '';
      else if (d.apm) { P().approval.mode = d.apm; if (d.apm === 'min' && !(+P().approval.min > 1)) P().approval.min = 2; }
      else if (d.uscope) r.uploads.scope = d.uscope;
      else if (d.umode) { r.uploads.mode = d.umode; if (d.umode === 'category' && !act().length) r.categories.push(newCat(r)); }
      else if (d.jmode) { const j = J(); if (d.jmode === 'direct') j.method = 'direct'; else if (d.jmode === 'one') { j.method = j.method === 'points' ? 'points' : 'shortlist'; j.rounds = 1; } else { j.method = j.method === 'combined' || j.method === 'points' ? 'combined' : 'shortlist'; j.rounds = 2; } }
      else if (d.jtype) { const j = J(), two = (j.method === 'shortlist' && j.rounds === 2) || j.method === 'combined'; j.method = two ? (d.jtype === 'points' ? 'combined' : 'shortlist') : (d.jtype === 'points' ? 'points' : 'shortlist'); if (!two) j.rounds = 1; if (d.jtype === 'points' && !C.length) C.push({ id: 'k' + Date.now().toString(36), name: '', desc: '', max: 10, weight: '', cat: '' }); }
      else if ('cadd' in d) C.push({ id: 'k' + Date.now().toString(36), name: '', desc: '', max: 10, weight: '', cat: '' });
      else if (d.crm) C.splice(+d.crm, 1);
      else if (d.cmv) mv(C, d.cmv);
      else if ('junlock' in d) { const why = await ADM.confirm('Change criteria after judging started?', '<p>Existing scores are kept exactly as submitted and labelled with their version — nothing is recalculated.</p><label class="a-field">Reason <i class="req">*</i><textarea data-val rows="2"></textarea></label>', 'Create new version', 'danger');
        if (!why || !String(why).trim()) return; const j = J(); j.history.unshift({ at: new Date().toISOString(), who: ADM.user.name, reason: String(why).trim(), v: j.version + 1, before: JSON.parse(JSON.stringify(j.criteria)) }); j.version++; UI.unlock = true; ADM.store.log(`Unlocked marking criteria (version ${j.version}) — ${String(why).trim()}`, r); }
      else if ('catadd' in d) r.categories.push(newCat(r));
      else if (d.catmv) { const A = act(); mv(A, d.catmv); r.categories = [...A, ...r.categories.filter(c => c.archived)]; }
      else if (d.catrm) { const c = cat(d.catrm), n = r.items.filter(i => i.cat === c.id).length;
        if (n) { if (!(await ADM.confirm(`Archive “${esc(c.name)}”?`, `<p>${n} ${r.kind === 'event' ? 'photographs are' : 'entries are'} filed under this category, so it is archived instead of deleted: it closes for new uploads and its items keep their category.</p>`, 'Archive category', 'danger'))) return; c.archived = true; ADM.store.log('Archived upload category ' + c.name, r); }
        else r.categories = r.categories.filter(x => x !== c); }
      else if ('addaw' in d) { const i = el.querySelector('[data-newaw]'), v = i.value.trim(); if (!v || r.awards.includes(v)) return; r.awards.push(v); }
      else if (d.rmaw) r.awards.splice(+d.rmaw, 1);
      else if ('nadd' in d) r.notes.push({ id: 'n' + Date.now().toString(36), title: '', text: '', type: 'info', vis: ['upload'], cat: '' });
      else if (d.nrm) r.notes.splice(+d.nrm, 1);
      else if (d.nmv) mv(r.notes, d.nmv);
      else return;
      changed(); redraw(); });
  };
  /* Copy link — anywhere in the admin */
  document.addEventListener('click', async e => { const b = e.target.closest('[data-copy]'); if (!b) return; e.preventDefault(); try { await navigator.clipboard.writeText(b.dataset.copy); ADM.toast('Link copied.'); } catch (x) { ADM.toast('Copy this link: ' + esc(b.dataset.copy), 'warn'); } });
  const newCat = r => ({ id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4), name: '', type: 'Other', min: 0, max: r.kind === 'competition' ? 1 : 5, required: false, note: '', ageMin: '', ageMax: '' });
  const coverPick = photos => new Promise(res => { const d = document.createElement('div'); d.className = 'a-modal-bg adm';
    d.innerHTML = `<div class="a-modal wide" role="dialog" aria-modal="true" aria-label="Choose a cover photograph"><h3>Choose a cover photograph</h3><div class="a-cvp">${photos.map(i => `<button type="button" data-m="${esc(i.media)}"><img src="${ADM.src(i.media, true)}" alt="${esc(i.desc || i.title || 'Approved photograph')}" loading="lazy"></button>`).join('')}</div><div class="a-modal-act"><button class="a-btn ghost" data-x>Cancel</button></div></div>`;
    d.onclick = e => { const b = e.target.closest('[data-m],[data-x]'); if (e.target === d || (b && 'x' in b.dataset)) { d.remove(); res(null); } else if (b) { d.remove(); res(b.dataset.m); } };
    document.body.appendChild(d); });

  /* ======================= VALIDATION (create + edit) ======================= */
  ADM.validate = (r, strict) => { ADM.ensurePart(r); const e = [], P = r.part, comp = r.kind === 'competition', One = comp ? 'competition' : 'event', inter = !comp || r.ctype === 'internal';
    if (!(r.name || '').trim()) e.push(['name', 'Please enter a name.']);
    if ((r.category || '').trim()) { const ce = ADM.categoryError(r.category, (ADM.store.get(r.kind, r.id) || {}).category); if (ce) e.push(['category', ce]); }
    if (strict && !r.date) e.push(['date', 'Please choose a start date.']);
    if (r.date && r.endDate && r.endDate < r.date) e.push(['date', 'The end date cannot be before the start date.']);
    const slug = ADM.urlLocked(r) ? r.url.slug : (r.slug || ADM.slug(r.name));
    if (!ADM.urlLocked(r)) { if (strict && !slug) e.push(['slug', 'Please enter a web address.']); else if (slug && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) e.push(['slug', 'The web address can use lowercase letters, numbers and single hyphens only.']);
      else if (slug && ADM.store.all().some(x => !(x.kind === r.kind && x.id === r.id && !r.isNew) && routeOf(x) === routeOf(r) && (ADM.urlLocked(x) ? x.url.slug : x.slug || x.id) === slug)) e.push(['slug', `${ADM.urlPrefix(r)}${slug} is already in use. Please choose another ending.`]); }
    e.push(...ADM.periodErrs(r, strict));
    if (inter && strict) { if (P.aud === 'selbranches' && !P.branchList.length) e.push(['branches', 'Choose at least one branch.']); if (P.aud === 'depts' && !P.deptList.length) e.push(['depts', 'Choose at least one department.']);
      if (P.aud === 'regions' && !P.regions.length) e.push(['regions', 'Choose at least one region.']); if (P.aud === 'people' && !P.people.length) e.push(['branches', 'Add at least one authorised employee.']); }
    if (!inter && strict && !P.openAud.length) e.push(['branches', 'Choose who can enter.']);
    if (P.ageMin !== '' && P.ageMax !== '' && +P.ageMax < +P.ageMin) e.push(['branches', 'The maximum age cannot be lower than the minimum age.']);
    const A = P.approval; if (A.mode === 'min' && (!(+A.min >= 1) || +A.min > P.reviewers.length)) e.push(['team', `Approvals needed must be between 1 and the ${P.reviewers.length} assigned reviewers.`]);
    if (A.mode === 'all' && !P.reviewers.length) e.push(['team', 'Assign reviewers, or choose “Any assigned reviewer”.']);
    if (r.uploads.mode === 'category') { const C = ADM.activeCats(r), names = C.map(c => (c.name || '').trim().toLowerCase());
      if (!C.length) e.push(['cats', 'Add at least one upload category, or switch to General upload.']);
      if (names.some(n => !n)) e.push(['cats', 'Every category needs a name.']);
      if (names.some((n, i) => n && names.indexOf(n) !== i)) e.push(['cats', 'Category names must be different.']);
      C.forEach(c => { const mx = +c.max, mn = c.min === '' ? 0 : +c.min, nm = c.name || 'A category';
        if (!Number.isInteger(mx) || mx < 1) e.push(['cats', `${nm}: maximum photos must be a whole number of at least 1.`]);
        else if (!Number.isInteger(mn) || mn < 0) e.push(['cats', `${nm}: minimum photos must be a whole number (0 or more).`]);
        else if (mn > mx) e.push(['cats', `${nm}: the minimum cannot be more than the maximum.`]);
        if (c.ageMin !== '' && c.ageMax !== '' && c.ageMin != null && c.ageMax != null && +c.ageMax < +c.ageMin) e.push(['cats', `${nm}: the age range is reversed.`]); }); }
    else if (P.max !== '' && P.max != null && !(Number.isInteger(+P.max) && +P.max >= 1)) e.push(['cats', 'Maximum photographs must be a positive whole number.']);
    if (r.uploads.mode === 'category') ADM.activeCats(r).filter(c => c.required && !(+c.min >= 1)).forEach(c => e.push(['cats', `${c.name || 'A required category'}: a required category needs a minimum of at least 1.`]));
    if (r.notes.some(n => !(n.text || '').trim())) e.push(['notes', 'Every instruction needs some text (or remove it).']);
    if (comp && ADM.validateJudging && (strict || r.judging)) e.push(...ADM.validateJudging(r));
    return e; };
  ADM.errBox = err => err.length ? `<div class="a-err" role="alert"><b>Please check:</b><ul>${err.map(([, m]) => `<li>${m}</li>`).join('')}</ul></div>` : '';
})();
