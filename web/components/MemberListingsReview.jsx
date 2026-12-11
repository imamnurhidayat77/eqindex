'use client';
// Admin queue for listings members post themselves (migration 157): EQX
// horses on EQIndex, second-hand tack on EQ365. Approve puts it live and
// emails the member; Turn down archives it and tells them. EQX (Imam
// 2026-12-11): horses not on EQIndex are marked, and a listing sent with a
// claim on its horse is approved together with the claim.
import { useEffect, useState } from 'react';
import { CARD, EMPTY, H1, SUB, BTN, BTN_PRIMARY, badge, BADGE } from '../lib/admin-tokens';
import { useAdminApi } from './useAdminApi';
import { AdminCardsSk } from './Skeletons';
import { fmtDay } from '../lib/dates';
import { EQX_STATUS, eqxPrice } from '../lib/eqx.mjs';
import { money } from '../lib/eq365.mjs';
import { hrefFor } from '../lib/products';

const TABS = [['draft', 'Waiting'], ['live', 'Live'], ['', 'All']];
const STATUS = { draft: ['Waiting', BADGE.gold], live: ['Live', BADGE.green], sold: ['Sold', BADGE.gray], archived: ['Withdrawn', BADGE.gray] };

export default function MemberListingsReview({ market, title, intro }) {
  const call = useAdminApi();
  const [status, setStatus] = useState('draft');
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    setRows(null); setErr('');
    call(`/admin/member-listings?market=${market}${status ? `&status=${status}` : ''}`).then(setRows).catch((e) => setErr(e.message));
  }, [status]);

  async function decide(p, to) {
    if (busy) return;
    setBusy(`${p.id}:${to}`); setErr('');
    try {
      await call(`/admin/member-listings/${p.id}/decision`, { method: 'POST', body: JSON.stringify({ status: to }) });
      setRows((list) => (status ? list.filter((x) => x.id !== p.id) : list.map((x) => (x.id === p.id ? { ...x, status: to } : x))));
    } catch (e) { setErr(e.message); }
    setBusy(null);
  }
  const link = (p) => (market !== 'x' ? hrefFor(`/eq365/p/${p.slug}`)
    : p.horse ? hrefFor(`/horses/${p.horse_slug || p.horse.id}`) : null);
  const CLAIM = { owner: 'owner', co_owner: 'co-owner', agent: 'agent for the owner' };
  // What the member typed about a horse that is not on EQIndex.
  const manualLine = (d = {}) => [d.sex, d.year_of_birth && `born ${d.year_of_birth}`, d.breed, d.colour, d.height,
    d.sire && `by ${d.sire}`, d.dam && `out of ${d.dam}`, d.level, d.esnz_number && `ESNZ ${d.esnz_number}`].filter(Boolean).join(' · ');

  return (
    <>
      <h1 className={H1}>{title}</h1>
      <p className={SUB}>{intro}</p>
      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Listing status">
        {TABS.map(([k, label]) => (
          <button key={k || 'all'} role="tab" aria-selected={status === k} onClick={() => setStatus(k)}
            className={`rounded-md px-3 py-1.5 text-[13px] transition-colors duration-150 ${status === k ? 'bg-card2 text-white border border-line' : 'text-muted hover:text-white border border-transparent'}`}>{label}</button>
        ))}
      </div>
      {err && <section className={CARD}><p role="alert" className="text-blood text-sm">{err}</p></section>}
      <section className={CARD}>
        {!rows ? <AdminCardsSk n={2} /> : !rows.length ? <p className={EMPTY}>{status === 'draft' ? 'Nothing waiting. New listings show up here.' : 'No listings here.'}</p> : (
          <ul className="flex flex-col gap-3">
            {rows.map((p) => {
              const [label, tone] = STATUS[p.status] || [p.status, BADGE.gray];
              return (
                <li key={p.id} className="rounded-lg border border-line p-4">
                  <div className="flex flex-col gap-3 sm:flex-row">
                    {p.images?.[0] && <img src={p.images[0]} alt="" className="h-20 w-20 shrink-0 rounded-md object-cover" />}
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2">
                        {link(p)
                          ? <a href={link(p)} target="_blank" rel="noreferrer" className="font-semibold text-white no-underline hover:underline [overflow-wrap:anywhere]">{p.title}</a>
                          : <span className="font-semibold text-white [overflow-wrap:anywhere]">{p.title}</span>}
                        <span className={badge(tone)}>{label}</span>
                        {market === 'x' && !p.horse && <span className={badge(BADGE.gold)}>Not on EQIndex</span>}
                        {p.claim && <span className={badge(BADGE.blue)}>With claim: {CLAIM[p.claim.relation] || p.claim.relation}</span>}
                        <span className="text-[13px] font-semibold tabular-nums text-body">{market === 'x' ? `${EQX_STATUS[p.listing_type]?.label || ''} · ${eqxPrice(p)}` : money(p.price_cents)}</span>
                      </p>
                      <p className="mt-1 text-[13px] text-muted [overflow-wrap:anywhere]">
                        {[p.seller_name, p.seller_email, p.region, p.category?.name, `posted ${fmtDay(p.created_at)}`].filter(Boolean).join(' · ')}
                      </p>
                      {market === 'x' && !p.horse && manualLine(p.details) && <p className="mt-1 text-[13px] text-body [overflow-wrap:anywhere]">{manualLine(p.details)}</p>}
                      {p.claim && <p className="mt-1 text-[13px] text-body">Claims to be the {CLAIM[p.claim.relation] || p.claim.relation}{p.claim.esnz_unregistered ? ' (not registered with ESNZ)' : p.claim.esnz_number ? ` (ESNZ ${p.claim.esnz_number})` : ''}.{p.claim.note ? ` “${p.claim.note}”` : ''} Approving {p.claim.relation === 'owner' ? 'makes them the horse’s primary owner' : 'links them to the horse and lets them manage this listing'}; turning it down leaves the claim in Horse claims.</p>}
                      {p.description && <p className="mt-2 line-clamp-4 whitespace-pre-line text-sm text-body [overflow-wrap:anywhere]">{p.description}</p>}
                      <div className="mt-3 flex flex-wrap gap-2">
                        {p.status !== 'live' && <button className={BTN_PRIMARY} disabled={!!busy} onClick={() => decide(p, 'live')}>{busy === `${p.id}:live` ? 'Approving…' : p.claim ? 'Approve claim and listing' : 'Approve'}</button>}
                        {p.status !== 'archived' && <button className={BTN} disabled={!!busy} onClick={() => decide(p, 'archived')}>{busy === `${p.id}:archived` ? 'Saving…' : p.status === 'live' ? 'Take down' : 'Turn down'}</button>}
                        {p.seller_email && <a className={`${BTN} no-underline`} href={`mailto:${p.seller_email}?subject=${encodeURIComponent(`Your listing: ${p.title}`)}`}>Email the member</a>}
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
