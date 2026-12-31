/* The ONE place the SLIC General anniversary is calculated: the Sri Lanka (Asia/Colombo) calendar year minus 1962, never below
   65 (the 65th anniversary is shown from now through 2027). 2026 → 65, 2027 → 65, 2028 → 66, 2030 → 68. Number only, no suffix. */
export const FOUNDED = 1962, MIN_YEARS = 65;
export function colomboYear(date = new Date()) {
  try { return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Colombo', year: 'numeric' }).format(date)); }
  catch { return date.getFullYear(); }
}
export const anniversaryYears = (date = new Date()) => Math.max(MIN_YEARS, colomboYear(date) - FOUNDED);
