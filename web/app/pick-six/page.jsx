'use client';
// Pick Six (Charles 2026-12-10): the game days open now and coming up, and
// how to play. Free, no prizes. Each day has its own leaderboard.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API } from '../../lib/api';
import { H1, badge, BADGE } from '../../lib/tokens';
import { fmtDay } from '../../lib/dates';
import { useAuth } from '../../components/auth';

const RULES = [
  ['Pick five', 'Each featured class, choose five horses. No more than two ridden by the same rider.'],
  ['Name your White Knight', 'One of your five scores double points.'],
  ['Draw your Dark Horse', 'When the class starts, EQEvents draws a sixth horse for you at random.'],
  ['Score', '10, 8, 6, 4, 2 and 1 points for 1st to 6th in the official results. Highest total across six classes wins the day.'],
];

export default function PickSixHome() {
  const { user } = useAuth();
  const [days, setDays] = useState(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    fetch(`${API}/pick-six`, { credentials: 'include', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j) => setDays(j.data || []))
      .catch(() => { setErr(true); setDays([]); });
  }, [user?.id]);

  return (
    <main className="max-w-shell mx-auto flex flex-col gap-8 px-4 md:px-7 py-8">
      <div>
        <p className="eyebrow">Free to play</p>
        <h1 className={`${H1} mt-3`}>Pick Six</h1>
        <p className="max-w-[60ch] text-[15px] text-muted">Pick five horses. Name your White Knight. Draw your Dark Horse.</p>
      </div>

      <section aria-labelledby="days-h">
        <h2 id="days-h" className="mb-3 font-display text-[22px] font-semibold tracking-tight text-white">Game days</h2>
        {days === null && <p className="text-[14px] text-muted" aria-busy="true">Loading…</p>}
        {err && <p role="alert" className="text-[13px] text-blood">Game days could not be loaded. Refresh to try again.</p>}
        {days?.length === 0 && !err && (
          <div className="rounded-2xl border border-line bg-card px-6 py-10 text-center">
            <p className="font-display text-[18px] font-semibold text-white">No Pick Six day is open right now</p>
            <p className="mx-auto mt-2 max-w-[50ch] text-[14px] text-muted">Organisers open a game day when the start lists are ready. Check back on show days.</p>
          </div>
        )}
        {days?.length > 0 && (
          <ul className="divide-y divide-rowline rounded-2xl border border-line bg-card">
            {days.map((d) => (
              <li key={`${d.event_id}-${d.game_date}`}>
                <Link href={`/pick-six/${d.event_id}/${d.game_date}`}
                  className="group flex items-center gap-4 px-4 py-4 no-underline text-body transition-colors duration-150 hover:bg-card2">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold text-white [overflow-wrap:anywhere]">{d.event_name}</span>
                    <span className="block text-[13px] text-muted">{[fmtDay(d.game_date), d.venue, d.first_start ? `first class ${d.first_start}` : null].filter(Boolean).join(' · ')}</span>
                    {user && <span className="block text-[13px] text-muted">{d.my_entries} of 6 classes entered</span>}
                  </span>
                  <span className={badge(d.open_classes ? BADGE.gold : BADGE.gray)}>{d.open_classes ? `${d.open_classes} open` : 'Picks closed'}</span>
                  <span aria-hidden="true" className="text-muted transition-transform duration-150 group-hover:translate-x-0.5">→</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="how-h">
        <h2 id="how-h" className="mb-3 font-display text-[22px] font-semibold tracking-tight text-white">How to play</h2>
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {RULES.map(([t, body], i) => (
            <li key={t} className="rounded-2xl border border-line bg-card p-5">
              <p className="text-[12px] font-semibold tabular-nums text-faint">{i + 1}</p>
              <p className="mt-2 text-[15px] font-semibold text-white">{t}</p>
              <p className="mt-1 text-[14px] text-muted">{body}</p>
            </li>
          ))}
        </ol>
        <p className="mt-4 max-w-[70ch] text-[13px] text-faint">Everyone can pick the same horses and draw the same Dark Horse. Picks stay hidden until a class starts. A scratched horse is replaced at random when the class starts, and a replaced White Knight keeps double points. Ties go to the most winners picked, then the most seconds.</p>
      </section>
    </main>
  );
}
