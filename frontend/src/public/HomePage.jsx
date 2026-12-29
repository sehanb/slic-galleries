import { Fragment, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Collage, useSlider } from '../components/Collage.jsx';
import Viewer from '../components/Viewer.jsx';
import { hiStyle } from '../utils/format.js';
import { Footer, Header, useBodyClass } from './Layout.jsx';
import { loadCompetitions, loadContent, loadEvents, resolveSlide, useLoad } from './data.js';

/* Home: full-screen hero with the Website Content → Home slider (events and competitions). With the slider switched off,
   the first slide stands still. */
export default function HomePage() {
  useBodyClass('is-home');
  const { data } = useLoad(() => Promise.all([loadContent('HOME'), loadEvents(), loadCompetitions()]));
  const slides = useMemo(() => {
    if (!data) return [];
    const [home, events, comps] = data;
    const list = home.slides.map(s => resolveSlide(s, events, comps)).filter(Boolean);
    return home.slider_enabled === false ? list.slice(0, 1) : list;
  }, [data]);
  const S = useSlider(slides, { interval: data?.[0].sliderSettings.interval_ms || 6500, startPlaying: data?.[0].slider_enabled !== false });
  const [viewer, setViewer] = useState(null);
  const ev = slides[S.i], shown = S.shown != null ? slides[S.shown] : null;

  return <>
    <Header active="Home" />
    <div className="home-screen">
      <section className="band home-band" id="hb" style={ev ? { background: ev.bg } : undefined}>
        <div className="eyebrow" style={{ color: ev?.eye }}>{ev?.eyebrow}</div>
        <h1 style={{ color: ev?.title }}>{ev?.pre}<em style={{ fontStyle: 'italic', ...hiStyle(ev?.hiC) }}>{ev?.hi}</em>{ev?.post}</h1>
        <p style={{ color: ev?.sub }}>{ev?.slogan}</p>
      </section>
      <section className="stage"><div className="stage-frame">
        <Collage slide={shown} fade={S.fade} className={shown?.art ? 'hs-art' : ''} awards={shown?.awards} onPhoto={k => setViewer(k)} onTouch={d => S.show(S.i + d)} />
        <div className={'loader' + (S.loading ? '' : ' hidden')}><span>Loading photographs</span></div></div>
        <button className="arrow prev" aria-label="Previous" onClick={() => S.show(S.i - 1)}>‹</button><button className="arrow next" aria-label="Next" onClick={() => S.show(S.i + 1)}>›</button>
      </section>
      <div className="home-bar"><div className="bar-left">
        <div className="ev-nav">{slides.map((e, k) => <Fragment key={e.key + k}>{k > 0 && <span className="dia" />}
          <button className={k === S.i ? 'on' : ''} onClick={() => S.show(k)}>{e.name}</button></Fragment>)}</div>
        <span style={{ width: 1, height: 26, background: '#D7E3E7' }} />
        <div className="dots">{slides.map((_, k) => <span key={k} className={k === S.i ? 'on' : ''} />)}</div>
        <button className="play" aria-label="Pause or play" onClick={() => S.setPlaying(!S.playing)}>{S.playing ? '❚❚' : '▶'}</button></div>
        {ev && <Link className="btn" to={ev.href} style={{ background: ev.btnBg, color: ev.btnFg }}>{ev.btn} <span>→</span></Link>}</div>
    </div>
    <Footer />
    {viewer != null && shown && <Viewer list={shown.photos.map(p => ({ ...p, caption: p.label }))} start={viewer} title={shown.name} onClose={() => setViewer(null)} />}
  </>;
}
