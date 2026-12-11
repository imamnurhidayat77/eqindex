'use client';
// One ambassador brief and the Apply form (API POST .../briefs/:id/apply).
// A rider applies with a live sponsor profile; the brand is told by email.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { useAuth } from '../../../../components/auth';
import BriefFacts, { BrandMark } from '../../../../components/market/BriefSummary';
import { BTN_PRIMARY, CARD, H1, INP, LINK } from '../../../../lib/tokens';
import { eqxCall } from '../../../../lib/eqx-api';

const MESSAGE_MAX = 1000;

function ApplyForm({ b, onApplied }) {
  const { user, loading } = useAuth();
  const ready = b.my_profiles.filter((p) => p.status === 'live' && !p.applied);
  const [profileId, setProfileId] = useState(ready[0]?.id || '');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (loading) return <div className="h-32 animate-pulse rounded-lg bg-card2 motion-reduce:animate-none" aria-hidden="true" />;
  if (!b.open) return <p className="text-sm text-muted">This brief is closed for applications.</p>;
  if (!user) return <p className="text-sm text-muted"><Link href={`/login?next=${encodeURIComponent(`/market/ambassadors/${b.id}`)}`} className={LINK}>Log in</Link> to apply.</p>;
  const applied = b.my_profiles.filter((p) => p.applied);
  if (!ready.length) {
    return (
      <div className="flex flex-col gap-2 text-sm text-muted">
        {applied.map((p) => <p key={p.id} role="status" className="text-moss">{p.rider_name} applied. The brand will be in touch by email.</p>)}
        {!applied.length && (b.my_profiles.length
          ? <p>Your sponsor profile is not live yet. <Link href="/market/sponsor-profile" className={LINK}>Check my sponsor profile</Link></p>
          : <p>Apply with a sponsor profile on your claimed EQIndex rider profile. <Link href="/market/sponsor-profile" className={LINK}>Set it up</Link></p>)}
      </div>
    );
  }
  async function apply(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr('');
    try {
      await eqxCall(`/api/sponsor-exchange/briefs/${b.id}/apply`, { method: 'POST', body: { profile_id: profileId, message } });
      onApplied(profileId);
    } catch (e2) { setErr(e2.message); setBusy(false); }
  }
  return (
    <form onSubmit={apply} noValidate className="flex flex-col gap-3">
      {applied.map((p) => <p key={p.id} role="status" className="text-sm text-moss">{p.rider_name} applied.</p>)}
      {ready.length > 1 ? (
        <label className="flex flex-col gap-1 text-[12px] text-muted">Apply as
          <select className={INP} value={profileId} onChange={(e) => setProfileId(e.target.value)}>
            {ready.map((p) => <option key={p.id} value={p.id}>{p.rider_name}</option>)}
          </select>
        </label>
      ) : <p className="text-[13px] text-muted">Applying as <span className="text-body">{ready[0].rider_name}</span>. The brand sees your sponsor profile and results card.</p>}
      <label className="flex flex-col gap-1 text-[12px] text-muted">Note to the brand (optional)
        <textarea className={INP} rows={4} maxLength={MESSAGE_MAX} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Why you and this brand fit." />
      </label>
      {err && <p role="alert" className="text-[13px] text-blood">{err}</p>}
      <button type="submit" className={`${BTN_PRIMARY} w-fit`} disabled={busy}>{busy ? 'Applying…' : 'Apply'}</button>
    </form>
  );
}

export default function MarketBrief() {
  const { id } = useParams();
  const [b, setB] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { eqxCall(`/api/sponsor-exchange/briefs/${id}`).then(setB).catch((e) => setErr(e.message)); }, [id]);
  const applied = (pid) => setB((x) => ({ ...x, my_profiles: x.my_profiles.map((p) => (p.id === pid ? { ...p, applied: 'new' } : p)) }));

  if (err) {
    return (
      <section className={`${CARD} text-center`}>
        <p className="text-[15px] font-semibold text-white">{err}</p>
        <Link href="/market/ambassadors" className={`${LINK} mt-2 inline-block text-sm`}>See open briefs</Link>
      </section>
    );
  }
  if (!b) return <div className="h-96 animate-pulse rounded-xl border border-line bg-card motion-reduce:animate-none" aria-hidden="true" />;
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="min-w-0">
        {b.mine && b.raw_status !== 'live' && b.raw_status !== 'closed' && (
          <p role="status" className="mb-4 rounded-lg border border-line bg-card2 px-4 py-3 text-sm text-muted">
            Only you can see this: {b.raw_status === 'pending' ? 'our team checks new briefs, usually within a day.' : `it was not approved: ${b.reject_reason}`} <Link href={`/market/briefs/${b.id}`} className={LINK}>Manage this brief</Link>
          </p>
        )}
        <div className="mb-4 flex items-center gap-4">
          <BrandMark b={b} />
          <p className="min-w-0 text-[14px] text-muted [overflow-wrap:anywhere]">{b.brand_name}</p>
        </div>
        <h1 className={`${H1} [overflow-wrap:anywhere]`}>{b.title}</h1>
        {b.status === 'closed' && <p className="mb-4 text-sm text-muted">Closed for applications.</p>}
        <section className={`${CARD} mt-4`}><BriefFacts b={b} /></section>
        <section className={CARD}>
          <h2 className="mb-2 text-[15px] font-semibold text-white">What the brand asks</h2>
          <p className="whitespace-pre-line text-[15px] leading-relaxed text-body [overflow-wrap:anywhere]">{b.asks}</p>
          {b.requirements && (
            <>
              <h3 className="mb-1 mt-4 text-[13px] font-semibold text-white">Also needed</h3>
              <p className="whitespace-pre-line text-[14px] text-body [overflow-wrap:anywhere]">{b.requirements}</p>
            </>
          )}
        </section>
      </div>
      <aside className="min-w-0">
        <section className={`${CARD} lg:sticky lg:top-20`}>
          <h2 className="mb-3 text-[15px] font-semibold text-white">Apply</h2>
          {b.mine ? <p className="text-sm text-muted">This is your brief. <Link href={`/market/briefs/${b.id}`} className={LINK}>See applicants</Link></p> : <ApplyForm b={b} onApplied={applied} />}
        </section>
      </aside>
    </div>
  );
}
