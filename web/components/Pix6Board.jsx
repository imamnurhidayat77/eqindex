'use client';
// PIX6 season leaderboard for the app: podium for the top three, then the
// list with "you" highlighted. Home shows a short board, /picks/leaderboard all of it.
import Link from 'next/link';
import { rankText } from '../lib/pick-six.mjs';
import { podiumOrder } from '../lib/pix6-app.mjs';
import { initials } from '../lib/event-highlights.mjs';
import css from './Pix6Board.module.css';
import ui from './Pix6Ui.module.css';

// Medal colours for the top three: ring around the avatar, badge with the place.
const MEDAL_RING = { 1: 'ring-[3px] ring-[#ffd700]', 2: 'ring-[3px] ring-[#c9ced6]', 3: 'ring-[3px] ring-[#cd7f32]' };
const MEDAL = { 1: 'bg-[#ffd700] text-black', 2: 'bg-[#c9ced6] text-black', 3: 'bg-[#cd7f32] text-black' };

export default function SeasonBoard({ season, rows: limit = Infinity, more = false }) {
  const rows = season?.leaderboard || [];
  if (season === null) return <div className={`${ui.card} h-[260px] animate-pulse motion-reduce:animate-none`} aria-busy="true" />;
  const top = rows.filter((r) => r.rank <= 3).slice(0, 3);
  const rest = rows.filter((r, i) => i >= top.length && (i < limit || r.me));
  return (
    <section aria-labelledby="board-h">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 id="board-h" className="font-display text-[20px] font-bold tracking-tight text-white">Season leaders</h2>
        {season.players > 0 && <span className="text-[13px] text-muted">{season.players} playing</span>}
      </div>
      {!rows.length ? (
        <div className={`${ui.card} px-5 py-8 text-center`}>
          <p className="mt-2 text-[16px] font-semibold text-white">The board is empty</p>
          <p className="mx-auto mt-1 max-w-[34ch] text-[14px] text-muted">Score on the first game day and your name goes up here.</p>
        </div>
      ) : (
        <div className={`${ui.card} p-4`}>
          <ol className="grid grid-cols-3 items-end gap-2 pt-2" aria-label="Top three">
            {/* Always three places, so two players do not leave the podium lopsided. */}
            {podiumOrder(top).map((r, i) => {
              const place = i === 1 ? 1 : i === 0 ? 2 : 3;
              const size = place === 1 ? 'h-[72px] w-[72px] text-[24px]' : 'h-14 w-14 text-[19px]';
              return (
                <li key={r ? `${r.rank}-${r.name}` : `empty-${i}`} aria-hidden={r ? undefined : 'true'} className="flex flex-col items-center gap-1.5 text-center">
                  <span className="relative">
                    <span className={`flex items-center justify-center rounded-full font-display font-bold ${size} ${r ? `${MEDAL_RING[place]} bg-[#23262e] text-white` : 'border-2 border-dashed border-white/15 text-faint'}`}>
                      {r ? initials(r.name) : '?'}
                    </span>
                    <span className={`absolute -bottom-3 left-1/2 flex h-6 min-w-6 ring-2 ring-[#171a20] -translate-x-1/2 items-center justify-center rounded-full px-1.5 text-[12px] font-bold ${r ? MEDAL[place] : 'bg-[#23262e] text-faint'}`}>{r ? rankText(r) : place}</span>
                  </span>
                  <span className="mt-3 max-w-full truncate text-[13px] font-semibold text-white">{r ? `${r.name}${r.me ? ' (you)' : ''}` : 'Open spot'}</span>
                  <span className={`text-[13px] tabular-nums ${place === 1 && r ? 'font-bold text-gold' : 'text-muted'}`}>{r ? `${r.total} pts` : '–'}</span>
                </li>
              );
            })}
          </ol>
          {rest.length > 0 && (
            <ol className="mt-3 divide-y divide-white/5 border-t border-white/10">
              {rest.map((r) => (
                <li key={`${r.rank}-${r.name}`} className={`flex items-center gap-3 px-1 py-2.5 ${r.me ? '-mx-2 rounded-xl bg-gold/10 px-3' : ''}`}>
                  <span className="w-8 font-display text-[15px] font-bold tabular-nums text-muted">{rankText(r)}</span>
                  <span className="min-w-0 flex-1 truncate text-[15px] text-white">{r.name}{r.me ? ' (you)' : ''}</span>
                  <span className="font-display text-[16px] font-bold tabular-nums text-white">{r.total}</span>
                </li>
              ))}
            </ol>
          )}
          {more && rows.length > top.length + rest.length && (
            <Link href="/picks/leaderboard" className={`${css.more} mt-3 block rounded-xl bg-white/5 py-3 text-center text-[14px] font-semibold text-white no-underline`}>Full leaderboard</Link>
          )}
        </div>
      )}
    </section>
  );
}
