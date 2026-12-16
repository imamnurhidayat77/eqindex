// Frame for the log in / create account / reset pages: a quiet side panel
// that says what the account is for, and the form. Square, hairlines,
// no gold here (gold stays on the form's primary button).
import { EQ365, EQX, PIX6, SITE_NAME, currentProduct } from '../lib/products';
import ui from './Pix6Ui.module.css';
import pix from './Pix6Auth.module.css';
import Pix6FormGuard from './Pix6FormGuard';

// Each site says what its own account is for (EQ365 is a shop, not shows).
const SHOWS = {
  headline: 'New Zealand show jumping, from entry to result.',
  points: [
    ['Enter shows', 'Pick classes, pay online and keep your riders and horses for next time.'],
    ['My entries', 'Every entry, payment and start time in one list.'],
    ['Follow the ring', 'Live scoring, results and series points as they land.'],
  ],
};
const SHOP = {
  headline: 'Second-hand tack from New Zealand riders.',
  points: [
    ['Sell your tack', 'Post what you no longer use, with photos. Free.'],
    ['Saved listings', 'Keep the tack you are watching in one place.'],
    ['Message sellers', 'Ask about any listing, the seller replies by email.'],
  ],
};
const HORSES = {
  headline: 'Horses for sale, lease and syndication, with their record.',
  points: [
    ['Every start on record', 'Each horse shows its EQIndex results, clears and wins.'],
    ['Message the owner', 'Ask about any horse, the owner replies by email.'],
    ['List your own horse', 'Claim it on its EQIndex profile, then mark it for sale or lease.'],
  ],
};
const GAME = {
  headline: 'Pick the horses. Beat your friends.',
  points: [
    ['Pick five', 'Five horses in each featured class, your White Knight scores double.'],
    ['Draw a Dark Horse', 'A sixth horse is drawn for you when the class starts.'],
    ['Free to play', 'No entry fee and no prizes, just the leaderboard.'],
  ],
};
const PRODUCT = currentProduct();
const COPY = { [EQ365]: SHOP, [EQX]: HORSES, [PIX6]: GAME }[PRODUCT] || SHOWS;

// PIX6 is a game app (Imam 2026-12-17): its auth pages look like the other
// app screens, a gold hero on top and the form in one column.
function Pix6Shell({ children }) {
  return (
    <div className="mx-auto flex w-full max-w-[480px] flex-col gap-5 pb-4">
      <div className={`${ui.hero} p-5`}>
        <p className="font-display text-[24px] font-bold leading-[1.15] tracking-tight text-white">{GAME.headline}</p>
        <ul className="mt-4 flex flex-wrap gap-2">
          {GAME.points.map(([title]) => (
            <li key={title} className="rounded-full bg-white/10 px-3 py-1 text-[12px] font-semibold text-white/85">{title}</li>
          ))}
        </ul>
      </div>
      <section className={`${ui.card} ${pix.form} px-5 py-6`}><Pix6FormGuard>{children}</Pix6FormGuard></section>
      <p className="text-center text-[12px] text-faint">One login for EQIndex, EQEvents, EQ365, EQX and PIX6.</p>
    </div>
  );
}

export default function AuthShell({ children }) {
  if (PRODUCT === PIX6) return <Pix6Shell>{children}</Pix6Shell>;
  return (
    <div className="mx-auto grid w-full max-w-[1040px] border border-line bg-card md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:min-h-[600px]">
      <aside className="hidden flex-col border-r border-line bg-ink p-10 md:flex">
        <div>
          <p className="eyebrow">{SITE_NAME} account</p>
          <p className="mt-4 font-display text-[28px] font-semibold leading-[1.15] text-white [letter-spacing:-0.035em]">
            {COPY.headline}
          </p>
        </div>
        <ul className="mt-10 divide-y divide-line border-y border-line">
          {COPY.points.map(([title, text]) => (
            <li key={title} className="py-4">
              <p className="text-[14px] font-semibold text-white">{title}</p>
              <p className="mt-1 text-[13px] leading-relaxed text-muted">{text}</p>
            </li>
          ))}
        </ul>
        <p className="mt-auto pt-10 text-[12px] text-faint">One login for EQIndex, EQEvents, EQ365, EQX and PIX6.</p>
      </aside>
      <section className="flex flex-col justify-center px-5 py-8 sm:px-10 sm:py-12">
        <div className="mx-auto w-full max-w-[400px]">{children}</div>
      </section>
    </div>
  );
}

// Shared bits so the three auth pages read the same.
export const FIELD = 'flex flex-col gap-1.5 text-[13px] font-medium text-body';
export const INPUT_H = 'h-11 w-full text-[15px]';
export const SUBMIT = 'inline-flex h-11 w-full items-center justify-center gap-2 text-[14px]';
export const ERROR_BOX = 'border border-blood/40 bg-redbg/40 px-3 py-2.5 text-[13px] text-blood';
