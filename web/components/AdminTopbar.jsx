'use client';
import Link from 'next/link';
import { Fragment } from 'react';
import { usePathname } from 'next/navigation';
import { adminCrumbs, isShopAdmin } from '../lib/admin-nav';
import AdminIcon from './AdminIcon';

// Opens the ⌘K palette that AdminNav owns (one palette, one shortcut).
export const PALETTE_EVENT = 'eq-admin-palette';

// Desktop top bar of the console: where you are (breadcrumb) on the left,
// search and a way back to the public site on the right. Sticky, so the
// page title never sits flush against the browser edge.
export default function AdminTopbar() {
  const pathname = usePathname();
  const crumbs = adminCrumbs(pathname);
  return (
    <header className="sticky top-0 z-10 hidden lg:flex h-14 items-center gap-4 border-b border-line bg-ink/85 backdrop-blur px-8">
      <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
        <ol className="flex min-w-0 items-center gap-1.5 text-[13px]">
          {crumbs.map((c, i) => {
            const last = i === crumbs.length - 1;
            return (
              <Fragment key={`${c.label}-${i}`}>
                {i > 0 && <li aria-hidden="true" className="text-faint">/</li>}
                <li className="min-w-0 truncate">
                  {last ? (
                    <span aria-current="page" className="font-medium text-white">{c.label}</span>
                  ) : c.href ? (
                    <Link href={c.href} className="text-muted no-underline hover:text-white transition-colors duration-150 ease-out">{c.label}</Link>
                  ) : (
                    <span className="text-muted">{c.label}</span>
                  )}
                </li>
              </Fragment>
            );
          })}
        </ol>
      </nav>
      <button type="button" onClick={() => window.dispatchEvent(new Event(PALETTE_EVENT))}
        className="flex w-[260px] items-center gap-2 rounded-md border border-line bg-card px-3 py-[7px] text-[13px] text-faint hover:text-muted hover:border-faint cursor-pointer transition-colors duration-150 ease-out">
        <AdminIcon name="search" className="w-3.5 h-3.5" /> Search…
        <kbd className="ml-auto rounded border border-line bg-card2 px-1.5 py-px text-[11px] text-muted font-sans">⌘K</kbd>
      </button>
      <Link href={isShopAdmin(pathname) ? '/eq365' : '/'} className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-[7px] text-[13px] text-body no-underline hover:bg-white/[0.04] hover:text-white transition-colors duration-150 ease-out">
        View site <AdminIcon name="external" className="w-3.5 h-3.5" />
      </Link>
    </header>
  );
}
