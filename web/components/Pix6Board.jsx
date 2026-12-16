'use client';
// PIX6 season leaderboard for the app: podium for the top three, then the
// list with "you" highlighted. Home shows a short board, /picks/leaderboard all of it.
import Link from 'next/link';
import { rankText } from '../lib/pick-six.mjs';
import { podiumOrder } from '../lib/pix6-app.mjs';
import css from './Pix6Board.module.css';
import ui from './Pix6Ui.module.css';

const PODIUM_TONE = { 1: css.podium1, 2: css.podium2, 3: css.podium3 };
const PODIUM_HEIGHT = { 1: 'h-[92px]', 2: 'h-[68px]', 3: 'h-[52px]' };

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
          <p aria-hidden="true" className="text-[34px]">🏆</p>
          <p className="mt-2 text-[16px] font-semibold text-white">The board is empty</p>
          <p className="mx-auto mt-1 max-w-[34ch] text-[14px] text-muted">Score on the first game day and your name goes up here.</p>
        </div>
      ) : (
        <div className={`${ui.card} p-4`}>
          <ol className="grid grid-cols-3 items-end gap-2" aria-label="Top three">
            {/* Always three steps, so two players do not leave the podium lopsided. */}
            {podiumOrder(top).map((r, i) => (!r ? (
              <li key={`empty-${i}`} aria-hidden="true" className="flex flex-col items-center gap-2 text-center">
                <span className="text-[13px] text-faint">Open spot</span>
                <span className={`flex w-full items-start justify-center rounded-t-xl border border-dashed border-white/10 pt-2 font-display text-[24px] font-bold text-faint ${i === 0 ? PODIUM_HEIGHT[2] : PODIUM_HEIGHT[3]}`}>{i === 0 ? 2 : 3}</span>
              </li>
            ) : (
              <li key={`${r.rank}-${r.name}`} className="flex flex-col items-center gap-2 text-center">
                <span className="text-[13px] font-semibold text-white [overflow-wrap:anywhere]">{r.name}{r.me ? ' (you)' : ''}</span>
                <span className="font-display text-[15px] font-bold tabular-nums text-white/80">{r.total} pts</span>
                <span className={`flex w-full items-start justify-center rounded-t-xl border pt-2 font-display text-[24px] font-bold ${PODIUM_TONE[r.rank] || PODIUM_TONE[3]} ${PODIUM_HEIGHT[r.rank] || PODIUM_HEIGHT[3]} ${r.rank === 1 ? 'text-gold' : 'text-white'}`}>
                  {rankText(r)}
                </span>
              </li>
            )))}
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
