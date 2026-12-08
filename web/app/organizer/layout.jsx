import Link from 'next/link';
import { cookies } from 'next/headers';
import { API } from '../../lib/api';
import { CARD, LINK } from '../../lib/admin-tokens';
import { H1 } from '../../lib/tokens';
import Shell from '../../components/organizer/Shell';

export const metadata = { title: { default: 'Organiser', template: '%s · Organiser · EQEvents' } };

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
    if (!access.ok) return { user, ok: false };
    const who = (await access.json()).data || {};
    const org = who.organizer?.name || (who.admin ? 'EQEvents admin' : 'Show team');
    return { user: { name: user.name, email: user.email, org_name: org, admin: !!who.admin, team_only: !who.admin && !who.organizer }, ok: true };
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
        <h1 className={`mt-4 ${H1} text-white`}>For show organisers.</h1>
        <section className={`${CARD} mt-8 max-w-2xl`}>
          <p className="text-[15px] leading-relaxed text-body">
            Run your show here: entries, start lists, live scoring and results.
            {user ? ` You are signed in as ${user.name}, which is not an organiser or show team account.` : ' Sign in with your organiser account.'}
          </p>
          <p className="mt-3 text-[14px] text-muted">
            {!user && <><Link className={LINK} href="/login?next=/organizer">Log in</Link>{' · '}</>}
            Want to run a show? <Link className={LINK} href="/register/organizer">Ask for an organiser account</Link>.
          </p>
        </section>
      </div>
    );
  }
  return <Shell user={user}>{children}</Shell>;
}
