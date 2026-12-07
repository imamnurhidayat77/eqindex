'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { API } from '../lib/api';
import { BOSSMEDIA_URL } from '../lib/bossmedia';
import { useAuth } from './auth';
import { useDismiss } from './useDismiss';

export default function UserMenu() {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const wrapRef = useDismiss(open, () => setOpen(false));
  const [busy, setBusy] = useState(false);
  const [creditLeft, setCreditLeft] = useState(null);
  useEffect(() => {
    if (!open || creditLeft !== null) return;
    fetch(`${API}/api/my/credits`, { credentials: 'include' })
      .then((r) => r.json().catch(() => ({})))
      .then((j) => {
        const rows = Array.isArray(j.data) ? j.data : [];
        setCreditLeft(rows.reduce((s, b) => s + Number(b.slots_left || 0), 0));
      })
      .catch(() => setCreditLeft(0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  if (loading) {
    return <span aria-hidden="true" className="w-8 h-8 rounded-full border border-line bg-card2 inline-block" />;
  }
  if (!user) {
    return (
      <span className="flex items-center gap-2">
        <Link href="/login" className="text-muted text-[13px] no-underline hover:text-white hidden sm:inline whitespace-nowrap">Log in</Link>
        <Link href="/register" className="bg-gold text-black font-semibold rounded-md px-3 py-1.5 text-[13px] no-underline">Join</Link>
      </span>
    );
  }
  const initial = (user.name || user.email || '?').trim().charAt(0).toUpperCase();
  async function handleLogout() {
    if (busy) return;
    setBusy(true);
    try { await logout(); } finally { /* lanjut redirect walau API gagal */ }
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
          <span className="block px-2 pb-1.5 text-[11px] text-muted">{user.email} · {user.role}</span>
          <Link href="/watchlist" onClick={() => setOpen(false)} className="block px-2 py-1.5 text-[13px] text-muted no-underline hover:text-white">My Watchlist</Link>
          <a href={`${BOSSMEDIA_URL}/media`} target="_blank" rel="noreferrer" onClick={() => setOpen(false)} className="flex items-center justify-between px-2 py-1.5 text-[13px] text-muted no-underline hover:text-white">
            <span>My Media ↗</span>
            {Number(creditLeft) > 0 && (
              <span className="rounded-md bg-goldbg px-1.5 py-px text-[11px] font-medium text-gold">{creditLeft} credits</span>
            )}
          </a>
          {user.role === 'ADMIN' && (
            <>
              <Link href="/admin" onClick={() => setOpen(false)} className="block px-2 py-1.5 text-[13px] text-body no-underline hover:text-white">Admin console</Link>
              <Link href="/admin/review" onClick={() => setOpen(false)} className="block px-2 py-1.5 text-[13px] text-muted no-underline hover:text-white">Review queue</Link>
            </>
          )}
          {user.role === 'ORGANIZER' && (
            <Link href="/organizer" onClick={() => setOpen(false)} className="block px-2 py-1.5 text-[13px] text-body no-underline hover:text-white">Organiser console</Link>
          )}
          {user.role === 'PHOTOGRAPHER' && (
            <a href={`${BOSSMEDIA_URL}/studio`} target="_blank" rel="noreferrer" onClick={() => setOpen(false)} className="block px-2 py-1.5 text-[13px] text-body no-underline hover:text-white">Media studio ↗</a>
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
