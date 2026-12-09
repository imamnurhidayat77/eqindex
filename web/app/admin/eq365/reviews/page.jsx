'use client';
// Buyer reviews from paid EQ365 orders. Nothing shows in the shop until it
// is approved here; rejected ones stay hidden.
import { Suspense, useEffect, useState } from 'react';
import { CARD, EMPTY, H1, SUB, BTN, badge, BADGE } from '../../../../lib/admin-tokens';
import { useAdminApi } from '../../../../components/useAdminApi';
import { AdminCardsSk } from '../../../../components/Skeletons';
import { Stars } from '../../../../components/eq365/Reviews';
import { fmtDay } from '../../../../lib/dates';
import { hrefFor } from '../../../../lib/products';

const TABS = [['pending', 'Waiting'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['', 'All']];
const STATUS_BADGE = { pending: BADGE.gold, approved: BADGE.green, rejected: BADGE.gray };

function Reviews() {
  const call = useAdminApi();
  const [status, setStatus] = useState('pending');
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    setRows(null); setErr('');
    call(`/admin/eq365/reviews${status ? `?status=${status}` : ''}`).then(setRows).catch((e) => setErr(e.message));
  }, [status]);

  async function move(r, to) {
    if (busy) return;
    setBusy(r.id); setErr('');
    try {
      await call(`/admin/eq365/reviews/${r.id}/status`, { method: 'POST', body: JSON.stringify({ status: to }) });
      setRows((list) => (status ? list.filter((x) => x.id !== r.id) : list.map((x) => (x.id === r.id ? { ...x, status: to } : x))));
    } catch (e2) { setErr(e2.message); }
    setBusy(null);
  }

  return (
    <>
      <h1 className={H1}>Reviews</h1>
      <p className={SUB}>Buyers review items from their paid orders. Approve the honest ones, reject spam or anything abusive. Only approved reviews show in the shop.</p>
      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Review status">
        {TABS.map(([k, label]) => (
          <button key={k || 'all'} role="tab" aria-selected={status === k} onClick={() => setStatus(k)}
            className={`rounded-md px-3 py-1.5 text-[13px] transition-colors duration-150 ${status === k ? 'bg-card2 text-white border border-line' : 'text-muted hover:text-white border border-transparent'}`}>{label}</button>
        ))}
      </div>
      {err && <section className={CARD}><p className="text-blood text-sm">{err}</p></section>}
      <section className={CARD}>
        {!rows ? <AdminCardsSk n={2} /> : !rows.length ? <p className={EMPTY}>No reviews here.</p> : (
          <ul className="flex flex-col gap-3">
            {rows.map((r) => (
              <li key={r.id} className="rounded-lg border border-line p-4">
                <p className="flex flex-wrap items-center gap-2">
                  <a href={hrefFor(`/eq365/p/${r.product_slug}`)} target="_blank" rel="noreferrer" className="font-semibold text-white no-underline hover:underline [overflow-wrap:anywhere]">{r.product_title}</a>
                  <span className={badge(STATUS_BADGE[r.status])}>{r.status}</span>
                  <span className="text-[12px] text-faint">{fmtDay(r.created_at)} · order {r.order_ref}</span>
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-sm"><Stars value={r.rating} /> {r.author} · <span className="[overflow-wrap:anywhere]">{r.buyer_email}</span></p>
                <p className="mt-2 whitespace-pre-line text-sm text-body [overflow-wrap:anywhere]">{r.body}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {r.status !== 'approved' && <button className={BTN} disabled={busy === r.id} onClick={() => move(r, 'approved')}>Approve</button>}
                  {r.status !== 'rejected' && <button className={BTN} disabled={busy === r.id} onClick={() => move(r, 'rejected')}>Reject</button>}
                  {r.status !== 'pending' && <button className={BTN} disabled={busy === r.id} onClick={() => move(r, 'pending')}>Back to waiting</button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

export default function Eq365Reviews() {
  return <Suspense><Reviews /></Suspense>;
}
