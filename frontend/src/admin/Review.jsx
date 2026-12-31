import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../services/api.js';
import FsReviewer from './FsReviewer.jsx';
import { fmt } from './store.js';
import { Dd, Empty, Ic, useUi } from './ui.jsx';

/* ApprovalGrid (photo / entry management): status tabs, collapsible filter panel (phone: bottom sheet), thumbnails or list,
   single + bulk decisions and the full-screen reviewer — as in the static admin (ADM.review). Every decision goes through
   the API (/api/reviews/decision), which applies the approval levels / reviewer rules and records the history.
   recs: admin records (admin/model.js) with their items. onChange(): reload the records after a decision. */
export const REASONS = ['Poor image quality', 'Not related to this event', 'Duplicate submission', 'Inappropriate content', 'Does not meet the submission rules'];
export const REASONS_C = ['Not eligible', 'Poor image quality', 'Off theme', 'Duplicate entry', 'Does not meet the competition rules'];
const hash = s => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
export const ref = i => 'E-' + (hash(i.id) % 1679616).toString(36).toUpperCase().padStart(4, '0');
export const catName = (r, id) => ((r.categories || []).find(c => c.id === id) || {}).name || '';
export const kindOf = r => r.kind === 'event' ? 'event' : r.ctype;
const TYPE_N = { event: 'Event', open: 'Open Competition', internal: 'Internal Competition' };
const ST = { Pending: ['Pending', 'pend'], Approved: ['Approved', 'ok'], Rejected: ['Rejected', 'bad'] };
export const stOf = (r, i) => i.status === 'Approved' && r.pub === 'Published' ? ['In gallery', 'pub'] : ST[i.status];
const LS = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* preference */ } } };
const mem = {};

/** One decision through the API. Returns the API reply (or throws). */
export const decideOne = (r, i, decision, reason) => api.post('/api/reviews/decision', { kind: kindOf(r), record_id: r.id, submission_id: i.submissionId, file_name: i.file,
  decision, reason: reason || null, expect_status: i.status.toLowerCase(), expect_level: i.status === 'Pending' ? i.level : null });

/* "who" filter (from Submission Progress): "<kind>:<id>|<label>" — branch / department / employee EPF / region / open participant */
const whoOk = (w, i) => { if (!w) return true; const [k, id = ''] = w.split('|')[0].split(/:(.*)/s);
  return k === 'branch' ? i.branchId === id : k === 'dept' ? String(i.deptId ?? '') === id : k === 'emp' ? i.empId === id : k === 'region' ? i.region === id
    : k === 'participant' ? (i.by || '').trim().toLowerCase() === id.trim().toLowerCase() : true; };
export default function Review({ recs, scope, single, anon, embed, q = {}, onChange, extra, startKey, startSignal }) {
  const { can } = useAuth(); const { toast, confirm } = useUi();
  const comp = recs.every(r => r.kind === 'competition'), evOnly = recs.every(r => r.kind === 'event');
  const noun = n => comp ? (n === 1 ? 'entry' : 'entries') : evOnly ? (n === 1 ? 'photograph' : 'photographs') : (n === 1 ? 'item' : 'items');
  const S0 = mem[scope] || (mem[scope] = { status: q.status || 'Pending', type: q.type || '', rec: q.rec || '', grp: '', branch: '', dept: '', date: '', text: '', cat: '', sort: 'new' });
  const [F, setF0] = useState(S0), setF = o => setF0(f => (mem[scope] = { ...f, ...o }));
  const [view, setView] = useState(LS.get('slic.admin.reviewView') || 'grid'), [fpc, setFpc] = useState(LS.get('slic.admin.fpCollapsed') === '1'), [sheet, setSheet] = useState(false);
  const [sel, setSel] = useState(new Set()), [fs, setFs] = useState(null), [stay] = useState(new Set());
  const canRev = r => can(r.kind === 'competition' ? 'judge' : 'review') && !r.archived;
  useEffect(() => { if (q.status) setF({ status: q.status }); if (q.rec) setF({ rec: q.rec }); }, [q.status, q.rec]);
  useEffect(() => { if (q.who) setF({ who: q.who, status: 'All' }); }, [q.who, q.v]);   // Submission Progress → "View photographs"   // eslint-disable-line react-hooks/exhaustive-deps

  const all = useMemo(() => recs.filter(r => !r.archived || single).flatMap(r => r.items.map((i, n) => ({ r, i, n, k: r.kind + ':' + r.id + ':' + i.id }))), [recs, single]);
  const statusOk = (r, i, s) => s === 'All' || (s === 'Published' ? i.status === 'Approved' && r.pub === 'Published' : i.status === s);
  const pass = (x, ignoreStatus) => { const { r, i, k } = x;
    return (ignoreStatus || statusOk(r, i, F.status) || stay.has(k)) && (!F.type || kindOf(r) === F.type) && (!F.rec || r.kind + ':' + r.id === F.rec)
      && (!F.grp || i.region === F.grp) && (!F.branch || i.branch === F.branch) && (!F.dept || i.dept === F.dept) && (!F.cat || i.cat === F.cat) && (!F.date || i.date >= F.date)
      && whoOk(F.who, i)
      && (!F.text || (anon ? `${ref(i)} ${catName(r, i.cat)}` : `${i.by} ${i.desc} ${i.branch} ${ref(i)} ${r.name}`).toLowerCase().includes(F.text.toLowerCase())); };
  const SORT = { new: (a, b) => (b.i.date || '').localeCompare(a.i.date || '') || a.n - b.n, old: (a, b) => (a.i.date || '').localeCompare(b.i.date || '') || a.n - b.n,
    by: (a, b) => (a.i.by || '').localeCompare(b.i.by || '') || a.n - b.n, branch: (a, b) => (a.i.branch || '').localeCompare(b.i.branch || '') || a.n - b.n, ref: (a, b) => ref(a.i).localeCompare(ref(b.i)) };
  const L = all.filter(x => pass(x)).sort(SORT[F.sort] || SORT.new), ctx = all.filter(x => pass(x, true)), cnt = s => ctx.filter(x => statusOk(x.r, x.i, s)).length;
  const get = k => all.find(x => x.k === k);
  const uniq = a => [...new Set(a.filter(Boolean))].sort();
  const r0 = recs[0], cats = single ? (r0.categories || []).filter(c => !c.archived || ctx.some(x => x.i.cat === c.id)) : [];
  const groups = uniq(ctx.map(x => x.i.region)), brs = uniq(ctx.filter(x => !F.grp || x.i.region === F.grp).map(x => x.i.branch)), depts = uniq(ctx.map(x => x.i.dept));
  const FKEYS = ['text', 'type', 'rec', 'cat', 'grp', 'branch', 'dept', 'date', 'who'], active = FKEYS.filter(k => F[k]);
  const CHIP = { who: v => v.split('|')[1] || 'Selected participant', text: v => `“${v}”`, rec: v => recs.find(r => r.kind + ':' + r.id === v)?.name, type: v => TYPE_N[v], cat: v => catName(r0, v), date: v => 'From ' + fmt(v) };
  const caption = ({ r, i }) => anon ? `${ref(i)}${i.cat ? ' · ' + catName(r, i.cat) : ''}` : `${i.by}${i.branch ? ' · ' + i.branch : ''}${comp && i.cat ? ' · ' + catName(r, i.cat) : ''}`;

  /* single + bulk decisions share one path; anything not done is reported */
  const decide = async (keys, st, bulk) => {
    const xs = keys.map(get).filter(Boolean), ok = xs.filter(x => canRev(x.r) && x.i.status !== st), skipped = xs.length - ok.length;
    if (!ok.length) { toast(skipped ? `Nothing changed — already ${st.toLowerCase()} or outside your permissions.` : 'Nothing selected.', 'warn'); return; }
    let reason = '';
    if (st === 'Rejected') { reason = await confirm(`Reject ${ok.length} ${noun(ok.length)}?`, null, 'Reject', 'danger', { value: (comp ? REASONS_C : REASONS)[0],
      render: (v, set) => <label className="a-field">Reason <small>Recorded in the history</small><select value={v} onChange={e => set(e.target.value)}>{(comp ? REASONS_C : REASONS).map(x => <option key={x}>{x}</option>)}</select></label> });
      if (reason === false) return; }
    else if (bulk && !await confirm(`Approve ${ok.length} ${noun(ok.length)}?`, <p>{ok.length} selected {noun(ok.length)} only — nothing outside your selection changes.</p>, 'Approve')) return;
    let done = 0, partial = 0, failed = 0;
    const dec = st === 'Approved' ? 'APPROVE' : st === 'Rejected' ? 'REJECT' : 'REOPEN';
    if (bulk && ok.length > 1) {   // one request: the API applies every decision and records ONE audit summary
      try { const res = await api.post('/api/reviews/bulk', { decision: dec, reason: reason || null, items: ok.map(({ r, i }) => ({ kind: kindOf(r), record_id: r.id, submission_id: i.submissionId, file_name: i.file,
          expect_status: i.status.toLowerCase(), expect_level: i.status === 'Pending' ? i.level : null })) });
        ok.forEach(({ k }, n) => { if (!res.results[n]?.error) stay.add(k); }); done = res.done; partial = res.partial; failed = res.failed; }
      catch (e) { failed = ok.length; toast(e.message, 'bad'); }
    } else for (const { r, i, k } of ok) {
      try { const res = await decideOne(r, i, dec, reason);
        stay.add(k); if (res.status === 'pending' && st === 'Approved') partial++; else done++; } catch { failed++; }
    }
    setSel(new Set()); await onChange?.();
    toast(`${done} ${noun(done)} ${st.toLowerCase()}.${partial ? ` Your approval was recorded for ${partial} more — they need another approval or the next level.` : ''}${skipped ? ` ${skipped} skipped.` : ''}${failed ? ` ${failed} could not be changed (someone else changed them, or not permitted).` : ''}`, failed || skipped ? 'warn' : 'ok');
  };

  /* full-screen review */
  const start = (k0, pendingOnly) => {
    const list = pendingOnly ? all.filter(x => x.i.status === 'Pending' && pass(x, true)) : L;
    if (!list.length) { toast(pendingOnly ? 'Nothing is pending review.' : 'Nothing to review with these filters.', 'warn'); return; }
    const keys = list.map(x => x.k); let index = k0 ? keys.indexOf(k0) : -1;
    if (index < 0 && pendingOnly) index = Math.max(0, keys.indexOf(LS.get('slic.admin.rvpos.' + scope)));
    setFs({ keys, index: Math.max(0, index) });
  };
  useEffect(() => { if (startKey) start(startKey === 'pending' ? null : startKey, startKey === 'pending'); }, [startKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (startSignal) start(null, true); }, [startSignal]);   // eslint-disable-line react-hooks/exhaustive-deps

  const tile = x => { const { r, i, k } = x, [sl, sc] = stOf(r, i), ok = canRev(r);
    return <figure key={k} className={'a-tile' + (sel.has(k) ? ' sel' : '') + ' s-' + sc}>
      <button className="a-tile-img" aria-label={`Open ${anon ? ref(i) : i.title || i.desc || 'photograph'} full screen`} onClick={() => start(k)}><img src={i.thumb} alt="" loading="lazy" decoding="async" /></button>
      <label className="a-tile-chk" title="Select"><input type="checkbox" checked={sel.has(k)} aria-label="Select" onChange={e => { const s = new Set(sel); e.target.checked ? s.add(k) : s.delete(k); setSel(s); }} /></label>
      <span className="a-tile-st" title={sl}><i />{sl}</span>
      {ok && <span className="a-tile-q">{i.status !== 'Rejected' && <button className="bad" aria-label="Reject" title="Reject" onClick={() => decide([k], 'Rejected')}><Ic n="x" s={16} /></button>}
        {i.status !== 'Approved' && <button className="ok" aria-label="Approve" title="Approve" onClick={() => decide([k], 'Approved')}><Ic n="check" s={16} /></button>}</span>}
      <figcaption>{caption(x)}{!single && <small>{r.name}</small>}</figcaption></figure>; };
  const row = x => { const { r, i, k } = x, [sl, sc] = stOf(r, i);
    return <tr key={k} className={sel.has(k) ? 'sel' : ''}><td className="a-cb"><input type="checkbox" checked={sel.has(k)} aria-label="Select" onChange={e => { const s = new Set(sel); e.target.checked ? s.add(k) : s.delete(k); setSel(s); }} /></td>
      <td><button className="a-name a-plain" onClick={() => start(k)}><span className="a-thumb"><img src={i.thumb} alt="" loading="lazy" /></span><span><b>{anon ? ref(i) : i.title || i.desc || 'No description'}</b><small>{single ? fmt(i.date) : r.name}</small></span></button></td>
      <td>{anon ? catName(r, i.cat) || '—' : <>{i.by}<small className="a-sub">{[i.branch, i.dept].filter(Boolean).join(' · ')}</small></>}</td><td>{fmt(i.date)}</td>
      <td>{i.source === 'Imported' ? 'Imported' : 'Online'}</td><td><span className={'a-stt s-' + sc}><i />{sl}</span></td></tr>; };

  const fpf = (label, node) => <div className="a-fp-f"><span className="a-fp-l">{label}</span>{node}</div>;
  const n = active.length;
  const panel = <><div className="a-fp-bg" onClick={() => setSheet(false)} /><aside className="a-fp" aria-label="Filters">
    <header className="a-fp-h"><button type="button" className="a-fp-rail" aria-label={`Show filters${n ? ` (${n} active)` : ''}`} title="Show filters" onClick={() => { setFpc(false); LS.set('slic.admin.fpCollapsed', '0'); }}><Ic n="filter" s={17} />{n ? <em className="a-badge">{n}</em> : null}</button>
      <b><Ic n="filter" s={15} />Filters{n ? <> <em>({n})</em></> : null}</b>
      <button type="button" className="a-ibtn a-fp-x" aria-label="Collapse filters" title="Collapse filters" onClick={() => { setFpc(true); LS.set('slic.admin.fpCollapsed', '1'); }}><Ic n="collapse" s={15} /></button>
      <button type="button" className="a-ibtn a-fp-close" aria-label="Close filters" onClick={() => setSheet(false)}><Ic n="x" s={16} /></button></header>
    <div className="a-fp-b">
      {fpf(comp ? 'Search entries' : 'Search photographs', <label className="a-search"><Ic n="search" s={15} /><input value={F.text} placeholder={anon ? 'Entry reference' : 'Name, branch, reference'} aria-label="Search" onChange={e => setF({ text: e.target.value })} /></label>)}
      {!single && fpf('Content', <Dd k="type" icon="grid" allLabel="All content" opts={['event', 'open', 'internal'].map(v => [v, TYPE_N[v]])} value={F.type} onChange={v => setF({ type: v, rec: '' })} />)}
      {!single && fpf('Event or competition', <Dd k="rec" icon="events" allLabel="All events & competitions" opts={recs.filter(r => !F.type || kindOf(r) === F.type).map(r => [r.kind + ':' + r.id, r.name])} value={F.rec} onChange={v => setF({ rec: v })} />)}
      {cats.length > 0 && fpf(comp ? 'Competition category' : 'Submission category', <Dd k="cat" icon="star" allLabel="All categories" opts={cats.map(c => [c.id, c.name])} value={F.cat} onChange={v => setF({ cat: v })} />)}
      {!anon && groups.length > 0 && fpf('Region', <Dd k="grp" icon="homepage" allLabel="All regions" opts={groups.map(g => [g, g])} value={F.grp} onChange={v => setF({ grp: v, branch: v && F.branch && !ctx.some(x => x.i.region === v && x.i.branch === F.branch) ? '' : F.branch })} />)}
      {!anon && brs.length > 0 && fpf('Branch', <Dd k="branch" icon="homepage" allLabel={F.grp ? 'All branches in ' + F.grp : 'All branches'} opts={brs.map(b => [b, b])} value={F.branch} onChange={v => setF({ branch: v })} />)}
      {!anon && depts.length > 0 && fpf('Department', <Dd k="dept" icon="user" allLabel="All departments" opts={depts.map(v => [v, v])} value={F.dept} onChange={v => setF({ dept: v })} />)}
      {fpf('Submitted from', <label className={'a-fp-date' + (F.date ? ' on' : '')}><Ic n="clock" s={15} /><input type="date" value={F.date} aria-label="Submitted on or after" onChange={e => setF({ date: e.target.value })} /></label>)}
      {fpf('Sort order', <Dd k="sort" icon="down" allLabel="Sort" noAll opts={[['new', 'Newest first'], ['old', 'Oldest first'], ...(anon ? [['ref', 'Entry reference']] : [['by', 'Participant name'], ['branch', 'Branch']])]} value={F.sort} onChange={v => setF({ sort: v })} />)}
    </div>
    <footer className="a-fp-foot"><button type="button" className="a-link" disabled={!n} onClick={() => setF(Object.fromEntries(FKEYS.map(k => [k, ''])))}>{n ? 'Reset filters' : 'No filters applied'}</button>
      <button type="button" className="a-btn sm a-fp-apply" onClick={() => setSheet(false)}>Apply filters</button></footer></aside></>;

  const x0 = fs && get(fs.keys[0]);
  return <>
    <div className={'a-ws' + (embed ? ' embed' : '') + (fpc ? ' fpc' : '') + (sheet ? ' sheet' : '')}>
      <div className="a-xbar a-ws-st"><div className="a-xbar-l a-stabs" role="tablist" aria-label="Review status">{[['Pending', 'Pending', 'clock', 'pend'], ['Approved', 'Approved', 'check', 'ok'], ['Rejected', 'Rejected', 'x', 'bad'], ['Published', 'Published', 'external', 'pub'], ['All', 'All', 'grid', 'all']].map(([t, nm, i, tone]) =>
          <button key={t} role="tab" aria-selected={F.status === t} className={`a-stab s-${tone}${F.status === t ? ' on' : ''}`} onClick={() => { setF({ status: t }); setSel(new Set()); stay.clear(); }}><Ic n={i} s={15} /><span>{nm}</span><em>{cnt(t)}</em></button>)}</div>
        <div className="a-ws-mq"><label className="a-search"><Ic n="search" s={16} /><input value={F.text} placeholder={'Search ' + (comp ? 'entries' : 'photographs')} aria-label="Search" onChange={e => setF({ text: e.target.value })} /></label>
          <button type="button" className="a-btn ghost a-ws-fbtn" aria-label={`Filters${n ? ` (${n} active)` : ''}`} onClick={() => setSheet(true)}><Ic n="filter" s={16} />{n ? <em className="a-badge">{n}</em> : null}</button></div></div>
      <div className="a-ws-main">{panel}<section className="a-ws-gal" aria-label={comp ? 'Entries' : 'Photographs'}>
        {sel.size ? <div className="a-ws-act a-bulk" role="region" aria-label="Bulk actions"><b>{sel.size} selected</b>
            <button className="a-btn ok sm" onClick={() => decide([...sel], 'Approved', true)}><Ic n="check" s={15} />Approve</button><button className="a-btn ghost sm" onClick={() => decide([...sel], 'Rejected', true)}><Ic n="x" s={15} />Reject</button>
            <button className="a-btn ghost sm" onClick={() => decide([...sel], 'Pending', true)}><Ic n="undo" s={15} />Reopen</button><button className="a-link" onClick={() => setSel(new Set())}>Clear selection</button></div>
          : <div className="a-ws-act"><div className="a-ws-al"><span><b>{L.length}</b> {noun(L.length)}</span>{L.length > 0 && <button className="a-btn ghost sm" onClick={() => setSel(new Set(L.map(x => x.k)))}><Ic n="check" s={14} />Select all</button>}</div>
            <div className="a-ws-ar">{extra}<div className="a-seg" aria-label="View">{[['grid', 'grid', 'Thumbnails'], ['list', 'list', 'List']].map(([k, i, nm]) =>
              <button key={k} className={view === k ? 'on' : ''} aria-label={nm} title={nm} onClick={() => { setView(k); LS.set('slic.admin.reviewView', k); }}><Ic n={i} s={16} /></button>)}</div>
              {L.length > 0 && all.some(x => canRev(x.r)) && <button className="a-btn sm" onClick={() => start(null)}><Ic n="full" s={15} />Review full screen</button>}</div></div>}
        {active.length > 0 && <div className="a-ws-chips">{active.map(k => <button key={k} className="a-chip2" onClick={() => setF({ [k]: '' })}>{(CHIP[k] || (v => v))(F[k])}<Ic n="x" s={13} /></button>)}
          <button className="a-link" onClick={() => setF(Object.fromEntries(FKEYS.map(k => [k, ''])))}>Clear all</button></div>}
        <div className="a-ws-scroll">{!L.length ? <Empty>{F.status === 'Pending' && !cnt('Pending') && !n ? 'All caught up — nothing is waiting for review.' : 'Nothing matches these filters.'}</Empty>
          : view === 'grid' ? <div className="a-tiles">{L.map(tile)}</div>
          : <div className="a-table-wrap"><table className="a-table compact a-rvlist"><thead><tr><th className="a-cb" /><th>{anon ? 'Entry' : 'Item'}</th><th>{anon ? 'Category' : 'Submitted by'}</th><th>Date</th><th>Source</th><th>Status</th></tr></thead><tbody>{L.map(row)}</tbody></table></div>}</div>
      </section></div></div>
    {fs && x0 && <FsReviewer title={single ? recs[0].name : 'All photographs'} sub={comp ? 'Entry approval' : 'Photograph approval'} keys={fs.keys} index={fs.index}
      item={k => { const x = get(k); if (!x) return null; const { r, i } = x, [sl, sc] = stOf(r, i);
        return { src: i.url, thumb: i.thumb, label: anon ? ref(i) : i.desc, cat: i.cat ? catName(r, i.cat) : (single ? '' : r.name), mark: 's-' + sc, badges: <span className={'a-stt s-' + sc}><i />{sl}</span> }; }}
      actions={k => { const x = get(k); if (!x || !canRev(x.r)) return [{ id: 'skip', label: 'Next', icon: 'skip', tone: 'ghost', key: 's' }]; const i = x.i;
        return [{ id: 'reject', label: 'Reject', icon: 'x', tone: 'bad', key: 'r', disabled: i.status === 'Rejected' }, { id: 'skip', label: 'Skip', icon: 'skip', tone: 'ghost', key: 's' },
          { id: 'approve', label: 'Approve', icon: 'check', tone: 'ok', key: 'a', disabled: i.status === 'Approved' }]; }}
      act={async (k, id, a) => { const x = get(k); if (!x) return false; const { r, i } = x;
        if (id === 'skip') return { count: true };
        try {
          if (id === 'approve') { const res = await decideOne(r, i, 'APPROVE'); stay.add(k); await onChange?.();
            if (res.status === 'pending') { toast(res.approval_level > (i.level || 1) ? `Approved at level ${i.level || 1} — now waiting for level ${res.approval_level}.` : `Approval recorded — ${res.needed - res.approvals} more needed from other reviewers.`); return { count: true }; }
            return { undo: async () => { await decideOne(r, { ...i, status: 'Approved' }, 'REOPEN', 'Undone'); await onChange?.(); } }; }
          if (id === 'reject') { const ans = await a.ask({ title: `Reject ${anon ? ref(i) : 'this ' + noun(1)}?`, options: comp ? REASONS_C : REASONS, ok: 'Reject', tone: 'bad', note0: 'The reason is kept in the history.', require: true });
            if (!ans) return false; await decideOne(r, i, 'REJECT', ans.text); stay.add(k); await onChange?.();
            return { undo: async () => { await decideOne(r, { ...i, status: 'Rejected' }, 'REOPEN', 'Undone'); await onChange?.(); } }; }
        } catch (e) { toast(e.message, 'bad'); return false; }
        return false; }}
      panel={k => { const x = get(k); if (!x) return null; const { r, i } = x, [sl, sc] = stOf(r, i);
        return <History r={r} i={i} sl={sl} sc={sc} anon={anon} />; }}
      labels={{ approve: 'Approved', reject: 'Rejected' }}
      progress={() => ({ done: ctx.filter(x => x.i.status !== 'Pending').length, total: ctx.length, label: `${ctx.filter(x => x.i.status === 'Pending').length} pending` })}
      remaining={() => ctx.filter(x => x.i.status === 'Pending').length}
      help={[['A', 'Approve'], ['R', 'Reject (choose a reason with 1–5)'], ['S', 'Skip — no change']]}
      onClose={({ key }) => { LS.set('slic.admin.rvpos.' + scope, key); setFs(null); }} />}
  </>;
}

/** Details panel: status, record, category, who / where, date, reason, approvals so far, and the review history from the API. */
function History({ r, i, sl, sc, anon }) {
  const [rows, setRows] = useState(null);
  useEffect(() => { let live = true; setRows(null); api.get(`/api/reviews/history/${kindOf(r)}/${i.submissionId}`).then(h => live && setRows(h.filter(x => x.file_name === i.file)), () => live && setRows([])); return () => { live = false; }; }, [i.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const when = iso => iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  return <div className="a-fs-info"><span className={'a-stt s-' + sc}><i />{sl}{i.status === 'Pending' && i.level > 1 ? ` · level ${i.level}` : ''}</span>
    <dl>{anon && <><dt>Entry</dt><dd>{ref(i)}</dd></>}<dt>{TYPE_N[kindOf(r)]}</dt><dd>{r.name}</dd>{i.cat && <><dt>Category</dt><dd>{catName(r, i.cat)}</dd></>}
      {!anon && <><dt>Submitted by</dt><dd>{i.by}</dd>{i.branch && <><dt>Branch</dt><dd>{i.branch}<small>{i.region}</small></dd></>}{i.dept && <><dt>Department</dt><dd>{i.dept}</dd></>}</>}
      <dt>Submitted</dt><dd>{fmt(i.date)}</dd>{!anon && <><dt>Source</dt><dd>{i.source}</dd></>}{i.desc && <><dt>Description</dt><dd>{i.desc}</dd></>}
      {i.reason && <><dt>Reason</dt><dd>{i.reason}</dd></>}{i.av && Object.keys(i.av).length > 0 && <><dt>Approvals so far</dt><dd>{Object.keys(i.av).join(', ')}</dd></>}</dl>
    <details className="a-fs-hist" open><summary>History ({rows ? rows.length : '…'})</summary>
      {(rows || []).map(h => <p key={h.review_id}><b>{h.review_type === 'JUDGING' ? 'Judging · ' : ''}{h.decision.charAt(0) + h.decision.slice(1).toLowerCase().replace('_', ' ')}{h.review_level ? ` (level ${h.review_level})` : ''}</b> · {h.reviewer_id}
        <small>{when(h.reviewed_at)}{h.remarks && h.review_type !== 'JUDGING' ? ' — ' + h.remarks : ''}</small></p>)}
      {rows && !rows.length && <p><small>Submitted {fmt(i.date)}</small></p>}</details></div>;
}
