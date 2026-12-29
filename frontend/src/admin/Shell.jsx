import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../services/api.js';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { pendingOf, useRecords } from './store.js';
import { Ic, useUi } from './ui.jsx';
import { mayOpen } from './access.js';

/* AdminSidebar + page shell (desktop / tablet) and the phone bottom bar with its "More" sheet.
   Two levels at most: Events › (All Events, Event Approvals) · Competitions › (Open, Internal, Competition Approvals). Accordion
   groups (one open at a time); the group holding the current page opens automatically. Collapsed rail shows fly-outs. */
const ROLES = { super_admin: 'Super Administrator', admin: 'System Administrator', manager: 'Event or Competition Manager', reviewer: 'Reviewer or Judge', publisher: 'Publisher' };
const NAV = recs => [['Dashboard', 'dashboard', 'dashboard'],
  ['Events', '', 'events', null, [['All Events', 'events', 'list'], ['Event Approvals', 'approvals/events', 'check', pendingOf(recs, 'event')]]],
  ['Competitions', '', 'competitions', null, [['Open Competitions', 'competitions?f=open', 'user'], ['Internal Competitions', 'competitions?f=internal', 'homepage'],
    ['Competition Approvals', 'approvals/competitions', 'award', pendingOf(recs, 'competition')]]],
  ['Upload Media', 'upload', 'upload'], ['Website Content', 'homepage', 'homepage'], ['Settings', 'settings', 'settings']];
const THEME = { dashboard: ['dash', 'dashboard'], events: ['events', 'events'], 'approvals/events': ['evappr', 'check'], 'competitions?f=open': ['open', 'competitions'],
  'competitions?f=internal': ['internal', 'user'], competitions: ['open', 'competitions'], 'approvals/competitions': ['compappr', 'award'], upload: ['upload', 'upload'],
  homepage: ['home', 'homepage'], settings: ['settings', 'settings'] };
const ROLE_ORDER = ['super_admin', 'admin', 'manager', 'reviewer', 'publisher'];
const initialsOf = n => String(n || '').replace(/^\d+\s*-\s*/, '').split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase();
const LS = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* preference only */ } } };
const short = n => n > 99 ? '99+' : n;

/** The sidebar entry the current page belongs to (workspaces and detail pages map to their list / approval page). */
export function navRoute(pathname, search, recs) {
  const p = pathname.replace(/^\/admin\/?/, '').split('/').map(decodeURIComponent), f = new URLSearchParams(search).get('f');
  if (p[0] === 'approvals') return /^competition/.test(p[1] || '') ? 'approvals/competitions' : 'approvals/events';
  if (p[0] === 'events' || (p[0] === 'create' && p[1] === 'event')) return 'events';
  if (p[0] === 'competitions' || p[0] === 'create') {
    const r = p[0] === 'competitions' && p[1] && (recs || []).find(x => x.kind === 'competition' && x.id === p[1]);
    const t = r ? r.ctype : p[0] === 'create' ? (['open', 'internal'].includes(p[1]) ? p[1] : '') : f;
    return ['open', 'internal'].includes(t) ? 'competitions?f=' + t : 'competitions';
  }
  return p[0] || 'dashboard';
}
export const usePageTheme = () => { const { pathname, search } = useLocation(); const [recs] = useRecords(); const cur = navRoute(pathname, search, recs); return (THEME[cur] || THEME.dashboard); };

export default function Shell({ section, children }) {
  const { user, signOut, can } = useAuth();
  const { confirm } = useUi();
  const [recs] = useRecords();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const cur = navRoute(pathname, search, recs);
  // only what this person may open: leaves by their route, groups keep their allowed children (a group with none disappears)
  const ok = r => mayOpen(r, can);
  const nav = NAV(recs).map(g => g[4] ? [...g.slice(0, 4), g[4].filter(k => ok(k[1]))] : g).filter(g => g[4] ? g[4].length > 0 : ok(g[1]));
  const grp = nav.find(g => g[4] && (g[4].some(k => k[1] === cur) || g[2] === cur.split('?')[0]));
  const [open, setOpen] = useState(() => LS.get('slic.admin.navGroup') || '');
  const [collapsed, setCollapsed] = useState(true);   // always starts as the icon rail; expands only on request
  const [fly, setFly] = useState(''), [navOpen, setNavOpen] = useState(false), [more, setMore] = useState(false), [acct, setAcct] = useState(null);
  const me = useMe(user);
  useEffect(() => { if (grp) { setOpen(grp[0]); LS.set('slic.admin.navGroup', grp[0]); } }, [grp?.[0]]);   // visiting a section opens its group
  useEffect(() => { setNavOpen(false); setMore(false); }, [pathname, search]);
  useEffect(() => { if (!fly) return; const out = e => !e.target.closest('.a-ng') && setFly(''); document.addEventListener('click', out); return () => document.removeEventListener('click', out); }, [fly]);
  const logout = async () => { if (await confirm('Log out?', 'You will need your EPF number and password (or a new verification code) to sign in again.', 'Log out')) { await signOut(); navigate('/admin/login', { replace: true }); } };
  const myRoles = ROLE_ORDER.filter(r => (user?.roles || []).includes(r));
  const roleLine = myRoles.length ? ROLES[myRoles[0]] + (myRoles.length > 1 ? ` +${myRoles.length - 1} more` : '') : '';
  const initials = initialsOf(user?.name);
  const pend = pendingOf(recs);

  const leaf = ([n, r, i, b], sub) => { const on = r === cur;
    return <Link key={r} to={'/admin/' + r} className={(sub ? 'sub' : 'top') + (on ? ' on' : '')} data-tip={n} aria-current={on ? 'page' : undefined}>
      <Ic n={i} s={sub ? 15 : 18} /><span>{n}</span>{b ? <em className="a-badge" title={`${b} pending`}>{short(b)}</em> : null}</Link>; };
  const groupBtn = g => { const [n, , i, , kids] = g, isOpen = open === n, act = grp === g, sum = kids.reduce((s, k) => s + (k[3] || 0), 0);
    return <div key={n} className={'a-ng' + (isOpen ? ' open' : '') + (act ? ' act' : '') + (fly === n ? ' fly' : '')}>
      <button className="top" aria-expanded={isOpen} data-tip={n} onClick={() => {
        if (collapsed && innerWidth > 900) { setFly(fly === n ? '' : n); return; }
        const v = open === n ? '' : n; setOpen(v); LS.set('slic.admin.navGroup', v); }}>
        <Ic n={i} /><span>{n}</span>{sum ? <i className="a-ndot" title={`${sum} pending`} /> : null}<i className="a-chev"><Ic n="down" s={14} /></i></button>
      <div className="a-ng-c" role="group" aria-label={n}><div><b className="a-fly-h">{n}</b>{kids.map(k => leaf(k, 1))}</div></div></div>; };

  // phone bar: the allowed main tabs, then "More" only when the sheet has something to offer
  const moreItems = [['Competitions', 'competitions', 'competitions'], ['Website Content', 'homepage', 'homepage'], ['Settings', 'settings', 'settings']].filter(x => ok(x[1]));
  const tabs = [['Home', 'dashboard', 'dashboard'], ['Events', 'events', 'events'], ['Approvals', 'approvals/events', 'check'], ['Upload', 'upload', 'upload']].filter(x => ok(x[1]))
    .concat([['More', '', 'menu']]);   // also holds the account (profile, website, sign out)
  const inMore = moreItems.some(x => x[1] === section);
  return <div className={'adm' + (collapsed ? ' collapsed' : '') + (navOpen ? ' nav-open' : '')} data-pg={(THEME[cur] || THEME.dashboard)[0]}>
    <aside className="a-side" id="aSide" aria-label="Administration">
      <div className="a-brand"><img src="/media/branding/slic-logo.png" alt="SLIC General" /><span><b>Gallery Admin</b><small>SLIC General</small></span>
        <button className="a-collapse" aria-label={collapsed ? 'Expand menu' : 'Collapse menu'} aria-expanded={!collapsed} data-tip={collapsed ? 'Expand menu' : 'Collapse menu'}
          onClick={() => { setCollapsed(!collapsed); setFly(''); }}><Ic n={collapsed ? 'panelOpen' : 'panelClose'} s={20} /></button></div>
      <nav className="a-nav" aria-label="Main">{nav.map(g => g[4] ? groupBtn(g) : leaf(g))}</nav>
      <div className="a-side-foot">
        <a href="/" target="_blank" rel="noopener" className="a-visit" data-tip="Visit public website" aria-label="Visit public website (opens in a new tab)"><Ic n="globe" s={18} /><span>Visit website</span><Ic n="external" s={14} /></a>
        <button type="button" className={'a-acct' + (acct ? ' open' : '')} data-tip={user?.name} title={collapsed ? undefined : user?.name} aria-haspopup="dialog" aria-expanded={!!acct}
          onClick={e => setAcct(acct ? null : e.currentTarget.getBoundingClientRect())}>
          <i className="a-av">{initials}</i><span className="a-acct-t"><b>{user?.name}</b><small>{roleLine}</small></span><Ic n="down" s={16} /></button></div>
    </aside>
    {acct && <AccountPopover anchor={acct} me={me} user={user} roles={myRoles} initials={initials} onClose={() => setAcct(null)} onSignOut={() => { setAcct(null); logout(); }} />}
    <div className="a-scrim" onClick={() => setNavOpen(false)} />
    <div className="a-main"><header className="a-top"><button className="a-burger" aria-label="Open menu" onClick={() => setNavOpen(true)}><Ic n="menu" s={22} /></button></header>
      <main className="a-content" id="aContent">{children}</main></div>
    <nav className="a-mnav" aria-label="Main">{tabs.map(([t, r, i]) => r
      ? <Link key={t} to={'/admin/' + r} className={(section === r.split('/')[0] ? 'on' : '') + (r === 'upload' ? ' up' : '')} aria-current={section === r.split('/')[0] ? 'page' : undefined}>
          <span><Ic n={i} s={22} />{r.startsWith('approvals') && pend ? <em className="a-badge">{pend}</em> : null}</span>{t}</Link>
      : <button key={t} className={inMore ? 'on' : ''} aria-haspopup="dialog" onClick={() => setMore(true)}><span><Ic n={i} s={22} /></span>{t}</button>)}</nav>
    {more && <div className="a-sheet-bg adm-layer" onClick={e => (e.target === e.currentTarget || e.target.closest('a')) && setMore(false)}>
      <div className="a-sheet" role="dialog" aria-modal="true" aria-label="More"><i className="a-grab" />
        <div className="a-sheet-user"><i className="a-av">{initials}</i><span><b>{user?.name}</b><small>EPF {user?.epf_no}{me.unit ? ' · ' + me.unit : ''}</small>
          <span className="a-acct-roles">{myRoles.map(r => <em key={r} className={'a-rb r-' + r}>{ROLES[r]}</em>)}</span></span></div>
        {ok('approvals') && <details className="a-sheet-grp" open={section === 'approvals'}><summary><Ic n="check" s={20} />Approvals<i><Ic n="down" s={16} /></i></summary>
          <Link to="/admin/approvals/events" className="sub"><Ic n="photos" />Event Approvals</Link><Link to="/admin/approvals/competitions" className="sub"><Ic n="award" />Competition Approvals</Link></details>}
        {moreItems.map(([t, r, i]) => <Link key={r} to={'/admin/' + r}><Ic n={i} s={20} />{t}</Link>)}
        <a href="/" target="_blank" rel="noopener"><Ic n="globe" s={20} />Visit public website</a>
        <button className="a-signout" onClick={() => { setMore(false); logout(); }}><Ic n="logout" s={20} />Sign out</button></div></div>}
  </div>;
}

/** The signed-in person's branch / department names (from the employee directory; ids are in the session). */
function useMe(user) {
  const [me, setMe] = useState({ unit: '' });
  useEffect(() => { if (!user?.epf_no) return; let on = true;
    api.get('/api/employees?q=' + encodeURIComponent(user.epf_no)).then(L => { const e = (L || []).find(x => x.epf_no === user.epf_no); on && e && setMe({ unit: [e.branch, e.department].filter(Boolean).join(' · ') }); }, () => {});
    return () => { on = false; }; }, [user?.epf_no]);
  return me;
}

/** Account popover: full name, EPF, branch / department, roles, sign out. Placed beside the rail, kept inside the viewport. */
function AccountPopover({ anchor, me, user, roles, initials, onClose, onSignOut }) {
  const ref = useRef(null), [pos, setPos] = useState({ left: anchor.right + 10, top: anchor.top, vis: 'hidden' });
  useLayoutEffect(() => { const h = ref.current.offsetHeight, w = ref.current.offsetWidth;
    const left = Math.min(anchor.right + 10, innerWidth - w - 8), top = Math.max(8, Math.min(anchor.bottom - h, innerHeight - h - 8));
    setPos({ left, top, vis: 'visible' }); ref.current.querySelector('button')?.focus(); }, [anchor]);
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); const c = e => !ref.current?.contains(e.target) && !e.target.closest('.a-acct') && onClose();
    addEventListener('keydown', k); document.addEventListener('mousedown', c); return () => { removeEventListener('keydown', k); document.removeEventListener('mousedown', c); }; }, [onClose]);
  return createPortal(<div ref={ref} className="a-acpop" role="dialog" aria-label="Account" style={{ left: pos.left, top: pos.top, visibility: pos.vis }}>
    <div className="a-acpop-h"><i className="a-av lg">{initials}</i><div><b>{user?.name}</b><small>EPF {user?.epf_no}</small>{me.unit && <small>{me.unit}</small>}</div></div>
    <div className="a-acct-roles">{roles.map(r => <em key={r} className={'a-rb r-' + r}>{ROLES[r]}</em>)}</div>
    <hr />
    <button type="button" className="a-signout" onClick={onSignOut}><Ic n="logout" s={17} />Sign out</button>
  </div>, document.body);
}
