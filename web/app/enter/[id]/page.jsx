'use client';
// A show's page for riders: what it is, when, what it costs and the files, with one
// button into the entry form (the next step, /enter/[id]/new).
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import ShowNotices from '../../../components/ShowNotices';
import SponsorStrip from '../../../components/SponsorStrip';
import { API } from '../../../lib/api';
import { BTN_PRIMARY, CARD, H1, H2 } from '../../../lib/tokens';
import { fmtDay, fmtRange } from '../../../lib/dates';
import { docKind, fileSize } from '../../../lib/documents.mjs';
import { classFee, dayArenas, money, nzDateTime } from '../../../lib/live.mjs';

const INVOLVE = 'flex min-h-11 items-center justify-between gap-3 border-t border-rowline text-[14px] text-body no-underline transition-colors duration-150 ease-out first-of-type:border-t-0 hover:text-white';
const ENTER = `${BTN_PRIMARY} inline-flex h-12 items-center px-7 text-[15px] no-underline`;

const dayCount = (day) => day.arenas.reduce((n, a) => n + a.rows.length, 0);

export default function ShowDetails() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    fetch(`${API}/entries/events/${id}`, { cache: 'no-store', credentials: 'include' })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Show not found'); return j.data; })
      .then(setData).catch((e) => setErr(e.message));
  }, [id]);
  const days = useMemo(() => dayArenas(data?.classes || []), [data]);

  if (err) return <div className="pb-4"><section className={CARD}><p className="text-[14px] text-muted">{err}. <Link className="underline" href="/enter">See all shows</Link></p></section></div>;
  if (!data) return <div className="pb-4"><p className="text-[13px] text-muted">Loading…</p></div>;

  const { settings, window: entryWindow, event } = data;
  const canEnter = data.classes.some((c) => c.open) && (entryWindow === 'open' || entryWindow === 'late');
  const lateFee = entryWindow === 'late' ? settings?.late_fee_cents || 0 : 0;
  return (
    <div className="pb-4">
      <Link href="/enter" className="mb-2 inline-block text-[13px] text-muted no-underline hover:text-white">← All shows</Link>
      <h1 className={`${H1} [overflow-wrap:anywhere]`}>{event.name}</h1>
      <p className="mb-3 text-[14px] text-muted">{fmtRange(event.date_start, event.date_end)}{event.venue ? ` · ${event.venue}` : ''}</p>
      {data.preview && (
        <p role="status" className="mb-4 border border-ember/60 px-3 py-2 text-[13px] text-ember">Preview: this show is not published yet. Only you and your show team can see this page.</p>
      )}
      <ShowNotices notices={data.notices} />
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-8">
        <aside className="lg:sticky lg:top-24 lg:order-2">
          <section className="border border-line bg-card p-5">
            <p className="eyebrow mb-3">Entries</p>
            <p role="status" className={`mb-5 text-[15px] font-semibold ${entryWindow === 'open' ? 'text-moss' : entryWindow === 'late' ? 'text-ember' : 'text-muted'}`}>
              {entryWindow === 'soon' && `Open ${nzDateTime(settings.opens_at)}`}
              {entryWindow === 'closed' && 'Entries are closed'}
              {entryWindow === 'late' && `Closed ${nzDateTime(settings.closes_at)}. Late entries are taken${lateFee ? `, plus ${money(lateFee)} per class` : ''}.`}
              {entryWindow === 'open' && (settings?.closes_at ? `Open until ${nzDateTime(settings.closes_at)}` : 'Open now')}
            </p>
            {canEnter
              ? <Link href={`/enter/${id}/new`} className={`${ENTER} w-full justify-center`}>Enter this show</Link>
              : <span className="inline-flex h-12 w-full items-center justify-center border border-line px-5 text-[14px] text-muted">{entryWindow === 'soon' ? 'Entries are not open yet' : 'Entries are closed'}</span>}
          </section>
          <nav aria-label="Get involved" className="mt-4 border border-line bg-card p-5">
            <p className="eyebrow mb-2">Get involved</p>
            <Link href={`/enter/${id}/sponsor`} className={INVOLVE}>Sponsor this show<span aria-hidden="true">→</span></Link>
            <Link href={`/enter/${id}/volunteer`} className={INVOLVE}>Volunteer at this show<span aria-hidden="true">→</span></Link>
          </nav>
        </aside>
        <div className="min-w-0 lg:order-1">
      {(settings?.info || settings?.contact_email || event.description || event.contact_phone) && (
        <section className={CARD}>
          <h2 className={`${H2} mb-1`}>From the organiser</h2>
          {event.description && <p className="mb-2 whitespace-pre-line text-[14px] text-body [overflow-wrap:anywhere]">{event.description}</p>}
          {settings?.info && <p className="whitespace-pre-line text-[14px] text-muted [overflow-wrap:anywhere]">{settings.info}</p>}
          {(settings?.contact_email || event.contact_phone) && (
            <p className="mt-2 text-[14px]">
              <span className="text-muted">Questions: </span>{event.contact_name ? `${event.contact_name}, ` : ''}
              {settings?.contact_email && <a className="underline decoration-line underline-offset-4 [overflow-wrap:anywhere]" href={`mailto:${settings.contact_email}`}>{settings.contact_email}</a>}
              {settings?.contact_email && event.contact_phone ? ' · ' : ''}
              {event.contact_phone && <a className="underline decoration-line underline-offset-4" href={`tel:${event.contact_phone.replace(/\s/g, '')}`}>{event.contact_phone}</a>}
            </p>
          )}
        </section>
      )}

      {data.classes.length > 0 && (
        <div className="mb-6">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4">
            <h2 className={`${H2} !mb-0`}>Classes and fees</h2>
            <Link href={`/enter/${id}/schedule`} className="text-[13px] text-body underline decoration-line underline-offset-4 hover:decoration-white">Full schedule</Link>
          </div>
          <div className="grid gap-4">
            {days.map((day) => (
              <details key={day.date} open className="group border border-line bg-card">
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 px-5 py-3 group-open:border-b group-open:border-line [&::-webkit-details-marker]:hidden">
                  <h3 className="text-[15px] font-semibold">{fmtDay(day.date)}</h3>
                  <span className="flex items-center gap-3 text-[12px] text-muted">
                    {dayCount(day)} {dayCount(day) === 1 ? 'class' : 'classes'}
                    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" className="transition-transform duration-200 group-open:rotate-180"><path d="M3 5l4 4 4-4" /></svg>
                  </span>
                </summary>
                {day.arenas.map((a) => (
                  <div key={a.ring}>
                    {a.ring && day.arenas.length > 1 && <p className="eyebrow px-5 pb-1 pt-3">{a.ring}</p>}
                    <ul className="divide-y divide-rowline px-5">
                      {a.rows.map((c) => (
                        <li key={c.id} className="flex items-baseline justify-between gap-4 py-2.5 text-[14px]">
                          <span className="min-w-0 [overflow-wrap:anywhere]">
                            {c.class_no ? <span className="mr-2 tabular-nums text-faint">{c.class_no}</span> : null}{c.name}
                          </span>
                          <span className="shrink-0 tabular-nums text-muted">{money(classFee(c))}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </details>
            ))}
          </div>
          {data.extras?.length > 0 && <p className="mt-4 text-[13px] text-muted">Also available when you enter: {data.extras.map((x) => x.name).join(', ')}.</p>}
        </div>
      )}

      {data.documents?.length > 0 && (
        <section className={CARD}>
          <h2 className={`${H2} mb-2`}>Show files</h2>
          <ul className="divide-y divide-rowline">
            {data.documents.map((d) => (
              <li key={d.id}>
                <a href={`${API}/show-documents/${d.id}`} target="_blank" rel="noreferrer"
                  className="flex min-h-12 items-center gap-3 py-2.5 no-underline transition-colors duration-150 hover:text-white">
                  <span className="flex h-9 w-12 shrink-0 items-center justify-center border border-line text-[11px] font-semibold tracking-wide text-muted">{docKind(d.mime)}</span>
                  <span className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{d.title}</span>
                  <span className="shrink-0 text-[13px] text-muted">{fileSize(d.size_bytes)}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      <SponsorStrip sponsors={data.sponsors} className={`${CARD}`} />

        </div>
      </div>
    </div>
  );
}
