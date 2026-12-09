'use client';
// EQ365 card orders: ship paid orders (with tracking, emails the buyer) or
// cancel. A paid order cancelled here still needs a refund in Stripe.
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { CARD, EMPTY, H1, SUB, BTN, BTN_PRIMARY, badge, BADGE } from '../../../../lib/admin-tokens';
import { FIELD } from '../../../../components/AdminForm';
import { useAdminApi } from '../../../../components/useAdminApi';
import { useConfirm } from '../../../../components/useConfirm';
import { AdminCardsSk } from '../../../../components/Skeletons';
import { downloadCsv } from '../../../../components/organizer/bits';
import { csvName, toCsv } from '../../../../lib/organizer.mjs';
import { fmtDay } from '../../../../lib/dates';
import { money } from '../../../../lib/eq365.mjs';

const TABS = [['paid', 'To ship'], ['shipped', 'Shipped'], ['pending', 'Not paid'], ['cancelled', 'Cancelled'], ['', 'All']];
const STATUS_BADGE = { paid: BADGE.gold, shipped: BADGE.green, pending: BADGE.gray, cancelled: BADGE.red };
const CSV_COLS = [['ref', 'Order'], ['status', 'Status'], ['created', 'Date'], ['buyer_name', 'Name'], ['buyer_email', 'Email'], ['buyer_phone', 'Phone'], ['address', 'Address'], ['items', 'Items'], ['total', 'Total'], ['tracking', 'Tracking']];

const addressLine = (a = {}) => [a.line1, a.line2, a.city, a.postcode].filter(Boolean).join(', ');

function Order({ o, onDone }) {
  const call = useAdminApi();
  const [confirm, dialog] = useConfirm();
  const [tracking, setTracking] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function move(status) {
    if (busy) return;
    if (status === 'cancelled' && !(await confirm({
      title: `Cancel order ${o.ref}?`,
      body: o.status === 'paid' ? 'The buyer has paid. Refund them in the Stripe dashboard as well, this only changes the order here.' : 'The buyer has not paid. The order is closed.',
      confirmLabel: 'Cancel order',
    }))) return;
    setBusy(true); setErr('');
    try { onDone(await call(`/admin/eq365/orders/${o.ref}/status`, { method: 'POST', body: JSON.stringify({ status, tracking }) })); }
    catch (e) { setErr(e.message); setBusy(false); }
  }
  return (
    <li className="rounded-lg border border-line p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-white"><span className="font-semibold">{o.ref}</span><span className={badge(STATUS_BADGE[o.status])}>{o.status}</span><span className="text-[12px] text-faint">{fmtDay(o.created_at)}</span></p>
          <p className="mt-1 text-sm [overflow-wrap:anywhere]">{o.buyer_name} · {o.buyer_email}{o.buyer_phone ? ` · ${o.buyer_phone}` : ''}</p>
          <p className="text-[13px] text-muted [overflow-wrap:anywhere]">{addressLine(o.address)}</p>
        </div>
        <span className="text-[16px] font-semibold text-white tabular-nums">{money(o.total_cents)}</span>
      </div>
      <ul className="mt-3 text-[13px] text-body">
        {o.lines.map((l) => <li key={l.product_id}>{l.qty} × {l.title} <span className="text-faint">({money(l.unit_cents)})</span></li>)}
      </ul>
      {o.tracking && <p className="mt-2 text-[13px] text-muted">Tracking: <span className="text-body [overflow-wrap:anywhere]">{o.tracking}</span></p>}
      {err && <p role="alert" className="mt-2 text-[13px] text-blood">{err}</p>}
      {(o.status === 'paid' || o.status === 'pending') && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {o.status === 'paid' && <>
            <input className={`${FIELD} w-[min(280px,100%)]`} placeholder="Tracking number or link (optional)" aria-label={`Tracking for ${o.ref}`} maxLength={200} value={tracking} onChange={(e) => setTracking(e.target.value)} />
            <button className={BTN_PRIMARY} disabled={busy} onClick={() => move('shipped')}>{busy ? 'Saving…' : 'Mark shipped'}</button>
          </>}
          <button className={BTN} disabled={busy} onClick={() => move('cancelled')}>Cancel order</button>
        </div>
      )}
      {dialog}
    </li>
  );
}

function Orders() {
  const call = useAdminApi();
  const initial = useSearchParams().get('status');
  const [status, setStatus] = useState(TABS.some(([k]) => k === initial) ? initial : 'paid');
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    setRows(null); setErr('');
    call(`/admin/eq365/orders${status ? `?status=${status}` : ''}`).then(setRows).catch((e) => setErr(e.message));
  }, [status]);

  const replace = (o) => setRows((list) => (status && o.status !== status ? list.filter((x) => x.ref !== o.ref) : list.map((x) => (x.ref === o.ref ? o : x))));
  function exportCsv() {
    downloadCsv(csvName('eq365-orders', status || 'all'), toCsv(CSV_COLS, rows.map((o) => ({
      ...o, created: fmtDay(o.created_at), address: addressLine(o.address), total: (o.total_cents / 100).toFixed(2),
      items: o.lines.map((l) => `${l.qty} x ${l.title}`).join('; '),
    }))));
  }

  return (
    <>
      <h1 className={H1}>Shop orders</h1>
      <p className={SUB}>Card orders from EQMarket and EQSupplements. Shipping an order emails the buyer with the tracking.</p>
      <div className="mb-4 flex flex-wrap items-center gap-2" role="tablist" aria-label="Order status">
        {TABS.map(([k, label]) => (
          <button key={k || 'all'} role="tab" aria-selected={status === k} onClick={() => setStatus(k)}
            className={`rounded-md px-3 py-1.5 text-[13px] transition-colors duration-150 ${status === k ? 'bg-card2 text-white border border-line' : 'text-muted hover:text-white border border-transparent'}`}>{label}</button>
        ))}
        {!!rows?.length && <button className={`${BTN} ml-auto`} onClick={exportCsv}>Export CSV</button>}
      </div>
      {err && <section className={CARD}><p className="text-blood text-sm">{err}</p></section>}
      <section className={CARD}>
        {!rows ? <AdminCardsSk n={2} /> : !rows.length ? <p className={EMPTY}>No orders here.</p> : (
          <ul className="flex flex-col gap-3">{rows.map((o) => <Order key={o.ref} o={o} onDone={replace} />)}</ul>
        )}
      </section>
    </>
  );
}

export default function Eq365Orders() {
  return <Suspense><Orders /></Suspense>;
}
