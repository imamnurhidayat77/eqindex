'use client';
// EQMarket sections: sponsor deals, the Sponsor Exchange (riders and
// ambassador briefs) and the member's own pages.
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';

const PUBLIC = [['/market', 'Sponsor deals'], ['/market/riders', 'Riders'], ['/market/ambassadors', 'Ambassador briefs']];
const MINE = [['/market/sponsor-profile', 'My sponsor profile'], ['/market/briefs', 'My briefs']];

const active = (path, href) => (href === '/market' ? path === href : path === href || path.startsWith(`${href}/`));

function Tab({ href, label, path }) {
  const on = active(path, href);
  return (
    <Link href={href} aria-current={on ? 'page' : undefined}
      className={`whitespace-nowrap rounded px-3.5 py-[7px] text-[13px] no-underline transition-colors duration-150 ${on ? 'bg-ink font-medium text-white shadow-sm' : 'text-muted hover:text-white'}`}>{label}</Link>
  );
}

export default function MarketNav() {
  const path = usePathname() || '';
  const strip = useRef(null);
  // On a phone the tabs scroll sideways: keep the current one in view.
  useEffect(() => {
    const box = strip.current, on = box?.querySelector('[aria-current="page"]');
    if (box && on) box.scrollLeft = on.offsetLeft - box.offsetLeft - 4;
  }, [path]);
  return (
    <nav aria-label="EQMarket" className="mb-6 flex flex-wrap items-center justify-between gap-2">
      <div ref={strip} className="flex max-w-full gap-1 overflow-x-auto rounded-md border border-line bg-card2 p-1">
        {PUBLIC.map(([href, label]) => <Tab key={href} href={href} label={label} path={path} />)}
      </div>
      <div className="flex max-w-full gap-1 overflow-x-auto">
        {MINE.map(([href, label]) => <Tab key={href} href={href} label={label} path={path} />)}
      </div>
    </nav>
  );
}
