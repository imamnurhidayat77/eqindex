import Link from 'next/link';
import { cookies } from 'next/headers';
import { API } from '../../lib/api';
import { CARD, EMPTY, H1, LINK } from '../../lib/admin-tokens';
import { nzDateTime, timeAgo } from '../../lib/dates';
import { actionLabel, actorName, isConsoleActivity } from '../../lib/admin-nav';
import AdminCharts from '../../components/AdminCharts';
import AdminIcon from '../../components/AdminIcon';
import ShowsAdminOverview from '../../components/live/ShowsAdminOverview';
import { redirect } from 'next/navigation';
import { EQ365, EQEVENTS, EQX, PIX6, currentProduct, hrefFor } from '../../lib/products';
import { hasRole } from '../../lib/roles.mjs';

export const dynamic = 'force-dynamic';

// Headline counts; each links to the admin page that manages it.
const KPIS = [
  ['Horses', 'horses', '/admin/horses'],
  ['Riders', 'riders', '/admin/riders'],
  ['Events', 'events', '/admin/events'],
  ['Rounds', 'rounds', '/admin/classes'],
];

// Everything that waits on an admin decision, most urgent first.
// Series review is a slow tagging backlog, so the headline counts it apart.
const BACKLOG_KEY = 'untaggedClasses';
const TODO = [
  ['pendingDrafts', 'Results to review', 'Imports waiting to go public', '/admin/results/review', 'check'],
  ['pendingReview', 'Naming review', 'Ambiguous horse and rider names', '/admin/review', 'type'],
  ['pendingClaims', 'Rider claims', 'Ownership requests', '/admin/claims', 'badge'],
  ['openCorrections', 'Corrections', 'Reports from the public', '/admin/corrections', 'inbox'],
  ['untaggedClasses', 'Series review', 'Classes without a series tag', '/admin/series-review', 'tag'],
];

const plural = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export default async function AdminOverview() {
  // EQEvents admin opens on its shows, not the results backlog.
  if (currentProduct() === EQEVENTS) return <ShowsAdminOverview />;
  // The EQ365 site's admin home is the shop overview.
  if (currentProduct() === EQ365) redirect('/admin/eq365');
  if (currentProduct() === EQX) redirect('/admin/eqx');
  // PIX6 has no admin of its own: organisers feature classes in the EQEvents console.
  if (currentProduct() === PIX6) redirect(hrefFor('/admin/live'));
  const token = (await cookies()).get('eq_session')?.value;
  let d = null;
  // Photographers work in Boss Media studio now (overview APIs stay
  // admin-only, so they'd only see "unavailable" here).
  try {
    const me = await fetch(`${API}/auth/me`, {
      headers: { cookie: `eq_session=${token}` }, cache: 'no-store',
    }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!hasRole(me?.data, 'ADMIN') && hasRole(me?.data, 'PHOTOGRAPHER')) {
      const { redirect } = await import('next/navigation');
      const { BOSSMEDIA_URL } = await import('../../lib/bossmedia');
      redirect(`${BOSSMEDIA_URL}/studio`);
    }
  } catch { /* fall through to the admin overview */ }
  let daily = null;
  try {
    const res = await fetch(`${API}/admin/overview`, {
      headers: { cookie: `eq_session=${token}` }, cache: 'no-store',
    });
    if (res.ok) d = (await res.json()).data;
  } catch { /* gate in layout handles denial */ }
  try {
    const sres = await fetch(`${API}/admin/stats/daily?days=90`, {
      headers: { cookie: `eq_session=${token}` }, cache: 'no-store',
    });
    if (sres.ok) daily = await sres.json();
  } catch { /* charts optional */ }
  // Recent activity: a wider slice of the audit log, minus Boss Media work.
  let recent = null;
  try {
    const ares = await fetch(`${API}/admin/activity?limit=80`, {
      headers: { cookie: `eq_session=${token}` }, cache: 'no-store',
    });
    if (ares.ok) recent = ((await ares.json()).data || []).filter((r) => isConsoleActivity(r.action)).slice(0, 8);
  } catch { /* fall back to the overview slice */ }
  if (!d?.counts) {
    return <section className={CARD}><p className={EMPTY}>Overview unavailable.</p></section>;
  }
  const c = d.counts;
  const activity = recent ?? (d.recent || []).filter((r) => isConsoleActivity(r.action));
  const waiting = TODO.reduce((t, [key]) => t + (key === BACKLOG_KEY ? 0 : c[key] || 0), 0);
  const backlog = c[BACKLOG_KEY] || 0;
  const imp = d.lastImport;
  const impFailed = imp && Number(imp.rows_failed) > 0;
  return (
    <>
      <header className="mb-6">
        <h1 className={H1}>Overview</h1>
        <p className="text-muted text-sm">
          {waiting ? `${plural(waiting, 'item is', 'items are')} waiting for a decision.` : 'Nothing is waiting. Every daily queue is clear.'}
          {backlog ? ` ${plural(backlog, 'class needs', 'classes need')} a series tag.` : ''}
        </p>
      </header>

      <div className="grid grid-cols-2 md:grid-cols-4 rounded-xl border border-line bg-card mb-6 overflow-hidden">
        {KPIS.map(([label, key, href], i) => (
          <Link key={key} href={href}
            className={`group min-w-0 px-5 py-5 md:px-6 no-underline border-line hover:bg-white/[0.03] transition-colors duration-150 ease-out ${i % 2 ? 'border-l' : ''} ${i > 1 ? 'border-t md:border-t-0' : ''} ${i === 2 ? 'md:border-l' : ''}`}>
            <div className="text-[13px] font-medium text-muted group-hover:text-body transition-colors duration-150 ease-out">{label}</div>
            <div className="text-[clamp(20px,6vw,26px)] font-semibold tracking-tight text-white mt-2 tabular-nums">{(c[key] ?? 0).toLocaleString()}</div>
          </Link>
        ))}
      </div>

      <div className="grid gap-6 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_340px] items-start">
        <div className="min-w-0 flex flex-col gap-6">
          {daily ? <AdminCharts rows={daily.data} summary={daily.summary} /> : null}

          <section className={`${CARD} !mb-0`}>
            <div className="flex items-baseline justify-between gap-3 mb-3">
              <h2 className="text-[15px] font-semibold">Recent activity</h2>
              <Link href="/admin/activity" className={`${LINK} text-[12px]`}>Audit log →</Link>
            </div>
            {activity.length ? (
              <ul>
                {activity.map((r, i) => (
                  <li key={i} className="flex items-baseline gap-3 py-2.5 border-b border-rowline last:border-0 text-[13px]">
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold text-white">{actionLabel(r.action)}</span>
                      <span className="text-muted"> by {actorName(r.actor)}</span>
                    </span>
                    <time dateTime={r.created_at} title={nzDateTime(r.created_at)} className="shrink-0 text-[12px] text-faint tabular-nums">
                      {timeAgo(r.created_at)}
                    </time>
                  </li>
                ))}
              </ul>
            ) : <p className={EMPTY}>No results or records changes yet.</p>}
          </section>
        </div>

        {/* Phones: the to-do list comes first, it is why you opened the console. */}
        <div className="flex flex-col gap-6 order-first lg:order-none lg:sticky lg:top-20">
          <section className={`${CARD} !mb-0 !px-0 !py-0 overflow-hidden`}>
            <h2 className="text-[15px] font-semibold px-5 md:px-6 pt-5 md:pt-6 pb-3">To do</h2>
            <ul>
              {TODO.map(([key, title, sub, href, icon]) => {
                const n = c[key] || 0;
                return (
                  <li key={key}>
                    <Link href={href}
                      className="group flex items-center gap-3 px-5 md:px-6 py-3 border-t border-rowline no-underline hover:bg-white/[0.03] transition-colors duration-150 ease-out">
                      <span className={`w-8 h-8 rounded-md inline-flex items-center justify-center shrink-0 ${n ? 'bg-card2 text-body' : 'bg-card2 text-faint'}`}>
                        <AdminIcon name={icon} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block text-[13px] font-semibold ${n ? 'text-white' : 'text-muted'}`}>{title}</span>
                        <span className="block text-[12px] text-faint truncate">{sub}</span>
                      </span>
                      {n
                        ? <span className="shrink-0 text-[15px] font-semibold text-white tabular-nums">{n.toLocaleString()}</span>
                        : <span className="shrink-0 text-[12px] text-faint">Clear</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className={`${CARD} !mb-0`}>
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-[15px] font-semibold">Last import</h2>
              <Link href="/admin/import" className={`${LINK} text-[12px]`}>Imports →</Link>
            </div>
            {imp ? (
              <>
                <p className="text-[13px] text-muted mt-1">
                  <time dateTime={imp.created_at}>{nzDateTime(imp.created_at)}</time> · {timeAgo(imp.created_at)}
                </p>
                <div className="flex gap-8 mt-4">
                  <div>
                    <div className="text-[20px] font-semibold text-white tabular-nums">{Number(imp.rows_ok).toLocaleString()}</div>
                    <div className="text-[12px] text-muted">rows imported</div>
                  </div>
                  <div>
                    <div className={`text-[20px] font-semibold tabular-nums ${impFailed ? 'text-blood' : 'text-white'}`}>{Number(imp.rows_failed).toLocaleString()}</div>
                    <div className="text-[12px] text-muted">rows failed</div>
                  </div>
                </div>
              </>
            ) : <p className="text-[13px] text-muted mt-1">No imports yet.</p>}
          </section>
        </div>
      </div>
    </>
  );
}
