import { SlideHeading } from '../components/Heading.jsx';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { bandClass, captionOf, Collage, groupAt, groupsOf, HeaderImage, preload, useSlider } from '../components/Collage.jsx';
import Viewer from '../components/Viewer.jsx';
import { Footer, Header, useBodyClass } from './Layout.jsx';
import { loadCompetitions, loadContent, loadEvents, resolveSlide, useLoad } from './data.js';
import { dismissBoot } from '../boot.js';

/* Home: full-screen hero with the Website Content → Home slider (events and competitions). With the slider switched off,
   the first slide stands still. */
export default function HomePage() {
  useBodyClass('is-home', 'is-homepage');   // is-homepage: the mobile one-screen layout (not the competition landing pages)
  const [retry, setRetry] = useState(0);
  const { data, error } = useLoad(() => Promise.all([loadContent('HOME'), loadEvents(), loadCompetitions()]), [retry]);
  const slides = useMemo(() => {
    if (!data) return [];
    const [home, events, comps] = data;
    const list = home.slides.map(s => resolveSlide(s, events, comps)).filter(Boolean);
    return home.slider_enabled === false ? list.slice(0, 1) : list;
  }, [data]);
  /* the branded loading screen fades straight into the homepage once the first slide's photographs and banner have loaded
     (only those — not the whole gallery); on an error, at once (the page shows its error state); boot.js caps it at 3 s */
  useEffect(() => {
    if (error) { dismissBoot(); return; }
    if (!data) return;
    const first = slides[0];
    if (!first) { dismissBoot(true); return; }
    let live = true;
    preload([...first.photos.slice(0, 6).map(p => p.url), first.headerImg].filter(Boolean)).finally(() => live && dismissBoot(true));
    return () => { live = false; };
  }, [data, error, slides]);
  const S = useSlider(slides, { interval: data?.[0].sliderSettings.interval_ms || 6500, startPlaying: data?.[0].slider_enabled !== false });
  const [viewer, setViewer] = useState(null);
  const ev = slides[S.i], shown = S.shown != null ? slides[S.shown] : null;
  const G = useMemo(() => groupsOf(slides), [slides]), g = groupAt(G, S.i);

  return <>
    <Header active="Home" />
    <div className="home-screen">
      <section className={'band home-band' + bandClass(ev)} id="hb" style={ev ? { background: ev.bg } : undefined}>
        {!ev ? null : ev.header === 'image' ? <HeaderImage s={ev} /> : ev.header === 'none' ? null : <SlideHeading s={ev} />}
      </section>
      <section className="stage"><div className="stage-frame">
        {error && !data ? <div className="hs-error" role="alert"><h3>The featured photographs could not be loaded.</h3><p>Please check your connection and try again.</p>
            <button type="button" className="btn" onClick={() => setRetry(r => r + 1)}>Try again</button></div>
          : <Collage slide={shown} fade={S.fade} className={shown?.art ? 'hs-art' : ''} awards={shown?.awards} onPhoto={k => setViewer(k)} onTouch={d => S.show(S.i + d)} />}
        <div className={'loader' + (S.loading ? '' : ' hidden')}><span>Loading photographs</span></div></div>
        <button className="arrow prev" aria-label="Previous" onClick={() => S.show(S.i - 1)}>‹</button><button className="arrow next" aria-label="Next" onClick={() => S.show(S.i + 1)}>›</button>
      </section>
      <div className="home-bar"><div className="bar-left">
        <div className="ev-nav">{G.map((x, k) => <Fragment key={x.sid + k}>{k > 0 && <span className="dia" />}
          <button className={x === g ? 'on' : ''} aria-current={x === g || undefined} onClick={() => S.show(x.start)}>{x.name}{x === g && x.count > 1 && <small className="ev-part">{S.i - x.start + 1}/{x.count}</small>}</button></Fragment>)}</div>
        <span style={{ width: 1, height: 26, background: '#D7E3E7' }} />
        <div className="dots">{slides.map((_, k) => <span key={k} className={k === S.i ? 'on' : ''} />)}</div>
        <button className="play" aria-label="Pause or play" onClick={() => S.setPlaying(!S.playing)}>{S.playing ? '❚❚' : '▶'}</button></div>
        {ev && <Link className="btn" to={ev.href} style={{ background: ev.btnBg, color: ev.btnFg }}>{ev.btn} <span>→</span></Link>}</div>
    </div>
    <Footer />
    {viewer != null && shown && <Viewer list={shown.photos.map(p => ({ ...p, caption: captionOf(p) }))} start={viewer} title={shown.name} onClose={() => setViewer(null)} />}
  </>;
}
