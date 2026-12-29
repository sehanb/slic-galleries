import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Collage } from '../components/Collage.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { loadCompetitions, loadEvents, resolveSlide } from '../public/data.js';
import { api } from '../services/api.js';
import { hiStyle } from '../utils/format.js';
import { loadRecord } from './model.js';
import { useRecords } from './store.js';
import { Head, Ic, Pill, useUi } from './ui.jsx';
import slicCss from '../../../css/slic.css?url';
import compCss from '../../../css/competitions.css?url';
import mBaseCss from '../../../css/mobile/mobile-base.css?url';
import mPagesCss from '../../../css/mobile/mobile-pages.css?url';

/* Website Content — the three public pages with a slider (Home, Open Competitions, Internal Competitions; one
   GALLERY_WEBSITE_CONTENT row each), as one fit-to-screen workspace:
     section tabs · left: slides (drag to order, switch, ⋯ menu, Add slide picker) · right: live preview (the public band +
     collage markup and the shared <Collage>, scaled to fit) and, in manual mode, the selected slide's photographs ·
     bottom bar: status, Save draft, Publish changes. Slider settings open in a drawer (a tab on phones).
   The live preview is resolved by the API exactly as the public page would show the draft (POST …/{page}/preview); the
   selected slide is resolved even while switched off so it can be previewed. Photographs are references
   ({ source_type, source_id, file_name }) — never copies; only approved photographs / winners can be picked. Publish saves the
   changed rows (PUT /api/website-content/{page}); "Save draft" keeps the unpublished rows in this browser only. */
const PAGES = [['HOME', 'Home Page', 'wc-home', '/', 'homepage'], ['OPEN_COMPETITIONS', 'Open Competitions', 'wc-open', '/open-competitions', 'user'],
  ['INTERNAL_COMPETITIONS', 'Internal Competitions', 'wc-int', '/internal-competitions', 'award']];
const SRC_LABEL = { EVENT: 'Event', OPEN_COMPETITION: 'Open competition', INTERNAL_COMPETITION: 'Internal competition' };
const PAGE_SOURCES = { HOME: ['EVENT', 'OPEN_COMPETITION', 'INTERNAL_COMPETITION'], OPEN_COMPETITIONS: ['OPEN_COMPETITION'], INTERNAL_COMPETITIONS: ['INTERNAL_COMPETITION'] };
const DRAFT = 'slic.admin.websiteDraft', BATCH = 40;
const LS = { get: k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  del: k => { try { localStorage.removeItem(k); } catch { /* convenience only */ } } };
const clone = o => JSON.parse(JSON.stringify(o));
const srcType = r => r.kind === 'event' ? 'EVENT' : r.ctype === 'open' ? 'OPEN_COMPETITION' : 'INTERNAL_COMPETITION';
const EDIT = ['slider_enabled', 'slider_settings_json', 'slider_images_json', 'featured_content_json'];
const pick = r => Object.fromEntries(EDIT.map(k => [k, r[k]]));
const same = (p, s) => p.source_type === 'CUSTOM' ? p.slide_id === s.slide_id : p.source_type === s.source_type && p.source_id === s.source_id;
const CANVAS = { desktop: [1280, 720], mobile: [390, 844] };

export default function Website() {
  const { can } = useAuth(); const { toast, confirm } = useUi(); const [recs] = useRecords();
  const [pub, setPub] = useState(null), [rows, setRows0] = useState(null), [tab, setTab] = useState('HOME'), [device, setDevice] = useState(() => matchMedia('(max-width:760px)').matches ? 'mobile' : 'desktop');
  const [slide, setSlide] = useState({}), [pv, setPv] = useState(0), [P, setP] = useState(null), [pickFor, setPickFor] = useState(null), [busy, setBusy] = useState('');
  const [pubData, setPubData] = useState(null), [drawer, setDrawer] = useState(false), [adding, setAdding] = useState(false), [editing, setEditing] = useState(null);
  const [full, setFull] = useState(false), [mt, setMt] = useState('slides'), [saved, setSaved] = useState(() => JSON.stringify(LS.get(DRAFT)));
  const edit = can('homepage'), dragSlide = useRef(null), dragPhoto = useRef(null);
  const load = () => api.get('/api/website-content').then(list => { const m = Object.fromEntries(list.map(r => [r.page_key, r])); setPub(m);
    const d = LS.get(DRAFT); setRows0(d && PAGES.every(([k]) => d[k]) ? Object.fromEntries(PAGES.map(([k]) => [k, { ...m[k], ...pick(d[k]) }])) : clone(m)); }, e => toast(e.message, 'bad'));
  useEffect(() => { load(); Promise.all([loadEvents(), loadCompetitions()]).then(setPubData, () => setPubData([[], []])); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const r = rows?.[tab];
  const list0 = (r?.featured_content_json?.slides) || [];
  const cur = list0.find(x => x.slide_id === slide[tab]) || list0[0];
  // live preview: the API resolves the draft with the public rules (debounced); the selected slide is included even when off
  useEffect(() => { if (!r) return; let on = true;
    const row = pick(r); if (cur && cur.enabled === false) row.featured_content_json = { ...row.featured_content_json, slides: row.featured_content_json.slides.map(x => x.slide_id === cur.slide_id ? { ...x, enabled: true } : x) };
    const t = setTimeout(() => api.post(`/api/website-content/${tab}/preview`, { row }).then(x => on && setP({ tab, forSlide: cur?.slide_id ?? null, ...x }), () => {}), 250);
    return () => { on = false; clearTimeout(t); }; }, [r, tab, cur?.slide_id, cur?.enabled]);   // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = !!rows && !!pub && PAGES.some(([k]) => JSON.stringify(pick(rows[k])) !== JSON.stringify(pick(pub[k])));
  useEffect(() => { if (!dirty) return; const w = e => { e.preventDefault(); e.returnValue = ''; }; addEventListener('beforeunload', w); return () => removeEventListener('beforeunload', w); }, [dirty]);

  if (!rows || !pub) return <Head title="Website Content" icon="homepage" />;
  const set = fn => setRows0(R => { const n = clone(R); fn(n[tab]); n[tab].slider_settings_json ||= {}; return n; });
  const S = r.slider_settings_json || {}, list = list0;
  const tabDirty = k => JSON.stringify(pick(rows[k])) !== JSON.stringify(pick(pub[k]));
  const draftNow = JSON.stringify(Object.fromEntries(PAGES.map(([k]) => [k, pick(rows[k])])));
  const report = P?.tab === tab ? P.report || {} : {}, refs = P?.tab === tab ? P.refs || [] : [];
  const sum = (recs || []).filter(x => !x.archived);
  const recOf = (type, id) => sum.find(x => srcType(x) === type && x.id === id);
  const titleOf = x => x.label || recOf(x.source_type, x.source_id)?.name || x.source_id;
  const [, , cls, href] = PAGES.find(x => x[0] === tab), manual = S.mode !== 'AUTO';
  const live = pubData && P?.tab === tab ? (P.slides || []).map(s => { const v = resolveSlide(s, pubData[0], pubData[1]); return v && { ...v, sid: s.slide?.slide_id ?? s.slide_id }; }).filter(Boolean) : [];
  const idxOf = x => { const k = live.findIndex(s => s.sid && s.sid === x.slide_id); return k >= 0 ? k : live.findIndex(s => s.key === x.source_id || s.rec?.id === x.source_id); };
  const curIdx = cur ? idxOf(cur) : -1;
  if (P?.tab === tab && curIdx >= 0 && P.forSlide !== undefined && P.forSlide === cur.slide_id && P.synced !== true) { P.synced = true; if (pv !== curIdx) setTimeout(() => setPv(curIdx)); }
  const shown = live[Math.min(pv, Math.max(0, live.length - 1))];

  const setOpt = (o, k, v) => { if (v === '' || v == null || (v === false && k !== 'slider_enabled')) delete o[k]; else o[k] = v; };
  const setSet = (k, v) => set(R => { R.slider_settings_json = { ...(R.slider_settings_json || {}) }; if (v === undefined) delete R.slider_settings_json[k]; else R.slider_settings_json[k] = v; });
  const setSl = (i, k, v) => set(R => { const x = R.featured_content_json.slides[i]; if (k === 'enabled') { if (v) delete x.enabled; else x.enabled = false; } else setOpt(x, k, v); });
  const moveSlide = (i, j) => { if (j < 0 || j >= list.length || i === j) return; set(R => { const L = R.featured_content_json.slides, [y] = L.splice(i, 1); L.splice(j, 0, y); }); };
  const picked = cur ? (r.slider_images_json || []).map((x, idx) => ({ x, idx })).filter(({ x }) => same(x, cur)) : [];
  const movePhoto = (idx, dir) => set(R => { const L = R.slider_images_json, mine = L.map((p, i) => i).filter(i => same(L[i], cur)), k = mine.indexOf(idx), j = mine[k + dir]; if (j == null) return; [L[idx], L[j]] = [L[j], L[idx]]; });
  const sources = PAGE_SOURCES[tab].flatMap(t => sum.filter(x => x.pub === 'Published' && srcType(x) === t).map(x => ({ type: t, id: x.id, title: x.name, cover: x.cover, date: x.date })));
  const addable = sources.filter(o => !list.some(x => x.source_type === o.type && x.source_id === o.id) && (tab !== 'HOME' || o.type === 'EVENT' || S.include_competitions !== false));
  const nShow = k => (rows[k].featured_content_json?.slides || []).filter(x => x.enabled !== false).length;
  const select = x => { setSlide({ ...slide, [tab]: x.slide_id }); const k = idxOf(x); if (k >= 0) setPv(k); };

  const switchTab = async k => { if (k === tab) return;
    if (tabDirty(tab) && !(await confirm('Unsaved changes', <p>{PAGES.find(x => x[0] === tab)[1]} has changes that are not published. They are kept while you switch — save a draft or publish when ready.</p>, 'Switch section'))) return;
    setTab(k); setPv(0); };
  const publish = async () => {
    const bad = list.filter(x => x.enabled !== false && report[x.slide_id]?.error && !/^Starts|^Ended|^Disabled/.test(report[x.slide_id].error));
    if (bad.length) { await confirm('Can’t publish yet', <><p>Fix or switch off these slides first:</p><ul>{bad.map(x => <li key={x.slide_id}>{titleOf(x)}: {report[x.slide_id].error}</li>)}</ul></>, 'Close'); return; }
    if (!(await confirm('Publish website content?', <ul>{PAGES.map(([k, l]) => <li key={k}>{l}: {rows[k].slider_enabled === false ? 'slider off' : `${(rows[k].featured_content_json?.slides || []).length} slide(s)`}</li>)}</ul>, 'Publish changes'))) return;
    setBusy('pub');
    try { const dropped = [];
      for (const [k] of PAGES) if (tabDirty(k)) { const x = await api.put(`/api/website-content/${k}`, { row: pick(rows[k]), expect_updated_at: pub[k].updated_at }); dropped.push(...(x.dropped || [])); }
      LS.del(DRAFT); setSaved('null'); await load(); toast('Website content published.' + (dropped.length ? ` ${dropped.length} photograph reference(s) were no longer approved and were removed.` : ''));
    } catch (e) { toast(e.message, 'bad'); } finally { setBusy(''); } };
  const saveDraft = () => { setBusy('draft'); LS.set(DRAFT, JSON.parse(draftNow)); setSaved(draftNow); setTimeout(() => setBusy(''), 300); toast('Draft saved in this browser. Publish when ready.'); };
  const upload = async files => { if (!cur || !files.length) return; let ok = 0, fail = ''; setBusy('upl');
    for (const f of files) { if (f.size > 15 * 1024 * 1024) { fail = `${f.name} is larger than 15 MB.`; continue; }
      const fd = new FormData(); fd.append('file', f, f.name);
      try { const j = await api.upload(`/api/website-content/${tab}/images`, fd); set(R => { (R.slider_images_json ||= []).push({ source_type: 'CUSTOM', slide_id: cur.slide_id, file_name: j.file_name }); }); ok++; }
      catch (e) { fail = e.message; } }
    setBusy(''); toast(ok ? `${ok} image${ok === 1 ? '' : 's'} uploaded${fail ? ' · ' + fail : ''}. Publish to show ${ok === 1 ? 'it' : 'them'}.` : fail, ok ? 'ok' : 'bad'); };
  const removeSlide = async i => { if (!(await confirm('Remove this slide?', 'The event or competition itself is not changed. Photographs chosen for this slide are removed from the slider.', 'Remove', 'danger'))) return;
    set(R => { const [y] = R.featured_content_json.slides.splice(i, 1); R.slider_images_json = (R.slider_images_json || []).filter(p => !same(p, y)); }); };

  /* ---------- left: slides ---------- */
  const slideItem = (x, i) => { const rr = report[x.slide_id], on = cur === x, rec = recOf(x.source_type, x.source_id), n = picked.length && on ? picked.length : rr?.show;
    return <li key={x.slide_id} className={'wc-sl' + (x.enabled === false ? ' off' : '') + (on ? ' sel' : '')} draggable={edit}
      onDragStart={e => { dragSlide.current = i; e.dataTransfer.effectAllowed = 'move'; e.currentTarget.classList.add('drag'); }} onDragEnd={e => e.currentTarget.classList.remove('drag')}
      onDragOver={e => { if (dragSlide.current != null) { e.preventDefault(); e.currentTarget.classList.add('over'); } }} onDragLeave={e => e.currentTarget.classList.remove('over')}
      onDrop={e => { e.preventDefault(); e.currentTarget.classList.remove('over'); const f = dragSlide.current; dragSlide.current = null; if (f != null) moveSlide(f, i); }}>
      {edit && <span className="wc-grip" aria-hidden="true" title="Drag to reorder"><Ic n="drag" s={16} /></span>}
      <button type="button" className="wc-sl-main" aria-current={on || undefined} onClick={() => select(x)}
        onKeyDown={e => { if (edit && e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); moveSlide(i, i + (e.key === 'ArrowUp' ? -1 : 1)); } }}
        title={edit ? 'Alt + ↑ / ↓ to reorder' : undefined}>
        <span className="wc-sl-th">{rec?.cover ? <img src={rec.cover} alt="" loading="lazy" /> : <Ic n="image" s={16} />}</span>
        <span className="wc-sl-t"><b>{titleOf(x)}</b><small className={rr?.error && x.enabled !== false ? 'bad' : ''}>{x.enabled === false ? 'Hidden' : !rr ? '…' : rr.error || `${n ?? 0} photo${n === 1 ? '' : 's'}`} · {SRC_LABEL[x.source_type]}</small></span></button>
      {edit && <label className="wc-sw" title={x.enabled === false ? 'Hidden on the website' : 'Shown on the website'}><input type="checkbox" checked={x.enabled !== false} onChange={e => setSl(i, 'enabled', e.target.checked)} aria-label={'Show ' + titleOf(x)} /><i /></label>}
      {edit && <Menu label={'Actions for ' + titleOf(x)} items={[['edit', 'Edit slide details', () => setEditing(i)], ['up', 'Move up', () => moveSlide(i, i - 1), !i], ['down', 'Move down', () => moveSlide(i, i + 1), i === list.length - 1], ['trash', 'Remove slide', () => removeSlide(i), false, true]]} />}
    </li>; };
  const slidesPanel = <section className="wc-panel wc-left" aria-label="Slides">
    <header className="wc-ph"><h2>Slides</h2><em className="wc-cnt">{list.filter(x => x.enabled !== false).length} active · {list.length}</em>
      <button type="button" className="a-btn ghost sm wc-setbtn" onClick={() => setDrawer(true)}><Ic n="settings" s={15} /><span>Slider settings</span></button></header>
    {r.slider_enabled === false && <p className="wc-off"><Ic n="info" s={14} />The slider is switched off for this page.</p>}
    <ol className="wc-sls">{list.length ? list.map(slideItem) : <li className="wc-none">No slides yet. Add a published {tab === 'HOME' ? 'event or competition' : 'competition'}.</li>}</ol>
    {edit && <button type="button" className="a-btn wc-addsl" disabled={!addable.length} title={addable.length ? undefined : 'Every published item is already a slide'} onClick={() => setAdding(true)}><Ic n="plus" s={16} />Add slide</button>}
  </section>;

  /* ---------- right: preview + photographs ---------- */
  const preview = <section className="wc-panel wc-pv" aria-label="Live preview">
    <header className="wc-ph"><h2>Live preview</h2>
      {shown && live.length > 0 && <span className="wc-pos"><button type="button" className="wc-ib" aria-label="Previous slide" disabled={live.length < 2} onClick={() => setPv((pv - 1 + live.length) % live.length)}><Ic n="back" s={15} /></button>
        <span>{Math.min(pv, live.length - 1) + 1} / {live.length}</span><button type="button" className="wc-ib" aria-label="Next slide" disabled={live.length < 2} onClick={() => setPv((pv + 1) % live.length)}><Ic n="next" s={15} /></button></span>}
      <span className="wc-dev" role="radiogroup" aria-label="Preview size">{[['desktop', 'Desktop preview', 'desktop'], ['mobile', 'Mobile preview', 'mobile']].map(([v, l, i]) =>
        <button key={v} type="button" role="radio" aria-checked={device === v} aria-label={l} title={l} className={device === v ? 'on' : ''} onClick={() => setDevice(v)}><Ic n={i} s={16} /></button>)}</span>
      <button type="button" className="wc-ib" aria-label="Full-screen preview" title="Full-screen preview" onClick={() => setFull(true)}><Ic n="full" s={16} /></button>
      <a className="wc-ib" href={href} target="_blank" rel="noopener" aria-label="Open the published page" title="Open the published page"><Ic n="external" s={16} /></a></header>
    <Stage device={device} slide={shown} off={r.slider_enabled === false && tab !== 'HOME'} loading={!P} hiddenSlide={cur?.enabled === false && shown && idxOf(cur) === pv} />
  </section>;
  const photos = <section className="wc-panel wc-photos" aria-label="Slide photographs">
    <header className="wc-ph"><h2>{cur ? titleOf(cur) : 'Photographs'}</h2>{manual && cur && <em className="wc-cnt">{picked.length} chosen</em>}
      {edit && manual && cur && <span className="wc-pact"><button type="button" className="a-btn ghost sm" onClick={() => setPickFor(cur)}><Ic n="plus" s={15} /><span>Add photographs</span></button>
        <label className={'a-btn ghost sm' + (busy === 'upl' ? ' busy' : '')}><Ic n="upload" s={15} /><span>{busy === 'upl' ? 'Uploading…' : 'Upload custom images'}</span><input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden disabled={busy === 'upl'} onChange={e => { upload([...e.target.files]); e.target.value = ''; }} /></label></span>}</header>
    {!cur ? <p className="wc-none">Add a slide first.</p> : !manual ? <p className="wc-none"><Ic n="info" s={14} />Automatic selection — each slide picks its own photographs from the sources in Slider settings.</p>
      : !picked.length ? <p className="wc-none">None chosen — this slide uses the automatic choice. Add photographs to choose them yourself.</p>
      : <ul className="wc-ths" aria-label="Chosen photographs (order fills the collage, largest first)">{picked.map(({ x, idx }, k) =>
        <li key={idx + x.file_name} draggable={edit} tabIndex={edit ? 0 : -1} aria-label={`Photograph ${k + 1} of ${picked.length}${edit ? '. Arrow left or right to move, Delete to remove.' : ''}`}
          onKeyDown={e => { if (!edit) return; if (e.key === 'ArrowLeft') movePhoto(idx, -1); if (e.key === 'ArrowRight') movePhoto(idx, 1); if (e.key === 'Delete' || e.key === 'Backspace') set(R => { R.slider_images_json.splice(idx, 1); }); }}
          onDragStart={e => { dragPhoto.current = idx; e.dataTransfer.effectAllowed = 'move'; e.currentTarget.classList.add('drag'); }} onDragEnd={e => e.currentTarget.classList.remove('drag')}
          onDragOver={e => { if (dragPhoto.current != null) { e.preventDefault(); e.currentTarget.classList.add('over'); } }} onDragLeave={e => e.currentTarget.classList.remove('over')}
          onDrop={e => { e.preventDefault(); e.currentTarget.classList.remove('over'); const from = dragPhoto.current; dragPhoto.current = null; if (from == null || from === idx) return; set(R => { const L = R.slider_images_json, [y] = L.splice(from, 1); L.splice(idx, 0, y); }); }}>
          {refs[idx]?.thumb ? <img src={refs[idx].thumb} alt="" loading="lazy" draggable="false" /> : <small className="wc-na">Not available</small>}
          <i className="wc-no">{k + 1}</i>{x.selected_as === 'WINNER' ? <i className="wc-tag">Winner</i> : x.source_type === 'CUSTOM' ? <i className="wc-tag c">Promo</i> : null}
          {edit && <span className="wc-tha"><button type="button" aria-label="Move earlier" disabled={!k} onClick={() => movePhoto(idx, -1)}><Ic n="back" s={13} /></button>
            <button type="button" className="x" aria-label="Remove photograph" onClick={() => set(R => { R.slider_images_json.splice(idx, 1); })}><Ic n="x" s={13} /></button>
            <button type="button" aria-label="Move later" disabled={k === picked.length - 1} onClick={() => movePhoto(idx, 1)}><Ic n="next" s={13} /></button></span>}
        </li>)}</ul>}
  </section>;

  const settings = <SliderSettings tab={tab} r={r} S={S} edit={edit} set={set} setSet={setSet} />;
  const status = dirty ? (saved === draftNow ? ['Draft saved', 'info', 'check'] : ['Unsaved changes', 'warn', 'alert']) : ['Published', 'ok', 'check'];
  return <>
    <Head title="Website Content" icon="homepage" actions={<Pill s={dirty ? 'Unpublished changes' : 'Published'} tone={dirty ? 'warn' : 'ok'} />} />
    <div className={'wc2 ' + cls + ' mt-' + mt}>
      <div className="wc-tabs2" role="tablist" aria-label="Public page">{PAGES.map(([k, l, c, , i]) => { const n = nShow(k);
        return <button key={k} type="button" role="tab" className={c + (k === tab ? ' on' : '')} aria-selected={k === tab} onClick={() => switchTab(k)}>
          <span className="wc-ti"><Ic n={i} s={16} /></span><b>{l}</b><em>{rows[k].slider_enabled === false ? 'Off' : n}</em>{tabDirty(k) && <i className="wc-dot" title="Unpublished changes" />}</button>; })}</div>
      <div className="wc-mt" role="tablist" aria-label="Workspace">{[['slides', 'Slides', 'list'], ['preview', 'Preview', 'eye'], ['settings', 'Settings', 'settings']].map(([k, l, i]) =>
        <button key={k} type="button" role="tab" aria-selected={mt === k} className={mt === k ? 'on' : ''} onClick={() => setMt(k)}><Ic n={i} s={16} />{l}</button>)}</div>
      <div className="wc-ws">{slidesPanel}<div className="wc-right">{preview}{photos}</div><div className="wc-msettings">{settings}</div></div>
      {edit ? <div className="wc-bar" role="region" aria-label="Save and publish">
          <span className={'wc-st ' + status[1]}><Ic n={status[2]} s={15} />{status[0]}</span>
          {dirty && <button type="button" className="a-link wc-discard" onClick={async () => { if (await confirm('Discard all changes?', 'The published website content is restored in this editor.', 'Discard', 'danger')) { LS.del(DRAFT); setSaved('null'); setRows0(clone(pub)); } }}>Discard</button>}
          <span className="wc-bact"><button type="button" className="a-btn ghost" disabled={!dirty || !!busy || saved === draftNow} onClick={saveDraft}>{busy === 'draft' ? 'Saving…' : 'Save draft'}</button>
            <button type="button" className={'a-btn wc-pubbtn' + (busy === 'pub' ? ' busy' : '')} disabled={!dirty || !!busy} onClick={publish}><Ic n="publish" s={16} />{busy === 'pub' ? 'Publishing…' : 'Publish changes'}</button></span></div>
        : <p className="wc-bar wc-ro"><Ic n="lock" s={15} />Your role can view the website content. A Publisher or System Administrator can change it.</p>}
    </div>
    {drawer && <Drawer cls={cls} title="Slider settings" sub={PAGES.find(x => x[0] === tab)[1]} onClose={() => setDrawer(false)}>{settings}</Drawer>}
    {full && <div className="a-modal-bg adm wc-full" onClick={e => e.target === e.currentTarget && setFull(false)}><div className="wc-full-in" role="dialog" aria-modal="true" aria-label="Full-screen preview">
      <button type="button" className="wc-ib wc-full-x" aria-label="Close" autoFocus onClick={() => setFull(false)}><Ic n="x" s={18} /></button>
      <Stage device={device} slide={shown} off={r.slider_enabled === false && tab !== 'HOME'} loading={!P} />
      {live.length > 1 && <div className="wc-full-nav"><button type="button" className="wc-ib" aria-label="Previous slide" onClick={() => setPv((pv - 1 + live.length) % live.length)}><Ic n="back" s={16} /></button>
        <span>{Math.min(pv, live.length - 1) + 1} / {live.length} · {shown?.name}</span><button type="button" className="wc-ib" aria-label="Next slide" onClick={() => setPv((pv + 1) % live.length)}><Ic n="next" s={16} /></button></div>}</div></div>}
    {adding && <AddSlide items={addable} tab={tab} onClose={() => setAdding(false)} onAdd={o => { const sid = 'sl-' + Date.now().toString(36);
      set(R => { R.featured_content_json = { ...(R.featured_content_json || {}), slides: [...(R.featured_content_json?.slides || []), { slide_id: sid, source_type: o.type, source_id: o.id, enabled: true }] }; });
      setSlide({ ...slide, [tab]: sid }); setAdding(false); toast(`${o.title} added as a slide.`); }} />}
    {editing != null && list[editing] && <SlideDetails x={list[editing]} kind={list[editing].source_type === 'EVENT' ? 'event' : 'competition'} name={titleOf(list[editing])}
      onClose={() => setEditing(null)} onSave={v => { set(R => { const x = R.featured_content_json.slides[editing]; Object.entries(v).forEach(([k, val]) => setOpt(x, k, val)); }); setEditing(null); }} />}
    {pickFor && <Picker cur={pickFor} chosen={new Set((r.slider_images_json || []).filter(x => same(x, pickFor)).map(x => x.file_name))} onClose={() => setPickFor(null)}
      onAdd={(files, winners) => { set(R => { const L = R.slider_images_json ||= []; files.forEach(f => L.push({ source_type: pickFor.source_type, source_id: pickFor.source_id, file_name: f, ...(winners ? { selected_as: 'WINNER' } : {}) })); });
        setPickFor(null); toast(`${files.length} photograph${files.length === 1 ? '' : 's'} added. Save a draft or publish when ready.`); }} />}
  </>;
}

/* the public page's own band + collage markup (slic.css, shared <Collage>), drawn at a fixed page size and scaled to fit */
function Stage({ device, slide, off, loading, hiddenSlide }) {
  const box = useRef(null), [k, setK] = useState(0.5), [W, H] = CANVAS[device];
  useLayoutEffect(() => { const el = box.current; if (!el) return; const pad = device === 'mobile' ? 40 : 0, fit = () => setK(Math.min((el.clientWidth - pad) / W, (el.clientHeight - pad) / H) || 0.3);
    fit(); const ro = new ResizeObserver(fit); ro.observe(el); return () => ro.disconnect(); }, [W, H, device]);
  const s = slide && { ...slide, photos: slide.photos.map(p => ({ ...p, url: p.thumb || p.url })) };   // thumbnails only: light and fast
  const body = off ? <p className="wc-pv-none">The slider is switched off.</p> : s ? <Showcase s={s} /> : <p className="wc-pv-none">{loading ? 'Loading…' : 'No slide can be shown yet.'}</p>;
  return <div className={'wc-stage ' + device} ref={box}>
    {device === 'mobile'
      ? <div className="wc-phone" style={{ width: W, height: H, transform: `scale(${k})` }}><PhoneFrame width={W} height={H}>{body}</PhoneFrame></div>
      : <div className="wc-canvas desktop" style={{ width: W, height: H, transform: `scale(${k})` }} aria-hidden={!s}>{body}</div>}
    {hiddenSlide && <span className="wc-hidden"><Ic n="eye" s={13} />Hidden on the website — preview only</span>}
  </div>;
}

/* the public showcase markup: title band + collage (home page and competition landing pages share it) */
const Showcase = ({ s }) => <div className="home-screen">
  <section className="band home-band" style={{ background: s.bg }}><div className="eyebrow" style={{ color: s.eye }}>{s.eyebrow}</div>
    <h1 style={{ color: s.title }}>{s.pre}<em style={{ fontStyle: 'italic', ...hiStyle(s.hiC) }}>{s.hi}</em>{s.post}</h1><p style={{ color: s.sub }}>{s.slogan}</p></section>
  <section className="stage"><div className="stage-frame"><Collage slide={s} className={s.art ? 'hs-art' : ''} awards={s.awards} /></div></section></div>;

/* a phone-sized document (390 × 844 CSS px) holding the public stylesheets; React renders into it through a portal */
function PhoneFrame({ width, height, children }) {
  const ref = useRef(null), [mount, setMount] = useState(null);
  const html = useMemo(() => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;0,500;0,600;0,700;1,400;1,500;1,600&family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,600;9..40,700&display=swap">
${[slicCss, compCss, mBaseCss, mPagesCss].map(h => `<link rel="stylesheet" href="${new URL(h, location.href).href}">`).join('')}
<style>html,body{margin:0;background:#F6FAFB;overflow:hidden}.home-screen{min-height:100dvh}.wc-pv-none{margin:0;padding:60px 20px;text-align:center;color:#5B7684;font:15px 'DM Sans',sans-serif}</style></head><body class="is-home"><div id="pv"></div></body></html>`, []);
  const ready = () => { const d = ref.current?.contentDocument; d && setMount(d.getElementById('pv')); };
  return <><iframe ref={ref} title="Mobile preview" srcDoc={html} width={width} height={height} onLoad={ready} tabIndex={-1} aria-hidden="true" />{mount && createPortal(children, mount)}</>;
}

/* all general slider settings, grouped; only what applies to this page and mode */
function SliderSettings({ tab, r, S, edit, set, setSet }) {
  const mode = S.mode || 'MANUAL';
  const Card = ({ on, icon, title, desc, onClick, round }) => <button type="button" role={round ? 'radio' : 'checkbox'} aria-checked={on} disabled={!edit} className={'wc-card' + (on ? ' on' : '')} onClick={onClick}>
    <span className="wc-ci"><Ic n={icon} s={18} /></span><span className="wc-ct"><b>{title}</b>{desc && <small>{desc}</small>}</span><span className="wc-tick" aria-hidden="true"><Ic n="check" s={13} /></span></button>;
  return <div className="wc-set">
    <div className="wc-g"><label className="wc-row"><span><b>Show the slider</b><small>{tab === 'HOME' ? 'Off: the home page shows its first slide without moving.' : 'Off: the page shows its competition list only.'}</small></span>
      <span className="wc-sw lg"><input type="checkbox" checked={r.slider_enabled !== false} disabled={!edit} onChange={e => set(R => { R.slider_enabled = e.target.checked; })} /><i /></span></label></div>
    <div className="wc-g"><h4>Photograph selection</h4><div className="wc-cards2" role="radiogroup" aria-label="Photograph selection">
      <Card round on={mode === 'MANUAL'} icon="thumbup" title="Manual selection" desc="You choose each slide's photographs." onClick={() => setSet('mode', 'MANUAL')} />
      <Card round on={mode === 'AUTO'} icon="star" title="Automatic selection" desc="Each slide picks from the sources below." onClick={() => setSet('mode', 'AUTO')} /></div></div>
    <div className="wc-g"><h4>Photograph sources</h4><div className="wc-cards">
      <Card on={S.include_approved !== false} icon="photos" title="Approved photographs" onClick={() => setSet('include_approved', S.include_approved === false)} />
      <Card on={S.include_winners !== false} icon="award" title={'Competition winners' + (tab === 'HOME' ? ' (competition slides)' : '')} onClick={() => setSet('include_winners', S.include_winners === false)} />
      {tab === 'HOME' && <Card on={S.include_competitions !== false} icon="competitions" title="Include competitions on the home page" onClick={() => setSet('include_competitions', S.include_competitions === false)} />}</div></div>
    <div className="wc-g"><h4>Display</h4><div className="wc-grid3">
      <label className="a-field sm">Order<select value={S.selection === 'RANDOM' ? 'RANDOM' : 'LATEST'} disabled={!edit} onChange={e => setSet('selection', e.target.value)}><option value="LATEST">Latest first</option><option value="RANDOM">Random each visit</option></select></label>
      <label className="a-field sm">Photographs per slide<select value={+(S.max_photos || 9)} disabled={!edit} onChange={e => setSet('max_photos', +e.target.value)}>{[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => <option key={n}>{n}</option>)}</select></label>
      <label className="a-field sm">Seconds per slide<input type="number" min="3" max="30" step="0.5" value={S.interval_ms ? S.interval_ms / 1000 : ''} placeholder={tab === 'HOME' ? '6.5' : '7'} disabled={!edit} onChange={e => setSet('interval_ms', e.target.value ? Math.round(+e.target.value * 1000) : undefined)} /></label></div></div>
  </div>;
}

function Drawer({ cls, title, sub, onClose, children }) {
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  return <div className={"a-modal-bg adm wc-dbg " + cls} onClick={e => e.target === e.currentTarget && onClose()}><aside className="wc-drawer" role="dialog" aria-modal="true" aria-label={title}>
    <header><span><h3>{title}</h3><small>{sub}</small></span><button type="button" className="wc-ib" aria-label="Close" autoFocus onClick={onClose}><Ic n="x" s={18} /></button></header>
    <div className="wc-db">{children}</div><footer><button type="button" className="a-btn" onClick={onClose}>Done</button></footer></aside></div>;
}

/* ⋯ menu (click / keyboard), closes on outside click or Escape */
function Menu({ label, items }) {
  const [open, setOpen] = useState(false), ref = useRef(null);
  useEffect(() => { if (!open) return; const c = e => !ref.current?.contains(e.target) && setOpen(false), k = e => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', c); addEventListener('keydown', k); return () => { document.removeEventListener('mousedown', c); removeEventListener('keydown', k); }; }, [open]);
  return <span className="wc-menu" ref={ref}><button type="button" className="wc-ib" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><Ic n="dots" s={18} /></button>
    {open && <span className="wc-mlist" role="menu">{items.map(([i, l, fn, dis, danger]) => <button key={l} type="button" role="menuitem" disabled={dis} className={danger ? 'danger' : ''} onClick={() => { setOpen(false); fn(); }}><Ic n={i} s={15} />{l}</button>)}</span>}</span>;
}

/* Add slide: searchable list of published events / competitions not yet on this page */
function AddSlide({ items, tab, onClose, onAdd }) {
  const [q, setQ] = useState('');
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  const L = items.filter(o => !q || o.title.toLowerCase().includes(q.toLowerCase()));
  return <div className="a-modal-bg adm wc-modal-bg" onClick={e => e.target === e.currentTarget && onClose()}><div className="a-modal wc-add" role="dialog" aria-modal="true" aria-labelledby="wcAddT">
    <div className="wc-m-head"><h3 id="wcAddT">Add slide</h3><button type="button" className="wc-ib" aria-label="Close" onClick={onClose}><Ic n="x" s={18} /></button></div>
    <label className="a-search"><Ic n="search" s={16} /><input type="search" autoFocus placeholder={'Search published ' + (tab === 'HOME' ? 'events and competitions' : 'competitions')} value={q} onChange={e => setQ(e.target.value)} aria-label="Search" /></label>
    <ul className="wc-addl">{L.map(o => <li key={o.type + o.id}><button type="button" onClick={() => onAdd(o)}><span className="wc-sl-th">{o.cover ? <img src={o.cover} alt="" loading="lazy" /> : <Ic n="image" s={16} />}</span>
      <span className="wc-sl-t"><b>{o.title}</b><small>{SRC_LABEL[o.type]}</small></span><Ic n="plus" s={16} /></button></li>)}
      {!L.length && <li className="wc-none">{items.length ? 'Nothing matches.' : 'Every published item is already a slide.'}</li>}</ul></div></div>;
}

/* the slide's wording / timing overrides (unchanged fields) */
function SlideDetails({ x, kind, name, onClose, onSave }) {
  const [v, setV] = useState({ label: x.label || '', eyebrow: x.eyebrow || '', title: x.title || '', sub: x.sub || '', action: x.action || '', start: x.start || '', end: x.end || '', duration: x.duration || '', layout: x.layout || '', award_labels: !!x.award_labels });
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  const f = (k, l) => <label key={k} className="a-field sm">{l}<input value={v[k]} placeholder={'Same as the ' + kind} onChange={e => setV({ ...v, [k]: e.target.value })} /></label>;
  return <div className="a-modal-bg adm wc-modal-bg" onClick={e => e.target === e.currentTarget && onClose()}><div className="a-modal wc-edit" role="dialog" aria-modal="true" aria-labelledby="wcEdT">
    <div className="wc-m-head"><h3 id="wcEdT">Slide details · {name}</h3><button type="button" className="wc-ib" aria-label="Close" onClick={onClose}><Ic n="x" s={18} /></button></div>
    <p className="a-note">Colours and titles come from the {kind}’s own Appearance settings. Fill these in only to change the wording on this page.</p>
    <div className="wc-grid2">{[['label', 'Short label'], ['eyebrow', 'Introductory heading'], ['title', 'Title'], ['sub', 'Subtitle'], ['action', 'Button text']].map(([k, l]) => f(k, l))}
      <label className="a-field sm">Show from<input type="date" value={v.start} onChange={e => setV({ ...v, start: e.target.value })} /></label><label className="a-field sm">Show until<input type="date" value={v.end} onChange={e => setV({ ...v, end: e.target.value })} /></label>
      <label className="a-field sm">Seconds on screen<input type="number" min="3" max="30" step="0.5" value={v.duration ? v.duration / 1000 : ''} placeholder="Page setting" onChange={e => setV({ ...v, duration: e.target.value ? Math.round(+e.target.value * 1000) : '' })} /></label>
      <label className="a-field sm">Photographs in collage<select value={+(v.layout || 0)} onChange={e => setV({ ...v, layout: +e.target.value || '' })}>{[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => <option key={n} value={n}>{n || 'Page setting'}</option>)}</select></label></div>
    {kind === 'competition' && <label className="a-check"><input type="checkbox" checked={v.award_labels} onChange={e => setV({ ...v, award_labels: e.target.checked })} />Show award labels on photographs</label>}
    <div className="a-modal-act"><button type="button" className="a-btn ghost" onClick={onClose}>Cancel</button>
      <button type="button" className="a-btn" onClick={() => onSave(Object.fromEntries(Object.entries(v).map(([k, val]) => [k, typeof val === 'string' ? val.trim() : val])))}>Apply</button></div></div></div>;
}

/* photograph picker: one event / competition at a time, approved photographs or winners, 40 at a time */
function Picker({ cur, chosen, onClose, onAdd }) {
  const [rec, setRec] = useState(null), [winners, setWinners] = useState(false), [q, setQ] = useState(''), [shown, setShown] = useState(BATCH), [sel, setSel] = useState(new Set());
  const isComp = cur.source_type !== 'EVENT';
  useEffect(() => { loadRecord(isComp ? 'competition' : 'event', cur.source_id).then(setRec, () => setRec({ items: [], winners: [], name: cur.source_id })); }, [cur]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const k = e => { if (e.key === 'Escape') onClose(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  const photos = useMemo(() => { if (!rec) return []; const win = new Map((rec.winners || []).map(w => [w.entry, w.award]));
    const A = rec.items.filter(i => i.status === 'Approved').map(i => ({ file: i.file, thumb: i.thumb, caption: i.title || i.desc || '', award: win.get(i.id), winner: win.has(i.id) }));
    return (winners ? A.filter(p => p.winner) : A.reverse()).filter(p => !q || (p.caption + ' ' + (p.award || '')).toLowerCase().includes(q.toLowerCase())); }, [rec, winners, q]);
  return <div className="a-modal-bg adm wc-modal-bg" onClick={e => e.target === e.currentTarget && onClose()}><div className="a-modal wc-modal" role="dialog" aria-modal="true" aria-labelledby="wcmT">
    <div className="wc-m-head"><h3 id="wcmT">Add photographs · {rec?.name || '…'}</h3><button className="wc-ib" aria-label="Close" autoFocus onClick={onClose}><Ic n="x" s={18} /></button></div>
    <div className="wc-m-tools">{isComp && <div className="a-seg" role="radiogroup" aria-label="Show">{[[false, 'All approved'], [true, 'Winners']].map(([v, l]) => <button key={l} role="radio" aria-checked={winners === v} className={winners === v ? 'on' : ''} onClick={() => { setWinners(v); setShown(BATCH); }}>{l}</button>)}</div>}
      <label className="a-search"><span className="ai"><Ic n="search" s={16} /></span><input type="search" placeholder={'Search captions' + (isComp ? ' and awards' : '')} value={q} aria-label="Search" onChange={e => { setQ(e.target.value); setShown(BATCH); }} /></label></div>
    <p className="a-note">{photos.length} approved photograph{photos.length === 1 ? '' : 's'} · only approved photographs of this {isComp ? 'competition' : 'event'} can be chosen.</p>
    <ul className="wc-m-grid">{!rec ? <li className="wc-m-empty">Loading…</li> : photos.slice(0, shown).map(p => { const on = sel.has(p.file), have = chosen.has(p.file);
      return <li key={p.file}><label className={(on ? 'on' : '') + (have ? ' have' : '')}><span className="wc-th"><img src={p.thumb} alt="" loading="lazy" /></span>
        <input type="checkbox" checked={on || have} disabled={have} aria-label={p.caption || p.file} onChange={e => { const s = new Set(sel); e.target.checked ? s.add(p.file) : s.delete(p.file); setSel(s); }} />
        {p.award ? <i className="wc-tag">{p.award}</i> : p.winner ? <i className="wc-tag">Winner</i> : null}{have && <i className="wc-tag c">Chosen</i>}<small>{p.caption}</small></label></li>; })}
      {rec && !photos.length && <li className="wc-m-empty">{winners ? 'No winners yet.' : 'No approved photographs.'}</li>}</ul>
    {photos.length > shown && <button className="a-btn ghost wc-more" onClick={() => setShown(shown + BATCH)}>Show {Math.min(BATCH, photos.length - shown)} more</button>}
    <div className="a-modal-act"><button className="a-btn ghost" onClick={onClose}>Cancel</button><button className="a-btn" disabled={!sel.size} onClick={() => onAdd([...sel], winners)}>Add {sel.size || ''} photograph{sel.size === 1 ? '' : 's'}</button></div></div></div>;
}
