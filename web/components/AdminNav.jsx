'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { API } from '../lib/api';
import { SHOP_ADMIN, SHOP_ADMIN_NAV, activeAdminHref, adminNavFor, isShopAdmin } from '../lib/admin-nav';
import { BRAND_HEAD, BRAND_TAIL, EQ365, PRODUCT_NAMES, SITE_NAME, crossUrl, currentProduct, otherSites, productUrls } from '../lib/products';

// Split deploy: this admin's own pages, plus links to the other sites' admins.
const NAV = adminNavFor(currentProduct());
const OTHER_ADMINS = otherSites().map((p) => ({ name: PRODUCT_NAMES[p], href: crossUrl(productUrls()[p], '/admin') }));
const isOtherAdmin = (href) => OTHER_ADMINS.some((o) => o.href === href);
import { useAuth } from './auth';
import AdminIcon from './AdminIcon';
import CommandPalette, { useCommandPalette } from './CommandPalette';
import { PALETTE_EVENT } from './AdminTopbar';
import { hasRole } from '../lib/roles.mjs';

const COLOR_EASE = 'transition-colors duration-150 ease-out';
const ICON_BTN = `w-8 h-8 shrink-0 rounded-md text-faint hover:text-white hover:bg-white/[0.06] inline-flex items-center justify-center cursor-pointer ${COLOR_EASE}`;

function Brand({ className = '', shop = false }) {
  return (
    <Link href={shop ? SHOP_ADMIN : '/admin'} className={`${className} flex items-center gap-2 no-underline font-semibold text-[15px] whitespace-nowrap`}>
      <span className="text-gold border-[1.5px] border-gold rounded-full w-[20px] h-[20px] inline-flex items-center justify-center text-[11px]" aria-hidden="true">✕</span>
      <span><span className="text-white">{shop ? 'EQ' : BRAND_HEAD}</span><span className="text-gold">{shop ? PRODUCT_NAMES[EQ365].slice(2) : BRAND_TAIL}</span></span>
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
  // Under /admin/eq365 the shop admin shows only its own pages.
  const shop = isShopAdmin(pathname) && currentProduct() !== EQ365;
  const isAdmin = hasRole(user, 'ADMIN');
  const sections = !isAdmin ? [] : shop ? SHOP_ADMIN_NAV : NAV;
  // Way out of the shop admin to the main console on this site.
  const backToMain = shop && currentProduct() !== EQ365;
  const current = activeAdminHref(pathname);

  // The top bar's search button opens this palette.
  useEffect(() => {
    const open = () => setPalOpen(true);
    window.addEventListener(PALETTE_EVENT, open);
    return () => window.removeEventListener(PALETTE_EVENT, open);
  }, [setPalOpen]);

  useEffect(() => {
    if (!sections.length) return;
    (async () => {
      try {
        const res = await fetch(`${API}/admin/overview`, { credentials: 'include' });
        if (!res.ok) return;
        const c = (await res.json()).data.counts;
        setCounts({ drafts: c.pendingDrafts, review: c.pendingReview, claims: c.pendingClaims, corrections: c.openCorrections, breeders: c.newNoBreeder, stallions: c.newNoSire,
          eq365Enquiries: c.eq365Enquiries, eq365Listings: c.eq365Listings, eqxListings: c.eqxListings, horseClaims: c.horseClaims });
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
        <Brand className={brandClassName} shop={shop} />
        <label htmlFor="admin-section" className="sr-only">Admin section</label>
        <select id="admin-section" value={current} onChange={(e) => { const to = e.target.value; if (isOtherAdmin(to)) window.location.assign(to); else router.push(to); }}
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
          {backToMain && <option value="/admin">{SITE_NAME} admin</option>}
          {!shop && sections.length > 0 && OTHER_ADMINS.map((o) => <option key={o.href} value={o.href}>{o.name} admin ↗</option>)}
        </select>
        <button type="button" onClick={() => setPalOpen(true)} aria-label="Search the console"
          className="shrink-0 w-9 h-9 rounded-md border border-line bg-card text-muted inline-flex items-center justify-center hover:text-white">
          <AdminIcon name="search" />
        </button>
      </div>

      <div className="hidden lg:flex h-14 items-center border-b border-line px-4">
        <Brand className={brandClassName} shop={shop} />
      </div>

      <nav aria-label="Admin" className="hidden lg:block flex-1 overflow-y-auto px-2.5 pt-1 pb-4">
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
        {backToMain && (
          <Link href="/admin" className={`mt-5 flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] no-underline whitespace-nowrap text-muted hover:bg-card2 hover:text-white ${COLOR_EASE}`}>
            <AdminIcon name="home" className="w-4 h-4" />
            <span className="truncate">Back to {SITE_NAME} admin</span>
          </Link>
        )}
        {!shop && sections.length > 0 && OTHER_ADMINS.map((o, i) => (
          <a key={o.href} href={o.href} className={`${i ? '' : 'mt-5 '}flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] no-underline whitespace-nowrap text-muted hover:bg-card2 hover:text-white ${COLOR_EASE}`}>
            <AdminIcon name="layers" className="w-4 h-4" />
            <span className="truncate">{o.name} admin</span>
            <span className="ml-auto text-faint" aria-hidden="true">↗</span>
          </a>
        ))}
      </nav>

      <div className="hidden lg:flex items-center gap-2.5 border-t border-line px-4 py-3">
        <span className="w-8 h-8 shrink-0 rounded-full bg-card2 border border-line inline-flex items-center justify-center text-[13px] font-semibold text-gold" aria-hidden="true">
          {(user?.name || '?').trim().charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold text-white" title={user?.name}>{user?.name}</div>
          <div className="text-[11px] text-faint">{isAdmin ? 'Administrator' : 'Photographer'}</div>
        </div>
        <button type="button" onClick={signOut} title="Log out" aria-label="Log out" className={ICON_BTN}>
          <AdminIcon name="logout" />
        </button>
      </div>
      <CommandPalette open={palOpen} onClose={() => setPalOpen(false)} role={isAdmin ? 'ADMIN' : 'PHOTOGRAPHER'} />
    </aside>
  );
}
