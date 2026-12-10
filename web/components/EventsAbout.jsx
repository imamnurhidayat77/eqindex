// EQEvents About (Charles 2026-12-10): how entering works, what organisers
// get and common questions. Moved here from the Shows page, which now only
// lists the shows to enter.
import Link from 'next/link';
import { BTN_PRIMARY, CARD, H1, H2, SUB } from '../lib/tokens';
import { hrefFor } from '../lib/products';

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

export default function EventsAbout() {
  return (
    <>
      <h1 className={H1}>About EQEvents</h1>
      <p className={SUB}>Online entries, start times and live scores for New Zealand show jumping.</p>

      <section className={CARD} aria-labelledby="how">
        <h2 id="how" className={H2}>How it works for riders</h2>
        <ol className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          {STEPS.map(([title, text], i) => (
            <li key={title} className="rounded-xl border border-rowline p-4">
              <span className="text-[13px] text-gold">Step {i + 1}</span>
              <h3 className="mt-1 text-[15px] font-semibold text-white">{title}</h3>
              <p className="mt-1 text-[14px] text-muted">{text}</p>
            </li>
          ))}
        </ol>
        <Link href={hrefFor('/')} className={`${BTN_PRIMARY} mt-4 inline-flex h-11 items-center no-underline hover:text-black`}>See shows to enter</Link>
      </section>

      <section className={CARD} aria-labelledby="organisers">
        <h2 id="organisers" className={H2}>Running a show?</h2>
        <p className="mb-3 max-w-[60ch] text-[14px] text-muted">Everything the show office does, from entries to the final results, in one place.</p>
        <ul className="mb-5 grid grid-cols-1 gap-x-8 gap-y-2 text-[14px] text-body md:grid-cols-2">
          {ORGANISER_POINTS.map((p) => <li key={p} className="flex gap-2"><span aria-hidden="true" className="text-gold">·</span>{p}</li>)}
        </ul>
        <Link href="/register/organizer" className={`${BTN_PRIMARY} inline-flex h-11 items-center no-underline hover:text-black`}>Ask for an organiser account</Link>
      </section>

      <section className={CARD} aria-labelledby="faq">
        <h2 id="faq" className={H2}>Questions</h2>
        <div className="divide-y divide-rowline">
          {FAQ.map(([q, a]) => (
            <details key={q} className="group py-3">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-semibold text-white">
                {q}<span aria-hidden="true" className="text-muted transition-transform duration-150 group-open:rotate-45 motion-reduce:transition-none">+</span>
              </summary>
              <p className="mt-2 max-w-[70ch] text-[14px] text-muted">{a}</p>
            </details>
          ))}
        </div>
      </section>
    </>
  );
}
