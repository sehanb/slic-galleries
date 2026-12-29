import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../services/api.js';

/* Who is signed in to a portal ("admin" or "employee"). The session itself is an HttpOnly cookie set by the API;
   this context only asks the API who the cookie belongs to. Permissions are enforced by the API on every request —
   `can` only decides which buttons to show. */
const AuthContext = createContext(null);

const RULES = { create: ['manager'], edit: ['manager'], upload: ['manager'], review: ['manager', 'reviewer'], judge: ['manager', 'reviewer'], publish: ['publisher'], homepage: ['publisher'], settings: [] };

/** The one permission check (same rules as the API): admin / super_admin may do everything. */
export const userCan = (user, action) => !!user && (action === 'audit' ? user.roles.includes('super_admin') : (user.roles.includes('admin') || user.roles.includes('super_admin') || (RULES[action] || []).some(r => user.roles.includes(r))));

export function AuthProvider({ portal, children }) {
  const [user, setUser] = useState(undefined);            // undefined = checking, null = signed out

  const refresh = useCallback(() => api.get('/api/auth/session', { portal }).then(setUser, () => setUser(null)), [portal]);
  useEffect(() => { refresh(); }, [refresh]);
  // roles can change while the page is open: re-read them when the window becomes visible again (menus follow)
  useEffect(() => { const v = () => document.visibilityState === 'visible' && refresh(); document.addEventListener('visibilitychange', v); return () => document.removeEventListener('visibilitychange', v); }, [refresh]);

  const value = useMemo(() => ({
    portal, user, refresh,
    setUser,
    signOut: async () => { await api.post('/api/auth/logout?portal=' + portal); setUser(null); },
    can: action => userCan(user, action)
  }), [portal, user, refresh]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
