'use client';
import { usePathname } from 'next/navigation';

// The admin console draws its own full-width shell (sidebar + content), so
// the public header, footer and 1240px column step aside under /admin.
const isConsole = (p) => ['/admin', '/organizer'].some((root) => p === root || (p || '').startsWith(`${root}/`));

export function PublicChrome({ children }) {
  return isConsole(usePathname()) ? null : children;
}

export function MainArea({ children }) {
  const consolePage = isConsole(usePathname());
  return (
    <main className={consolePage ? 'flex-1 w-full' : 'flex-1 w-full max-w-shell mx-auto px-4 md:px-8 py-5 md:py-7'}>
      {children}
    </main>
  );
}
