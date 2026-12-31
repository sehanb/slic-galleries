import Trophy from './Trophy.jsx';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import Icon from './Icon.jsx';

/* Full-screen photograph viewer (shared by every gallery).
   list: [{ id, url, thumb, caption, info: { event, eventHref } }] — the gallery may append to it while open.
   more(): load the next batch near the end → Promise<boolean added>.  eventLink: show "View <event> Gallery".
   Keyboard: ← → navigate, Esc closes. No download control. */
export default function Viewer({ list, start = 0, title, more, eventLink, onClose }) {
  const [i, setI] = useState(Math.max(0, start));
  const [slide, setSlide] = useState(false);
  const [fs, setFs] = useState(false);
  const [shown, setShown] = useState(null);           // the decoded image currently displayed
  const el = useRef(null), strip = useRef(null), fetching = useRef(false), closeBtn = useRef(null);
  const [arrows, setArrows] = useState({ l: true, r: true });
  const navigate = useNavigate();
  const cur = list[i] || list[0];

  const go = useCallback(d => {
    setI(i0 => {
      if (d > 0 && more && !fetching.current && i0 >= list.length - 3) {
        const atEnd = i0 === list.length - 1; fetching.current = true;
        more().then(added => { fetching.current = false; if (atEnd) setI(added ? i0 + 1 : 0); }, () => { fetching.current = false; });
        if (atEnd) return i0;
      }
      return (i0 + d + list.length) % list.length;
    });
  }, [list.length, more]);

  // decode the next image before swapping, so the old one stays until the new one is ready
  useEffect(() => {
    if (!cur) return;
    let live = true; const img = new Image(); img.src = cur.url;
    const show = () => live && setShown({ url: cur.url, alt: cur.caption || '' });
    (img.decode ? img.decode() : Promise.resolve()).then(show, show);
    return () => { live = false; };
  }, [cur?.url]);

  useEffect(() => {
    const key = e => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); if (e.key === 'Escape') onClose(); };
    const onFs = () => setFs(!!document.fullscreenElement);
    document.addEventListener('keydown', key); document.addEventListener('fullscreenchange', onFs);
    document.body.style.overflow = 'hidden';
    closeBtn.current?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('keydown', key); document.removeEventListener('fullscreenchange', onFs);
      document.body.style.overflow = '';
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, [go, onClose]);

  useEffect(() => { if (!slide) return; const t = setInterval(() => go(1), 3500); return () => clearInterval(t); }, [slide, go]);

  const syncArrows = () => { const s = strip.current; if (!s) return; const max = s.scrollWidth - s.clientWidth - 2; setArrows({ l: s.scrollLeft <= 2, r: s.scrollLeft >= max }); };
  useLayoutEffect(() => {
    const s = strip.current, on = s?.querySelector(`[data-i="${i}"]`);
    if (on) s.scrollTo({ left: on.offsetLeft - s.clientWidth / 2 + on.offsetWidth / 2, behavior: 'smooth' });
    const t = setTimeout(syncArrows, 350); return () => clearTimeout(t);
  }, [i, list.length]);

  let x0 = null;
  if (!cur) return null;
  const info = cur.info || {};
  return createPortal(<div className="viewer" role="dialog" aria-modal="true" aria-label={title || 'Photo viewer'} ref={el}
    onContextMenu={e => e.target.tagName === 'IMG' && e.preventDefault()}>
    <div className="viewer-top">
      <div className="vt-left"><b className="v-count">{i + 1} <span>/ {list.length}</span></b><span className="v-title">{title || ''}</span></div>
      <div className="tools">
        <button className="vt-btn" onClick={() => setSlide(!slide)}><Icon name={slide ? 'pause' : 'play'} className="" width={1.8} /><span>{slide ? 'Pause slideshow' : 'Slideshow'}</span></button>
        <button className="vt-btn" onClick={() => document.fullscreenElement ? document.exitFullscreen() : el.current.requestFullscreen?.()}>
          <Icon name={fs ? 'fsx' : 'fs'} className="" width={1.8} /><span>{fs ? 'Exit full screen' : 'Full screen'}</span></button>
        {eventLink && <a className="vt-event" href={info.eventHref || '#'} hidden={!info.eventHref} title={'View ' + (info.event || 'event') + ' gallery'}
          aria-label={'View ' + (info.event || 'event') + ' gallery'} onClick={e => { e.preventDefault(); onClose(); navigate(info.eventHref); }}>
          <Icon name="album" className="" width={1.8} /><span>View {info.event || 'Event'} Gallery</span><i aria-hidden="true">→</i></a>}
        <button className="vt-close" ref={closeBtn} onClick={onClose} aria-label="Close gallery" title="Close (Esc)"><Icon name="close" className="" width={1.8} /></button>
      </div>
    </div>
    <div className="viewer-main" onTouchStart={e => { x0 = e.touches[0].clientX; }}
      onTouchEnd={e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); x0 = null; }}>
      <button className="nav-btn prev" onClick={() => go(-1)} aria-label="Previous photograph"><Icon name="prev" className="" width={1.8} /></button>
      {shown?.url !== cur.url && <i className="v-wait" role="status" aria-label="Loading photograph" />}
      <img className={'v-img' + (shown?.url === cur.url ? '' : ' swap')} src={shown?.url || undefined} alt={shown?.alt || ''} draggable="false" hidden={!shown} />
      <button className="nav-btn next" onClick={() => go(1)} aria-label="Next photograph"><Icon name="next" className="" width={1.8} /></button>
    </div>
    {info.name || info.award
      ? <div className="viewer-info v-person">{info.award && <span className="v-award"><Trophy />{info.award}</span>}<b className="v-cap">{info.name || cur.caption || ''}</b>
          {info.sub && <span className="v-meta">{info.sub}</span>}{info.name && cur.caption && <span className="v-meta">“{cur.caption}”</span>}</div>
      : <div className="viewer-info"><b className="v-cap">{cur.caption || ''}</b><span className="v-meta" hidden={!info.event}>{info.event || ''}</span></div>}
    <div className="viewer-strip">
      <button className="strip-nav" disabled={arrows.l} onClick={() => strip.current.scrollBy({ left: -strip.current.clientWidth * .8, behavior: 'smooth' })} aria-label="Earlier thumbnails"><Icon name="prev" className="" width={1.8} /></button>
      <div className="strip" role="listbox" aria-label="Photographs" ref={strip} onScroll={syncArrows}>
        {list.map((p, k) => <button key={p.id + ':' + k} data-i={k} role="option" aria-selected={k === i} className={k === i ? 'on' : ''}
          aria-label={p.caption || 'Photograph ' + (k + 1)} onClick={() => setI(k)}><img src={p.thumb} alt="" draggable="false" loading="lazy" /></button>)}
      </div>
      <button className="strip-nav" disabled={arrows.r} onClick={() => strip.current.scrollBy({ left: strip.current.clientWidth * .8, behavior: 'smooth' })} aria-label="Later thumbnails"><Icon name="next" className="" width={1.8} /></button>
    </div>
  </div>, document.body);
}
