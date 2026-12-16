'use client';
// PIX6, was Picks (Charles 2026-12-10): the game days open now and coming up,
// the season leaderboard, last game day's winners, and how to play. Free, no
// prizes. When no game day is open it previews the next EQEvents show and
// points to the demo day (Imam 2026-12-11: the page looked empty).
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API } from '../../lib/api';
import { H1, BTN, BTN_PRIMARY, badge, BADGE } from '../../lib/tokens';
import { fmtDay, fmtRange } from '../../lib/dates';
import { hrefFor } from '../../lib/products';
import { rankText } from '../../lib/pick-six.mjs';
import { useAuth } from '../../components/auth';
import Pix6Alerts from '../../components/Pix6Alerts';

const RULES = [
  ['Pick five', 'Each featured class, choose five horses. No more than two ridden by the same rider.'],
  ['Name your White Knight', 'One of your five scores double points.'],
  ['Draw your Dark Horse', 'When the class starts, PIX6 draws a sixth horse for you at random.'],
  ['Score', '10, 8, 6, 4, 2 and 1 points for 1st to 6th in the official results. Highest total across six classes wins the day.'],
];
const PANEL = 'rounded-2xl border border-line bg-card';
const H2_CLASS = 'font-display text-[22px] font-semibold tracking-tight text-white';
const SEASON_ROWS = 10;
const PLACE_TONE = { 1: 'text-gold', 2: 'text-white', 3: 'text-white' };

const getJson = (path) => fetch(`${API}${path}`, { credentials: 'include', cache: 'no-store' })
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
  .then((j) => j.data);
const nzToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland' }).format(new Date());
const dayHref = (d) => `/picks/${d.event_id}/${d.game_date}`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export default function PickSixHome() {
  const { user } = useAuth();
  const [days, setDays] = useState(null);
  const [err, setErr] = useState(false);
  const [season, setSeason] = useState(null);
  const [nextShow, setNextShow] = useState(undefined);
  useEffect(() => {
    getJson('/pick-six').then((d) => setDays(d || [])).catch(() => { setErr(true); setDays([]); });
    getJson('/pick-six/season').then(setSeason).catch(() => setSeason({ days: [], leaderboard: [], failed: true }));
  }, [user?.id]);
  // Only needed when no game day is open: the next EQEvents show still to come.
  useEffect(() => {
    if (days?.length !== 0) return;
    const today = nzToday();
    getJson('/entries/events')
      .then((shows) => setNextShow((shows || []).filter((s) => (s.date_end || s.date_start) >= today)
        .sort((a, b) => String(a.date_start).localeCompare(String(b.date_start)))[0] || null))
      .catch(() => setNextShow(null));
  }, [days]);

  const lastFinal = season?.days.find((d) => d.final && d.podium.length);

  return (
    <main className="max-w-shell mx-auto flex flex-col gap-10 px-4 md:px-7 py-8">
      <div>
        <p className="eyebrow">Free to play</p>
        <h1 className={`${H1} mt-3`}>PIX6</h1>
        <p className="max-w-[60ch] text-[15px] text-muted">Pick five horses. Name your White Knight. Draw your Dark Horse.</p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link href="/picks/demo" className={`${BTN_PRIMARY} inline-flex h-11 items-center px-5 text-[14px] no-underline hover:text-black`}>Try the demo day</Link>
          <a href="#how-h" className={`${BTN} inline-flex h-11 items-center px-5 text-[14px] no-underline`}>How to play</a>
          <Pix6Alerts />
        </div>
      </div>

      <section aria-labelledby="days-h">
        <h2 id="days-h" className={`mb-3 ${H2_CLASS}`}>Game days</h2>
        {days === null && <p className="text-[14px] text-muted" aria-busy="true">Loading…</p>}
        {err && <p role="alert" className="mb-3 text-[13px] text-blood">Game days could not be loaded. Refresh to try again.</p>}
        {days?.length === 0 && <NextGameDay show={nextShow} />}
        {days?.length > 0 && (
          <ul className={`divide-y divide-rowline ${PANEL}`}>
            {days.map((d) => (
              <li key={`${d.event_id}-${d.game_date}`}>
                <Link href={dayHref(d)}
                  className="group flex items-center gap-4 px-4 py-4 no-underline text-body transition-colors duration-150 hover:bg-card2">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold text-white [overflow-wrap:anywhere]">{d.event_name}</span>
                    <span className="block text-[13px] text-muted">{[fmtDay(d.game_date), d.venue, d.first_start ? `first class ${d.first_start}` : null].filter(Boolean).join(' · ')}</span>
                    {user && <span className="block text-[13px] text-muted">{d.my_entries} of 6 classes entered</span>}
                  </span>
                  <span className={badge(d.open_classes ? BADGE.gold : BADGE.gray)}>{d.open_classes ? `${d.open_classes} open` : 'Closed'}</span>
                  <span aria-hidden="true" className="text-muted transition-transform duration-150 group-hover:translate-x-0.5">→</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className={`grid gap-10 ${season?.days.length ? 'lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]' : ''}`}>
        <SeasonBoard season={season} />
        {season?.days.length > 0 && (
          <div className="flex flex-col gap-10">
            {lastFinal && <LastResults day={lastFinal} />}
            <SeasonDays days={season.days} />
          </div>
        )}
      </div>

      <section aria-labelledby="how-h" className="scroll-mt-24">
        <h2 id="how-h" className={`mb-3 ${H2_CLASS}`}>How to play</h2>
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {RULES.map(([t, body], i) => (
            <li key={t} className={`${PANEL} p-5`}>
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

// No game day open: what is coming on EQEvents, and the demo meanwhile.
function NextGameDay({ show }) {
  if (show === undefined) return <div className={`h-[148px] animate-pulse motion-reduce:animate-none ${PANEL}`} aria-busy="true" />;
  return (
    <div className={`${PANEL} flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:gap-6 sm:p-6`}>
      <div className="min-w-0 flex-1">
        <p className="eyebrow">{show ? 'Next game day' : 'No game day open'}</p>
        {show ? (
          <>
            <p className="mt-2 font-display text-[20px] font-semibold text-white [overflow-wrap:anywhere]">{show.name}</p>
            <p className="text-[14px] text-muted">{[fmtRange(show.date_start, show.date_end), show.venue].filter(Boolean).join(' · ')}</p>
            <p className="mt-2 max-w-[60ch] text-[13px] text-faint">PIX6 opens here when the organiser picks six featured classes, usually once the start lists are out.</p>
          </>
        ) : (
          <p className="mt-2 max-w-[60ch] text-[14px] text-muted">Organisers open a game day when the start lists are ready. Check back on show days, or warm up on the demo day.</p>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap gap-3">
        {show && <Link href={hrefFor(`/enter/${show.id}`)} className={`${BTN} inline-flex h-10 items-center px-4 text-[13px] no-underline`}>See the show</Link>}
        <Link href="/picks/demo" className={`${BTN_PRIMARY} inline-flex h-10 items-center px-4 text-[13px] no-underline hover:text-black`}>Play the demo</Link>
      </div>
    </div>
  );
}

function LastResults({ day }) {
  return (
    <section aria-labelledby="last-h">
      <h2 id="last-h" className={`mb-3 ${H2_CLASS}`}>Last game day</h2>
      <div className={PANEL}>
        <div className="border-b border-line px-5 py-4">
          <p className="text-[15px] font-semibold text-white [overflow-wrap:anywhere]">{day.event_name}</p>
          <p className="text-[13px] text-muted">{[fmtDay(day.game_date), day.venue, plural(day.players, 'player')].filter(Boolean).join(' · ')}</p>
        </div>
        <ol className="divide-y divide-rowline">
          {day.podium.map((r, i) => (
            <li key={`${r.name}-${i}`} className="flex items-center gap-3 px-5 py-3">
              <span className={`w-8 font-display text-[18px] font-semibold tabular-nums ${PLACE_TONE[r.rank] || 'text-white'}`}>{rankText(r)}</span>
              <span className="min-w-0 flex-1 text-[15px] text-white [overflow-wrap:anywhere]">{r.name}{r.rank === 1 ? <span className="ml-2 text-[12px] text-gold">Winner</span> : null}</span>
              <span className="font-display text-[17px] font-semibold tabular-nums text-white">{r.total}</span>
            </li>
          ))}
        </ol>
        <Link href={dayHref(day)} className="block border-t border-line px-5 py-3 text-[13px] text-body no-underline hover:bg-card2 hover:text-white">Full leaderboard →</Link>
      </div>
    </section>
  );
}

function SeasonBoard({ season }) {
  const [all, setAll] = useState(false);
  const rows = season?.leaderboard || [];
  const shown = all ? rows : rows.filter((r, i) => i < SEASON_ROWS || r.me);
  return (
    <section aria-labelledby="season-h">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="season-h" className={H2_CLASS}>Season leaderboard</h2>
        {season?.season && <span className="text-[13px] text-muted">{season.season.replace('-', '–')} season · every game day counts</span>}
      </div>
      {season === null ? <div className={`h-[220px] animate-pulse motion-reduce:animate-none ${PANEL}`} aria-busy="true" /> : season.failed ? (
        <p role="alert" className="text-[13px] text-blood">The leaderboard could not be loaded. Refresh to try again.</p>
      ) : !rows.length ? (
        <div className={`${PANEL} px-6 py-10 text-center`}>
          <p className="font-display text-[18px] font-semibold text-white">No points on the board yet</p>
          <p className="mx-auto mt-2 max-w-[48ch] text-[14px] text-muted">The season leaderboard starts with the first game day, and each game day gets its own board too. Every point you score adds to your season total.</p>
        </div>
      ) : (
        <div className={PANEL}>
          <div className="flex items-center gap-3 border-b border-line px-4 py-2.5 text-[12px] text-muted">
            <span className="w-10">Place</span><span className="flex-1">Player</span>
            <span className="hidden w-16 text-right sm:inline">Days</span>
            <span className="hidden w-16 text-right sm:inline">Day wins</span>
            <span className="w-14 text-right">Points</span>
          </div>
          <ol className="divide-y divide-rowline">
            {shown.map((r, i) => (
              <li key={`${r.name}-${i}`} className={`flex items-center gap-3 px-4 py-3 ${r.me ? 'bg-goldbg/30' : ''}`}>
                <span className={`w-10 font-display text-[17px] font-semibold tabular-nums ${PLACE_TONE[r.rank] || 'text-white'}`}>{rankText(r)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] text-white [overflow-wrap:anywhere]">{r.name}{r.me ? ' (you)' : ''}</span>
                  <span className="block text-[12px] text-muted sm:hidden">{plural(r.days, 'day')} · {plural(r.day_wins, 'win')}</span>
                </span>
                <span className="hidden w-16 text-right text-[14px] tabular-nums text-body sm:inline">{r.days}</span>
                <span className="hidden w-16 text-right text-[14px] tabular-nums text-body sm:inline">{r.day_wins}</span>
                <span className="w-14 text-right font-display text-[18px] font-semibold tabular-nums text-white">{r.total}</span>
              </li>
            ))}
          </ol>
          {rows.length > SEASON_ROWS && (
            <button type="button" onClick={() => setAll(!all)} aria-expanded={all}
              className="block w-full cursor-pointer border-t border-line px-4 py-3 text-left text-[13px] text-body hover:bg-card2 hover:text-white">
              {all ? 'Show top 10' : `Show all ${rows.length}`}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

// Every game day this season, newest first, each linking to its own leaderboard.
function SeasonDays({ days }) {
  return (
    <section aria-labelledby="season-days-h">
      <h2 id="season-days-h" className={`mb-3 ${H2_CLASS}`}>Game day leaderboards</h2>
      <ul className={`divide-y divide-rowline ${PANEL}`}>
          {days.map((d) => (
            <li key={`${d.event_id}-${d.game_date}`}>
              <Link href={dayHref(d)} className="group flex items-center gap-3 px-4 py-3 no-underline text-body transition-colors duration-150 hover:bg-card2">
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-semibold text-white [overflow-wrap:anywhere]">{d.event_name}</span>
                  <span className="block text-[13px] text-muted">
                    {fmtDay(d.game_date)} · {d.podium[0] ? `${d.final ? 'Won by' : 'Leading'}: ${d.podium[0].name}, ${d.podium[0].total} pts` : plural(d.players, 'player')}
                  </span>
                </span>
                {!d.final && <span className={badge(BADGE.gold)}>In play</span>}
                <span aria-hidden="true" className="text-muted transition-transform duration-150 group-hover:translate-x-0.5">→</span>
              </Link>
            </li>
          ))}
      </ul>
    </section>
  );
}
