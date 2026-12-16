'use client';
// PIX6 Leaderboard tab (Imam 2026-12-17): the whole season board, then each
// game day of the season with its winner, linking to that day's own board.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API } from '../../../lib/api';
import { fmtDay } from '../../../lib/dates';
import { useAuth } from '../../../components/auth';
import SeasonBoard from '../../../components/Pix6Board';

const getJson = (path) => fetch(`${API}${path}`, { credentials: 'include', cache: 'no-store' })
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then((j) => j.data);

export default function Pix6Leaderboard() {
  const { user } = useAuth();
  const [season, setSeason] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    getJson('/pick-six/season').then(setSeason).catch(() => { setFailed(true); setSeason({ leaderboard: [], days: [], players: 0 }); });
  }, [user?.id]);

  return (
    <div className="mx-auto flex max-w-[560px] flex-col gap-7 pb-4">
      <div>
        <p className="text-[12px] font-semibold uppercase tracking-[0.1em] text-faint">{season?.season ? `${season.season.replace('-', '–')} season` : 'Season'}</p>
        <h1 className="mt-1 font-display text-[28px] font-bold tracking-tight text-white">Leaderboard</h1>
        {failed && <p role="alert" className="mt-2 text-[13px] text-blood">The leaderboard could not be loaded. Reopen to try again.</p>}
      </div>
      <SeasonBoard season={season} />
      {season?.days?.length > 0 && (
        <section aria-labelledby="days-h">
          <h2 id="days-h" className="mb-3 font-display text-[20px] font-bold tracking-tight text-white">Game days</h2>
          <ul className="flex flex-col gap-2">
            {season.days.map((d) => (
              <li key={`${d.event_id}-${d.game_date}`}>
                <Link href={`/picks/${d.event_id}/${d.game_date}`}
                  className="flex items-center gap-3 rounded-2xl border border-white/10 bg-[#141414] px-4 py-3 no-underline transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.98] motion-reduce:active:scale-100">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-white">{d.event_name}</span>
                    <span className="block text-[13px] text-muted">
                      {fmtDay(d.game_date)}{d.podium[0] ? ` · ${d.final ? 'Won by' : 'Leading'} ${d.podium[0].name}, ${d.podium[0].total} pts` : ''}
                    </span>
                  </span>
                  {!d.final && <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.08em] text-gold">In play</span>}
                  <span aria-hidden="true" className="text-muted">›</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
