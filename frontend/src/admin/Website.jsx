import { SlideHeading } from '../components/Heading.jsx';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { bandClass, Collage, HeaderImage } from '../components/Collage.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { loadCompetitions, loadEvents, resolveSlide } from '../public/data.js';
import { api } from '../services/api.js';
import { useRecords } from './store.js';
import { Head, Ic, Pill, useUi } from './ui.jsx';
import slicCss from '../../../css/slic.css?url';
import compCss from '../../../css/competitions.css?url';
import mBaseCss from '../../../css/mobile/mobile-base.css?url';
import mPagesCss from '../../../css/mobile/mobile-pages.css?url';
import { HEADER_RULE, optimiseImage } from '../components/photo-editor/uploads.js';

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
/* the choices both All Slider Settings and an entry's own settings offer (every count has a desktop and a phone collage layout) */
const PER_SLIDE = [1, 2, 3, 4, 5, 6, 7, 8, 9], DURATIONS = [4000, 5000, 6000, 6500, 7000, 8000, 10000, 12000, 15000, 20000], COUNTS = [1, 2, 3, 4, 5];
const secs = ms => ms / 1000 + ' s';
const PAGE_MS = tab => tab === 'HOME' ? 6500 : 7000;
const SOURCE = { winners: 'Winners only', others: 'Other approved', all: 'Winners + approved', approved: 'Approved photographs' };
const SLIDER_DIR = { HOME: 'website-sliders/home', OPEN_COMPETITIONS: 'website-sliders/open-competitions', INTERNAL_COMPETITIONS: 'website-sliders/internal-competitions' };
const DISPLAY = [['cover', 'Fill collage'], ['soft', 'Soft background'], ['contain', 'Original fit']];
const TEXT = [['label', 'Navigation label'], ['action', 'Destination button text']];   // the heading itself always comes from Appearance
/* an entry setting: '' / undefined = removed (inherits); false is kept only where it is a choice (shuffle off) */
const setOpt = (o, k, v) => { if (v === '' || v == null || (v === false && k !== 'slider_enabled' && k !== 'shuffle')) delete o[k]; else o[k] = v; };
const withOut = (x, out) => { const y = { ...x }; Object.entries(out).forEach(([k, v]) => setOpt(y, k, v)); return y; };

export default function Website() {
  const { can } = useAuth(); const { toast, confirm } = useUi(); const [recs] = useRecords();
  const [pub, setPub] = useState(null), [rows, setRows0] = useState(null), [tab, setTab] = useState('HOME'), [device, setDevice] = useState(() => matchMedia('(max-width:760px)').matches ? 'mobile' : 'desktop');
  const [slide, setSlide] = useState({}), [pv, setPv] = useState(0), [P, setP] = useState(null), [pickFor, setPickFor] = useState(null), [busy, setBusy] = useState('');
  const [pubData, setPubData] = useState(null), [drawer, setDrawer] = useState(false), [adding, setAdding] = useState(false), [editing, setEditing] = useState(null);
  const [edOut, setEdOut] = useState(null);   // the open entry settings, applied to the live preview while they are edited (not saved)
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
    const row = pick(r), ed = editing != null && edOut ? list0[editing]?.slide_id : null;
    if ((cur && cur.enabled === false) || ed) row.featured_content_json = { ...row.featured_content_json, slides: row.featured_content_json.slides.map(x => {
      let y = x.slide_id === ed ? withOut(x, edOut) : x; if (cur && cur.enabled === false && x.slide_id === cur.slide_id) y = { ...y, enabled: true }; return y; }) };
    const t = setTimeout(() => api.post(`/api/website-content/${tab}/preview`, { row }).then(x => on && setP({ tab, forSlide: cur?.slide_id ?? null, ...x }), () => {}), 250);
    return () => { on = false; clearTimeout(t); }; }, [r, tab, cur?.slide_id, cur?.enabled, edOut, editing]);   // eslint-disable-line react-hooks/exhaustive-deps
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
  // the text, colours and header image an entry inherits from its event / competition (the public rules, without overrides)
  const baseOf = x => pubData && resolveSlide({ slide: { slide_id: x.slide_id, theme: x.theme }, kind: x.source_type === 'EVENT' ? 'event' : 'competition', source_id: x.source_id, photos: [] }, pubData[0], pubData[1]);
  const summaryOf = x => { const rr = report[x.slide_id], per = +(x.layout || S.max_photos || 9), cnt = rr?.slides || x.slide_count || 1;
    return [cnt > 1 || (x.slide_count || 1) > 1 ? `${cnt} slide${cnt === 1 ? '' : 's'}` : null, x.source_type !== 'EVENT' && x.photo_source ? SOURCE[x.photo_source] : null,
      x.layout || (x.slide_count || 1) > 1 ? `${per} per slide` : null].filter(Boolean); };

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
    for (const f0 of files) {
      try { const f = await optimiseImage(f0);   // optimised like every photograph (new JPEG, no metadata)
        const fd = new FormData(); fd.append('file', f, f.name); const j = await api.upload(`/api/website-content/${tab}/images`, fd); set(R => { (R.slider_images_json ||= []).push({ source_type: 'CUSTOM', slide_id: cur.slide_id, file_name: j.file_name }); }); ok++; }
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
        <span className="wc-sl-t"><b>{titleOf(x)}</b><small className={rr?.error && x.enabled !== false ? 'bad' : ''}>{x.enabled === false ? 'Hidden' : !rr ? '…' : rr.error || `${n ?? 0} photo${n === 1 ? '' : 's'}`} · {SRC_LABEL[x.source_type]}</small>
          {summaryOf(x).length > 0 && <span className="wc-sl-chips">{summaryOf(x).map(c => <i key={c}>{c}</i>)}</span>}</span></button>
      {edit && <label className="wc-sw" title={x.enabled === false ? 'Hidden on the website' : 'Shown on the website'}><input type="checkbox" checked={x.enabled !== false} onChange={e => setSl(i, 'enabled', e.target.checked)} aria-label={'Show ' + titleOf(x)} /><i /></label>}
      {edit && <Menu label={'Actions for ' + titleOf(x)} items={[['settings', (x.source_type === 'EVENT' ? 'Event' : 'Competition') + ' slider settings', () => setEditing(i)], ['up', 'Move up', () => moveSlide(i, i - 1), !i], ['down', 'Move down', () => moveSlide(i, i + 1), i === list.length - 1], ['trash', 'Remove slide', () => removeSlide(i), false, true]]} />}
    </li>; };
  const slidesPanel = <section className="wc-panel wc-left" aria-label="Slides">
    <header className="wc-ph"><h2>Slides</h2><em className="wc-cnt">{list.filter(x => x.enabled !== false).length} active · {list.length}</em>
      <button type="button" className="a-btn ghost sm wc-setbtn" onClick={() => setDrawer(true)}><Ic n="settings" s={15} /><span>All Slider Settings</span></button></header>
    {r.slider_enabled === false && <p className="wc-off"><Ic n="info" s={14} />The slider is switched off for this page.</p>}
    <ol className="wc-sls">{list.length ? list.map(slideItem) : <li className="wc-none">No slides yet. Add a published {tab === 'HOME' ? 'event or competition' : 'competition'}.</li>}</ol>
    {edit && <button type="button" className="a-btn wc-addsl" disabled={!addable.length} title={addable.length ? undefined : 'Every published item is already a slide'} onClick={() => setAdding(true)}><Ic n="plus" s={16} />Add slide</button>}
  </section>;

  /* ---------- right: preview + photographs ---------- */
  const preview = <section className="wc-panel wc-pv" aria-label="Live preview">
    <header className="wc-ph"><h2>Live preview</h2>
      {shown && <span className="wc-pv-name" title={shown.name}><b>{shown.name}</b>{shown.parts > 1 && <small>Slide {shown.part} of {shown.parts}</small>}</span>}
      {shown && live.length > 0 && <span className="wc-pos" title="Position in the whole slider"><button type="button" className="wc-ib" aria-label="Previous slide" disabled={live.length < 2} onClick={() => setPv((pv - 1 + live.length) % live.length)}><Ic n="back" s={15} /></button>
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
    {drawer && <Drawer cls={cls} title="All Slider Settings" sub={`Applies to every slide on the ${PAGES.find(x => x[0] === tab)[1]} page. An entry's own settings take precedence.`} onClose={() => setDrawer(false)}>{settings}</Drawer>}
    {full && <div className="a-modal-bg adm wc-full" onClick={e => e.target === e.currentTarget && setFull(false)}><div className="wc-full-in" role="dialog" aria-modal="true" aria-label="Full-screen preview">
      <button type="button" className="wc-ib wc-full-x" aria-label="Close" autoFocus onClick={() => setFull(false)}><Ic n="x" s={18} /></button>
      <Stage device={device} slide={shown} off={r.slider_enabled === false && tab !== 'HOME'} loading={!P} />
      {live.length > 1 && <div className="wc-full-nav"><button type="button" className="wc-ib" aria-label="Previous slide" onClick={() => setPv((pv - 1 + live.length) % live.length)}><Ic n="back" s={16} /></button>
        <span>{Math.min(pv, live.length - 1) + 1} / {live.length} · {shown?.name}</span><button type="button" className="wc-ib" aria-label="Next slide" onClick={() => setPv((pv + 1) % live.length)}><Ic n="next" s={16} /></button></div>}</div></div>}
    {adding && <AddSlide items={addable} tab={tab} onClose={() => setAdding(false)} onAdd={o => { const sid = 'sl-' + Date.now().toString(36);
      set(R => { R.featured_content_json = { ...(R.featured_content_json || {}), slides: [...(R.featured_content_json?.slides || []), { slide_id: sid, source_type: o.type, source_id: o.id, enabled: true }] }; });
      setSlide({ ...slide, [tab]: sid }); setAdding(false); toast(`${o.title} added as a slide.`); }} />}
    {editing != null && list[editing] && <SlideDetails key={list[editing].slide_id} x={list[editing]} name={recOf(list[editing].source_type, list[editing].source_id)?.name || titleOf(list[editing])} base={baseOf(list[editing])}
      S={S} tab={tab} edit={edit} report={report[list[editing].slide_id]}
      uploadHeader={async f0 => { const f = await optimiseImage(f0, HEADER_RULE); const fd = new FormData(); fd.append('file', f, f.name); return api.upload(`/api/website-content/${tab}/images?purpose=header`, fd); }}
      onClose={() => { setEditing(null); setEdOut(null); }} onSave={v => { set(R => { const x = R.featured_content_json.slides[editing]; Object.entries(v).forEach(([k, val]) => setOpt(x, k, val)); }); setEditing(null); setEdOut(null); }} />}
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
  <section className={'band home-band' + bandClass(s)} style={{ background: s.bg }}>{s.header === 'image' ? <HeaderImage s={s} /> : s.header === 'none' ? null : <SlideHeading s={s} />}</section>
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
      <label className="a-field sm">Order<select value={S.selection === 'RANDOM' ? 'RANDOM' : 'LATEST'} disabled={!edit} onChange={e => setSet('selection', e.target.value)}><option value="LATEST">Winners, then latest</option><option value="RANDOM">Shuffled (new order daily)</option></select></label>
      <label className="a-field sm">Photograph display style<select value={S.photo_display || ''} disabled={!edit} onChange={e => setSet('photo_display', e.target.value || undefined)}>
        <option value="">Usual look (artwork framed, photographs filled)</option>{DISPLAY.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label className="a-field sm">Photographs per slide<select value={+(S.max_photos || 9)} disabled={!edit} onChange={e => setSet('max_photos', +e.target.value)}>{PER_SLIDE.map(n => <option key={n}>{n}</option>)}</select></label>
      <label className="a-field sm">Seconds per slide<select value={S.interval_ms && !DURATIONS.includes(+S.interval_ms) ? 'x' : S.interval_ms || ''} disabled={!edit} onChange={e => setSet('interval_ms', e.target.value ? +e.target.value : undefined)}>
        <option value="">Default ({secs(PAGE_MS(tab))})</option>{S.interval_ms && !DURATIONS.includes(+S.interval_ms) && <option value="x" disabled>{secs(+S.interval_ms)}</option>}
        {DURATIONS.map(ms => <option key={ms} value={ms}>{secs(ms)}</option>)}</select></label></div></div>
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

/* Event / Competition Slider Settings: one slider entry's own settings (they take precedence over All Slider Settings for this
   entry only, and never change the event / competition's own pages). Text fields show the effective wording; a value equal to
   the inherited text is not stored. Apply keeps the change in the page draft (Save draft / Publish changes as before). */
const HEADER_IMG_HINT = 'Recommended: 2000 × 150 px (13.3:1), JPEG. Compact full-width banner for the homepage slider.';
function SlideDetails({ x, name, base, S, tab, edit, report: rr, uploadHeader, onClose, onSave }) {
  const comp = x.source_type !== 'EVENT', noun = comp ? 'competition' : 'event';
  const inh = useMemo(() => ({ label: base?.name || '', action: base?.btn || '' }), [base]);
  const recImg = base?.headerImg || null;   // the Appearance header image (base is resolved without the entry's header settings)
  const [v, setV] = useState(() => ({ ...Object.fromEntries(TEXT.map(([k]) => [k, x[k] ?? inh[k]])),
    header: x.header === 'image' ? 'image' : 'text', hsrc: x.header_source === 'custom' || !recImg ? 'custom' : 'record', himg: x.header_image || '',
    source: x.photo_source || '', shuffle: x.shuffle === true ? 'on' : x.shuffle === false ? 'off' : '',
    count: x.slide_count || 1, layout: x.layout || '', pdisp: x.photo_display || '', duration: x.duration || '', awards: !!x.award_labels, start: x.start || '', end: x.end || '' }));
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const up = o => setV(c => ({ ...c, ...o }));
  useEffect(() => { const e = ev => ev.key === 'Escape' && onClose(); addEventListener('keydown', e); return () => removeEventListener('keydown', e); }, [onClose]);
  // only what differs from the inherited text / page settings is stored
  const out = () => ({ ...Object.fromEntries(TEXT.map(([f]) => { const t = (v[f] || '').trim(); return [f, t && t !== inh[f].trim() ? t : undefined]; })),
    eyebrow: undefined, title: undefined, sub: undefined,   // older slider-only heading copies are no longer used: removed on Apply
    header: v.header === 'image' ? 'image' : undefined, header_source: v.header === 'image' && v.hsrc === 'custom' ? 'custom' : undefined,
    header_image: v.himg || undefined, photo_source: comp && v.source ? v.source : undefined, shuffle: v.shuffle === '' ? undefined : v.shuffle === 'on',
    slide_count: v.count > 1 ? v.count : undefined, photo_display: v.pdisp || undefined, layout: v.layout ? +v.layout : undefined, duration: v.duration ? +v.duration : undefined,
    award_labels: comp && v.awards ? true : undefined, start: v.start || undefined, end: v.end || undefined });
  const pageSrc = S.include_winners !== false && S.include_approved !== false ? 'all' : S.include_winners !== false ? 'winners' : 'others';
  const per = +(v.layout || S.max_photos || 9), ms = +(v.duration || S.interval_ms || PAGE_MS(tab));
  const n = rr?.slides || v.count, cap = v.count * per;
  const customUrl = v.himg ? `/media/${SLIDER_DIR[tab]}/${v.himg}` : null;
  const needImg = v.header === 'image' && (v.hsrc === 'custom' ? !v.himg : !recImg);
  const pick = async f => { if (!f) return; setBusy(true); setErr(''); try { const j = await uploadHeader(f); up({ himg: j.file_name, hsrc: 'custom' }); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const sel = (label, value, set, opts) => <label className="a-field sm">{label}<select value={value} disabled={!edit} onChange={e => set(e.target.value)}>{opts.map(([o, l]) => <option key={o} value={o}>{l}</option>)}</select></label>;
  const text = f => { const l = TEXT.find(t => t[0] === f)[1], changed = (v[f] || '').trim() !== inh[f].trim();
    return <label key={f} className={'a-field sm' + ''}><span className="wc-fl">{l}{changed && edit && <button type="button" className="a-link wc-reset" onClick={e => { e.preventDefault(); up({ [f]: inh[f] }); }}>Reset to original</button>}</span>
      <input value={v[f]} disabled={!edit} maxLength={200} onChange={e => up({ [f]: e.target.value })} /></label>; };

  return <div className="a-modal-bg adm wc-modal-bg" onClick={e => e.target === e.currentTarget && onClose()}><div className="a-modal wc-sm" role="dialog" aria-modal="true" aria-labelledby="wcSmT">
    <header className="wc-sm-head"><span><h3 id="wcSmT">{comp ? 'Competition' : 'Event'} Slider Settings</h3><small>{name}</small></span>
      <button type="button" className="wc-ib" aria-label="Close" onClick={onClose}><Ic n="x" s={18} /></button></header>
    <div className="wc-sm-form">
      <section className="wc-sec"><h4>Header appearance</h4>
        <div className="wc-seg" role="radiogroup" aria-label="Header display">{[['text', 'Use original text header'], ['image', 'Use header image']].map(([k, l]) =>
          <button key={k} type="button" role="radio" aria-checked={v.header === k} className={v.header === k ? 'on' : ''} disabled={!edit} onClick={() => up({ header: k })}>{l}</button>)}</div>
        {v.header === 'text' ? <p className="wc-note">The heading, title and subtitle come from the {noun}'s Appearance settings.</p> : <>
          <div className="wc-f2">{sel('Image', v.hsrc, val => up({ hsrc: val }), [['record', recImg ? `Use the ${noun} header image` : `No ${noun} header image`], ['custom', 'Use a custom slider header image']])}</div>
          <div className="wc-himg"><span className="wc-himg-th">{(v.hsrc === 'custom' ? customUrl : recImg) ? <img src={v.hsrc === 'custom' ? customUrl : recImg} alt="Header image preview" /> : 'No image'}</span>
            {v.hsrc === 'custom' && edit && <span className="wc-himg-act">
              <label className={'a-btn ghost sm' + (busy ? ' busy' : '')}><Ic n="upload" s={14} />{busy ? 'Uploading…' : v.himg ? 'Replace image' : 'Upload image'}
                <input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={busy} onChange={e => { pick(e.target.files[0]); e.target.value = ''; }} /></label>
              {v.himg && <button type="button" className="a-btn ghost sm" onClick={() => up({ himg: '' })}><Ic n="trash" s={14} />Remove</button>}</span>}</div>
          {v.hsrc === 'custom' && <p className="wc-note">{HEADER_IMG_HINT}</p>}
          {err && <p className="wc-warn bad"><Ic n="alert" s={14} />{err}</p>}</>}
        <div className="wc-f2">{text('label')}{text('action')}</div>
      </section>
      <section className="wc-sec"><h4>Photographs and slides</h4>
        <div className="wc-f2">
          {comp ? sel('Photograph source', v.source, val => up({ source: val }), [['', `Use global setting (${SOURCE[pageSrc]})`], ['winners', 'Winners only'], ['others', 'Other approved photographs'], ['all', 'Winners and others']])
            : sel('Photograph source', 'approved', () => {}, [['approved', 'Approved photographs of this event']])}
          {sel('Photograph order', v.shuffle, val => up({ shuffle: val }), [['', `Use global setting (${S.selection === 'RANDOM' ? 'randomly shuffled' : 'fixed order'})`], ['on', 'Randomly shuffle'], ['off', 'Fixed order']])}
          {sel('Photograph display style', v.pdisp, val => up({ pdisp: val }), [['', `Use global setting (${(DISPLAY.find(d => d[0] === S.photo_display) || [, 'usual look'])[1]})`], ...DISPLAY])}</div>
        {v.pdisp === '' && !S.photo_display && comp && <p className="wc-note">Soft background is recommended for artwork, certificates and photographs of mixed shapes.</p>}
        <div className="wc-f3">
          {sel('Number of slides', v.count, val => up({ count: +val }), COUNTS.map(c => [c, `${c} slide${c > 1 ? 's' : ''}`]))}
          {sel('Photographs per slide', v.layout, val => up({ layout: val }), [['', `Use global setting (${S.max_photos || 9})`], ...PER_SLIDE.map(c => [c, c])])}
          {sel('Seconds per slide', v.duration && !DURATIONS.includes(+v.duration) ? v.duration : v.duration, val => up({ duration: val }),
            [['', `Use global setting (${secs(+(S.interval_ms || PAGE_MS(tab)))})`], ...(v.duration && !DURATIONS.includes(+v.duration) ? [[v.duration, secs(+v.duration)]] : []), ...DURATIONS.map(d => [d, secs(d)])])}</div>
        <p className="wc-note">{n} slide{n === 1 ? '' : 's'} · Up to {cap} photographs · {Math.round(n * ms / 100) / 10} seconds</p>
        {rr?.error && <p className="wc-warn bad"><Ic n="alert" s={14} />{rr.error}.</p>}
        {!rr?.error && rr && !rr.manual && rr.available > rr.capacity && <p className="wc-warn"><Ic n="info" s={14} />{rr.available} eligible photographs. Your current configuration can display {rr.capacity}.</p>}
        {comp && <label className="wc-row wc-tg"><span><b>Show winner details</b><small>Award, name and category on confirmed winning photographs</small></span>
          <span className="wc-sw lg"><input type="checkbox" role="switch" aria-checked={v.awards} checked={v.awards} disabled={!edit} onChange={e => up({ awards: e.target.checked })} /><i /></span></label>}
      </section>
      <section className="wc-sec"><h4>Display schedule</h4>
        <div className="wc-f2"><label className="a-field sm">Show from<input type="date" value={v.start} disabled={!edit} onChange={e => up({ start: e.target.value })} /></label>
          <label className="a-field sm">Show until<input type="date" value={v.end} min={v.start || undefined} disabled={!edit} onChange={e => up({ end: e.target.value })} /></label></div>
      </section>
    </div>
    <footer className="wc-sm-foot"><button type="button" className="a-btn ghost" onClick={onClose}>Cancel</button>
      {edit && <button type="button" className="a-btn" disabled={busy || needImg} title={needImg ? 'Choose or upload a header image first' : undefined} onClick={() => onSave(out())}>Apply Settings</button>}</footer></div></div>;
}

/* photograph picker: one event / competition at a time — approved photographs a page at a time from the API (newest first,
   searched on the server), or the competition's winners from its winners_json; never the whole photograph list */
const thumbOf = (folder, file) => '/media/' + folder.slice(7) + '/' + file.replace(/(\.[a-z0-9]+)$/i, '-t$1');
function Picker({ cur, chosen, onClose, onAdd }) {
  const isComp = cur.source_type !== 'EVENT', kind = !isComp ? 'event' : cur.source_type === 'OPEN_COMPETITION' ? 'open' : 'internal';
  const base = `/api/records/${kind}/${encodeURIComponent(cur.source_id)}`;
  const [row, setRow] = useState(null), [winners, setWinners] = useState(false), [q, setQ] = useState(''), [dq, setDq] = useState(''), [sel, setSel] = useState(new Set());
  const [L, setL] = useState({ items: [], total: null, busy: true, err: '' }), ctl = useRef(null);
  useEffect(() => { api.get(base).then(setRow, () => setRow({})); }, [base]);
  useEffect(() => { const k = e => { if (e.key === 'Escape') onClose(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  useEffect(() => { const t = setTimeout(() => setDq(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const page = useCallback(offset => {
    ctl.current?.abort(); const c = new AbortController(); ctl.current = c;
    setL(x => ({ ...x, busy: true, err: '' }));
    api.get(base + '/items/page', { status: 'approved', q: dq || undefined, offset, limit: BATCH }, { signal: c.signal })
      .then(j => setL(x => ({ items: offset ? [...x.items, ...j.items.filter(i => !x.items.some(y => y.id === i.id))] : j.items, total: j.total, busy: false, err: '' })),
        e => e.name !== 'AbortError' && setL(x => ({ ...x, busy: false, err: e.message })));
  }, [base, dq]);
  useEffect(() => { if (!winners) page(0); return () => ctl.current?.abort(); }, [page, winners]);
  const win = useMemo(() => new Map((row?.winners_json || []).map(w => [w.file_name, w.award_name])), [row]);
  const photos = winners
    ? (row?.winners_json || []).map(w => ({ file: w.file_name, thumb: thumbOf(row.approved_folder_path, w.file_name), caption: '', award: w.award_name, winner: true }))
        .filter(p => !q || (p.award || '').toLowerCase().includes(q.toLowerCase()))
    : L.items.map(i => ({ file: i.file, thumb: i.thumb, caption: i.caption || '', award: win.get(i.file), winner: win.has(i.file) }));
  const total = winners ? photos.length : L.total;
  const name = row ? row.event_name || row.competition_name : '';
  return <div className="a-modal-bg adm wc-modal-bg" onClick={e => e.target === e.currentTarget && onClose()}><div className="a-modal wc-modal" role="dialog" aria-modal="true" aria-labelledby="wcmT">
    <div className="wc-m-head"><h3 id="wcmT">Add photographs · {name || '…'}</h3><button className="wc-ib" aria-label="Close" autoFocus onClick={onClose}><Ic n="x" s={18} /></button></div>
    <div className="wc-m-tools">{isComp && <div className="a-seg" role="radiogroup" aria-label="Show">{[[false, 'All approved'], [true, 'Winners']].map(([v, l]) => <button key={l} role="radio" aria-checked={winners === v} className={winners === v ? 'on' : ''} onClick={() => setWinners(v)}>{l}</button>)}</div>}
      <label className="a-search"><span className="ai"><Ic n="search" s={16} /></span><input type="search" placeholder={winners ? 'Search awards' : 'Search captions, names and branches'} value={q} aria-label="Search" onChange={e => setQ(e.target.value)} /></label></div>
    <p className="a-note">{total == null ? 'Loading…' : `${total} ${winners ? 'winning' : 'approved'} photograph${total === 1 ? '' : 's'}`} · only approved photographs of this {isComp ? 'competition' : 'event'} can be chosen.</p>
    <ul className="wc-m-grid">{(winners ? !row : L.total == null && !L.err) ? Array.from({ length: 8 }, (_, k) => <li key={k}><span className="wc-th a-shim" /></li>)
      : photos.map(p => { const on = sel.has(p.file), have = chosen.has(p.file);
      return <li key={p.file}><label className={(on ? 'on' : '') + (have ? ' have' : '')}><span className="wc-th"><img src={p.thumb} alt="" loading="lazy" decoding="async" /></span>
        <input type="checkbox" checked={on || have} disabled={have} aria-label={p.caption || p.file} onChange={e => { const s = new Set(sel); e.target.checked ? s.add(p.file) : s.delete(p.file); setSel(s); }} />
        {p.award ? <i className="wc-tag">{p.award}</i> : p.winner ? <i className="wc-tag">Winner</i> : null}{have && <i className="wc-tag c">Chosen</i>}<small>{p.caption}</small></label></li>; })}
      {L.err && !winners && <li className="wc-m-empty">{L.err} <button className="a-btn ghost sm" onClick={() => page(L.items.length)}>Retry</button></li>}
      {total === 0 && <li className="wc-m-empty">{winners ? 'No winners yet.' : 'No approved photographs.'}</li>}</ul>
    {!winners && L.total != null && L.items.length < L.total && <button className="a-btn ghost wc-more" disabled={L.busy} onClick={() => page(L.items.length)}>{L.busy ? 'Loading…' : `Show ${Math.min(BATCH, L.total - L.items.length)} more`}</button>}
    <div className="a-modal-act"><button className="a-btn ghost" onClick={onClose}>Cancel</button><button className="a-btn" disabled={!sel.size} onClick={() => onAdd([...sel], winners)}>Add {sel.size || ''} photograph{sel.size === 1 ? '' : 's'}</button></div></div></div>;
}
