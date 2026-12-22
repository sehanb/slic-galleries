/* SLIC General — Gallery Administration · Competition judging & winner selection
   - Judging configuration (r.judging) + its form, used by the creation wizard and the competition Details tab
   - Dynamic workflow: Entry Approval › [Round 1 › Round 2 | Shortlisting] › [Judging | Scoring] › Final Winners › Preview & Publish
   - Selection rounds (per-judge decisions, administrator-confirmed advancement), points-based scoring (per-judge records,
     criteria from the configuration, average aggregation), final winners (awards, overrides with reasons, confirmation)
   Separate, independent state per entry: i.status (approval) · i.sel[round] {votes, adv} · i.scores[judge] · r.winners · i.published.
   Prototype: stored in this browser through ADM.store. Permissions here mirror the UI only — a backend must enforce them. */
(function () {
  const { esc, ic, pill, fmt } = ADM;
  const when = iso => iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const METHODS = [['direct', 'Direct winner selection', 'Administrators choose winners from the approved entries.'], ['shortlist', 'Shortlisting', 'One or two selection rounds, then final winners.'],
    ['points', 'Points-based judging', 'Assigned judges award marks against your criteria.'], ['combined', 'Combined judging', 'Shortlist first, then score the shortlisted entries.']];
  const ADV = [['manual', 'Administrator confirms (recommended by majority)'], ['majority', 'Majority of judges'], ['min', 'Minimum number of recommendations']];
  const DEF = () => ({ method: 'direct', rounds: 1, roundJudges: [[], []], advance: ['manual', 'manual'], minVotes: [2, 2], shortlistN: ['', ''], scoreJudges: [], criteria: [],
    weighted: false, precision: 0, minScore: '', anonymous: false, winnersN: '', winnerMode: 'ranked', exclusive: true, confirmBy: 'admin', version: 1, history: [] });
  const cfg = r => { r.judging = Object.assign(DEF(), r.judging || {}); return r.judging; };
  const ensure = r => { cfg(r); r.stageState = r.stageState || {}; r.winners = r.winners || []; r.awards = r.awards || [];
    if (!r.results) r.results = { status: r.winners.length ? 'confirmed' : 'none', legacy: r.winners.length > 0 }; return r; };
  let judgeAs = '';                                                     // prototype only: an administrator can act as an assigned judge to test multi-judge flows
  const me = () => judgeAs || ADM.user.name;
  const isAdm = () => ADM.user.roles.includes('admin');
  const canManage = () => ADM.can('edit');
  const canConfirm = r => isAdm() || (cfg(r).confirmBy === 'manager' && ADM.user.roles.includes('manager'));

  /* ---------- workflow ---------- */
  const stages = r => { const J = cfg(r), S = [{ id: 'approve', kind: 'approve', name: 'Entry Approval' }];
    if (J.method === 'shortlist') for (let n = 1; n <= (J.rounds === 2 ? 2 : 1); n++) S.push({ id: 'r' + n, kind: 'round', n, name: J.rounds === 2 ? 'Round ' + n : 'Selection Round', full: 'Selection Round ' + n });
    if (J.method === 'combined') S.push({ id: 'r1', kind: 'round', n: 1, name: 'Shortlisting', full: 'Shortlisting' });
    if (J.method === 'points' || J.method === 'combined') S.push({ id: 'score', kind: 'score', name: J.method === 'combined' ? 'Scoring' : 'Judging', full: J.method === 'combined' ? 'Scoring' : 'Points-based judging' });
    S.push({ id: 'winners', kind: 'winners', name: 'Final Winners' }, { id: 'publish', kind: 'publish', name: 'Preview & Publish' }); return S; };
  const adv = (i, id) => !!(i.sel && i.sel[id] && i.sel[id].adv);
  const eligible = (r, id) => { if (id === 'approve') return r.items; const S = stages(r), idx = S.findIndex(s => s.id === id), pr = S.slice(0, idx).filter(s => s.kind === 'round').pop();
    let L = r.items.filter(i => i.status === 'Approved'); if (pr) L = L.filter(i => adv(i, pr.id)); return L; };
  const judgesFor = (r, id) => { const J = cfg(r), L = id === 'score' ? J.scoreJudges : J.roundJudges[(+String(id).slice(1) || 1) - 1] || []; return L.length ? L : (r.part.judges || []).length ? r.part.judges : [ADM.user.name]; };
  const closed = (r, id) => !!((r.stageState || {})[id] || {}).closed;
  const stageDone = (r, s) => s.kind === 'approve' ? r.items.length > 0 && !r.items.some(i => i.status === 'Pending') : s.kind === 'winners' ? (r.results || {}).status === 'confirmed'
    : s.kind === 'publish' ? r.pub === 'Published' && !r.draft : closed(r, s.id);
  const current = r => { ensure(r); const S = stages(r); return S.find(s => !stageDone(r, s)) || S[S.length - 1]; };

  /* ---------- scoring maths ---------- */
  const critFor = (J, cat) => J.criteria.filter(c => !c.cat || c.cat === cat);
  const round = (v, p) => +(+v).toFixed(p);
  const maxTotal = (J, cat) => J.weighted ? 100 : critFor(J, cat).reduce((n, c) => n + (+c.max || 0), 0);
  const total = (J, marks, cat) => round(critFor(J, cat).reduce((n, c) => { const m = +marks[c.id] || 0; return n + (J.weighted ? (c.max ? m / c.max * (+c.weight || 0) : 0) : m); }, 0), J.weighted ? 1 : J.precision);
  /* aggregate: average of submitted (non-draft) judge totals — a missing score is "not judged", never zero */
  const agg = (r, i) => { const JJ = judgesFor(r, 'score'), S = i.scores || {}, sub = JJ.map(j => S[j]).filter(s => s && !s.draft);
    return { avg: sub.length ? round(sub.reduce((n, s) => n + s.total, 0) / sub.length, 2) : null, n: sub.length, of: JJ.length, complete: sub.length === JJ.length, stale: sub.some(s => s.v && s.v !== cfg(r).version) }; };
  const usesScores = r => ['points', 'combined'].includes(cfg(r).method);
  const ranking = (r, list) => { const by = {}; list.forEach(i => { (by[i.cat || ''] = by[i.cat || ''] || []).push(i); }); const rank = {};
    Object.values(by).forEach(L => { const s = L.map(i => [i, agg(r, i).avg]).filter(x => x[1] != null).sort((a, b) => b[1] - a[1]); s.forEach(([i, v], n) => { rank[i.id] = n && s[n - 1][1] === v ? rank[s[n - 1][0].id] : n + 1; }); }); return rank; };
  const votes = (i, id) => { const v = ((i.sel || {})[id] || {}).votes || {}; return { yes: Object.values(v).filter(x => x === 'yes').length, no: Object.values(v).filter(x => x === 'no').length, v }; };
  const recommend = (r, id, i) => { const J = cfg(r), n = +String(id).slice(1) - 1, rule = J.advance[n] || 'manual', { yes, no } = votes(i, id), js = judgesFor(r, id).length;
    return rule === 'min' ? yes >= (+J.minVotes[n] || 1) : rule === 'majority' ? yes > js / 2 : yes > no; };

  /* progress for the current stage, from stored data only; pct null = no meaningful percentage */
  const progress = r => { const s = current(r), c = ADM.counts(r), P = (d, n) => n ? Math.round(d / n * 100) : null;
    if (s.kind === 'approve') { const d = c.total - c.Pending; return { pct: P(d, c.total), label: c.total ? `${d} of ${c.total} entries reviewed` : 'No entries yet' }; }
    if (s.kind === 'round' || s.kind === 'score') { const E = eligible(r, s.id), JJ = judgesFor(r, s.id), need = E.length * JJ.length;
      const got = E.reduce((n, i) => n + JJ.filter(j => s.kind === 'round' ? ((i.sel || {})[s.id] || { votes: {} }).votes[j] : (i.scores || {})[j] && !(i.scores || {})[j].draft).length, 0);
      return { pct: P(got, need), label: need ? `${got} of ${need} ${s.kind === 'round' ? 'selection decisions' : 'judging assignments'} completed` : 'No eligible entries yet' }; }
    if (s.kind === 'winners') return { pct: null, label: r.winners.length ? `${r.winners.length} winners selected · not confirmed` : 'Ready for final selection' };
    return { pct: null, label: r.pub === 'Published' && r.draft ? 'Unpublished changes' : 'Results confirmed · ready to publish' }; };
  const shortlisted = r => { const R = stages(r).filter(s => s.kind === 'round').pop(); return R ? r.items.filter(i => adv(i, R.id)).length : 0; };
  const winnerStatus = r => { ensure(r); return r.results.status === 'confirmed' ? `Results confirmed · ${r.winners.length} winners` : r.winners.length ? `${r.winners.length} winners · draft` : 'Winners not selected'; };
  ADM.J = { cfg, ensure, stages, eligible, current, stageDone, progress, shortlisted, winnerStatus, agg, total, judgesFor,
    methodName: r => (METHODS.find(m => m[0] === cfg(r).method) || METHODS[0])[1],
    attention: r => ADM.counts(r).Pending > 0 || (['round', 'score', 'winners'].includes(current(r).kind) && ADM.subStatus(r) === 'Closed'),
    done: r => (ensure(r).results || {}).status === 'confirmed' };

  /* =========================== CONFIGURATION FORM (wizard + Details tab) =========================== */
  /* the judging configuration form is part of the shared ConfigurationForm (admin-config.js) */
  ADM.validateJudging = r => { const J = cfg(r), e = [];
    if (J.method === 'points' || J.method === 'combined') {
      if (!J.criteria.length) e.push(['judging', 'Add at least one marking criterion for points-based judging.']);
      if (J.criteria.some(c => !(c.name || '').trim() || !(+c.max > 0))) e.push(['judging', 'Every criterion needs a name and a maximum mark above 0.']);
      if (J.weighted && J.criteria.reduce((n, c) => n + (+c.weight || 0), 0) !== 100) e.push(['judging', 'Criterion weights must add up to 100%.']); }
    if (J.winnersN && +J.winnersN < 1) e.push(['judging', 'The number of winners must be at least 1.']);
    return e; };

  function previewForm(r) { const J = cfg(r), cats = r.categories || [];
    ADM.confirm('Judging form preview', `<div class="a-scp light">${(cats.length && J.criteria.some(c => c.cat) ? cats : [{ id: '', name: '' }]).map(c => `${c.name ? `<h4>${esc(c.name)}</h4>` : ''}${critFor(J, c.id).map(x => `<div class="a-scp-row"><label><b>${esc(x.name || 'Untitled')}</b>${x.desc ? `<small>${esc(x.desc)}</small>` : ''}</label><span class="a-scp-in"><input type="number" disabled><small>/ ${x.max}${J.weighted ? ` · ${x.weight || 0}%` : ''}</small></span></div>`).join('')}
      <div class="a-scp-tot"><span>Total</span><b>– / ${maxTotal(J, c.id)}</b></div>`).join('')}</div>`, 'Close'); }

  /* =========================== WORKFLOW PAGE + STAGES =========================== */
  ADM.compPage = (id, stage, q) => {
    const r = ADM.store.get('competition', id);
    if (!r) { ADM.shell('approvals', [], ADM.head('Not found', '', '', '#/approvals/competitions') + ADM.empty('This competition could not be found.')); return; }
    ensure(r);
    const c = ADM.shell('approvals', [], `<div class="a-aphead"><a class="a-iback" href="#/approvals/competitions?ct=${r.ctype}" aria-label="Back to Competition Approvals" title="Back">${ic('back', 18)}</a>
      <div class="a-aph-t"><h1>${esc(r.name)}</h1><span class="a-aph-m"><span>${r.ctype === 'open' ? 'Open Competition' : 'Internal Competition'}</span><span>${esc(ADM.J.methodName(r))}</span><span>${r.items.length} entries</span></span></div>
      <div class="a-actions"><a class="a-btn ghost sm" href="${ADM.href(r)}">${ic('competitions', 15)}Competition workspace</a></div></div><div id="cfBody"></div>`);
    ADM.compFlow(c.querySelector('#cfBody'), id, stage, { href: s => `#/approvals/competition/${encodeURIComponent(id)}/${s}` });
  };
  ADM.compFlow = (el, id, stage, opts = {}) => {
    const R = () => ensure(ADM.store.get('competition', id));
    const ST = r => stages(r).filter(s => !(opts.hide || []).includes(s.kind));   // the management workspace shows only judging + winner stages
    const first = r => { const cur = current(r); return ST(r).some(s => s.id === cur.id) ? cur.id : (ST(r).find(s => !stageDone(r, s)) || ST(r)[ST(r).length - 1]).id; };
    let sid = ST(R()).some(s => s.id === stage) ? stage : first(R());
    const nav = () => { const r = R(), S = ST(r), cur = current(r);
      return `<nav class="a-flow" aria-label="Competition workflow">${S.map((s, n) => { const d = stageDone(r, s); return `<button class="${s.id === sid ? 'on' : ''}${d ? ' done' : ''}${s.id === cur.id ? ' cur' : ''}" data-stage="${s.id}" aria-current="${s.id === sid ? 'step' : 'false'}"><i>${d ? ic('check', 13) : n + 1}</i><span>${esc(s.name)}</span>${s.kind === 'approve' && ADM.counts(r).Pending ? `<em class="a-flow-n" title="Pending approval">${ADM.counts(r).Pending}</em>` : ''}</button>`; }).join(`<span class="a-flow-sep">${ic('next', 14)}</span>`)}</nav>`; };
    const draw = () => { const r = R(), s = ST(r).find(x => x.id === sid) || ST(r)[0];
      el.innerHTML = nav() + '<div id="cfStage"></div>'; const b = el.querySelector('#cfStage');
      if (s.kind === 'approve') { b.innerHTML = `<p class="a-stnote">${ic('info', 15)} Approved entries become eligible for <b>${esc(stages(r)[1].name)}</b>. Rejected entries never advance. Approval does not shortlist, judge or publish anything.</p><div id="cfGrid"></div>`;
        ADM.review(b.querySelector('#cfGrid'), [r], {}, { single: true, scope: 'comp:' + id, onChange: () => { el.querySelector('.a-flow').outerHTML = nav(); } }); }
      else if (s.kind === 'round') roundStage(b, r, s, draw);
      else if (s.kind === 'score') scoreStage(b, r, s, draw);
      else if (s.kind === 'winners') winnersStage(b, r, draw);
      else publishStage(b, r, draw); };
    el.onclick = e => { const b = e.target.closest('[data-stage]'); if (!b) return; sid = b.dataset.stage; if (opts.href) history.replaceState(null, '', opts.href(sid)); draw(); };
    draw();
  };

  /* shared bits for judging stages — per-stage view state survives redraws */
  const UIS = {}, uiOf = (r, k, d) => UIS[r.id + ':' + k] || (UIS[r.id + ':' + k] = d);
  const anonFor = (r) => cfg(r).anonymous;
  const label = (r, i, anon) => anon ? ADM.ref(i) : `${esc(i.by)}${i.branch ? ' · ' + esc(i.branch) : ''}`;
  const judgeBar = (r, id) => { const JJ = judgesFor(r, id), mine = JJ.includes(me());
    return `<span class="a-judge">${isAdm() ? `<label class="a-sel">${ic('user', 15)}<select data-judgeas aria-label="Judging as"><option value="">${esc(ADM.user.name)} (you)</option>${JJ.filter(j => j !== ADM.user.name).map(j => `<option${judgeAs === j ? ' selected' : ''}>${esc(j)}</option>`).join('')}</select></label><small title="Prototype only — lets an administrator test the screens as each assigned judge.">Prototype: act as judge</small>` : ''}
      ${mine ? '' : `<small class="a-t-warn">You are not assigned to this ${id === 'score' ? 'judging panel' : 'round'} — view only.</small>`}</span>`; };
  const bindJudgeAs = (el, redraw) => el.addEventListener('change', e => { if ('judgeas' in e.target.dataset) { judgeAs = e.target.value; redraw(); } });
  const statBox = list => `<div class="a-sstats">${list.map(([n, v, t]) => `<span class="${t || ''}"><b>${v}</b><small>${n}</small></span>`).join('')}</div>`;
  const catSel = (r, v) => (r.categories || []).length ? `<label class="a-sel${v ? ' on' : ''}">${ic('star', 15)}<select data-scat aria-label="Category"><option value="">All categories</option>${r.categories.map(c => `<option value="${c.id}"${v === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>` : '';
  const thumbTile = (r, i, k, inner, cls = '') => `<figure class="a-tile ${cls}" data-k="${k}"><button class="a-tile-img" data-open="${k}" aria-label="Open ${esc(ADM.ref(i))} full screen"><img src="${ADM.src(i.media, true)}" alt="" loading="lazy" decoding="async"></button>${inner}</figure>`;
  const infoPanel = (r, i, anon, extra = '') => `<div class="a-fs-info"><dl><dt>Entry</dt><dd>${ADM.ref(i)}</dd>${i.cat ? `<dt>Category</dt><dd>${esc(ADM.catName(r, i.cat))}</dd>` : ''}${i.title && !anon ? `<dt>Title</dt><dd>${esc(i.title)}</dd>` : ''}
    ${anon ? '' : `<dt>Participant</dt><dd>${esc(i.by)}</dd>${i.branch ? `<dt>Branch</dt><dd>${esc(i.branch)}<small>${esc(ADM.groupOf(i.branch))}</small></dd>` : ''}${i.dept ? `<dt>Department</dt><dd>${esc(i.dept)}</dd>` : ''}`}</dl>${extra}
    ${anon ? '<p class="a-fs-anon">Anonymous judging — identifying details are hidden. The artwork itself may still reveal who made it.</p>' : ''}</div>`;
  const vItem = (r, anon) => k => { const i = r.items.find(x => x.id === k); return i && { src: ADM.src(i.media), thumb: ADM.src(i.media, true), label: anon ? ADM.ref(i) : i.title || i.desc, cat: i.cat ? ADM.catName(r, i.cat) : '' }; };

  /* ---------- selection round ---------- */
  function roundStage(el, r, s, redraw) {
    const UI = uiOf(r, s.id, { cat: '' }), anon = anonFor(r), isClosed = closed(r, s.id), JJ = judgesFor(r, s.id), mine = JJ.includes(me()) && !isClosed;
    const E = eligible(r, s.id).filter(i => !UI.cat || i.cat === UI.cat), my = i => votes(i, s.id).v[me()];
    const reviewed = E.filter(my).length, yes = E.filter(i => my(i) === 'yes').length, advd = E.filter(i => adv(i, s.id)).length;
    const n = s.n - 1, target = cfg(r).shortlistN[n];
    el.innerHTML = `<div class="a-sthead"><div><h2>${esc(s.full)}</h2><small>${isClosed ? `Closed ${when(r.stageState[s.id].at)} by ${esc(r.stageState[s.id].by)} · ${advd} advanced` : `${JJ.length} judge${JJ.length === 1 ? '' : 's'}: ${esc(JJ.join(', '))}${target ? ` · target shortlist ${target}` : ''}`}</small></div>
        ${judgeBar(r, s.id)}<div class="a-actions">${catSel(r, UI.cat)}${E.length && mine ? `<button class="a-btn" data-go>${ic('full', 16)}${reviewed ? 'Continue selection' : 'Start selection'}</button>` : ''}
        ${canManage() ? (isClosed ? `<button class="a-btn ghost" data-reopen>Reopen round</button>` : `<button class="a-btn ghost" data-close>${ic('check', 16)}Round summary &amp; close</button>`) : ''}</div></div>
      ${statBox([['Eligible', E.length], ['Reviewed by ' + (me() === ADM.user.name ? 'you' : me().split(' ')[0]), reviewed], ['Shortlisted', yes, 'sl'], ['Remaining', E.length - reviewed, 'pend']])}
      ${!E.length ? ADM.empty(s.n === 1 ? 'No approved entries yet. Approve entries in Entry Approval first.' : 'No entries advanced from the previous round yet — close that round first.')
        : `<div class="a-tiles">${E.map(i => { const v = my(i), V = votes(i, s.id); return thumbTile(r, i, i.id, `<span class="a-tile-st ${v === 'yes' ? 's-sl' : v === 'no' ? 's-bad' : 's-pend'}"><i></i>${v === 'yes' ? 'Shortlisted' : v === 'no' ? 'Not shortlisted' : 'Not reviewed'}</span>
          ${canManage() ? `<span class="a-tile-v" title="Judge recommendations">${V.yes}/${JJ.length}</span>` : ''}${isClosed && adv(i, s.id) ? `<span class="a-tile-adv">${ic('check', 12)}Advanced</span>` : ''}<figcaption>${label(r, i, anon)}${i.cat ? `<small>${esc(ADM.catName(r, i.cat))}</small>` : ''}</figcaption>`); }).join('')}</div>`}`;
    const open = k => { const L = E.map(i => i.id); let idx = k ? L.indexOf(k) : Math.max(0, E.findIndex(i => !my(i)));
      ADM.viewer({ title: r.name, sub: s.full, keys: L, index: idx, item: vItem(r, anon), panel: (k, pe) => { const i = r.items.find(x => x.id === k), V = votes(i, s.id);
          pe.innerHTML = infoPanel(r, i, anon, `<p class="a-fs-vote">Your decision: <b>${({ yes: 'Shortlisted', no: 'Not shortlisted' })[V.v[me()]] || 'Not reviewed yet'}</b>${canManage() ? `<br><small>${V.yes} of ${JJ.length} judges recommend</small>` : ''}</p>`); },
        actions: k => { const v = votes(r.items.find(x => x.id === k), s.id).v[me()]; return mine ? [{ id: 'no', label: 'Do not shortlist', icon: 'x', tone: 'bad', key: 'n', on: v === 'no' }, { id: 'skip', label: 'Skip', icon: 'skip', tone: 'ghost', key: 's' }, { id: 'yes', label: 'Shortlist', icon: 'thumbup', tone: 'blue', key: 'y', on: v === 'yes' }] : [{ id: 'skip', label: 'Next', icon: 'skip', tone: 'ghost', key: 's' }]; },
        act: async (k, id) => { if (id === 'skip') return { count: true }; const rr = ADM.store.get('competition', r.id), i = rr.items.find(x => x.id === k);
          if (closed(rr, s.id)) { ADM.toast('This round is closed.', 'warn'); return false; }
          i.sel = i.sel || {}; i.sel[s.id] = i.sel[s.id] || { votes: {} }; const from = i.sel[s.id].votes[me()] || '';
          i.sel[s.id].votes[me()] = id; ADM.audit(rr, i, `${s.full}: ${id === 'yes' ? 'shortlisted' : 'not shortlisted'} by ${me()}`, from, id, '', { round: s.id });
          return { undo: () => { if (from) i.sel[s.id].votes[me()] = from; else delete i.sel[s.id].votes[me()]; ADM.audit(rr, i, `${s.full}: decision undone by ${me()}`, id, from, '', { round: s.id }); } }; },
        labels: { yes: 'Shortlisted', no: 'Not shortlisted' }, progress: () => { const d = E.filter(my).length; return { done: d, total: E.length, label: `${d} of ${E.length} reviewed` }; },
        remaining: () => E.filter(i => !my(i)).length, remainingLabel: 'Not reviewed', help: [['Y', 'Shortlist'], ['N', 'Do not shortlist'], ['S', 'Skip']], onClose: redraw }); };
    el.onclick = async e => { const b = e.target.closest('[data-go],[data-open],[data-close],[data-reopen]'); if (!b) return;
      if ('go' in b.dataset) open(); else if (b.dataset.open) open(b.dataset.open);
      else if ('close' in b.dataset) closeRound(r, s, redraw); else if ('reopen' in b.dataset) reopen(r, s.id, s.full, redraw); };
    el.onchange = e => { if ('scat' in e.target.dataset) { UI.cat = e.target.value; redraw(); } }; bindJudgeAs(el, redraw);
  }
  async function closeRound(r, s, redraw) {
    const E = eligible(r, s.id), JJ = judgesFor(r, s.id), missing = E.reduce((n, i) => n + JJ.filter(j => !votes(i, s.id).v[j]).length, 0), rule = cfg(r).advance[s.n - 1] || 'manual';
    const rows = E.map(i => { const V = votes(i, s.id), rec = recommend(r, s.id, i); return `<label class="a-sumrow"><input type="checkbox" value="${esc(i.id)}"${rec ? ' checked' : ''}><img src="${ADM.src(i.media, true)}" alt=""><span><b>${ADM.ref(i)}</b><small>${esc(ADM.catName(r, i.cat) || '')}</small></span><em>${V.yes} yes · ${V.no} no${JJ.length - V.yes - V.no ? ` · ${JJ.length - V.yes - V.no} missing` : ''}</em></label>`; }).join('');
    const d = document.createElement('div'); d.className = 'a-modal-bg adm';
    d.innerHTML = `<div class="a-modal wide" role="dialog" aria-modal="true" aria-label="Round summary"><h3>${esc(s.full)} — summary</h3><div class="a-modal-body">
      <p>Rule: <b>${esc((ADV.find(a => a[0] === rule) || ADV[0])[1])}</b>. Ticked entries are recommended; confirm which entries advance.</p>
      ${missing ? `<div class="a-warn sm">${ic('alert', 16)}<div>${missing} judge decision${missing === 1 ? ' is' : 's are'} missing. Missing decisions are not counted as “no”.</div></div>` : ''}
      <div class="a-sumlist">${rows || ADM.empty('No eligible entries.')}</div></div>
      <div class="a-modal-act"><small class="a-note" id="sumN"></small><button class="a-btn ghost" data-r="0">Cancel</button><button class="a-btn" data-r="1">Close round &amp; advance</button></div></div>`;
    document.body.appendChild(d); const upd = () => { d.querySelector('#sumN').textContent = d.querySelectorAll('.a-sumlist input:checked').length + ' will advance'; }; upd(); d.onchange = upd;
    const ok = await new Promise(res => { d.onclick = e => { const b = e.target.closest('[data-r]'); if (b) res(b.dataset.r === '1'); else if (e.target === d) res(false); }; });
    const picked = new Set([...d.querySelectorAll('.a-sumlist input:checked')].map(x => x.value)); d.remove(); if (!ok) return;
    E.forEach(i => { i.sel = i.sel || {}; i.sel[s.id] = i.sel[s.id] || { votes: {} }; const from = !!i.sel[s.id].adv; i.sel[s.id].adv = picked.has(i.id); if (from !== i.sel[s.id].adv) (i.history = i.history || []).unshift({ at: new Date().toISOString(), who: ADM.user.name, action: `${s.full}: ${picked.has(i.id) ? 'advanced' : 'not advanced'}`, from, to: picked.has(i.id), round: s.id }); });
    r.stageState[s.id] = { closed: true, at: new Date().toISOString(), by: ADM.user.name }; ADM.store.put(r); ADM.store.log(`Closed ${s.full} — ${picked.size} of ${E.length} advanced`, r);
    ADM.toast(`${s.full} closed. ${picked.size} entries advance.`); redraw(); }
  async function reopen(r, id, name, redraw) {
    if (!canManage()) return; const why = await ADM.confirm(`Reopen ${name}?`, `<p>Judges can change their decisions again. The reopening is recorded in the audit history.</p><label class="a-field">Reason <i class="req">*</i><textarea data-val rows="2"></textarea></label>`, 'Reopen', 'danger');
    if (!why || !String(why).trim()) { if (why !== false) ADM.toast('A reason is required.', 'warn'); return; }
    r.stageState[id] = { ...(r.stageState[id] || {}), closed: false, reopenedAt: new Date().toISOString(), reopenedBy: ADM.user.name, reason: String(why).trim() }; ADM.store.put(r); ADM.store.log(`Reopened ${name} — ${String(why).trim()}`, r); redraw(); }

  /* ---------- points-based judging ---------- */
  function scoreStage(el, r, s, redraw) {
    const UI = uiOf(r, 'score', { cat: '' }), J = cfg(r), anon = anonFor(r), isClosed = closed(r, 'score'), JJ = judgesFor(r, 'score'), mine = JJ.includes(me()) && !isClosed;
    const E = eligible(r, 'score').filter(i => !UI.cat || i.cat === UI.cat), sc = i => (i.scores || {})[me()];
    if (!J.criteria.length) { el.innerHTML = ADM.empty(`No marking criteria are configured. <a href="${ADM.href(r)}?tab=details">Add them in Competition details</a>.`); return; }
    const done = E.filter(i => sc(i) && !sc(i).draft).length, drafts = E.filter(i => sc(i) && sc(i).draft).length;
    el.innerHTML = `<div class="a-sthead"><div><h2>${esc(s.full)}</h2><small>${J.criteria.length} criteria · out of ${maxTotal(J, '')}${J.weighted ? ' (weighted)' : ''}${J.version > 1 ? ` · criteria version ${J.version}` : ''}${isClosed ? ` · closed ${when(r.stageState.score.at)}` : ''}</small></div>
        ${judgeBar(r, 'score')}<div class="a-actions">${catSel(r, UI.cat)}${E.length && mine ? `<button class="a-btn" data-go>${ic('full', 16)}${done || drafts ? 'Continue judging' : 'Start judging'}</button>` : ''}
        ${canManage() ? (isClosed ? `<button class="a-btn ghost" data-reopen>Reopen judging</button>` : `<button class="a-btn ghost" data-close>${ic('check', 16)}Close judging</button>`) : ''}</div></div>
      ${statBox([['Eligible', E.length], ['Scored', done, 'ok'], ['Drafts', drafts, 'pend'], ['Remaining', E.length - done]])}
      ${canManage() ? `<div class="a-jprog">${JJ.map(j => { const n = E.filter(i => (i.scores || {})[j] && !(i.scores || {})[j].draft).length; return `<span><b>${esc(j)}</b><span class="a-pbar${n === E.length ? ' done' : ''}"><i style="width:${E.length ? n / E.length * 100 : 0}%"></i></span><small>${n}/${E.length}</small></span>`; }).join('')}</div>` : ''}
      ${!E.length ? ADM.empty('No eligible entries yet.') : `<div class="a-tiles">${E.map(i => { const m = sc(i), a = agg(r, i);
        return thumbTile(r, i, i.id, `<span class="a-tile-sc${m ? (m.draft ? ' draft' : ' ok') : ''}">${m ? m.total + (m.draft ? ' · draft' : '') : '—'}</span>${canManage() ? `<span class="a-tile-v" title="Average of submitted scores">${a.avg != null ? 'Avg ' + a.avg : 'No scores'} · ${a.n}/${a.of}</span>` : ''}<figcaption>${label(r, i, anon)}${i.cat ? `<small>${esc(ADM.catName(r, i.cat))}</small>` : ''}</figcaption>`); }).join('')}</div>`}`;
    const open = k => { const L = E.map(i => i.id); let pe0;
      const read = () => { const marks = {}; pe0.querySelectorAll('[data-c]').forEach(x => { if (x.value !== '') marks[x.dataset.c] = +x.value; }); return { marks, comment: (pe0.querySelector('[data-cm]') || {}).value || '' }; };
      const check = (i, m, draft) => { const C = critFor(J, i.cat); for (const c of C) { const v = m.marks[c.id]; if (v == null) { if (!draft) return `Enter a mark for ${c.name}.`; continue; }
          if (v < 0 || v > c.max) return `${c.name} must be between 0 and ${c.max}.`; if (round(v, J.precision) !== v) return `${c.name}: use ${J.precision ? J.precision + ' decimal place' + (J.precision > 1 ? 's' : '') : 'whole marks'}.`; } return ''; };
      ADM.viewer({ title: r.name, sub: s.full, keys: L, index: k ? L.indexOf(k) : Math.max(0, E.findIndex(i => !sc(i) || sc(i).draft)), item: vItem(r, anon), panelOpen: true,
        panel: (k, pe) => { pe0 = pe; const i = r.items.find(x => x.id === k), S = sc(i) || { marks: {}, comment: '' }, C = critFor(J, i.cat), st = J.precision ? 1 / 10 ** J.precision : 1, ro = !mine;
          pe.innerHTML = `<div class="a-scp"><div class="a-scp-h"><b>${ADM.ref(i)}</b>${i.cat ? `<small>${esc(ADM.catName(r, i.cat))}</small>` : ''}<small>${S.at ? (S.draft ? 'Draft saved ' : 'Submitted ') + when(S.at) + (S.v && S.v !== J.version ? ` · criteria v${S.v}` : '') : 'Not scored yet'}</small></div>
            ${!anon ? `<p class="a-scp-who">${esc(i.by)}${i.branch ? ' · ' + esc(i.branch) : ''}</p>` : ''}
            ${C.map((c, n) => `<div class="a-scp-row"><label for="sc${n}"><b>${esc(c.name)}</b>${c.desc ? `<small>${esc(c.desc)}</small>` : ''}</label>
              <span class="a-scp-in"><input id="sc${n}" type="number" inputmode="${J.precision ? 'decimal' : 'numeric'}" min="0" max="${c.max}" step="${st}" data-c="${c.id}" value="${S.marks[c.id] ?? ''}"${ro ? ' disabled' : ''}><small>/ ${c.max}${J.weighted ? ` · ${c.weight}%` : ''}</small></span>
              <input type="range" min="0" max="${c.max}" step="${st}" data-rc="${c.id}" value="${S.marks[c.id] ?? 0}" tabindex="-1" aria-label="${esc(c.name)} slider"${ro ? ' disabled' : ''}></div>`).join('')}
            <div class="a-scp-tot"><span>Total</span><b id="scTot"></b></div><p class="a-scp-err" id="scErr" role="alert"></p>
            <label class="a-scp-cm">Comments <small>Private — never published</small><textarea data-cm rows="2" maxlength="500"${ro ? ' disabled' : ''}>${esc(S.comment || '')}</textarea></label>
            ${ro ? `<p class="a-note">${isClosed ? 'Judging is closed.' : 'You are not assigned to this judging panel.'}</p>` : `<div class="a-scp-act"><button class="a-fs-act ghost" data-a="draft">Save draft</button><button class="a-fs-act ok" data-a="save">${ic('check', 17)}<span>Save &amp; next</span><kbd>Ctrl+Enter</kbd></button></div>`}</div>`;
          const tot = () => { const m = read(), e = check(i, m, true); pe.querySelector('#scTot').innerHTML = `${total(J, m.marks, i.cat)} <small>/ ${maxTotal(J, i.cat)}</small>`; pe.querySelector('#scErr').textContent = e; pe.querySelectorAll('[data-c]').forEach(x => x.classList.toggle('bad', x.value !== '' && (+x.value < 0 || +x.value > +x.max))); };
          pe.oninput = e => { const t = e.target; if (t.dataset.rc) { pe.querySelector(`[data-c="${t.dataset.rc}"]`).value = t.value; } else if (t.dataset.c) { const rg = pe.querySelector(`[data-rc="${t.dataset.c}"]`); if (rg && t.value !== '') rg.value = t.value; } tot(); };
          pe.onkeydown = e => { if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && e.target.dataset.c) { e.preventDefault(); const ins = [...pe.querySelectorAll('[data-c]')], n = ins.indexOf(e.target); (ins[n + 1] || pe.querySelector('[data-cm]')).focus(); } };
          tot(); if (!ro && innerWidth > 760) { const f = pe.querySelector('[data-c]'); f && setTimeout(() => f.focus({ preventScroll: true }), 30); } },
        actions: () => mine ? [{ id: 'skip', label: 'Skip', icon: 'skip', tone: 'ghost', key: 's' }, { id: 'save', label: 'Save & next', icon: 'check', tone: 'ok', hint: 'Save score and move on (Ctrl+Enter)' }] : [{ id: 'skip', label: 'Next', icon: 'skip', tone: 'ghost', key: 's' }],
        onCtrlEnter: api => api.run('save'), hidden: ['draft'],
        act: async (k, id) => { if (id === 'skip') return { count: true }; const rr = ADM.store.get('competition', r.id), i = rr.items.find(x => x.id === k), m = read(), draft = id === 'draft', err = check(i, m, draft);
          if (closed(rr, 'score')) { ADM.toast('Judging is closed.', 'warn'); return false; }
          if (err) { pe0.querySelector('#scErr').textContent = err; ADM.toast(err, 'bad'); return false; }
          i.scores = i.scores || {}; const prev = i.scores[me()] ? JSON.parse(JSON.stringify(i.scores[me()])) : null;
          i.scores[me()] = { marks: m.marks, total: total(J, m.marks, i.cat), comment: m.comment.trim(), draft, at: new Date().toISOString(), v: J.version };   // one record per judge + entry + round
          rr.stageState.score = { ...(rr.stageState.score || {}), started: true };
          ADM.audit(rr, i, draft ? `Draft score saved by ${me()}` : `Scored by ${me()}`, prev ? prev.total : '', i.scores[me()].total, '', { round: 'score' });
          return { advance: !draft, count: !draft, undo: () => { if (prev) i.scores[me()] = prev; else delete i.scores[me()]; ADM.audit(rr, i, `Score undone by ${me()}`, '', prev ? prev.total : '', '', { round: 'score' }); } }; },
        labels: { save: 'Scored' }, progress: () => { const d = E.filter(i => sc(i) && !sc(i).draft).length; return { done: d, total: E.length, label: `${d} of ${E.length} scored` }; },
        remaining: () => E.filter(i => !sc(i) || sc(i).draft).length, remainingLabel: 'Not scored',
        help: [['Tab / Shift+Tab', 'Next / previous criterion'], ['0–9', 'Type marks in the active field'], ['Enter', 'Confirm field and move on'], ['Ctrl+Enter', 'Save score & next'], ['S', 'Skip entry']], onClose: redraw }); };
    el.onclick = async e => { const b = e.target.closest('[data-go],[data-open],[data-close],[data-reopen]'); if (!b) return;
      if ('go' in b.dataset) open(); else if (b.dataset.open) open(b.dataset.open);
      else if ('reopen' in b.dataset) reopen(r, 'score', 'judging', redraw);
      else if ('close' in b.dataset) { const all = eligible(r, 'score'), inc = all.filter(i => !agg(r, i).complete).length;
        if (!(await ADM.confirm('Close judging?', `<p>Judges will no longer be able to change scores.</p>${inc ? `<div class="a-warn sm">${ic('alert', 16)}<div>${inc} entr${inc === 1 ? 'y has' : 'ies have'} incomplete judging. They will be flagged in Final Winners.</div></div>` : ''}`, 'Close judging'))) return;
        r.stageState.score = { ...(r.stageState.score || {}), closed: true, at: new Date().toISOString(), by: ADM.user.name }; ADM.store.put(r); ADM.store.log('Closed judging', r); redraw(); } };
    el.onchange = e => { if ('scat' in e.target.dataset) { UI.cat = e.target.value; redraw(); } }; bindJudgeAs(el, redraw);
  }

  /* ---------- final winners ---------- */
  const awardsOf = r => r.awards.length ? r.awards : ['Winner'];
  const winOf = (r, i) => r.winners.find(w => w.entry === i.id);
  const overridesOf = r => { if (!usesScores(r)) return []; const E = eligible(r, 'winners'), rk = ranking(r, E), per = {};
    r.winners.forEach(w => { const i = r.items.find(x => x.id === w.entry); if (i) per[i.cat || ''] = (per[i.cat || ''] || 0) + 1; });
    return r.winners.filter(w => { const i = r.items.find(x => x.id === w.entry); return i && (rk[i.id] == null || rk[i.id] > per[i.cat || '']); }); };
  const winnerErrors = r => { const J = cfg(r), e = [], by = {};
    r.winners.forEach(w => { const i = r.items.find(x => x.id === w.entry); if (!i) return; const c = i.cat || ''; (by[c] = by[c] || []).push(w); });
    Object.entries(by).forEach(([c, W]) => { const nm = ADM.catName(r, c) || 'the competition';
      if (J.winnersN && W.length > +J.winnersN) e.push(`${nm}: ${W.length} winners selected, the limit is ${J.winnersN}.`);
      if (J.winnerMode === 'ranked' && J.exclusive) { const seen = {}; W.forEach(w => { if (seen[w.award]) e.push(`${nm}: “${w.award}” is given more than once.`); seen[w.award] = 1; }); } });
    return [...new Set(e)]; };
  function winnersStage(el, r, redraw) {
    const UI = uiOf(r, 'winners', { view: 'grid', cat: '', award: '', js: '', sort: usesScores(r) ? 'high' : 'ref', who: false, sel: new Set() });
    const J = cfg(r), conf = r.results.status === 'confirmed', anon = J.anonymous && !UI.who, E0 = eligible(r, 'winners'), rk = ranking(r, E0), scored = usesScores(r), JJ = judgesFor(r, 'score');
    const SORT = { high: (a, b) => (agg(r, b).avg ?? -1) - (agg(r, a).avg ?? -1), low: (a, b) => (agg(r, a).avg ?? 1e9) - (agg(r, b).avg ?? 1e9), cat: (a, b) => ADM.catName(r, a.cat).localeCompare(ADM.catName(r, b.cat)), ref: (a, b) => ADM.ref(a).localeCompare(ADM.ref(b)), name: (a, b) => a.by.localeCompare(b.by), branch: (a, b) => (a.branch || '').localeCompare(b.branch || '') };
    const E = E0.filter(i => (!UI.cat || i.cat === UI.cat) && (!UI.award || (UI.award === '-' ? !winOf(r, i) : (winOf(r, i) || {}).award === UI.award)) && (!UI.js || (UI.js === 'complete') === agg(r, i).complete)).sort(SORT[UI.sort] || SORT.ref);
    const edit = !conf && (canManage() || canConfirm(r)), errs = winnerErrors(r), ov = overridesOf(r), minS = +J.minScore || 0;
    el.innerHTML = `<div class="a-sthead"><div><h2>Final Winners</h2><small>${conf ? `Confirmed ${r.results.at ? when(r.results.at) + ' by ' + esc(r.results.by) : '(published results)'}` : r.results.status === 'draft' ? `Draft saved ${when(r.results.at)}` : 'Not saved yet'} · ${r.winners.length} winner${r.winners.length === 1 ? '' : 's'}${J.winnersN ? ` · up to ${J.winnersN} per category` : ''} · ${J.winnerMode === 'equal' ? 'equal recognition' : 'ranked'}</small></div>
        <div class="a-actions">${conf ? (canConfirm(r) ? `<button class="a-btn ghost" data-wreopen>Reopen results</button>` : '') : `${edit ? `<button class="a-btn ghost" data-wdraft>Save draft</button>` : ''}${canConfirm(r) ? `<button class="a-btn" data-wconf>${ic('check', 16)}Confirm final results</button>` : ''}`}</div></div>
      ${errs.length ? `<div class="a-err" role="alert"><b>Please check:</b><ul>${errs.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
      ${ov.length && !conf ? `<div class="a-warn sm">${ic('alert', 16)}<div>${ov.length} winner${ov.length === 1 ? ' differs' : 's differ'} from the score ranking. A reason is required when confirming.</div></div>` : ''}
      <div class="a-ws embed${ADM.fpCollapsed() ? ' fpc' : ''}" data-fpgen><div class="a-ws-main">${ADM.fpanel([
          (r.categories || []).length ? ADM.fpf('Competition category', catSel(r, UI.cat)) : '',
          ADM.fpf('Winner status', `<label class="a-sel${UI.award ? ' on' : ''}">${ic('award', 15)}<select data-waw aria-label="Award"><option value="">All entries</option><option value="-"${UI.award === '-' ? ' selected' : ''}>No award</option>${awardsOf(r).map(a => `<option${UI.award === a ? ' selected' : ''}>${esc(a)}</option>`).join('')}</select></label>`),
          scored ? ADM.fpf('Judging status', `<label class="a-sel${UI.js ? ' on' : ''}">${ic('check', 15)}<select data-wjs aria-label="Judging status"><option value="">Any judging status</option><option value="complete"${UI.js === 'complete' ? ' selected' : ''}>Judging complete</option><option value="incomplete"${UI.js === 'incomplete' ? ' selected' : ''}>Judging incomplete</option></select></label>`) : '',
          ADM.fpf('Sort order', `<label class="a-sel">${ic('down', 15)}<select data-wsort aria-label="Sort">${[...(scored ? [['high', 'Highest score'], ['low', 'Lowest score']] : []), ['cat', 'Category'], ['ref', 'Entry reference'], ...(anon ? [] : [['name', 'Participant name'], ['branch', 'Branch']])].map(([v, t]) => `<option value="${v}"${UI.sort === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`),
          J.anonymous && canManage() ? `<label class="a-check"><input type="checkbox" data-wwho${UI.who ? ' checked' : ''}> Show participant details</label>` : ''].join(''), (!!UI.cat + !!UI.award + !!UI.js))}
        <section class="a-ws-gal"><div class="a-ws-act"><div class="a-ws-al"><span><b>${E.length}</b> ${E.length === 1 ? 'entry' : 'entries'}</span>${UI.sel.size > 1 ? `<button class="a-btn ghost sm" data-wcmp>Compare ${UI.sel.size}</button>` : ''}</div>
          <div class="a-ws-ar"><button type="button" class="a-btn ghost sm a-ws-fbtn" data-fpopen aria-label="Filters">${ic('filter', 16)}${(!!UI.cat + !!UI.award + !!UI.js) ? `<em class="a-badge">${(!!UI.cat + !!UI.award + !!UI.js)}</em>` : ''}</button><div class="a-seg">${[['grid', 'grid', 'Grid'], ['list', 'list', 'Ranked list']].map(([k, i, n]) => `<button class="${UI.view === k ? 'on' : ''}" data-wv="${k}" title="${n}">${ic(i, 16)}<span class="hide-m">${n}</span></button>`).join('')}</div></div></div>
      <div class="a-ws-scroll">      ${!E.length ? ADM.empty('No eligible entries match.') : UI.view === 'grid' ? `<div class="a-tiles">${E.map(i => { const w = winOf(r, i), a = agg(r, i);
          return thumbTile(r, i, i.id, `<label class="a-tile-chk"><input type="checkbox" data-wsel="${esc(i.id)}"${UI.sel.has(i.id) ? ' checked' : ''} aria-label="Select to compare"></label>${w ? `<span class="a-tile-award">${ic('award', 13)}${esc(w.award)}</span>` : ''}
            ${scored ? `<span class="a-tile-sc${a.complete ? ' ok' : ' draft'}" title="${a.n}/${a.of} judges">${a.avg ?? '—'}${rk[i.id] ? ` · #${rk[i.id]}` : ''}</span>` : ''}<figcaption>${label(r, i, anon)}${i.cat ? `<small>${esc(ADM.catName(r, i.cat))}</small>` : ''}</figcaption>`, w ? 'win' : ''); }).join('')}</div>`
      : `<div class="a-table-wrap"><table class="a-table compact a-wtable"><thead><tr><th>Entry</th><th>Category</th>${scored ? JJ.map(j => `<th class="n" title="${esc(j)}">${esc(j.split(' ').map(x => x[0]).join(''))}</th>`).join('') + '<th class="n">Average</th><th class="n">Rec. rank</th>' : ''}<th>Award</th></tr></thead><tbody>
        ${E.map(i => { const w = winOf(r, i), a = agg(r, i); return `<tr class="${w ? 'win' : ''}"><td><button class="a-name a-plain" data-open="${esc(i.id)}"><span class="a-thumb"><img src="${ADM.src(i.media, true)}" alt="" loading="lazy"></span><span><b>${ADM.ref(i)}</b><small>${anon ? '' : esc(i.by)}</small></span></button></td><td>${esc(ADM.catName(r, i.cat) || '—')}</td>
          ${scored ? JJ.map(j => { const s = (i.scores || {})[j]; return `<td class="n">${s && !s.draft ? s.total : '<span class="a-zero">—</span>'}</td>`; }).join('') + `<td class="n"><b>${a.avg ?? '—'}</b>${a.complete ? '' : ' <small class="a-t-warn">incomplete</small>'}${a.stale ? ' <small title="Some scores were given under an older criteria version">v*</small>' : ''}${minS && a.avg != null && a.avg < minS ? ' <small class="a-t-bad">below minimum</small>' : ''}</td><td class="n">${rk[i.id] || '—'}</td>` : ''}
          <td><select data-aw="${esc(i.id)}" aria-label="Award for ${ADM.ref(i)}"${edit ? '' : ' disabled'}><option value="">—</option>${awardsOf(r).map(x => `<option${w && w.award === x ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></td></tr>`; }).join('')}</tbody></table></div>`}</div></section></div></div>
      <section class="a-card a-wsum"><h3>Selected winners (${r.winners.length})</h3>${r.winners.length ? `<div class="a-wchips">${r.winners.slice().sort((a, b) => awardsOf(r).indexOf(a.award) - awardsOf(r).indexOf(b.award)).map(w => { const i = r.items.find(x => x.id === w.entry); return i ? `<span class="a-wchip"><img src="${ADM.src(i.media, true)}" alt=""><span><b>${esc(w.award)}</b><small>${ADM.ref(i)}${i.cat ? ' · ' + esc(ADM.catName(r, i.cat)) : ''}</small></span></span>` : ''; }).join('')}</div>` : '<p class="a-note">Open an entry and choose “Select as winner”, or set an award in the ranked list.</p>'}</section>`;
    const setAward = (rr, i, award, why) => { const w = winOf(rr, i), from = w ? w.award : '';
      if (!award) rr.winners = rr.winners.filter(x => x.entry !== i.id);
      else if (w) w.award = award; else rr.winners.push({ entry: i.id, award, rank: J.winnerMode === 'ranked' ? awardsOf(rr).indexOf(award) + 1 || '' : '', order: rr.winners.length + 1 });
      if (rr.results.status !== 'draft') rr.results = { ...rr.results, status: 'draft', at: new Date().toISOString(), by: ADM.user.name };
      ADM.audit(rr, i, award ? `Award set: ${award}` : 'Removed as winner', from, award || '', why); };
    const open = k => { const L = E.map(i => i.id);
      ADM.viewer({ title: r.name, sub: 'Final Winners', keys: L, index: k ? L.indexOf(k) : 0, item: vItem(r, anon),
        panel: (k, pe) => { const i = r.items.find(x => x.id === k), w = winOf(r, i), a = agg(r, i);
          pe.innerHTML = infoPanel(r, i, anon, `${w ? `<p class="a-fs-win">${ic('award', 16)} ${esc(w.award)}</p>` : ''}${scored ? `<div class="a-fs-scores"><b>Scores</b>${JJ.map(j => { const s = (i.scores || {})[j]; return `<p><span>${esc(anon && !canManage() ? 'Judge' : j)}</span><b>${s && !s.draft ? s.total : '—'}</b></p>${s && s.comment && canManage() ? `<small>“${esc(s.comment)}”</small>` : ''}`; }).join('')}<p class="tot"><span>Average</span><b>${a.avg ?? '—'}</b></p>${rk[i.id] ? `<small>Recommended rank #${rk[i.id]} in ${esc(ADM.catName(r, i.cat) || 'competition')}</small>` : ''}${a.complete ? '' : '<small class="a-t-warn">Judging incomplete</small>'}</div>` : ''}`); },
        actions: k => { const i = r.items.find(x => x.id === k), w = winOf(r, i); return edit ? [w ? { id: 'remove', label: 'Remove winner', icon: 'x', tone: 'bad', key: 'x' } : { id: 'win', label: 'Select as winner', icon: 'award', tone: 'gold', key: 'w' }, ...(w ? [{ id: 'win', label: 'Change award', icon: 'award', tone: 'gold', key: 'w' }] : [])] : []; },
        act: async (k, id, api) => { const rr = ensure(ADM.store.get('competition', r.id)), i = rr.items.find(x => x.id === k), w = winOf(rr, i), prev = w ? w.award : '';
          if (id === 'remove') { setAward(rr, i, ''); return { advance: false, undo: () => setAward(rr, i, prev) }; }
          const a = await api.ask({ title: 'Assign award', options: awardsOf(rr), ok: 'Assign', tone: 'gold', value: prev || '', placeholder: 'Note (optional)', require: true }); if (!a || !a.choice) return false;
          setAward(rr, i, a.choice, a.note); return { advance: false, undo: () => setAward(rr, i, prev) }; },
        labels: { win: 'Awards assigned', remove: 'Removed' }, help: [['W', 'Select as winner / change award'], ['X', 'Remove winner']], onClose: redraw }); };
    el.onclick = async e => { const b = e.target.closest('[data-wv],[data-open],[data-wdraft],[data-wconf],[data-wreopen],[data-wcmp],[data-clear]'); if (!b || b.disabled) return; const d = b.dataset;
      if (d.wv) { UI.view = d.wv; redraw(); }
      else if ('clear' in d) { UI.cat = ''; UI.award = ''; UI.js = ''; redraw(); }
      else if (d.open) open(d.open);
      else if ('wdraft' in d) { r.results = { ...r.results, status: 'draft', at: new Date().toISOString(), by: ADM.user.name }; ADM.store.put(r); ADM.store.log(`Saved winner selection as draft (${r.winners.length})`, r); ADM.toast('Winner selection saved as a draft. Nothing is public.'); redraw(); }
      else if ('wconf' in d) confirmResults(r, redraw);
      else if ('wreopen' in d) { const why = await ADM.confirm('Reopen final results?', '<p>Winners can be changed again. Published pages keep the previously published results until you publish again.</p><label class="a-field">Reason <i class="req">*</i><textarea data-val rows="2"></textarea></label>', 'Reopen', 'danger');
        if (!why || !String(why).trim()) { if (why !== false) ADM.toast('A reason is required.', 'warn'); return; }
        r.results = { ...r.results, status: 'draft', reopenedAt: new Date().toISOString(), reopenedBy: ADM.user.name, reason: String(why).trim() }; ADM.store.put(r); ADM.store.log(`Reopened final results — ${String(why).trim()}`, r); redraw(); }
      else if ('wcmp' in d) compare(r, [...UI.sel], anon); };
    el.onchange = e => { const t = e.target, d = t.dataset;
      if ('scat' in d) UI.cat = t.value; else if ('waw' in d) UI.award = t.value; else if ('wjs' in d) UI.js = t.value; else if ('wsort' in d) UI.sort = t.value; else if ('wwho' in d) UI.who = t.checked;
      else if (d.wsel) { t.checked ? UI.sel.add(d.wsel) : UI.sel.delete(d.wsel); }
      else if (d.aw) { const i = r.items.find(x => x.id === d.aw); setAward(r, i, t.value); }
      else return; redraw(); };
  }
  async function confirmResults(r, redraw) {
    if (!canConfirm(r)) { ADM.toast('Your role cannot confirm final results.', 'warn'); return; }
    const errs = winnerErrors(r); if (errs.length) { ADM.toast('Fix the highlighted problems before confirming.', 'bad'); return; }
    if (!r.winners.length) { ADM.toast('Select at least one winner first.', 'warn'); return; }
    const inc = usesScores(r) ? eligible(r, 'winners').filter(i => !agg(r, i).complete).length : 0, ov = overridesOf(r), need = inc || ov.length;
    const why = await ADM.confirm('Confirm final results?', `<p><b>${r.winners.length}</b> winner${r.winners.length === 1 ? '' : 's'} will be confirmed. Results stay private until you publish them in Preview &amp; Publish.</p>
      ${inc ? `<div class="a-warn sm">${ic('alert', 16)}<div>${inc} eligible entr${inc === 1 ? 'y has' : 'ies have'} incomplete judging. Confirming overrides this requirement.</div></div>` : ''}
      ${ov.length ? `<div class="a-warn sm">${ic('alert', 16)}<div>${ov.length} winner${ov.length === 1 ? ' is' : 's are'} outside the recommended score ranking.</div></div>` : ''}
      ${need ? `<label class="a-field">Reason <i class="req">*</i><small>Recorded in the audit history</small><textarea data-val rows="2"></textarea></label>` : ''}`, 'Confirm results');
    if (why === false) return; if (need && !String(why).trim()) { ADM.toast('A reason is required to confirm with overrides or incomplete judging.', 'warn'); return; }
    r.results = { status: 'confirmed', at: new Date().toISOString(), by: ADM.user.name, reason: need ? String(why).trim() : '', overrides: ov.map(w => w.entry), incomplete: inc };
    ADM.store.put(r); ADM.store.log(`Confirmed final results (${r.winners.length} winners)${need ? ' — ' + String(why).trim() : ''}`, r); ADM.toast('Final results confirmed. Publish them from Preview & Publish.'); redraw(); }
  function compare(r, ids, anon) { const L = ids.map(id => r.items.find(x => x.id === id)).filter(Boolean).slice(0, 4);
    const d = document.createElement('div'); d.className = 'a-cmp'; d.innerHTML = `<header><b>Compare ${L.length} entries</b><button class="a-fs-btn" data-x aria-label="Close">${ic('x', 20)}</button></header><div class="a-cmp-g" style="--n:${L.length}">${L.map(i => { const a = agg(r, i), w = winOf(r, i); return `<figure><img src="${ADM.src(i.media)}" alt=""><figcaption><b>${ADM.ref(i)}</b>${anon ? '' : ' · ' + esc(i.by)}${i.cat ? ' · ' + esc(ADM.catName(r, i.cat)) : ''}${usesScores(r) ? ` · Avg <b>${a.avg ?? '—'}</b>` : ''}${w ? ` · <span class="a-t-gold">${esc(w.award)}</span>` : ''}</figcaption></figure>`; }).join('')}</div>`;
    const close = () => { d.remove(); document.removeEventListener('keydown', k); }; const k = e => { if (e.key === 'Escape') close(); };
    d.onclick = e => { if (e.target.closest('[data-x]')) close(); }; document.addEventListener('keydown', k); document.body.appendChild(d); }

  /* ---------- preview & publish ---------- */
  function publishStage(el, r, redraw) {
    const conf = r.results.status === 'confirmed', A = r.items.filter(i => i.status === 'Approved'), W = new Set(r.winners.map(w => w.entry)), shown = A.filter(i => i.published).length, canP = ADM.can('publish'), canSel = ADM.can('edit') || canP;
    const L = A.slice().sort((a, b) => W.has(b.id) - W.has(a.id));
    el.innerHTML = `<div class="a-sthead"><div><h2>Preview &amp; Publish</h2><small>Public gallery: ${esc(ADM.pubLabel(r))} · ${shown} of ${A.length} approved entries selected for display · results ${conf ? 'confirmed' : 'not confirmed'}</small></div>
        <div class="a-actions"><button class="a-btn ghost" data-pv>${ic('eye', 16)}Preview</button>${canP && (r.pub !== 'Published' || r.draft) ? `<button class="a-btn ${r.pub === 'Published' ? '' : 'red'}" data-pub>${ic('publish', 16)}${r.pub === 'Published' ? 'Publish changes' : 'Publish results'}</button>` : ''}${canP && r.pub === 'Published' ? `<button class="a-btn ghost" data-unpub>Unpublish</button>` : ''}</div></div>
      <ul class="a-check-l"><li class="${conf ? 'ok' : 'bad'}">${ic(conf ? 'check' : 'alert', 15)}Final winners ${conf ? 'confirmed' : 'must be confirmed before results are published'}</li><li class="${shown ? 'ok' : 'bad'}">${ic(shown ? 'check' : 'alert', 15)}${shown ? `${shown} entries selected for public display` : 'Select the entries to show publicly'}</li>
        <li class="ok">${ic('check', 15)}Never public: approval statuses, rejection reasons, judging scores, judge comments and draft winner selections</li></ul>
      ${canSel ? `<div class="a-hint"><button class="a-link" data-selw>Select all winners</button> · <button class="a-link" data-sela>Select all approved entries</button> · <button class="a-link" data-selnone>Clear selection</button></div>` : ''}
      <div class="a-tiles">${L.map(i => thumbTile(r, i, i.id, `${W.has(i.id) ? `<span class="a-tile-award">${ic('award', 13)}${esc(r.winners.find(w => w.entry === i.id).award)}</span>` : ''}<label class="a-tile-pub${i.published ? ' on' : ''}"><input type="checkbox" data-pubsel="${esc(i.id)}"${i.published ? ' checked' : ''}${canSel ? '' : ' disabled'}> Show publicly</label><figcaption>${esc(i.by)}${i.cat ? `<small>${esc(ADM.catName(r, i.cat))}</small>` : ''}</figcaption>`, W.has(i.id) ? 'win' : '')).join('') || ADM.empty('No approved entries yet.')}</div>`;
    const mark = (list, on) => { list.forEach(i => { if (!!i.published !== on) { i.published = on; (i.history = i.history || []).unshift({ at: new Date().toISOString(), who: ADM.user.name, action: on ? 'Selected for public display' : 'Removed from public display' }); } }); if (r.pub === 'Published') r.draft = true; ADM.store.put(r); ADM.store.log(`${on ? 'Selected' : 'Removed'} ${list.length} entries ${on ? 'for' : 'from'} public display`, r); redraw(); };
    el.onclick = async e => { const b = e.target.closest('[data-pv],[data-pub],[data-unpub],[data-selw],[data-sela],[data-selnone],[data-open]'); if (!b) return; const d = b.dataset;
      if ('pv' in d) ADM.openPreview(r);
      else if (d.open) ADM.viewer({ title: r.name, sub: 'Preview & Publish', keys: L.map(i => i.id), index: L.findIndex(i => i.id === d.open), item: vItem(r, false), actions: () => [], act: async () => false, help: [], panelOpen: false });
      else if ('pub' in d) { if (r.winners.length && !conf) { ADM.toast('Confirm the final winners before publishing results.', 'warn'); return; } if (await ADM.PUB.publish(r)) redraw(); }
      else if ('unpub' in d) { if (await ADM.PUB.unpublish(r)) redraw(); }
      else if ('selw' in d) mark(A.filter(i => W.has(i.id)), true); else if ('sela' in d) mark(A, true); else if ('selnone' in d) mark(A, false); };
    el.onchange = e => { const id = e.target.dataset.pubsel; if (id) mark([r.items.find(i => i.id === id)], e.target.checked); };
  }
})();
