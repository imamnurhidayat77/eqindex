'use client';
// The organiser console frame: a left sidebar (shows, the open show's
// sections with their progress, account) and a top bar with breadcrumbs.
// A show workspace tells the frame which show is open via useShell().
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth';
import { initials } from '../../lib/event-highlights.mjs';
import { STATE_LABEL } from '../../lib/organizer.mjs';
import { BRAND_HEAD, BRAND_TAIL } from '../../lib/products';

const ShellCtx = createContext({ setShow: () => {} });
export const useShell = () => useContext(ShellCtx);

const tabHref = (id, k) => `/organizer/shows/${id}${k === 'overview' ? '' : `?tab=${k}`}`;
// Switch a show's tab in the browser only: no server round trip, so the
// sidebar and the workspace stay put (Next keeps useSearchParams in sync).
export function switchTab(id, k) {
  window.history.pushState(null, '', tabHref(id, k));
}

const ITEM = 'flex h-9 items-center gap-3 px-3 text-[14px] no-underline transition-colors duration-150 ease-out';
const itemTone = (on) => (on ? 'bg-card2 text-white' : 'text-muted hover:bg-card hover:text-white');

function Logo() {
  return (
    <Link href="/organizer" className="flex items-center gap-2 whitespace-nowrap text-[17px] font-semibold tracking-[-0.03em] no-underline">
      <span className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-full border-[1.5px] border-[#FFD700] text-[12px] text-[#FFD700]" aria-hidden="true">✕</span>
      <span><span className="text-white">{BRAND_HEAD}</span><span className="text-[#FFD700]">{BRAND_TAIL}</span></span>
    </Link>
  );
}

function NavIcon({ d }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
  );
}
const ICON = {
  shows: 'M2.5 3.5h11v9h-11zM2.5 6.5h11M5.5 2v3M10.5 2v3',
  add: 'M8 3v10M3 8h10',
  live: 'M2 8h2l2-4 4 8 2-4h2',
  scan: 'M2.5 5.5v-3h3M10.5 2.5h3v3M13.5 10.5v3h-3M5.5 13.5h-3v-3M2.5 8h11',
  back: 'M10 3.5 5.5 8l4.5 4.5',
  out: 'M6 2.5H3v11h3M10.5 5l3 3-3 3M13.5 8H6.5',
};

function Sidebar({ user, show, onNavigate }) {
  const path = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const { logout } = useAuth();
  const tab = search.get('tab') || 'overview';
  const doneCount = (show?.steps || []).filter((s) => s.done).length;
  const total = show?.steps?.length || 0;
  const [leaving, setLeaving] = useState(false);
  async function out() {
    setLeaving(true);
    await logout();
    router.push('/login');
  }
  return (
    <nav aria-label="Organiser" className="flex h-full flex-col">
      <div className="flex h-16 shrink-0 items-center border-b border-line px-5"><Logo /></div>
      <div className="border-b border-line px-5 py-4">
        <p className="eyebrow">Organiser</p>
        <p className="mt-1.5 truncate text-[15px] font-semibold text-white" title={user.org_name || user.name}>{user.org_name || user.name}</p>
      </div>
      <div className="flex-1 overflow-y-auto px-3 py-4">
        <ul className="space-y-0.5">
          <li><Link href="/organizer" onClick={onNavigate} aria-current={path === '/organizer' ? 'page' : undefined} className={`${ITEM} ${itemTone(path === '/organizer')}`}><NavIcon d={ICON.shows} />Shows</Link></li>
          {!user.team_only && <li><Link href="/organizer/new" onClick={onNavigate} aria-current={path === '/organizer/new' ? 'page' : undefined} className={`${ITEM} ${itemTone(path === '/organizer/new')}`}><NavIcon d={ICON.add} />New show</Link></li>}
          <li><Link href="/organizer/checkin" onClick={onNavigate} aria-current={path === '/organizer/checkin' ? 'page' : undefined} className={`${ITEM} ${itemTone(path === '/organizer/checkin')}`}><NavIcon d={ICON.scan} />Check in</Link></li>
          <li><a href="/live" target="_blank" rel="noopener noreferrer" className={`${ITEM} ${itemTone(false)}`}><NavIcon d={ICON.live} />Live page<span className="ml-auto text-[12px] text-faint">↗</span></a></li>
          {user.admin && <li><Link href="/admin/live" onClick={onNavigate} className={`${ITEM} ${itemTone(false)}`}><NavIcon d={ICON.shows} />Back to admin</Link></li>}
        </ul>

        {show && (
          <div className="mt-6">
            <p className="eyebrow px-3">This show</p>
            <p className="mt-2 px-3 text-[14px] font-medium leading-snug text-white [overflow-wrap:anywhere]">{show.name}</p>
            <p className="mt-1 px-3 text-[12px] text-muted">{STATE_LABEL[show.state] || show.state}{total ? ` · ${doneCount} of ${total} steps done` : ''}</p>
            {total > 0 && (
              <div className="mx-3 mt-2.5 h-[3px] bg-line" aria-hidden="true">
                <div className="h-full bg-white transition-[width] duration-300 ease-out" style={{ width: `${(doneCount / total) * 100}%` }} />
              </div>
            )}
            <ul className="mt-3 space-y-0.5">
              {show.tabs.map(([k, label]) => {
                const on = path === `/organizer/shows/${show.id}` && tab === k;
                return (
                  <li key={k}>
                    <Link href={tabHref(show.id, k)} scroll={false}
                      onClick={(e) => {
                        if (path === `/organizer/shows/${show.id}` && !e.metaKey && !e.ctrlKey) { e.preventDefault(); switchTab(show.id, k); }
                        onNavigate?.();
                      }}
                      aria-current={on ? 'page' : undefined} className={`${ITEM} ${itemTone(on)}`}>
                      {label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
      <div className="border-t border-line p-3">
        <div className="flex items-center gap-3 px-2 py-2">
          <span aria-hidden="true" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-card2 text-[12px] font-semibold text-muted ring-1 ring-inset ring-line">{initials(user.name || user.email || '?')}</span>
          <div className="min-w-0">
            <p className="truncate text-[13px] font-medium text-white">{user.name}</p>
            <p className="truncate text-[12px] text-faint">{user.email}</p>
          </div>
        </div>
        <div className="mt-1 grid grid-cols-2 gap-1">
          <Link href="/" className={`${ITEM} ${itemTone(false)} h-8 text-[13px]`}><NavIcon d={ICON.back} />Site</Link>
          <button type="button" onClick={out} className={`${ITEM} ${itemTone(false)} h-8 cursor-pointer text-[13px]`}><NavIcon d={ICON.out} />{leaving ? 'Logging out…' : 'Log out'}</button>
        </div>
      </div>
    </nav>
  );
}

function Crumbs({ show }) {
  const path = usePathname();
  const search = useSearchParams();
  const items = [{ label: 'Shows', href: '/organizer' }];
  if (path === '/organizer/new') items.push({ label: 'New show' });
  else if (path.startsWith('/organizer/live/')) items.push({ label: 'Class console' });
  else if (show && (path.endsWith('/ring') || path.endsWith('/print'))) {
    items.push({ label: show.name, href: `/organizer/shows/${show.id}` });
    items.push({ label: path.endsWith('/ring') ? 'Ring mode' : 'Print' });
  } else if (show && path.startsWith('/organizer/shows/')) {
    const k = search.get('tab') || 'overview';
    items.push({ label: show.name, href: `/organizer/shows/${show.id}` });
    items.push({ label: show.tabs.find(([t]) => t === k)?.[1] || 'Overview' });
  }
  if (items.length === 1) items[0].href = undefined;
  return (
    <ol className="flex min-w-0 items-center gap-2 text-[13px]" aria-label="Breadcrumb">
      {items.map((c, i) => (
        <li key={i} className="flex min-w-0 items-center gap-2">
          {i > 0 && <span aria-hidden="true" className="text-faint">/</span>}
          {c.href
            ? <Link href={c.href} className="truncate text-muted no-underline hover:text-white">{c.label}</Link>
            : <span aria-current="page" className="truncate text-white">{c.label}</span>}
        </li>
      ))}
    </ol>
  );
}

export default function Shell({ user, children }) {
  const [show, setShow] = useState(null);
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => {
    if (!open) return undefined;
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open]);
  const ctx = useMemo(() => ({ setShow }), []);
  const current = show && path.startsWith(`/organizer/shows/${show.id}`) ? show : null;

  return (
    <ShellCtx.Provider value={ctx}>
      <div className="min-h-screen lg:grid lg:grid-cols-[256px_minmax(0,1fr)] print:block">
        <aside className="sticky top-0 hidden h-screen border-r border-line bg-navbg lg:block print:!hidden">
          <Sidebar user={user} show={current} />
        </aside>
        {open && (
          <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
            <button type="button" aria-label="Close menu" className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
            <div className="absolute inset-y-0 left-0 w-[280px] border-r border-line bg-navbg">
              <Sidebar user={user} show={current} onNavigate={() => setOpen(false)} />
            </div>
          </div>
        )}
        <div className="min-w-0">
          <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-navbg/95 px-4 backdrop-blur md:px-8 print:hidden">
            <button type="button" onClick={() => setOpen(true)} aria-label="Open menu"
              className="-ml-1 inline-flex h-9 w-9 cursor-pointer items-center justify-center text-muted hover:text-white lg:hidden">
              <svg aria-hidden="true" viewBox="0 0 16 16" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"><path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" /></svg>
            </button>
            <Crumbs show={current} />
            <span className="ml-auto hidden text-[12px] text-faint sm:block">Organiser console</span>
          </header>
          <main className="mx-auto max-w-[1360px] px-4 pb-20 pt-8 md:px-8 md:pt-10 print:max-w-none print:p-0">{children}</main>
        </div>
      </div>
    </ShellCtx.Provider>
  );
}
