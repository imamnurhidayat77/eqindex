'use client';
// Saved EQ365 listings of the signed-in user. One shared set of ids for every
// heart on the page, loaded once per session; a toggle shows at once and is
// rolled back if the API says no. Signed out: the heart goes to log in.
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { API } from '../../lib/api';
import { useAuth } from '../auth';

let ids = new Set();
let loadedFor = null;
const subs = new Set();
const emit = () => subs.forEach((f) => f());
const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
const snapshot = () => ids;
const set = (next) => { ids = next; emit(); };

export function savedFetch(path, method = 'GET') {
  return fetch(`${API}/api/eq365${path}`, { method, credentials: 'include', cache: 'no-store' }).then(async (r) => {
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'That did not go through, try again'), { status: r.status });
    return j.data;
  });
}

export function useSaved() {
  const { user } = useAuth();
  const router = useRouter();
  const pathname = usePathname() || '/eq365';
  const saved = useSyncExternalStore(subscribe, snapshot, () => ids);
  useEffect(() => {
    const uid = user?.id || null;
    if (uid === loadedFor) return;
    loadedFor = uid;
    if (!uid) { set(new Set()); return; }
    savedFetch('/saved').then((rows) => set(new Set(rows.map((p) => p.id)))).catch(() => {});
  }, [user?.id]);

  const toggle = useCallback(async (id) => {
    if (!user) { router.push(`/login?next=${encodeURIComponent(pathname)}`); return; }
    const was = ids.has(id);
    const next = new Set(ids);
    if (was) next.delete(id); else next.add(id);
    set(next);
    try { await savedFetch(`/saved/${id}`, was ? 'DELETE' : 'PUT'); } catch (e) {
      const back = new Set(ids);
      if (was) back.add(id); else back.delete(id);
      set(back);
      if (e.status === 401) router.push(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [user, router, pathname]);
  return { saved, toggle };
}
