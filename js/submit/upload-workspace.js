/* SLIC General — shared participant submission components (public open-competition page + Employee Uploads portal)
     SUW.header(r, o)        SubmissionHeader: logo (public pages) · title · description · deadline + status · cover; event theme
     SUW.progress(steps, i)  SubmissionProgress: compact step indicator
     SUW.gate(r)             before-opening / closed / online-off screen (View Gallery only when published)
     SUW.eligible(r, w)      participation rule for an employee (open competitions: always eligible)
     SUW.mount(el, o)        the photography workspace: "Your Photographs" (one toolbar, category chips, photo grid; ≈75%) |
                             sticky summary panel (≈25%): person · allowance ring · category rows · instructions · consent ·
                             readiness status · Submit button (o.bar, the old bottom bar, is emptied and hidden)
     SUW.success(el, o)      SubmissionSuccess
   Rules come from the saved settings (admin-config.js): submission window, participation, general / category uploads,
   age-ranged categories, minimums, per employee / branch / department / participant limits (ADM.uploadCheck — counted from the
   stored submissions and re-checked immediately before each file is saved), participant instructions (admin notes never shown).
   Every upload is stored as Pending; nothing is approved or published by submitting.
   Photo enhancement (js/photo-editor.js, when the record allows it): Auto Enhance on selection, bulk toolbar, per-photograph
   editor; the accepted file is produced locally by PE.exportFile just before it is submitted.
   PROTOTYPE: files are stored in this browser through ADM.store (a server must repeat every check). */
(function () {
  const { esc, ic, fmt } = ADM, UP = ADM.UPLOAD;
  const when = v => v ? fmt(v.slice(0, 10)) + (v.slice(11, 16) ? `, ${v.slice(11, 16)}` : '') : '';   // the time only when one is set
  const size = b => b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.round(b / 1e3) + ' KB';
  const isOpenComp = r => r.kind === 'competition' && r.ctype === 'open';
  const noun = (r, n) => r.kind === 'event' ? (n === 1 ? 'photograph' : 'photographs') : (n === 1 ? 'entry' : 'entries');
  const status = r => r.part && r.part.online === false ? 'Off' : ADM.subStatus(r);
  const theme = r => { const T = ADM.lookTheme ? ADM.lookTheme((r.look) || { mode: 'default' }) : {}, acc = T.btnBg && !/gradient/.test(T.btnBg) ? T.btnBg : '#0E7FA8';
    return { acc, bg: T.bg || 'linear-gradient(110deg,#D9F1FA,#F7FAFC)', title: T.title || '#0B3A52', sub: T.sub || '#4E6977', eye: T.eye || '#146C91', img: !!(r.look && r.look.mode === 'image' && r.look.image) }; };
  const unitName = (r, w) => ({ employee: w.by, participant: w.by, branch: `${w.branch} branch`, department: w.dept ? `${w.dept} department` : 'No department' })[r.uploads.scope] || w.by;
  const catsOf = (r, w) => r.uploads.mode === 'category' ? ADM.eligibleCats(r, w && w.age) : [];
  const ageRanged = r => ADM.activeCats(r).length > 0 && ADM.activeCats(r).every(c => c.ageMin !== '' && c.ageMin != null);

  const eligible = (r, w) => { const P = r.part; if (isOpenComp(r)) return { ok: true };
    const bid = ORG.idOf(w.branchId || w.branch), reg = ORG.regionOf(bid);              // the employee's branch from the employee master data, by id
    const ok = { all: true, branches: ORG.isOfficial(bid), selbranches: (P.branchList || []).map(v => ORG.idOf(v) || v).includes(bid), depts: (P.deptList || []).includes(w.dept), ho: w.branch === 'Head Office', people: (P.people || []).includes(w.by),
      regions: !!reg && (P.regions || []).map(String).includes(String(reg.region_id)) }[P.aud || 'all'];
    return ok === false ? { ok: false, msg: `This ${r.kind === 'event' ? 'event' : 'competition'} is open to ${({ branches: 'branch teams', selbranches: 'selected branches', regions: 'selected regions', depts: 'selected departments', ho: 'Head Office', people: 'authorised employees' })[P.aud]} only.` } : { ok: true }; };
  const allowance = (r, w) => { if (!w) return null; if (r.uploads.mode === 'category') { let used = 0, max = 0; catsOf(r, w).forEach(c => { const k = ADM.uploadCheck(r, w, c.id); used += k.used; max += k.max; }); return { used, max, left: Math.max(0, max - used) }; }
    const k = ADM.uploadCheck(r, w); return k.max && k.max !== Infinity ? { used: k.used, max: k.max, left: k.left } : { used: k.used, max: 0, left: Infinity }; };

  /* ---------- SubmissionHeader ---------- */
  const header = (r, o = {}) => { const T = theme(r), s = status(r);
    const st = s === 'Open' ? ['open', 'Open for submissions', r.sub.close ? 'Closes ' + when(r.sub.close) : ''] : s === 'Upcoming' ? ['up', 'Upcoming', 'Opens ' + when(r.sub.open)] : s === 'Off' ? ['closed', 'Not accepting online entries', ''] : ['closed', 'Closed', r.sub.close ? 'Closed ' + fmt(r.sub.close) : ''];
    return `<header class="suw-hd2" style="--hd-bg:${esc(T.bg)};--acc:${T.acc};--hd-title:${T.title};--hd-sub:${T.sub}">
      ${o.logo ? `<a class="suw-logo" href="${o.logoHref || '#/'}" aria-label="SLIC General"><img src="images/branding/slic-logo.png" alt="SLIC General"></a>` : ''}
      ${r.cover ? `<img class="suw-hd-cov" src="${esc(ADM.src(r.cover, true))}" alt="">` : `<span class="suw-hd-cov none">${ic('image', 24)}</span>`}
      <div class="suw-hd-t"><small class="suw-hd-k">${r.kind === 'event' ? 'Event photographs' : isOpenComp(r) ? 'Open competition' : 'Internal competition'}</small><h1>${esc(r.name)}</h1>${r.desc ? `<p>${esc(r.desc)}</p>` : ''}
        <div class="suw-hd-m"><span class="suw-st s-${st[0]}"><i></i>${st[1]}</span>${st[2] ? `<span class="suw-dl2">${ic('clock', 14)}${st[2]}</span>` : ''}${o.meta || ''}</div></div>
      ${o.side || ''}</header>`; };
  /* ---------- SubmissionProgress ---------- */
  const progress = (steps, cur) => `<nav class="suw-prog" aria-label="Progress"><ol>${steps.map((s, i) => `<li class="${i < cur ? 'done' : i === cur ? 'on' : ''}"${i === cur ? ' aria-current="step"' : ''}><span>${i < cur ? ic('check', 13) : i + 1}</span><b>${s}</b></li>`).join('')}</ol></nav>`;

  const note = n => `<div class="suw-note${n.type === 'important' ? ' imp' : ''}">${ic(n.type === 'important' ? 'alert' : n.type === 'rule' ? 'award' : n.type === 'upload' ? 'upload' : 'info', 15)}<div>${n.title ? `<b>${esc(n.title)}</b>` : ''}${ADM.fmtNote(n.text)}</div></div>`;
  /* ---------- availability screens ---------- */
  const gate = r => { const s = status(r), notes = ADM.notesFor(r, 'upload');
    const m = s === 'Upcoming' ? ['clock', 'Submissions open soon', `Opens on ${when(r.sub.open)} (Sri Lanka time).`, '']
      : s === 'Closed' ? ['check', 'Submissions are now closed', `They closed on ${when(r.sub.close)}. Thank you to everyone who took part.`, r.pub === 'Published' ? `<a class="suw-btn" href="${ADM.publicHref(r)}">${ic('photos', 16)}View Gallery</a>` : '']
      : ['info', 'Online submissions are not being accepted', 'Please contact the organisers.', ''];
    return `<div class="suw-gate"><section class="suw-gate-c"><span class="suw-gate-ic">${ic(m[0], 26)}</span><h2>${m[1]}</h2><p>${m[2]}</p>${m[3]}</section>
      ${s === 'Upcoming' && notes.length ? `<section class="suw-card suw-gate-n"><h3>Submission guidelines</h3>${notes.map(note).join('')}</section>` : ''}</div>`; };

  /* ---------- the workspace ---------- */
  function mount(el, o) { const r0 = o.r, w = o.w, catMode = r0.uploads.mode === 'category';
    const S = { files: [], consent: {}, busy: false, cat: o.cat || '', view: null, enh: null, enhStop: false };
    const PC = () => PE.settings(R());                                   // photo enhancement rules of this event / competition
    const R = () => ADM.ensurePart(ADM.store.get(r0.kind, r0.id) || r0);
    const cats = () => catsOf(R(), w), exclusive = ageRanged(r0) && !!w.age;
    const check = c => ADM.uploadCheck(R(), w, c || undefined);
    const live = f => !['bad', 'done'].includes(f.state);
    const selIn = c => S.files.filter(f => live(f) && (f.cat || '') === (c || '')).length;
    const pickCat = () => { const C = cats(); if (!catMode) return ''; if (S.cat && C.some(c => c.id === S.cat)) return S.cat; const free = C.find(c => check(c.id).left > 0) || C[0]; return free ? free.id : ''; };
    S.cat = pickCat();
    const single = () => { const k = check(S.cat); return k.max === 1 || (catMode && (ADM.activeCats(R()).find(c => c.id === S.cat) || {}).max == 1); };
    /* employee uploads (events, internal competitions) need no consent; the open competition page passes its own (o.consents) */
    const consents = o.consents || (isOpenComp(r0) ? [['pub', 'I consent to this entry being published in the SLIC General gallery if selected.'], ['own', 'This is my own original work.']] : []);
    const problems = () => { const r = R(), out = [], ready = S.files.filter(f => f.state === 'ready');
      if (ADM.subStatus(r) !== 'Open' || r.part.online === false) out.push('Submissions are not open.');
      if (catMode && !cats().length) out.push('No categories are open to this participant.');
      if (!ready.length) out.push(S.files.some(f => f.state === 'reading') ? 'Preparing your files…' : `Add ${single() ? 'your ' + (r.kind === 'event' ? 'photograph' : 'artwork') : noun(r, 2)} to continue.`);
      [...new Set(ready.map(f => f.cat))].forEach(c => { const k = check(c), n = selIn(c); if (k.max && k.max !== Infinity && n > k.left) out.push(k.left ? `${catMode ? (ADM.activeCats(r).find(x => x.id === c) || {}).name + ': ' : ''}only ${k.left} more allowed — remove ${n - k.left}.` : (k.msg || 'Limit reached.')); });
      const missing = consents.filter(([k]) => !S.consent[k]).length; if (missing) out.push(`Tick the ${missing === 1 ? 'consent box' : missing + ' consent boxes'} to submit.`);
      return [...new Set(out)]; };

    const picker = (label, cls = '', multi = true) => `<label class="suw-btn ${cls}">${ic('photos', 17)}<span>${label}</span><input type="file" accept="${UP.accept}"${multi ? ' multiple' : ''} data-up hidden${S.busy ? ' disabled' : ''}></label>
      <label class="suw-btn ghost suw-cam ${cls}">${ic('camera', 17)}<span>Take Photo</span><input type="file" accept="image/*" capture="environment" data-up hidden${S.busy ? ' disabled' : ''}></label>`;
    const catChips = () => { const C = cats(); if (!catMode) return '';
      if (!C.length) return `<div class="suw-note imp">${ic('alert', 15)}<div>No categories are open to this participant${w.age ? ` (age ${esc(w.age)})` : ''}.</div></div>`;
      if (exclusive && C.length === 1) { const k = check(C[0].id); return `<div class="suw-cat1">${ic('award', 15)}<span>Category <b>${esc(C[0].name)}</b></span><small>${k.used} of ${k.max} submitted</small></div>`; }
      return `<div class="suw-cats" role="radiogroup" aria-label="Category">${C.map(c => { const k = check(c.id), n = selIn(c.id), full = k.max && k.used >= k.max, on = S.cat === c.id;
        return `<button type="button" role="radio" aria-checked="${on}" class="suw-chip${on ? ' on' : ''}${full ? ' full' : ''}" data-cat="${esc(c.id)}"${S.busy ? ' disabled' : ''}><b>${esc(c.name)}${c.required ? '<i class="req" title="Required">*</i>' : ''}</b><small>${full ? 'Limit reached' : `${k.used + n} of ${k.max}${n ? ' incl. selected' : ''}`}</small></button>`; }).join('')}</div>`; };
    /* the shared photograph card (PE.card): photo opens the editor (or the viewer), caption below; no file sizes */
    const tile = (f, flat) => { const editable = PC().manual && f.state === 'ready', catName = catMode && f.cat && cats().length > 1 ? (ADM.activeCats(R()).find(x => x.id === f.cat) || {}).name || '' : '';
      return PE.card(f, { cfg: PC(), flat, locked: S.busy || !!S.enh, open: editable ? 'Edit' : 'View', removable: live(f) && f.state !== 'sending' && !S.busy,
        progress: f.state === 'sending' ? 60 : null, caption: { show: f.state === 'ready' && o.captions !== false, value: f.title },
        note: f.state === 'bad' ? { text: f.err, bad: true } : f.state === 'reading' ? { text: 'Preparing…' } : f.state === 'sending' ? { text: 'Uploading…' } : catName ? { text: catName } : null,
        actions: f.state === 'bad' && f.retry ? `<button type="button" class="suw-link" data-retry="${f.id}">${ic('undo', 13)}Retry</button>` : '' }); };
    const area = () => { const r = R(), one = single(), mine = S.files.filter(f => (f.cat || '') === (catMode ? S.cat : '') || f.state === 'bad'), k = check(S.cat), any = S.files.length, art = r.kind === 'event' ? 'Photos' : 'Artwork';
      if (catMode && !cats().length) return '';
      if (catMode && k.max && k.used >= k.max && !selIn(S.cat)) return `<div class="suw-drop done">${ic('check', 28)}<b>You have reached the limit for this category</b><small>${k.used} of ${k.max} submitted</small></div>`;
      if (one) { const f = mine.find(live) || mine[0];
        return f ? `<div class="suw-single"><button type="button" class="suw-single-im" data-open="${f.id}"${f.thumb ? '' : ' disabled'}>${f.thumb ? `<img src="${PE.cardSrc(f)}" alt="Your selected artwork">${PE.badge(f)}` : ic('image', 30)}</button>
            ${PE.toolbar(f.state === 'ready' && S.enh ? [f] : [], PC(), S.enh)}<div class="suw-single-i">${tile(f, true)}${!S.busy && f.state !== 'sending' ? `<span class="suw-single-a">${picker('Replace', 'ghost sm', false)}</span>` : ''}</div></div>`
          : `<div class="suw-drop" id="suwDrop">${ic('cloud', 36)}<b>Add your ${r.kind === 'event' ? 'photograph' : 'artwork'}</b><span class="suw-drop-a">${picker('Choose ' + art, '', false)}</span><small>${UP.label} · up to ${UP.maxMB} MB · at least ${UP.minPx} px</small></div>`; }
      const add = `<label class="pe-add">${ic('plus', 16)}<span>Add Photos</span><input type="file" accept="${UP.accept}" multiple data-up hidden${S.busy ? ' disabled' : ''}></label><label class="pe-add cam">${ic('camera', 16)}<span>Take Photo</span><input type="file" accept="image/*" capture="environment" data-up hidden${S.busy ? ' disabled' : ''}></label>`;
      return `${any ? `${PE.toolbar(S.files.filter(f => f.state === 'ready'), PC(), S.enh, { lead: S.busy ? '' : add })}<div class="suw-grid">${S.files.map(f => tile(f)).join('')}</div>`
        : `<div class="suw-drop" id="suwDrop">${ic('cloud', 36)}<b><span class="suw-dsk">Drag and drop your ${noun(r, 2)} here</span><span class="suw-mob">Add your ${noun(r, 2)}</span></b><span class="suw-drop-a">${picker('Choose ' + art)}</span><small>${UP.label} · up to ${UP.maxMB} MB each</small></div>`}`; };
    /* allowance across the whole submission (all categories when uploads are category-based) */
    const totals = () => { if (catMode) { let max = 0, used = 0, sel = 0; cats().forEach(c => { const k = check(c.id); max += +k.max || 0; used += k.used || 0; sel += selIn(c.id); }); return { max, used, sel }; }
      const k = check(''); return { max: k.max && k.max !== Infinity ? k.max : 0, used: k.used || 0, sel: selIn('') }; };
    const ring = (max, used, sel) => { const R0 = 30, C = 2 * Math.PI * R0, seg = (v, off, cls) => v > 0 ? `<circle class="${cls}" r="${R0}" cx="40" cy="40" stroke-dasharray="${(v / max) * C} ${C}" stroke-dashoffset="${-off / max * C}"/>` : '';
      const u = Math.min(used, max), s = Math.min(sel, max - u), over = used + sel > max;
      return `<svg class="suw-ring${over ? ' over' : ''}" viewBox="0 0 80 80" aria-hidden="true"><circle class="bg" r="${R0}" cx="40" cy="40"/>${seg(u, 0, 'u')}${seg(s, u, 's')}</svg>`; };
    const who = () => { const r = R();
      if (isOpenComp(r) && o.summary) return `<div class="suw-who2">${typeof o.summary === 'function' ? o.summary() : o.summary}</div>`;
      const ini = String(w.by || '?').split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase();
      return `<div class="suw-me"><i class="suw-av">${esc(ini)}</i><span><b>${esc(w.by || 'Participant')}</b><small>${[w.branch, w.dept].filter(Boolean).map(esc).join(' · ') || (isOpenComp(r) ? 'Participant' : '')}</small></span></div>`; };
    const sumA = () => { const r = R(), t = totals(), left = Math.max(0, t.max - t.used - t.sel), over = t.max && t.used + t.sel > t.max, unit = ['branch', 'department'].includes(r.uploads.scope) ? ` by ${esc(unitName(r, w))}` : '';
      const allow = t.max ? `<div class="suw-allow2${over ? ' over' : t.used >= t.max ? ' full' : ''}">${ring(t.max, t.used, t.sel)}<div class="suw-allow2-n"><b>${left}</b><small>${over ? 'over the limit' : 'left after these'}</small></div>
          <dl class="suw-legend"><div><dt>Maximum allowance</dt><dd>${t.max}</dd></div><div class="u"><dt><i></i>Previously submitted${unit}</dt><dd>${t.used}</dd></div><div class="s"><dt><i></i>Currently selected</dt><dd>${t.sel}</dd></div><div class="l"><dt><i></i>Remaining after submission</dt><dd>${left}</dd></div></dl></div>
          <span class="suw-hbar${over ? ' over' : ''}" aria-hidden="true"><i class="u" style="width:${Math.min(100, t.used / t.max * 100)}%"></i><i class="s" style="width:${Math.max(0, Math.min(100 - t.used / t.max * 100, t.sel / t.max * 100))}%"></i></span>`
        : `<p class="suw-nolim">${ic('check', 14)}No upload limit · ${t.used} submitted${t.sel ? ` · ${t.sel} selected` : ''}</p>`;
      const C = catMode ? cats() : [];
      const rows = C.length > 1 || (C.length === 1 && !exclusive) ? `<div class="suw-catl"><h4>Categories</h4>${C.map((c, i) => { const k = check(c.id), n = selIn(c.id), mx = +k.max || 0, lf = Math.max(0, mx - k.used - n);
          return `<button type="button" class="suw-catr h${i % 5}${S.cat === c.id ? ' on' : ''}" data-cat="${esc(c.id)}"${S.busy ? ' disabled' : ''}><span class="suw-catr-t"><b>${esc(c.name)}${c.required ? '<i class="req" title="Required">*</i>' : ''}</b><em>${n} selected · ${lf} left</em></span><span class="suw-catr-n">${k.used + n}/${mx}</span>
            <span class="suw-hbar sm"><i class="u" style="width:${mx ? Math.min(100, k.used / mx * 100) : 0}%"></i><i class="s" style="width:${mx ? Math.max(0, Math.min(100 - k.used / mx * 100, n / mx * 100)) : 0}%"></i></span></button>`; }).join('')}</div>` : '';
      return `${who()}<div class="suw-allowc2"><h3>${C.length === 1 && exclusive ? esc(C[0].name) : 'Submission allowance'}</h3>${allow}</div>${rows}`; };
    /* readiness: one short status line */
    const readiness = () => { const r = R(), P = problems(), t = totals();
      if (S.busy) return ['busy', 'Uploading…'];
      if (S.enh || S.files.some(f => f.state === 'reading')) return ['busy', 'Photograph processing in progress'];
      if (ADM.subStatus(r) !== 'Open' || r.part.online === false) return ['bad', 'Submission closed'];
      if (t.max && t.used >= t.max && !t.sel) return ['warn', 'Submission limit reached'];
      if (P.length) return ['warn', /limit|allowed|remove/i.test(P[0]) ? 'Submission limit reached' : 'Additional information required', P[0]];
      return ['ok', 'Ready to submit']; };
    const sumB = () => { const r = R(), C = catMode ? (ADM.activeCats(r).find(c => c.id === S.cat) || null) : null, notes = ADM.notesFor(r, 'upload').filter(n => n.type !== 'important' && n.type !== 'rule'), cnotes = C ? ADM.notesFor(r, 'upload', C.id) : [], rules = (r.notes || []).filter(n => n.type === 'rule' && !(n.vis || []).includes('admin') && (n.text || '').trim());
      const crules = C && (C.required || +C.min > 1 || C.note || (C.ageMin !== '' && C.ageMin != null)) ? `<ul class="suw-rules">${C.required ? `<li>${ic('alert', 13)}${esc(C.name)}: required category${+C.min > 1 ? ` · at least ${C.min}` : ''}</li>` : ''}${C.ageMin !== '' && C.ageMin != null ? `<li>${ic('user', 13)}Ages ${C.ageMin}–${C.ageMax}</li>` : ''}${C.note ? `<li>${ic('info', 13)}${esc(C.note)}</li>` : ''}</ul>` : '';
      const instr = notes.length || cnotes.length || crules ? `<div class="suw-instr"><h4>${ic('info', 15)}Submission instructions</h4>${crules}${[...cnotes, ...notes].slice(0, 2).map(note).join('')}${notes.length + cnotes.length > 2 ? `<details class="suw-more"><summary>${notes.length + cnotes.length - 2} more</summary>${[...cnotes, ...notes].slice(2).map(note).join('')}</details>` : ''}</div>` : '';
      const cons = consents.length ? `<div class="suw-consent2"><h4>Consent</h4>${consents.map(([key, t]) => `<label class="suw-chk"><input type="checkbox" data-consent="${key}"${S.consent[key] ? ' checked' : ''}${S.busy ? ' disabled' : ''}><span>${esc(t)}</span></label>`).join('')}
          <details class="suw-terms"><summary>Terms &amp; privacy</summary>${rules.map(note).join('')}<p>Your details are used only to manage this ${r.kind === 'event' ? 'event' : 'competition'} and are never shown publicly. Entries are reviewed by the organisers before anything is published.</p></details></div>` : '';
      const n = S.files.filter(f => f.state === 'ready').length, [tone, label, detail] = readiness(), ok = tone === 'ok';
      const prog = S.busy ? (() => { const tot = S.files.filter(f => f.run).length, dn = S.files.filter(f => f.run && ['done', 'bad'].includes(f.state)).length; return `<span class="suw-hbar up"><i class="s" style="width:${Math.round(dn / Math.max(1, tot) * 100)}%"></i></span><small class="suw-upn">Uploading ${Math.min(tot, dn + 1)} of ${tot}…</small>`; })() : '';
      const lbl = (typeof o.submitLabel === 'function' ? o.submitLabel(n) : o.submitLabel) || (n ? `Submit ${n} ${r.kind === 'event' ? (n === 1 ? 'Photo' : 'Photos') : (n === 1 ? 'Entry' : 'Entries')}` : 'Submit for Approval');
      return `${instr}${cons}<div class="suw-go2"><p class="suw-status t-${tone}" role="status">${ic(ok ? 'check' : tone === 'busy' ? 'clock' : 'info', 15)}<span><b>${esc(label)}</b>${detail && detail !== label ? `<small>${esc(detail)}</small>` : ''}</span></p>${prog}
        <button type="button" class="suw-submit" data-send${ok ? '' : ' aria-disabled="true"'}${S.busy ? ' disabled' : ''}>${ic('upload', 18)}<span>${esc(lbl)}</span></button>
        ${o.onPrev && !S.busy ? `<button type="button" class="suw-back" data-prev>${ic('back', 15)}Back to participant details</button>` : ''}</div>`; };

    const draw = () => { const r = R(), imp = ADM.notesFor(r, 'upload').filter(n => n.type === 'important'), n = S.files.filter(live).length;
      el.innerHTML = `<div class="suw-ws2"><section class="suw-ph" id="suwPh" aria-label="${r.kind === 'event' ? 'Photographs' : 'Entries'}">
          <div class="suw-ph-h"><h2>${r.kind === 'event' ? 'Your Photographs' : single() ? 'Your Entry' : 'Your Entries'}</h2>${n ? `<span class="suw-ph-n">${n} selected</span>` : ''}</div>
          ${catChips()}${imp.map(note).join('')}${area()}</section>
        <aside class="suw-sum" aria-label="Submission summary"><section class="suw-sumA">${sumA()}</section><section class="suw-sumB">${sumB()}</section></aside></div>`;
      drawBar(); bindDrop(); };
    /* the old bottom bar is no longer used: Submit lives in the summary panel */
    const drawBar = () => { if (o.bar) { o.bar.innerHTML = ''; o.bar.hidden = true; } const b = el.querySelector('.suw-sumB'); if (b) b.innerHTML = sumB(); const a = el.querySelector('.suw-sumA'); if (a) a.innerHTML = sumA(); };

    /* add: validate → preview, one at a time; nothing is saved until Submit */
    let q = Promise.resolve();
    const add = (list, replace) => { if (S.busy) return; const c = catMode ? S.cat : ''; let L = [...list]; if (!L.length) return;
      if (replace || single()) { S.files = S.files.filter(f => (f.cat || '') !== c || f.state === 'done'); L = L.slice(0, 1); }
      L.forEach(file => { const f = { id: Math.random().toString(36).slice(2, 9), name: file.name, size: file.size, file, cat: c, state: 'reading', title: '' };
        if (!UP.types.test(file.type)) Object.assign(f, { state: 'bad', err: `Not a ${UP.label} image` }); else if (file.size > UP.maxMB * 1e6) Object.assign(f, { state: 'bad', err: `Larger than ${UP.maxMB} MB` });
        S.files.push(f); if (f.state === 'reading') q = q.then(() => prep(f)); });
      const fresh = S.files.filter(f => f.state === 'reading'); q = q.then(() => PC().enabled ? enhance(fresh.filter(f => f.state === 'ready'), PC().auto) : 0); draw(); };
    /* Auto Enhance: one photograph at a time, each with its own calculated settings; cancellable */
    const enhance = async (list, auto = true) => { if (!list.length) return; S.enhStop = false;
      await PE.enhanceAll(list, { auto, cancelled: () => S.enhStop, onProgress: (i, n) => { S.enh = n ? [i, n, auto ? 'Enhancing photographs' : 'Preparing photographs'] : null; draw(); } }); S.enh = null; draw(); };
    const prep = f => new Promise(res => { const u = URL.createObjectURL(f.file), im = new Image();
      im.onload = () => { URL.revokeObjectURL(u); if (Math.min(im.naturalWidth, im.naturalHeight) < UP.minPx) { Object.assign(f, { state: 'bad', err: `Too small (${im.naturalWidth}×${im.naturalHeight})` }); draw(); return res(); }
        ADM.shrink(f.file, UP.thumbPx, UP.quality).then(t => { f.thumb = t; f.state = 'ready'; }).catch(() => Object.assign(f, { state: 'bad', err: 'Could not be read' })).then(() => { draw(); res(); }); };
      im.onerror = () => { URL.revokeObjectURL(u); Object.assign(f, { state: 'bad', err: 'Could not be read' }); draw(); res(); }; im.src = u; });
    /* submit: one at a time; the stored data is reloaded and the shared rule applied before each file is saved */
    const send = async () => { if (S.busy) return; const P = problems(); if (P.length) { const s = el.querySelector('.suw-status'); if (s) { s.classList.remove('shake'); void s.offsetWidth; s.classList.add('shake'); } return; }
      S.busy = true; const batch = S.files.filter(f => f.state === 'ready'); batch.forEach(f => { f.run = true; });
      const ref = (o.refPrefix || (r0.kind === 'event' ? 'EVT' : 'COMP')) + '-' + ADM.nowLocal().slice(0, 4) + '-' + String(Date.now() % 100000).padStart(5, '0'); let n = 0;
      for (const f of batch) { f.state = 'sending'; draw();
        let media = f.thumb; const out = await PE.exportFile(f, PC());               // the accepted version, made on this device
        if (out !== f.file) { try { media = await ADM.shrink(out, UP.thumbPx, UP.quality); } catch (e) {} }   // prototype: the stored preview comes from that file
        await new Promise(x => setTimeout(x, 320)); ADM.store.load(); const r = R();
        if (ADM.subStatus(r) !== 'Open' || r.part.online === false) { Object.assign(f, { state: 'bad', err: 'Submissions are not open.' }); continue; }
        const k = ADM.uploadCheck(r, w, f.cat || undefined); if (!k.ok) { Object.assign(f, { state: 'bad', err: k.msg }); continue; }
        const now = new Date().toISOString();
        r.items.unshift({ id: 'sub-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), media, title: f.title || '', desc: '', by: w.by, empId: w.empId || '', pid: w.pid || '', branch: w.branch || '', branchId: w.branchId || '', dept: w.dept || '',
          cat: f.cat || '', age: w.age || '', date: ADM.nowLocal().slice(0, 10), source: o.source || 'Online submission', ref, consent: Object.keys(S.consent).filter(x => S.consent[x]), ...(o.extra || {}), status: 'Pending', published: false,
          history: [{ at: now, who: w.by, action: o.source === 'Public submission' ? 'Submitted online (verified participant)' : 'Submitted online' }] });
        if (ADM.store.put(r)) { f.state = 'done'; PE.release(f); f.file = null; n++; } else { r.items.shift(); Object.assign(f, { state: 'bad', err: 'Could not be saved. Try again.', retry: true }); } }
      S.busy = false; S.files.forEach(f => { delete f.run; }); const failed = batch.filter(f => f.state === 'bad').length;
      const sent = batch.filter(f => f.state === 'done'); S.files = S.files.filter(f => f.state !== 'done'); if (n) S.consent = {};
      draw(); if (n && o.onDone) o.onDone({ n, ref, failed, items: sent.map(f => ({ thumb: f.thumb, cat: f.cat, title: f.title })) }); };
    const viewer = id => { const L = S.files.filter(x => x.thumb), i = L.findIndex(x => x.id === id); if (i >= 0) return SUW.viewer(L.map(x => ({ src: () => PE.viewSrc(x), caption: x.title || x.name, status: x.state === 'bad' ? x.err : 'Selected' })), i); };
    const viewerOld = id => { const f = S.files.find(x => x.id === id); if (!f || !f.thumb) return; const d = document.createElement('div'); d.className = 'suw-lb suw-root'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', f.name);
      d.innerHTML = `<img src="${f.thumb}" alt="${esc(f.title || f.name)}"><button type="button" aria-label="Close preview">${ic('x', 20)}</button>`; const close = () => { d.remove(); removeEventListener('keydown', k); }, k = e => { if (e.key === 'Escape') close(); };
      d.onclick = close; addEventListener('keydown', k); document.body.appendChild(d); d.querySelector('button').focus(); };

    const bindDrop = () => { const d = el.querySelector('#suwPh'); if (!d) return; d.ondragover = e => { e.preventDefault(); d.classList.add('over'); }; d.ondragleave = e => { if (!d.contains(e.relatedTarget)) d.classList.remove('over'); };
      d.ondrop = e => { e.preventDefault(); d.classList.remove('over'); if (!(catMode && !cats().length)) add(e.dataTransfer.files); }; };
    el.onchange = e => { const t = e.target; if (t.dataset.pesel) { const f = S.files.find(x => x.id === t.dataset.pesel); if (f) f.peSel = t.checked; draw(); return; }
      if ('up' in t.dataset) { add(t.files, !t.multiple && single()); t.value = ''; } else if (t.dataset.consent) { S.consent[t.dataset.consent] = t.checked; drawBar(); } };
    el.oninput = e => { const t = e.target; if (t.dataset.capid) { const f = S.files.find(x => x.id === t.dataset.capid); if (f) f.title = t.value; } };
    el.addEventListener('click', e => { if (e.target.closest('[data-send]')) send(); else if (e.target.closest('[data-prev]') && !S.busy && o.onPrev) o.onPrev(); });
    el.onclick = async e => { const b = e.target.closest('[data-rm],[data-cat],[data-view],[data-open],[data-retry],[data-pe],[data-peedit]'); if (!b || S.busy) return; const d = b.dataset;
      if (d.pe === 'cancel') { S.enhStop = true; return; } if (S.enh) return;
      const ready = S.files.filter(f => f.state === 'ready');
      if (d.pe === 'all') return enhance(ready);
      if (d.pe === 'restore') { if (!PE.confirmRestore(ready)) return; for (const f of ready) await PE.restore(f); return draw(); }
      if (d.pe === 'select') { const all = ready.every(f => f.peSel); ready.forEach(f => { f.peSel = !all; }); return draw(); }
      if (d.pe === 'remove') { S.files.filter(f => f.peSel).forEach(PE.release); S.files = S.files.filter(f => !f.peSel); return draw(); }
      if (d.open) { const f = S.files.find(x => x.id === d.open); if (!f) return;                 // the photograph opens its editor, or the viewer when editing is off
        if (!(PC().manual && f.state === 'ready')) return viewer(d.open); const L = S.files.filter(x => x.state === 'ready'), sel = L.filter(x => x.peSel); await PE.open(f, PC(), sel.length > 1 && sel.includes(f) ? sel : L); return draw(); }
      if (d.peedit) { const f = S.files.find(x => x.id === d.peedit); if (f) { const L = S.files.filter(x => x.state === 'ready'), sel = L.filter(x => x.peSel); await PE.open(f, PC(), sel.length > 1 && sel.includes(f) ? sel : L); draw(); } return; }
      if (d.rm) { S.files.filter(f => f.id === d.rm).forEach(PE.release); S.files = S.files.filter(f => f.id !== d.rm); } else if (d.cat) S.cat = d.cat; else if (d.view) return viewer(d.view);
      else if (d.retry) { const f = S.files.find(x => x.id === d.retry); if (f) { f.state = 'ready'; f.err = ''; f.retry = false; } }
      draw(); };
    draw();
    return { selected: () => S.files.filter(live).length, redraw: draw };
  }

  /* ---------- SubmissionSuccess ---------- */
  const success = (el, o) => { const r = o.r, d = o.done, one = d.n === 1, what = r.kind === 'event' ? (one ? 'photograph' : 'photographs') : (one ? 'entry' : 'entries');
    el.innerHTML = `<section class="suw-done"><span class="suw-done-ic" aria-hidden="true">${ic('check', 34)}</span>
      <h2>Thank you for participating!</h2><p class="suw-done-n">${esc(r.name)}</p>
      <p>${d.n} ${what} ${one ? 'has' : 'have'} been submitted successfully.</p>
      <div class="suw-done-ref"><span>Reference</span><b>${esc(d.ref)}</b><span>Status</span><b class="pend">Awaiting review</b></div>
      ${d.failed ? `<p class="suw-note imp">${ic('alert', 15)}${d.failed} could not be submitted — you can try them again.</p>` : ''}
      <p class="suw-mute">Your ${what} will be reviewed by the ${r.kind === 'event' ? 'gallery' : 'competition'} team before anything is published.</p>
      <details class="suw-sum"><summary>View submission summary</summary><ul>${(d.items || []).map(i => `<li><img src="${i.thumb}" alt=""><span><b>${esc(i.title || (ADM.activeCats(r).find(c => c.id === i.cat) || {}).name || (r.kind === 'event' ? 'Photograph' : 'Entry'))}</b><small>${esc((ADM.activeCats(r).find(c => c.id === i.cat) || {}).name || '')} · awaiting review</small></span></li>`).join('')}</ul></details>
      <div class="suw-done-a">${o.actions || ''}</div></section>`; };

  /* ---------- full-screen photograph viewer: swipe / arrow keys / buttons, pinch to zoom (browser), double-tap zoom ---------- */
  const viewer = (items, start = 0) => { let i = start, x0 = null, zoom = false; const y = scrollY, d = document.createElement('div');
    d.className = 'suw-vw suw-root'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', 'Photograph viewer');
    const paint = () => { const it = items[i]; d.innerHTML = `<div class="suw-vw-top"><span>${i + 1} / ${items.length}</span><button type="button" class="suw-vw-x" data-x aria-label="Close">${ic('x', 22)}</button></div>
      <div class="suw-vw-st${zoom ? ' z' : ''}"><img src="${typeof it.src === 'function' ? '' : it.src}" alt="${esc(it.caption || '')}" draggable="false"></div>
      ${items.length > 1 ? `<button type="button" class="suw-vw-n p" data-n="-1" aria-label="Previous"${i ? '' : ' disabled'}>${ic('back', 22)}</button><button type="button" class="suw-vw-n n" data-n="1" aria-label="Next"${i < items.length - 1 ? '' : ' disabled'}>${ic('next', 22)}</button>` : ''}
      <div class="suw-vw-cap">${it.caption ? `<b>${esc(it.caption)}</b>` : ''}${it.status ? `<span class="suw-vw-s s-${esc(String(it.status).toLowerCase().split(' ')[0])}">${esc(it.status)}</span>` : ''}${it.meta ? `<small>${esc(it.meta)}</small>` : ''}</div>`; };
    const load = () => { const it = items[i], im = d.querySelector('.suw-vw-st img'); if (typeof it.src === 'function' && im) { const k = i; Promise.resolve(it.src()).then(u => { if (k === i && im.isConnected) im.src = u; }).catch(() => {}); } };   // large previews are made on demand
    const go = n => { const j = i + n; if (j < 0 || j >= items.length) return; i = j; zoom = false; paint(); load(); };
    const close = () => { d.remove(); document.body.classList.remove('suw-vw-open'); removeEventListener('keydown', key); scrollTo(0, y); };
    const key = e => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1); };
    d.onclick = e => { if (e.target.closest('[data-x]')) return close(); const n = e.target.closest('[data-n]'); if (n) return go(+n.dataset.n); if (e.target === d) close(); };
    d.ondblclick = e => { if (e.target.tagName === 'IMG') { zoom = !zoom; d.querySelector('.suw-vw-st').classList.toggle('z', zoom); } };
    d.addEventListener('pointerdown', e => { if (e.isPrimary && !zoom) x0 = e.clientX; });
    d.addEventListener('pointerup', e => { if (x0 == null) return; const dx = e.clientX - x0; x0 = null; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); });
    d.addEventListener('pointercancel', () => { x0 = null; });
    addEventListener('keydown', key); paint(); load(); document.body.appendChild(d); document.body.classList.add('suw-vw-open'); d.querySelector('[data-x]').focus(); };

  /* phones: keep the focused field above the on-screen keyboard */
  document.addEventListener('focusin', e => { const t = e.target; if (innerWidth <= 760 && t.closest && t.closest('.suw-root') && t.matches('input:not([type=checkbox]):not([type=file]),textarea,select')) setTimeout(() => t.scrollIntoView({ block: 'center', behavior: 'smooth' }), 280); });

  window.SUW = { viewer, header, progress, gate, eligible, mount, success, status, theme, allowance, isOpenComp, ageRanged, catsOf };
})();
