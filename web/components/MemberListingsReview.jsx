'use client';
// Admin queue for listings members post themselves (migration 157): EQX
// horses on EQIndex, second-hand tack on EQ365. Approve puts it live and
// emails the member; Turn down archives it and tells them.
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
  const link = (p) => hrefFor(market === 'x' ? `/horses/${p.horse_slug || p.horse?.id}` : `/eq365/p/${p.slug}`);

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
                        <a href={link(p)} target="_blank" rel="noreferrer" className="font-semibold text-white no-underline hover:underline [overflow-wrap:anywhere]">{p.title}</a>
                        <span className={badge(tone)}>{label}</span>
                        <span className="text-[13px] font-semibold tabular-nums text-body">{market === 'x' ? `${EQX_STATUS[p.listing_type]?.label || ''} · ${eqxPrice(p)}` : money(p.price_cents)}</span>
                      </p>
                      <p className="mt-1 text-[13px] text-muted [overflow-wrap:anywhere]">
                        {[p.seller_name, p.seller_email, p.region, p.category?.name, `posted ${fmtDay(p.created_at)}`].filter(Boolean).join(' · ')}
                      </p>
                      {p.description && <p className="mt-2 line-clamp-4 whitespace-pre-line text-sm text-body [overflow-wrap:anywhere]">{p.description}</p>}
                      <div className="mt-3 flex flex-wrap gap-2">
                        {p.status !== 'live' && <button className={BTN_PRIMARY} disabled={!!busy} onClick={() => decide(p, 'live')}>{busy === `${p.id}:live` ? 'Approving…' : 'Approve'}</button>}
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
