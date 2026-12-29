import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { COMP_TYPES } from './theme.js';
import { hiStyle } from '../utils/format.js';
import { useCompTypes } from './data.js';
import ContactFloatingMenu from './ContactFloatingMenu.jsx';

/* Site header (desktop navigation with the Competitions menu, search, mobile menu) and footer. */
const ITEMS = [['Home', '/'], ['Events', '/events'], ['Gallery', '/gallery'], ['Competitions', null]];

export function Header({ active, search }) {
  const [dd, setDd] = useState(false), [menu, setMenu] = useState(false), ddRef = useRef(null);
  const navigate = useNavigate();
  const types = useCompTypes() || [], comps = types.map(k => COMP_TYPES[k]);
  const items = ITEMS.filter(([, to]) => to || comps.length);   // no public competitions → no Competitions item at all
  useEffect(() => {
    if (!dd) return;
    const out = e => { if (!ddRef.current?.contains(e.target)) setDd(false); };
    const key = e => {
      const items = [...ddRef.current.querySelectorAll('a')], i = items.indexOf(document.activeElement);
      if (e.key === 'Escape') { setDd(false); ddRef.current.querySelector('.nav-dd-t').focus(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
    };
    document.addEventListener('click', out); document.addEventListener('keydown', key);
    ddRef.current.querySelector('a')?.focus({ preventScroll: true });
    return () => { document.removeEventListener('click', out); document.removeEventListener('keydown', key); };
  }, [dd]);

  const submit = e => {
    e.preventDefault();
    if (search) search.onSubmit(e.currentTarget.q.value); else navigate('/gallery');
  };
  return <>
    <header className="site-header">
      <Link className="brand" to="/"><img className="logo" src="/media/branding/slic-logo.png" alt="SLIC General" /><span className="sep" />
        <img className="anniv" src="/media/branding/anniv65.png" alt="65th Anniversary — Years of Trust, Protection and Progress" /></Link>
      <nav className="nav">{items.map(([n, to]) => to
        ? <Link key={n} to={to} className={n === active ? 'on' : ''}>{n}</Link>
        : <div key={n} ref={ddRef} className={'nav-dd' + (n === active ? ' on' : '') + (dd ? ' open' : '')}>
            <button type="button" className={'nav-dd-t' + (n === active ? ' on' : '')} aria-haspopup="true" aria-expanded={dd} onClick={() => setDd(!dd)}>{n}<span className="nav-dd-chev" aria-hidden="true" /></button>
            <div className="nav-dd-menu" role="menu">{comps.map(t =>
              <Link key={t.route} role="menuitem" to={t.route} onClick={() => setDd(false)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: t.icon }} />
                <span><b>{t.label}</b><small>{t.desc}</small></span></Link>)}</div>
          </div>)}</nav>
      <form className="search" onSubmit={submit}>
        <input name="q" type={search ? 'search' : 'text'} placeholder={search?.placeholder || 'Search events, branches, photos…'} aria-label="Search"
          {...(search ? { value: search.value, onChange: e => search.onChange(e.target.value) } : {})} />
        <button className="go" aria-label="Search" />
      </form>
      <button className="burger" aria-label="Menu" onClick={() => setMenu(!menu)}><span /><span /><span /></button>
    </header>
    <nav className={'mobile-nav' + (menu ? ' open' : '')} onClick={e => e.target.closest('a') && setMenu(false)}>
      {items.map(([n, to]) => to
        ? <Link key={n} to={to} className={n === active ? 'on' : ''}>{n}</Link>
        : [<span key="g" className={'m-group' + (n === active ? ' on' : '')}>Competitions</span>,
           ...comps.map(t => <Link key={t.route} className="m-sub" to={t.route}>{t.label}</Link>)])}
    </nav>
  </>;
}

export const Footer = () => <footer className="site-footer">
  <img className="footer-waves" src="/media/branding/home-footer-waves.svg" alt="" />
  <img className="footer-skyline" src="/media/branding/home-footer-skyline.svg" alt="SLIC building and Sri Lankan landmarks" />
  <ContactFloatingMenu />
  <p className="footer-credit"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m8 7-5 5 5 5M16 7l5 5-5 5" /></svg>Developed by SLIC General IT Team</p>
</footer>;

/** Page title band (same design as the home band). Theme colours come from the data or default to the anniversary look. */
export function PageHero(o) {
  return <section className={'page-hero' + (o.cls ? ' ' + o.cls : '')} style={o.bg ? { '--hero-bg': o.bg } : undefined}>
    {o.back && <Link className="hero-back" to={o.back[0]} style={o.subC ? { color: o.subC } : undefined}>← {o.back[1]}</Link>}
    <div className="eyebrow" style={o.eye ? { color: o.eye } : undefined}>{o.eyebrow}</div>
    <h1 style={o.title ? { color: o.title } : undefined}>{o.pre || ''}<em style={hiStyle(o.hiC)}>{o.hi || ''}</em>{o.post || ''}</h1>
    {o.sub && <p style={o.subC ? { color: o.subC } : undefined}>{o.sub}</p>}
    {o.meta?.length > 0 && <div className="hero-meta" style={o.subC ? { color: o.subC } : undefined}>
      {o.meta.map((m, i) => <Fragment key={i}>{i > 0 && <span className="dia" />}{m}</Fragment>)}</div>}
    {o.children}
  </section>;
}

/** Empty / error state in the existing style. */
export const Empty = ({ icon = 'album', title, text, children }) =>
  <div className="gf-empty">{icon && <Icon name={icon} />}<h3>{title}</h3>{text && <p>{text}</p>}{children}</div>;

/** Body classes the static site set per route (full-screen home layout, gallery page, …). */
export function useBodyClass(...names) {
  const key = names.filter(Boolean).join(' ');
  useEffect(() => {
    const list = key.split(' ').filter(Boolean);
    document.body.classList.add(...list);
    return () => document.body.classList.remove(...list);
  }, [key]);
}

/** Scroll to the top on every page change (as the static router did). */
export function ScrollTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}

/** Phones: the applied filters as removable chips (or "No filters applied") and a Filter button that opens the search sheet. */
export function MobileSummary({ tags, onRemove, onFilter }) {
  return <div className="m-summary">
    {tags.length ? <div className="m-chips">{tags.map(([k, t]) => <span key={k} className="m-tag">{t}
      <button aria-label={'Remove ' + t} onClick={() => onRemove(k)}><Icon name="x" className="" /></button></span>)}</div> : <span className="m-none">No filters applied</span>}
    <button className="m-filter" aria-haspopup="dialog" onClick={onFilter}><Icon name="filter" className="" />Filter</button>
  </div>;
}
