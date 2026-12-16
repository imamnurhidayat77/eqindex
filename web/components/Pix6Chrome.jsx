'use client';
// Phone-app chrome for PIX6 when it runs installed (Imam 2026-12-17): a top
// bar with the wordmark (and Back on inner pages) and a bottom tab bar (Play, Leaderboard, Me).
// Always rendered on the PIX6 site, shown only in standalone mode by CSS.
import Link from 'next/link';
import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from './auth';
import { isStandalone } from '../lib/pix6-install.mjs';
import css from './Pix6Chrome.module.css';

const isAccount = (p) => ['/account', '/login', '/register', '/forgot'].some((r) => p === r || p.startsWith(`${r}/`));
const TABS = [
  // The demo is reached from the Play screen, not a tab of its own (Imam 2026-12-17).
  { label: 'Play', href: () => '/picks/app', match: (p) => p === '/' || p === '/picks' || (p.startsWith('/picks/') && !p.startsWith('/picks/leaderboard')), icon: PlayIcon },
  { label: 'Leaderboard', href: () => '/picks/leaderboard', match: (p) => p.startsWith('/picks/leaderboard'), icon: BoardIcon },
  { label: 'Me', href: (user) => (user ? '/account' : '/login'), match: isAccount, icon: MeIcon },
];
// Tab roots have no Back button, everything else does.
const isTabRoot = (p) => ['/', '/picks', '/picks/app', '/picks/leaderboard', '/account', '/login'].includes(p);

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

export default function Pix6Chrome() {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const { user } = useAuth();
  const back = !isTabRoot(pathname);
  // Apps installed before the app home existed still open on '/': send them there.
  useEffect(() => {
    if (pathname === '/' && isStandalone()) router.replace('/picks/app');
  }, [pathname, router]);
  const goBack = () => (window.history.length > 1 ? router.back() : router.push('/picks/app'));

  return (
    <>
      <div className={css.appBar} role="banner">
        <div className="flex w-16 justify-start">
          {back && (
            <button type="button" onClick={goBack} aria-label="Back"
              className={`${css.press} flex h-11 cursor-pointer items-center gap-0.5 rounded-full pl-1 pr-3 text-[15px] font-medium text-gold`}>
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m14.5 5.5-6.5 6.5 6.5 6.5" /></svg>
              Back
            </button>
          )}
        </div>
        <Link href="/picks/app" aria-label="PIX6 home" className="flex-1 text-center text-[19px] font-semibold tracking-[-0.03em] no-underline">
          <span className="text-white">PIX</span><span className="text-[#FFD700]">6</span>
        </Link>
        <div className="w-16" />
      </div>
      <nav className={css.tabBar} aria-label="PIX6">
        {TABS.map((t) => {
          const on = t.match(pathname);
          const Icon = t.icon;
          return (
            <Link key={t.label} href={t.href(user)} aria-current={on ? 'page' : undefined}
              className={`${css.press} flex flex-col items-center justify-center gap-0.5 pt-1 text-[11px] font-semibold no-underline ${on ? 'text-gold' : 'text-muted'}`}>
              <Icon on={on} />
              {t.label}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
