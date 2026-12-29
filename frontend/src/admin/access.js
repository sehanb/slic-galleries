/* Which admin pages each permission opens — the one table the sidebar, the phone bar, the "More" sheet and the route guard use.
   Permissions themselves come from the signed-in user's roles via `can` (context/AuthContext.jsx, the same rules as the API's
   Services/Permissions.cs). Hiding is only presentation: the API checks every request. */

/** First path segment after /admin/ → the permission it needs (absent = every administrator). */
export const PAGE_NEEDS = { approvals: 'review', create: 'create', upload: 'upload', homepage: 'homepage', 'website-content': 'homepage', settings: 'settings' };

/** The permission an /admin/... path needs, or null. */
export const needOf = path => /^\/?admin\/settings\/audit\b/.test(String(path || '')) ? 'audit' : PAGE_NEEDS[String(path || '').replace(/^\/?admin\/?/, '').split(/[/?#]/)[0]] || null;

/** May this user open the path? */
export const mayOpen = (path, can) => { const n = needOf(path); return !n || can(n); };
