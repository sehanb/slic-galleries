import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { THEMES } from '../public/theme.js';
import { api } from '../services/api.js';
import Appearance from './Appearance.jsx';
import ConfigForm, { activeCats, ensure, ErrBox, validate } from './ConfigForm.jsx';
import { colours, judgingToApi, toRow } from './model.js';
import { LinkPanel, QrDialog, publicUrl } from './Qr.jsx';
import { CoverField } from './Workspace.jsx';
import { fmt, nowLocal, reloadRecords } from './store.js';
import { Empty, Ic, useUi } from './ui.jsx';

/* CreationWizard (static admin: admin-wizard.js) — one wizard for events, open and internal competitions
   (/admin/create/event | competition | open | internal). Three steps: 1 Details & participation · 2 Submissions & approvals
   (& judging) · 3 Appearance & finish. Steps 1–2 are sections of the shared ConfigForm (the Settings tab shows the same
   sections), step 3 the shared Appearance editor with a readiness checklist and a review drawer. Progress is kept in this
   browser (resume later). The record is created through POST /api/records/{kind} as DRAFT (mandatory submission dates). */
const STEPS = comp => [['Details & participation', 'details', ['general', 'part', 'sub']],
  [comp ? 'Submissions, approvals & judging' : 'Submissions & approvals', 'subs', ['notes', 'cats', 'team', ...(comp ? ['judging'] : [])]],
  ['Appearance & finish', 'look', []]];
const STEP_KEYS = { details: ['name', 'date', 'slug', 'branches', 'depts', 'regions', 'people', 'open', 'close'], subs: ['cats', 'notes', 'team', 'judging'] };
const KEY = kind => 'slic.admin.wizard.' + kind;
const LS = { get: k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* convenience only */ } },
  del: k => { try { localStorage.removeItem(k); } catch { /* convenience only */ } } };
const slugOf = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-');

function blank(kind, ctype, me) {
  const d = nowLocal().slice(0, 10);   // today in Sri Lanka (UTC+5:30), not the browser's UTC date
  const r = { kind, id: '', name: '', desc: '', categoryId: null, date: d, endDate: '', slug: '', cover: '', coverPath: '', year: +d.slice(0, 4),
    sub: { open: '', close: '' }, pub: 'Draft', items: [], isNew: true, notes: [],
    look: { mode: 'default', c: colours(THEMES.base), raw: null, eyebrow: '', hi: '', image: '', imageMobile: '', pos: 'center', fit: 'cover', showTitle: true, overlay: '#062E3D', overlayOp: 35 } };
  if (kind === 'competition') Object.assign(r, { ctype: ctype || 'internal', categories: [], awards: ['Winner'], winners: [], part: { who: '', judges: [], reviewers: me ? [me] : [], openAud: ctype === 'open' ? ['public'] : [] } });
  else r.part = { reviewers: me ? [me] : [] };
  return ensure(r);
}

export default function Wizard(props) {
  const params = useParams(), what = props.what || params.what;
  const kind = what === 'event' ? 'event' : 'competition', ctype = ['open', 'internal'].includes(what) ? what : '', comp = kind === 'competition';
  const { user, can } = useAuth(); const { toast } = useUi(); const navigate = useNavigate();
  const ST = STEPS(comp), LAST = ST.length - 1;
  const [saved] = useState(() => LS.get(KEY(kind)));
  const [r, setR] = useState(() => blank(kind, ctype, user.epf_no));
  const [step, setStep] = useState(0), [seen, setSeen] = useState(0), [err, setErr] = useState([]), [drawer, setDrawer] = useState(false), [busy, setBusy] = useState(false);
  const [resume, setResume] = useState(() => !!(saved?.r?.name || '').trim()), [auto, setAuto] = useState('Progress saves automatically in this browser'), [qr, setQr] = useState(null);
  const body = useRef(null), first = useRef(true);
  const back = comp ? `/admin/competitions${ctype ? '?f=' + ctype : ''}` : '/admin/events';
  const typeName = comp ? (r.ctype === 'open' ? 'Open Competition' : 'Internal Competition') : 'Event';

  // autosave in this browser (a per-viewer convenience; nothing is created until "Create" or "Save draft")
  useEffect(() => { if (first.current) { first.current = false; return; } setAuto('Unsaved changes…');
    const t = setTimeout(() => { LS.set(KEY(kind), { r, step, seen, v: 3, at: new Date().toISOString() }); setAuto('Progress saved in this browser'); }, 600); return () => clearTimeout(t); }, [r, step]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const b = e => { if (!first.current && r.name) { e.preventDefault(); e.returnValue = ''; } }; addEventListener('beforeunload', b); return () => removeEventListener('beforeunload', b); }, [r.name]);

  if (!can('create')) return <Empty>Your role does not include creating {comp ? 'competitions' : 'events'}. Please ask a System Administrator.</Empty>;

  const lookErrs = () => r.look.mode === 'image' && !r.look.image ? [['look', 'Upload a header image, or choose a standard theme.']] : [];
  const errs = keys => [...validate(r, true), ...lookErrs()].filter(([k]) => !keys || keys.includes(k));
  const stepOf = k => { const i = ST.findIndex(([, id]) => (STEP_KEYS[id] || []).includes(k)); return i < 0 ? LAST : i; };
  const top = () => { body.current?.scrollTo?.(0, 0); scrollTo(0, 0); };
  const go = n => { const id = ST[step][1];
    if (n > step && STEP_KEYS[id]) { const e = errs(STEP_KEYS[id]); setErr(e); if (e.length) { top(); return; } }
    const s = Math.max(0, Math.min(LAST, n)); setErr([]); setStep(s); setSeen(v => Math.max(v, s)); setDrawer(false); top(); };

  const finish = async asDraft => { if (busy) return;
    const x = { ...r, slug: r.slug || slugOf(r.name) };
    if (!(x.name || '').trim()) { setStep(0); setErr([['name', 'Please enter a name before saving.']]); top(); return; }
    const e = asDraft ? errs(['slug', 'open', 'close']) : errs();
    if (e.length) { const s = stepOf(e[0][0]); setStep(s); setErr(e.filter(([k]) => stepOf(k) === s)); top(); return; }
    setBusy(true);
    try {
      const path = kind === 'event' ? 'event' : x.ctype;
      const row = toRow(x); delete row.publish_status;
      const made = await api.post(`/api/records/${path}`, { row: { ...row, slug: x.slug } });
      const id = made.event_id || made.competition_id;
      if (comp && x.judging) await api.put(`/api/judging/${encodeURIComponent(id)}/config`, { judging: judgingToApi(x.judging, x.awards), expect_updated_at: made.updated_at });
      LS.del(KEY(kind)); first.current = true; reloadRecords();
      toast(asDraft ? 'Draft saved. Resume it from the list at any time.' : `${comp ? 'Competition' : 'Event'} created. The public gallery stays in Draft until you publish it.`);
      if (asDraft) navigate(`/admin/${comp ? 'competitions' : 'events'}/${encodeURIComponent(id)}?tab=settings`);
      else setQr({ ...x, id, slug: made.slug });
    } catch (ex) { toast(ex.message, 'bad'); if (/address/i.test(ex.message)) { setStep(0); setErr([['slug', ex.message]]); } }
    finally { setBusy(false); } };

  /* readiness checklist under the live preview: Completed / Requires attention / Not applicable */
  const E = errs(), P = r.part;
  const rows = [['Details completed', ['name', 'date', 'slug'], 0], ['Participation configured', ['branches', 'depts', 'regions'], 0],
    ['Submission period set', ['open', 'close'], 0], ['Upload limits configured', ['cats'], 1], ...(r.notes.length ? [['Instructions written', ['notes'], 1]] : []),
    ['Approval team assigned', ['team'], 1, P.reviewers.length ? `${P.reviewers.length} reviewer${P.reviewers.length > 1 ? 's' : ''}` : 'Any reviewer can decide'],
    comp ? ['Judging configured', ['judging'], 1] : ['Judging', null, 1, 'Not applicable to events'], ['Appearance selected', ['look'], 2]];
  const ready = <section className={'a-ready' + (E.length ? ' bad' : '')}><header><b>{E.length ? `${E.length} item${E.length > 1 ? 's' : ''} need${E.length > 1 ? '' : 's'} attention` : 'Ready to create'}</b>
      <button type="button" className="a-btn ghost sm" onClick={() => setDrawer(true)}><Ic n="list" s={14} />Review configuration</button></header>
    <ul className="a-ready-l">{rows.map(([n, ks, s, note]) => { const e = ks ? E.filter(([k]) => ks.includes(k)) : [], st = !ks ? 'na' : e.length ? 'bad' : 'ok';
      return <li key={n} className={st}>{st === 'ok' ? <Ic n="check" s={13} /> : st === 'bad' ? <Ic n="alert" s={13} /> : <i>–</i>}<span>{n}{e.length ? <small>{e[0][1]}</small> : note ? <small>{note}</small> : null}</span>
        {st === 'bad' && <button type="button" className="a-link" onClick={() => go(s)}>Fix</button>}</li>; })}</ul>
    <small className="a-note">Created in <b>Draft</b> — nothing is public until you publish it.</small></section>;

  const C = activeCats(r), U = r.uploads;
  const who = comp && r.ctype === 'open' ? (P.openAud || []).join(', ') : ({ all: 'All employees', branches: 'All branches', regions: `${P.regions?.length || 0} regions`, selbranches: `${P.branchList?.length || 0} branches`, depts: `${P.deptList?.length || 0} departments`, ho: 'Head Office', people: `${P.people?.length || 0} selected employees`, bms: `${P.people?.length || 0} branch managers`, rms: `${P.people?.length || 0} regional managers`, brms: `${P.people?.length || 0} branch & regional managers` })[P.aud];
  const box = (n, i, list) => <section className="a-rvw" key={n}><header><b>{n}</b><button type="button" className="a-link" onClick={() => go(i)}><Ic n="edit" s={13} />Edit</button></header>
    <dl>{list.filter(Boolean).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>;
  const summary = drawer && <><div className="a-drw-bg" onClick={() => setDrawer(false)} /><aside className="a-drw" role="dialog" aria-modal="true" aria-label="Configuration summary">
    <header><b>Configuration summary</b><button type="button" className="a-ibtn" aria-label="Close" autoFocus onClick={() => setDrawer(false)}><Ic n="x" s={16} /></button></header><div className="a-drw-b">
      {box('Details & participation', 0, [['Name', <b>{r.name || '—'}</b>], ['Dates', fmt(r.date) + (r.endDate ? ' – ' + fmt(r.endDate) : '')], ['Website', <code>{publicUrl({ ...r, slug: r.slug || slugOf(r.name) })}</code>], ['Participants', who || '—'],
        ['Submission period', r.sub.open && r.sub.close ? `${fmt(r.sub.open)} ${r.sub.open.slice(11)} – ${fmt(r.sub.close)} ${r.sub.close.slice(11)}` : '—']])}
      {box('Submissions', 1, [['Uploads', U.mode === 'category' ? `${C.length} categories` : `General upload${P.max ? ` · up to ${P.max}` : ' · no limit'}`], ['Instructions', r.notes.length || 'None']])}
      {box(comp ? 'Approvals & judging' : 'Approvals', 1, [['Reviewers', P.reviewers.length || 'Any reviewer'], ['Rule', ({ any: 'Any assigned reviewer', all: 'All assigned reviewers', min: `${P.approval?.min} approvals` })[P.approval?.mode]],
        comp && ['Judging', r.judging?.method === 'direct' ? 'Direct winner selection' : `${r.judging?.method} · ${r.judging?.rounds || 1} round${r.judging?.rounds > 1 ? 's' : ''}`]])}
      {box('Appearance', 2, [['Style', r.look.mode === 'image' ? 'Custom header image' : r.look.mode === 'default' ? 'Standard SLIC General' : 'Custom colours'], ['Highlighted', r.look.hi || 'None']])}</div></aside></>;

  const [, id, only] = ST[step];
  return <div className="a-wiz a-wiz2" onKeyDown={e => { if (e.key === 'Escape' && drawer) setDrawer(false); }}>
    <div className="a-wiz-head"><Link className="a-iback" to={back} aria-label="Cancel and go back"><Ic n="back" s={18} /></Link>
      <div><h1>Create {typeName}</h1><p className="a-note">Step {step + 1} of {ST.length} · {ST[step][0]}</p></div>
      <ol className="a-steps s3">{ST.map(([n], i) => <li key={n} className={i === step ? 'on' : i <= seen ? 'done' : ''}><button type="button" disabled={i > seen} aria-current={i === step ? 'step' : 'false'} onClick={() => go(i)}>
        <i>{i < step || (i <= seen && i !== step) ? <Ic n="check" s={13} /> : i + 1}</i><span>{n}</span></button></li>)}</ol></div>
    {resume && <div className="a-wiz-resume"><div className="a-warn sm"><Ic n="clock" s={16} /><div>You have an unfinished {comp ? 'competition' : 'event'}, <b>{saved.r.name}</b>, saved {new Date(saved.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.{' '}
      <button className="a-link" onClick={() => { setR(ensure(saved.r)); setStep(Math.min(LAST, saved.step || 0)); setSeen(Math.min(LAST, Math.max(saved.seen || 0, saved.step || 0))); setResume(false); }}>Resume</button> ·{' '}
      <button className="a-link" onClick={() => { LS.del(KEY(kind)); setResume(false); }}>Start again</button></div></div></div>}
    <div className="a-wiz-body" ref={body} tabIndex={-1}>
      <ErrBox err={err} />
      {id === 'look' ? <Appearance r={r} set={setR} extra={ready} /> : <div className={'wz-' + id}><ConfigForm r={r} set={setR} only={only} errs={err} extra={{ link: <LinkPanel r={r} draft />, cover: <CoverField r={r} set={setR} /> }} /></div>}
    </div>
    <div className="a-wiz-bar"><Link className="a-btn ghost" to={back}>Cancel</Link><span className="a-wiz-auto" aria-live="polite">{auto}</span>
      {step > 0 && <button className="a-btn ghost" onClick={() => go(step - 1)}><Ic n="back" s={16} />Previous</button>}
      <button className="a-btn ghost" disabled={busy} onClick={() => finish(true)}>Save draft</button>
      {step === LAST ? <button className="a-btn" disabled={busy} onClick={() => finish(false)}><Ic n="check" s={16} />Create {comp ? 'Competition' : 'Event'}</button>
        : <button className="a-btn" onClick={() => go(step + 1)}>Continue <Ic n="next" s={16} /></button>}</div>
    {summary}
    {qr && <QrDialog r={qr} created onClose={() => navigate(`/admin/${comp ? 'competitions' : 'events'}/${encodeURIComponent(qr.id)}?tab=overview`)} />}
  </div>;
}

