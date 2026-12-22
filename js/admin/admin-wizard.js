/* SLIC General — Gallery Administration · CreationWizard
   One wizard for events, open competitions and internal competitions (#/create/event | competition | open | internal).
   Three steps: 1 Details & participation · 2 Submissions & approvals · 3 Appearance & finish.
   Steps 1–2 render sections of the shared ConfigurationForm (admin-config.js) — the Settings tab shows the same sections
   on one page, so creating and editing share one implementation and one validator. Step 3 is the shared visual
   appearance editor (admin-appearance.js) with a readiness checklist and a review drawer under the live preview.
   Progress autosaves in this browser (resume later); "Save draft" stores an unfinished record that can be resumed.
   Older four-step drafts are migrated on resume (their step index is mapped onto the three steps, data unchanged). */
(function () {
  const { esc, ic, fmt } = ADM;
  const STEPS = comp => [['Details & participation', 'details', ['general', 'part', 'sub']],
    [comp ? 'Submissions, approvals & judging' : 'Submissions & approvals', 'subs', ['notes', 'cats', 'team', ...(comp ? ['judging'] : [])]],
    ['Appearance & finish', 'look', []]];
  const STEP_KEYS = { details: ['name', 'date', 'slug', 'branches', 'depts', 'regions', 'open', 'close'], subs: ['cats', 'notes', 'team', 'judging'] };
  const OLD_STEP = [0, 1, 1, 2];                       // four-step drafts → three steps
  const KEY = kind => 'slic.admin.wizard.' + kind;
  const store = { get: k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }, del: k => { try { localStorage.removeItem(k); } catch (e) {} } };
  const migrate = s => s && s.v !== 3 ? { ...s, step: OLD_STEP[s.step || 0] ?? 0, seen: OLD_STEP[s.seen || 0] ?? 0, v: 3 } : s;

  function blank(kind, ctype) {
    const d = ADM.addDays(ADM.nowLocal().slice(0, 10), 1);
    const r = { kind, id: '', name: '', desc: '', category: '', date: d, endDate: '', slug: '', cover: '', year: +d.slice(0, 4), sub: { open: d + 'T09:00', close: ADM.addDays(d, 30) + 'T17:00' },
      pub: 'Draft', draft: false, items: [], audit: [], isNew: true, created: true,
      look: { mode: 'default', c: ADM.colours(SLIC.THEMES.base), raw: null, eyebrow: '', hi: '', image: '', imageMobile: '', pos: 'center', fit: 'cover', showTitle: true, overlay: '#062E3D', overlayOp: 35 } };
    if (kind === 'competition') Object.assign(r, { ctype: ctype || 'internal', categories: [], awards: ['Winner'], winners: [], part: { who: '', judges: [], reviewers: [ADM.user.name], openAud: ctype === 'open' ? ['public'] : [] } });
    else r.part = { reviewers: [ADM.user.name] };
    return ADM.ensurePart(r);
  }

  ADM.pages.create = (p, q) => {
    const kind = p[0] === 'event' ? 'event' : 'competition', ctype = ['open', 'internal'].includes(p[0]) ? p[0] : '', comp = kind === 'competition';
    const [One, Many, many] = ADM.NOUN[kind], ST = STEPS(comp), LAST = ST.length - 1;
    if (!ADM.can('create')) { ADM.shell(many, [], ADM.empty(`Your role does not include creating ${many}. Please ask a System Administrator.`)); return; }
    let r, step = 0, seen = 0, resumeId = q.resume || '', drawer = false;
    const saved = migrate(store.get(KEY(kind)));
    if (resumeId && ADM.store.get(kind, resumeId)) { r = ADM.ensurePart(JSON.parse(JSON.stringify(ADM.store.get(kind, resumeId)))); r.isNew = false; seen = LAST; }
    else r = blank(kind, ctype);
    const back = comp ? `#/competitions${ctype ? '?f=' + ctype : ''}` : '#/events';
    const c = ADM.shell(many, [], `<div class="a-wiz a-wiz2">
      <div class="a-wiz-head"><a class="a-iback" href="${back}" aria-label="Cancel and go back">${ic('back', 18)}</a><div><h1 id="wzT"></h1><p class="a-note" id="wzSub"></p></div><ol class="a-steps s3" id="wzSteps"></ol></div><div id="wzResume" class="a-wiz-resume"></div>
      <div class="a-wiz-body" id="wzBody" tabindex="-1"></div>
      <div class="a-wiz-bar"><a class="a-btn ghost" href="${back}">Cancel</a><span class="a-wiz-auto" id="wzAuto" aria-live="polite">Progress saves automatically in this browser</span><button class="a-btn ghost" data-nav="-1">${ic('back', 16)}Previous</button><button class="a-btn ghost" data-draft>Save draft</button><button class="a-btn" data-nav="1" id="wzNext">Continue</button></div>
      <div id="wzDrawer"></div></div>`);
    const body = c.querySelector('#wzBody');
    const ACK = KEY(kind) + '.ack', acked = () => { try { return sessionStorage.getItem(ACK) === String(saved && saved.at); } catch (e) { return false; } }, ack = () => { try { sessionStorage.setItem(ACK, String(saved && saved.at)); } catch (e) {} };
    if (saved && !resumeId && !acked() && saved.r && (saved.r.name || '').trim()) c.querySelector('#wzResume').innerHTML = `<div class="a-warn sm">${ic('clock', 16)}<div>You have an unfinished ${One.toLowerCase()}, <b>${esc(saved.r.name)}</b>, saved ${new Date(saved.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}. <button class="a-link" data-resume>Continue it</button> · <button class="a-link" data-fresh>Start again</button></div><button class="a-x" data-dismiss aria-label="Dismiss">${ic('x', 14)}</button></div>`;
    const sc = () => /auto|scroll/.test(getComputedStyle(body).overflowY) ? body : ADM.scroller();
    let t0; const changed = () => { ADM.dirty = true; clearTimeout(t0); { const a = c.querySelector('#wzAuto'); if (a) a.textContent = 'Unsaved changes…'; }
      t0 = setTimeout(() => { store.set(KEY(kind), { r, step, seen, v: 3, at: new Date().toISOString() }); const a = c.querySelector('#wzAuto'); if (a) a.textContent = 'Progress saved in this browser'; }, 600); };
    const lookErrs = () => r.look.mode === 'image' && !r.look.image ? [['look', 'Upload a header image, or choose a standard theme.']] : [];
    const errs = keys => [...ADM.validate(r, true), ...lookErrs()].filter(([k]) => !keys || keys.includes(k));
    const stepOf = k => { const i = ST.findIndex(([, id]) => (STEP_KEYS[id] || []).includes(k)); return i < 0 ? LAST : i; };
    const typeName = () => comp ? (r.ctype === 'open' ? 'Open Competition' : 'Internal Competition') : 'Event';

    /* readiness checklist under the live preview: Completed / Requires attention / Not applicable */
    const checks = () => { const E = errs(), bad = ks => E.filter(([k]) => ks.includes(k)), P = r.part;
      const rows = [['Details completed', ['name', 'date', 'slug'], 0], ['Participation configured', ['branches', 'depts', 'regions'], 0],
        ['Submission period set', ['open', 'close'], 0], ['Upload limits configured', ['cats'], 1], ...(r.notes.length ? [['Instructions written', ['notes'], 1]] : []),
        ['Approval team assigned', ['team'], 1, P.reviewers.length ? `${P.reviewers.length} reviewer${P.reviewers.length > 1 ? 's' : ''}` : 'Any reviewer can decide'],
        comp ? ['Judging configured', ['judging'], 1] : ['Judging', null, 1, 'Not applicable to events'],
        ['Appearance selected', ['look'], 2]];
      return rows.map(([n, ks, s, note]) => { const e = ks ? bad(ks) : [], st = !ks ? 'na' : e.length ? 'bad' : 'ok';
        return `<li class="${st}">${st === 'ok' ? ic('check', 13) : st === 'bad' ? ic('alert', 13) : '<i>–</i>'}<span>${n}${e.length ? `<small>${esc(e[0][1])}</small>` : note ? `<small>${esc(note)}</small>` : ''}</span>${st === 'bad' ? `<button type="button" class="a-link" data-step="${s}">Fix</button>` : ''}</li>`; }).join(''); };
    const ready = () => { const n = errs().length;
      return `<section class="a-ready${n ? ' bad' : ''}"><header><b>${n ? `${n} item${n > 1 ? 's' : ''} need${n > 1 ? '' : 's'} attention` : 'Ready to create'}</b><button type="button" class="a-btn ghost sm" data-review>${ic('list', 14)}Review configuration</button></header>
        <ul class="a-ready-l">${checks()}</ul><small class="a-note">Created in <b>Draft</b> — nothing is public until you publish it.</small></section>`; };
    /* full summary in a drawer, each section with Edit */
    const summary = () => { const P = r.part, U = r.uploads, C = ADM.activeCats(r), JN = comp ? ADM.J.cfg(r) : null;
      const who = comp && r.ctype === 'open' ? (P.openAud || []).join(', ') : ({ all: 'All employees', branches: 'All branches', regions: `${P.regions.length} regions`, selbranches: `${P.branchList.length} branches`, depts: `${P.deptList.length} departments`, ho: 'Head Office', people: `${P.people.length} authorised employees` })[P.aud];
      const box = (n, i, rows) => `<section class="a-rvw"><header><b>${n}</b><button type="button" class="a-link" data-step="${i}">${ic('edit', 13)}Edit</button></header><dl>${rows.filter(Boolean).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></section>`;
      const look = r.look.mode === 'image' ? 'Custom header image' : r.look.mode === 'default' ? 'Standard SLIC General' : 'Custom colours';
      return `<div class="a-drw-bg" data-drwclose></div><aside class="a-drw" role="dialog" aria-modal="true" aria-label="Configuration summary"><header><b>Configuration summary</b><button type="button" class="a-ibtn" data-drwclose aria-label="Close">${ic('x', 16)}</button></header><div class="a-drw-b">
        ${box('Details & participation', 0, [['Name', `<b>${esc(r.name || '—')}</b>`], ['Dates', fmt(r.date) + (r.endDate ? ' – ' + fmt(r.endDate) : '')], ['Website', `<code>${esc(ADM.publicUrl(r))}</code>`], ['Participants', esc(who || '—')], ['Submission period', r.sub.open && r.sub.close ? `${fmt(r.sub.open)} ${r.sub.open.slice(11)} – ${fmt(r.sub.close)} ${r.sub.close.slice(11)} · ${ADM.subStatus(r)}` : 'Not set']])}
        ${box('Submissions', 1, [['Uploads', U.mode === 'category' ? `${C.length} categories · ${ADM.scopeLabel(r).toLowerCase()}` : `General upload${P.max ? ` · up to ${P.max} ${ADM.scopeLabel(r).toLowerCase()}` : ' · no limit'}`], ['Instructions', r.notes.length || 'None']])}
        ${box(comp ? 'Approvals & judging' : 'Approvals', 1, [['Reviewers', esc(P.reviewers.join(', ') || 'Any reviewer')], ['Rule', ({ any: 'Any assigned reviewer', all: 'All assigned reviewers', min: `${P.approval.min} approvals` })[P.approval.mode]], comp && ['Judging', ADM.J.stages(r).filter(s => !['approve', 'publish'].includes(s.kind)).map(s => esc(s.name)).join(' › ')], comp && JN.criteria.length && ['Criteria', JN.criteria.map(x => `${esc(x.name || 'Untitled')} (${x.max})`).join(', ')]])}
        ${box('Appearance', 2, [['Style', look], ['Highlighted', esc(r.look.hi || 'None')]])}</div></aside>`; };
    const drawDrawer = () => { c.querySelector('#wzDrawer').innerHTML = drawer ? summary() : ''; if (drawer) c.querySelector('.a-drw [data-drwclose]').focus(); };

    const draw = focus => {
      c.querySelector('#wzT').textContent = resumeId ? 'Finish setting up' : 'Create ' + typeName();
      c.querySelector('#wzSub').textContent = `Step ${step + 1} of ${ST.length} · ${ST[step][0]}`;
      c.querySelector('#wzSteps').innerHTML = ST.map(([n], i) => `<li class="${i === step ? 'on' : i <= seen ? 'done' : ''}"><button data-step="${i}"${i <= seen ? '' : ' disabled'} aria-current="${i === step ? 'step' : 'false'}"><i>${i < step || (i <= seen && i !== step) ? ic('check', 13) : i + 1}</i><span>${n}</span></button></li>`).join('');
      const [, id, only] = ST[step];
      if (id === 'look') { body.innerHTML = '<div id="wzLook"></div>'; ADM.appearance(body.querySelector('#wzLook'), r, changed, { extra: ready }); }
      else { body.innerHTML = `<div id="wzForm" class="wz-${id}"></div>`; const el = body.querySelector('#wzForm'), rd = () => { el.innerHTML = ADM.configForm(r, { isNew: r.isNew !== false, only }); };
        ADM.bindConfig(el, r, changed, () => { const s = sc(), y = s.scrollTop; rd(); s.scrollTop = y; }, { isNew: true }); rd(); }
      c.querySelector('[data-nav="-1"]').hidden = step === 0;
      const nx = c.querySelector('#wzNext'); nx.innerHTML = step === LAST ? `${ic('check', 16)}Create ${comp ? 'Competition' : 'Event'}` : `Continue ${ic('next', 16)}`; nx.dataset.nav = step === LAST ? 'finish' : '1';
      if (focus) { sc().scrollTop = 0; body.focus({ preventScroll: true }); } };
    const showErr = e => { body.querySelector('.a-err')?.remove(); body.insertAdjacentHTML('afterbegin', ADM.errBox(e)); ADM.fieldErrs(body, e); sc().scrollTop = 0; };
    const go = n => { const id = ST[step][1];
      if (n > step && STEP_KEYS[id]) { const e = errs(STEP_KEYS[id]); body.querySelector('.a-err')?.remove(); if (e.length) { showErr(e); return; } }
      step = Math.max(0, Math.min(LAST, n)); seen = Math.max(seen, step); drawer = false; drawDrawer(); changed(); draw(true); };
    let busy = false;
    const finish = async asDraft => { if (busy) return; busy = true; try {
      r.slug = r.slug || ADM.slug(r.name);
      if (!(r.name || '').trim()) { step = 0; draw(true); showErr([['name', 'Please enter a name before saving.']]); return; }
      const e = asDraft ? errs(['slug']) : errs();
      if (e.length) { step = stepOf(e[0][0]); draw(true); showErr(e.filter(([k]) => stepOf(k) === step)); return; }
      r.id = r.id || r.slug; r.year = +String(r.date).slice(0, 4) || r.year; r.incomplete = !!asDraft;
      clearTimeout(t0); delete r.isNew; ADM.store.put(r, asDraft ? 'Saved a draft' : `Created the ${One.toLowerCase()}`); store.del(KEY(kind)); ADM.dirty = false;
      ADM.toast(asDraft ? 'Draft saved. Resume it from the dashboard or the list at any time.' : `${One} created. The public gallery stays in Draft until you publish it.`, 'ok');
      if (!asDraft && ADM.qrDialog) addEventListener('hashchange', () => setTimeout(() => { const x = ADM.store.get(r.kind, r.id); if (x) ADM.qrDialog(x, { created: true }); }, 120), { once: true });
      location.hash = ADM.href(r) + '?tab=overview'; } finally { busy = false; } };
    c.addEventListener('click', e => { const b = e.target.closest('[data-nav],[data-step],[data-draft],[data-resume],[data-fresh],[data-dismiss],[data-review],[data-drwclose]'); if (!b || b.disabled) return; const d = b.dataset;
      if (d.nav === 'finish') finish(false); else if (d.nav) go(step + +d.nav);
      else if (d.step) go(+d.step);
      else if ('draft' in d) finish(true);
      else if ('review' in d) { drawer = true; drawDrawer(); }
      else if ('drwclose' in d) { drawer = false; drawDrawer(); }
      else if ('resume' in d) { r = ADM.ensurePart(saved.r); if (r.look && r.look.fit == null) r.look.fit = 'cover'; step = saved.step || 0; seen = Math.max(saved.seen || 0, step); ack(); c.querySelector('#wzResume').innerHTML = ''; draw(true); }
      else if ('fresh' in d) { clearTimeout(t0); store.del(KEY(kind)); c.querySelector('#wzResume').innerHTML = ''; }
      else if ('dismiss' in d) { ack(); c.querySelector('#wzResume').innerHTML = ''; } });
    c.addEventListener('keydown', e => { if (e.key === 'Escape' && drawer) { drawer = false; drawDrawer(); } });
    draw();
  };
})();
