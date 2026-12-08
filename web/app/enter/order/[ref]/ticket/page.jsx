'use client';
// Public: the entry ticket as a printable A4 page (print or save as PDF),
// opened from the order page. Same QR as the order page: the check-in link
// with the entry number only.
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { API } from '../../../../../lib/api';
import { BTN_PRIMARY } from '../../../../../lib/tokens';
import { fmtRange } from '../../../../../lib/dates';
import { checkinPath } from '../../../../../lib/qr-svg.mjs';
import { QrCode, fmtChecked } from '../../../../../components/EntryTicket';

const PRINT_CSS = `@media print {
  @page { size: A4; margin: 14mm; }
  html, body { background: #fff !important; }
  /* The site frame fills the screen: on paper that pushes the footer onto a second page. */
  html, body, body * { min-height: 0 !important; }
  main { padding: 0 !important; margin: 0 !important; max-width: none !important; }
  header, footer, .no-print { display: none !important; }
  .ticket { border: 0 !important; padding: 0 !important; box-shadow: none !important; }
  .ticket tr, .ticket li { break-inside: avoid; }
}`;
// 'Tue 8 Dec' (the year is in the show dates above). A date-only value, read in UTC so it never shifts a day.
const DAY = { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' };
const dayLabel = (d) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-NZ', DAY).replace(',', '') : '–');
const TH = 'whitespace-nowrap py-2 pr-3 text-left text-[11px] font-medium uppercase tracking-[0.08em] text-neutral-500';
const TD = 'py-2.5 pr-3 align-top print:py-1.5';

// Narrow phones get the short column title, wider screens and paper the full one.
const Short = ({ short, long }) => (
  <><span className="sm:hidden print:hidden">{short}</span><span className="hidden sm:inline print:inline">{long}</span></>
);

export default function TicketPdf() {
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
  if (!o || o.status !== 'paid' || !o.ticket) {
    return (
      <main className="max-w-2xl mx-auto px-4 md:px-7 py-8 text-[14px] text-muted">
        {err || (o ? 'Your ticket is ready once the entry is paid.' : 'Loading…')}
        {o && <p className="mt-3"><Link href={back} className="underline decoration-line underline-offset-4">Back to your entry</Link></p>}
      </main>
    );
  }
  const starts = o.ticket.classes;
  const days = starts.map((c) => c.class_date).filter(Boolean).sort();
  return (
    <main className="max-w-3xl mx-auto px-4 md:px-7 py-8">
      <style>{PRINT_CSS}</style>
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
        <Link href={back} className="text-[13px] text-muted no-underline hover:text-white">← Entry {o.ref}</Link>
        <button type="button" className={`${BTN_PRIMARY} h-10 px-5 text-[14px]`} onClick={() => window.print()}>Print or save as PDF</button>
      </div>
      <article className="ticket rounded-xl bg-white p-6 text-[13px] text-neutral-900 sm:p-10 print:text-[12px]">
        <div className="flex items-center justify-between border-b-2 border-neutral-900 pb-3">
          <p className="text-[15px] font-semibold tracking-[-0.02em]">EQ<span className="text-[#B8860B]">Events</span></p>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-neutral-500">Entry ticket</p>
        </div>

        <div className="mt-6 flex flex-col-reverse gap-6 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-[26px] print:text-[22px] font-semibold leading-tight tracking-[-0.03em] [overflow-wrap:anywhere]">{o.event_name}</h1>
            {days.length > 0 && <p className="mt-1 text-neutral-600">{fmtRange(days[0], days[days.length - 1])}</p>}
            <dl className="mt-6 print:mt-4 grid grid-cols-[6.5rem_1fr] gap-y-1.5 print:gap-y-1">
              <dt className="text-neutral-500">Rider</dt><dd className="font-semibold [overflow-wrap:anywhere]">{o.rider_name}</dd>
              <dt className="text-neutral-500">Horse</dt><dd className="font-semibold [overflow-wrap:anywhere]">{o.horse_name}</dd>
              <dt className="text-neutral-500">Entry no.</dt><dd className="font-mono tracking-wide">{o.ref}</dd>
              <dt className="text-neutral-500">Status</dt>
              <dd><span className="rounded border border-emerald-700/40 bg-emerald-50 px-1.5 py-0.5 text-[12px] font-medium text-emerald-800">Paid</span></dd>
            </dl>
          </div>
          <div className="shrink-0 text-center">
            <div className="inline-block rounded-lg border border-neutral-300 p-1.5 [&_svg]:h-44 [&_svg]:w-44 print:[&_svg]:h-36 print:[&_svg]:w-36">
              <QrCode text={`${window.location.origin}${checkinPath(o.ref)}`} label={`Ticket QR code for entry ${o.ref}`} />
            </div>
            <p className="mt-1.5 font-mono text-[12px] tracking-wide text-neutral-600">{o.ref}</p>
          </div>
        </div>

        <p className="mt-6 print:mt-4 rounded-md bg-neutral-100 px-4 py-3 text-[13px] text-neutral-700">
          Show this ticket, printed or on your phone, at the show office when you arrive. Staff scan the code to check you in and hand over what you paid for.
        </p>

        <h2 className="mt-8 text-[14px] font-semibold print:mt-5">Your starts</h2>
        <table className="mt-2 w-full border-collapse">
          <thead><tr className="border-b border-neutral-900">
            <th className={TH}>Class</th><th className={TH}>Day</th><th className={`${TH} hidden sm:table-cell print:table-cell`}>Ring</th>
            <th className={`${TH} text-right`}><Short short="No." long="Start no." /></th><th className={`${TH} !pr-0 text-right`}><Short short="Time" long="Approx. time" /></th>
          </tr></thead>
          <tbody>
            {starts.map((c) => (
              <tr key={c.id} className="border-b border-neutral-200">
                <td className={TD}>
                  <span className={c.scratched ? 'text-neutral-400 line-through' : ''}>{c.class_no != null && <span className="tabular-nums text-neutral-500">{c.class_no} · </span>}{c.name}</span>
                  {c.scratched && <span className="block text-[12px] text-neutral-500">Withdrawn</span>}
                </td>
                <td className={`${TD} sm:whitespace-nowrap print:whitespace-nowrap`}>{dayLabel(c.class_date)}</td>
                <td className={`${TD} hidden text-neutral-600 sm:table-cell print:table-cell`}>{c.ring || 'Main arena'}</td>
                <td className={`${TD} text-right tabular-nums`}>{c.scratched ? '–' : c.start_order ?? 'TBC'}</td>
                <td className={`${TD} !pr-0 text-right tabular-nums`}>{c.scratched ? '–' : c.est_time || 'TBC'}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h2 className="mt-8 text-[14px] font-semibold print:mt-5">Included</h2>
        <ul className="mt-2 border-t border-neutral-900">
          {o.ticket.items.map((x) => (
            <li key={x.item} className="flex items-center justify-between gap-3 border-b border-neutral-200 py-2.5 print:py-1.5">
              <span className="flex items-center gap-3">
                <span aria-hidden="true" className={`inline-flex h-4 w-4 items-center justify-center rounded-sm border text-[11px] ${x.checked_at ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-neutral-400'}`}>{x.checked_at ? '✓' : ''}</span>
                {x.name}
              </span>
              <span className="text-[12px] text-neutral-500">{x.checked_at ? `Checked in ${fmtChecked(x.checked_at)}` : 'Not used yet'}</span>
            </li>
          ))}
        </ul>

        <div className="mt-10 print:mt-6 flex flex-wrap items-end justify-between gap-3 border-t border-neutral-300 pt-3 text-[11px] text-neutral-500">
          <p className="max-w-md">Start times are estimates and move if a ring runs late. The live page always has the latest.{o.contact_email ? ` Questions: ${o.contact_email}.` : ''}</p>
          <p>Entries via EQEvents</p>
        </div>
      </article>
    </main>
  );
}
