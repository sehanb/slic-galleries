import { useSyncExternalStore } from 'react';

/** True while the media query matches (re-renders when it changes). */
export function useMedia(query) {
  return useSyncExternalStore(
    f => { const m = matchMedia(query); m.addEventListener('change', f); return () => m.removeEventListener('change', f); },
    () => matchMedia(query).matches);
}
/** The public site's mobile layout (≤767px). */
export const useIsMobile = () => useMedia('(max-width:767px)');
