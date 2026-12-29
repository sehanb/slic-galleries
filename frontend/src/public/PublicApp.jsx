import { Component, createContext, useContext, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { useIsMobile } from '../hooks/useMedia.js';
import { CompDirectory, CompetitionPage, CompetitionRedirect, CompLanding } from './Competitions.jsx';
import EventGalleryPage from './EventGalleryPage.jsx';
import EventsPage from './EventsPage.jsx';
import GalleryPage from './GalleryPage.jsx';
import HomePage from './HomePage.jsx';
import { ScrollTop } from './Layout.jsx';
import MobileShell from './MobileShell.jsx';
import { RouteLoadingIndicator, usePageTransition } from '../components/Loading.jsx';
import '../../../css/slic.css';
import '../../../css/gallery2.css';
import '../../../css/events.css';
import '../../../css/competitions.css';
import '../styles/public-mobile.css';

/* The public website. Same pages, layouts and styles as the static site; data from /api/public. */
const Shell = createContext({ openSearch: () => {} });
export const useShell = () => useContext(Shell);

export default function PublicApp() {
  const mobile = useIsMobile();
  const [search, setSearchOpen] = useState(null);
  const { pathname } = useLocation();
  usePageTransition();       // null = closed; '' / 'photos' / … = open on that category
  useEffect(() => { const app = document.getElementById('app'); app.classList.add('public-app'); return () => app.classList.remove('public-app'); }, []);   // the static page's root class (layout CSS)
  return <Shell.Provider value={{ openSearch: c => setSearchOpen(c || '') }}>
    <ScrollTop /><RouteLoadingIndicator />
    <PageBoundary key={pathname}><Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/events" element={<EventsPage />} />
      <Route path="/event/:slug" element={<EventGalleryPage />} />
      <Route path="/gallery" element={<GalleryPage openSearch={c => setSearchOpen(c || '')} />} />
      <Route path="/open-competitions" element={<CompLanding key="open" type="open" />} />
      <Route path="/internal-competitions" element={<CompLanding key="internal" type="internal" />} />
      <Route path="/open-competitions/all" element={<CompDirectory key="open" type="open" />} />
      <Route path="/internal-competitions/all" element={<CompDirectory key="internal" type="internal" />} />
      <Route path="/open-competition/:slug" element={<CompetitionPage type="open" />} />
      <Route path="/internal-competition/:slug" element={<CompetitionPage type="internal" />} />
      <Route path="/competition/:slug" element={<CompetitionRedirect />} />
      {/* older addresses */}
      <Route path="/home" element={<Navigate replace to="/" />} />
      <Route path="/explorer" element={<Navigate replace to="/gallery" />} />
      <Route path="/gallery-2" element={<Navigate replace to="/gallery" />} />
      <Route path="/competitions" element={<Navigate replace to="/open-competitions" />} />
      <Route path="/competitions/:type/*" element={<OldCompetitions />} />
      <Route path="*" element={<HomePage />} />
    </Routes></PageBoundary>
    {mobile && <MobileShell search={search} setSearchOpen={setSearchOpen} />}
  </Shell.Provider>;
}

/** /competitions/open[/all] and the earlier public / employee / staff names. */
function OldCompetitions() {
  const { type, '*': rest } = useParams();
  const t = { open: 'open', public: 'open', internal: 'internal', employee: 'internal', staff: 'internal' }[type] || 'open';
  return <Navigate replace to={`/${t}-competitions${rest === 'all' ? '/all' : ''}`} />;
}

/** One page failing must not leave the whole website blank: show a short message with a way on (reset on navigation). */
class PageBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error, info) { console.error('Public page error', error, info?.componentStack); }
  render() {
    if (!this.state.failed) return this.props.children;
    return <main className="wrap page-error" role="alert" style={{ minHeight: '50vh', display: 'grid', placeItems: 'center', textAlign: 'center', padding: '48px 16px' }}>
      <div><img src="/media/branding/slic-logo.png" alt="SLIC General" style={{ height: 56, margin: '0 auto 16px' }} />
        <h1 style={{ font: '600 26px var(--serif)', color: 'var(--navy)', margin: '0 0 8px' }}>This page could not be displayed</h1>
        <p style={{ color: 'var(--slate)', margin: '0 0 18px' }}>Please try again, or continue to another part of the gallery.</p>
        <p style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}><button className="btn" onClick={() => location.reload()}>Try again</button><a className="btn ghost" href="/">Home</a><a className="btn ghost" href="/gallery">Gallery</a></p></div></main>;
  }
}
