import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../services/api.js';
import { useDirectory } from './ConfigForm.jsx';
import { loadRecord } from './model.js';
import Review from './Review.jsx';
import { fmt, href, reloadRecords, useRecords } from './store.js';
import { Chip, Dd, Empty, Head, Ic, Search } from './ui.jsx';

/* Approval pages (static admin: admin-approvals.js). /admin/approvals/events (Show: pending / completed / all) and
   /admin/approvals/competitions?ct=open|internal (card per record), /admin/approvals/event/:id (one event's review grid),
   /admin/approvals/all (every photograph). Decisions go through the API (/api/reviews/*) — the same service as the workspace. */
const evStats = r => { const c = r.counts, done = c.Approved + c.Rejected; return { ...c, done, pct: c.total ? Math.round(done / c.total * 100) : null }; };
const Progress = ({ pct, label, tone = '' }) => <div className="a-ac-prog">{pct != null && <span className={'a-pbar ' + tone} role="progressbar" aria-valuenow={pct} aria-valuemin="0" aria-valuemax="100" aria-label={label}><i style={{ width: pct + '%' }} /></span>}<small>{label}</small></div>;
const Stats = ({ list }) => <dl className="a-ac-stats">{list.map(([n, v, t]) => <div key={n} className={t || ''}><dd>{v}</dd><dt>{n}</dt></div>)}</dl>;
const CardTop = ({ r, meta }) => <div className="a-ac-top"><span className="a-ac-img">{r.cover ? <img src={r.cover.replace(/(\.[a-z0-9]+)$/i, '-t$1')} onError={e => { e.currentTarget.src = r.cover; }} alt="" loading="lazy" /> : <Ic n="image" s={20} />}</span>
  <div className="a-ac-t"><h3 title={r.name}>{r.name}</h3>{meta.map((m, i) => <small key={i}>{m}</small>)}</div></div>;
const REVIEW = [['attention', 'Needs attention'], ['pending', 'Pending approval'], ['judging', 'Judging in progress'], ['final', 'Ready for final selection'], ['confirmed', 'Results confirmed'], ['published', 'Published']];
const STAGE = [['approve', 'Entry approval'], ['round', 'Selection rounds'], ['score', 'Judging'], ['winners', 'Final winners'], ['publish', 'Preview & publish']];
const ACTION = { approve: 'Review entries', round: 'Continue selection', score: 'Continue judging', winners: 'Select winners', publish: 'Preview & publish' };
const PST = {};   // filters per page — kept while moving around the admin

/* the competition's current stage from the judging summary (GET /api/judging/{id}) */
function stageOf(r, S) {
  if (r.counts.Pending > 0 || !S) return { kind: 'approve', name: 'Entry approval', pct: r.counts.total ? Math.round((r.counts.total - r.counts.Pending) / r.counts.total * 100) : null, label: r.counts.total ? `${r.counts.total - r.counts.Pending} of ${r.counts.total} reviewed` : 'No entries yet' };
  const open = S.rounds.find(x => !x.closed);
  if (open) { const n = open.judges.length || 1; return { kind: open.kind === 'scoring' ? 'score' : 'round', id: 'r' + open.round_no, name: open.round_name, pct: Math.round(open.judges_completed / n * 100), label: `${open.judges_completed} of ${n} judge${n === 1 ? '' : 's'} completed` }; }
  if (S.results_status !== 'confirmed') return { kind: 'winners', id: 'winners', name: 'Final winners', pct: null, label: r.winners ? `${r.winners} winner${r.winners === 1 ? '' : 's'} selected` : 'Winners not selected' };
  return { kind: 'publish', id: 'winners', name: S.results_public ? 'Results published' : 'Preview & publish', pct: 100, label: S.results_public ? 'Results on the public website' : 'Results confirmed — not public yet' };
}

export function ApprovalList({ comp }) {
  const { can } = useAuth(); const [recs] = useRecords(); const [q, setQ] = useSearchParams(); const navigate = useNavigate();
  const key = comp ? 'competitions' : 'events';
  const [S, setS0] = useState(() => PST[key] || (PST[key] = { t: '', sub: '', rev: '', stage: '', view: 'pending', ct: 'open', sort: comp ? 'attention' : 'pending' }));
  const setS = o => setS0(s => (PST[key] = { ...s, ...o }));
  useEffect(() => { const ct = q.get('ct'), v = q.get('view'); if (['open', 'internal'].includes(ct)) setS({ ct }); if (['pending', 'all', 'done'].includes(v)) setS({ view: v }); }, [q]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [J, setJ] = useState({});
  const may = can(comp ? 'judge' : 'review');
  const pool = useMemo(() => (recs || []).filter(r => !r.archived && r.kind === (comp ? 'competition' : 'event')), [recs, comp]);
  const recsIn = comp ? pool.filter(r => r.ctype === S.ct) : pool;
  // judging summaries of the competitions on screen (one request each; a handful of records)
  useEffect(() => { if (!comp || !may) return; let on = true;
    recsIn.filter(r => !(r.id in J)).forEach(r => api.get('/api/judging/' + encodeURIComponent(r.id)).then(s => on && setJ(j => ({ ...j, [r.id]: s })), () => on && setJ(j => ({ ...j, [r.id]: null }))));
    return () => { on = false; }; }, [comp, may, S.ct, recs]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (!recs) return null;
  if (!may) return <><Head title={comp ? 'Competition Approvals' : 'Event Approvals'} icon={comp ? 'award' : 'check'} /><Empty>Your role does not include reviewing these submissions.</Empty></>;
  const stg = r => stageOf(r, J[r.id]);
  const attention = r => { const s = stg(r); return r.counts.Pending > 0 || s.kind === 'round' || s.kind === 'score' || s.kind === 'winners'; };
  const reviewOf = (r, k) => { const s = stg(r); return { attention: attention(r), pending: r.counts.Pending > 0, judging: s.kind === 'round' || s.kind === 'score', final: s.kind === 'winners', confirmed: J[r.id]?.results_status === 'confirmed', published: r.pub === 'Published' }[k]; };
  const view = comp ? S.ct : S.view;
  const pass = r => { const s = evStats(r);
    if (!comp && view === 'pending' && !s.Pending) return false; if (!comp && view === 'done' && (s.Pending || !s.total)) return false;
    return (!S.t || r.name.toLowerCase().includes(S.t.toLowerCase())) && (!S.sub || r.subStatus === S.sub) && (!S.rev || reviewOf(r, S.rev)) && (!S.stage || stg(r).kind === S.stage); };
  const SORT = { pending: (a, b) => b.counts.Pending - a.counts.Pending || (b.date || '').localeCompare(a.date || ''), attention: (a, b) => attention(b) - attention(a) || (b.date || '').localeCompare(a.date || ''),
    new: (a, b) => (b.date || '').localeCompare(a.date || ''), old: (a, b) => (a.date || '').localeCompare(b.date || ''), name: (a, b) => a.name.localeCompare(b.name) };
  const SORTS = comp ? [['attention', 'Attention first'], ['new', 'Newest first'], ['old', 'Oldest first'], ['name', 'Name A–Z']] : [['pending', 'Most pending first'], ['new', 'Newest first'], ['old', 'Oldest first'], ['name', 'Name A–Z']];
  const L = recsIn.filter(pass).sort(SORT[S.sort] || SORT.new), noun = comp ? 'competition' : 'event';
  const pend = recsIn.reduce((n, r) => n + r.counts.Pending, 0), pc = t => pool.filter(r => r.ctype === t).reduce((n, r) => n + r.counts.Pending, 0);
  const active = ['sub', 'rev', 'stage'].filter(k => S[k]);
  const LBL = { sub: v => 'Submissions ' + v.toLowerCase(), rev: v => (REVIEW.find(x => x[0] === v) || [])[1], stage: v => (STAGE.find(x => x[0] === v) || [])[1] };
  const [fopen, setFopen] = [S._fo, v => setS({ _fo: v })];

  const evCard = r => { const s = evStats(r), st = r.subStatus;
    return <article key={r.id} className={'a-ac' + (s.Pending ? ' need' : '')}><CardTop r={r} meta={[fmt(r.date), `${st === 'Closed' ? 'Closed' : st === 'Upcoming' ? 'Opens' : 'Closes'} ${fmt(st === 'Upcoming' ? r.sub.open : r.sub.close)}`]} />
      <Stats list={[['Total', s.total], ['Pending', s.Pending, 'pend'], ['Approved', s.Approved, 'ok'], ['Rejected', s.Rejected, 'bad']]} />
      <Progress pct={s.pct} label={s.total ? `${s.done} of ${s.total} reviewed · ${s.pct}%` : 'No photographs submitted yet'} tone={s.Pending ? '' : 'done'} />
      <div className="a-ac-foot">{s.Pending ? <span className="a-need-t"><Ic n="clock" s={14} />Needs review</span> : <span className="a-ok-t"><Ic n="check" s={14} />{s.total ? 'Review complete' : 'Nothing to review'}</span>}
        <Link className={'a-btn sm' + (s.Pending ? '' : ' ghost')} to={`/admin/approvals/event/${encodeURIComponent(r.id)}`}>{s.Pending ? 'Review photos' : 'View photos'}</Link></div></article>; };
  const compCard = r => { const c = r.counts, S2 = J[r.id], cur = stg(r), conf = S2?.results_status === 'confirmed', pub = r.pub === 'Published';
    const sel = S2?.rounds.find(x => x.kind === 'selection'), sc = S2?.rounds.find(x => x.kind === 'scoring');
    const fourth = sel ? ['Shortlisted', sel.shortlisted ?? 0, 'sl'] : sc ? ['Judged', sc.entries.filter(x => x.entry.complete).length, 'sl'] : ['Winners', r.winners || 0, 'gold'];
    const result = conf ? (c.Pending ? `Results confirmed for earlier entries · ${c.Pending} new ${c.Pending === 1 ? 'entry' : 'entries'} pending` : `Results confirmed · ${r.winners} winner${r.winners === 1 ? '' : 's'}`) : r.winners ? `${r.winners} winner${r.winners === 1 ? '' : 's'} in draft` : 'Winners not selected';
    const method = !S2 ? '' : S2.method === 'direct' ? 'Direct winner selection' : S2.method === 'points' ? 'Points-based judging' : S2.method === 'combined' ? 'Shortlist & scoring' : 'Selection rounds';
    const to = cur.kind === 'approve' ? `/admin/competitions/${encodeURIComponent(r.id)}?tab=entries&status=Pending` : `/admin/competitions/${encodeURIComponent(r.id)}?tab=judging&stage=${cur.id}`;
    return <article key={r.id} className={'a-ac' + (attention(r) ? ' need' : '')}><CardTop r={r} meta={[fmt(r.date), method]} />
      <Stats list={[['Entries', c.total], ['Pending', c.Pending, 'pend'], ['Approved', c.Approved, 'ok'], fourth]} />
      <div className="a-ac-stage"><span className="a-stage-t"><Ic n="next" s={13} />{cur.name}</span><Progress pct={cur.pct} label={cur.label} tone={cur.pct === 100 ? 'done' : ''} /></div>
      <div className="a-ac-foot"><span className={conf ? 'a-gold-t' : 'a-mut-t'}><Ic n="award" s={14} />{result}{pub ? ' · Published' : ''}</span>
        <Link className={'a-btn sm' + (attention(r) ? '' : ' ghost')} to={to}>{cur.kind === 'publish' && pub ? 'Manage competition' : ACTION[cur.kind]}</Link></div></article>; };

  return <>
    <Head title={comp ? 'Competition Approvals' : 'Event Approvals'} icon={comp ? 'award' : 'check'} chip={pend ? <Chip tone="pend">{pend} {comp ? (pend === 1 ? 'entry' : 'entries') : (pend === 1 ? 'photograph' : 'photographs')} pending</Chip> : <Chip tone="ok">Nothing pending</Chip>}
      actions={<>{!comp && can('review') && <Link className="a-btn ghost" to="/admin/approvals/all"><Ic n="photos" s={16} />All photographs</Link>}{can('upload') && <Link className="a-btn ghost" to="/admin/upload"><Ic n="upload" s={16} />Upload media</Link>}</>} />
    <div className="a-xbar">{comp ? <div className="a-xbar-l a-seg a-ctseg" role="tablist" aria-label="Competition type">{[['open', 'Open Competitions', 'user'], ['internal', 'Internal Competitions', 'homepage']].map(([k, t, ico]) =>
        <button key={k} role="tab" aria-selected={S.ct === k} className={S.ct === k ? 'on' : ''} onClick={() => { setS({ ct: k }); navigate('/admin/approvals/competitions?ct=' + k, { replace: true }); }}><Ic n={ico} s={15} />{t}{pc(k) ? <em className="a-badge" title={pc(k) + ' pending'}>{pc(k)}</em> : null}</button>)}</div>
      : <div className="a-xbar-l a-stabs" role="tablist" aria-label="Show">{[['pending', 'Pending approvals', 'clock', 'pend', r => r.counts.Pending > 0], ['done', 'Completed reviews', 'check', 'ok', r => !r.counts.Pending && r.counts.total > 0], ['all', 'All events', 'events', 'all', () => 1]].map(([k, n, i, tone, f]) =>
        <button key={k} role="tab" aria-selected={S.view === k} className={`a-stab s-${tone}${S.view === k ? ' on' : ''}`} onClick={() => { setS({ view: k }); setQ({}, { replace: true }); }}><Ic n={i} s={15} /><span>{n}</span><em>{pool.filter(f).length}</em></button>)}</div>}
      <div className={'a-tbar' + (fopen ? ' open' : '')}><Search value={S.t} onChange={v => setS({ t: v })} placeholder={`Search ${comp ? 'competitions' : 'events'}`} />
        <button className="a-btn ghost a-fbtn" onClick={() => setFopen(true)}><Ic n="filter" s={16} />Filters{active.length ? <> <em className="a-badge">{active.length}</em></> : null}</button>
        <div className="a-fsel"><div className="a-fsel-h"><b>Filters</b><button className="a-link" onClick={() => setFopen(false)}>Done</button></div>
          {comp && <><Dd k="rev" icon="check" allLabel="All statuses" opts={REVIEW} value={S.rev} sec onChange={v => setS({ rev: v })} /><Dd k="stage" icon="award" allLabel="All stages" opts={STAGE} value={S.stage} sec onChange={v => setS({ stage: v })} /></>}
          {!comp && <Dd k="sub" icon="upload" allLabel="All submissions" opts={[['Open', 'Open'], ['Closed', 'Closed'], ['Upcoming', 'Upcoming']]} value={S.sub} sec onChange={v => setS({ sub: v })} />}
          <Dd k="sort" icon="down" allLabel="Sort" opts={SORTS} value={S.sort} noAll onChange={v => setS({ sort: v })} /></div></div></div>
    <div className="a-tmeta"><span>{L.length === recsIn.length ? `${L.length} ${noun}${L.length === 1 ? '' : 's'}` : `Showing ${L.length} of ${recsIn.length} ${noun}s`}</span>
      {(active.length > 0 || S.t) && <span className="a-chips2">{active.map(k => <button key={k} className="a-chip2" aria-label={'Remove filter ' + LBL[k](S[k])} onClick={() => setS({ [k]: '' })}>{LBL[k](S[k])}<Ic n="x" s={13} /></button>)}
        <button className="a-link" onClick={() => setS({ t: '', sub: '', rev: '', stage: '' })}>Clear all</button></span>}</div>
    <div className="a-acgrid">{L.map(comp ? compCard : evCard)}</div>
    {!L.length && <Empty>{view === 'pending' ? 'All caught up — no event has photographs waiting for review.' : 'Nothing matches these filters.'}</Empty>}
  </>;
}

/* one event's approval workspace */
export function EventApproval() {
  const { id } = useParams(); const { can } = useAuth(); const [q] = useSearchParams(); const dir = useDirectory();
  const [r, setR] = useState(null), [missing, setMissing] = useState(false), [start, setStart] = useState(null);
  const catName = useCallback(cid => dir?.categories.find(c => c.category_id === cid)?.category_name || '', [dir]);
  const load = useCallback(() => loadRecord('event', id, catName).then(x => { x.archived = x._row.publish_status === 'ARCHIVED'; setR(x); }, e => { if (e.status === 404) setMissing(true); }), [id, catName]);
  useEffect(() => { load(); }, [load]);
  if (missing) return <><Head title="Not found" back="/admin/approvals/events" /><Empty>This event could not be found.</Empty></>;
  if (!r) return null;
  const c = { total: r.items.length, Pending: r.items.filter(i => i.status === 'Pending').length, Approved: r.items.filter(i => i.status === 'Approved').length, Rejected: r.items.filter(i => i.status === 'Rejected').length };
  const done = c.Approved + c.Rejected, pct = c.total ? Math.round(done / c.total * 100) : null;
  return <>
    <div className="a-aphead"><Link className="a-iback" to="/admin/approvals/events" aria-label="Back to Event Approvals" title="Back"><Ic n="back" s={18} /></Link>
      <div className="a-aph-t"><h1>{r.name}</h1><span className="a-aph-m"><span>{c.total} photographs</span><span className="pend">{c.Pending} pending</span><span className="a-aph-p"><Progress pct={pct} label={c.total ? pct + '% reviewed' : 'No photographs yet'} tone={c.Pending ? '' : 'done'} /></span></span></div>
      <div className="a-actions"><Link className="a-btn ghost sm" to={href(r)}><Ic n="events" s={15} />Event workspace</Link>
        {c.Pending > 0 && can('review') && <button className="a-btn" onClick={() => setStart(s => (s ? s + 1 : 1))}><Ic n="full" s={16} />Start review</button>}</div></div>
    <Review recs={[r]} single scope={'ap:event:' + r.id} q={{ status: q.get('status') || undefined }} startKey={q.get('review')} startSignal={start} onChange={async () => { await load(); reloadRecords(); }} />
  </>;
}

/* every photograph across events and competitions the role can review */
export function AllPhotos() {
  const { can } = useAuth(); const [list] = useRecords(); const dir = useDirectory(); const [q] = useSearchParams();
  const [recs, setRecs] = useState(null);
  const catName = useCallback(cid => dir?.categories.find(c => c.category_id === cid)?.category_name || '', [dir]);
  const load = useCallback(async () => { if (!list) return;
    const want = list.filter(r => !r.archived && r.counts.total > 0 && can(r.kind === 'competition' ? 'judge' : 'review'));
    setRecs(await Promise.all(want.map(r => loadRecord(r.kind, r.id, catName)))); }, [list, catName]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  return <><Head title="All photographs" back="/admin/approvals/events" />
    {!recs ? null : !recs.length ? <Empty>Your role does not include reviewing submissions.</Empty>
      : <Review recs={recs} scope="all" q={{ status: q.get('status') || undefined, rec: q.get('rec') || undefined }} onChange={async () => { await load(); reloadRecords(); }} />}</>;
}
