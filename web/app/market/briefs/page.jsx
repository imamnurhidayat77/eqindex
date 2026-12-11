'use client';
// My briefs: the brand's ambassador briefs and how many riders applied
// (API GET /api/sponsor-exchange/my-briefs). Scope is the session user.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../../components/auth';
import { BrandMark, briefWho } from '../../../components/market/BriefSummary';
import { BTN_PRIMARY, H1, SUB } from '../../../lib/tokens';
import { fmtDay } from '../../../lib/dates';
import { eqxCall } from '../../../lib/eqx-api';
import { BRIEF_STATE } from '../../../lib/sponsor-exchange.mjs';

const PANEL = 'rounded-xl border border-line bg-card p-5 md:p-6';

export default function MyBriefs() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!loading && !user) router.replace(`/login?next=${encodeURIComponent('/market/briefs')}`);
  }, [loading, user]);
  useEffect(() => {
    if (!user) return;
    eqxCall('/api/sponsor-exchange/my-briefs').then(setRows).catch((e) => { setErr(e.message); setRows([]); });
  }, [user?.id]);

  return (
    <div className="mx-auto max-w-[860px]">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className={H1}>My briefs</h1>
          <p className={`${SUB} mb-0`}>Your ambassador briefs and the riders who applied.</p>
        </div>
        <Link href="/market/briefs/new" className={`${BTN_PRIMARY} no-underline`}>Post a brief</Link>
      </header>
      {err && <p role="alert" className="mb-4 text-sm text-blood">{err}</p>}
      {!rows ? <div className={`${PANEL} h-40 animate-pulse motion-reduce:animate-none`} aria-hidden="true" />
        : !rows.length ? (
          <section className={`${PANEL} text-center`}>
            <p className="text-[15px] font-semibold text-white">No briefs yet</p>
            <p className="mt-1 text-sm text-muted">Post a brief to find riders for your brand. Once it is approved you can also message riders directly.</p>
            <Link href="/market/briefs/new" className={`${BTN_PRIMARY} mt-4 inline-flex no-underline`}>Post your first brief</Link>
          </section>
        ) : (
          <ul className="flex flex-col gap-3">
            {rows.map((b) => {
              const [label, tone] = BRIEF_STATE[b.status] || [b.status, 'border-line text-muted'];
              return (
                <li key={b.id}>
                  <Link href={`/market/briefs/${b.id}`} className={`${PANEL} flex flex-wrap items-center gap-4 no-underline transition-colors duration-150 hover:border-faint/40`}>
                    <BrandMark b={b} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${tone}`}>{label}</span>
                        <span className="text-[12px] text-faint">Apply by {fmtDay(b.apply_by)}</span>
                      </p>
                      <p className="mt-1 text-[16px] font-semibold text-white [overflow-wrap:anywhere]">{b.title}</p>
                      <p className="text-[13px] text-muted">{briefWho(b)}</p>
                    </div>
                    <p className="shrink-0 text-right text-[13px] text-muted">
                      <span className="block text-[20px] font-semibold tabular-nums text-white">{b.applications}</span>
                      {b.applications === 1 ? 'applicant' : 'applicants'}{b.new_applications > 0 && <span className="block text-gold">{b.new_applications} new</span>}
                    </p>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
    </div>
  );
}
