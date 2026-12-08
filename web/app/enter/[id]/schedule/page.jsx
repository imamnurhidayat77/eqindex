'use client';
// Show schedule, laid out like an Equipe schedule: entry dates, then each day
// and arena with its classes (number, class, article, entry fee, prize
// money), then fees and conditions. Built from the show's own data, so it is
// never out of date; riders print it or save it as a PDF from the browser.
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { API } from '../../../../lib/api';
import { BTN, H1 } from '../../../../lib/tokens';
import { fmtRange } from '../../../../lib/dates';
import { arenaStart, dayArenas, money, prizeLine, refundLines } from '../../../../lib/live.mjs';
import styles from './schedule.module.css';

const LABEL = 'text-[11px] font-semibold uppercase tracking-[0.14em] text-muted';
const CELL = 'px-3 py-2.5 align-top';

// "Tuesday 19 January" in NZ time.
const longDate = (iso) => new Date(iso).toLocaleDateString('en-NZ', { timeZone: 'Pacific/Auckland', weekday: 'long', day: 'numeric', month: 'long' });
// "Friday" and "22 January 2027" for a class day (YYYY-MM-DD, no time zone shift).
const dayParts = (d) => {
  const date = new Date(`${d}T12:00:00Z`);
  return {
    weekday: date.toLocaleDateString('en-NZ', { timeZone: 'UTC', weekday: 'long' }),
    date: date.toLocaleDateString('en-NZ', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }),
  };
};

function DateBox({ label, value, sub }) {
  return (
    <div className="border-line px-4 py-4 text-center sm:border-l sm:first:border-l-0 max-sm:border-t max-sm:first:border-t-0">
      <p className={LABEL}>{label}</p>
      <p className="mt-1.5 font-display text-[18px] font-semibold text-body">{value}</p>
      {sub && <p className="mt-1 text-[12px] text-muted">{sub}</p>}
    </div>
  );
}

function ArenaTable({ arena }) {
  const start = arenaStart(arena.rows);
  return (
    <section className={`mb-5 border border-line ${styles.arena}`}>
      <header className="flex items-center justify-between gap-3 border-b border-line bg-card2 px-3 py-2.5">
        <h3 className="text-[12px] font-semibold uppercase tracking-[0.14em] text-body">{arena.ring || 'Main arena'}</h3>
        {start && <span className={LABEL}>{start} start</span>}
      </header>
      <div className="m-cards m-rank overflow-x-auto">
        <table className="w-full min-w-[620px] border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-line text-left">
              <th scope="col" className={`${CELL} w-12 ${LABEL}`}>#</th>
              <th scope="col" className={`${CELL} ${LABEL}`}>Class</th>
              <th scope="col" className={`${CELL} w-28 ${LABEL}`}>Article</th>
              <th scope="col" className={`${CELL} w-24 text-right ${LABEL}`}>Entry</th>
              <th scope="col" className={`${CELL} w-[30%] text-right ${LABEL}`}>Prize money</th>
            </tr>
          </thead>
          <tbody>
            {arena.rows.map((c) => (
              <tr key={c.id} className="border-b border-rowline last:border-b-0">
                <td className={CELL}>
                  {c.class_no != null && <span className="inline-flex h-6 min-w-6 items-center justify-center border border-body px-1 text-[12px] font-semibold text-body tabular-nums">{c.class_no}</span>}
                </td>
                <td className={`${CELL} [overflow-wrap:anywhere]`}>
                  <span className="font-semibold text-body">{c.short_name || c.name}</span>
                  {(c.note || c.sponsor_name) && (
                    <span className="mt-0.5 block text-[12px] text-muted">{[c.note, c.sponsor_name && `presented by ${c.sponsor_name}`].filter(Boolean).join(' · ')}</span>
                  )}
                </td>
                <td className={`${CELL} text-muted tabular-nums`}>{c.article || '—'}</td>
                <td className={`${CELL} text-right tabular-nums`}>{c.entry_fee_cents ? prizeLine([c.entry_fee_cents]) : 'Free'}</td>
                <td className={`${CELL} text-right tabular-nums`}>{prizeLine(c.prize_cents) || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function ShowSchedule() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [loadErr, setLoadErr] = useState('');
  useEffect(() => {
    fetch(`${API}/entries/events/${id}`, { cache: 'no-store', credentials: 'include' })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Show not found'); return j.data; })
      .then(setData).catch((e) => setLoadErr(e.message));
  }, [id]);

  if (loadErr) return <p className="py-8 text-[14px] text-muted">{loadErr}. <Link className="underline" href="/enter">See all shows</Link></p>;
  if (!data) return <p className="py-8 text-[13px] text-muted">Loading…</p>;

  const { event, settings, extras = [] } = data;
  const days = dayArenas(data.classes.filter((c) => c.class_date));
  const fees = [
    ...extras.map((x) => ({ name: x.name, price: money(x.price_cents), note: [x.required && 'Compulsory', x.note].filter(Boolean).join('. ') })),
    settings?.office_fee_cents > 0 && { name: 'Office fee', price: money(settings.office_fee_cents), note: 'Once per entry.' },
    settings?.late_fee_cents > 0 && settings?.late_entries && { name: 'Late entry', price: money(settings.late_fee_cents), note: 'Per class, after entries close.' },
    settings?.change_fee_cents > 0 && { name: 'Changes', price: money(settings.change_fee_cents), note: 'Per change after entries close.' },
  ].filter(Boolean);
  const terms = [
    ...refundLines({ closes_at: settings?.closes_at, before_pct: settings?.refund_before_pct, after_pct: settings?.refund_after_pct, note: settings?.refund_note },
      settings?.office_fee_cents || 0),
    settings?.closes_at && !settings?.late_entries && 'Late entries are not accepted.',
  ].filter(Boolean);
  const contact = [event.contact_name, settings?.contact_email, event.contact_phone].filter(Boolean).join(' · ');

  return (
    <div className={`pb-4 ${styles.sheet}`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/enter/${id}`} className="text-[13px] text-muted no-underline hover:text-white">← Back to entries</Link>
        <button type="button" className={BTN} onClick={() => window.print()}>Print or save as PDF</button>
      </div>

      <header className="mb-6 border-b border-line pb-5">
        <p className={LABEL}>Schedule{event.venue ? ` · ${event.venue}` : ''}</p>
        <h1 className={`${H1} mt-2 [overflow-wrap:anywhere]`}>{event.name}</h1>
        <p className="text-[14px] text-muted">{fmtRange(event.date_start, event.date_end)}</p>
      </header>

      {(settings?.opens_at || settings?.closes_at) && (
        <div className="mb-8 grid border border-line sm:grid-cols-3">
          <DateBox label="Entries open" value={settings.opens_at ? longDate(settings.opens_at) : 'Now'} />
          <DateBox label="Entries close" value={settings.closes_at ? longDate(settings.closes_at) : 'When classes fill'}
            sub={settings.closes_at ? 'Unless classes fill before.' : undefined} />
          <DateBox label="Enter on EQEvents" value={<Link href={`/enter/${id}`} className="underline decoration-line underline-offset-4">Enter online</Link>}
            sub="Pay by card or bank transfer." />
        </div>
      )}

      {days.length === 0 && <p className="mb-8 text-[14px] text-muted">The organiser has not added classes yet.</p>}
      {days.map((day) => {
        const { weekday, date } = dayParts(day.date);
        return (
          <section key={day.date} className="mb-8">
            <h2 className={`mb-3 flex items-baseline gap-3 font-display text-[24px] font-semibold tracking-tight text-body ${styles.dayHead}`}>
              {weekday}<span className="text-[13px] font-normal text-muted">{date}</span>
            </h2>
            {day.arenas.map((a) => <ArenaTable key={a.ring} arena={a} />)}
          </section>
        );
      })}

      {(fees.length > 0 || terms.length > 0 || settings?.info) && (
        <div className="grid gap-8 border-t border-line pt-6 md:grid-cols-2">
          {fees.length > 0 && (
            <section>
              <h2 className={`${LABEL} mb-3`}>Fees</h2>
              <dl className="divide-y divide-rowline border-y border-rowline text-[13px]">
                {fees.map((f) => (
                  <div key={f.name} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 py-2.5">
                    <dt className="font-semibold text-body [overflow-wrap:anywhere]">{f.name}</dt>
                    <dd className="text-right tabular-nums">{f.price}</dd>
                    {f.note && <dd className="col-span-2 mt-0.5 text-[12px] text-muted [overflow-wrap:anywhere]">{f.note}</dd>}
                  </div>
                ))}
              </dl>
            </section>
          )}
          {(terms.length > 0 || settings?.info) && (
            <section>
              <h2 className={`${LABEL} mb-3`}>Terms and conditions</h2>
              {settings?.info && <p className="mb-3 whitespace-pre-line text-[13px] text-body [overflow-wrap:anywhere]">{settings.info}</p>}
              <ul className="grid gap-1.5 text-[13px] text-muted">
                {terms.map((t) => <li key={t}>{t}</li>)}
              </ul>
            </section>
          )}
        </div>
      )}

      {contact && <p className="mt-8 border-t border-line pt-4 text-[12px] text-muted [overflow-wrap:anywhere]">Show office: {contact}</p>}
    </div>
  );
}
