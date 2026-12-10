'use client';
// "My horses" on the EQEvents account page (GET /me/horses): horses this
// account entered, saved or owns, linked to their EQIndex record, with the
// claim and EQX steps; and names entered as text only, which can be linked
// with "Find on EQIndex" (saves the pick on the account's saved horse).
import Link from 'next/link';
import { useState } from 'react';
import { BTN, CARD, H2 } from '../lib/tokens';
import { fmtDay } from '../lib/dates';
import { hrefFor } from '../lib/products';
import Combobox from './Combobox';
import { useNameLookup } from './useNameLookup';

const CHIP = 'inline-flex h-6 items-center rounded-full border px-2.5 text-[12px] whitespace-nowrap';
const ACTION = `${BTN} inline-flex h-10 items-center whitespace-nowrap no-underline`;

function LinkedHorse({ h }) {
  const pending = h.claim_status === 'pending';
  const profile = hrefFor(`/horses/${h.slug || h.id}`);
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2">
          <Link href={profile} className="font-semibold text-white underline decoration-line underline-offset-4 hover:decoration-white [overflow-wrap:anywhere]">{h.name}</Link>
          {h.verified_owner && <span className={`${CHIP} border-moss/50 text-moss`}>Verified owner</span>}
          {pending && <span className={`${CHIP} border-ember/60 text-ember`}>Claim pending</span>}
          {h.listed && <span className={`${CHIP} border-line text-muted`}>On EQX</span>}
        </p>
        <p className="mt-0.5 text-[13px] text-muted">{h.last_entered ? `Last entered ${fmtDay(h.last_entered)}` : 'Not entered yet'}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {/* The claim form is on the horse's EQIndex profile (an admin checks it once). */}
        {!h.verified_owner && !pending && <Link href={profile} className={ACTION}>Claim</Link>}
        {(h.verified_owner || pending) && !h.listed && <Link href={hrefFor(`/eqx/list?horse=${h.id}`)} className={ACTION}>List on EQX</Link>}
      </div>
    </li>
  );
}

function UnlinkedHorse({ h, onLink }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState(h.name);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const found = useNameLookup('horse', open ? q : '').filter((o) => o.id);
  async function pick(o) {
    if (!o.id || busy) return;
    setBusy(true); setErr('');
    try { await onLink(h, o.id); } catch (x) { setErr(x.message); setBusy(false); }
  }
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="font-semibold [overflow-wrap:anywhere]">{h.name}</p>
          <p className="mt-0.5 text-[13px] text-muted">Not linked to EQIndex{h.last_entered ? ` · last entered ${fmtDay(h.last_entered)}` : ''}</p>
        </div>
        {!open && <button type="button" className={`${ACTION} cursor-pointer`} onClick={() => setOpen(true)}>Find on EQIndex</button>}
      </div>
      {open && (
        <div className="mt-3">
          <Combobox value={q} onChange={setQ} options={found} onSelect={pick} disabled={busy} ariaLabel={`Find ${h.name} on EQIndex`}
            placeholder="Search horses on EQIndex" maxLength={120} inputClassName="!h-11 !text-[16px]" />
          <p className="mt-1.5 text-[12px] text-muted" role="status">
            {busy ? 'Linking…' : q.trim().length >= 2 && !found.length ? 'No horse with that name on EQIndex yet. Try the registered name.' : 'Pick the horse to link it. Your entries keep their names.'}
            {' '}{!busy && <button type="button" className="cursor-pointer underline decoration-line underline-offset-4 hover:text-white" onClick={() => setOpen(false)}>Cancel</button>}
          </p>
          {err && <p role="alert" className="mt-1 text-[14px] text-blood">{err}</p>}
        </div>
      )}
    </li>
  );
}

// data: { linked, unlinked } from GET /me/horses; onLink(row, horseId) saves the link.
export default function MyHorses({ data, onLink }) {
  const { linked = [], unlinked = [] } = data || {};
  return (
    <section className={CARD}>
      <h2 className={H2}>My horses</h2>
      <p className="mb-2 text-[13px] text-muted">Horses you entered, saved or own, linked to their EQIndex profile. Claim a horse to list it on EQX.</p>
      {!linked.length && !unlinked.length && <p className="py-3 text-[14px] text-muted">No horses yet. Horses you enter or save show up here.</p>}
      {linked.length > 0 && <ul className="divide-y divide-rowline">{linked.map((h) => <LinkedHorse key={h.id} h={h} />)}</ul>}
      {unlinked.length > 0 && (
        <>
          <p className="eyebrow mb-1 mt-4">Not linked yet</p>
          <ul className="divide-y divide-rowline">{unlinked.map((h) => <UnlinkedHorse key={h.name} h={h} onLink={onLink} />)}</ul>
        </>
      )}
    </section>
  );
}
