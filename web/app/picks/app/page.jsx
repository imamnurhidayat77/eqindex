'use client';
// PIX6 app home (Imam 2026-12-17 "like modern games, intuitive"): the screen
// the installed app opens on (manifest start_url). One job per block: who I
// am and where I stand, the game day to play now with its countdown and one
// big Play button, the season podium, and how to play in four swipes.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API } from '../../../lib/api';
import { fmtDay, fmtRange } from '../../../lib/dates';
import { hrefFor } from '../../../lib/products';
import { rankText } from '../../../lib/pick-six.mjs';
import { countdownText, dayPhase, heroOrder, podiumOrder } from '../../../lib/pix6-app.mjs';
import { initials } from '../../../lib/event-highlights.mjs';
import { useAuth } from '../../../components/auth';
import Pix6Alerts from '../../../components/Pix6Alerts';
import css from './page.module.css';

const CLASSES = 6;
const BOARD_ROWS = 7;
const STEPS = [
  ['5', 'Pick five', 'Choose five horses in each featured class. Max two per rider.'],
  ['2×', 'White Knight', 'Crown one of your five. It scores double.'],
  ['?', 'Dark Horse', 'When the class starts, PIX6 draws you a bonus sixth horse.'],
  ['10', 'Score', '10 · 8 · 6 · 4 · 2 · 1 for 1st to 6th. Top total wins the day.'],
];
const PODIUM_TONE = { 1: css.podium1, 2: css.podium2, 3: css.podium3 };
const PODIUM_HEIGHT = { 1: 'h-[92px]', 2: 'h-[68px]', 3: 'h-[52px]' };

const getJson = (path) => fetch(`${API}${path}`, { credentials: 'include', cache: 'no-store' })
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then((j) => j.data);
const dayHref = (d) => `/picks/${d.event_id}/${d.game_date}`;
const nzToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland' }).format(new Date());

// Ticks once a second only while something counts down.
function useNow(active) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

export default function Pix6AppHome() {
  const { user, loading } = useAuth();
  const [days, setDays] = useState(null);
  const [season, setSeason] = useState(null);
  const [nextShow, setNextShow] = useState(undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    getJson('/pick-six').then((d) => setDays(d || [])).catch(() => { setFailed(true); setDays([]); });
    getJson('/pick-six/season').then(setSeason).catch(() => setSeason({ leaderboard: [], players: 0 }));
  }, [user?.id]);
  useEffect(() => {
    if (days?.length !== 0) return;
    const today = nzToday();
    getJson('/entries/events')
      .then((shows) => setNextShow((shows || []).filter((s) => (s.date_end || s.date_start) >= today)
        .sort((a, b) => String(a.date_start).localeCompare(String(b.date_start)))[0] || null))
      .catch(() => setNextShow(null));
  }, [days]);

  const me = season?.leaderboard?.find((r) => r.me) || null;
  const [main, ...more] = heroOrder(days || []);

  return (
    <div className="mx-auto flex max-w-[560px] flex-col gap-7 pb-4">
      <PlayerCard user={user} loading={loading} me={me} players={season?.players} />

      <section aria-label="Game day">
        {days === null ? <div className={`${css.hero} h-[300px] animate-pulse motion-reduce:animate-none`} aria-busy="true" />
          : main ? <DayHero day={main} signedIn={!!user} />
            : <NoDayHero show={nextShow} failed={failed} />}
        {more.length > 0 && (
          <div className={`${css.snap} -mx-4 mt-3 flex gap-3 overflow-x-auto px-4`}>
            {more.map((d) => <MiniDay key={`${d.event_id}-${d.game_date}`} day={d} />)}
          </div>
        )}
      </section>

      {user && <Pix6Alerts />}

      <Podium season={season} />
      <HowToPlay />
    </div>
  );
}

function PlayerCard({ user, loading, me, players }) {
  if (loading) return <div className={`${css.card} h-[84px] animate-pulse motion-reduce:animate-none`} aria-busy="true" />;
  if (!user) {
    return (
      <div className={`${css.card} ${css.rise} flex items-center gap-4 p-4`}>
        <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gold/10 text-[22px] text-gold ring-1 ring-gold/30">★</span>
        <div className="min-w-0 flex-1">
          <p className="text-[16px] font-semibold text-white">Free to play</p>
          <p className="text-[13px] text-muted">Log in to save your teams and climb the board.</p>
        </div>
        <Link href="/login?next=/picks/app" className={`${css.ghost} inline-flex h-10 shrink-0 items-center rounded-full bg-white px-4 text-[14px] font-semibold text-black no-underline`}>Log in</Link>
      </div>
    );
  }
  return (
    <div className={`${css.card} ${css.rise} flex items-center gap-4 p-4`}>
      <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-[#ffe45c] to-[#ffc400] text-[17px] font-bold text-black shadow-[0_0_0_3px_#0e0e0e,0_0_0_5px_rgb(255_215_0/0.45)]">{initials(user.name)}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[16px] font-semibold text-white">{user.name}</p>
        <p className="text-[13px] text-muted">{me ? `Season rank ${rankText(me)}${players ? ` of ${players}` : ''}` : 'No points yet this season'}</p>
      </div>
      <div className="text-right">
        <p className="font-display text-[28px] font-bold leading-none tabular-nums text-gold">{me?.total ?? 0}</p>
        <p className="mt-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">points</p>
      </div>
    </div>
  );
}

function DayHero({ day, signedIn }) {
  const first = dayPhase(day, Date.now());
  const now = useNow(first.phase === 'soon');
  const { phase, msLeft } = dayPhase(day, now);
  const done = signedIn ? day.my_entries : 0;
  const cta = phase === 'closed' ? 'See results' : done === CLASSES ? 'Check your teams' : done ? 'Continue picking' : 'Pick your teams';
  return (
    <div className={`${css.hero} ${css.rise} p-5`}>
      <div className="flex items-center justify-between gap-3">
        {phase === 'live' ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-blood/15 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.1em] text-[#ff6b81]">
            <span aria-hidden="true" className={`${css.livedot} h-1.5 w-1.5 rounded-full bg-[#ff6b81]`} />Live
          </span>
        ) : (
          <span className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.1em] text-white/80">{phase === 'soon' ? 'Game day' : 'Closed'}</span>
        )}
        <span className="text-[12px] font-semibold text-white/70">{fmtDay(day.game_date)}</span>
      </div>
      <h2 className="mt-4 font-display text-[26px] font-bold leading-[1.1] tracking-tight text-white [overflow-wrap:anywhere]">{day.event_name}</h2>
      {day.venue && <p className="mt-1 text-[14px] text-white/60">{day.venue}</p>}

      <div className="mt-5 flex items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-white/50">{phase === 'soon' ? 'First class locks in' : phase === 'live' ? 'Still open' : 'Picks'}</p>
          <p className="mt-1 font-display text-[34px] font-bold leading-none tabular-nums text-gold" aria-live="off">
            {phase === 'soon' ? countdownText(msLeft) : phase === 'live' ? `${day.open_classes} of ${CLASSES}` : 'Locked'}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-white/50">Your teams</p>
          <p className="mt-1 font-display text-[22px] font-bold leading-none tabular-nums text-white">{done}/{CLASSES}</p>
        </div>
      </div>
      <ol className="mt-3 grid grid-cols-6 gap-1.5" aria-label={`${done} of ${CLASSES} teams picked`}>
        {Array.from({ length: CLASSES }, (_, i) => (
          <li key={i} className={`h-2 rounded-full ${i < done ? 'bg-gold shadow-[0_0_10px_rgb(255_215_0/0.6)]' : 'bg-white/10'}`} />
        ))}
      </ol>

      <Link href={dayHref(day)} className={`${css.play} mt-6 flex h-14 w-full items-center justify-center gap-2 rounded-2xl text-[17px] font-extrabold uppercase tracking-[0.04em] no-underline`}>
        {cta}
        <svg aria-hidden="true" viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M7.5 4.5 13 10l-5.5 5.5" /></svg>
      </Link>
    </div>
  );
}

function MiniDay({ day }) {
  return (
    <Link href={dayHref(day)} className={`${css.card} ${css.ghost} block w-[220px] shrink-0 p-4 no-underline`}>
      <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">{fmtDay(day.game_date)}</p>
      <p className="mt-1 line-clamp-2 text-[15px] font-semibold text-white">{day.event_name}</p>
      <p className={`mt-2 text-[13px] font-semibold ${day.open_classes ? 'text-gold' : 'text-muted'}`}>{day.open_classes ? `${day.open_classes} open` : 'Closed'}</p>
    </Link>
  );
}

function NoDayHero({ show, failed }) {
  return (
    <div className={`${css.hero} ${css.rise} p-5`}>
      <span className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.1em] text-white/80">{show ? 'Next game day' : 'No game day open'}</span>
      {failed && <p role="alert" className="mt-3 text-[13px] text-[#ff6b81]">Game days could not be loaded. Pull down or reopen to try again.</p>}
      {show === undefined ? <div className="mt-4 h-[60px] animate-pulse rounded-xl bg-white/5 motion-reduce:animate-none" aria-busy="true" /> : show ? (
        <>
          <h2 className="mt-4 font-display text-[26px] font-bold leading-[1.1] tracking-tight text-white [overflow-wrap:anywhere]">{show.name}</h2>
          <p className="mt-1 text-[14px] text-white/60">{[fmtRange(show.date_start, show.date_end), show.venue].filter(Boolean).join(' · ')}</p>
          <p className="mt-3 text-[14px] text-white/70">PIX6 opens when the organiser picks six featured classes.</p>
        </>
      ) : (
        <p className="mt-4 text-[15px] text-white/70">Game days open on show days. Warm up on the demo meanwhile.</p>
      )}
      <Link href="/picks/demo" className={`${css.play} mt-6 flex h-14 w-full items-center justify-center rounded-2xl text-[17px] font-extrabold uppercase tracking-[0.04em] no-underline`}>Play the demo</Link>
      {show && <Link href={hrefFor(`/enter/${show.id}`)} className="mt-3 block text-center text-[14px] font-semibold text-white/70 no-underline">See the show</Link>}
    </div>
  );
}

function Podium({ season }) {
  const rows = season?.leaderboard || [];
  if (season === null) return <div className={`${css.card} h-[260px] animate-pulse motion-reduce:animate-none`} aria-busy="true" />;
  const top = rows.filter((r) => r.rank <= 3).slice(0, 3);
  const rest = rows.filter((r, i) => i >= top.length && (i < BOARD_ROWS || r.me));
  return (
    <section aria-labelledby="board-h">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 id="board-h" className="font-display text-[20px] font-bold tracking-tight text-white">Season leaders</h2>
        {season.players > 0 && <span className="text-[13px] text-muted">{season.players} playing</span>}
      </div>
      {!rows.length ? (
        <div className={`${css.card} px-5 py-8 text-center`}>
          <p aria-hidden="true" className="text-[34px]">🏆</p>
          <p className="mt-2 text-[16px] font-semibold text-white">The board is empty</p>
          <p className="mx-auto mt-1 max-w-[34ch] text-[14px] text-muted">Score on the first game day and your name goes up here.</p>
        </div>
      ) : (
        <div className={`${css.card} p-4`}>
          <ol className="grid grid-cols-3 items-end gap-2" aria-label="Top three">
            {podiumOrder(top).map((r) => (
              <li key={`${r.rank}-${r.name}`} className="flex flex-col items-center gap-2 text-center">
                <span className="text-[13px] font-semibold text-white [overflow-wrap:anywhere]">{r.name}{r.me ? ' (you)' : ''}</span>
                <span className="font-display text-[15px] font-bold tabular-nums text-white/80">{r.total} pts</span>
                <span className={`flex w-full items-start justify-center rounded-t-xl border pt-2 font-display text-[24px] font-bold ${PODIUM_TONE[r.rank] || PODIUM_TONE[3]} ${PODIUM_HEIGHT[r.rank] || PODIUM_HEIGHT[3]} ${r.rank === 1 ? 'text-gold' : 'text-white'}`}>
                  {rankText(r)}
                </span>
              </li>
            ))}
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
        </div>
      )}
    </section>
  );
}

function HowToPlay() {
  return (
    <section aria-labelledby="how-h">
      <h2 id="how-h" className="mb-3 font-display text-[20px] font-bold tracking-tight text-white">How to play</h2>
      <ol className={`${css.snap} -mx-4 flex gap-3 overflow-x-auto px-4 pb-1`}>
        {STEPS.map(([big, title, body], i) => (
          <li key={title} className={`${css.card} w-[72%] max-w-[240px] shrink-0 p-4`}>
            <div className="flex items-center justify-between">
              <span className="flex h-11 min-w-11 items-center justify-center rounded-xl bg-gold/10 px-2 font-display text-[20px] font-bold text-gold ring-1 ring-gold/30">{big}</span>
              <span className="text-[12px] font-semibold tabular-nums text-faint">{i + 1}/{STEPS.length}</span>
            </div>
            <p className="mt-3 text-[16px] font-semibold text-white">{title}</p>
            <p className="mt-1 text-[14px] leading-snug text-muted">{body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
