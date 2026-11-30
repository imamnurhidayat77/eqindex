'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { API } from '../lib/api';
import { ADMIN_NAV, activeAdminHref } from '../lib/admin-nav';
import { useAuth } from './auth';
import AdminIcon from './AdminIcon';
import CommandPalette, { useCommandPalette } from './CommandPalette';

const COLOR_EASE = 'transition-colors duration-150 ease-out';
const ICON_BTN = `w-8 h-8 shrink-0 rounded-md text-faint hover:text-white hover:bg-white/[0.06] inline-flex items-center justify-center cursor-pointer ${COLOR_EASE}`;

function Brand({ className = '' }) {
  return (
    <Link href="/admin" className={`${className} flex items-center gap-2 no-underline font-extrabold text-[15px] whitespace-nowrap`}>
      <span className="text-gold border-[1.5px] border-gold rounded-full w-[20px] h-[20px] inline-flex items-center justify-center text-[11px]" aria-hidden="true">✕</span>
      <span><span className="text-white">EQ</span><span className="text-gold">Index</span></span>
      <span className="hidden sm:inline rounded border border-line px-1.5 py-px text-[11px] font-semibold text-muted">Admin</span>
    </Link>
  );
}

function CountPill({ n }) {
  if (!n) return null;
  return (
    <span className="ml-auto min-w-[20px] h-5 rounded-full bg-white/10 px-1.5 text-[11px] font-semibold text-white tabular-nums inline-flex items-center justify-center">
      {n > 999 ? '999+' : n}
    </span>
  );
}

export default function AdminNav({ user, brandClassName }) {
  const pathname = usePathname() || '/admin';
  const router = useRouter();
  const { logout } = useAuth();
  const [counts, setCounts] = useState({});
  const [palOpen, setPalOpen] = useCommandPalette();
  // Photographers work in Boss Media studio now: no console pages remain for
  // them (the API blocks them from every one anyway), so the nav is empty.
  const sections = user?.role === 'PHOTOGRAPHER' ? [] : ADMIN_NAV;
  const current = activeAdminHref(pathname);

  useEffect(() => {
    if (!sections.length) return;
    (async () => {
      try {
        const res = await fetch(`${API}/admin/overview`, { credentials: 'include' });
        if (!res.ok) return;
        const c = (await res.json()).data.counts;
        setCounts({ drafts: c.pendingDrafts, review: c.pendingReview, claims: c.pendingClaims, corrections: c.openCorrections });
      } catch { /* counts are optional */ }
    })();
  }, [sections.length]);

  const signOut = async () => {
    try { await logout(); } finally { router.push('/'); }
  };

  return (
    <aside className="sticky top-0 z-20 border-b border-line bg-navbg lg:h-screen lg:border-b-0 lg:border-r lg:flex lg:flex-col">
      {/* Phones/tablets: one compact bar with a section picker, so the page
          content starts on the first screen. */}
      <div className="lg:hidden px-4 py-2.5 flex items-center gap-3">
        <Brand className={brandClassName} />
        <label htmlFor="admin-section" className="sr-only">Admin section</label>
        <select id="admin-section" value={current} onChange={(e) => router.push(e.target.value)}
          className="min-w-0 flex-1 rounded-md border border-line bg-card px-2.5 py-2 text-[13px] text-body focus:border-gold/60 focus:outline-none">
          {sections.map((s) => (
            <optgroup key={s.title || 'home'} label={s.title || 'Console'}>
              {s.items.map((it) => (
                <option key={it.href} value={it.href}>
                  {it.label}{it.badge && counts[it.badge] ? ` (${counts[it.badge]})` : ''}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <button type="button" onClick={() => setPalOpen(true)} aria-label="Search the console"
          className="shrink-0 w-9 h-9 rounded-md border border-line bg-card text-muted inline-flex items-center justify-center hover:text-white">
          <AdminIcon name="search" />
        </button>
      </div>

      <div className="hidden lg:block px-4 pt-5 pb-3">
        <Brand className={brandClassName} />
        <button type="button" onClick={() => setPalOpen(true)}
          className={`mt-4 flex w-full items-center gap-2 rounded-md border border-line bg-card px-2.5 py-[7px] text-[13px] text-faint hover:text-muted hover:border-faint cursor-pointer ${COLOR_EASE}`}>
          <AdminIcon name="search" className="w-3.5 h-3.5" /> Jump to…
          <kbd className="ml-auto rounded border border-line bg-card2 px-1.5 py-px text-[11px] text-muted font-sans">⌘K</kbd>
        </button>
      </div>

      <nav aria-label="Admin" className="hidden lg:block flex-1 overflow-y-auto px-2.5 pb-4">
        {sections.map((s) => (
          <div key={s.title || 'home'}>
            {s.title && (
              <div className="px-2.5 pt-5 pb-1.5 text-[12px] font-medium text-faint">{s.title}</div>
            )}
            {s.items.map((it) => {
              const on = it.href === current;
              return (
                <Link key={it.href} href={it.href} aria-current={on ? 'page' : undefined}
                  className={`flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] no-underline whitespace-nowrap ${COLOR_EASE} ${
                    on ? 'bg-card2 text-white font-medium' : 'text-muted hover:bg-card2 hover:text-white'
                  }`}>
                  <AdminIcon name={it.icon} className="w-4 h-4" />
                  <span className="truncate">{it.label}</span>
                  {it.badge && <CountPill n={counts[it.badge]} />}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="hidden lg:flex items-center gap-2.5 border-t border-line px-4 py-3">
        <span className="w-8 h-8 shrink-0 rounded-full bg-card2 border border-line inline-flex items-center justify-center text-[13px] font-bold text-gold" aria-hidden="true">
          {(user?.name || '?').trim().charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold text-white" title={user?.name}>{user?.name}</div>
          <div className="text-[11px] text-faint">{user?.role === 'ADMIN' ? 'Administrator' : 'Photographer'}</div>
        </div>
        <Link href="/" title="View site" aria-label="View site" className={ICON_BTN}>
          <AdminIcon name="external" />
        </Link>
        <button type="button" onClick={signOut} title="Log out" aria-label="Log out" className={ICON_BTN}>
          <AdminIcon name="logout" />
        </button>
      </div>
      <CommandPalette open={palOpen} onClose={() => setPalOpen(false)} role={user?.role} />
    </aside>
  );
}
