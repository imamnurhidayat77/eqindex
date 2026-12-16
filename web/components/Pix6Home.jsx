'use client';
// PIX6 home (Imam 2026-12-17 "like modern games, intuitive"): the screen the
// installed app opens on (manifest start_url /picks/app) and the PIX6 site's
// home in a browser (/ and /picks), one design for both. One job per block: who I
// am and where I stand, the game day to play now with its countdown and one
// big Play button, the season podium, and how to play in four swipes.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API } from '../lib/api';
import { fmtDay, fmtRange } from '../lib/dates';
import { hrefFor } from '../lib/products';
import { rankText } from '../lib/pick-six.mjs';
import { countdownText, dayPhase, heroOrder } from '../lib/pix6-app.mjs';
import { isStandalone } from '../lib/pix6-install.mjs';
import { cachedLoad } from '../lib/pix6-cache.mjs';
import { onPix6Refresh } from './Pix6Gestures';
import { useAuth } from './auth';
import Pix6Alerts from './Pix6Alerts';
import SeasonBoard from './Pix6Board';
import css from './Pix6Ui.module.css';

const CLASSES = 6;
const BOARD_ROWS = 7;
const STEPS = [
  ['5', 'Pick five', 'Choose five horses in each featured class. Max two per rider.'],
  ['2×', 'White Knight', 'Crown one of your five. It scores double.'],
  ['?', 'Dark Horse', 'When the class starts, PIX6 draws you a bonus sixth horse.'],
  ['10', 'Score', '10 · 8 · 6 · 4 · 2 · 1 for 1st to 6th. Top total wins the day.'],
];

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

export default function Pix6Home() {
  const { user, loading } = useAuth();
  const [days, setDays] = useState(null);
  const [season, setSeason] = useState(null);
  const [nextShow, setNextShow] = useState(undefined);
  const [failed, setFailed] = useState(false);
  // Installed app, logged out: a welcome screen instead of the game home
  // (Imam 2026-12-17: tabs only after log in). The browser keeps the home.
  const [installed, setInstalled] = useState(false);
  useEffect(() => { setInstalled(isStandalone()); }, []);

  const loadAll = () => Promise.all([
    cachedLoad('/pick-six', () => getJson('/pick-six'), (d) => { setFailed(false); setDays(d || []); }, () => { setFailed(true); setDays([]); }),
    cachedLoad('/pick-six/season', () => getJson('/pick-six/season'), setSeason, () => setSeason({ leaderboard: [], players: 0 })),
  ]);
  useEffect(() => onPix6Refresh(loadAll));
  useEffect(() => { loadAll(); }, [user?.id]);
  useEffect(() => {
    if (days?.length !== 0) return;
    const today = nzToday();
    getJson('/entries/events')
      .then((shows) => setNextShow((shows || []).filter((s) => (s.date_end || s.date_start) >= today)
        .sort((a, b) => String(a.date_start).localeCompare(String(b.date_start)))[0] || null))
      .catch(() => setNextShow(null));
  }, [days]);

  if (installed && !loading && !user) return <Welcome />;
  const me = season?.leaderboard?.find((r) => r.me) || null;
  const [main, ...more] = heroOrder(days || []);

  return (
    // Phone: one column. Wide screens (Imam 2026-12-17 "kecil bgt di browser"):
    // the game day on the left, the player and season board on the right,
    // How to play as one row of four underneath.
    <div className="mx-auto flex max-w-[560px] flex-col gap-7 pb-4 lg:grid lg:max-w-[1080px] lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-x-8 lg:gap-y-7">
      {/* One column on a phone (order), a right-hand column on wide screens. */}
      <div className="contents lg:col-start-2 lg:row-start-1 lg:flex lg:flex-col lg:gap-7">
        <div className="order-1"><PlayerCard user={user} loading={loading} me={me} players={season?.players} /></div>
        <div className="order-3"><SeasonBoard season={season} rows={BOARD_ROWS} more /></div>
      </div>

      <section aria-label="Game day" className="order-2 flex flex-col gap-7 lg:col-start-1 lg:row-start-1">
        <div>
        {days === null ? <div className={`${css.hero} h-[300px] animate-pulse motion-reduce:animate-none`} aria-busy="true" />
          : main ? <DayHero day={main} signedIn={!!user} />
            : <NoDayHero show={nextShow} failed={failed} />}
        {more.length > 0 && (
          <ul className="mt-3 flex flex-col gap-2" aria-label="Other game days">
            {more.map((d) => <li key={`${d.event_id}-${d.game_date}`}><MiniDay day={d} /></li>)}
          </ul>
        )}
        </div>
        {user && main && <Pix6Alerts variant="prompt" />}
      </section>

      <div className="order-4 lg:col-span-2 lg:row-start-2"><HowToPlay /></div>
    </div>
  );
}

const WELCOME = [
  ['5', 'Pick five horses', 'In each of six featured classes on a show day.'],
  ['2×', 'Crown a White Knight', 'One of your five scores double.'],
  ['★', 'Climb the board', 'Beat your friends on the day and across the season.'],
];

function Welcome() {
  return (
    <div className="mx-auto flex min-h-[calc(100dvh-var(--app-bar)-env(safe-area-inset-top,0px)-48px)] w-full max-w-[480px] flex-col">
      <div className={`${css.rise} pt-6`}>
        <p className="font-display text-[34px] font-bold leading-[1.1] tracking-tight text-white">Pick the horses.<br />Beat your friends.</p>
        <p className="mt-2 text-[15px] text-muted">Free fantasy show jumping, played on New Zealand show days.</p>
      </div>
      <ul className="mt-8 flex flex-col gap-3">
        {WELCOME.map(([big, title, text]) => (
          <li key={title} className={`${css.tile} flex items-center gap-4 p-4`}>
            <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gold/15 font-display text-[18px] font-bold text-gold">{big}</span>
            <span className="min-w-0">
              <span className="block text-[15px] font-semibold text-white">{title}</span>
              <span className="block text-[13px] text-muted">{text}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-auto flex flex-col gap-3 pt-8">
        <Link href="/register?next=/picks/app" className={`${css.play} flex h-14 items-center justify-center rounded-2xl text-[16px] font-bold no-underline`}>Create free account</Link>
        <Link href="/login?next=/picks/app" className={`${css.soft} flex h-14 items-center justify-center rounded-2xl text-[16px] font-semibold no-underline`}>Log in</Link>
        <Link href="/picks/demo" className="py-2 text-center text-[14px] font-semibold text-muted no-underline">Try the demo first</Link>
      </div>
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
        <Link href="/login?next=/picks/app" className={`${css.press} inline-flex h-10 shrink-0 items-center rounded-full bg-white px-4 text-[14px] font-semibold text-black no-underline`}>Log in</Link>
      </div>
    );
  }
  return (
    <div className={`${css.rise} flex items-end justify-between gap-4 pt-1`}>
      <div className="min-w-0">
        <p className="truncate font-display text-[26px] font-bold leading-tight tracking-tight text-white">Hi, {String(user.name || '').split(' ')[0] || 'player'}</p>
        <p className="text-[14px] text-muted">{me ? `${me.total} pts · season place ${rankText(me)}${players ? ` of ${players}` : ''}` : 'Pick a team to get on the board'}</p>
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
          <span className="inline-flex items-center gap-1.5 rounded-full bg-blood/15 px-2.5 py-1 text-[12px] font-semibold text-[#ff6b81]">
            <span aria-hidden="true" className={`${css.livedot} h-1.5 w-1.5 rounded-full bg-[#ff6b81]`} />Live
          </span>
        ) : (
          <span className="rounded-full bg-white/10 px-2.5 py-1 text-[12px] font-semibold text-white/80">{phase === 'soon' ? 'Next game day' : 'Closed'}</span>
        )}
        <span className="text-[13px] text-muted">{fmtDay(day.game_date)}</span>
      </div>
      <h2 className="mt-4 font-display text-[26px] font-bold leading-[1.1] tracking-tight text-white [overflow-wrap:anywhere]">{day.event_name}</h2>
      {day.venue && <p className="mt-1 text-[14px] text-white/60">{day.venue}</p>}

      <div className="mt-5 flex items-end justify-between gap-4">
        <div>
          <p className="text-[13px] text-muted">{phase === 'soon' ? 'First class locks in' : phase === 'live' ? 'Classes still open' : 'Picks'}</p>
          <p className="mt-1 font-display text-[34px] font-bold leading-none tabular-nums text-white" aria-live="off">
            {phase === 'soon' ? countdownText(msLeft) : phase === 'live' ? `${day.open_classes} of ${CLASSES}` : 'Locked'}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[13px] text-muted">Your teams</p>
          <p className="mt-1 font-display text-[22px] font-bold leading-none tabular-nums text-white">{done}/{CLASSES}</p>
        </div>
      </div>
      <ol className="mt-3 grid grid-cols-6 gap-1.5" aria-label={`${done} of ${CLASSES} teams picked`}>
        {Array.from({ length: CLASSES }, (_, i) => (
          <li key={i} className={`h-2 rounded-full ${i < done ? 'bg-gold' : 'bg-white/10'}`} />
        ))}
      </ol>

      <Link href={dayHref(day)} className={`${css.play} mt-6 flex h-14 w-full items-center justify-center gap-2 rounded-2xl text-[17px] font-bold no-underline`}>
        {cta}
        <svg aria-hidden="true" viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M7.5 4.5 13 10l-5.5 5.5" /></svg>
      </Link>
      {!done && <Link href="/picks/demo" className="mt-3 block text-center text-[14px] font-semibold text-muted no-underline">New to PIX6? Try the demo day</Link>}
    </div>
  );
}

function MiniDay({ day }) {
  return (
    <Link href={dayHref(day)} className={`${css.tile} ${css.press} flex min-h-[64px] items-center gap-3 px-4 py-3 no-underline`}>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold text-white">{day.event_name}</span>
        <span className="block text-[13px] text-muted">{fmtDay(day.game_date)}</span>
      </span>
      <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.08em] ${day.open_classes ? 'bg-gold/15 text-gold' : 'bg-white/10 text-muted'}`}>{day.open_classes ? `${day.open_classes} open` : 'Results'}</span>
      <span aria-hidden="true" className="text-faint">›</span>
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
      <Link href="/picks/demo" className={`${css.play} mt-6 flex h-14 w-full items-center justify-center rounded-2xl text-[17px] font-bold no-underline`}>Play the demo</Link>
      {show && <Link href={hrefFor(`/enter/${show.id}`)} className="mt-3 block text-center text-[14px] font-semibold text-white/70 no-underline">See the show</Link>}
    </div>
  );
}

function HowToPlay() {
  return (
    <section aria-labelledby="how-h">
      <h2 id="how-h" className="mb-3 font-display text-[20px] font-bold tracking-tight text-white">How to play</h2>
      <ol className={`${css.snap} -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 lg:mx-0 lg:grid lg:grid-cols-4 lg:overflow-visible lg:px-0`}>
        {STEPS.map(([big, title, body], i) => (
          <li key={title} className={`${css.card} w-[72%] max-w-[240px] shrink-0 p-4 lg:w-auto lg:max-w-none`}>
            <div className="flex items-center justify-between">
              <span className="flex h-11 min-w-11 items-center justify-center rounded-xl bg-gold/10 px-2 font-display text-[20px] font-bold text-gold ring-1 ring-gold/30">{big}</span>
              <span className="text-[12px] font-semibold tabular-nums text-faint lg:hidden">{i + 1}/{STEPS.length}</span>
            </div>
            <p className="mt-3 text-[16px] font-semibold text-white">{title}</p>
            <p className="mt-1 text-[14px] leading-snug text-muted">{body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
