'use client';
// What an entry secretary sees first: their shows, with the entries and the
// payments waiting for a check one tap away. No show building tools.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CARD, EMPTY } from '../../lib/admin-tokens';
import { H1, BTN_PRIMARY } from '../../lib/tokens';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import { fmtRange } from '../../lib/dates';

const GO = `${BTN_PRIMARY} inline-flex h-11 items-center px-5 text-[14px] no-underline`;

export default function EntriesHome({ shows }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [pending, setPending] = useState({}); // event id -> unpaid entries
  useEffect(() => {
    let off = false;
    shows.forEach((s) => call(`${live.api}/shows/${s.id}`).then((v) => { if (!off) setPending((p) => ({ ...p, [s.id]: v.orders?.unpaid ?? 0 })); }).catch(() => {}));
    return () => { off = true; };
  }, [shows.map((s) => s.id).join()]);
  return (
    <>
      <p className="eyebrow">Entry secretary</p>
      <h1 className={`mt-4 ${H1} text-white`}>Entries.</h1>
      <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-muted">Check entries and payments, and take late or on-the-day entries.</p>
      {shows.length === 0 && <div className={`${CARD} mt-8`}><p className={EMPTY}>No shows yet.</p></div>}
      <ul className="mt-8 grid gap-3">
        {shows.map((s) => (
          <li key={s.id} className={`${CARD} !mb-0 flex flex-wrap items-center justify-between gap-x-4 gap-y-3`}>
            <div className="min-w-0">
              <p className="font-semibold [overflow-wrap:anywhere]">{s.name}</p>
              <p className="mt-1 text-[13px] text-muted">
                {fmtRange(s.date_start, s.date_end)} · {s.paid_entries} paid entries
                {pending[s.id] > 0 && <span className="text-ember"> · {pending[s.id]} waiting for payment</span>}
              </p>
            </div>
            <Link href={`/organizer/shows/${s.id}?tab=entries`} className={GO}>Open entries</Link>
          </li>
        ))}
      </ul>
    </>
  );
}
