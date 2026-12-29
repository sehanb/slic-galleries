import { Link } from 'react-router-dom';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { P } from './icons.js';

/* Admin UI building blocks (same markup and classes as the static admin): icons, status pills, page header, thumbnails,
   toasts and confirmation dialogs. */

/** <Ic n="events" s={18} /> — the admin's outline icons. */
export const Ic = ({ n, s = 18 }) => <svg className="ai" width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
  strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: P[n] || '' }} />;

const TONE = { Open: 'ok', Upcoming: 'info', Closed: 'mute', Draft: 'mute', Published: 'ok', Unpublished: 'warn', Archived: 'mute', Pending: 'warn', Approved: 'ok', Rejected: 'bad', 'Draft changes': 'warn' };
export const Pill = ({ s, tone }) => <span className={'a-pill a-' + (tone || TONE[s] || 'mute')}>{s}</span>;
export const Chip = ({ children, tone = '' }) => <span className={'a-hchip ' + tone}>{children}</span>;
export const Empty = ({ children }) => <div className="a-empty">{children}</div>;

const thumbOf = u => u.replace(/(\.[a-z0-9]+)$/i, '-t$1');
/** Record thumbnail (cover): the small copy when there is one, else the photograph itself. */
export const Thumb = ({ src, cls = 'a-thumb' }) => src
  ? <span className={cls}><div className="ph"><img src={thumbOf(src)} alt="" loading="lazy" decoding="async"
      onError={e => { if (!e.currentTarget.dataset.full) { e.currentTarget.dataset.full = 1; e.currentTarget.src = src; } }} /></div></span>
  : <span className={cls + ' none'}><Ic n="image" /></span>;

/** AdminPageHeader: icon (or back button), title once, optional chip, actions on the right. */
export const Head = ({ title, icon = 'dashboard', back, chip, actions }) => <header className="a-head">
  {back ? <Link className="a-iback" to={back} aria-label="Back" title="Back"><Ic n="back" /></Link> : <span className="a-head-ic" aria-hidden="true"><Ic n={icon} s={19} /></span>}
  <h1>{title}</h1>{chip && <span className="a-head-chip">{chip}</span>}{actions && <div className="a-actions">{actions}</div>}</header>;

/* ---------- toasts + confirmation dialogs (one provider for the admin section) ---------- */
const Ctx = createContext(null);
export const useUi = () => useContext(Ctx);

export function UiProvider({ children }) {
  const [toast, setToast] = useState(null), [dialog, setDialog] = useState(null), timer = useRef(0);
  const show = useCallback((msg, tone = 'ok') => {
    clearTimeout(timer.current); setToast({ msg, tone, in: true });
    timer.current = setTimeout(() => setToast(t => t && { ...t, in: false }), 4200);
  }, []);
  /** confirm(title, body, okLabel, tone, input?) → Promise<false | true | input value>; input = { value, render(value, set) }. */
  const confirm = useCallback((title, body, ok = 'Confirm', tone = '', input) => new Promise(res => setDialog({ title, body, ok, tone, input, res })), []);
  return <Ctx.Provider value={{ toast: show, confirm }}>{children}
    <div id="aToast" role="status" className={toast ? `a-toast a-${toast.tone}${toast.in ? ' in' : ''}` : ''}>{toast?.msg}</div>
    {dialog && <Dialog {...dialog} close={v => { setDialog(null); dialog.res(v); }} />}
  </Ctx.Provider>;
}

function Dialog({ title, body, ok, tone, input, close }) {
  const okBtn = useRef(null), [val, setVal] = useState(input?.value ?? '');
  useEffect(() => {
    const key = e => e.key === 'Escape' && close(false);
    document.addEventListener('keydown', key); okBtn.current?.focus();
    return () => document.removeEventListener('keydown', key);
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  return createPortal(<div className="a-modal-bg adm" onClick={e => e.target === e.currentTarget && close(false)}>
    <div className="a-modal" role="dialog" aria-modal="true" aria-labelledby="amT"><h3 id="amT">{title}</h3>
      <div className="a-modal-body">{body}{input && input.render(val, setVal)}</div>
      <div className="a-modal-act">{ok !== 'Close' && <button className="a-btn ghost" onClick={() => close(false)}>Cancel</button>}
        <button className={'a-btn ' + tone} ref={okBtn} onClick={() => close(input ? val : true)}>{ok}</button></div></div>
  </div>, document.body);
}

/** AdminDropdown (ADM.dd): a button + listbox; more than 8 options adds a search box. opts: [[value, label]]. */
export function Dd({ k, icon, allLabel, opts, value, noAll, on, onChange, sec }) {
  const O = noAll ? opts : [['', allLabel], ...opts], cur = (O.find(o => String(o[0]) === String(value ?? '')) || O[0] || ['', allLabel])[1];
  const [open, setOpen] = useState(false), [q, setQ] = useState(''), [up, setUp] = useState(false);
  const root = useRef(null), list = useRef(null);
  useEffect(() => {
    if (!open) return;
    const out = e => !root.current?.contains(e.target) && setOpen(false);
    document.addEventListener('click', out);
    const l = list.current, b = l.getBoundingClientRect();
    setUp(b.bottom > innerHeight - 8 && root.current.getBoundingClientRect().top > b.height + 16);
    (l.querySelector('input') || l.querySelector('[aria-selected="true"]') || l.querySelector('li'))?.focus({ preventScroll: true });
    return () => document.removeEventListener('click', out);
  }, [open]);
  const pick = v => { setOpen(false); setQ(''); root.current.querySelector('.a-dd-b').focus(); onChange(v); };
  const keys = e => {
    const L = [...root.current.querySelectorAll('li:not([hidden])')], i = L.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!open) return setOpen(true); (L[i + (e.key === 'ArrowDown' ? 1 : -1)] || L[0])?.focus(); }
    else if (e.key === 'Escape' || e.key === 'Tab') { setOpen(false); }
    else if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('li')) { e.preventDefault(); pick(e.target.dataset.v); }
    else if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); const f = L[0]; f && pick(f.dataset.v); }
  };
  const items = <ul className={O.length > 8 ? 'a-dd-ul' : 'a-dd-l'} role="listbox" aria-label={allLabel} hidden={O.length <= 8 && !open} ref={O.length > 8 ? undefined : list}>
    {O.map(([v, t]) => <li key={v} role="option" tabIndex={-1} data-v={v} aria-selected={String(v) === String(value ?? '')} hidden={!!q && !String(t).toLowerCase().includes(q.toLowerCase())}
      onClick={() => pick(v)}><Ic n="check" s={14} /><span>{t}</span></li>)}</ul>;
  return <div ref={root} className={'a-dd' + ((value && !noAll) || on ? ' on' : '') + (open ? ' open' : '') + (up ? ' up' : '')} data-dd={k} data-sec={sec} onKeyDown={keys}>
    <button type="button" className="a-dd-b" aria-haspopup="listbox" aria-expanded={open} title={allLabel} onClick={() => setOpen(!open)}><Ic n={icon} s={15} /><span>{cur}</span><Ic n="down" s={14} /></button>
    {O.length > 8 ? <div className="a-dd-l a-dd-s" hidden={!open} ref={list}><label className="a-dd-find"><Ic n="search" s={14} />
      <input type="search" placeholder="Search" aria-label={'Search ' + allLabel} value={q} onChange={e => setQ(e.target.value)} /></label>{items}</div> : items}
  </div>;
}

/** AdminSearchField with its clear (×) button. */
export const Search = ({ value, onChange, placeholder }) => <label className="a-search"><Ic n="search" s={16} />
  <input value={value} placeholder={placeholder} aria-label={placeholder} onChange={e => onChange(e.target.value)} />
  {value && <button type="button" className="a-sx" aria-label="Clear search" onClick={() => onChange('')}><Ic n="x" s={14} /></button>}</label>;
