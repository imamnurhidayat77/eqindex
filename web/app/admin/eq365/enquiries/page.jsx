'use client';
// Messages from the shop: buyers asking about a listing, Ask an expert
// questions and Sell with EQ365 requests. Each one is also emailed.
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { CARD, EMPTY, H1, SUB, BTN, badge, BADGE } from '../../../../lib/admin-tokens';
import { useAdminApi } from '../../../../components/useAdminApi';
import { AdminCardsSk } from '../../../../components/Skeletons';
import { fmtDay } from '../../../../lib/dates';
import { marketOf } from '../../../../lib/eq365.mjs';
import { hrefFor } from '../../../../lib/products';

const TABS = [['new', 'New'], ['replied', 'Replied'], ['closed', 'Closed'], ['', 'All']];
const STATUS_BADGE = { new: BADGE.gold, replied: BADGE.green, closed: BADGE.gray };
const KINDS = [['', 'All kinds'], ['product', 'Listings'], ['expert', 'Ask an expert'], ['seller', 'Sell with EQ365']];
const SELLING = { horse: 'a horse', gear: 'gear', 'sponsor-deal': 'a sponsor deal', other: 'something else' };
// What the enquiry is about, for its heading and the reply subject.
const subjectOf = (e) => (e.kind === 'seller' ? `Selling ${SELLING[e.extra?.selling] || ''} on EQ365`
  : e.kind === 'expert' ? `Expert question${e.product_title ? `: ${e.product_title}` : ''}` : e.product_title);

function Enquiries() {
  const call = useAdminApi();
  const initial = useSearchParams().get('status');
  const [status, setStatus] = useState(TABS.some(([k]) => k === initial) ? initial : 'new');
  const [kind, setKind] = useState('');
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    setRows(null); setErr('');
    const q = new URLSearchParams(Object.entries({ status, kind }).filter(([, v]) => v));
    call(`/admin/eq365/enquiries${q.toString() ? `?${q}` : ''}`).then(setRows).catch((e) => setErr(e.message));
  }, [status, kind]);

  async function move(e, to) {
    if (busy) return;
    setBusy(e.id); setErr('');
    try {
      await call(`/admin/eq365/enquiries/${e.id}/status`, { method: 'POST', body: JSON.stringify({ status: to }) });
      setRows((list) => (status ? list.filter((x) => x.id !== e.id) : list.map((x) => (x.id === e.id ? { ...x, status: to } : x))));
    } catch (e2) { setErr(e2.message); }
    setBusy(null);
  }

  return (
    <>
      <h1 className={H1}>Enquiries</h1>
      <p className={SUB}>Questions from buyers, expert questions and seller requests. Reply by email (the button opens your mail app), then mark it replied.</p>
      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Enquiry status">
        {TABS.map(([k, label]) => (
          <button key={k || 'all'} role="tab" aria-selected={status === k} onClick={() => setStatus(k)}
            className={`rounded-md px-3 py-1.5 text-[13px] transition-colors duration-150 ${status === k ? 'bg-card2 text-white border border-line' : 'text-muted hover:text-white border border-transparent'}`}>{label}</button>
        ))}
      </div>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Enquiry kind">
        {KINDS.map(([k, label]) => (
          <button key={k || 'all'} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
            className={`rounded-md px-3 py-1.5 text-[13px] transition-colors duration-150 ${kind === k ? 'bg-card2 text-white border border-line' : 'text-muted hover:text-white border border-transparent'}`}>{label}</button>
        ))}
      </div>
      {err && <section className={CARD}><p className="text-blood text-sm">{err}</p></section>}
      <section className={CARD}>
        {!rows ? <AdminCardsSk n={2} /> : !rows.length ? <p className={EMPTY}>No enquiries here.</p> : (
          <ul className="flex flex-col gap-3">
            {rows.map((e) => (
              <li key={e.id} className="rounded-lg border border-line p-4">
                <p className="flex flex-wrap items-center gap-2">
                  {e.product_slug
                    ? <a href={hrefFor(`/eq365/p/${e.product_slug}`)} target="_blank" rel="noreferrer" className="font-semibold text-white no-underline hover:underline [overflow-wrap:anywhere]">{subjectOf(e)}</a>
                    : <span className="font-semibold text-white [overflow-wrap:anywhere]">{subjectOf(e)}</span>}
                  <span className={badge(STATUS_BADGE[e.status])}>{e.status}</span>
                  <span className="text-[12px] text-faint">{[e.market && marketOf(e.market)?.name, fmtDay(e.created_at), e.seller_name && `seller ${e.seller_name}`].filter(Boolean).join(' · ')}</span>
                </p>
                <p className="mt-1 text-sm [overflow-wrap:anywhere]">{e.name} · {e.email}{e.phone ? ` · ${e.phone}` : ''}</p>
                {e.extra?.horse && <p className="mt-1 text-sm text-muted [overflow-wrap:anywhere]">Horse: {e.extra.horse}</p>}
                <p className="mt-2 whitespace-pre-line text-sm text-body [overflow-wrap:anywhere]">{e.message}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <a className={`${BTN} no-underline`} href={`mailto:${e.email}?subject=${encodeURIComponent(`Re: ${subjectOf(e)}`)}`}>Reply by email</a>
                  {e.status !== 'replied' && <button className={BTN} disabled={busy === e.id} onClick={() => move(e, 'replied')}>Mark replied</button>}
                  {e.status !== 'closed' && <button className={BTN} disabled={busy === e.id} onClick={() => move(e, 'closed')}>Close</button>}
                  {e.status !== 'new' && <button className={BTN} disabled={busy === e.id} onClick={() => move(e, 'new')}>Reopen</button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

export default function Eq365Enquiries() {
  return <Suspense><Enquiries /></Suspense>;
}
