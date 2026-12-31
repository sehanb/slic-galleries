import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Ico } from '../components/submission/icons.jsx';
import { Viewer } from '../components/submission/Submission.jsx';
import PhotoEditor from '../components/photo-editor/PhotoEditor.jsx';
import { isEdited, prepare, settings as peDefaults } from '../components/photo-editor/engine.js';
import { makeItem, preview, releaseItem, sendItem, UPLOAD } from '../components/photo-editor/uploads.js';
import { api } from '../services/api.js';

/* Submitted photographs for one event / internal competition on the upload screen.
   GET /api/submissions/{kind}/{id}/photos?category=&offset=&limit= — the server decides what may be seen (own photographs, or
   the shared branch / department collection on shared-allowance events) and never says whether a photograph is pending,
   approved or rejected. While the submission period is open (`open`), the employee's OWN photographs (`own`) can be edited
   (shared photo editor), replaced or removed — PUT / DELETE …/photo/{submissionId}/{file}; the server checks ownership, the
   deadline and the allowance again on every change. Colleagues' photographs on a shared allowance stay view-only.
   Pages are kept in memory for the session; `ver` changes after an upload or a change so the collection is fetched again. */
const cache = new Map();
const page = (kind, id, cat, ver, offset, limit) => {
  const k = [kind, id, cat || '', ver, offset, limit].join('|');
  if (!cache.has(k)) { if (cache.size > 60) cache.delete(cache.keys().next().value); cache.set(k, api.get(`/api/submissions/${kind}/${encodeURIComponent(id)}/photos`, { category: cat || undefined, offset, limit }).catch(e => { cache.delete(k); throw e; })); }
  return cache.get(k);
};
const forget = (kind, id) => { for (const k of [...cache.keys()]) if (k.startsWith(kind + '|' + id + '|')) cache.delete(k); };
const noun = (kind, n) => kind === 'event' ? (n === 1 ? 'photograph' : 'photographs') : (n === 1 ? 'entry' : 'entries');
const when = s => { if (!s) return ''; const d = new Date(s.length <= 16 ? s + ':00+05:30' : s); return isNaN(d) ? s : d.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Colombo' }); };
const editorCfg = e => { const P = { ...peDefaults(null), ...(e || {}) }; if (!P.enabled) { P.auto = false; P.manual = false; } return P; };

/** owner: label of whose collection this is (e.g. "Digana Branch"); used: the allowance's uploaded count, to explain a difference;
 *  editor: the record's photo-editor settings; onChanged(message): after an edit / replacement / removal */
export function Submitted({ kind, id, cat, catName, ver = 0, mode = 'side', owner, used, title, tag, editor, onChanged }) {
  const full = mode === 'full', size = full ? 30 : 6;
  const [data, setData] = useState(null), [items, setItems] = useState([]), [busy, setBusy] = useState(false), [err, setErr] = useState(false);
  const [view, setView] = useState(null), [all, setAll] = useState(false), [lv, setLv] = useState(0);
  const live = useRef(0), more = useRef(null);
  const v = ver + ':' + lv;
  // a new destination / category / upload: clear first, so photographs of the previous activity are never shown
  useEffect(() => { const t = ++live.current; setData(null); setItems([]); setErr(false); setBusy(true);
    page(kind, id, cat, v, 0, size).then(r => { if (t !== live.current) return; setData(r); setItems(r.items); setBusy(false); }, () => { if (t === live.current) { setErr(true); setBusy(false); } }); }, [kind, id, cat, v, size]);
  const loadMore = () => { if (busy || !data || items.length >= data.total) return; const t = live.current; setBusy(true);
    page(kind, id, cat, v, items.length, size).then(r => { if (t !== live.current) return; setItems(x => { const seen = new Set(x.map(p => p.id)); return [...x, ...r.items.filter(p => !seen.has(p.id))]; }); setBusy(false); }, () => setBusy(false)); };
  useEffect(() => { if (!full || !more.current) return; const io = new IntersectionObserver(e => e[0].isIntersecting && loadMore(), { rootMargin: '400px' }); io.observe(more.current); return () => io.disconnect(); });
  const after = msg => { forget(kind, id); setLv(x => x + 1); onChanged?.(msg); };
  const M = useManage({ kind, id, editor, after });
  const total = data?.total ?? 0, who = data?.shared ? owner : 'Your photographs';
  const differs = data && !data.shared && used != null && used > total;
  const can = p => data?.open && p.own;
  const bust = (u, k) => u + (u.includes('?') ? '&' : '?') + 'v=' + k;
  const head = <div className="sp-h">{tag}<span className="sp-t"><b>{title || 'Submitted photographs'}{catName ? ` · ${catName}` : ''}</b>
    <small>{data ? `${total} ${noun(kind, total)}${who ? ' · ' + who : ''}${data.shared && data.own_total ? ` · ${data.own_total} uploaded by you` : ''}` : 'Loading…'}</small></span></div>;
  const banner = data && data.own_total > 0 && (data.open
    ? <p className="sp-period"><Ico n="clock" s={16} /><span><b>You can edit, replace or remove your submitted photographs until the submission deadline.</b>{data.closes_at && <small>Closes {when(data.closes_at)}</small>}</span></p>
    : <p className="sp-period off"><Ico n="lock" s={16} /><span><b>The submission period has ended.</b><small>Your photographs are kept and can still be viewed.</small></span></p>);
  const grid = (L, cls) => <div className={'sp-grid ' + cls}>{L.map((p, k) => <div key={p.id} className={'sp-cell' + (can(p) ? ' can' : '') + (M.work === p.id ? ' busy' : '')}>
    <button type="button" className="sp-th" onClick={() => setView(k)} aria-label={`View ${p.caption || noun(kind, 1) + ' ' + (k + 1)} full screen`}>
      <img src={bust(p.thumb, lv)} alt={p.caption || ''} loading="lazy" decoding="async" onLoad={e => e.currentTarget.classList.add('in')} onError={e => { if (!e.currentTarget.dataset.f) { e.currentTarget.dataset.f = 1; e.currentTarget.src = bust(p.url, lv); } }} />
      {p.caption && <span className="sp-cap">{p.caption}</span>}</button>
    {data.shared && p.own && <span className="sp-own">Yours</span>}
    {can(p) && M.actions(p)}
    {M.work === p.id && <span className="sp-busy" role="status"><i className="sp-spin" />{M.label}</span>}</div>)}</div>;
  const viewer = view != null && <Viewer items={items.map(p => ({ src: bust(p.url, lv), caption: p.caption || '' }))} start={view} onClose={() => setView(null)} />;
  if (err) return <section className={'sp ' + mode}>{head}<p className="sp-empty">The photographs could not be loaded.</p></section>;
  const tail = <>{M.msg && (M.msg.info ? <p className="sp-err info" role="status"><Ico n="info" s={14} />{M.msg.t}</p> : <p className="sp-err" role="alert"><Ico n="alert" s={14} />{M.msg}</p>)}{viewer}{M.ui}</>;
  if (!full) return <section className={'sp side'} aria-label="Submitted photographs">{head}{banner}
    {data && !total ? <p className="sp-empty"><b>No photographs uploaded yet.</b><span>Photographs will appear here after your first upload.</span></p>
      : !data ? <div className="sp-grid side">{[0, 1, 2].map(k => <span key={k} className="sp-th sk sk-shim" />)}</div> : grid(items, 'side')}
    {differs && <p className="sp-note"><Ico n="info" s={13} />You can see your own photographs. The shared allowance counts {used} uploads.</p>}
    {total > items.length || total > 6 ? <button type="button" className="suw-btn ghost sp-all" onClick={() => setAll(true)}>View all {total} {noun(kind, total)}</button> : null}
    {tail}
    {all && <AllPhotos {...{ kind, id, cat, catName, ver: v, owner, used, title, tag, editor, onChanged: msg => { setLv(x => x + 1); onChanged?.(msg); } }} onClose={() => setAll(false)} />}</section>;
  return <section className="sp full" aria-label="Submitted photographs">{head}{banner}
    {data && !total ? <p className="sp-empty"><b>No photographs uploaded yet.</b></p> : grid(items, 'full')}
    {data && items.length < total && <div ref={more} className="sp-more"><button type="button" className="suw-btn ghost" disabled={busy} onClick={loadMore}>{busy ? 'Loading…' : `Show more (${total - items.length})`}</button></div>}
    {tail}</section>;
}

/* Edit / Replace / Remove for one photograph: hover / focus actions on a computer, a three-dot menu on touch screens.
   Edit opens the shared photo editor on the stored photograph; nothing is sent unless it was actually changed (no needless
   re-encoding). Replace opens the editor on the new photograph first. Remove asks for confirmation. */
function useManage({ kind, id, editor, after }) {
  const PC = editorCfg(editor);
  const [work, setWork] = useState(null), [label, setLabel] = useState(''), [msg, setMsg] = useState(''), [menu, setMenu] = useState(null), [ask, setAsk] = useState(null), [ed, setEd] = useState(null);
  const pick = useRef(null), target = useRef(null);
  const path = p => `/api/submissions/${kind}/${encodeURIComponent(id)}/photo/${p.submission_id}/${encodeURIComponent(p.file)}`;
  useEffect(() => { if (!menu) return; const c = e => { if (!e.target.closest?.('.sp-menu, .sp-dots')) setMenu(null); }, k = e => e.key === 'Escape' && setMenu(null);
    addEventListener('pointerdown', c); addEventListener('keydown', k); return () => { removeEventListener('pointerdown', c); removeEventListener('keydown', k); }; }, [menu]);
  const fail = (e, p) => { setWork(null); setMsg(e?.code === 'SUBMISSION_CLOSED' ? 'The submission period has ended.' : e?.message || 'Something went wrong — please try again.'); if (e?.code === 'SUBMISSION_CLOSED' || e?.status === 404) after(); };
  const item = async file => { const f = makeItem(file); if (f.state === 'invalid') throw new Error(f.err); await preview(f); if (f.state === 'invalid') throw new Error(f.err); return f; };
  const edit = async p => { setMenu(null); setMsg(''); setWork(p.id); setLabel('Opening…');
    try { const r = await fetch(p.url, { credentials: 'include', cache: 'no-store' }); if (!r.ok) throw Object.assign(new Error('The photograph could not be opened.'), { status: r.status });
      const b = await r.blob(), f = await item(new File([b], p.file, { type: b.type || 'image/jpeg' })); await prepare(f, false); setWork(null); setEd({ f, p, replace: false }); }
    catch (e) { fail(e, p); } };
  const replace = p => { setMenu(null); setMsg(''); target.current = p; pick.current.value = ''; pick.current.click(); };
  const chosen = async file => { const p = target.current; if (!file || !p) return; setWork(p.id); setLabel('Preparing…');
    try { const f = await item(file); if (PC.enabled) { await prepare(f, PC.auto); setWork(null); setEd({ f, p, replace: true }); } else await save(p, f, true); }
    catch (e) { fail(e, p); } };
  async function save(p, f, isReplace) { setWork(p.id); setLabel('Saving…');
    try { await sendItem(path(p), f, PC, { caption: p.caption || '', purpose: kind === 'open' ? 'artwork' : 'photo', method: 'PUT', form: { op: isReplace ? 'replace' : 'edit' } }); releaseItem(f); setWork(null);
      after(isReplace ? 'Photograph replaced.' : 'Changes saved.'); }
    catch (e) { releaseItem(f); fail(e, p); } }
  const closeEditor = saved => { const x = ed; setEd(null); if (!x) return;
    if (!saved || (!x.replace && !isEdited(x.f))) { releaseItem(x.f); if (saved) setMsg({ info: true, t: 'No changes were made — the photograph was kept as it is.' }); return; }   // cancelled, or nothing changed: the stored photograph is kept as it is (no re-encoding)
    save(x.p, x.f, x.replace); };
  const remove = async p => { setAsk(null); setWork(p.id); setLabel('Removing…');
    try { await api.del(path(p)); setWork(null); after('Photograph removed. Your upload allowance has been updated.'); } catch (e) { fail(e, p); } };
  const actions = p => { const L = [PC.enabled && ['edit', 'Edit', () => edit(p)], ['upload', 'Replace', () => replace(p)], ['trash', 'Remove', () => { setMenu(null); setAsk(p); }, 'danger']].filter(Boolean);
    return <>
      <div className="sp-acts" role="group" aria-label="Photograph actions">{L.map(([n, l, fn, c]) => <button key={l} type="button" className={'sp-act ' + (c || '')} title={l} aria-label={`${l} photograph`} disabled={!!work} onClick={fn}><Ico n={n} s={15} /></button>)}</div>
      <button type="button" className="sp-dots" aria-label="Photograph actions" aria-haspopup="menu" aria-expanded={menu === p.id} disabled={!!work} onClick={() => setMenu(m => m === p.id ? null : p.id)}><Ico n="dots" s={18} /></button>
      {menu === p.id && <div className="sp-menu" role="menu">{L.map(([n, l, fn, c]) => <button key={l} type="button" role="menuitem" className={c || ''} onClick={fn}><Ico n={n} s={16} />{l}</button>)}</div>}</>; };
  const ui = <>
    <input ref={pick} type="file" accept={UPLOAD.accept} hidden onChange={e => chosen(e.target.files?.[0])} />
    {ask && createPortal(<div className="sp-dlg-bg suw-root" onClick={e => e.target === e.currentTarget && setAsk(null)}><div className="sp-confirm" role="alertdialog" aria-modal="true" aria-labelledby="spRmT" aria-describedby="spRmD">
      <h2 id="spRmT">Remove this photograph?</h2><p id="spRmD">This photograph will be permanently removed, and the available upload allowance will be updated.</p>
      <div className="sp-confirm-b"><button type="button" className="suw-btn ghost" autoFocus onClick={() => setAsk(null)}>Cancel</button><button type="button" className="suw-btn sp-danger" onClick={() => remove(ask)}>Remove photograph</button></div></div></div>, document.body)}
    {ed && <PhotoEditor list={[ed.f]} index={0} cfg={{ ...PC, enabled: true, manual: PC.manual !== false }} onClose={closeEditor} />}</>;
  return { work, label, msg, actions, ui };
}

/** "View all" — the full collection in a dialog */
function AllPhotos({ onClose, ...p }) {
  useEffect(() => { const k = e => e.key === 'Escape' && !document.querySelector('.suw-vw, .pe-ed, [aria-label="Photo editor"], .sp-confirm') && onClose(); addEventListener('keydown', k); document.body.style.overflow = 'hidden';
    return () => { removeEventListener('keydown', k); document.body.style.overflow = ''; }; }, [onClose]);
  return createPortal(<div className="sp-dlg-bg suw-root" onClick={e => e.target === e.currentTarget && onClose()}><div className="sp-dlg" role="dialog" aria-modal="true" aria-label="All submitted photographs">
    <button type="button" className="sp-x" aria-label="Close" onClick={onClose}><Ico n="x" s={18} /></button><Submitted {...p} mode="full" /></div></div>, document.body);
}

/** compact green banner when the allowance (or a category's allowance) has been used */
export const DoneBanner = ({ n, kind, catName }) => <p className="sp-done" role="status"><span className="sp-done-i"><Ico n="check" s={16} /></span>
  <span><b>Upload allowance completed{catName ? ` · ${catName}` : ''}</b><small>All {n} {noun(kind, n)} have been uploaded.</small></span></p>;
