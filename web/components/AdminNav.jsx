'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { API } from '../lib/api';
import CommandPalette, { useCommandPalette } from './CommandPalette';

// Top-level entry, always visible.
const MANAGE_TOP = [
  ['/admin', '◈', 'Overview'],
];

// Long MANAGE list, grouped into collapsibles so the sidebar stays tidy.
const MANAGE_GROUPS = [
  { title: 'Import', items: [
    ['/admin/import', '⇪', 'CSV Import'],
    ['/admin/assistant', '✨', 'Import Assistant'],
    ['/admin/results/review', '☑', 'Results Review', 'drafts'],
    ['/admin/results/add', '＋', 'Add Result'],
  ]},
  { title: 'Records', items: [
    ['/admin/horses', '♞', 'Horses'],
    ['/admin/horses/merge', '⇄', 'Merge horses'],
    ['/admin/riders', '◉', 'Riders'],
    ['/admin/events', '▦', 'Events'],
    ['/admin/classes', '◫', 'Classes'],
  ]},
  { title: 'Setup', items: [
    ['/admin/seasons', '◑', 'Seasons'],
    ['/admin/series', '★', 'Series'],
    ['/admin/categories', '⛉', 'Categories'],
    ['/admin/scoring', '✦', 'Scoring'],
    ['/admin/rating', '◎', 'Rating'],
  ]},
];

// Short sections stay flat — no need to collapse.
const FLAT_GROUPS = [
  { title: 'Curate', items: [
    ['/admin/review', '◐', 'Naming Review', 'review'],
    ['/admin/claims', '✔', 'Rider Claims', 'claims'],
    ['/admin/corrections', '✉', 'Corrections', 'corrections'],
    ['/admin/series-review', '◈', 'Series Review'],
  ]},
  { title: 'System', items: [
    ['/admin/users', '●', 'Users'],
    ['/admin/activity', '☰', 'Audit Log'],
    ['/admin/data', '▣', 'Data Tools'],
    ['/admin/settings', '⚙', 'Settings'],
  ]},
];

const STORE_KEY = 'eqindex-adminnav-open-v1';

const startsWithPath = (pathname, href) =>
  href === '/admin' ? pathname === '/admin' : pathname.startsWith(href);

// All nav hrefs, for longest-prefix-wins active state.
const ALL_HREFS = [
  ...MANAGE_TOP.map(([href]) => href),
  ...MANAGE_GROUPS.flatMap((g) => g.items.map(([href]) => href)),
  ...FLAT_GROUPS.flatMap((g) => g.items.map(([href]) => href)),
];

const groupOf = (pathname) =>
  MANAGE_GROUPS.find((g) => g.items.some(([href]) => startsWithPath(pathname, href)))?.title;

export default function AdminNav({ user }) {
  const pathname = usePathname() || '/admin';
  const router = useRouter();
  const [counts, setCounts] = useState({});
  const [palOpen, setPalOpen] = useCommandPalette();
  // Photographers work in Boss Media studio now — no photo/media pages
  // remain in this console, so they get an empty nav (the API blocks
  // them from every console page anyway).
  const isPhoto = user?.role === 'PHOTOGRAPHER';
  const top = isPhoto ? [] : MANAGE_TOP;
  const groups = isPhoto ? [] : MANAGE_GROUPS;
  const flat = isPhoto ? [] : FLAT_GROUPS;
  // Collapsed state only affects desktop (lg+); on mobile the headers are
  // hidden and every item stays visible in the horizontal scroll row.
  const [open, setOpen] = useState(() => {
    const defaults = Object.fromEntries(
      MANAGE_GROUPS.map((g) => [g.title, g.title === groupOf(pathname)]),
    );
    if (typeof window === 'undefined') return defaults;
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      if (saved && typeof saved === 'object') return { ...defaults, ...saved };
    } catch { /* corrupted storage — fall back to defaults */ }
    return defaults;
  });
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${API}/admin/overview`, { credentials: 'include' });
        if (!res.ok) return;
        const c = (await res.json()).data.counts;
        setCounts({ review: c.pendingReview, claims: c.pendingClaims, drafts: c.pendingDrafts });
        const corr = await fetch(`${API}/admin/corrections?status=open`, { credentials: 'include' });
        if (corr.ok) {
          const cj = await corr.json();
          setCounts((p) => ({ ...p, corrections: (cj.data || []).length }));
        }
      } catch { /* badges optional */ }
    })();
  }, []);
  // Deep links / palette jumps into a collapsed group force it open.
  useEffect(() => {
    const t = groupOf(pathname);
    if (!t) return;
    setOpen((p) => {
      if (p[t]) return p;
      const next = { ...p, [t]: true };
      try { localStorage.setItem(STORE_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  }, [pathname]);
  const toggle = (title) => setOpen((p) => {
    const next = { ...p, [title]: !p[title] };
    try { localStorage.setItem(STORE_KEY, JSON.stringify(next)); } catch {}
    return next;
  });
  const active = (href) => {
    if (!startsWithPath(pathname, href)) return false;
    if (href === '/admin') return true;
    // Longest matching href wins.
    return ALL_HREFS.every((h) =>
      h.length <= href.length || !(pathname === h || pathname.startsWith(`${h}/`)));
  };
  const currentHref = ALL_HREFS.find((h) => active(h)) || '/admin';
  const row = ([href, icon, label, badgeKey], sub = false) => {
    const on = active(href);
    const n = badgeKey ? counts[badgeKey] : null;
    return (
      <Link key={href} href={href}
        className={`flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] no-underline whitespace-nowrap transition-colors ${sub ? 'lg:pl-6' : ''} ${
            on ? 'bg-white/[0.07] text-white font-semibold' : 'text-muted hover:bg-white/5 hover:text-white'
          }`}>
        <span className="w-4 text-center text-[13px]">{icon}</span>
        {label}
        {!!n && (
          <span className="ml-auto bg-redbg text-blood text-[11px] font-bold rounded-full min-w-[18px] h-[18px] inline-flex items-center justify-center px-1">{n}</span>
        )}
      </Link>
    );
  };
  return (
    <aside className="rounded-lg border border-line bg-card lg:sticky lg:top-[76px] overflow-hidden">
      <div className="px-4 pt-3.5 pb-1 flex items-center gap-2.5">
        <span className="w-8 h-8 rounded bg-gold text-black font-extrabold inline-flex items-center justify-center text-[15px]">E</span>
        <div className="min-w-0">
          <div className="text-[13px] font-bold text-white leading-tight">Admin Console</div>
          <div className="text-[11px] text-muted truncate">{user.name} · {user.role}</div>
        </div>
      </div>
      <div className="px-4 pb-2">
        <button onClick={() => setPalOpen(true)}
          className="flex w-full items-center gap-2 rounded border border-line bg-ink px-2.5 py-[7px] text-[12px] text-faint hover:text-muted hover:border-faint cursor-pointer transition-colors">
          <span aria-hidden="true">⌕</span> Jump to…
          <kbd className="ml-auto hidden lg:inline rounded border border-line bg-card2 px-1.5 py-px text-[11px] text-muted font-sans">⌘K</kbd>
        </button>
      </div>
      {/* Phones/tablets: one compact section picker instead of the full
          sidebar, so the page content starts on the first screen. */}
      <div className="px-4 pb-3 lg:hidden">
        <label htmlFor="admin-section" className="sr-only">Admin section</label>
        <select id="admin-section" value={currentHref}
          onChange={(e) => router.push(e.target.value)}
          className="w-full rounded border border-line bg-ink px-2.5 py-2 text-[13px] text-body focus:border-gold/60 focus:outline-none">
          {top.map(([href, , label]) => <option key={href} value={href}>{label}</option>)}
          {[...groups, ...flat].map((g) => (
            <optgroup key={g.title} label={g.title}>
              {g.items.map(([href, , label, badgeKey]) => (
                <option key={href} value={href}>
                  {label}{badgeKey && counts[badgeKey] ? ` (${counts[badgeKey]})` : ''}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
      <nav aria-label="Admin" className="p-2 hidden lg:flex lg:flex-col gap-0.5">
        <div className="min-w-fit">
          <div className="hidden lg:block px-2.5 pt-3 pb-1 text-[12px] text-faint font-semibold">Manage</div>
          {top.map((item) => row(item))}
          {groups.map((g) => {
            const isOpen = !!open[g.title];
            const hasActive = g.items.some(([href]) => active(href));
            return (
              <div key={g.title} className="contents lg:block">
                <button onClick={() => toggle(g.title)} aria-expanded={isOpen}
                  className={`hidden lg:flex w-full items-center gap-1.5 rounded-md px-2.5 pt-2.5 pb-1 text-[12px] font-semibold cursor-pointer transition-colors ${hasActive ? 'text-white' : 'text-faint hover:text-muted'}`}>
                  <span aria-hidden="true" className="text-[10px] w-3">{isOpen ? '▾' : '▸'}</span>
                  {g.title}
                </button>
                <div className={`contents ${isOpen ? 'lg:block' : 'lg:hidden'}`}>
                  {g.items.map((item) => row(item, true))}
                </div>
              </div>
            );
          })}
        </div>
        {flat.map((g) => (
          <div key={g.title} className="min-w-fit">
            <div className="hidden lg:block px-2.5 pt-3 pb-1 text-[12px] text-faint font-semibold">{g.title}</div>
            {g.items.map((item) => row(item))}
          </div>
        ))}
      </nav>
      <div className="p-2 border-t border-rowline hidden lg:block">
        <Link href="/" className="flex items-center gap-2.5 rounded px-2.5 py-2 text-[13px] text-faint no-underline hover:text-white">← Back to site</Link>
      </div>
      <CommandPalette open={palOpen} onClose={() => setPalOpen(false)} role={user?.role} />
    </aside>
  );
}
