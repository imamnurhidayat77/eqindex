import Link from 'next/link';
import { cookies } from 'next/headers';
import { API } from '../../lib/api';
import { CARD, LINK } from '../../lib/admin-tokens';
import AdminNav from '../../components/AdminNav';
import AdminTopbar from '../../components/AdminTopbar';
import styles from './admin.module.css';
import { SITE_NAME } from '../../lib/products';
import { canActAs, roleName, rolesOf } from '../../lib/roles.mjs';

export const metadata = { title: { default: 'Admin', template: `%s · Admin · ${SITE_NAME}` } };

async function currentUser() {
  try {
    const token = (await cookies()).get('eq_session')?.value;
    if (!token) return null;
    const res = await fetch(`${API}/auth/me`, {
      headers: { cookie: `eq_session=${token}` }, cache: 'no-store',
    });
    if (!res.ok) return null;
    return (await res.json()).data;
  } catch {
    return null;
  }
}

export default async function AdminLayout({ children }) {
  const user = await currentUser();
  // Photographers get the media side of the console (nav filters the rest);
  // every API route still enforces its own role.
  const allowed = canActAs(user, 'PHOTOGRAPHER');
  if (!allowed) {
    return (
      <div className="max-w-shell mx-auto px-4 md:px-7 py-10">
        <section className={CARD}>
          <h1 className="font-display text-[24px] font-semibold tracking-tight">Restricted</h1>
          <p className="text-muted text-sm mt-2">
            The admin console requires an <b className="text-body">ADMIN</b> or photographer account.
            {user ? ` You are signed in as ${user.name} (${rolesOf(user).map(roleName).join(', ') || 'Public'}).` : ' You are not signed in.'}{' '}
            <Link className={LINK} href="/login?next=/admin">Log in →</Link>
            {' · '}<Link className={LINK} href="/">Back to site</Link>
          </p>
        </section>
      </div>
    );
  }
  return (
    <div className={`${styles.theme} min-h-screen lg:grid lg:grid-cols-[240px_minmax(0,1fr)]`}>
      <AdminNav user={user} brandClassName={styles.brand} />
      <div className="min-w-0">
        <AdminTopbar />
        <div className="px-4 md:px-8 py-6 md:py-8">
          <div className="max-w-[1440px]">{children}</div>
        </div>
      </div>
    </div>
  );
}
