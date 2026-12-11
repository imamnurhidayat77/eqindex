'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { API } from '../lib/api';
import { BOSSMEDIA_URL } from '../lib/bossmedia';
import { useAuth } from './auth';
import { useDismiss } from './useDismiss';
import { crossUrl, hrefFor } from '../lib/products';
import { useShopHeader } from './Navbar';
import { canActAs, hasRole, roleName, rolesOf } from '../lib/roles.mjs';

// One role gets its own name, several roles get the neutral one.
const TEAM_LINK = { scorer: 'Scoring', verifier: 'Sign-off', entries: 'Entries' };
const teamLabel = (team) => {
  const roles = new Set(team.map((t) => t.role));
  return roles.size === 1 ? TEAM_LINK[[...roles][0]] || 'My shows' : 'My shows';
};

export default function UserMenu() {
  const { user, loading, logout } = useAuth();
  // On EQ365 pages the menu leads to the shop's own pages first.
  const shop = useShopHeader();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const wrapRef = useDismiss(open, () => setOpen(false));
  const [busy, setBusy] = useState(false);
  // Scorers, verifiers and entry staff are added to a show by its organiser and have no
  // organiser role: show them the console link when they are on a show team.
  const [teamLink, setTeamLink] = useState('');
  useEffect(() => {
    if (!user || canActAs(user, 'ORGANIZER')) return undefined;
    let off = false;
    fetch(`${API}/organizer/live/me`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!off && j?.data?.team?.length) setTeamLink(teamLabel(j.data.team)); })
      .catch(() => {});
    return () => { off = true; };
  }, [user?.id, user?.role, user?.roles?.join()]);
  if (loading) {
    return <span aria-hidden="true" className="w-8 h-8 rounded-full border border-line bg-card2 inline-block" />;
  }
  // The shop asks visitors to sign in the way Boss Media does: one text link.
  if (!user && shop) {
    return <Link href="/login" className="whitespace-nowrap px-1 text-[15px] font-bold text-white no-underline transition-opacity duration-150 hover:opacity-70">Sign in</Link>;
  }
  if (!user) {
    return (
      <span className="flex items-center gap-2">
        <Link href="/login" className="inline-flex h-10 items-center border border-line px-3 sm:px-4 text-[14px] font-semibold text-white no-underline whitespace-nowrap transition-colors duration-150 hover:bg-card2">Log in</Link>
        <Link href="/register" className="inline-flex h-10 items-center bg-gold px-3 sm:px-4 text-[14px] font-semibold text-black no-underline whitespace-nowrap transition-[filter] duration-150 hover:brightness-110 active:brightness-95"><span className="sm:hidden">Join</span><span className="hidden sm:inline">Create account</span></Link>
      </span>
    );
  }
  const initial = (user.name || user.email || '?').trim().charAt(0).toUpperCase();
  async function handleLogout() {
    if (busy) return;
    setBusy(true);
    try { await logout(); } finally { /* redirect even if the API call failed */ }
    setOpen(false);
    setBusy(false);
    router.push('/login');
  }
  return (
    <span className="relative" ref={wrapRef}>
      <button onClick={() => setOpen((o) => !o)} title={`${user.name} (${user.role})`}
        className="w-8 h-8 rounded-full border-[1.5px] border-gold bg-goldbg text-gold font-semibold inline-flex items-center justify-center text-[15px]">
        {initial}
      </button>
      {open && (
        <span className="absolute right-0 top-10 z-30 w-[210px] block rounded border border-line bg-card2 p-2 shadow-xl">
          <span className="block px-2 py-1.5 text-[13px] font-semibold text-white truncate">{user.name}</span>
          <span className="block px-2 pb-1.5 text-[11px] text-muted">{user.email} · {rolesOf(user).map(roleName).join(', ') || 'Public'}</span>
          {shop ? (
            <>
              <Link href="/eq365/saved" onClick={() => setOpen(false)} className="block px-2 py-1.5 text-[13px] text-body no-underline hover:text-white">Saved listings</Link>
              <Link href="/eq365/sell" onClick={() => setOpen(false)} className="block px-2 py-1.5 text-[13px] text-body no-underline hover:text-white">My listings</Link>
              {user.role === 'ADMIN' && (
                <Link href={hrefFor('/admin/eq365')} onClick={() => setOpen(false)} className="block px-2 py-1.5 text-[13px] text-body no-underline hover:text-white">EQ365 admin</Link>
              )}
            </>
          ) : (
            <>
              <Link href="/account" onClick={() => setOpen(false)} className="block px-2 py-1.5 text-[13px] text-body no-underline hover:text-white">My entries</Link>
              <Link href={hrefFor('/watchlist')} onClick={() => setOpen(false)} className="block px-2 py-1.5 text-[13px] text-muted no-underline hover:text-white">My Watchlist</Link>
              {user.role === 'ADMIN' && (
                <>
                  <Link href="/admin" onClick={() => setOpen(false)} className="block px-2 py-1.5 text-[13px] text-body no-underline hover:text-white">Admin console</Link>
                  <Link href={hrefFor('/admin/review')} onClick={() => setOpen(false)} className="block px-2 py-1.5 text-[13px] text-muted no-underline hover:text-white">Review queue</Link>
                  <Link href={hrefFor('/admin/eqx')} onClick={() => setOpen(false)} className="block px-2 py-1.5 text-[13px] text-muted no-underline hover:text-white">EQX admin</Link>
                </>
              )}
            </>
          )}
          {teamLink && (
            <Link href={hrefFor('/organizer')} onClick={() => setOpen(false)} className="block px-2 py-1.5 text-[13px] text-body no-underline hover:text-white">{teamLink}</Link>
          )}
          {hasRole(user, 'ORGANIZER') && (
            <Link href={hrefFor('/organizer')} onClick={() => setOpen(false)} className="block px-2 py-1.5 text-[13px] text-body no-underline hover:text-white">Organiser console</Link>
          )}
          {hasRole(user, 'PHOTOGRAPHER') && (
            <a href={crossUrl(BOSSMEDIA_URL, '/studio')} target="_blank" rel="noreferrer" onClick={() => setOpen(false)} className="block px-2 py-1.5 text-[13px] text-body no-underline hover:text-white">Media studio ↗</a>
          )}
          <button onClick={handleLogout} disabled={busy}
            className="flex w-full items-center gap-2 text-left px-2 py-1.5 text-[13px] text-blood bg-none border-0 cursor-pointer disabled:opacity-60 disabled:cursor-wait">
            {busy && <span className="spinner" aria-hidden="true" />}
            {busy ? 'Logging out…' : 'Log out'}</button>
        </span>
      )}
    </span>
  );
}
