'use client';
// Phone-app chrome for PIX6 when it runs installed (Imam 2026-12-17): a top
// bar (Back or the wordmark, the screen's title, the player's season points
// and avatar) and, once logged in, a bottom tab bar (Play, Leaderboard, Me).
// Always rendered on the PIX6 site, shown only in standalone mode by CSS.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API } from '../lib/api';
import { initials } from '../lib/event-highlights.mjs';
import { useAuth } from './auth';
import { usePathname, useRouter } from 'next/navigation';
import { isStandalone } from '../lib/pix6-install.mjs';
import css from './Pix6Chrome.module.css';
import { isTabRoot } from './Pix6Page';
import Pix6Gestures from './Pix6Gestures';
import { cacheOwner } from '../lib/pix6-cache.mjs';

const isAccount = (p) => ['/picks/me', '/account', '/login', '/register', '/forgot'].some((r) => p === r || p.startsWith(`${r}/`));
const TABS = [
  // The demo is reached from the Play screen, not a tab of its own (Imam 2026-12-17).
  { label: 'Play', href: () => '/picks/app', match: (p) => p === '/' || p === '/picks' || (p.startsWith('/picks/') && !p.startsWith('/picks/leaderboard') && !p.startsWith('/picks/me')), icon: PlayIcon },
  { label: 'Leaderboard', href: () => '/picks/leaderboard', match: (p) => p.startsWith('/picks/leaderboard'), icon: BoardIcon },
  { label: 'Me', href: () => '/picks/me', match: isAccount, icon: MeIcon },
];
// Title in the top bar per screen; tab roots show the wordmark instead.
function titleFor(p) {
  if (p.startsWith('/picks/demo')) return 'Demo day';
  if (/^\/picks\/[^/]+\/\d{4}-\d{2}-\d{2}/.test(p)) return 'Game day';
  if (p.startsWith('/register')) return 'Create account';
  if (p.startsWith('/forgot')) return 'Reset password';
  if (p.startsWith('/account')) return 'Account';
  if (p === '/login') return 'Log in';
  return null;
}
// Tab roots have no Back button, everything else does.

function PlayIcon({ on }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
      <path d="M12 3.5 14.6 9l5.9.6-4.4 4 1.3 5.9L12 16.6l-5.4 2.9 1.3-5.9-4.4-4L9.4 9 12 3.5Z" />
    </svg>
  );
}
function BoardIcon({ on }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
      <path d="M9 20v-9h6v9M3.5 20v-5.5H9M15 20v-7h5.5v7M2.5 20h19" fill={on ? 'currentColor' : 'none'} fillOpacity={on ? 0.25 : 0} />
    </svg>
  );
}
function MeIcon({ on }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
      <circle cx="12" cy="8.5" r="3.8" fill={on ? 'currentColor' : 'none'} />
      <path d="M4.5 20c1.2-3.6 4-5.4 7.5-5.4s6.3 1.8 7.5 5.4" />
    </svg>
  );
}

// Season points for the top bar chip, loaded only in the installed app.
function useSeasonPoints(user) {
  const [points, setPoints] = useState(null);
  useEffect(() => {
    if (!user || !isStandalone()) { setPoints(null); return; }
    fetch(`${API}/pick-six/season`, { credentials: 'include', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setPoints(j?.data?.leaderboard?.find((r) => r.me)?.total ?? 0))
      .catch(() => setPoints(null));
  }, [user]);
  return points;
}

export default function Pix6Chrome() {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const { user, loading } = useAuth();
  const points = useSeasonPoints(user);
  const back = !isTabRoot(pathname);
  const title = titleFor(pathname);
  // Apps installed before the app home existed still open on '/': send them there.
  useEffect(() => {
    if (pathname === '/' && isStandalone()) router.replace('/picks/app');
  }, [pathname, router]);
  const goBack = () => (window.history.length > 1 ? router.back() : router.push('/picks/app'));
  // Kept copies of screens belong to one player: a new player (or log out) wipes them.
  useEffect(() => { if (!loading) cacheOwner(user?.id); }, [loading, user?.id]);
  // The tab bar is for signed-in players only, and never on log in, sign up
  // or reset, which are a focused flow (Imam 2026-12-17).
  const authPage = ['/login', '/register', '/forgot'].some((r) => pathname.startsWith(r));
  const tabs = !!user && !authPage;
  useEffect(() => {
    document.body.toggleAttribute('data-no-tabs', !tabs);
    return () => document.body.removeAttribute('data-no-tabs');
  }, [tabs]);
  // Pages that already show their own Log in card skip the top bar one.
  const ownLogin = ['/login', '/register', '/forgot', '/picks/me'].some((r) => pathname.startsWith(r)) || ['/', '/picks', '/picks/app'].includes(pathname);

  return (
    <>
      <Pix6Gestures back={back} onBack={goBack} />
      <div className={css.appBar} role="banner">
        <div className="flex min-w-0 flex-1 items-center gap-1">
          {back ? (
            <button type="button" onClick={goBack} aria-label="Back"
              className={`${css.press} flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-white`}>
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m14.5 5.5-6.5 6.5 6.5 6.5" /></svg>
            </button>
          ) : (
            <Link href="/picks/app" aria-label="PIX6 home" className="flex h-11 items-center gap-2 pl-2 no-underline">
              <span className="text-[22px] font-bold tracking-[-0.03em]"><span className="text-white">PIX</span><span className="text-gold">6</span></span>
            </Link>
          )}
          {back && title && <span className="truncate text-[17px] font-semibold text-white">{title}</span>}
        </div>
        {!loading && (user ? (
          <div className="flex shrink-0 items-center gap-2 pr-1">
            {points !== null && (
              <Link href="/picks/leaderboard" aria-label={`${points} season points`}
                className={`${css.press} flex h-9 items-center gap-1 rounded-full bg-gold/15 px-3 text-[14px] font-bold tabular-nums text-gold no-underline`}>
                <span aria-hidden="true">★</span>{points}
              </Link>
            )}
            {!pathname.startsWith('/picks/me') && <Link href="/picks/me" aria-label="Me"
              className={`${css.press} flex h-9 w-9 items-center justify-center rounded-full bg-gold text-[13px] font-bold text-black no-underline`}>
              {initials(user.name)}
            </Link>}
          </div>
        ) : !ownLogin && (
          <Link href={`/login?next=${encodeURIComponent(pathname)}`}
            className={`${css.press} mr-1 flex h-9 shrink-0 items-center rounded-full bg-white px-4 text-[14px] font-semibold text-black no-underline`}>Log in</Link>
        ))}
      </div>
      {tabs && <nav className={css.tabBar} aria-label="PIX6">
        {TABS.map((t) => {
          const on = t.match(pathname);
          const Icon = t.icon;
          return (
            <Link key={t.label} href={t.href()} aria-current={on ? 'page' : undefined}
              className={`${css.press} ${on ? css.tabOn : ''} flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold no-underline ${on ? 'text-gold' : 'text-white/60'}`}>
              <Icon on={on} />
              {t.label}
            </Link>
          );
        })}
      </nav>}
    </>
  );
}
