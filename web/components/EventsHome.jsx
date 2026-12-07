'use client';
// EQEvents home (Imam 2026-12-08): what a rider, a spectator and an organiser
// need on one page, using only data that exists. No invented stats, quotes or
// logos. Sections: hero with the next show, live strip, more shows taking entries,
// how it works, organisers, FAQ.
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { BTN_PRIMARY, BTN, badge, BADGE } from '../lib/tokens';
import { fmtRange } from '../lib/dates';
import { mergeShows, opensLater } from '../lib/live.mjs';
import { tidyName } from '../lib/event-highlights.mjs';
import { hrefFor } from '../lib/products';
import { EntryLine, ShowCards, getData } from './UpcomingShows';
import DateTile from './DateTile';

const H2C = 'font-display text-[22px] font-semibold tracking-tight text-white';

const STEPS = [
  ['Pick a show', 'See which shows are taking entries and what classes they run.'],
  ['Choose classes and pay', 'Pay by card. No account needed, sign in only to keep your riders and horses for next time.'],
  ['Check your start times', 'The schedule is on the show page, and organisers can email start times to everyone entered.'],
  ['Follow live', 'Watch scores come in ring-side and star the riders and horses you want to follow.'],
];

const ORGANISER_POINTS = [
  'Take entries online with a closing date, late fees and extras such as stabling',
  'Build the programme and start lists, with rider clash checks',
  'Score ring-side on a phone or tablet, even with patchy signal',
  'Publish live results and a scoreboard, and email start times',
  'Print start lists, score sheets and results',
  'See income, GST and prize money in one place',
];

const FAQ = [
  ['Do I need an account to enter?', 'No. You can enter as a guest and keep your order link. Sign in to save your riders and horses for next time.'],
  ['Can I withdraw or change my horse?', 'Yes, from your order page, for any class that has not started. Any refund follows the show\'s own policy, shown before you confirm.'],
  ['What does it cost?', 'Each organiser sets the fees. You see the price of every class before you pay.'],
  ['When do I get my start times?', 'Once the organiser publishes the schedule it shows on the show page. Organisers can also email start times to everyone entered.'],
  ['Where do results and rankings go?', 'Live scores show on the Live page while a class runs. Signed-off results and season rankings are on EQIndex.'],
];

function Hero({ show }) {
  return (
    <section className="relative overflow-hidden rounded-2xl border border-line bg-card px-6 py-10 md:px-12 md:py-14"
      style={{ backgroundImage: 'radial-gradient(70% 90% at 90% 0%, rgba(216,181,94,0.13), transparent 70%)' }}>
      <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <div>
          <p className="mb-4 text-[13px] font-medium text-gold">New Zealand show jumping</p>
          <h1 className="font-display text-[44px] font-semibold leading-[1.02] [letter-spacing:-0.045em] text-white md:text-[64px]">
            Enter the show.<br />Follow every round.
          </h1>
          <p className="mt-5 max-w-[46ch] text-[17px] leading-relaxed text-muted">Online entries, start times and live scores in one place.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href={hrefFor('/enter')} className={`${BTN_PRIMARY} inline-flex h-12 items-center px-6 text-[14px] no-underline hover:text-black`}>Enter a show</Link>
            <Link href="/live" className={`${BTN} inline-flex h-12 items-center px-6 no-underline`}>Follow live</Link>
          </div>
        </div>
        {show && (
          <div className="flex flex-col gap-5 rounded-2xl border border-gold/30 bg-ink/70 p-6">
            <span className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-gold">{show.live ? 'On now' : 'Next show'}</span>
              {show.live ? <span className={badge(BADGE.green)}>Live now</span> : show.entry && !opensLater(show) ? <span className={badge(BADGE.gold)}>Entries open</span> : null}
            </span>
            <div className="flex gap-4">
              <DateTile start={show.date_start} accent />
              <div className="min-w-0">
                <span className="block text-[20px] font-semibold leading-snug text-white [overflow-wrap:anywhere]">{tidyName(show.name)}</span>
                <span className="block text-[14px] text-muted">{fmtRange(show.date_start, show.date_end)}</span>
                {(show.venue || show.region) && <span className="block text-[14px] text-muted">{[show.venue, show.region].filter(Boolean).join(' · ')}</span>}
                {show.entry?.open_classes > 0 && (
                  <span className="mt-1 block text-[14px] text-muted">
                    {show.entry.open_classes} classes · <Link href={hrefFor(`/enter/${show.id}/schedule`)} className="text-body underline decoration-line underline-offset-4 hover:decoration-muted">Schedule</Link>
                  </span>
                )}
              </div>
            </div>
            <div className="border-t border-rowline pt-4"><EntryLine s={show} /></div>
          </div>
        )}
      </div>
    </section>
  );
}

function LiveStrip({ live }) {
  return (
    <section aria-label="Live now" className="flex flex-col gap-3 rounded-2xl border border-line bg-card px-5 py-4">
      <div className="flex items-center justify-between gap-3">
        <span className={badge(BADGE.green)}><span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-current align-middle" aria-hidden="true" />Live now</span>
        <Link href="/live" className="text-[13px] text-muted no-underline hover:text-white">All live classes <span aria-hidden="true">→</span></Link>
      </div>
      <ul className="divide-y divide-rowline">
        {live.slice(0, 3).map((r) => (
          <li key={r.id}>
            <Link href={`/live/${r.id}`} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2 text-[14px] no-underline text-body hover:text-white">
              <span className="font-semibold [overflow-wrap:anywhere]">{r.name}</span>
              <span className="text-[13px] text-muted">{r.event_name}{r.ring ? ` · ${r.ring}` : ''}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function EventsHome() {
  const [data, setData] = useState(null);
  useEffect(() => {
    Promise.all([getData('/events?upcoming=1&limit=60'), getData('/entries/events'), getData('/live')])
      .then(([fixtures, entryShows, live]) => setData({ fixtures, entryShows, live }));
  }, []);

  const view = useMemo(() => {
    if (!data) return null;
    const liveNow = data.live.filter((c) => c.status === 'live');
    const cards = mergeShows(data.fixtures, data.entryShows, data.live, Infinity).filter((s) => s.entry || s.live).slice(0, 6);
    return { liveNow, cards };
  }, [data]);

  return (
    <div className="flex flex-col gap-12">
      <Hero show={view?.cards[0]} />

      {view?.liveNow.length > 0 && <LiveStrip live={view.liveNow} />}

      {view?.cards.length > 1 && <ShowCards shows={view.cards.slice(1)} headingClass={H2C} title="More shows taking entries" />}

      <section aria-labelledby="how">
        <h2 id="how" className={`${H2C} mb-4`}>How it works for riders</h2>
        <ol className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          {STEPS.map(([title, text], i) => (
            <li key={title} className="rounded-2xl border border-line bg-card p-5">
              <span className="text-[13px] text-gold">Step {i + 1}</span>
              <h3 className="mt-1 text-[16px] font-semibold text-white">{title}</h3>
              <p className="mt-1 text-[14px] text-muted">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="organisers" className="rounded-2xl border border-line bg-card p-6 md:p-8">
        <h2 id="organisers" className={H2C}>Running a show?</h2>
        <p className="mb-4 mt-1 max-w-[60ch] text-[14px] text-muted">Everything the show office does, from entries to the final results, in one place.</p>
        <ul className="mb-6 grid grid-cols-1 gap-x-8 gap-y-2 text-[14px] text-body md:grid-cols-2">
          {ORGANISER_POINTS.map((p) => <li key={p} className="flex gap-2"><span aria-hidden="true" className="text-gold">·</span>{p}</li>)}
        </ul>
        <Link href="/register/organizer" className={`${BTN_PRIMARY} inline-flex h-11 items-center no-underline hover:text-black`}>Ask for an organiser account</Link>
      </section>

      <section aria-labelledby="faq">
        <h2 id="faq" className={`${H2C} mb-4`}>Questions</h2>
        <div className="divide-y divide-rowline rounded-2xl border border-line bg-card">
          {FAQ.map(([q, a]) => (
            <details key={q} className="group px-5 py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-semibold text-white">
                {q}<span aria-hidden="true" className="text-muted transition-transform duration-150 group-open:rotate-45">+</span>
              </summary>
              <p className="mt-2 max-w-[70ch] text-[14px] text-muted">{a}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
