import { lazy, Suspense, useEffect } from 'react';
import { booting, dismissBoot } from './boot.js';
import { useLocation, useNavigate } from 'react-router-dom';
import { legacyTarget } from './routes/legacy.js';
import { LoadingMark, RouteLoadingIndicator } from './components/Loading.jsx';

/* Four sections, each loaded on demand with only its own styles (as the four static pages were):
   public website (/), admin portal (/admin/*), employee portal (/employee/*), open competition submissions (/submit/*).
   Old links (index.html#/…, portal.html#/…, submit.html#/…, admin.html#/…) are redirected first, so QR codes keep working.
   Links between sections reload the page, so one section's styles never apply to another. */
const PublicApp = lazy(() => import('./public/PublicApp.jsx'));
const AdminApp = lazy(() => import('./admin/AdminApp.jsx'));
const PortalApp = lazy(() => import('./portal/PortalApp.jsx'));
const SubmitApp = lazy(() => import('./submit/SubmitApp.jsx'));
const GuideApp = lazy(() => import('./guide/GuideApp.jsx'));   // /employee-guide — public employee training guide

/* while the branded loading screen (#boot, index.html / boot.js) is up nothing else is shown; later section switches: the thin
   top line only. Every page except the homepage removes the branded screen as soon as it has rendered (the homepage waits for
   its first slide — HomePage.jsx). */
function SectionFallback() { return booting() ? <LoadingMark /> : <><LoadingMark /><RouteLoadingIndicator /></>; }
function Ready({ children }) {
  const { pathname } = useLocation();
  useEffect(() => { if (pathname !== '/') dismissBoot(); }, [pathname]);
  return children;
}

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const target = legacyTarget(location.pathname, window.location.hash);
  useEffect(() => { if (target) navigate(target, { replace: true }); }, [target, navigate]);
  if (target) return null;
  const s = location.pathname.split('/')[1];
  const Section = s === 'admin' ? AdminApp : s === 'employee' ? PortalApp : s === 'submit' ? SubmitApp : s === 'employee-guide' ? GuideApp : PublicApp;
  return <Suspense fallback={<SectionFallback />}><Ready><Section key={['admin', 'employee', 'submit', 'employee-guide'].includes(s) ? s : 'public'} /></Ready></Suspense>;
}
