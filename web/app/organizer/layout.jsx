import Link from 'next/link';
import { cookies } from 'next/headers';
import { API } from '../../lib/api';
import { CARD, LINK } from '../../lib/admin-tokens';

export const metadata = { title: { default: 'Organiser', template: '%s · Organiser · EQIndex' } };

// Who may open the console: the API answers /organizer/live/me for show
// organisers, their team (scorer, verifier, entry secretary) and admins.
async function consoleAccess() {
  try {
    const token = (await cookies()).get('eq_session')?.value;
    if (!token) return { user: null, ok: false };
    const headers = { cookie: `eq_session=${token}` };
    const me = await fetch(`${API}/auth/me`, { headers, cache: 'no-store' });
    const user = me.ok ? (await me.json()).data : null;
    if (!user) return { user: null, ok: false };
    const access = await fetch(`${API}/organizer/live/me`, { headers, cache: 'no-store' });
    return { user, ok: access.ok };
  } catch {
    return { user: null, ok: false };
  }
}

// Organiser console in the public site's look: one workspace per show.
export default async function OrganizerLayout({ children }) {
  const { user, ok } = await consoleAccess();
  if (!ok) {
    return (
      <div className="mx-auto max-w-shell px-4 py-16 md:px-8">
        <p className="eyebrow">Organiser console</p>
        <h1 className="mt-4 font-display text-[38px] font-medium leading-[0.98] text-white [letter-spacing:-0.055em] md:text-[56px]">For show organisers.</h1>
        <section className={`${CARD} mt-8 max-w-2xl`}>
          <p className="text-[15px] leading-relaxed text-body">
            Run your show here: entries, start lists, live scoring and results.
            {user ? ` You are signed in as ${user.name}, which is not an organiser or show team account.` : ' Sign in with your organiser account.'}
          </p>
          <p className="mt-3 text-[14px] text-muted">
            {!user && <><Link className={LINK} href="/login?next=/organizer">Log in</Link>{' · '}</>}
            Want to run a show? <Link className={LINK} href="/contact">Ask EQIndex for an organiser account</Link>.
          </p>
        </section>
      </div>
    );
  }
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b border-line bg-navbg">
        <div className="mx-auto flex h-[64px] max-w-shell items-center gap-4 px-4 md:px-8">
          <Link href="/organizer" className="flex items-center gap-2 whitespace-nowrap text-[17px] font-semibold tracking-[-0.03em] no-underline">
            <span className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-full border-[1.5px] border-[#FFD700] text-[12px] text-[#FFD700]" aria-hidden="true">✕</span>
            <span><span className="text-white">EQ</span><span className="text-[#FFD700]">Index</span></span>
            <span className="eyebrow ml-2 hidden sm:inline">Organiser</span>
          </Link>
          <nav className="ml-4 hidden items-center gap-5 text-[14px] md:flex" aria-label="Organiser">
            <Link href="/organizer" className="text-muted no-underline hover:text-white">My shows</Link>
            <Link href="/live" className="text-muted no-underline hover:text-white" target="_blank">Live page ↗</Link>
          </nav>
          <span className="ml-auto hidden truncate text-[13px] text-muted sm:block">{user.name}</span>
          <Link href="/" className="whitespace-nowrap text-[13px] text-muted no-underline hover:text-white">Back to site</Link>
        </div>
      </header>
      <main className="mx-auto max-w-shell px-4 pb-16 pt-8 md:px-8 md:pt-12">{children}</main>
    </div>
  );
}
