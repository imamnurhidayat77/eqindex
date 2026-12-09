import Link from 'next/link';
import './globals.css';
import site from './site.module.css';
import Navbar, { HeaderTools, SiteBrand } from '../components/Navbar';
import RouteProgress from '../components/RouteProgress';
import SavingIndicator from '../components/SavingIndicator';
import TableLabels from '../components/TableLabels';
import { SeasonProvider } from '../components/global';
import { AuthProvider } from '../components/auth';
import UserMenu from '../components/UserMenu';
import { PublicChrome, MainArea } from '../components/SiteChrome';
import { BOSSMEDIA_URL, MEDIA_NAME } from '../lib/bossmedia';
import { BRAND_TAIL, EQ365, EQEVENTS, SITE_NAME, currentProduct, hrefFor, productUrls } from '../lib/products';

const PRODUCT = currentProduct();
const SITE_URL = productUrls()[PRODUCT];

// Tab title, search description and footer line per site.
const COPY = {
  [EQEVENTS]: ['EQEvents · Enter NZ show jumping shows and follow them live',
    'Enter New Zealand show jumping shows, pay online and follow live scoring from the ring.',
    'New Zealand show-jumping entries & live scoring'],
  [EQ365]: ['EQ365 · Gear, supplements and horses for New Zealand riders',
    'EQMarket, EQSupplements and EQX: the year-round marketplace for New Zealand equestrians. Coming soon.',
    'New Zealand equestrian marketplace'],
};
const [TITLE, DESCRIPTION, TAGLINE] = COPY[PRODUCT] || ['EQIndex · NZ show jumping results and ratings',
  'New Zealand show jumping results, horse and rider ratings, series standings and event photos.',
  'New Zealand show-jumping results & photos'];

export const metadata = {
  ...(SITE_URL ? { metadataBase: new URL(SITE_URL) } : {}),
  title: { default: TITLE, template: `%s · ${SITE_NAME}` },
  description: DESCRIPTION,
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
        <TableLabels />
        <SeasonProvider>
        <AuthProvider>
        <PublicChrome>
        <header className="flex justify-center bg-navbg border-b border-line sticky top-0 z-10">
          <div className="w-full max-w-shell mx-auto px-4 md:px-8 flex items-center gap-3 md:gap-8 h-[72px]">
            <SiteBrand />
            <Navbar />
            <div className="flex-1" />
            <HeaderTools />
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
              <div className="font-semibold text-[15px] tracking-[-0.03em]"><span className="text-white">EQ</span><span className="text-[#FFD700]">{BRAND_TAIL}</span></div>
              <p className="text-faint text-xs mt-1">{TAGLINE} · © 2026</p>
            </div>
            <nav className="flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
              <Link className="text-muted no-underline" href="/about">About</Link>
              <Link className="text-muted no-underline" href="/privacy">Privacy</Link>
              <Link className="text-muted no-underline" href="/terms">Terms</Link>
              {PRODUCT !== EQ365 && <Link className="text-muted no-underline" href={hrefFor('/glossary')}>Glossary</Link>}
              <Link className="text-muted no-underline" href="/contact">Contact</Link>
              <a className="text-muted no-underline" href={BOSSMEDIA_URL}>{MEDIA_NAME} <span aria-hidden="true">↗</span></a>
              {PRODUCT !== EQ365 && <a className="text-muted no-underline" href={hrefFor('/eq365')}>EQ365</a>}
              {PRODUCT !== EQ365 && <Link className="text-muted no-underline" href={hrefFor('/eq365/sell')}>Sell on EQ365</Link>}
            </nav>
          </div>
        </footer>
        </PublicChrome>
      </body>
    </html>
  );
}
