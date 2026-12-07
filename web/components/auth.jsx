'use client';
import { createContext, useContext, useEffect, useState } from 'react';
import { API } from '../lib/api';

const HINT_KEY = 'eq_signed_in_hint';

const AuthCtx = createContext({ user: null, loading: true, hint: false, login: async () => {}, verifyMfa: async () => {}, register: async () => {}, logout: async () => {} });

// Where to go after login/register: only same-site paths, never back to an auth page.
export function safeNext(v) {
  return v && v.startsWith('/') && !v.startsWith('//') && !['/login', '/register', '/forgot'].includes(v.split('?')[0])
    ? v : null;
}

async function jsonFetch(path, opts = {}) {
  const res = await fetch(`${API}${path}`, { credentials: 'include', headers: { 'Content-Type': 'application/json' }, ...opts });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  // "Was signed in last visit" hint so public pages (Home) can draw the full
  // header straight away instead of popping it in after /auth/me. Only a
  // display hint: every API call still checks the real session.
  const [hint, setHint] = useState(false);
  useEffect(() => {
    try { setHint(localStorage.getItem(HINT_KEY) === '1'); } catch { /* storage blocked */ }
    jsonFetch('/auth/me').then((j) => setUser(j.data)).catch(() => setUser(null)).finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (loading) return;
    try {
      if (user) localStorage.setItem(HINT_KEY, '1');
      else localStorage.removeItem(HINT_KEY);
    } catch { /* storage blocked */ }
    setHint(!!user);
  }, [user, loading]);
  // Accounts with 2FA get { mfa_required, challenge } instead of a session:
  // the caller asks for the code and finishes with verifyMfa.
  const login = async (email, password) => {
    const j = await jsonFetch('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    if (!j.data?.mfa_required) setUser(j.data);
    return j.data;
  };
  const verifyMfa = async (challenge, token) => {
    const j = await jsonFetch('/auth/mfa/challenge', { method: 'POST', body: JSON.stringify({ challenge, token }) });
    setUser(j.data);
    return j.data;
  };
  // An email that so far only had guest orders/entries gets { claim_sent }:
  // a one-hour link to set the password goes to that inbox, no session yet.
  const register = async ({ name, email, password, role }) => {
    const j = await jsonFetch('/auth/register', { method: 'POST', body: JSON.stringify({ name, email, password, role }) });
    if (!j.data?.claim_sent) setUser(j.data);
    return j.data;
  };
  const logout = async () => {
    try { await jsonFetch('/auth/logout', { method: 'POST' }); } catch { /* already out */ }
    setUser(null);
  };
  return <AuthCtx.Provider value={{ user, loading, hint, login, verifyMfa, register, logout }}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);
