import { useEffect, useId, useRef, useState } from 'react';
import { contactUrl } from './contact.js';

/* "Get in touch" — a floating button anchored to the public footer that opens the official social contact links
   (desktop: upward arc; phones: compact upward stack with labels). Links come only from contact.js; unconfigured
   options are hidden, and with none configured nothing renders. No chat service, tracking or icon library. */
const P = { fill: 'currentColor' };
const ICONS = {
  facebook: <path {...P} d="M13.6 21.5v-7.7h2.6l.4-3h-3V8.9c0-.9.3-1.5 1.5-1.5h1.6V4.7c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H7.9v3h2.6v7.7z" />,
  instagram: <g fill="none" stroke="currentColor" strokeWidth="1.9"><rect x="3.5" y="3.5" width="17" height="17" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.2" cy="6.8" r=".6" fill="currentColor" stroke="none" /></g>,
  messenger: <><path {...P} d="M12 2.8c-5.2 0-9.2 3.8-9.2 8.9 0 2.7 1.1 5 2.9 6.6.2.1.2.3.2.5l.1 1.6c0 .5.6.8 1 .6l1.8-.8c.2-.1.3-.1.5 0 .8.2 1.7.3 2.7.3 5.2 0 9.2-3.8 9.2-8.9S17.2 2.8 12 2.8z" />
    <path fill="#7A4DFF" d="m6.5 14.3 2.7-4.3c.4-.7 1.4-.9 2-.4l2.2 1.6c.2.2.5.2.7 0l2.9-2.2c.4-.3.9.2.6.6l-2.7 4.3c-.4.7-1.4.9-2 .4l-2.2-1.6c-.2-.2-.5-.2-.7 0l-2.9 2.2c-.4.3-.9-.2-.6-.6z" /></>,
  whatsapp: <><path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" d="M4.2 19.8l1.1-3.9A8.3 8.3 0 1 1 8.4 19z" />
    <path {...P} d="M9.3 7.9c-.2-.4-.4-.4-.6-.4h-.5c-.2 0-.5.1-.7.3-.2.3-.9.9-.9 2.1s.9 2.4 1 2.6c.1.2 1.8 2.8 4.4 3.8 2.1.8 2.6.7 3 .6.5 0 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.2-.2-.5-.3l-1.7-.8c-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1-.3-.1-1.1-.4-2-1.2-.8-.7-1.3-1.5-1.4-1.8-.2-.3 0-.4.1-.5l.4-.4.2-.4v-.4z" /></>,
};
const OPTIONS = [['facebook', 'Facebook'], ['instagram', 'Instagram'], ['messenger', 'Messenger'], ['whatsapp', 'WhatsApp us']];
const Svg = ({ children }) => <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">{children}</svg>;

export default function ContactFloatingMenu() {
  const items = OPTIONS.map(([k, label]) => ({ k, label, url: contactUrl(k) })).filter(x => x.url);
  const [open, setOpen] = useState(false), root = useRef(null), main = useRef(null), id = useId();
  useEffect(() => {
    if (!open) return;
    const out = e => { if (!root.current?.contains(e.target)) setOpen(false); };
    const key = e => { if (e.key === 'Escape') { setOpen(false); main.current?.focus(); } };
    document.addEventListener('pointerdown', out); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', key); };
  }, [open]);
  // the breathing glow only runs while the button is on screen
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = root.current; if (!el || typeof IntersectionObserver !== 'function') return;
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0 }); io.observe(el); return () => io.disconnect();
  }, [items.length]);
  if (!items.length) return null;
  // "Get in touch  (icon)": the label sits left of the button; the social options fan out from the button itself
  return <div className={'cfm' + (open ? ' open' : '') + (seen ? '' : ' idle')} ref={root} style={{ '--n': items.length }}>
    <span className="cfm-label" aria-hidden="true" onClick={() => setOpen(!open)}>Get in touch</span>
    <div className="cfm-btn">
      <ul className="cfm-list" id={id} aria-label="Contact SLIC General">
        {items.map((x, i) => <li key={x.k} className={'cfm-i cfm-' + x.k} style={{ '--i': i }}>
          <a href={x.url} target="_blank" rel="noopener noreferrer" aria-label={`${x.label} (opens in a new tab)`} onClick={() => setOpen(false)}><Svg>{ICONS[x.k]}</Svg></a>
          <span className="cfm-tip" aria-hidden="true">{x.label}</span></li>)}
      </ul>
      <button type="button" ref={main} className="cfm-main" aria-expanded={open} aria-controls={id} aria-label={open ? 'Close contact options' : 'Get in touch'} onClick={() => setOpen(!open)}>
        <span className="cfm-ic"><Svg>{open ? <path fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
          : <><path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" d="M12 4.2c4.7 0 8.5 3.2 8.5 7.2s-3.8 7.2-8.5 7.2c-1.1 0-2.1-.2-3.1-.5l-3.6 1.6c-.4.2-.8-.2-.7-.6l.7-2.9C3.9 15 3.5 13.3 3.5 11.4c0-4 3.8-7.2 8.5-7.2z" />
            <circle cx="8.4" cy="11.4" r="1.1" fill="currentColor" /><circle cx="12" cy="11.4" r="1.1" fill="currentColor" /><circle cx="15.6" cy="11.4" r="1.1" fill="currentColor" /></>}</Svg></span>
      </button>
    </div>
  </div>;
}
