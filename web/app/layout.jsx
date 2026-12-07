import Link from 'next/link';
import './globals.css';
import site from './site.module.css';
import Navbar, { NavSearch } from '../components/Navbar';
import RouteProgress from '../components/RouteProgress';
import SavingIndicator from '../components/SavingIndicator';
import { SeasonProvider } from '../components/global';
import { AuthProvider } from '../components/auth';
import UserMenu from '../components/UserMenu';
import { PublicChrome, MainArea } from '../components/SiteChrome';

export const metadata = {
  title: { default: 'EQIndex · NZ show jumping results and ratings', template: '%s · EQIndex' },
  description: 'New Zealand show jumping results, horse and rider ratings, series standings and event photos.',
};
export const viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700&family=Geist:wght@500;600;700&family=Inter:wght@400;500;600;700;800&family=Oswald:wght@500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className={`${site.theme} bg-ink text-body text-sm font-sans antialiased min-h-screen flex flex-col`}>
        <RouteProgress />
        <SavingIndicator />
        <SeasonProvider>
        <AuthProvider>
        <PublicChrome>
        <header className="flex justify-center bg-navbg border-b border-line sticky top-0 z-10">
          <div className="w-full max-w-shell mx-auto px-4 md:px-8 flex items-center gap-3 md:gap-8 h-[72px]">
            <Link href="/" aria-label="EQIndex home" className="flex items-center gap-2 no-underline font-semibold text-[18px] tracking-[-0.03em] whitespace-nowrap">
              <span className="text-[#FFD700] border-[1.5px] border-[#FFD700] rounded-full w-[24px] h-[24px] inline-flex items-center justify-center text-[13px]" aria-hidden="true">✕</span>
              <span><span className="text-white">EQ</span><span className="text-[#FFD700]">Index</span></span>
            </Link>
            <Navbar />
            <div className="flex-1" />
            <NavSearch />
            <UserMenu />
          </div>
        </header>
        </PublicChrome>
        <MainArea>{children}</MainArea>
        </AuthProvider>
        </SeasonProvider>
        <PublicChrome>
        <footer className="border-t border-rowline mt-12 flex justify-center">
          <div className="w-full max-w-shell mx-auto px-4 md:px-8 pt-[26px] pb-[30px] flex justify-between items-end gap-4 flex-wrap">
            <div>
              <div className="font-semibold text-[15px] tracking-[-0.03em]"><span className="text-white">EQ</span><span className="text-[#FFD700]">Index</span></div>
              <p className="text-faint text-xs mt-1">New Zealand show-jumping results &amp; photos · © 2026</p>
            </div>
            <nav className="flex gap-5 text-[13px]">
              <Link className="text-muted no-underline" href="/about">About</Link>
              <Link className="text-muted no-underline" href="/privacy">Privacy</Link>
              <Link className="text-muted no-underline" href="/terms">Terms</Link>
              <Link className="text-muted no-underline" href="/glossary">Glossary</Link>
              <Link className="text-muted no-underline" href="/contact">Contact</Link>
            </nav>
          </div>
        </footer>
        </PublicChrome>
      </body>
    </html>
  );
}
