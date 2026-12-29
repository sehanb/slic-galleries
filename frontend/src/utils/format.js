/* Small formatting helpers shared by every section. */

export const fmt = n => Number(n || 0).toLocaleString('en-GB');
export const plural = (n, word, many = word + 's') => `${fmt(n)} ${n === 1 ? word : many}`;
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** YYYY-MM-DD → "14 November 2026" (or other parts). */
export const longDate = (iso, o = { day: 'numeric', month: 'long', year: 'numeric' }) =>
  new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });

/** Today in Sri Lanka time, YYYY-MM-DD. */
export const todayLK = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/** snake_case keys (as stored) → camelCase (as the pages use them), deeply. */
const camelKey = k => k.replace(/_([a-z0-9])/g, (m, c) => c.toUpperCase());
export const camel = v => Array.isArray(v) ? v.map(camel)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [camelKey(k), camel(x)])) : v;

/** A new shuffle seed (one per page visit), the same format the static site used. */
export const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0].toString(36);

/** Style for a highlighted title word: a plain colour, or gradient text. */
export const hiStyle = v => /gradient/.test(v || '')
  ? { background: v, WebkitBackgroundClip: 'text', backgroundClip: 'text', WebkitTextFillColor: 'transparent', color: 'transparent', paddingRight: '.08em', marginRight: '-.08em' }
  : v ? { color: v, WebkitTextFillColor: 'currentColor', background: 'none' } : undefined;

/** Keeps a callback stable between renders while always calling its latest version. */
export const cx = (...a) => a.filter(Boolean).join(' ');
