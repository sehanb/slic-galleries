import '../../../css/anniversary.css';
import { anniversaryYears } from '../utils/anniversary.js';
export { anniversaryYears } from '../utils/anniversary.js';

/* SLIC General anniversary branding (styles: css/anniversary.css): text and CSS only (no image). The number comes from
   utils/anniversary.js (the Sri Lanka calendar year minus 1962 — 2027 → 65, 2028 → 66, 2037 → 75). */

/** The gold anniversary number + the two-row slogan "YEARS OF SRI LANKA / INSURANCE GENERAL". size: header | splash */
export function AnniversaryBranding({ size = 'header', className = '' }) {
  const n = anniversaryYears();
  return <span className={`anb anb--${size}${className ? ' ' + className : ''}`} role="img" aria-label={`${n} years of Sri Lanka Insurance General`}>
    <span className="anb-n" aria-hidden="true">{n}</span>
    <span className="anb-s" aria-hidden="true"><span>YEARS OF SRI LANKA</span><span>INSURANCE <span className="anb-r">GENERAL</span></span></span>
  </span>;
}

/** Official logo + divider + anniversary branding (header, splash and the first-visit loader). */
export function BrandLockup({ size = 'header' }) {
  return <span className={`anb-lock anb-lock-${size}`}>
    <img className="anb-logo" src="/media/branding/slic-logo.png" alt="SLIC General" width="120" height="88" decoding="async" />
    <span className="anb-sep" aria-hidden="true" /><AnniversaryBranding size={size} />
  </span>;
}
