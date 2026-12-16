import Link from 'next/link';
import './globals.css';
import site from './site.module.css';
import { FooterSwitch } from '../components/eq365/ShopFooter';
import Navbar, { HeaderTools, SiteBrand } from '../components/Navbar';
import RouteProgress from '../components/RouteProgress';
import SavingIndicator from '../components/SavingIndicator';
import TableLabels from '../components/TableLabels';
import { SeasonProvider } from '../components/global';
import { AuthProvider } from '../components/auth';
import UserMenu from '../components/UserMenu';
import Pix6App from '../components/Pix6App';
import Pix6Chrome from '../components/Pix6Chrome';
import Pix6Page from '../components/Pix6Page';
import pix6Chrome from '../components/Pix6Chrome.module.css';
import { PublicChrome, MainArea } from '../components/SiteChrome';
import { BOSSMEDIA_URL, MEDIA_NAME } from '../lib/bossmedia';
import { BRAND_HEAD, BRAND_TAIL, EQ365, EQEVENTS, EQX, PIX6, SITE_NAME, currentProduct, hrefFor, productUrls } from '../lib/products';

const PRODUCT = currentProduct();
const SITE_URL = productUrls()[PRODUCT];

// Tab title, search description and footer line per site.
const COPY = {
  [EQEVENTS]: ['EQEvents · Enter NZ show jumping shows and follow them live',
    'Enter New Zealand show jumping shows, pay online and follow live scoring from the ring.',
    'New Zealand show-jumping entries & live scoring'],
  [EQ365]: ['EQ365 · Second-hand tack from New Zealand riders',
    'Buy and sell second-hand saddles, bridles, rugs and boots. Riders post, buyers message them directly.',
    'Second-hand tack from New Zealand riders'],
  [EQX]: ['EQX · Horses for sale, lease and syndication in New Zealand',
    'New Zealand show jumpers for sale, lease or syndication, each with its EQIndex competition record. Message the owner directly.',
    'Horses for sale, lease and syndication'],
  [PIX6]: ['PIX6 · Pick the horses, beat your friends',
    'A free game on New Zealand show jumping: pick five horses in each featured class, name a White Knight, draw a Dark Horse.',
    'Free picking game on New Zealand show jumping'],
};
const [TITLE, DESCRIPTION, TAGLINE] = COPY[PRODUCT] || ['EQIndex · NZ show jumping results and ratings',
  'New Zealand show jumping results, horse and rider ratings, series standings and event photos.',
  'New Zealand show-jumping results & photos'];

// iOS shows a launch image only when one matches the phone exactly (Imam
// 2026-12-17 "feel native"): [width, height, pixel ratio] in device pixels.
const SPLASH = [[1320, 2868, 3], [1206, 2622, 3], [1290, 2796, 3], [1179, 2556, 3], [1284, 2778, 3],
  [1170, 2532, 3], [1242, 2688, 3], [1125, 2436, 3], [828, 1792, 2], [750, 1334, 2]];
function pix6Splash() {
  return SPLASH.map(([w, h, r]) => ({
    url: `/pix6/splash/splash-${w}x${h}.png`,
    media: `(device-width: ${w / r}px) and (device-height: ${h / r}px) and (-webkit-device-pixel-ratio: ${r}) and (orientation: portrait)`,
  }));
}

// PIX6 installs as a phone app (Charles 2026-12-16); the other sites stay plain websites.
const IS_PIX6 = PRODUCT === PIX6;
const PIX6_APP = {
  manifest: '/pix6/manifest.webmanifest',
  icons: { icon: '/pix6/icon-32.png', apple: '/pix6/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'PIX6', statusBarStyle: 'black-translucent', startupImage: pix6Splash() },
};

export const metadata = {
  ...(SITE_URL ? { metadataBase: new URL(SITE_URL) } : {}),
  title: { default: TITLE, template: `%s · ${SITE_NAME}` },
  description: DESCRIPTION,
  ...(IS_PIX6 ? PIX6_APP : {}),
};
export const viewport = { width: 'device-width', initialScale: 1, ...(IS_PIX6 ? { themeColor: '#0E1014', viewportFit: 'cover' } : {}) };
// Installed PIX6 swaps the website header and footer for app bars (Pix6Chrome).
const webOnly = IS_PIX6 ? pix6Chrome.webOnly : '';

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&family=Geist:wght@500;600;700&family=Inter:wght@400;500;600;700;800&family=Oswald:wght@500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className={`${site.theme} ${IS_PIX6 ? `pix6 ${pix6Chrome.body}` : ''} bg-ink text-body text-sm font-sans antialiased min-h-screen flex flex-col`}>
        <RouteProgress />
        <SavingIndicator />
        <TableLabels />
        <SeasonProvider>
        <AuthProvider>
        <PublicChrome>
        <header className={`${webOnly} flex justify-center bg-navbg border-b border-line sticky top-0 z-10`}>
          <div className="w-full max-w-shell mx-auto px-4 md:px-8 flex items-center gap-3 md:gap-8 h-[72px]">
            <SiteBrand />
            {/* Navbar fills the middle (its tabs or a spacer) and pushes the tools right. */}
            <Navbar />
            <HeaderTools />
            <UserMenu />
          </div>
        </header>
        </PublicChrome>
        <MainArea>{IS_PIX6 ? <Pix6Page>{children}</Pix6Page> : children}</MainArea>
        {/* Inside AuthProvider: the Me tab needs the signed-in user. */}
        {IS_PIX6 && <><Pix6Chrome /><Pix6App /></>}
        </AuthProvider>
        </SeasonProvider>
        <PublicChrome>
        <FooterSwitch>
        <footer className={`${webOnly} border-t border-rowline mt-12 flex justify-center`}>
          <div className="w-full max-w-shell mx-auto px-4 md:px-8 pt-[26px] pb-[30px] flex justify-between items-end gap-4 flex-wrap">
            <div>
              <div className="font-semibold text-[15px] tracking-[-0.03em]"><span className="text-white">{BRAND_HEAD}</span><span className="text-[#FFD700]">{BRAND_TAIL}</span></div>
              <p className="text-faint text-xs mt-1">{TAGLINE} · © 2026</p>
            </div>
            <nav className="flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
              <Link className="text-muted no-underline" href="/about">About</Link>
              <Link className="text-muted no-underline" href="/privacy">Privacy</Link>
              <Link className="text-muted no-underline" href="/terms">Terms</Link>
              {![EQ365, EQX, PIX6].includes(PRODUCT) && <Link className="text-muted no-underline" href={hrefFor('/glossary')}>Glossary</Link>}
              <Link className="text-muted no-underline" href="/contact">Contact</Link>
              <a className="text-muted no-underline" href={BOSSMEDIA_URL}>{MEDIA_NAME} <span aria-hidden="true">↗</span></a>
            </nav>
          </div>
        </footer>
        </FooterSwitch>
        </PublicChrome>
      </body>
    </html>
  );
}
