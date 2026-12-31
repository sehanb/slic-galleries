import { HeroBanner, TitleText } from '../components/Heading.jsx';
import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { COMP_TYPES } from './theme.js';
import { useCompTypes, useNav } from './data.js';
import ContactFloatingMenu from './ContactFloatingMenu.jsx';
import { HeaderSearch } from './SmartSearch.jsx';
import { AnniversaryBranding } from '../components/AnniversaryBranding.jsx';

/* Site header (desktop navigation with the Competitions menu, search, mobile menu) and footer. */
const ITEMS = [['Home', '/'], ['Events', '/events'], ['Gallery', '/gallery'], ['Competitions', null]];

export function Header({ active, search }) {
  const [dd, setDd] = useState(false), [menu, setMenu] = useState(false), ddRef = useRef(null);
  const navigate = useNavigate();
  const types = useCompTypes() || [], comps = types.map(k => COMP_TYPES[k]);
  const nav = useNav();
  // no public competitions → no Competitions item; no published, listed events → no Events item (shown until known)
  const items = ITEMS.filter(([n, to]) => (to || comps.length) && (n !== 'Events' || nav?.events !== false));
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

  return <>
    <header className="site-header">
      <Link className="brand" to="/"><img className="logo" src="/media/branding/slic-logo.png" alt="SLIC General" /><span className="sep" />
        <AnniversaryBranding size="header" /></Link>
      <nav className="nav">{items.map(([n, to]) => to
        ? <Link key={n} to={to} className={n === active ? 'on' : ''}>{n}</Link>
        : <div key={n} ref={ddRef} className={'nav-dd' + (n === active ? ' on' : '') + (dd ? ' open' : '')}>
            <button type="button" className={'nav-dd-t' + (n === active ? ' on' : '')} aria-haspopup="true" aria-expanded={dd} onClick={() => setDd(!dd)}>{n}<span className="nav-dd-chev" aria-hidden="true" /></button>
            <div className="nav-dd-menu" role="menu">{comps.map(t =>
              <Link key={t.route} role="menuitem" to={t.route} onClick={() => setDd(false)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: t.icon }} />
                <span><b>{t.label}</b><small>{t.desc}</small></span></Link>)}</div>
          </div>)}</nav>
      <HeaderSearch pageSearch={search} />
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
  <p className="footer-credit">Developed by SLIC General IT Team</p>
</footer>;

/** Page title band (same design as the home band). Theme colours come from the data or default to the anniversary look. */
export function PageHero(o) {
  const name = (o.pre || '') + (o.hi || '') + (o.post || '');
  // record pages: the name stays the browser title and the page heading (visually hidden when a header image is shown alone)
  useEffect(() => { if (!o.docTitle || !name) return; const before = document.title; document.title = name + ' · SLIC General Galleries'; return () => { document.title = before; }; }, [o.docTitle, name]);
  if (o.banner) return <section className={'page-hero hero-img' + (o.cls ? ' ' + o.cls : '')} style={{ '--hero-bg': o.banner.bg }}>
    {o.back && <Link className="hero-back" to={o.back[0]}>← {o.back[1]}</Link>}
    {name && <h1 className="sr-only">{name}</h1>}
    <HeroBanner b={o.banner} alt={name} />
    {o.children}
  </section>;
  return <section className={'page-hero' + (o.cls ? ' ' + o.cls : '')} style={o.bg ? { '--hero-bg': o.bg } : undefined}>
    {o.back && <Link className="hero-back" to={o.back[0]} style={o.subC ? { color: o.subC } : undefined}>← {o.back[1]}</Link>}
    {o.hideText && name && <h1 className="sr-only">{name}</h1>}
    {!o.hideText && <><div className="eyebrow" style={o.eye ? { color: o.eye } : undefined}>{o.eyebrow}</div>
    <h1 style={o.title ? { color: o.title } : undefined}><TitleText pre={o.pre} hi={o.hi} post={o.post} hiC={o.hiC} /></h1></>}
    {o.sub && !o.hideText && <p style={o.subC ? { color: o.subC } : undefined}>{o.sub}</p>}
    {o.meta?.length > 0 && !o.hideText && <div className="hero-meta" style={o.subC ? { color: o.subC } : undefined}>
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
