'use client';
// One of the brand's briefs: change it, close it, and work through the
// riders who applied (each with their results card). Messages go through the
// rider's page (EQ email relay). Scope: the brief's owner (API checks).
import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '../../../../components/auth';
import { useConfirm } from '../../../../components/useConfirm';
import BriefForm, { briefDraft } from '../../../../components/market/BriefForm';
import BriefFacts from '../../../../components/market/BriefSummary';
import PerformanceCard from '../../../../components/market/PerformanceCard';
import { BTN, BTN_GHOST, BTN_PRIMARY, H1, LINK } from '../../../../lib/tokens';
import { fmtDay } from '../../../../lib/dates';
import { eqxCall } from '../../../../lib/eqx-api';
import { BRIEF_STATE, LEVEL_LABEL } from '../../../../lib/sponsor-exchange.mjs';

const PANEL = 'rounded-xl border border-line bg-card p-5 md:p-6';
const APP_STATE = { new: ['New', 'border-gold/40 text-gold'], shortlisted: ['Shortlisted', 'border-moss/40 text-moss'], declined: ['Declined', 'border-line text-faint'] };

function Applicant({ a, onStatus }) {
  const [label, tone] = APP_STATE[a.status];
  const p = a.profile;
  return (
    <li className={`${PANEL} flex flex-col gap-4`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${tone}`}>{label}</span>
            <span className="text-[12px] text-faint">Applied {fmtDay(a.applied_at)}</span>
          </p>
          <h3 className="mt-1.5 text-[17px] font-semibold [overflow-wrap:anywhere]">
            <Link href={`/market/riders/${p.id}`} className="text-white no-underline hover:underline">{p.rider_name}</Link>
          </h3>
          <p className="text-[13px] text-muted">{[LEVEL_LABEL[p.target_level], p.region, p.is_junior ? 'Under 18, messages go to a parent' : null].filter(Boolean).join(' · ')}</p>
        </div>
        <Link href={`/market/riders/${p.id}`} className={`${BTN_PRIMARY} no-underline`}>Message</Link>
      </div>
      <PerformanceCard card={p.card} compact />
      {a.message && <p className="whitespace-pre-line rounded-lg border border-line bg-card2 px-4 py-3 text-[14px] text-body [overflow-wrap:anywhere]">{a.message}</p>}
      <div className="flex flex-wrap gap-2 border-t border-line pt-4">
        {a.status !== 'shortlisted' && <button type="button" className={BTN} onClick={() => onStatus(a, 'shortlisted')}>Shortlist</button>}
        {a.status !== 'declined' && <button type="button" className={BTN_GHOST} onClick={() => onStatus(a, 'declined')}>Decline</button>}
        {a.status !== 'new' && <button type="button" className={BTN_GHOST} onClick={() => onStatus(a, 'new')}>Move back to new</button>}
      </div>
    </li>
  );
}

function ManageBrief() {
  const { id } = useParams();
  const posted = useSearchParams().get('posted') === '1';
  const { user, loading } = useAuth();
  const router = useRouter();
  const [b, setB] = useState(null);
  const [apps, setApps] = useState(null);
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [confirm, confirmDialog] = useConfirm();
  useEffect(() => {
    if (!loading && !user) router.replace(`/login?next=${encodeURIComponent(`/market/briefs/${id}`)}`);
  }, [loading, user]);
  async function load() {
    try {
      const brief = await eqxCall(`/api/sponsor-exchange/briefs/${id}`);
      if (!brief.mine) throw new Error('This brief is not yours');
      setB(brief);
      setApps(await eqxCall(`/api/sponsor-exchange/briefs/${id}/applications`));
    } catch (e) { setErr(e.message); setApps([]); }
  }
  useEffect(() => { if (user) load(); }, [user?.id, id]);

  async function save(body) {
    await eqxCall(`/api/sponsor-exchange/briefs/${id}`, { method: 'PUT', body });
    setEdit(false);
    await load();
  }
  async function close() {
    if (!(await confirm({ title: 'Close this brief?', body: 'Riders can no longer apply. Applicants stay here.', confirmLabel: 'Close brief' }))) return;
    setBusy(true); setErr('');
    try { await eqxCall(`/api/sponsor-exchange/briefs/${id}/close`, { method: 'POST' }); setB((x) => ({ ...x, status: 'closed', raw_status: 'closed', open: false })); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  }
  // Optimistic: the pill changes at once and goes back if the save fails.
  async function setStatus(a, status) {
    const before = a.status;
    setApps((xs) => xs.map((x) => (x.id === a.id ? { ...x, status } : x)));
    try { await eqxCall(`/api/sponsor-exchange/applications/${a.id}/status`, { method: 'POST', body: { status } }); }
    catch (e) { setErr(e.message); setApps((xs) => xs.map((x) => (x.id === a.id ? { ...x, status: before } : x))); }
  }

  if (err && !b) {
    return <section className={`${PANEL} text-center`}><p className="text-[15px] font-semibold text-white">{err}</p><Link href="/market/briefs" className={`${LINK} mt-2 inline-block text-sm`}>My briefs</Link></section>;
  }
  if (!b) return <div className={`${PANEL} h-96 animate-pulse motion-reduce:animate-none`} aria-hidden="true" />;
  const [label, tone] = BRIEF_STATE[b.status] || [b.status, 'border-line text-muted'];
  const order = { new: 0, shortlisted: 1, declined: 2 };
  const sorted = [...(apps || [])].sort((x, y) => order[x.status] - order[y.status]);
  return (
    <div className="mx-auto max-w-[860px]">
      <p className="mb-2 text-[13px]"><Link href="/market/briefs" className={LINK}>My briefs</Link></p>
      {posted && b.status === 'pending' && <p role="status" className="mb-4 rounded-lg border border-moss/40 bg-greenbg px-4 py-3 text-sm text-moss">Sent. Our team checks new briefs, usually within a day, and emails you when it is live.</p>}
      {b.status === 'rejected' && <p role="alert" className="mb-4 rounded-lg border border-blood/40 bg-redbg px-4 py-3 text-sm text-blood">Not approved yet: {b.reject_reason}. Change the brief and it comes back to our team.</p>}
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${tone}`}>{label}</span>
          <h1 className={`${H1} mt-2 [overflow-wrap:anywhere]`}>{b.title}</h1>
          <p className="text-sm text-muted">{b.brand_name}{b.status === 'live' && <> · <Link href={`/market/ambassadors/${b.id}`} className={LINK}>See it as riders do</Link></>}</p>
        </div>
        {!edit && b.status !== 'closed' && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BTN} onClick={() => setEdit(true)}>Edit</button>
            <button type="button" className={BTN_GHOST} onClick={close} disabled={busy}>{busy ? 'Closing…' : 'Close brief'}</button>
          </div>
        )}
      </header>
      {err && <p role="alert" className="mb-4 text-sm text-blood">{err}</p>}
      <section className={`${PANEL} mb-6`}>
        {edit
          ? <BriefForm initial={briefDraft(b)} submitLabel={b.status === 'rejected' ? 'Send for review' : 'Save changes'} onSubmit={save} onCancel={() => setEdit(false)} />
          : <BriefFacts b={b} />}
      </section>
      <h2 className="mb-3 text-[17px] font-semibold text-white">Applicants <span className="tabular-nums text-muted">{apps ? apps.length : ''}</span></h2>
      {apps === null ? <div className={`${PANEL} h-40 animate-pulse motion-reduce:animate-none`} aria-hidden="true" />
        : sorted.length ? <ul className="flex flex-col gap-4">{sorted.map((a) => <Applicant key={a.id} a={a} onStatus={setStatus} />)}</ul>
          : (
            <section className={`${PANEL} text-center`}>
              <p className="text-[15px] font-semibold text-white">No applicants yet</p>
              <p className="mt-1 text-sm text-muted">{b.status === 'live' ? 'Riders see your brief on EQMarket. You can also message riders yourself.' : 'Riders can apply once the brief is live.'} <Link href="/market/riders" className={LINK}>Browse riders</Link></p>
            </section>
          )}
      {confirmDialog}
    </div>
  );
}

export default function ManageBriefPage() {
  return <Suspense><ManageBrief /></Suspense>;
}
