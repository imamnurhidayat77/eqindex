// Calls to the EQX and member-listing API (api/src/routes/eq365.js), signed
// in by cookie, with one readable error shape.
import { API } from './api';

export async function eqxCall(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method, credentials: 'include', cache: 'no-store',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(res.status === 429 ? 'Too many tries, please wait a few minutes' : j.error || 'That did not go through, try again');
  return j.data;
}
