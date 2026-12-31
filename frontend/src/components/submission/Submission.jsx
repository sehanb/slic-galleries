import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { THEMES } from '../../public/theme.js';
import { camel } from '../../utils/format.js';
import { confirmRestore, enhanceAll, restore, settings as peDefaults, viewSrc } from '../photo-editor/engine.js';
import PhotoEditor, { Badge, PeToolbar, PhotoCard } from '../photo-editor/PhotoEditor.jsx';
import { makeItem, preview, releaseItem, sendItem, UPLOAD } from '../photo-editor/uploads.js';
import { Ico } from './icons.jsx';

/* Shared participant submission components (static: js/submit/upload-workspace.js) — Employee Uploads portal and the public
   Open Competition page.
     Header (SubmissionHeader) · Gate (before opening / closed / online off) · Success · Viewer (full-screen photographs) ·
     Workspace — "Your Photographs" (toolbar, category chips, photo grid) | summary panel (person, allowance ring, category rows,
     instructions, consent, readiness, Submit).
   r = GET /api/submissions/info/{kind}/{id} (public-safe details, categories, editor rules, notes, appearance). Limits come
   from the API (allowance) and the API checks everything again for every file; nothing is approved or published here. */
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const fmt = d => { if (!d) return ''; const [y, m, dd] = d.slice(0, 10).split('-'); return `${+dd} ${MON[+m - 1]} ${y}`; };
export const when = v => v ? fmt(v) + (v.slice(11, 16) ? `, ${v.slice(11, 16)}` : '') : '';
export const statusOf = r => r.status === 'Archived' || r.status === 'Unavailable' ? 'Closed' : r.status;
const isOpenComp = r => r.kind === 'open';
const noun = (r, n) => r.kind === 'event' ? (n === 1 ? 'photograph' : 'photographs') : (n === 1 ? 'entry' : 'entries');
export const theme = r => { const A = camel(r.appearance || {}), T = A.theme ? { ...THEMES.base, ...A.theme } : THEMES.base, acc = T.btnBg && !/gradient/.test(T.btnBg) ? T.btnBg : '#0E7FA8';
  return { acc, bg: T.bg || 'linear-gradient(110deg,#D9F1FA,#F7FAFC)', title: T.title || '#0B3A52', sub: T.sub || '#4E6977', eye: T.eye || '#146C91', img: A.look?.mode === 'image' && A.look?.image ? A.look.image : '' }; };
/** participant-visible notes (admin-only notes are never sent to the browser as visible) */
export const notesFor = (r, where, cat = '') => (r.notes || []).filter(n => (n.vis || []).includes(where) && !(n.vis || []).includes('admin') && (n.text || '').trim() && (cat ? n.cat === cat : !n.cat));
/** **bold**, "- " bullets and "1. " numbered lines (static ADM.fmtNote) */
export function NoteText({ text }) {
  const out = []; let list = null, items = [];
  const inline = t => t.split(/(\*\*.+?\*\*)/g).map((x, i) => /^\*\*.+\*\*$/.test(x) ? <b key={i}>{x.slice(2, -2)}</b> : x);
  const flush = () => { if (list) { const L = list; out.push(<L key={out.length}>{items.map((x, i) => <li key={i}>{inline(x)}</li>)}</L>); list = null; items = []; } };
  String(text || '').split(/\r?\n/).forEach(l => { const b = l.match(/^\s*[-•]\s+(.*)/), n = l.match(/^\s*\d+[.)]\s+(.*)/), tag = b ? 'ul' : n ? 'ol' : null;
    if (list && list !== tag) flush(); if (tag) { list = tag; items.push((b || n)[1]); } else if (l.trim()) out.push(<p key={out.length}>{inline(l)}</p>); });
  flush(); return <>{out}</>;
}
export const Note = ({ n }) => <div className={'suw-note' + (n.type === 'important' ? ' imp' : '')}><Ico n={n.type === 'important' ? 'alert' : n.type === 'rule' ? 'award' : n.type === 'upload' ? 'upload' : 'info'} s={15} />
  <div>{n.title && <b>{n.title}</b>}<NoteText text={n.text} /></div></div>;
export const eligibleCats = (r, age) => (r.categories || []).filter(c => !age || c.age_min == null || (+age >= +c.age_min && (!c.age_max || +age <= +c.age_max)));
export const ageRanged = r => (r.categories || []).length > 0 && r.categories.every(c => c.age_min != null);

/* ---------- SubmissionHeader ---------- */
export function Header({ r, side, meta, logo, logoHref = '/', kicker }) {
  const T = theme(r), s = statusOf(r);
  const st = s === 'Open' ? ['open', 'Open for submissions', r.submission_end_at ? 'Closes ' + when(r.submission_end_at) : ''] : s === 'Upcoming' ? ['up', 'Upcoming', 'Opens ' + when(r.submission_start_at)]
    : ['closed', 'Closed', r.submission_end_at ? 'Closed ' + fmt(r.submission_end_at) : ''];
  return <header className="suw-hd2" style={{ '--hd-bg': T.bg, '--acc': T.acc, '--hd-title': T.title, '--hd-sub': T.sub }}>
    {logo && <a className="suw-logo" href={logoHref} aria-label="SLIC General"><img src="/media/branding/slic-logo.png" alt="SLIC General" /></a>}
    {r.cover ? <img className="suw-hd-cov" src={r.cover.replace(/(\.[a-z0-9]+)$/i, '-t$1')} onError={e => { e.currentTarget.src = r.cover; }} alt="" /> : <span className="suw-hd-cov none"><Ico n="image" s={24} /></span>}
    <div className="suw-hd-t">{kicker || <small className="suw-hd-k">{r.kind === 'event' ? 'Event photographs' : isOpenComp(r) ? 'Open competition' : 'Internal competition'}</small>}<h1>{r.name}</h1>{r.description && <p>{r.description}</p>}
      <div className="suw-hd-m"><span className={'suw-st s-' + st[0]}><i />{st[1]}</span>{st[2] && <span className="suw-dl2"><Ico n="clock" s={14} />{st[2]}</span>}{meta}</div></div>
    {side}</header>;
}

/* ---------- before opening / closed / archived ---------- */
export function Gate({ r, galleryHref }) {
  const s = r.status, notes = notesFor(r, 'upload');
  const m = s === 'Upcoming' ? ['clock', 'Submissions open soon', `Opens on ${when(r.submission_start_at)} (Sri Lanka time).`]
    : s === 'Archived' ? ['info', 'This is no longer available', r.message || 'It has been archived and no longer accepts submissions.']
    : s === 'Unavailable' ? ['info', 'We could not find this', r.message || 'The link may be incomplete. Please check it.']
    : ['check', 'Submissions are now closed', `They closed on ${when(r.submission_end_at)}. Thank you to everyone who took part.`];
  return <div className="suw-gate"><section className="suw-gate-c"><span className="suw-gate-ic"><Ico n={m[0]} s={26} /></span><h2>{m[1]}</h2><p>{m[2]}</p>
      {s === 'Closed' && r.published && galleryHref && <a className="suw-btn" href={galleryHref}><Ico n="photos" s={16} />View Gallery</a>}</section>
    {s === 'Upcoming' && notes.length > 0 && <section className="suw-card suw-gate-n"><h3>Submission guidelines</h3>{notes.map((n, i) => <Note key={i} n={n} />)}</section>}</div>;
}

/* ---------- SubmissionSuccess ---------- */
export function Success({ r, done, actions }) {
  const one = done.n === 1, what = r.kind === 'event' ? (one ? 'photograph' : 'photographs') : (one ? 'entry' : 'entries'), cat = id => (r.categories || []).find(c => c.id === id)?.name || '';
  return <section className="suw-done"><span className="suw-done-ic" aria-hidden="true"><Ico n="check" s={34} /></span>
    <h2>Thank you for participating!</h2><p className="suw-done-n">{r.name}</p>
    <p>{done.n} {what} {one ? 'has' : 'have'} been submitted successfully.</p>
    <div className="suw-done-ref"><span>Reference</span><b>{done.ref}</b><span>Status</span><b className="pend">Awaiting review</b></div>
    {done.failed > 0 && <p className="suw-note imp"><Ico n="alert" s={15} />{done.failed} could not be submitted — you can try them again.</p>}
    <p className="suw-mute">Your {what} will be reviewed by the {r.kind === 'event' ? 'gallery' : 'competition'} team before anything is published.</p>
    <details className="suw-sum"><summary>View submission summary</summary><ul>{(done.items || []).map((i, k) => <li key={k}><img src={i.thumb} alt="" /><span><b>{i.title || cat(i.cat) || (r.kind === 'event' ? 'Photograph' : 'Entry')}</b><small>{cat(i.cat)} · awaiting review</small></span></li>)}</ul></details>
    <div className="suw-done-a">{actions}</div></section>;
}

/* ---------- full-screen photograph viewer (swipe / arrows / buttons, double-tap zoom) ---------- */
export function Viewer({ items, start = 0, onClose }) {
  const [i, setI] = useState(start), [zoom, setZoom] = useState(false), [src, setSrc] = useState(''), x0 = useRef(null), y = useRef(scrollY);
  const it = items[i];
  useEffect(() => { let on = true; setSrc(typeof it.src === 'function' ? '' : it.src); if (typeof it.src === 'function') Promise.resolve(it.src()).then(u => on && setSrc(u), () => {}); return () => { on = false; }; }, [i]);   // eslint-disable-line react-hooks/exhaustive-deps
  const go = n => { const j = i + n; if (j < 0 || j >= items.length) return; setI(j); setZoom(false); };
  useEffect(() => { document.body.classList.add('suw-vw-open'); const k = e => { if (e.key === 'Escape') onClose(); else if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1); };
    addEventListener('keydown', k); return () => { removeEventListener('keydown', k); document.body.classList.remove('suw-vw-open'); scrollTo(0, y.current); }; });
  return createPortal(<div className="suw-vw suw-root" role="dialog" aria-modal="true" aria-label="Photograph viewer" onClick={e => { if (e.target === e.currentTarget) onClose(); }}
      onPointerDown={e => { if (e.isPrimary && !zoom) x0.current = e.clientX; }} onPointerUp={e => { if (x0.current == null) return; const dx = e.clientX - x0.current; x0.current = null; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); }}>
    <div className="suw-vw-top"><span>{i + 1} / {items.length}</span><button type="button" className="suw-vw-x" aria-label="Close" autoFocus onClick={onClose}><Ico n="x" s={22} /></button></div>
    <div className={'suw-vw-st' + (zoom ? ' z' : '')}><img src={src || undefined} alt={it.caption || ''} draggable="false" onDoubleClick={() => setZoom(!zoom)} /></div>
    {items.length > 1 && <><button type="button" className="suw-vw-n p" aria-label="Previous" disabled={!i} onClick={() => go(-1)}><Ico n="back" s={22} /></button><button type="button" className="suw-vw-n n" aria-label="Next" disabled={i >= items.length - 1} onClick={() => go(1)}><Ico n="next" s={22} /></button></>}
    <div className="suw-vw-cap">{it.caption && <b>{it.caption}</b>}{it.status && <span className={'suw-vw-s s-' + String(it.status).toLowerCase().split(' ')[0]}>{it.status}</span>}{it.meta && <small>{it.meta}</small>}</div></div>, document.body);
}

/* ---------- the workspace ----------
   props: r (info), w ({ by, branch, dept, age }), allowance() → Promise<{ used, max, left, categories: [{ id, used, max }] }>,
          uploadPath, fields(f) → extra form fields, consents [[key, text]], summary (node: who panel), submitLabel(n), refPrefix,
          onDone({ n, ref, failed, items }), onPrev, onSelected(n) */
const ALLOW_TITLE = { employee: 'Your photograph allowance', branch: 'Your branch photograph allowance', department: 'Your department photograph allowance',
  region: 'Your region photograph allowance', headoffice: 'Head Office photograph allowance', participant: 'Your entry allowance' };
/* allowanceTop (employee portal): the allowance is shown as a large card above the uploader (not in the side panel); owner =
   the authenticated employee's name / branch / department, which names whose allowance it is. */
export function Workspace({ r, w, allowance, uploadPath, fields, consents = [], summary, submitLabel, refPrefix, onDone, onPrev, onSelected, allowanceTop, owner, sideSlot, doneSlot, reloadKey }) {
  const catMode = r.participation?.mode === 'category';
  const PC = { ...peDefaults(null), ...(r.editor || {}) }; if (!PC.enabled) { PC.auto = false; PC.manual = false; }
  const files = useRef([]), [, bump0] = useState(0), bump = () => bump0(n => n + 1);
  const [A, setA] = useState(null), [cat, setCat] = useState(''), [consent, setConsent] = useState({}), [busy, setBusy] = useState(false), [enh, setEnh] = useState(null), [ed, setEd] = useState(null), [vw, setVw] = useState(null), [shake, setShake] = useState(0);
  const stopEnh = useRef(false), q = useRef(Promise.resolve());
  const [Aerr, setAerr] = useState(false);
  const loadA = () => allowance().then(a => { setA(a); setAerr(false); }, () => { setA(null); setAerr(true); });
  useEffect(() => { loadA(); return () => files.current.forEach(releaseItem); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  // a submitted photograph was removed / replaced elsewhere on the page: refresh the allowance, keep the current selection
  useEffect(() => { if (reloadKey) loadA(); }, [reloadKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  const F = files.current, live = f => !['bad', 'done'].includes(f.state);
  useEffect(() => { onSelected?.(F.filter(live).length); });
  const cats = catMode ? eligibleCats(r, w.age) : [], exclusive = ageRanged(r) && !!w.age;
  const curCat = catMode ? (cats.some(c => c.id === cat) ? cat : (cats.find(c => (k => !k || k.left > 0)(check(c.id))) || cats[0])?.id || '') : '';
  function check(c) { if (!A) return null; if (catMode) { const x = A.categories.find(y => y.id === c); if (!x) return null; return { used: x.used, max: x.max, left: Math.max(0, x.max - x.used) }; }
    return A.max ? { used: A.used, max: A.max, left: A.left } : { used: A.used, max: 0, left: Infinity }; }
  const selIn = c => F.filter(f => live(f) && (f.cat || '') === (c || '')).length;
  const single = () => { const k = check(curCat); return (k && k.max === 1) || (catMode && +(r.categories.find(c => c.id === curCat)?.max) === 1); };
  const open = r.status === 'Open';
  const problems = () => { const out = [], ready = F.filter(f => f.state === 'ready');
    if (!open) out.push('Submissions are not open.');
    if (Aerr) out.push('Your upload allowance could not be checked. Please reload the page.');
    if (A?.unavailable) out.push(A.unavailable);
    if (catMode && !cats.length) out.push('No categories are open to this participant.');
    if (!ready.length) out.push(F.some(f => f.state === 'reading') ? 'Preparing your files…' : `Add ${single() ? 'your ' + (r.kind === 'event' ? 'photograph' : 'artwork') : noun(r, 2)} to continue.`);
    [...new Set(ready.map(f => f.cat || ''))].forEach(c => { const k = check(c), n = selIn(c); if (k && k.max && n > k.left) out.push(k.left ? `You can upload only ${k.left} more ${noun(r, k.left)}${catMode ? ' in ' + (r.categories.find(x => x.id === c)?.name || '') : ''} for this ${r.kind === 'event' ? 'event' : 'competition'} — remove ${n - k.left}.` : 'Your upload allowance has been used.'); });
    const missing = consents.filter(([k]) => !consent[k]).length; if (missing) out.push(`Tick the ${missing === 1 ? 'consent box' : missing + ' consent boxes'} to submit.`);
    return [...new Set(out)]; };

  /* add: validate → preview, one at a time; nothing is saved until Submit */
  const enhance = async (L, auto = true) => { if (!L.length) return; stopEnh.current = false;
    await enhanceAll(L, { auto, cancelled: () => stopEnh.current, onProgress: (i, n) => { setEnh(n ? [i, n, auto ? 'Enhancing photographs' : 'Preparing photographs'] : null); bump(); } }); setEnh(null); bump(); };
  const room = c => { const k = check(c); return !A || A.unavailable ? 0 : !k || !k.max ? Infinity : Math.max(0, k.left - selIn(c)); };
  const [overMsg, setOver] = useState('');
  const add = (list, replace) => { if (busy) return; const c = curCat; let L = [...list]; if (!L.length) return;
    if (!replace && !single()) { const free = room(c); if (free <= 0) { setOver(A?.unavailable || 'Your upload allowance has been used — no more photographs can be added.'); return; }
      setOver(L.length > free ? `You can upload only ${free} more ${noun(r, free)} for this ${r.kind === 'event' ? 'event' : 'competition'}. Remove ${L.length - free} of the photographs you added.` : ''); }
    if (replace || single()) { files.current.filter(f => (f.cat || '') === c && f.state !== 'done').forEach(releaseItem); files.current = files.current.filter(f => (f.cat || '') !== c || f.state === 'done'); L = L.slice(0, 1); }
    const fresh = L.map(file => { const f = makeItem(file); f.cat = c; f.title = ''; if (f.state === 'invalid') { f.state = 'bad'; } return f; });
    files.current = [...files.current, ...fresh]; bump();
    fresh.filter(f => f.state === 'reading').forEach(f => { q.current = q.current.then(() => preview(f)).then(() => { if (f.state === 'invalid') f.state = 'bad'; bump(); }); });
    q.current = q.current.then(() => PC.enabled ? enhance(fresh.filter(f => f.state === 'ready'), PC.auto) : 0); };
  const remove = L => { L.forEach(releaseItem); files.current = files.current.filter(f => !L.includes(f)); bump(); };

  /* submit: one at a time; the API checks the window and the limits again for every file */
  const send = async () => { if (busy) return; const P = problems(); if (P.length) { setShake(s => s + 1); return; }
    const latest = await allowance().catch(() => null);
    if (latest) { setA(latest); const need = {}; F.filter(f => f.state === 'ready').forEach(f => { need[f.cat || ''] = (need[f.cat || ''] || 0) + 1; });
      const short = Object.entries(need).find(([c, k]) => { const x = catMode ? latest.categories.find(y => y.id === c) : null, mx = catMode ? x?.max : latest.max, us = catMode ? x?.used : latest.used;
        return mx > 0 && us + k > mx; });
      if (short || latest.unavailable) { setOver(latest.unavailable || 'The allowance changed while you were preparing your upload — fewer places are left now. Remove some photographs to continue.'); setShake(s => s + 1); return; } }
    setBusy(true); const batch = F.filter(f => f.state === 'ready'); batch.forEach(f => { f.run = true; }); let n = 0, firstId = null;
    let stop = '';
    for (const [i, f] of batch.entries()) {
      if (stop) { Object.assign(f, { state: 'bad', err: stop, retry: false }); bump(); continue; }
      f.state = 'sending'; bump();
      const requested = batch.slice(i).filter(x => (x.cat || '') === (f.cat || '')).length;   // this photograph + the rest of the batch for the same allowance
      try { const res = await sendItem(uploadPath, f, PC, { caption: f.title, category_id: f.cat || null, purpose: isOpenComp(r) ? 'artwork' : 'photo', form: { ...(fields?.(f) || {}), requested, request_id: f.id } }, () => {}); firstId ??= res?.submission_id; f.state = 'done'; n++; }
      catch (e) { Object.assign(f, { state: 'bad', err: e.message, retry: e.status !== 409 && e.status !== 400 }); if (e.code === 'UPLOAD_LIMIT_EXCEEDED' || e.code === 'UPLOAD_UNIT_UNAVAILABLE') stop = e.message; }
      bump(); }
    const sent = batch.filter(f => f.state === 'done').map(f => ({ thumb: f.card || f.thumb, cat: f.cat, title: f.title })), failed = batch.filter(f => f.state === 'bad').length;
    batch.forEach(f => { delete f.run; }); files.current = files.current.filter(f => f.state !== 'done');
    setBusy(false); setOver(''); if (n) setConsent({}); const fresh = await allowance().then(a => { setA(a); return a; }, () => null);
    const ref = (refPrefix || (r.kind === 'event' ? 'EVT' : 'COMP')) + '-' + new Date().getFullYear() + '-' + String(firstId ?? Date.now() % 100000).padStart(5, '0');
    if (n) onDone?.({ n, ref, failed, items: sent, allowance: fresh }); };

  /* ---------- left: photographs ---------- */
  const cname = id => r.categories.find(x => x.id === id)?.name || '';
  const picker = (label, cls = '', multi = true) => <><label className={'suw-btn ' + cls}><Ico n="photos" s={17} /><span>{label}</span><input type="file" accept={UPLOAD.accept} multiple={multi} hidden disabled={busy} onChange={e => { add(e.target.files, !multi && single()); e.target.value = ''; }} /></label>
    <label className={'suw-btn ghost suw-cam ' + cls}><Ico n="camera" s={17} /><span>Take Photo</span><input type="file" accept="image/*" capture="environment" hidden disabled={busy} onChange={e => { add(e.target.files, single()); e.target.value = ''; }} /></label></>;
  const openItem = f => { if (busy || enh) return; if (!(PC.manual && f.state === 'ready')) { const L = F.filter(x => x.thumb); return setVw({ items: L.map(x => ({ src: () => viewSrc(x), caption: x.title || x.name, status: x.state === 'bad' ? x.err : 'Selected' })), start: L.indexOf(f) }); }
    const L = F.filter(x => x.state === 'ready'), sel = L.filter(x => x.peSel), list = sel.length > 1 && sel.includes(f) ? sel : L; setEd({ list, index: list.indexOf(f) }); };
  const tile = (f, flat) => { const editable = PC.manual && f.state === 'ready', cn = catMode && f.cat && cats.length > 1 ? cname(f.cat) : '';
    return <PhotoCard key={f.id} f={{ ...f, state: f.state === 'bad' ? 'invalid' : f.state }} cfg={PC} flat={flat} locked={busy || !!enh} open={editable ? 'Edit' : 'View'} removable={live(f) && f.state !== 'sending' && !busy}
      progress={f.state === 'sending' ? 60 : null} caption={{ show: f.state === 'ready', value: f.title, onChange: v => { f.title = v; bump(); } }}
      note={f.state === 'bad' ? { text: f.err, bad: true } : f.state === 'reading' ? { text: 'Preparing…' } : f.state === 'sending' ? { text: 'Uploading…' } : cn ? { text: cn } : null}
      actions={f.state === 'bad' && f.retry && <button type="button" className="suw-link" onClick={() => { f.state = 'ready'; f.err = ''; f.retry = false; bump(); }}><Ico n="undo" s={13} />Retry</button>}
      onOpen={() => openItem(f)} onSelect={(_, v) => { f.peSel = v; bump(); }} onRemove={() => remove([f])} />; };
  const area = () => { const mine = F.filter(f => (f.cat || '') === curCat || f.state === 'bad'), k = check(curCat), art = r.kind === 'event' ? 'Photos' : 'Artwork';
    if (catMode && !cats.length) return null;
    if (A?.unavailable) return <div className="suw-drop done warn" role="status"><Ico n="info" s={28} /><b>Uploading is not available</b><small>{A.unavailable}</small></div>;
    if (catMode && k && k.max && k.used >= k.max && !selIn(curCat) && doneSlot) return doneSlot({ cat: curCat, catName: cname(curCat), n: k.max, inline: true });
    if (catMode && k && k.max && k.used >= k.max && !selIn(curCat)) return <div className="suw-drop done"><Ico n="check" s={28} /><b>You have reached the limit for this category</b><small>{k.used} of {k.max} uploaded</small></div>;
    if (!catMode && k && k.max && k.used >= k.max && !F.some(live)) return <div className="suw-drop done" role="status"><Ico n="check" s={28} /><b>Upload allowance completed</b><small>All {k.max} {noun(r, k.max)} in this allowance have been uploaded.</small></div>;
    if (single()) { const f = mine.find(live) || mine[0];
      return f ? <div className="suw-single"><button type="button" className="suw-single-im" disabled={!f.thumb} onClick={() => openItem(f)}>{f.thumb ? <><img src={f.card || f.thumb} alt="Your selected artwork" /><Badge f={f} /></> : <Ico n="image" s={30} />}</button>
          <PeToolbar files={f.state === 'ready' && enh ? [f] : []} cfg={PC} busy={enh} onCancel={() => { stopEnh.current = true; }} />
          <div className="suw-single-i">{tile(f, true)}{!busy && f.state !== 'sending' && <span className="suw-single-a">{picker('Replace', 'ghost sm', false)}</span>}</div></div>
        : <div className="suw-drop"><Ico n="cloud" s={36} /><b>Add your {r.kind === 'event' ? 'photograph' : 'artwork'}</b><span className="suw-drop-a">{picker('Choose ' + art, '', false)}</span><small>{UPLOAD.label} · optimised on your device · at least {UPLOAD.minPx} px</small></div>; }
    const ready = F.filter(f => f.state === 'ready');
    const lead = !busy && room(curCat) > 0 && <><label className="pe-add"><Ico n="plus" s={16} /><span>Add Photos</span><input type="file" accept={UPLOAD.accept} multiple hidden onChange={e => { add(e.target.files); e.target.value = ''; }} /></label>
      <label className="pe-add cam"><Ico n="camera" s={16} /><span>Take Photo</span><input type="file" accept="image/*" capture="environment" hidden onChange={e => { add(e.target.files); e.target.value = ''; }} /></label></>;
    return F.length ? <><PeToolbar files={ready} cfg={PC} busy={enh} lead={lead} onAll={() => enhance(ready)} onCancel={() => { stopEnh.current = true; }}
        onRestore={async () => { if (!confirmRestore(ready)) return; for (const f of ready) await restore(f); bump(); }} onSelect={v => { ready.forEach(f => { f.peSel = v; }); bump(); }} onRemove={() => remove(F.filter(f => f.peSel))} />
      <div className="suw-grid">{F.map(f => tile(f))}</div></>
      : <div className="suw-drop"><Ico n="cloud" s={36} /><b><span className="suw-dsk">Drag and drop your {noun(r, 2)} here</span><span className="suw-mob">Add your {noun(r, 2)}</span></b><span className="suw-drop-a">{picker('Choose ' + art)}</span><small>{UPLOAD.label} · optimised on your device before upload</small></div>; };
  const chips = () => { if (!catMode) return null;
    if (!cats.length) return <div className="suw-note imp"><Ico n="alert" s={15} /><div>No categories are open to this participant{w.age ? ` (age ${w.age})` : ''}.</div></div>;
    if (exclusive && cats.length === 1) { const k = check(cats[0].id); return <div className="suw-cat1"><Ico n="award" s={15} /><span>Category <b>{cats[0].name}</b></span>{k && <small>{k.used} of {k.max} submitted</small>}</div>; }
    return <div className="suw-cats" role="radiogroup" aria-label="Category">{cats.map(c => { const k = check(c.id), n = selIn(c.id), full = k && k.max && k.used >= k.max, on = curCat === c.id;
      return <button key={c.id} type="button" role="radio" aria-checked={on} className={'suw-chip' + (on ? ' on' : '') + (full ? ' full' : '')} disabled={busy} onClick={() => setCat(c.id)}>
        <b>{c.name}{c.required && <i className="req" title="Required">*</i>}</b><small>{full ? 'Limit reached' : k ? `${k.used + n} of ${k.max}${n ? ' incl. selected' : ''}` : ''}</small></button>; })}</div>; };

  /* ---------- right: summary ---------- */
  const totals = () => { if (catMode) { let max = 0, used = 0, sel = 0; cats.forEach(c => { const k = check(c.id); max += +(k?.max) || 0; used += k?.used || 0; sel += selIn(c.id); }); return { max, used, sel }; }
    const k = check(''); return { max: k && k.max ? k.max : 0, used: k?.used || 0, sel: selIn('') }; };
  const ring = (max, used, sel) => { const R0 = 30, C = 2 * Math.PI * R0, seg = (v, off, cls) => v > 0 ? <circle className={cls} r={R0} cx="40" cy="40" strokeDasharray={`${(v / max) * C} ${C}`} strokeDashoffset={-off / max * C} /> : null;
    const u = Math.min(used, max), s = Math.min(sel, max - u); return <svg className={'suw-ring' + (used + sel > max ? ' over' : '')} viewBox="0 0 80 80" aria-hidden="true"><circle className="bg" r={R0} cx="40" cy="40" />{seg(u, 0, 'u')}{seg(s, u, 's')}</svg>; };
  const unitName = A?.shared ? A.unit_name || 'your team' : null;   // shared unit (branch, region, department, Head Office) from the API
  const t = totals(), left = Math.max(0, t.max - t.used - t.sel), over = t.max && t.used + t.sel > t.max;
  /* large allowance card (portal): for the selected category in category mode, otherwise the whole allowance */
  const big = () => { if (!A && !Aerr) return <div className="suw-big sk" aria-busy="true">Checking your allowance…</div>;
    if (!A || A.unavailable) return null;
    const k = catMode ? check(curCat) : check(''), cn = catMode ? cname(curCat) : '', sel = selIn(catMode ? curCat : '');
    if (!k || !k.max) return <div className="suw-big"><p className="suw-big-none"><Ico n="check" s={15} />No upload limit{catMode ? ' for ' + cn : ''}</p></div>;
    const sc = A.scope, who = sc === 'branch' ? owner?.branch : sc === 'department' ? owner?.dept : sc === 'region' ? (owner?.region ? owner.region + ' Region' : '') : sc === 'headoffice' ? 'Head Office' : owner?.name || w.by;
    const title = { employee: 'Your photograph allowance', branch: 'Shared branch photograph allowance', department: 'Shared department photograph allowance', region: 'Shared region photograph allowance', headoffice: 'Shared Head Office photograph allowance' }[sc] || 'Your photograph allowance';
    const desc = sc === 'employee' ? 'This allowance is allocated individually to you.' : `This allowance is shared by all eligible employees in your ${({ branch: 'branch', department: 'department', region: 'region', headoffice: 'Head Office' })[sc] || 'team'}.`;
    const rem = Math.max(0, k.max - k.used), after = rem - sel;
    return <section className={'suw-big s-' + sc} aria-label={title}>
      <div className="suw-big-h"><span><small>{title}{cn ? ' · ' + cn : ''}</small>{who && <b>{who}</b>}</span><em>{desc}</em></div>
      <div className="suw-big-c"><span><b>{k.max}</b><small>Total allowed</small></span><span><b>{k.used}</b><small>Already uploaded</small></span><span className="rem"><b>{rem}</b><small>Remaining</small></span></div>
      <span className="suw-big-bar" aria-hidden="true"><i className="u" style={{ width: Math.min(100, k.used / k.max * 100) + '%' }} /><i className="s" style={{ width: Math.max(0, Math.min(100 - k.used / k.max * 100, sel / k.max * 100)) + '%' }} /></span>
      <p className={'suw-big-live' + (after < 0 ? ' over' : '')}>{sel ? <>Currently selected <b>{sel}</b> · Remaining after upload <b>{Math.max(0, after)}</b>{after < 0 ? ` — remove ${-after}` : ''}</> : rem ? 'Add photographs below.' : 'This allowance has been used.'}</p></section>; };
  const ini = String(w.by || '?').split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase();
  const who = summary ? <div className="suw-who2">{summary}</div> : <div className="suw-me"><i className="suw-av">{ini}</i><span><b>{w.by || 'Participant'}</b><small>{[w.branch, w.dept].filter(Boolean).join(' · ') || (isOpenComp(r) ? 'Participant' : '')}</small></span></div>;
  const readiness = () => { const P = problems();
    if (busy) return ['busy', 'Uploading…']; if (enh || F.some(f => f.state === 'reading')) return ['busy', 'Photograph processing in progress'];
    if (!open) return ['bad', 'Submission closed']; if (t.max && t.used >= t.max && !t.sel) return ['warn', 'Submission limit reached'];
    if (P.length) return ['warn', /limit|allowed|remove/i.test(P[0]) ? 'Submission limit reached' : 'Additional information required', P[0]];
    return ['ok', 'Ready to submit']; };
  const C = catMode ? r.categories.find(c => c.id === curCat) : null, notes = notesFor(r, 'upload').filter(n => n.type !== 'important' && n.type !== 'rule'), cnotes = C ? notesFor(r, 'upload', C.id) : [];
  const rules = (r.notes || []).filter(n => n.type === 'rule' && !(n.vis || []).includes('admin') && (n.text || '').trim());
  const all = [...cnotes, ...notes], n = F.filter(f => f.state === 'ready').length, [tone, label, detail] = readiness(), ok = tone === 'ok';
  const tot = F.filter(f => f.run).length, dn = F.filter(f => f.run && ['done', 'bad'].includes(f.state)).length;
  const imp = notesFor(r, 'upload').filter(x => x.type === 'important'), nLive = F.filter(live).length;

  const sumB = <section className="suw-sumB">
        {(all.length > 0 || (C && (C.required || +C.min > 1 || C.note || C.age_min != null))) && <div className="suw-instr"><h4><Ico n="info" s={15} />Submission instructions</h4>
          {C && (C.required || +C.min > 1 || C.note || C.age_min != null) && <ul className="suw-rules">{C.required && <li><Ico n="alert" s={13} />{C.name}: required category{+C.min > 1 ? ` · at least ${C.min}` : ''}</li>}{C.age_min != null && <li><Ico n="user" s={13} />Ages {C.age_min}–{C.age_max}</li>}{C.note && <li><Ico n="info" s={13} />{C.note}</li>}</ul>}
          {all.slice(0, 2).map((x, i) => <Note key={i} n={x} />)}{all.length > 2 && <details className="suw-more"><summary>{all.length - 2} more</summary>{all.slice(2).map((x, i) => <Note key={i} n={x} />)}</details>}</div>}
        {consents.length > 0 && <div className="suw-consent2"><h4>Consent</h4>{consents.map(([key, text]) => <label key={key} className="suw-chk"><input type="checkbox" checked={!!consent[key]} disabled={busy} onChange={e => setConsent({ ...consent, [key]: e.target.checked })} /><span>{text}</span></label>)}
          <details className="suw-terms"><summary>Terms &amp; privacy</summary>{rules.map((x, i) => <Note key={i} n={x} />)}<p>Your details are used only to manage this {r.kind === 'event' ? 'event' : 'competition'} and are never shown publicly. Entries are reviewed by the organisers before anything is published.</p></details></div>}
        <div className="suw-go2"><p key={shake} className={'suw-status t-' + tone + (shake ? ' shake' : '')} role="status"><Ico n={ok ? 'check' : tone === 'busy' ? 'clock' : 'info'} s={15} /><span><b>{label}</b>{detail && detail !== label && <small>{detail}</small>}</span></p>
          {busy && <><span className="suw-hbar up"><i className="s" style={{ width: Math.round(dn / Math.max(1, tot) * 100) + '%' }} /></span><small className="suw-upn">Uploading {Math.min(tot, dn + 1)} of {tot}…</small></>}
          <button type="button" className="suw-submit" aria-disabled={!ok || undefined} disabled={busy} onClick={send}><Ico n="upload" s={18} /><span>{submitLabel?.(n) || (n ? `Submit ${n} ${r.kind === 'event' ? (n === 1 ? 'Photo' : 'Photos') : (n === 1 ? 'Entry' : 'Entries')}` : 'Submit for Approval')}</span></button>
          {onPrev && !busy && <button type="button" className="suw-back" onClick={onPrev}><Ico n="back" s={15} />Back to participant details</button>}</div></section>;
  /* portal: allowance used (general mode) → the completed view instead of an empty uploader */
  if (allowanceTop && doneSlot && A && !A.unavailable && !catMode && !busy && !F.some(live)) { const k = check(''); if (k && k.max && k.used >= k.max) return doneSlot({ cat: '', n: k.max }); }
  return <div className={'suw-ws2' + (allowanceTop ? ' ws-portal' : '')}><section className="suw-ph" aria-label={r.kind === 'event' ? 'Photographs' : 'Entries'} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (!(catMode && !cats.length)) add(e.dataTransfer.files); }}>
      <div className="suw-ph-h"><h2>{r.kind === 'event' ? 'Your Photographs' : single() ? 'Your Entry' : 'Your Entries'}</h2>{nLive > 0 && <span className="suw-ph-n">{nLive} selected</span>}</div>
      {chips()}{allowanceTop && big()}{imp.map((x, i) => <Note key={i} n={x} />)}{overMsg && <p className="suw-over" role="alert"><Ico n="info" s={15} /><span>{overMsg}</span><button type="button" aria-label="Dismiss" onClick={() => setOver('')}>×</button></p>}{area()}{allowanceTop && sumB}</section>
    {allowanceTop ? <aside className="suw-sum sp-aside" aria-label="Submitted photographs">{sideSlot?.({ cat: catMode ? curCat : '', catName: catMode ? cname(curCat) : '', used: catMode ? check(curCat)?.used : A?.used })}</aside> :
    <aside className="suw-sum" aria-label="Submission summary">
      <section className="suw-sumA">{!allowanceTop && who}<div className="suw-allowc2" hidden={!!allowanceTop}><h3>{catMode && cats.length === 1 && exclusive ? cats[0].name : ALLOW_TITLE[A?.scope] || 'Your upload allowance'}</h3>{unitName && <p className="suw-shared"><b>{unitName}</b> · shared by every eligible employee. Checked again when you submit.</p>}
          {!A ? <p className="suw-nolim">Checking your allowance…</p> : t.max ? <><div className={'suw-allow2' + (over ? ' over' : t.used >= t.max ? ' full' : '')}>{ring(t.max, t.used, t.sel)}<div className="suw-allow2-n"><b>{left}</b><small>{over ? 'over the limit' : 'left after these'}</small></div>
              <dl className="suw-legend"><div><dt>Maximum</dt><dd>{t.max}</dd></div><div className="u"><dt><i />Already uploaded</dt><dd>{t.used}</dd></div><div className="a"><dt>Available before this upload</dt><dd>{Math.max(0, t.max - t.used)}</dd></div><div className="s"><dt><i />Selected</dt><dd>{t.sel}</dd></div><div className="l"><dt><i />Remaining after submission</dt><dd>{left}</dd></div></dl></div>
            <span className={'suw-hbar' + (over ? ' over' : '')} aria-hidden="true"><i className="u" style={{ width: Math.min(100, t.used / t.max * 100) + '%' }} /><i className="s" style={{ width: Math.max(0, Math.min(100 - t.used / t.max * 100, t.sel / t.max * 100)) + '%' }} /></span></>
            : <p className="suw-nolim"><Ico n="check" s={14} />No upload limit · {t.used} submitted{t.sel ? ` · ${t.sel} selected` : ''}</p>}</div>
        {catMode && (cats.length > 1 || (cats.length === 1 && !exclusive)) && <div className="suw-catl"><h4>Categories</h4>{cats.map((c, i) => { const k = check(c.id), sel = selIn(c.id), mx = +(k?.max) || 0, lf = Math.max(0, mx - (k?.used || 0) - sel);
          return <button key={c.id} type="button" className={`suw-catr h${i % 5}${curCat === c.id ? ' on' : ''}`} disabled={busy} onClick={() => setCat(c.id)}><span className="suw-catr-t"><b>{c.name}{c.required && <i className="req" title="Required">*</i>}</b><em>{sel} selected · {lf} left</em></span><span className="suw-catr-n">{(k?.used || 0) + sel}/{mx}</span>
            <span className="suw-hbar sm"><i className="u" style={{ width: (mx ? Math.min(100, (k?.used || 0) / mx * 100) : 0) + '%' }} /><i className="s" style={{ width: (mx ? Math.max(0, Math.min(100 - (k?.used || 0) / mx * 100, sel / mx * 100)) : 0) + '%' }} /></span></button>; })}</div>}</section>
      {sumB}</aside>}
    {ed && <PhotoEditor list={ed.list} index={ed.index} cfg={PC} onClose={() => { setEd(null); bump(); }} />}
    {vw && <Viewer items={vw.items} start={vw.start} onClose={() => setVw(null)} />}
  </div>;
}
