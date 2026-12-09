'use client';
// Sell with EQ365: what can be listed and a request to the EQ365 team, who
// put the listing up (the catalogue is admin-run). Stored as an enquiry of
// kind "seller".
import AdminIcon from '../AdminIcon';
import ContactForm from './ContactForm';
import { shopPost } from './shopApi';

const WHAT = [
  ['horse', 'Horses', 'For sale or lease, syndicate shares and embryos on EQX. Buyers message you through us, nothing is paid online.'],
  ['tag', 'Gear', 'New and second-hand saddles, rugs, boots and rider wear on EQMarket, sold by card with NZ delivery.'],
  ['sparkle', 'Sponsor deals', 'Businesses that back the sport can offer a deal to EQIndex and EQEvents riders.'],
];
const SELLING = { key: 'selling', label: 'What do you want to sell?', options: [['horse', 'A horse'], ['gear', 'Gear'], ['sponsor-deal', 'A sponsor deal'], ['other', 'Something else']] };

export default function SellPage() {
  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div>
        <p className="mb-3 text-[13px] font-medium text-gold">Sell with EQ365</p>
        <h1 className="font-display text-[34px] font-semibold leading-[1.05] [letter-spacing:-0.04em] text-white md:text-[46px]">Reach the riders who follow every show.</h1>
        <p className="mt-4 max-w-[52ch] text-[16px] leading-relaxed text-muted">
          Tell us what you have. The EQ365 team checks it, writes the listing with you and puts it live.
        </p>
        <ul className="mt-8 flex flex-col gap-3">
          {WHAT.map(([icon, title, line]) => (
            <li key={title} className="flex gap-4 border border-line bg-card p-4">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center border border-line bg-ink text-gold"><AdminIcon name={icon} className="h-5 w-5" /></span>
              <span><span className="block text-[15px] font-semibold text-white">{title}</span><span className="mt-0.5 block text-[14px] text-muted">{line}</span></span>
            </li>
          ))}
        </ul>
      </div>
      <section aria-label="Send a seller request" className="self-start rounded-2xl border border-line bg-card p-5 md:p-6">
        <ContactForm heading="Send us the details" extra={[SELLING]} messageLabel="Tell us about it"
          placeholder="What it is, its condition or level, your price and where it is" submitLabel="Send request"
          send={(f) => shopPost('/enquiries', { ...f, kind: 'seller' })}
          sent={(f) => `The EQ365 team will reply to ${f.email}.`} />
      </section>
    </div>
  );
}
