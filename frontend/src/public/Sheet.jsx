import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../components/Icon.jsx';

/* Mobile bottom sheet: backdrop, slide-up, swipe down on the handle / header, backdrop or Escape to close, focus kept inside,
   and the phone's Back button closes the sheet instead of leaving the page. Focus returns to what opened it.
   onClose(after) — call after() once the sheet is gone (e.g. to navigate). */
export default function Sheet({ title, label, cls = '', onClose, extra, bodyCls = '', foot, focus, children, onFocusIn }) {
  const [inn, setIn] = useState(false);
  const sh = useRef(null), ret = useRef(document.activeElement), closing = useRef(false);
  const close = then => {
    if (closing.current) return; closing.current = true; setIn(false);
    if (history.state?.mSheet) history.back();
    setTimeout(() => { onClose(); ret.current?.focus?.({ preventScroll: true }); then?.(); }, 300);
  };
  useEffect(() => {
    history.pushState({ mSheet: 1 }, '');
    document.body.classList.add('m-sheet-open');
    const pop = () => { if (!closing.current) { closing.current = true; setIn(false); setTimeout(onClose, 300); } };
    addEventListener('popstate', pop);
    requestAnimationFrame(() => { setIn(true); (sh.current.querySelector(focus || 'button,input,a') || sh.current).focus({ preventScroll: true }); });
    return () => { removeEventListener('popstate', pop); document.body.classList.remove('m-sheet-open'); };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const drag = useRef(null);
  const touch = {
    onTouchStart: e => { if (!e.target.closest('.m-grab,.m-sh-head')) return; drag.current = { y: e.touches[0].clientY, dy: 0 }; sh.current.classList.add('dragging'); },
    onTouchMove: e => { const d = drag.current; if (!d) return; d.dy = Math.max(0, e.touches[0].clientY - d.y); sh.current.style.transform = `translateY(${d.dy}px)`; },
    onTouchEnd: () => { const d = drag.current; if (!d) return; drag.current = null; sh.current.classList.remove('dragging'); sh.current.style.transform = ''; if (d.dy > 90) close(); }
  };
  const keys = e => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    if (e.key === 'Tab') {
      const f = [...sh.current.querySelectorAll('button,input,a,[tabindex]')].filter(x => !x.disabled && x.offsetParent); if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  };
  const x = <button className="m-sh-x" aria-label={'Close ' + (label || title).toLowerCase()} onClick={() => close()}><Icon name="x" className="" /></button>;
  return createPortal(<>
    <div className={'m-backdrop' + (inn ? ' in' : '')} onClick={() => close()} />
    <section ref={sh} className={'m-sheet' + (cls ? ' ' + cls : '') + (inn ? ' in' : '')} role="dialog" aria-modal="true" aria-label={label || title} onKeyDown={keys} onFocus={onFocusIn} {...touch}>
      <div className="m-grab" aria-hidden="true" />
      <div className="m-sh-head"><h2>{title}</h2>{extra ? <span style={{ display: 'flex', gap: 4, alignItems: 'center' }}>{extra(close)}{x}</span> : x}</div>
      <div className={'m-sh-body' + (bodyCls ? ' ' + bodyCls : '')}>{typeof children === 'function' ? children(close) : children}</div>
      {foot && <div className="m-sh-foot">{foot(close)}</div>}
    </section>
  </>, document.body);
}
