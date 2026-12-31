import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../services/api.js';
import Appearance, { HeroPreview } from './Appearance.jsx';
import CompFlow from './CompFlow.jsx';
import ConfigForm, { ensure, ErrBox, subStatus, useDirectory, validate } from './ConfigForm.jsx';
import { loadRecord, saveRecord } from './model.js';
import { LinkPanel, publicUrl, submitUrl } from './Qr.jsx';
import Review, { ref, stOf } from './Review.jsx';
import { addDays, fmt, nowLocal, reloadRecords, TODAY } from './store.js';
import { Empty, Ic, useUi } from './ui.jsx';
import { optimiseImage } from '../components/photo-editor/uploads.js';
import { SubmissionProgress } from './SubmissionProgress.jsx';

/* Event & Competition management workspace (/admin/events/:id, /admin/competitions/:id): header with status and actions,
   tabs Overview · Photos / Entries · Judging & Winners (competitions) · Appearance · Settings. Everything is saved through the
   API; a saved change to a published record is live at once (there are no separate draft copies on the server). */
const words = comp => comp ? { one: 'entry', many: 'entries', tab: 'entries' } : { one: 'photograph', many: 'photographs', tab: 'photographs' };
const n = (k, w) => `${k} ${k === 1 ? w.one : w.many}`;
const TABS = comp => [['overview', 'Overview', 'dashboard'], [comp ? 'entries' : 'photographs', comp ? 'Entries' : 'Photos', 'image'],
  ...(comp ? [['judging', 'Judging & Winners', 'award', 'Judging']] : []), ['appearance', 'Appearance', 'palette'], ['settings', 'Settings', 'settings']];
const legacyTab = (comp, t, q) => t === 'details' ? 'settings' : comp && (t === 'photographs' || (t === 'judging' && q.get('stage') === 'approve')) ? 'entries' : comp && t === 'winners' ? 'judging' : !comp && (t === 'entries' || t === 'photos') ? 'photographs' : t;
const galleryState = r => r.archived ? ['Archived', 'arch'] : r.pub === 'Published' ? ['Live', 'live'] : ['Not published', 'draft'];
export const publicHref = r => r.kind === 'event' ? '/event/' + encodeURIComponent(r.slug) : `/${r.ctype}-competition/${encodeURIComponent(r.slug)}`;

export default function Workspace({ kind }) {
  const { id } = useParams();
  const [q, setQ] = useSearchParams();
  const navigate = useNavigate();
  const { can } = useAuth(); const { toast, confirm } = useUi();
  const dir = useDirectory();
  const comp = kind === 'competition', W = words(comp), T = TABS(comp);
  const storedRef = useRef(null);
  const [stored, setStored] = useState(null), [w, setW] = useState(null), [err, setErr] = useState([]), [missing, setMissing] = useState(false), [menu, setMenu] = useState(false), [busy, setBusy] = useState(false), [preview, setPreview] = useState(false);
  let tab = legacyTab(comp, q.get('tab'), q); tab = T.some(t => t[0] === tab) ? tab : 'overview';
  const unsaved = !!(stored && w && JSON.stringify(w) !== JSON.stringify(stored));
  const catName = useCallback(cid => dir?.categories.find(c => c.category_id === cid)?.category_name || '', [dir]);

  // the Judging tab needs only the record (its entries are paged by the API): the full photograph list is loaded for the other tabs
  const needItems = tab !== 'judging';
  const load = useCallback(async () => {
    try { const r = ensure(await loadRecord(kind, id, catName, { items: needItems })); if (!needItems) { r.items = storedRef.current?.id === r.id ? storedRef.current.items : []; r.itemsPending = !r.items.length; } r.archived = r._row.publish_status === 'ARCHIVED'; if (r.archived) r.pub = 'Archived';
      const was = storedRef.current; storedRef.current = structuredClone(r); setStored(storedRef.current);
      // keeps unsaved edits (refreshing photographs, status and version); without edits the working copy is replaced
      setW(prev => prev && prev.id === r.id && was && JSON.stringify(prev) !== JSON.stringify(was) ? { ...prev, items: r.items, updatedAt: r.updatedAt, _row: r._row, pub: r.pub, archived: r.archived, results: r.results, stageState: r.stageState, winners: r.winners } : r); }
    catch (e) { if (e.status === 404) setMissing(true); else toast(e.message, 'bad'); }
  }, [kind, id, catName, needItems]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const b = e => { if (unsaved) { e.preventDefault(); e.returnValue = ''; } }; addEventListener('beforeunload', b); return () => removeEventListener('beforeunload', b); }, [unsaved]);
  useEffect(() => { if (!menu) return; const out = () => setMenu(false); setTimeout(() => document.addEventListener('click', out)); return () => document.removeEventListener('click', out); }, [menu]);

  if (missing) return <><header className="a-head"><Link className="a-iback" to={comp ? '/admin/competitions' : '/admin/events'} aria-label="Back"><Ic n="back" /></Link><h1>Not found</h1></header><Empty>This {comp ? 'competition' : 'event'} could not be found.</Empty></>;
  if (!w) return null;
  const r = stored, c = { total: r.items.length, Pending: 0, Approved: 0, Rejected: 0 }; r.items.forEach(i => { c[i.status]++; }); c.published = r.pub === 'Published' ? c.Approved : 0;
  const back = comp ? `/admin/competitions?f=${r.ctype}` : '/admin/events';
  const go = (t, extra = {}) => { setQ({ tab: t, ...extra }, { replace: true }); scrollTo(0, 0); };

  const save = async () => {
    const e = validate(w, true); setErr(e);
    if (e.length) { if (tab !== 'settings') go('settings'); return false; }
    setBusy(true);
    try { await saveRecord(w); toast(r.pub === 'Published' ? 'Saved. The public page shows the changes.' : 'Changes saved.'); setW(null); await load(); reloadRecords(); return true; }
    catch (x) { toast(x.message, 'bad'); return false; } finally { setBusy(false); }
  };
  const discard = async () => { if (await confirm('Discard changes?', 'Your unsaved changes will be lost.', 'Discard', 'danger')) { setW(structuredClone(stored)); setErr([]); } };
  const kindPath = r.kind === 'event' ? 'event' : r.ctype;
  const post = async (path, msg) => { try { await api.post(`/api/records/${kindPath}/${encodeURIComponent(r.id)}/${path}`); toast(msg); setW(null); await load(); reloadRecords(); } catch (x) { toast(x.message, 'bad'); } };
  const ACT = {
    upload: () => navigate(`/admin/upload?to=${r.kind}:${encodeURIComponent(r.id)}`),
    live: () => open(publicHref(r), '_blank', 'noopener'), preview: () => setPreview(true),
    edit: () => go('settings'), dates: () => go('settings', { focus: 'dates' }),
    submitpg: () => open(submitUrl(r), '_blank', 'noopener'),
    async openSub() { if (!await confirm('Open submissions now?', <p>Submissions open immediately{r.sub.close && r.sub.close > nowLocal() ? ` and close ${fmt(r.sub.close)}` : ' for 14 days'}. This does not publish the gallery.</p>, 'Open submissions')) return;
      const now = nowLocal(), x = structuredClone(stored); x.sub.open = now; if (!x.sub.close || x.sub.close <= now) x.sub.close = addDays(now, 14) + 'T23:59'; x.part.online = true;
      try { await saveRecord(x); toast('Submissions are open.'); setW(null); await load(); reloadRecords(); } catch (e) { toast(e.message, 'bad'); } },
    async closeSub() { if (!await confirm('Close submissions now?', <p>No new photographs or entries can be submitted. Items already received are kept, and you can reopen submissions later.</p>, 'Close submissions', 'danger')) return;
      const x = structuredClone(stored); x.sub.close = nowLocal(-60000);
      try { await saveRecord(x); toast('Submissions closed.'); setW(null); await load(); reloadRecords(); } catch (e) { toast(e.message, 'bad'); } },
    async dup() { if (!await confirm(`Duplicate ${r.name}?`, <p>A new draft {comp ? 'competition' : 'event'} is created with the same settings, appearance{comp ? ', categories and judging setup' : ''}. Photographs, entries, results and history are not copied. Nothing is published.</p>, 'Duplicate')) return;
      const { toRow } = await import('./model.js'); const row = toRow(stored), base = (r.slug + '-copy').slice(0, 60);
      try { const made = await api.post(`/api/records/${kindPath}`, { row: { ...row, [r.kind === 'event' ? 'event_name' : 'competition_name']: 'Copy of ' + r.name, slug: base }, expect_updated_at: null });
        toast('Duplicated.'); reloadRecords(); navigate(`/admin/${comp ? 'competitions' : 'events'}/${encodeURIComponent(made.event_id || made.competition_id)}?tab=settings`); } catch (e) { toast(e.message, 'bad'); } },
    async unpublish() { if (await confirm('Unpublish?', <p>{r.name} and its photographs will no longer be visible on the public website.</p>, 'Unpublish', 'danger')) post('unpublish', 'Unpublished.'); },
    async publish() { if (await confirm(comp ? 'Publish results?' : 'Publish gallery?', <p>{r.name} and its {n(c.Approved, W)} approved will be visible on the public website{comp ? ', with the confirmed winners' : ''}.</p>, 'Publish')) post('publish', 'Published.'); },
    async archive() { if (r.archived) { if (await confirm('Restore from archive?', <p>{r.name} returns as unpublished. Publish it again when it is ready.</p>, 'Restore')) post('restore', 'Restored — not public until you publish it.'); return; }
      if (await confirm('Archive?', <p>{r.name} will be removed from the public website and stop accepting submissions. Photographs, submissions, approval and judging history, settings, its web address and QR codes are kept, and it can be restored.</p>, 'Archive', 'danger')) post('archive', 'Archived.'); }
  };
  const doAct = async a => { setMenu(false); if (unsaved && !['history', 'live', 'preview', 'submitpg'].includes(a)) { toast('Save or discard your changes first.', 'warn'); return; } await ACT[a]?.(); };

  /* ---------- ManagementHeader ---------- */
  const st = subStatus(r), [gl, gt] = galleryState(r), live = r.pub === 'Published';
  const canPub = can('publish') && !r.archived && r.pub !== 'Published';
  const items = [['upload', 'upload', `Upload ${comp ? 'entries' : 'photos'}`, can('upload') && !r.archived, 'm-only'], [live ? 'live' : 'preview', live ? 'external' : 'eye', live ? 'View live gallery' : 'Preview gallery', true, 'm-only'],
    ['edit', 'edit', 'Edit details', can('edit')], ['dates', 'clock', 'Change submission dates', can('edit')],
    st === 'Open' ? ['closeSub', 'x', 'Close submissions now', can('edit')] : ['openSub', 'upload', 'Open submissions now', can('edit') && !r.archived],
    ['dup', 'copy', `Duplicate ${comp ? 'competition' : 'event'}`, can('create')], ['submitpg', 'external', 'Open submission page', !r.archived], '-',
    ['unpublish', 'eye', 'Unpublish', can('publish') && live], ['archive', 'archive', r.archived ? 'Restore from archive' : 'Archive', can('edit')]].filter(x => x === '-' || x[3]);

  const head = <header className="a-mh">
    <Link className="a-iback" to={back} aria-label={'Back to ' + (comp ? (r.ctype === 'open' ? 'Open' : 'Internal') + ' Competitions' : 'Events')} title="Back"><Ic n="back" /></Link>
    {w.cover ? <span className="a-mh-cover"><img src={w.cover.replace(/(\.[a-z0-9]+)$/i, '-t$1')} onError={e => { e.currentTarget.src = w.cover; }} alt="" /></span> : <span className="a-mh-cover none"><Ic n="image" s={20} /></span>}
    <div className="a-mh-t"><h1 title={w.name}>{w.name || 'Untitled'}</h1>
      <div className="a-mh-meta">{comp && <span className="a-mh-type">{r.ctype === 'open' ? 'Open Competition' : 'Internal Competition'}</span>}
        <span className="a-mh-m" title="Submission period"><Ic n="clock" s={14} />{r.sub.open ? `${fmt(w.sub.open)} – ${fmt(w.sub.close)}` : 'Dates not set'}</span>
        <span className={'a-mst s-' + (st === 'Open' ? 'open' : st === 'Closed' ? 'closed' : 'up')} title="Submissions">{st === 'Open' ? 'Submissions open' : st === 'Closed' ? 'Submissions closed' : 'Opens ' + fmt(w.sub.open)}</span>
        <span className={'a-mst g-' + gt} title="Public gallery"><i />{gl}</span></div></div>
    <div className="a-mh-act">{unsaved ? <><span className="a-unsaved">Unsaved changes</span>{(can('edit') || can('judge')) && tab !== 'settings' && <><button className="a-btn ghost" onClick={discard}>Discard</button><button className="a-btn" disabled={busy} onClick={save}><Ic n="check" s={16} />Save changes</button></>}</>
      : <>{can('upload') && !r.archived && <Link className="a-btn ghost hide-m" title={`Upload ${comp ? 'entries' : 'photos'}`} to={`/admin/upload?to=${r.kind}:${encodeURIComponent(r.id)}`}><Ic n="upload" s={16} /><span className="t">Upload {comp ? 'Entries' : 'Photos'}</span></Link>}
        {live ? <a className="a-btn ghost hide-m" title="View live gallery" href={publicHref(r)} target="_blank" rel="noopener"><Ic n="external" s={16} /><span className="t">View Live Gallery</span></a>
          : <button className="a-btn ghost hide-m" title="Preview gallery" onClick={() => setPreview(true)}><Ic n="eye" s={16} /><span className="t">Preview Gallery</span></button>}
        {canPub && <button className="a-btn" onClick={() => doAct('publish')}><Ic n="publish" s={16} />{comp ? 'Publish Results' : 'Publish'}</button>}</>}
      <span className="a-more"><button className="a-btn ghost icon" aria-label="More actions" aria-haspopup="true" title="More actions" onClick={e => { e.stopPropagation(); setMenu(!menu); }}>⋯</button>
        {menu && <div className="a-menu a-mmenu" role="menu">{items.map((x, k) => x === '-' ? (k && k < items.length - 1 ? <hr key={k} /> : null)
          : <button key={x[0]} role="menuitem" className={x[4] || ''} onClick={() => doAct(x[0])}><Ic n={x[1]} s={15} />{x[2]}</button>)}</div>}</span></div></header>;

  const pc = c.Pending;
  const tabs = <nav className="a-mtabs" role="tablist" aria-label={(comp ? 'Competition' : 'Event') + ' sections'}>{T.map(([k, name, icon, short]) =>
    <button key={k} role="tab" className={'a-mtab' + (tab === k ? ' on' : '')} aria-selected={tab === k} title={name} onClick={async () => {
      if (k === tab) return; if (unsaved) { if (!await confirm('Save your changes first?', 'You have unsaved changes on this tab.', 'Save changes') || !await save()) return; } go(k); }}>
      <Ic n={icon} s={16} /><span className="l">{name}</span><span className="s" aria-hidden="true">{short || name}</span>{(k === 'photographs' || k === 'entries') && pc ? <em title={`${pc} pending`}>{pc}</em> : null}</button>)}</nav>;

  const savebar = <div className="a-savebar" hidden={!unsaved}><span>Unsaved changes</span><button className="a-btn ghost" onClick={discard}>Discard</button><button className="a-btn" disabled={busy} onClick={save}><Ic n="check" s={16} />Save changes</button></div>;
  const url = publicUrl(r);
  const cfbar = <div className={'a-cfbar' + (unsaved ? ' dirty' : '')}><div className="a-cfbar-r"><span>{unsaved ? <><b><Ic n="edit" s={14} />Unsaved changes</b><small>{r.pub === 'Published' ? 'Changes go live on the public page when you save.' : 'Nothing is public until the gallery is published.'}</small></> : <small>All changes saved</small>}</span>
      <button className="a-btn ghost a-cf-discard" disabled={!unsaved} onClick={discard}><span className="a-d-lbl">Cancel</span><span className="a-m-lbl">Discard changes</span></button>
      <button className="a-btn a-cf-save" disabled={!unsaved || busy} onClick={save}><Ic n="check" s={16} />Save Changes</button></div>
    <div className="a-urlbar"><span className="a-urlbar-l" title="Permanent link — never changes"><Ic n="lock" s={14} /></span><span className={'a-mst ' + (live ? 'g-live' : 'g-draft')}><i />{live ? 'Published' : 'Unpublished'}</span><code>{url}</code>
      <button className="a-ibtn" title="Copy link" aria-label="Copy link" onClick={() => navigator.clipboard?.writeText(url).then(() => toast('Link copied.'))}><Ic n="copy" s={15} /></button>
      <a className="a-ibtn" href={publicHref(r)} target="_blank" rel="noopener" title="Open website" aria-label="Open website"><Ic n="external" s={15} /></a></div></div>;

  return <div className="a-mws">{head}{tabs}<div><ErrBox err={err} /></div><div className="a-mbody">
    {tab === 'overview' && <Overview r={r} c={c} W={W} comp={comp} go={go} onAct={doAct} onReview={() => go(W.tab, { status: 'Pending', review: 'pending' })} />}
    {(tab === 'photographs' || tab === 'entries') && <SubmissionProgress r={r} refreshKey={r.items.length + ':' + r.items.reduce((n, i) => n + (i.status === 'Pending' ? 1 : i.status === 'Approved' ? 1000 : 1e6), 0)}
      onView={(who, label) => go(tab, { who: who + '|' + label, v: String(Date.now()) })} />}
    {(tab === 'photographs' || tab === 'entries') && <Review recs={[r]} single scope={'ws:' + r.kind + ':' + r.id} q={{ status: q.get('status') || undefined, who: q.get('who') || undefined, v: q.get('v') || undefined }} startKey={q.get('review') || q.get('rv')} onChange={load} />}
    {tab === 'judging' && (unsaved ? <Empty>Save or discard your changes first.</Empty> : <CompFlow r={r} stage={q.get('stage')} onChange={load} setStage={s => go('judging', { stage: s })} />)}
    {tab === 'appearance' && (!can('edit') ? <Empty>Your role can view but not change the appearance.</Empty> : <><Appearance r={w} set={setW} />{savebar}</>)}
    {tab === 'settings' && <div className="a-mset"><ConfigForm r={w} set={setW} errs={err} readOnly={!can('edit')} extra={{ link: <LinkPanel r={r} />, cover: <CoverField r={w} set={setW} /> }} />{cfbar}</div>}
  </div>
  {preview && <div className="a-modal-bg adm" onClick={e => e.target === e.currentTarget && setPreview(false)}><div className="a-modal wide" role="dialog" aria-modal="true" aria-label="Preview"><h3>Preview — {w.name}</h3>
    <div className="a-modal-body"><HeroPreview r={w} device="desktop" /></div><div className="a-modal-act"><button className="a-btn" onClick={() => setPreview(false)}>Close</button></div></div></div>}
  </div>;
}

/** Cover photograph: upload a new one or choose from the approved photographs. */
export function CoverField({ r, set }) {
  const { toast } = useUi(); const [pick, setPick] = useState(false);
  const approved = r.items.filter(i => i.status === 'Approved');
  const upload = async f0 => {   // optimised like every photograph (new JPEG, no metadata)
    try { const f = await optimiseImage(f0); const fd = new FormData(); fd.append('file', f, f.name); const res = await api.upload('/api/records/assets/covers', fd); set(x => ({ ...x, cover: res.url, coverPath: res.path })); } catch (e) { toast(e.message, 'bad'); } };
  return <div className="a-field">Cover photograph <div className="a-cover">{r.cover ? <img src={r.cover} alt="Current cover photograph" /> : <span className="a-cover-none"><Ic n="image" s={20} /></span>}
    <div className="a-cover-a"><label className="a-btn ghost sm"><Ic n="upload" s={15} />{r.cover ? 'Replace' : 'Upload'}<input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => e.target.files[0] && upload(e.target.files[0])} /></label>
      {approved.length > 0 && <button type="button" className="a-btn ghost sm" onClick={() => setPick(true)}><Ic n="photos" s={15} />Choose from photos</button>}
      {r.cover && <button type="button" className="a-link danger-t" onClick={() => set(x => ({ ...x, cover: '', coverPath: '' }))}>Remove</button>}</div></div>
    {pick && <div className="a-modal-bg adm" onClick={e => e.target === e.currentTarget && setPick(false)}><div className="a-modal wide" role="dialog" aria-modal="true" aria-label="Choose a cover photograph"><h3>Choose a cover photograph</h3>
      <div className="a-cvp">{approved.map(i => <button key={i.id} type="button" onClick={() => { set(x => ({ ...x, cover: i.url, coverPath: 'images/' + i.url.slice(7) })); setPick(false); }}><img src={i.thumb} alt={i.desc || ''} loading="lazy" /></button>)}</div>
      <div className="a-modal-act"><button className="a-btn ghost" onClick={() => setPick(false)}>Cancel</button></div></div></div>}</div>;
}

/* ---------- Overview: statistics · needs attention · recent media · public gallery · link panel ---------- */
function Overview({ r, c, W, comp, go, onAct, onReview }) {
  const { can } = useAuth();
  const done = c.Approved + c.Rejected, pct = c.total ? Math.round(done / c.total * 100) : null, tb = W.tab;
  const S = [['Total ' + (comp ? 'Entries' : 'Photos'), c.total, 'photos', 'all', [tb, 'All']], ['Pending', c.Pending, 'clock', 'pend', [tb, 'Pending']], ['Approved', c.Approved, 'check', 'ok', [tb, 'Approved']],
    ['Rejected', c.Rejected, 'x', 'bad', [tb, 'Rejected']], ...(comp ? [['Winners', (r.winners || []).length, 'award', 'win', ['judging']]] : []), ['Published', c.published, 'external', 'pub', [tb, 'Published']]];
  const st = subStatus(r), A = [];
  if (c.Pending && can(comp ? 'judge' : 'review')) A.push(['warn', 'clock', `${n(c.Pending, W)} awaiting approval`, 'Review now', onReview]);
  if (comp && st === 'Closed' && c.Approved && !(r.winners || []).length) A.push(['info', 'award', 'Final winners have not been selected', 'Select winners', () => go('judging')]);
  if (comp && (r.winners || []).length && r.results?.status !== 'confirmed') A.push(['info', 'award', `${r.winners.length} winners selected — not confirmed yet`, 'Confirm results', () => go('judging')]);
  if (can('publish') && !r.archived && r.pub !== 'Published' && c.Approved > 0) A.push(['ok', 'publish', `${n(c.Approved, W)} approved and ready to publish`, comp ? 'Publish results' : 'Publish', () => onAct('publish')]);
  if (st === 'Open' && r.sub.close && r.sub.close.slice(0, 10) <= addDays(TODAY(), 7)) A.push(['bad', 'clock', `Submissions close ${fmt(r.sub.close)}`, 'Change dates', () => go('settings', { focus: 'dates' })]);
  if (r.archived) A.push(['mute', 'archive', 'Archived — off the public website and closed to submissions.', 'Restore', () => onAct('archive')]);
  const order = { Pending: 0, Approved: 1, Rejected: 2 }, R6 = r.items.slice().sort((a, b) => (order[a.status] - order[b.status]) || (b.date || '').localeCompare(a.date || '')).slice(0, 6);
  const [, gt] = galleryState(r), live = r.pub === 'Published';
  const sel = useMemo(() => r.items.filter(i => i.status === 'Approved').slice(0, 4), [r]);
  return <div className="a-mov">
    <section className="a-msb" aria-label={(comp ? 'Entry' : 'Photograph') + ' statistics'}><div className="a-msb-row">{S.map(([l, v, i, t, g]) =>
      <button key={l} className={`a-msb-i t-${t}${v ? '' : ' zero'}`} title={'Open ' + l.toLowerCase()} onClick={() => go(g[0], g[1] ? { status: g[1] } : {})}><span className="a-msb-ic"><Ic n={i} s={17} /></span><span className="a-msb-v"><b>{v}</b><small>{l}</small></span></button>)}</div>
      {c.total > 0 && <div className="a-msb-p"><span className={'a-pbar' + (c.Pending ? '' : ' done')} role="progressbar" aria-valuenow={pct} aria-valuemin="0" aria-valuemax="100" aria-label="Review progress"><i style={{ width: pct + '%' }} /></span>
        <small>{done} of {n(c.total, W)} reviewed · {pct}%</small></div>}</section>
    <div className="a-mov-g"><div className="a-mov-main">
      {A.length > 0 && <section className="a-matt" aria-label="Needs attention"><h2 className="a-msec">Needs attention</h2>{A.map(([t, i, m, b, fn]) =>
        <div key={m} className={'a-matt-i t-' + t}><span className="a-matt-ic"><Ic n={i} s={16} /></span><p>{m}</p><button className={'a-btn sm' + (t === 'warn' ? '' : ' ghost')} onClick={fn}>{b}</button></div>)}</section>}
      <section className="a-mrec"><div className="a-msec-h"><h2 className="a-msec">Recent {comp ? 'entries' : 'photos'}</h2>{r.items.length > 0 && <button className="a-link" onClick={() => go(tb, { status: 'All' })}>View all {r.items.length}</button>}</div>
        {R6.length ? <div className="a-mrec-g">{R6.map(i => { const [l, t] = stOf(r, i); return <button key={i.id} className="a-mrec-t" aria-label={`Open ${comp ? ref(i) : i.desc || 'photograph'} full screen (${l})`} onClick={() => go(tb, { status: 'All', rv: r.kind + ':' + r.id + ':' + i.id })}>
            <img src={i.thumb} alt="" loading="lazy" decoding="async" /><span className={'a-mrec-s s-' + t} title={l}><i />{l}</span></button>; })}</div>
          : <p className="a-mnone"><Ic n="image" />No {W.many} yet.{can('upload') && <> <Link to={`/admin/upload?to=${r.kind}:${encodeURIComponent(r.id)}`}>Upload {W.many}</Link></>}</p>}</section>
    </div><aside className="a-mov-side">
      <section className="a-mgal"><div className="a-mgal-pv" aria-hidden="true"><div className="a-mgal-hero"><HeroPreview r={r} device="desktop" /></div>
          <div className="a-mgal-col">{sel.length ? sel.map(i => <img key={i.id} src={i.thumb} alt="" loading="lazy" />) : <span>No photographs selected yet</span>}</div>
          <span className={'a-mgal-badge g-' + gt}>{live ? <><i />Live</> : r.archived ? 'Archived' : 'Draft'}</span></div>
        <div className="a-mgal-b"><h2 className="a-msec">Public gallery</h2>
          <dl><div><dt>In gallery</dt><dd>{n(c.published, W)}</dd></div>{r.publishedAt && <div><dt>Last published</dt><dd>{fmt(r.publishedAt.slice(0, 10))}</dd></div>}{comp && r.results?.status === 'confirmed' && <div><dt>Results</dt><dd>Confirmed</dd></div>}</dl>
          {!live && <p className="a-mgal-n"><Ic n="info" s={14} />{r.archived ? 'Archived — not shown on the public website.' : 'Draft — visible to administrators only.'}</p>}
          <div className="a-mgal-url"><small><Ic n="lock" s={12} />Permanent link</small><code>{publicUrl(r)}</code></div>
          <div className="a-mgal-a"><button className="a-btn ghost sm" onClick={() => navigator.clipboard?.writeText(publicUrl(r))}><Ic n="copy" s={15} />Copy link</button>
            {live ? <a className="a-btn ghost sm" href={publicHref(r)} target="_blank" rel="noopener"><Ic n="external" s={15} />View live gallery</a> : <button className="a-btn ghost sm" onClick={() => onAct('preview')}><Ic n="eye" s={15} />Preview gallery</button>}</div></div></section>
      <LinkPanel r={r} />
    </aside></div></div>;
}
