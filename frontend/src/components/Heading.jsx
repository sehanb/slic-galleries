import { hiStyle } from '../utils/format.js';

/* The one heading of an event / competition, as configured in its Appearance: introductory heading (eyebrow), the title as
   pre + accent + post, and the subtitle. Used by the event and competition pages, every website slider and the admin preview.

   titleParts(display, name): the stored parts, cleaned —
     · an accent is shown only when the Appearance has one (never invented from the first word or the whole name);
     · older Appearance saves stored a title without an accent as pre = name and accent = name (the title printed twice, the
       second time in the accent colour) — that pair is read as the plain title;
     · without any stored parts the record's name is the plain title. */
export function titleParts(d, name = '') {
  let pre = d?.pre || '', hi = d?.hi || '', post = d?.post || '';
  if (hi && pre.trim() === hi.trim() && !post.trim()) { pre = hi; hi = ''; }   // legacy duplicate → plain title
  if (!pre && !hi && !post) pre = name;
  return { pre, hi, post };
}

/** The title text: plain parts in the title colour, the accent (only if configured) in the accent colour / gradient. */
export const TitleText = ({ pre, hi, post, hiC }) => <>{pre}{hi && <em style={hiStyle(hiC)}>{hi}</em>}{post}</>;

/** Eyebrow + title + subtitle of a resolved slide (sliders and the admin live preview). */
export const SlideHeading = ({ s, t = s }) => <>
  {s.eyebrow && <div className="eyebrow" style={{ color: t.eye }}>{s.eyebrow}</div>}
  <h1 style={{ color: t.title }}><TitleText pre={s.pre} hi={s.hi} post={s.post} hiC={t.hiC} /></h1>
  {s.slogan && <p style={{ color: t.sub }}>{s.slogan}</p>}</>;

/* An Appearance header image shown on its own, above the page content: the whole image ("Show whole image": natural aspect
   ratio, nothing cropped) or a responsive banner cropped at the chosen position ("Fill (crop)"), the phone image on phones,
   the configured shade on top. One element — never also a background. Used by the event / competition pages and the admin
   Appearance preview. b = { src, srcM, fit, pos, overlay, op } (bannerOf). */
export function HeroBanner({ b, alt = '', mobile }) {
  const pos = { left: 'left center', right: 'right center', top: 'center top', bottom: 'center bottom' }[b.pos] || 'center';
  const shade = b.op > 0 ? <i className="hb-shade" style={{ background: b.overlay || '#062E3D', opacity: b.op / 100 }} /> : null;
  const img = <img src={mobile ? b.srcM : b.src} alt={alt} style={{ objectPosition: pos }} decoding="async" fetchpriority="high" />;
  return <figure className={'hero-banner ' + (b.fit === 'contain' ? 'whole' : 'fill') + (b.srcM && b.srcM !== b.src ? ' has-m' : '')}>
    <span className="hb-box">{mobile === undefined ? <picture><source media="(max-width:760px)" srcSet={b.srcM} />{img}</picture> : img}{shade}</span></figure>;
}
