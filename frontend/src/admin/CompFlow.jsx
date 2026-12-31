import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../services/api.js';
import FsReviewer from './FsReviewer.jsx';
import { saveWinners } from './model.js';
import { catName, ref } from './Review.jsx';
import { reloadRecords } from './store.js';
import { Empty, Ic, useUi } from './ui.jsx';
import { rankOf, winnerProblems } from './winnerRules.js';

/* Judging & Winners (competition workspace): Selection rounds / Scoring › Final Winners › results publication, using the
   judging data the API keeps (judging_settings_json + GALLERY_REVIEW_HISTORY rows; totals, averages and rankings are
   calculated by the API — GET /api/judging/{id}). The API enforces judge assignment, closed rounds and duplicates. */
/* Entry cards (GET /api/judging/{id}/entries): one page of ${PAGE} at a time, filtered and sorted by the API. A change of the
   query cancels the request in flight and starts again from the first page; further pages load as the grid end comes into
   view (one request at a time, duplicates ignored); a failed page can be retried. Nothing is kept in browser storage. */
const PAGE = 30;
function useEntries(rid, q) {
  const key = JSON.stringify(q);
  const blank = { items: [], total: null, more: false, busy: true, err: '', meta: null };
  const [st, setSt] = useState(blank);
  const ref = useRef(st); ref.current = st;
  const ctl = useRef(null), seq = useRef(0);
  const page = useCallback(offset => {
    ctl.current?.abort(); const c = new AbortController(); ctl.current = c; const n = ++seq.current;
    ref.current = { ...ref.current, busy: true, err: '' }; setSt(ref.current);
    api.get(`/api/judging/${encodeURIComponent(rid)}/entries`, { ...JSON.parse(key), offset, limit: PAGE }, { signal: c.signal }).then(j => {
      if (n !== seq.current) return;
      setSt(x => { const base = offset ? x.items : [], seen = new Set(base.map(i => i.id));
        return { items: [...base, ...j.items.filter(i => !seen.has(i.id))], total: j.total, more: j.has_more, busy: false, err: '', meta: j }; });
    }, e => { if (e.name === 'AbortError' || n !== seq.current) return; setSt(x => ({ ...x, busy: false, err: e.message || 'The entries could not be loaded.' })); });
  }, [rid, key]);
  useEffect(() => { ref.current = blank; setSt(blank); page(0); return () => ctl.current?.abort(); }, [page]);   // eslint-disable-line react-hooks/exhaustive-deps
  const more = useCallback(() => { const x = ref.current; if (!x.busy && x.more && !x.err) page(x.items.length); }, [page]);
  const retry = useCallback(() => page(ref.current.items.length), [page]);
  const reload = useCallback(() => page(0), [page]);
  return { ...st, more, retry, reload };
}
/** Calls onSee when the end of the list comes near the visible area (the grid loads its next page). */
function Sentinel({ onSee }) {
  const el = useRef(null);
  useEffect(() => { const io = new IntersectionObserver(es => es[0].isIntersecting && onSee(), { rootMargin: '700px 0px' }); io.observe(el.current); return () => io.disconnect(); }, [onSee]);
  return <div ref={el} className="a-sentinel" aria-hidden="true" />;
}
const Skeleton = ({ n = 12 }) => <div className="a-tiles" aria-hidden="true">{Array.from({ length: n }, (_, k) =>
  <figure key={k} className="a-tile a-sk"><span className="a-tile-img a-shim" /><figcaption><i className="a-shim" /><i className="a-shim s" /></figcaption></figure>)}</div>;
/** The end of a paged grid: next-page indicator, retry after a failure, or nothing more. */
const PageEnd = ({ P }) => P.err ? <div className="a-pg-end bad" role="alert"><Ic n="alert" s={15} />{P.err}<button type="button" className="a-btn ghost sm" onClick={P.retry}>Retry</button></div>
  : P.more ? <><Sentinel onSee={P.more} />{P.busy && <div className="a-pg-end"><span className="a-spin" />Loading more entries…</div>}</> : null;

const when = iso => iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

export default function CompFlow({ r, stage, setStage, onChange }) {
  const { user, can } = useAuth(); const { toast, confirm } = useUi();
  const [S, setS] = useState(null);
  const load = useCallback(() => api.get('/api/judging/' + encodeURIComponent(r.id)).then(setS, e => toast(e.message, 'bad')), [r.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load, r.updatedAt]);
  if (!S) return <>   {/* the workspace at once: stage bar, the Final Winners layout with its filters, skeleton cards */}
    <nav className="a-flow" aria-label="Competition workflow" aria-busy="true"><span className="a-flow-sk a-shim" /><span className="a-flow-sk a-shim" /></nav>
    {null}
    {(!stage || stage === 'winners') ? <Winners r={r} S={null} refresh={async () => {}} /> : <div className="a-ws-gal"><p className="a-pg-end"><span className="a-spin" />Loading entries…</p><Skeleton /></div>}</>;
  const stages = [...S.rounds.map(x => ({ id: 'r' + x.round_no, name: x.round_name, kind: x.kind, round: x })), { id: 'winners', name: 'Final Winners', kind: 'winners' }];
  const isDone = s => s.kind === 'winners' ? S.results_status === 'confirmed' : s.round.closed;
  const cur = stages.find(s => !isDone(s)) || stages[stages.length - 1];
  const sid = stages.some(s => s.id === stage) ? stage : cur.id, s = stages.find(x => x.id === sid);
  const refresh = async () => { await load(); await onChange?.(); reloadRecords(); };
  return <>
    <nav className="a-flow" aria-label="Competition workflow">{stages.map((x, n) => { const d = isDone(x);
      return <Fragment key={x.id}>{n > 0 && <span className="a-flow-sep"><Ic n="next" s={14} /></span>}<button className={(x.id === sid ? 'on' : '') + (d ? ' done' : '') + (x.id === cur.id ? ' cur' : '')} aria-current={x.id === sid ? 'step' : 'false'} onClick={() => setStage(x.id)}>
        <i>{d ? <Ic n="check" s={13} /> : n + 1}</i><span>{x.name}</span></button></Fragment>; })}</nav>
    {S.method === 'direct' && s.kind === 'winners' && <p className="a-stnote"><Ic n="info" s={15} /> Direct winner selection — choose winners from the approved entries.</p>}
    {s.kind === 'winners' ? <Winners r={r} S={S} refresh={refresh} reloadSummary={load} />
      : <Round r={r} R={s.round} me={user.epf_no} canManage={can('edit')} refresh={refresh} toast={toast} confirm={confirm} />}
  </>;
}

/* ---------- a selection round or the scoring round ---------- */
function Round({ r, R, me, canManage, refresh, toast, confirm }) {
  const [cat, setCat] = useState(''), [fs, setFs] = useState(null), [adv, setAdv] = useState(null);
  const anon = !!r.judging?.anonymous, sel = R.kind === 'selection', mine = (R.judges.length === 0 || R.judges.includes(me)) && !R.closed;
  const P = useEntries(r.id, useMemo(() => ({ stage: 'r' + R.round_no, cat }), [R.round_no, cat]));
  const cards = useMemo(() => new Map(P.items.map(i => [i.id, i])), [P.items]);
  const item = id => { const c = cards.get(id); return c && { ...c, desc: c.title }; };
  const E = R.entries.filter(x => !cat || x.entry.category_id === cat);
  const byId = useMemo(() => new Map(R.entries.map(x => [x.entry.id, x])), [R.entries]);
  const G = P.items.map(c => byId.get(c.id)).filter(Boolean);   // the loaded entries, in page order
  const myVote = x => sel ? x.entry.votes?.[me] : x.entry.scores?.[me];
  const done = E.filter(myVote).length;
  const crit = (r.judging?.criteria || []).filter(c => !c.cat || !cat || c.cat === cat);
  const cast = (x, decision, marks, comment) => api.post('/api/reviews/judge', { kind: r.ctype, record_id: r.id, submission_id: x.entry.submission_id, file_name: x.entry.file_name, round: R.round_no, decision, marks, remarks: comment });
  const close = async () => {
    const picked = adv ?? new Set(R.entries.filter(x => x.entry.recommended).map(x => x.entry.id));
    if (!await confirm(`Close ${R.round_name}?`, <p>{sel ? `${picked.size} of ${R.entries.length} entries advance to the next stage. ` : ''}Judges can no longer change their decisions in this round. It can be reopened with a reason.</p>, 'Close round')) return;
    try { await api.post(`/api/judging/${encodeURIComponent(r.id)}/rounds/${R.round_no}/close`, { advanced: sel ? [...picked] : null }); toast(R.round_name + ' closed.'); setAdv(null); refresh(); } catch (e) { toast(e.message, 'bad'); } };
  const reopen = async () => {
    const why = await confirm(`Reopen ${R.round_name}?`, <p className="a-note">Give a reason — it is kept with the round.</p>, 'Reopen', '', { value: '', render: (v, set) => <textarea className="a-in" rows={2} value={v} onChange={e => set(e.target.value)} placeholder="Reason" /> });
    if (!why) return; try { await api.post(`/api/judging/${encodeURIComponent(r.id)}/rounds/${R.round_no}/reopen`, { reason: why }); toast('Round reopened.'); refresh(); } catch (e) { toast(e.message, 'bad'); } };
  const picked = adv ?? new Set(R.entries.filter(x => x.entry.recommended || x.entry.advanced).map(x => x.entry.id));

  return <>
    <div className="a-sthead"><div><h2>{R.round_name}</h2><small>{R.closed ? `Closed ${when(R.state?.at)}${sel ? ` · ${R.shortlisted} advanced` : ''}` : `${R.judges.length || 'Any'} judge${R.judges.length === 1 ? '' : 's'} · ${R.judges_completed} completed`}
        {sel ? ` · ${{ MANUAL: 'administrator confirms', MAJORITY: 'majority of judges', MINIMUM: `at least ${R.minimum_votes} recommendations` }[R.decision_rule]}` : crit.length ? ` · ${crit.length} criteria` : ''}</small>
        {!mine && !R.closed && <small className="a-t-warn"> You are not assigned to this round — view only.</small>}</div>
      <div className="a-actions">{(r.categories || []).length > 0 && <label className={'a-sel' + (cat ? ' on' : '')}><Ic n="star" s={15} /><select value={cat} aria-label="Category" onChange={e => setCat(e.target.value)}><option value="">All categories</option>{r.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
        {mine && E.length > 0 && <button className="a-btn" disabled={!G.length} onClick={() => setFs({ index: Math.max(0, G.findIndex(x => !myVote(x))) })}><Ic n="full" s={16} />{sel ? 'Start selecting' : 'Start judging'}</button>}
        {canManage && !R.closed && <button className="a-btn ghost" onClick={close}>Close round</button>}{canManage && R.closed && <button className="a-btn ghost" onClick={reopen}>Reopen round</button>}</div></div>
    <div className="a-sstats">{[['Entries', E.length], ['Your decisions', done], sel ? ['Recommended', E.filter(x => x.entry.recommended).length, 'ok'] : ['Fully judged', E.filter(x => x.entry.complete).length, 'ok'], ...(R.closed && sel ? [['Advanced', R.shortlisted, 'pub']] : [])].map(([nm, v, t]) =>
      <span key={nm} className={t || ''}><b>{v}</b><small>{nm}</small></span>)}</div>
    {!E.length ? <Empty>No eligible entries yet — entries need approval{R.round_no > 1 ? ' and to advance from the previous round' : ''}.</Empty>
      : P.total == null ? (P.err ? <PageEnd P={P} /> : <><p className="a-pg-end"><span className="a-spin" />Loading entries…</p><Skeleton /></>)
      : <><div className="a-tiles">{G.map((x, k) => { const i = item(x.entry.id); if (!i) return null; const v = myVote(x);
          return <figure key={x.entry.id} className={'a-tile' + (sel && picked.has(x.entry.id) ? ' sel' : '')}>
            <button className="a-tile-img" aria-label={`Open ${ref(i)} full screen`} onClick={() => setFs({ index: k })}><img src={i.thumb} alt="" loading="lazy" decoding="async" /></button>
            {sel && canManage && !R.closed && <label className="a-tile-chk" title="Advances when the round closes"><input type="checkbox" checked={picked.has(x.entry.id)} aria-label="Advance"
              onChange={e => { const s = new Set(picked); e.target.checked ? s.add(x.entry.id) : s.delete(x.entry.id); setAdv(s); }} /></label>}
            <span className="a-tile-sc">{sel ? `${x.entry.yes} yes · ${x.entry.no} no` : x.entry.average != null ? `${x.entry.average} avg · ${x.entry.judged}/${x.entry.of}` : '—'}{x.rank ? ` · #${x.rank}` : ''}</span>
            {v && <span className={'a-tile-st ' + (sel ? (v === 'yes' ? 's-ok' : 's-bad') : v.draft ? 's-pend' : 's-ok')}><i />{sel ? (v === 'yes' ? 'Your vote: yes' : 'Your vote: no') : v.draft ? 'Draft' : 'Scored ' + v.score}</span>}
            <figcaption>{anon ? ref(i) : `${i.by}${i.branch ? ' · ' + i.branch : ''}`}{i.cat ? ' · ' + catName(r, i.cat) : ''}</figcaption></figure>; })}</div><PageEnd P={P} /></>}
    {fs && <FsReviewer title={r.name} sub={R.round_name} keys={G.map(x => x.entry.id)} index={fs.index} panelOpen
      item={k => { const i = item(k); if (G.length - G.findIndex(x => x.entry.id === k) <= 3) setTimeout(P.more); return i && { src: i.url, thumb: i.thumb, label: anon ? ref(i) : i.title || i.desc, cat: i.cat ? catName(r, i.cat) : '' }; }}
      actions={k => { const x = E.find(e => e.entry.id === k); if (!mine) return [{ id: 'skip', label: 'Next', icon: 'skip', tone: 'ghost', key: 's' }];
        return sel ? [{ id: 'no', label: 'Not shortlisted', icon: 'x', tone: 'bad', key: 'n', on: x?.entry.votes?.[me] === 'no' }, { id: 'skip', label: 'Skip', icon: 'skip', tone: 'ghost', key: 's' }, { id: 'yes', label: 'Shortlist', icon: 'check', tone: 'ok', key: 'y', on: x?.entry.votes?.[me] === 'yes' }]
          : [{ id: 'skip', label: 'Skip', icon: 'skip', tone: 'ghost', key: 's' }, { id: 'score', label: 'Submit score', icon: 'check', tone: 'ok', key: 'enter' }]; }}
      act={async (k, id) => { if (id === 'skip') return { count: true }; const x = E.find(e => e.entry.id === k);
        try { if (sel) await cast(x, id === 'yes' ? 'SHORTLISTED' : 'NOT_SHORTLISTED');
          else { const m = marksOf.current; await cast(x, 'SCORED', m.marks, m.comment); }
          await refresh(); return { count: true }; } catch (e) { toast(e.message, 'bad'); return false; } }}
      panel={sel ? undefined : k => <ScorePanel key={k} crit={crit} prev={R.entries.find(e => e.entry.id === k)?.entry.scores?.[me]} onDraft={async m => { const x = E.find(e => e.entry.id === k);
        try { await cast(x, 'SCORE_DRAFT', m.marks, m.comment); toast('Draft saved.'); await refresh(); } catch (e) { toast(e.message, 'bad'); } }} />}
      labels={{ yes: 'Shortlisted', no: 'Not shortlisted', score: 'Scored' }}
      help={sel ? [['Y', 'Shortlist'], ['N', 'Not shortlisted'], ['S', 'Skip']] : [['S', 'Skip']]}
      onClose={() => setFs(null)} />}
  </>;
}

/* the judge's marks for the entry on screen (read by the Submit score action) */
const marksOf = { current: { marks: {}, comment: '' } };
function ScorePanel({ crit, prev, onDraft }) {
  const p = (() => { try { return prev?.remarks ? JSON.parse(prev.remarks) : null; } catch { return null; } })();
  const [m, setM] = useState(p?.marks || {}), [c, setC] = useState(p?.comment || '');
  marksOf.current = { marks: Object.fromEntries(Object.entries(m).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, +v])), comment: c };
  const total = crit.reduce((n, x) => n + (+m[x.id] || 0), 0), max = crit.reduce((n, x) => n + (+x.max || 0), 0);
  return <div className="a-fs-info a-score">{crit.length ? crit.map(x => <label key={x.id} className="a-field">{x.name} <small>out of {x.max}{x.desc ? ' · ' + x.desc : ''}</small>
      <input type="number" min="0" max={x.max} step="0.5" value={m[x.id] ?? ''} onChange={e => setM({ ...m, [x.id]: e.target.value })} /></label>)
    : <label className="a-field">Score<input type="number" min="0" value={m.total ?? ''} onChange={e => setM({ total: e.target.value })} /></label>}
    {crit.length > 0 && <p><b>Total {total}</b> of {max}</p>}
    <label className="a-field">Comment <small>Private — never shown publicly</small><textarea rows={2} value={c} onChange={e => setC(e.target.value)} /></label>
    {prev && <small className="a-note">{prev.draft ? 'Draft saved' : 'Submitted ' + prev.score} · {when(prev.at)}</small>}
    <button type="button" className="a-btn ghost sm" onClick={() => onDraft(marksOf.current)}>Save draft</button></div>;
}

/* ---------- Final winners (static admin: winnersStage) — filters, Grid / Ranked list, awards from the full-screen viewer or the
   list; every change is saved at once (winners_json; the results become a draft); confirming needs a reason when the choice
   overrides the score ranking or judging is incomplete; reopening always needs one; publish / hide the results. ---------- */
const LS = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* preference */ } } };
function Winners({ r, S, refresh, reloadSummary }) {
  const { can, user } = useAuth(); const { toast, confirm } = useUi();
  const ready = !!S, J = r.judging || {}, scored = !!S?.rounds.some(x => x.kind === 'scoring');
  const conf = S?.results_status === 'confirmed', canConfirm = user.roles.includes('admin') || (J.confirmBy === 'manager' && user.roles.includes('manager'));
  const edit = ready && !conf && (can('edit') || canConfirm || can('judge'));
  const anonCfg = !!J.anonymous;
  const [F, setF0] = useState({ cat: '', award: '', js: '', sort: '', who: false, view: 'grid' });
  const setF = p => setF0(f => ({ ...f, ...p }));
  const sort = F.sort || (scored ? 'high' : 'ref');
  const [fpc, setFpc] = useState(LS.get('slic.admin.fpCollapsed') === '1'), [sheet, setSheet] = useState(false), [fs, setFs] = useState(null), [busy, setBusy] = useState(false);
  const anon = anonCfg && !F.who;
  // the entries on screen: one page at a time from the API (filters and sorting applied there)
  const P = useEntries(r.id, useMemo(() => ({ stage: 'winners', cat: F.cat, award: F.award, js: F.js, sort, who: F.who }), [F.cat, F.award, F.js, sort, F.who]));
  const E = P.items;
  // the selected winners (stable "submission:file" ids, from winners_json) — complete whatever pages are loaded; their cards are
  // fetched by id when they are not on a loaded page
  const [loc, setLoc] = useState(null);   // { list, ver } after a change saved here; dropped when the record is reloaded
  useEffect(() => { setLoc(null); }, [r.updatedAt, r.winners]);
  const W = useMemo(() => loc?.list ?? (r.winners || []).slice().sort((a, b) => a.order - b.order), [loc, r.winners]);
  const ver = loc?.ver ?? r.updatedAt;
  const winMap = useMemo(() => new Map(W.map(w => [w.entry, w])), [W]);
  const [wc, setWc] = useState({});
  const cards = useMemo(() => { const m = new Map(Object.entries(wc)); E.forEach(i => m.set(i.id, i)); return m; }, [wc, E]);
  const missing = W.map(w => w.entry).filter(id => !cards.has(id)).join(',');
  useEffect(() => { if (!missing) return; let on = true;
    api.get(`/api/judging/${encodeURIComponent(r.id)}/entries`, { ids: missing }).then(j => on && setWc(m => ({ ...m, ...Object.fromEntries(j.items.map(i => [i.id, i])) })), () => {});
    return () => { on = false; }; }, [missing, r.id]);
  const card = id => cards.get(id);
  const awards = (r.awards || []).length ? r.awards : ['Winner'];
  const winOf = id => winMap.get(id);
  const label = i => anon ? ref(i) : `${i.by}${i.branch ? ' · ' + i.branch : ''}`;

  // checks (static winnerErrors / overridesOf) — on the complete winner list
  const by = {}; W.forEach(w => { const i = card(w.entry); if (i) (by[i.cat || ''] = by[i.cat || ''] || []).push(w); });
  const errs = winnerProblems(W, J, r.awards || [], id => card(id)?.cat || '', c => catName(r, c));   // admin/winnerRules.js (= backend WinnerRules)
  const ov = !scored ? [] : W.filter(w => { const i = card(w.entry), rk = i?.rank; return i && (rk == null || rk > (by[i.cat || ''] || []).length); });
  const incomplete = scored ? P.meta?.incomplete ?? 0 : 0;

  const run = async (fn, msg) => { setBusy(true); try { await fn(); if (msg) toast(msg); await refresh(); if (F.award) P.reload(); return true; } catch (e) { toast(e.message, 'bad'); await refresh(); return false; } finally { setBusy(false); } };
  /* a winner change: shown at once, saved (the whole winners list with the version it was based on — a stale edit is refused),
     then only the small judging summary is refreshed; loaded pages, filters and scroll position stay. A failure restores the
     previous list and reloads everything. */
  const change = async list => {
    const before = loc, next = list.map((w, k) => ({ ...w, order: k + 1 }));
    setLoc({ list: next, ver }); setBusy(true);
    try { const res = await saveWinners({ ...r, updatedAt: ver, winners: next }); setLoc({ list: next, ver: res.updated_at }); await reloadSummary(); if (F.award) P.reload(); return true; }
    catch (e) { setLoc(before); toast(e.message, 'bad'); await refresh(); return false; }
    finally { setBusy(false); } };
  const setAward = (id, award) => { const w = winOf(id);
    const list = !award ? W.filter(x => x.entry !== id) : w ? W.map(x => x.entry === id ? { ...x, award, rank: rankOf(J, r.awards || [], award) } : x)
      : [...W, { entry: id, award, rank: rankOf(J, r.awards || [], award), order: W.length + 1 }];
    return change(list); };
  const post = (p, reason) => api.post(`/api/judging/${encodeURIComponent(r.id)}/results/${p}`, reason ? { reason } : {});
  const reasonInput = (v, set) => <label className="a-field">Reason <i className="req">*</i><small>Recorded with the results</small><textarea rows={2} value={v} onChange={e => set(e.target.value)} /></label>;
  const doConfirm = async () => {
    if (errs.length) return toast('Fix the highlighted problems before confirming.', 'bad');
    if (!W.length) return toast('Select at least one winner first.', 'warn');
    const need = incomplete || ov.length;
    const why = await confirm('Confirm final results?', <><p><b>{W.length}</b> winner{W.length === 1 ? '' : 's'} will be confirmed. Results stay private until you publish them.</p>
      {incomplete > 0 && <div className="a-warn sm"><Ic n="alert" s={16} /><div>{incomplete} eligible entr{incomplete === 1 ? 'y has' : 'ies have'} incomplete judging. Confirming overrides this requirement.</div></div>}
      {ov.length > 0 && <div className="a-warn sm"><Ic n="alert" s={16} /><div>{ov.length} winner{ov.length === 1 ? ' is' : 's are'} outside the recommended score ranking.</div></div>}</>,
      'Confirm results', '', need ? { value: '', render: reasonInput } : undefined);
    if (!why) return;
    if (need && !String(why).trim()) return toast('A reason is required to confirm with overrides or incomplete judging.', 'warn');
    run(() => post('confirm', need ? String(why) : null), 'Final results confirmed. Publish them when ready.'); };
  const doReopen = async () => {
    const why = await confirm('Reopen final results?', <p>Winners can be changed again. The results are hidden from the public website until they are confirmed and published again.</p>, 'Reopen', 'danger', { value: '', render: reasonInput });
    if (!why) return;
    if (!String(why).trim()) return toast('A reason is required.', 'warn');
    run(() => post('reopen', String(why)), 'Results reopened.'); };
  const move = (k, d) => { const a = W.slice(); [a[k], a[k + d]] = [a[k + d], a[k]]; change(a); };
  const patch = (id, p) => change(W.map(w => w.entry === id ? { ...w, ...p } : w));
  const arrange = can('edit') || canConfirm;
  // a filter change starts at the top of the grid
  const scroller = useRef(null);
  useEffect(() => { scroller.current?.scrollTo?.(0, 0); }, [F.cat, F.award, F.js, sort, F.who]);

  const nf = !!F.cat + !!F.award + !!F.js;
  const fpf = (l, node) => <div className="a-fp-f"><span className="a-fp-l">{l}</span>{node}</div>;
  const sel = (k, icon, opts, all, aria, value = F[k]) => <label className={'a-sel' + (F[k] && all ? ' on' : '')}><Ic n={icon} s={15} /><select value={value} aria-label={aria} onChange={e => setF({ [k]: e.target.value })}>{all && <option value="">{all}</option>}{opts.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>;
  const panel = <><div className="a-fp-bg" onClick={() => setSheet(false)} /><aside className="a-fp" aria-label="Filters">
    <header className="a-fp-h"><button type="button" className="a-fp-rail" aria-label="Show filters" onClick={() => { setFpc(false); LS.set('slic.admin.fpCollapsed', '0'); }}><Ic n="filter" s={17} />{nf ? <em className="a-badge">{nf}</em> : null}</button>
      <b><Ic n="filter" s={15} />Filters{nf ? <> <em>({nf})</em></> : null}</b>
      <button type="button" className="a-ibtn a-fp-x" aria-label="Collapse filters" onClick={() => { setFpc(true); LS.set('slic.admin.fpCollapsed', '1'); }}><Ic n="collapse" s={15} /></button>
      <button type="button" className="a-ibtn a-fp-close" aria-label="Close filters" onClick={() => setSheet(false)}><Ic n="x" s={16} /></button></header>
    <div className="a-fp-b">
      {(r.categories || []).length > 0 && fpf('Competition category', sel('cat', 'star', r.categories.map(c => [c.id, `${c.name}${P.meta?.category_counts ? ` (${P.meta.category_counts[c.id] || 0})` : ''}`]), 'All categories', 'Category'))}
      {fpf('Winner status', sel('award', 'award', [['-', 'No award'], ...awards.map(a => [a, a])], 'All entries', 'Award'))}
      {scored && fpf('Judging status', sel('js', 'check', [['complete', 'Judging complete'], ['incomplete', 'Judging incomplete']], 'Any judging status', 'Judging status'))}
      {fpf('Sort order', sel('sort', 'down', [...(scored ? [['high', 'Highest score'], ['low', 'Lowest score']] : []), ['cat', 'Category'], ['ref', 'Entry order'], ...(anon ? [] : [['name', 'Participant name'], ['branch', 'Branch']])], null, 'Sort', sort))}
      {anonCfg && can('edit') && <label className="a-check"><input type="checkbox" checked={F.who} onChange={e => setF({ who: e.target.checked })} /> Show participant details</label>}
    </div>
    <footer className="a-fp-foot"><button type="button" className="a-link" disabled={!nf} onClick={() => setF({ cat: '', award: '', js: '' })}>{nf ? 'Reset filters' : 'No filters applied'}</button>
      <button type="button" className="a-btn sm a-fp-apply" onClick={() => setSheet(false)}>Apply filters</button></footer></aside></>;

  const first = P.total == null;   // the first page of this filter is still on its way (skeleton, no count yet)
  const resAt = S?.results_at ? ' ' + when(S.results_at) : '';
  const tile = (i, k) => { const w = winOf(i.id);
    return <figure key={i.id} className={'a-tile' + (w ? ' win' : '')}><button className="a-tile-img" aria-label={`Open ${ref(i)} full screen`} onClick={() => setFs(k)}><img src={i.thumb} alt="" loading="lazy" decoding="async" /></button>
      {w && <span className="a-tile-award"><Ic n="award" s={13} />{w.award}</span>}
      {scored && <span className={'a-tile-sc' + (i.complete ? ' ok' : ' draft')} title={`${i.judged ?? 0}/${i.of ?? 0} judges`}>{i.average ?? '—'}{i.rank ? ` · #${i.rank}` : ''}</span>}
      <figcaption>{label(i)}{i.cat && <small>{catName(r, i.cat)}</small>}</figcaption></figure>; };
  return <>
    <div className="a-sthead"><div><h2>Final Winners</h2><small>{!ready ? 'Loading judging status…' : <>{conf ? `Confirmed${resAt || ' (published results)'}` : S.results_status === 'draft' ? `Draft saved${resAt}` : 'Not saved yet'} · {W.length} winner{W.length === 1 ? '' : 's'}{J.winnersN ? ` · up to ${J.winnersN} per category` : ''} · {J.winnerMode === 'equal' ? 'equal recognition' : 'ranked'}
        {conf && ` · ${S.results_public ? 'shown on the public website' : 'not public yet'}`}</>}</small></div>
      <div className="a-actions">{!ready ? canConfirm && <button className="a-btn" disabled><Ic n="check" s={16} />Confirm final results</button>
        : conf ? <>{canConfirm && <button className="a-btn ghost" disabled={busy} onClick={doReopen}>Reopen results</button>}
          {can('publish') && (S.results_public ? <button className="a-btn ghost" disabled={busy} onClick={() => run(() => post('hide'), 'Results hidden from the public website.')}>Hide results</button>
            : <button className="a-btn" disabled={busy} onClick={() => run(() => post('publish'), 'Results published on the public website.')}><Ic n="publish" s={16} />Publish results</button>)}</>
        : canConfirm && <button className="a-btn" disabled={busy || first} onClick={doConfirm}><Ic n="check" s={16} />Confirm final results</button>}</div></div>
    {errs.length > 0 && <div className="a-err" role="alert"><b>Please check:</b><ul>{errs.map(x => <li key={x}>{x}</li>)}</ul></div>}
    {ov.length > 0 && !conf && <div className="a-warn sm"><Ic n="alert" s={16} /><div>{ov.length} winner{ov.length === 1 ? ' differs' : 's differ'} from the score ranking. A reason is required when confirming.</div></div>}
    <div className={'a-ws embed' + (fpc ? ' fpc' : '') + (sheet ? ' sheet' : '')}><div className="a-ws-main">{panel}
      <section className="a-ws-gal"><div className="a-ws-act"><div className="a-ws-al">{first ? <span className="a-ld-note"><span className="a-spin" />Loading entries…</span>
          : <span><b>{P.total}</b> {P.total === 1 ? 'entry' : 'entries'}{P.items.length < P.total ? <small> · {P.items.length} shown</small> : null}</span>}</div>
        <div className="a-ws-ar"><button type="button" className="a-btn ghost sm a-ws-fbtn" aria-label="Filters" onClick={() => setSheet(true)}><Ic n="filter" s={16} />{nf ? <em className="a-badge">{nf}</em> : null}</button>
          <div className="a-seg">{[['grid', 'grid', 'Grid'], ['list', 'list', 'Ranked list']].map(([k, ic, nm]) => <button key={k} className={F.view === k ? 'on' : ''} title={nm} onClick={() => setF({ view: k })}><Ic n={ic} s={16} /><span className="hide-m">{nm}</span></button>)}</div></div></div>
        <div className="a-ws-scroll" ref={scroller}>{first ? (P.err ? <PageEnd P={P} /> : <Skeleton />)
          : !E.length ? <Empty>{nf ? 'No entries match the selected filters.' : 'No eligible entries yet.'}</Empty>
          : F.view === 'grid' ? <div className="a-fadein"><div className="a-tiles">{E.map(tile)}</div><PageEnd P={P} /></div>
          : <div className="a-table-wrap a-fadein"><table className="a-table compact a-wtable"><thead><tr><th>Entry</th><th>Category</th>{scored && <><th className="n">Average</th><th className="n">Rec. rank</th></>}<th>Award</th></tr></thead><tbody>
              {E.map((i, k) => { const w = winOf(i.id); return <tr key={i.id} className={w ? 'win' : ''}>
                <td><button className="a-name a-plain" onClick={() => setFs(k)}><span className="a-thumb"><img src={i.thumb} alt="" loading="lazy" decoding="async" /></span><span><b>{ref(i)}</b><small>{anon ? '' : i.by}</small></span></button></td>
                <td>{catName(r, i.cat) || '—'}</td>
                {scored && <><td className="n"><b>{i.average ?? '—'}</b>{i.complete ? '' : <small className="a-t-warn"> incomplete</small>}</td><td className="n">{i.rank || '—'}</td></>}
                <td><select value={w?.award || ''} disabled={!edit || busy} aria-label={`Award for ${ref(i)}`} onChange={e => setAward(i.id, e.target.value)}><option value="">—</option>{awards.map(a => <option key={a}>{a}</option>)}</select></td></tr>; })}</tbody></table><PageEnd P={P} /></div>}</div>
      </section></div></div>
    <section className="a-card a-wsum"><h3>Selected winners ({W.length})</h3>{!W.length ? <p className="a-note">Open an entry and choose “Select as winner”, or set an award in the ranked list.</p>
      : <div className="a-table-wrap"><table className="a-table compact"><thead><tr><th>#</th><th>Entry</th><th>Award</th>{J.winnerMode !== 'equal' && <th className="n">Rank</th>}<th>Featured</th><th /></tr></thead><tbody>
        {W.map((w, k) => { const i = card(w.entry); return <tr key={w.entry + w.rank}><td>{k + 1}</td>
          <td>{i ? <span className="a-name"><span className="a-thumb"><img src={i.thumb} alt="" loading="lazy" decoding="async" /></span><span><b>{anon ? ref(i) : i.title || ref(i)}</b><small>{anon ? '' : i.by + ' · '}{ref(i)}{i.cat ? ' · ' + catName(r, i.cat) : ''}</small></span></span>
            : <span className="a-name"><span className="a-thumb a-shim" /><span><b>{ref({ id: w.entry })}</b><small>Loading…</small></span></span>}</td>
          <td><select value={w.award} disabled={!edit || busy} aria-label="Award" onChange={e => setAward(w.entry, e.target.value)}>{[...new Set([...awards, w.award])].map(a => <option key={a}>{a}</option>)}</select></td>
          {J.winnerMode !== 'equal' && <td className="n"><input type="number" min="1" style={{ width: 64 }} defaultValue={w.rank} disabled={!edit || busy} aria-label="Rank" onBlur={e => { const v = e.target.value === '' ? '' : +e.target.value; if (v !== (w.rank ?? '')) patch(w.entry, { rank: v }); }} /></td>}
          <td><input type="checkbox" checked={!!w.featured} disabled={busy || !arrange || !ready} aria-label="Featured" onChange={e => patch(w.entry, { featured: e.target.checked })} /></td>
          <td className="a-row-act">{arrange && <span className="a-rowb"><button type="button" aria-label="Move up" disabled={!k || busy || !ready} onClick={() => move(k, -1)}><Ic n="up" s={13} /></button>
            <button type="button" aria-label="Move down" disabled={k === W.length - 1 || busy || !ready} onClick={() => move(k, 1)}><Ic n="down" s={13} /></button>
            {edit && <button type="button" aria-label="Remove winner" disabled={busy} onClick={() => setAward(w.entry, '')}><Ic n="trash" s={13} /></button>}</span>}</td></tr>; })}</tbody></table></div>}</section>
    {fs != null && <FsReviewer title={r.name} sub="Final Winners" keys={E.map(i => i.id)} index={fs}
      item={k => { const i = card(k); if (E.length - E.findIndex(x => x.id === k) <= 3) setTimeout(P.more); return i && { src: i.url, thumb: i.thumb, label: anon ? ref(i) : i.title, cat: i.cat ? catName(r, i.cat) : '' }; }}
      panel={k => { const i = card(k), w = winOf(k); if (!i) return null;
        return <div className="a-fs-info"><dl><dt>Entry</dt><dd>{ref(i)}</dd>{i.cat && <><dt>Category</dt><dd>{catName(r, i.cat)}</dd></>}{i.title && !anon && <><dt>Title</dt><dd>{i.title}</dd></>}{!anon && <><dt>Participant</dt><dd>{label(i)}</dd></>}</dl>
          {w && <p className="a-fs-win"><Ic n="award" s={16} /> {w.award}</p>}
          {scored && <div className="a-fs-scores"><b>Scores</b><p className="tot"><span>Average</span><b>{i.average ?? '—'}</b></p>{i.rank && <small>Recommended rank #{i.rank} in {catName(r, i.cat) || 'competition'}</small>}{!i.complete && <small className="a-t-warn">Judging incomplete</small>}</div>}</div>; }}
      actions={k => { const w = winOf(k); return edit ? [w ? { id: 'remove', label: 'Remove winner', icon: 'x', tone: 'bad', key: 'x' } : { id: 'win', label: 'Select as winner', icon: 'award', tone: 'gold', key: 'w' }, ...(w ? [{ id: 'win', label: 'Change award', icon: 'award', tone: 'gold', key: 'w' }] : [])] : []; }}
      act={async (k, id, fa) => { const prev = winOf(k)?.award || '';
        if (id === 'remove') return await setAward(k, '') && { advance: false, undo: () => setAward(k, prev) };
        const a = await fa.ask({ title: 'Assign award', options: awards, ok: 'Assign', tone: 'gold', value: prev, placeholder: 'Note (optional)', require: true });
        if (!a || !a.choice) return false;
        return await setAward(k, a.choice) && { advance: false, undo: () => setAward(k, prev) }; }}
      labels={{ win: 'Awards assigned', remove: 'Removed' }} help={[['W', 'Select as winner / change award'], ['X', 'Remove winner']]} onClose={() => setFs(null)} />}
  </>;
}

