import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { AuthProvider, useAuth, userCan } from '../context/AuthContext.jsx';
import { mayOpen } from './access.js';
import SignInPanel from '../components/SignInPanel.jsx';
import Dashboard from './Dashboard.jsx';
import ListPage from './ListPage.jsx';
import Workspace from './Workspace.jsx';
import Wizard from './Wizard.jsx';
import Upload from './Upload.jsx';
import Website from './Website.jsx';
import { AllPhotos, ApprovalList, EventApproval } from './Approvals.jsx';
import Settings from './Settings.jsx';
import Shell from './Shell.jsx';
import { Ic, UiProvider, useUi } from './ui.jsx';
import '../../../css/slic.css';
import '../../../css/admin.css';
import '../../../css/admin-wizard.css';
import '../../../css/admin-approvals.css';
import '../../../css/admin-review.css';
import '../../../css/admin-theme.css';
import '../../../css/admin-manage.css';
import '../../../css/admin-config.css';
import '../../../css/admin-look.css';
import '../../../css/admin-layout.css';
import '../../../css/admin-workspace.css';
import '../../../css/admin-upload.css';
import '../../../css/admin-qr.css';
import '../../../css/admin-settings.css';
import '../../../css/admin-website.css';
import '../../../css/admin-mobile.css';
import '../../../css/admin-website.mobile.css';
import '../../../css/admin-approvals.mobile.css';
import '../../../css/admin-manage.mobile.css';
import '../../../css/admin-config.mobile.css';
import '../../../css/admin-look.mobile.css';
import '../../../css/admin-workspace.mobile.css';
import '../../../css/admin-upload.mobile.css';
import '../../../css/admin-qr.mobile.css';
import '../../../css/admin-settings.mobile.css';
import '../../../css/auth.css';
import '../../../css/auth-admin.css';
import '../../../css/auth-admin.mobile.css';
import '../../../css/photo-editor.css';
import '../../../css/photo-editor.mobile.css';

/* Admin Portal (/admin/*): sign-in, then the sidebar shell around each page. Permissions shown here only decide what to
   display — the API checks every request. */

export default function AdminApp() {
  return <AuthProvider portal="admin"><UiProvider><Gate /></UiProvider></AuthProvider>;
}

function Gate() {
  const { user } = useAuth();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const here = pathname + search;
  useEffect(() => { document.title = 'SLIC General — Gallery Administration'; }, []);
  if (user === undefined) return null;                                       // checking the session
  if (pathname === '/admin/login' || !user) {
    if (user) return <Navigate replace to={safeNext(new URLSearchParams(search).get('next'), user)} />;
    if (pathname !== '/admin/login') return <Navigate replace to={'/admin/login?next=' + encodeURIComponent(here)} />;
    return <Login next={new URLSearchParams(search).get('next')} onDone={() => navigate(safeNext(new URLSearchParams(search).get('next'), null), { replace: true })} />;
  }
  return <Guard><Routes>
    <Route path="/admin" element={<Navigate replace to="/admin/dashboard" />} />
    <Route path="/admin/dashboard" element={<Shell section="dashboard"><Dashboard /></Shell>} />
    <Route path="/admin/events" element={<Shell section="events"><ListPage kind="event" /></Shell>} />
    <Route path="/admin/competitions" element={<Shell section="competitions"><ListPage kind="competition" /></Shell>} />
    <Route path="/admin/events/:id/:tab?" element={<Shell section="events"><Workspace kind="event" /></Shell>} />
    <Route path="/admin/competitions/:id/:tab?" element={<Shell section="competitions"><Workspace kind="competition" /></Shell>} />
    <Route path="/admin/approvals" element={<Navigate replace to="/admin/approvals/events" />} />
    <Route path="/admin/approvals/events" element={<Shell section="approvals"><ApprovalList key="ev" /></Shell>} />
    <Route path="/admin/approvals/competitions" element={<Shell section="approvals"><ApprovalList key="comp" comp /></Shell>} />
    <Route path="/admin/approvals/event/:id" element={<Shell section="approvals"><EventApproval /></Shell>} />
    <Route path="/admin/approvals/competition/:id/:stage?" element={<CompApprovalRedirect />} />
    <Route path="/admin/approvals/all" element={<Shell section="approvals"><AllPhotos /></Shell>} />
    <Route path="/admin/homepage" element={<Shell section="homepage"><Website /></Shell>} />
    <Route path="/admin/website-content" element={<Navigate replace to="/admin/homepage" />} />
    <Route path="/admin/upload" element={<Shell section="upload"><Upload /></Shell>} />
    <Route path="/admin/create/event" element={<Shell section="events"><Wizard what="event" /></Shell>} />
    <Route path="/admin/create/:what" element={<Shell section="competitions"><Wizard /></Shell>} />
    <Route path="/admin/settings/:tab?" element={<Shell section="settings"><Settings /></Shell>} />
    <Route path="*" element={<Shell section=""><NotFound /></Shell>} />
  </Routes></Guard>;
}

/** A page this person's roles do not open → their dashboard, with a small notice (never an empty "no access" page). */
function Guard({ children }) {
  const { can } = useAuth(); const { toast } = useUi(); const { pathname } = useLocation();
  const allowed = mayOpen(pathname, can);
  useEffect(() => { if (!allowed) toast('You do not have access to that page.', 'warn'); }, [allowed, pathname]);   // eslint-disable-line react-hooks/exhaustive-deps
  return allowed ? children : <Navigate replace to="/admin/dashboard" />;
}

/** Only admin pages; a page the person's roles do not allow goes to the dashboard. */
/* older links: /admin/approvals/competition/<id>/<stage> → the competition workspace */
function CompApprovalRedirect() { const { id, stage } = useParams();
  return <Navigate replace to={!stage || stage === 'approve' ? `/admin/competitions/${encodeURIComponent(id)}?tab=entries` : `/admin/competitions/${encodeURIComponent(id)}?tab=judging&stage=${stage}`} />; }

function safeNext(next, user) {
  if (!next || !next.startsWith('/admin/') || next.startsWith('/admin/login')) return '/admin/dashboard';
  if (user && !mayOpen(next, a => userCan(user, a))) return '/admin/dashboard';
  return next;
}

/* AdminLoginPage: split corporate design around the shared sign-in panel. */
const pattern = '<defs><pattern id="alGrid" width="44" height="44" patternUnits="userSpaceOnUse"><path d="M44 0H0v44" fill="none" stroke="rgba(255,255,255,.055)" stroke-width="1"/></pattern><linearGradient id="alLine" x1="0" x2="1"><stop offset="0" stop-color="#2EC4D6" stop-opacity="0"/><stop offset=".5" stop-color="#2EC4D6" stop-opacity=".55"/><stop offset="1" stop-color="#2EC4D6" stop-opacity="0"/></linearGradient></defs><rect width="600" height="800" fill="url(#alGrid)"/><g fill="none" stroke="rgba(255,255,255,.12)"><circle cx="470" cy="170" r="150"/><circle cx="470" cy="170" r="96"/><path d="M-20 640 300 470l320 170"/><path d="M-20 700 300 530l320 170" stroke="url(#alLine)" stroke-width="1.5"/></g><g fill="rgba(46,196,214,.18)"><rect x="380" y="560" width="120" height="120" rx="18" transform="rotate(45 440 620)"/><rect x="60" y="120" width="56" height="56" rx="10" transform="rotate(45 88 148)" fill="rgba(239,64,86,.22)"/></g>';
const shield = '<defs><linearGradient id="alSh" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#BFE8F0"/></linearGradient></defs><path d="M48 10 20 21v21c0 19 12 34 28 40 16-6 28-21 28-40V21z" fill="url(#alSh)" opacity=".95"/><path d="m36 47 8.5 8.5L61 39" fill="none" stroke="#007F98" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>';

function Login({ onDone }) {
  const { setUser } = useAuth();
  useEffect(() => { document.title = 'Sign in — SLIC General Gallery Administration'; document.body.classList.add('al-body'); return () => document.body.classList.remove('al-body'); }, []);
  return <div className="al">
    <section className="al-vis"><svg className="al-geo" viewBox="0 0 600 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true" dangerouslySetInnerHTML={{ __html: pattern }} /><i className="al-glow" aria-hidden="true" />
      <div className="al-top"><span className="al-chip"><img src="/media/branding/slic-logo.png" alt="SLIC General" /></span><svg className="al-ill" viewBox="0 0 96 96" aria-hidden="true" dangerouslySetInnerHTML={{ __html: shield }} /></div>
      <div className="al-copy"><small>SLIC General</small><h1>Gallery Administration</h1><p>Manage events, review submissions and celebrate the moments that matter.</p></div>
      <ul className="al-feat" aria-label="In the admin portal"><li><Ic n="events" /><span>Events &amp; competitions</span></li><li><Ic n="eye" /><span>Review &amp; judging</span></li><li><Ic n="publish" /><span>Gallery publishing</span></li></ul>
    </section>
    <main className="al-side"><div className="al-card"><img className="al-logo" src="/media/branding/slic-logo.png" alt="SLIC General" />
      <SignInPanel portal="admin" title="Sign in" destination="the Admin Dashboard" onDone={u => { setUser(u); onDone(); }} /></div></main>
  </div>;
}

function NotFound() {
  return <div className="a-card" style={{ padding: 24 }}><h2>Page not found</h2>
    <p className="a-note">This address does not exist in the administration. <a className="a-link" href="/admin/dashboard">Go to the dashboard</a></p></div>;
}
