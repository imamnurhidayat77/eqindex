'use client';
// Public: printable receipt for a paid entry, opened from the order page.
// With the show's GST number it is a tax invoice (NZ prices include GST).
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { API } from '../../../../../lib/api';
import { BTN_PRIMARY } from '../../../../../lib/tokens';
import { fmtDay } from '../../../../../lib/dates';
import { METHOD_LABEL, nzd } from '../../../../../lib/organizer.mjs';

const PRINT_CSS = `@media print {
  @page { size: A4; margin: 16mm; }
  html, body { background: #fff !important; }
  header, footer, .no-print { display: none !important; }
  .receipt { border: 0 !important; padding: 0 !important; }
}`;

const paidOn = (v) => new Date(v).toLocaleString('en-NZ', { timeZone: 'Pacific/Auckland', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

export default function Receipt() {
  const { ref } = useParams();
  const token = useSearchParams().get('t') || '';
  const [o, setO] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    fetch(`${API}/entries/orders/${encodeURIComponent(ref)}?t=${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Entry not found'); setO(j.data); })
      .catch((e) => setErr(e.message));
  }, [ref, token]);

  const back = `/enter/order/${encodeURIComponent(ref)}?t=${encodeURIComponent(token)}`;
  if (!o || o.status !== 'paid') {
    return (
      <main className="max-w-2xl mx-auto px-4 md:px-7 py-8 text-[14px] text-muted">
        {err || (o ? 'A receipt is ready once the entry is paid.' : 'Loading…')}
        {o && <p className="mt-3"><Link href={back} className="underline decoration-line underline-offset-4">Back to your entry</Link></p>}
      </main>
    );
  }
  const inv = o.invoice || {};
  const taxInvoice = !!inv.gst_number;
  const lines = [
    ...o.classes.map((c) => ({ key: c.id, label: `${c.name}${c.hc ? ' (HC)' : ''}${c.late ? ', late entry' : ''}`, sub: `${fmtDay(c.class_date)}${c.scratched ? ', withdrawn' : ''}`, cents: c.fee_cents })),
    ...o.extras.map((x) => ({ key: x.id, label: x.name, cents: x.price_cents })),
    ...(o.office_fee_cents > 0 ? [{ key: 'office', label: 'Office fee', cents: o.office_fee_cents }] : []),
  ];
  const net = o.total_cents - (o.refunded_cents || 0);
  return (
    <main className="max-w-2xl mx-auto px-4 md:px-7 py-8">
      <style>{PRINT_CSS}</style>
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
        <Link href={back} className="text-[13px] text-muted no-underline hover:text-white">← Entry {o.ref}</Link>
        <button type="button" className={`${BTN_PRIMARY} h-10 px-5 text-[14px]`} onClick={() => window.print()}>Print or save as PDF</button>
      </div>
      <article className="receipt bg-white p-6 text-[14px] text-black sm:p-10">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-[26px] font-semibold tracking-tight">{taxInvoice ? 'Tax invoice' : 'Receipt'}</h1>
            <p className="mt-1 text-neutral-600">{o.ref}</p>
          </div>
          <div className="sm:text-right">
            <p className="font-semibold">{inv.supplier || o.event_name}</p>
            {taxInvoice && <p className="text-neutral-600">GST no. {inv.gst_number}</p>}
            {o.contact_email && <p className="text-neutral-600">{o.contact_email}</p>}
          </div>
        </div>
        <dl className="mt-8 grid grid-cols-[8rem_1fr] gap-y-1">
          <dt className="text-neutral-600">Show</dt><dd>{o.event_name}</dd>
          <dt className="text-neutral-600">Date paid</dt><dd>{o.paid_at ? paidOn(o.paid_at) : '-'}</dd>
          <dt className="text-neutral-600">Billed to</dt><dd className="[overflow-wrap:anywhere]">{o.rider_name}{o.email ? `, ${o.email}` : ''}</dd>
          <dt className="text-neutral-600">Horse</dt><dd>{o.horse_name}</dd>
          {inv.method && <><dt className="text-neutral-600">Paid by</dt><dd>{METHOD_LABEL[inv.method] || inv.method}</dd></>}
        </dl>
        <table className="mt-8 w-full border-collapse">
          <thead><tr className="border-b border-black text-left text-[12px] uppercase tracking-wide text-neutral-600"><th className="py-2 font-medium">Item</th><th className="py-2 text-right font-medium">Amount</th></tr></thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.key} className="border-b border-neutral-200">
                <td className="py-2">{l.label}{l.sub && <span className="block text-[12px] text-neutral-600">{l.sub}</span>}</td>
                <td className="py-2 text-right tabular-nums">{nzd(l.cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="ml-auto mt-4 w-full max-w-xs space-y-1 tabular-nums">
          <p className="flex justify-between"><span>Total incl. GST</span><b>{nzd(o.total_cents)}</b></p>
          {o.refunded_cents > 0 && <>
            <p className="flex justify-between text-neutral-600"><span>Refunded</span><span>−{nzd(o.refunded_cents)}</span></p>
            <p className="flex justify-between"><span>Paid after refunds</span><b>{nzd(net)}</b></p>
          </>}
          {taxInvoice && <p className="flex justify-between text-neutral-600"><span>GST included (15%)</span><span>{nzd(inv.gst_cents)}</span></p>}
        </div>
        <p className="mt-10 text-[12px] text-neutral-500">
          {taxInvoice ? 'All amounts are in New Zealand dollars and include GST.' : 'All amounts are in New Zealand dollars.'} Entries via EQEvents.
        </p>
      </article>
    </main>
  );
}
