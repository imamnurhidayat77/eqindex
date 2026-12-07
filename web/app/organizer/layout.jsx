import Link from 'next/link';
import { cookies } from 'next/headers';
import { API } from '../../lib/api';
import { CARD, LINK } from '../../lib/admin-tokens';
import styles from '../admin/admin.module.css';

export const metadata = { title: { default: 'Organiser', template: '%s · Organiser · EQIndex' } };

const ALLOWED_ROLES = ['ORGANIZER', 'ADMIN'];

async function currentUser() {
  try {
    const token = (await cookies()).get('eq_session')?.value;
    if (!token) return null;
    const res = await fetch(`${API}/auth/me`, { headers: { cookie: `eq_session=${token}` }, cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()).data;
  } catch {
    return null;
  }
}

// Organiser console: the organiser's own shows only (every API call is
// scoped server-side), in the admin console's look but without its menu.
export default async function OrganizerLayout({ children }) {
  const user = await currentUser();
  if (!user || !ALLOWED_ROLES.includes(user.role)) {
    return (
      <div className="max-w-shell mx-auto px-4 md:px-7 py-10">
        <section className={CARD}>
          <h1 className="font-display text-[24px] font-semibold tracking-tight">Organisers only</h1>
          <p className="text-muted text-sm mt-2">
            This page is for show organisers.
            {user ? ` You are signed in as ${user.name}, which is not an organiser account.` : ' You are not signed in.'}{' '}
            {!user && <><Link className={LINK} href="/login?next=/organizer">Log in →</Link>{' · '}</>}
            <Link className={LINK} href="/">Back to site</Link>
          </p>
        </section>
      </div>
    );
  }
  return (
    <div className={`${styles.theme} console min-h-screen`}>
      <header className="sticky top-0 z-10 border-b border-line bg-ink/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center gap-4 px-4 md:px-8">
          <Link href="/organizer/live" className={`${styles.brand} flex items-center gap-2 no-underline font-semibold text-[15px] whitespace-nowrap`}>
            <span className="text-gold border-[1.5px] border-gold rounded-full w-[20px] h-[20px] inline-flex items-center justify-center text-[11px]" aria-hidden="true">✕</span>
            <span><span className="text-white">EQ</span><span className="text-gold">Index</span></span>
            <span className="rounded border border-line px-1.5 py-px text-[11px] font-semibold text-muted">Organiser</span>
          </Link>
          <span className="ml-auto hidden truncate text-[13px] text-muted sm:block">{user.name}</span>
          <Link href="/" className="whitespace-nowrap text-[13px] text-muted no-underline hover:text-white">Back to site</Link>
        </div>
      </header>
      <main className="mx-auto max-w-[1440px] px-4 py-6 md:px-8 md:py-8">{children}</main>
    </div>
  );
}
