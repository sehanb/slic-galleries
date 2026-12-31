import { useSyncExternalStore } from 'react';

/* Filter selections that outlive a page visit (as in the static site): the Events page, the Gallery and the competition
   directories. The mobile Search & Explore sheet writes into the same state, so there is one search implementation.
   Kept in memory only — never stored as business data. */
const state = {
  events: { q: '', status: '', year: '', month: '', cat: '', branch: '', dept: '' },
  gallery: { event: '', year: '', mode: 'branch', branch: '', dept: '', sort: 'featured', source: '' },
  competitions: { type: 'open', q: '', year: '', month: '', cat: '' }
};
const subs = new Set();
export const getSearch = scope => state[scope];
export const setSearch = (scope, value) => { state[scope] = { ...state[scope], ...value }; subs.forEach(f => f()); };
const subscribe = f => { subs.add(f); return () => subs.delete(f); };

/** [value, set] for one scope ('events' | 'gallery' | 'competitions'). */
export function useSearchState(scope) {
  const v = useSyncExternalStore(subscribe, () => state[scope]);
  return [v, value => setSearch(scope, value)];
}
