'use client';
// Sponsor Exchange queue (migration 167): rider sponsor profiles the first
// time they switch on, and every new ambassador brief. Turning one down needs
// a reason; the member gets it by email and can change and resend.
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { BTN, BTN_DANGER, BTN_PRIMARY, CARD, H1, INP, SUB } from '../../../lib/admin-tokens';
import { useAdminApi } from '../../../components/useAdminApi';
import { fmtDay } from '../../../lib/dates';
import { LEVEL_LABEL, OFFER_LABEL, SEEKING_LABEL } from '../../../lib/sponsor-exchange.mjs';
import BriefFacts from '../../../components/market/BriefSummary';

const KINDS = [['profiles', 'Rider profiles'], ['briefs', 'Brand briefs']];
const STATUSES = [['pending', 'Waiting'], ['live', 'Live'], ['rejected', 'Turned down']];

function Tabs({ items, value, onPick, label }) {
  return (
    <div className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-md border border-line bg-card2 p-1" role="tablist" aria-label={label}>
      {items.map(([k, l]) => (
        <button key={k} type="button" role="tab" aria-selected={value === k} onClick={() => onPick(k)}
          className={`whitespace-nowrap rounded border-0 px-3.5 py-[7px] text-[13px] transition-colors duration-150 ${value === k ? 'bg-ink font-medium text-white' : 'bg-transparent text-muted hover:text-white'}`}>{l}</button>
      ))}
    </div>
  );
}

// live: an approved one can still be taken down (with a reason).
function Decide({ onDecide, live = false }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  if (!rejecting) {
    return (
      <div className="flex flex-wrap gap-2">
        {!live && <button type="button" className={BTN_PRIMARY} onClick={() => onDecide(true)}>Approve</button>}
        <button type="button" className={BTN_DANGER} onClick={() => setRejecting(true)}>{live ? 'Take down' : 'Turn down'}</button>
      </div>
    );
  }
  return (
    <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); if (reason.trim()) onDecide(false, reason.trim()); }}>
      <label className="flex flex-col gap-1 text-[12px] text-muted">Reason (emailed to the member)
        <input className={INP} autoFocus maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Please remove the phone number from your pitch" />
      </label>
      <div className="flex gap-2">
        <button type="submit" className={BTN_DANGER} disabled={!reason.trim()}>Turn down</button>
        <button type="button" className={BTN} onClick={() => setRejecting(false)}>Cancel</button>
      </div>
    </form>
  );
}

function ProfileRow({ p }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className="text-[16px] font-semibold text-white [overflow-wrap:anywhere]">
        <Link href={`/market/riders/${p.id}`} className="text-white no-underline hover:underline">{p.rider_name}</Link>
        <span className="ml-2 text-[12px] font-normal text-muted">{[LEVEL_LABEL[p.target_level], p.region, p.is_junior ? 'Under 18' : null].filter(Boolean).join(' · ')}</span>
      </p>
      <p className="text-[13px] text-muted">Owner: {p.owner_name} · {p.owner_email}{p.guardian_email ? ` · Guardian: ${p.guardian_email}` : ''}</p>
      <p className="whitespace-pre-line text-[14px] text-body [overflow-wrap:anywhere]">{p.pitch}</p>
      <p className="text-[12px] text-faint">Offers: {p.offers.map((o) => OFFER_LABEL[o]).join(', ') || 'nothing ticked'} · Looking for {SEEKING_LABEL[p.seeking]?.toLowerCase()}</p>
      {p.socials.length > 0 && <p className="text-[12px] text-faint [overflow-wrap:anywhere]">{p.socials.map((s) => s.url).join(' · ')}</p>}
      {p.reject_reason && <p className="text-[12px] text-blood">Turned down: {p.reject_reason}</p>}
    </div>
  );
}

function BriefRow({ b }) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <p className="text-[16px] font-semibold text-white [overflow-wrap:anywhere]">
        <Link href={`/market/ambassadors/${b.id}`} className="text-white no-underline hover:underline">{b.title}</Link>
        <span className="ml-2 text-[12px] font-normal text-muted">{b.brand_name}</span>
      </p>
      <p className="text-[13px] text-muted">Posted by {b.owner_name} · {b.owner_email} · {fmtDay(b.created_at)}</p>
      {b.show_sponsor_id && <p className="text-[13px] text-gold">Shows the logo of EQMarket sponsor {b.sponsor_name}: check this member speaks for that business.</p>}
      <BriefFacts b={b} />
      <p className="whitespace-pre-line text-[14px] text-body [overflow-wrap:anywhere]">{b.asks}</p>
      {b.requirements && <p className="text-[13px] text-muted [overflow-wrap:anywhere]">Also: {b.requirements}</p>}
      {b.reject_reason && <p className="text-[12px] text-blood">Turned down: {b.reject_reason}</p>}
    </div>
  );
}

export default function AdminSponsorExchange() {
  const [kind, setKind] = useState('profiles');
  const [status, setStatus] = useState('pending');
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const call = useAdminApi();
  const current = useRef('');
  async function load() {
    // A slow answer for a tab the admin already left is dropped.
    const key = `${kind}/${status}`;
    current.current = key;
    setErr('');
    try { const data = await call(`/admin/sponsor-exchange?kind=${kind}&status=${status}`); if (current.current === key) setRows(data); }
    catch (e) { if (current.current === key) { setErr(/401|403/.test(e.message) ? 'Admin login required.' : e.message); setRows([]); } }
  }
  // Rows are cleared on the tab click itself, so a profile row never renders as a brief.
  useEffect(() => { load(); }, [kind, status]);
  async function decide(row, approve, reason) {
    setErr('');
    // Optimistic: the row leaves this list at once, and comes back on error.
    setRows((r) => r.filter((x) => x.id !== row.id));
    try { await call(`/admin/sponsor-exchange/${kind}/${row.id}`, { method: 'POST', body: JSON.stringify({ approve, reason }) }); }
    catch (e) { setErr(e.message); await load(); }
  }
  return (
    <>
      <h1 className={H1}>Sponsor Exchange</h1>
      <p className={SUB}>Rider profiles the first time they open to sponsors, and every new brand brief. Check that the pitch has no contact details or anything unsafe for juniors, and that the brand is real.</p>
      <div className="mb-4 flex flex-wrap gap-3">
        <Tabs items={KINDS} value={kind} onPick={(k) => { setRows(null); setKind(k); }} label="Queue" />
        <Tabs items={STATUSES} value={status} onPick={(k) => { setRows(null); setStatus(k); }} label="Status" />
      </div>
      {err && <section className={CARD}><p role="alert" className="text-sm text-blood">{err}</p></section>}
      {rows === null ? <section className={`${CARD} h-40 animate-pulse motion-reduce:animate-none`} aria-hidden="true" />
        : !rows.length ? <section className={CARD}><p className="py-6 text-center text-sm text-muted">{status === 'pending' ? 'Nothing waiting.' : 'Nothing here yet.'}</p></section>
          : (
            <ul className="flex flex-col gap-4">
              {rows.map((row) => (
                <li key={row.id} className={`${CARD} mb-0 grid gap-4 md:grid-cols-[minmax(0,1fr)_260px]`}>
                  {kind === 'briefs' ? <BriefRow b={row} /> : <ProfileRow p={row} />}
                  <div>{status !== 'rejected' && <Decide live={status === 'live'} onDecide={(a, r) => decide(row, a, r)} />}</div>
                </li>
              ))}
            </ul>
          )}
    </>
  );
}
