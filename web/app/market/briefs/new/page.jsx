'use client';
// A brand posts an ambassador brief. It waits for our team before it is listed.
import Link from 'next/link';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../../../components/auth';
import BriefForm, { emptyBrief } from '../../../../components/market/BriefForm';
import { H1, LINK, SUB } from '../../../../lib/tokens';
import { eqxCall } from '../../../../lib/eqx-api';

const PANEL = 'rounded-xl border border-line bg-card p-5 md:p-6';

export default function NewBrief() {
  const { user, loading } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (!loading && !user) router.replace(`/login?next=${encodeURIComponent('/market/briefs/new')}`);
  }, [loading, user]);
  async function create(body) {
    const r = await eqxCall('/api/sponsor-exchange/briefs', { method: 'POST', body });
    router.push(`/market/briefs/${r.id}?posted=1`);
  }
  return (
    <div className="mx-auto max-w-[760px]">
      <h1 className={H1}>Post an ambassador brief</h1>
      <p className={SUB}>Tell riders what you give and what you ask. Our team checks every new brief, usually within a day, then riders can apply. <Link href="/market/briefs" className={LINK}>My briefs</Link></p>
      {!user ? <div className={`${PANEL} h-96 animate-pulse motion-reduce:animate-none`} aria-hidden="true" />
        : <section className={PANEL}><BriefForm initial={emptyBrief()} submitLabel="Send for review" onSubmit={create} /></section>}
    </div>
  );
}
