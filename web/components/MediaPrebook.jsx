// Entry order page: pre-book EQMedia coverage for each rider + horse pair of
// a paid entry. EQMedia is paid separately from the entry, so each pair links
// to EQMedia's own pre-book page with the entry filled in (lib/media-prebook.mjs).
import { H2, CARD } from '../lib/tokens';
import { BOSSMEDIA_URL, MEDIA_NAME } from '../lib/bossmedia';
import { bookedFor, prebookPairs, prebookUrl } from '../lib/media-prebook.mjs';

const STATUS = { pending: 'Booked', in_production: 'Being edited', ready: 'Ready', delivered: 'Delivered' };
const LINK = 'inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-md bg-gold px-4 text-[13px] font-semibold text-black no-underline transition-[filter,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:brightness-110 active:scale-[0.97] motion-reduce:active:scale-100';

export default function MediaPrebook({ o }) {
  const bookings = o.media?.bookings || [];
  const open = o.media?.prebook_open;
  return (
    <section className={CARD} aria-labelledby="media-title">
      <h2 id="media-title" className={H2}>{MEDIA_NAME} photos and video</h2>
      <p className="text-[14px] text-muted">
        {open ? `Have your rounds filmed at this show. Booking opens on ${MEDIA_NAME} with your rider, horse and classes filled in.` : `Your ${MEDIA_NAME} bookings for this show.`}
      </p>
      <ul className="mt-3 divide-y divide-rowline">
        {prebookPairs(o).map((pair) => {
          const booked = bookedFor(bookings, pair);
          return (
            <li key={pair.key} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <span className="min-w-0 [overflow-wrap:anywhere]">{pair.rider_name} <span className="text-muted">on</span> {pair.horse_name}</span>
                {open && <a className={LINK} href={prebookUrl(BOSSMEDIA_URL, o, pair)}>{booked.length ? 'Book another' : `Book on ${MEDIA_NAME}`}<span aria-hidden="true" className="ml-1">↗</span></a>}
              </div>
              {booked.map((b, i) => (
                <p key={i} className="mt-2 flex items-center justify-between gap-3 rounded-lg border border-moss/40 bg-greenbg px-3 py-2 text-[14px]">
                  <span className="min-w-0 [overflow-wrap:anywhere]">{b.product_name}</span>
                  <span className="shrink-0 whitespace-nowrap text-[13px] font-medium text-moss">{STATUS[b.status] || 'Booked'}</span>
                </p>
              ))}
            </li>
          );
        })}
      </ul>
      {open && <p className="mt-2 text-[13px] text-muted">Paid to {MEDIA_NAME} on its own, separate from your entry. Bookings show here once paid.</p>}
    </section>
  );
}
