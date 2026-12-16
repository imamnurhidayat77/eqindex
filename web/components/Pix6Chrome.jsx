'use client';
// Phone-app chrome for PIX6 when it runs installed (Imam 2026-12-17): a top
// bar with the wordmark (and Back on inner pages) and a bottom tab bar.
// Always rendered on the PIX6 site, shown only in standalone mode by CSS.
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from './auth';
import css from './Pix6Chrome.module.css';

const isAccount = (p) => ['/account', '/login', '/register', '/forgot'].some((r) => p === r || p.startsWith(`${r}/`));
const TABS = [
  { label: 'Play', href: () => '/picks/app', match: (p) => p === '/' || p === '/picks' || (p.startsWith('/picks/') && !p.startsWith('/picks/demo')), icon: PlayIcon },
  { label: 'Demo', href: () => '/picks/demo', match: (p) => p.startsWith('/picks/demo'), icon: DemoIcon },
  { label: 'Me', href: (user) => (user ? '/account' : '/login'), match: isAccount, icon: MeIcon },
];
// Tab roots have no Back button, everything else does.
const isTabRoot = (p) => ['/', '/picks', '/picks/app', '/picks/demo', '/account', '/login'].includes(p);

function PlayIcon({ on }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
      <path d="M12 3.5 14.6 9l5.9.6-4.4 4 1.3 5.9L12 16.6l-5.4 2.9 1.3-5.9-4.4-4L9.4 9 12 3.5Z" />
    </svg>
  );
}
function DemoIcon({ on }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3.5" y="5" width="17" height="14" rx="3" fill={on ? 'currentColor' : 'none'} fillOpacity={on ? 0.18 : 0} />
      <path d="m10 9.5 4.5 2.5-4.5 2.5v-5Z" fill="currentColor" />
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
