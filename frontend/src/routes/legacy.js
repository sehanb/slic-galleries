/* Links already in use — printed QR codes, shared gallery links, bookmarks — point at the old static pages:
     index.html#/…   portal.html#/upload?event=…   portal.html#/entry?competition=…   submit.html#/open-competition/…   admin.html#/…
   legacyTarget() turns any of them into the React route, so none of them break. Returns null for a URL that is already new. */
export function legacyTarget(pathname, hash) {
  const file = (pathname.split('/').pop() || '').toLowerCase();
  const h = (hash || '').replace(/^#\/?/, '');
  const [route, query = ''] = h.split('?');
  const q = new URLSearchParams(query);
  const id = q.get('id');
  const enc = encodeURIComponent;

  if (file === 'portal.html') {
    if (route === 'upload' && q.get('event')) return `/employee/upload?event=${enc(q.get('event'))}`;
    if (route === 'entry' && q.get('competition')) return `/employee/entry?competition=${enc(q.get('competition'))}`;
    return '/employee' + (route ? '/' + route : '') + (query && !['upload', 'entry'].includes(route) ? '?' + query : '');
  }
  if (file === 'submit.html') {
    const m = route.match(/^open-competition\/(.+)$/);
    return m ? `/submit/open-competition/${m[1]}` : '/submit';
  }
  if (file === 'admin.html') return '/admin' + (route ? '/' + route : '') + (query ? '?' + query : '');
  if (file === 'index.html' || (file === '' && h)) {
    if (!route || route === 'home') return '/';
    if (route === 'event' && id) return `/event/${enc(id)}`;
    if (route === 'competition' && id) return `/competition/${enc(id)}`;      // the page resolves open / internal and redirects
    if (route === 'competitions/open') return '/open-competitions';
    if (route === 'competitions/internal') return '/internal-competitions';
    return '/' + route + (query ? '?' + query : '');
  }
  return null;
}
