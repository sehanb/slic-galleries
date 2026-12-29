import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import { fmt } from '../utils/format.js';

/* The shared filter toolbar (segments that open selection panels) used by the Events page, Gallery, event galleries and
   competition directories. One page-level `active` value means only one panel is ever open. */

export const SORTS = [['featured', 'Featured first', 'star'], ['newest', 'Newest first', 'down'], ['oldest', 'Oldest first', 'up'], ['event', 'Event name A–Z', 'az']];

/** A panel item: { id, label, count, on, disabled, icon, thumb }. A group: { key, title, all?, items }. */
export function SelPanel({ id, icon, title, sub, search, cols = 4, nav, groups, onPick, onClose }) {
  const [q, setQ] = useState(''), [navKey, setNav] = useState('');
  const input = useRef(null), list = useRef(null);
  const qq = q.trim().toLowerCase();
  useEffect(() => { (input.current || list.current?.querySelector('.fp-item.on') || list.current?.querySelector('.fp-item'))?.focus({ preventScroll: true }); }, []);
  const shown = groups(navKey).filter(g => !nav || !navKey || g.key === navKey)
    .map(g => ({ ...g, items: g.items.filter(it => !qq || it.label.toLowerCase().includes(qq) || (g.title || '').toLowerCase().includes(qq)) }))
    .filter(g => g.items.length || (g.all && !qq));
  const item = it => <button key={it.id} className={'fp-item ' + (it.on ? 'on' : '')} disabled={it.disabled} role="option" aria-selected={!!it.on} onClick={() => onPick(it.id)}>
    {it.thumb ? <img className="fp-thumb" src={it.thumb} alt="" /> : it.icon ? <Icon name={it.icon} className="ic fp-ic" /> : null}
    <span className="fp-name">{it.label}</span><b className="fp-count">{it.count ? fmt(it.count) : '—'}</b>{it.on && <Icon name="check" className="ic fp-check" />}</button>;
  return <div className={`fp-panel fp-${id}`} role="dialog" aria-label={title}>
    <div className="fp-head"><Icon name={icon} className="ic fp-head-ic" /><div className="fp-title"><h3>{title}</h3><small>{sub}</small></div>
      <label className="fp-search"><Icon name="search" /><input ref={input} placeholder={search} value={q} aria-label={search} onChange={e => setQ(e.target.value)} />
        <button className="fp-clear-q" aria-label="Clear search" hidden={!q} onClick={() => { setQ(''); input.current.focus(); }}><Icon name="x" /></button></label>
      <button className="fp-close" aria-label="Close" onClick={onClose}><Icon name="x" /></button></div>
    <div className={'fp-body ' + (nav ? '' : 'no-nav')}>
      {nav && <nav className="fp-nav">{nav.map(n => <button key={n.key} className={n.key === navKey ? 'on' : ''} onClick={() => setNav(n.key)}><span>{n.label}</span><b>{n.count}</b></button>)}</nav>}
      <div className="fp-list" role="listbox" ref={list}>
        {shown.length ? shown.map(g => <div className="fp-group" key={g.key}>{g.title && <h4>{g.title}</h4>}
          <div className="fp-grid" style={{ '--cols': cols }}>{g.all && !qq && item(g.all)}{g.items.map(item)}</div></div>)
          : <p className="fp-empty">Nothing matches “{q}”.</p>}
      </div>
    </div>
  </div>;
}

export const SortPanel = ({ value, onPick }) => <div className="fp-panel fp-sort fp-menu" role="listbox" aria-label="Sort">
  {SORTS.map(([k, l, ic]) => <button key={k} className={'fp-item ' + (value === k ? 'on' : '')} role="option" aria-selected={value === k} onClick={() => onPick(k)}>
    <Icon name={ic} className="ic fp-ic" /><span className="fp-name">{l}</span>{value === k && <Icon name="check" className="ic fp-check" />}</button>)}
</div>;

/** One-level list (Events page / competition directories: year, month, category). */
export const SimplePanel = ({ k, title, sub, options, label = v => v, allLabel, cols, count, value, onPick, onClose }) =>
  <SelPanel id={k} icon={k} title={title} sub={sub + ' · counts reflect the other filters'} search="Search" cols={cols} onPick={onPick} onClose={onClose}
    groups={() => [{ key: '*', all: { id: '', label: allLabel, icon: k, count: count(''), on: !value },
      items: options.map(v => { const c = count(v); return { id: v, label: label(v), icon: k, count: c, disabled: !c, on: value === v }; }) }]} />;

/* segments: [{ key, label, value, on }]; panels: the panel keys this bar hosts (default: its segments); panel(key) renders it;
   active / setActive are the page's.
   lead / end: extra toolbar content (status switch, count, Clear all). */
export function FilterBar({ segments, panels, active, setActive, panel, onClear, lead, end, label = 'Gallery filters', hostId, className = 'gf-wrap' }) {
  const host = useRef(null);
  const mine = !!active && (panels || segments.map(s => s.key)).includes(active);
  // outside click / Escape close the open panel (the selection is kept)
  useEffect(() => {
    if (!mine) return;
    const out = e => { if (!host.current?.contains(e.target)) setActive(null); };
    const key = e => { if (e.key === 'Escape') { const k = active; setActive(null); host.current?.querySelector(`[data-seg="${k}"] .gfs-t`)?.focus(); } };
    document.addEventListener('click', out); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('click', out); document.removeEventListener('keydown', key); };
  }, [mine, active, setActive]);
  // keep the floating panel inside the viewport, below the sticky header
  useLayoutEffect(() => {
    const p = host.current?.querySelector('.fp-panel'); if (!p || innerWidth <= 760) return;
    const seg = host.current.querySelector(`[data-seg="${active}"]`), bar = host.current.querySelector('.gfs-bar');
    if (p.classList.contains('fp-menu') && seg) p.style.left = Math.max(0, Math.min(seg.offsetLeft, host.current.clientWidth - 280)) + 'px';
    const hh = document.querySelector('.site-header')?.offsetHeight || 72;
    let room = innerHeight - bar.getBoundingClientRect().bottom - 20;
    if (room < 340) { scrollBy(0, Math.min(340 - room, host.current.getBoundingClientRect().top - hh - 12)); room = innerHeight - bar.getBoundingClientRect().bottom - 20; }
    if (!p.classList.contains('fp-menu')) p.style.maxHeight = Math.max(260, Math.min(420, room)) + 'px';
  }, [active]);
  const keys = e => {   // arrow keys move between options
    if (!['ArrowDown', 'ArrowUp'].includes(e.key) || !active) return;
    const items = [...host.current.querySelectorAll('.fp-item:not([disabled])')]; if (!items.length) return;
    e.preventDefault(); const i = items.indexOf(document.activeElement);
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
  };
  const anyOn = segments.some(s => s.on);
  return <div className={className} id={hostId} ref={host} onKeyDown={keys}>
    <div className="gfs-bar" role="toolbar" aria-label={label}>{lead}
      {segments.map(s => <div key={s.key} className={`gfs ${s.on ? 'on' : ''} ${active === s.key ? 'open' : ''}`} data-seg={s.key}>
        <button className="gfs-t" aria-expanded={active === s.key} aria-haspopup="dialog" onClick={() => setActive(active === s.key ? null : s.key)}>
          <Icon name={s.key} /><span className="gfs-txt"><span className="gfs-l">{s.label}</span><span className="gfs-v">{s.value}</span></span><span className="gf-chev" /></button>
        {s.on && <button className="gfs-x" aria-label={'Clear ' + s.label} onClick={() => onClear(s.key)}><Icon name="x" /></button>}
      </div>)}
      {end ? end(anyOn) : null}
    </div>
    {mine && panel(active)}
  </div>;
}

export const ClearAll = ({ onClick, text = 'Clear all' }) => <div className="gfs-end"><button className="gfs-reset" onClick={onClick}><Icon name="reset" />{text}</button></div>;
