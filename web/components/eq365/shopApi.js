// EQ365 public API calls (api/src/routes/eq365.js) with one error shape.
import { API } from '../../lib/api';

export async function shopGet(path) {
  const res = await fetch(`${API}/api/eq365${path}`, { cache: 'no-store' });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || 'The shop could not be reached, try again in a moment');
  return j;
}

export async function shopPost(path, body) {
  const res = await fetch(`${API}/api/eq365${path}`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(res.status === 429 ? 'Too many tries, please wait a few minutes' : j.error || 'That did not go through, try again');
  return j.data;
}
