'use client';
// Sell with EQ365: what can be listed and a request to the EQ365 team, who
// put the listing up (the catalogue is admin-run). Stored as an enquiry of
// kind "seller".
import AdminIcon from '../AdminIcon';
import ContactForm from './ContactForm';
import { shopPost } from './shopApi';
import css from './shop.module.css';

const WHAT = [
  ['horse', 'Horses', 'For sale or lease, syndicate shares and embryos on EQX. Buyers message you through us, nothing is paid online.'],
  ['tag', 'Gear', 'New and second-hand saddles, rugs, boots and rider wear on EQMarket, sold by card with NZ delivery.'],
  ['sparkle', 'Sponsor deals', 'Businesses that back the sport can offer a deal to EQIndex and EQEvents riders.'],
];
const SELLING = { key: 'selling', label: 'What do you want to sell?', options: [['horse', 'A horse'], ['gear', 'Gear'], ['sponsor-deal', 'A sponsor deal'], ['other', 'Something else']] };

export default function SellPage() {
  return (
    <div className="grid grid-cols-1 gap-12 pt-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div>
        <header className={css.hero}>
          <p className={css.eyebrow}>Sell with EQ365</p>
          <h1 className={css.h1}>Reach the riders who follow <em>every show</em>.</h1>
          <p className={css.sub}>Tell us what you have. The EQ365 team checks it, writes the listing with you and puts it live.</p>
        </header>
        <ol className="mt-10 border-t border-white/10">
          {WHAT.map(([icon, title, line], i) => (
            <li key={title} className="grid grid-cols-[44px_minmax(0,1fr)] gap-4 border-b border-white/10 py-6">
              <span className="pt-0.5 text-[13px] font-extrabold tabular-nums text-[#ffc400]">{String(i + 1).padStart(2, '0')}</span>
              <span className="grid gap-1.5">
                <span className="flex items-center gap-2 text-[17px] font-bold tracking-[-0.01em] text-white"><AdminIcon name={icon} className="h-4 w-4 text-[#999]" />{title}</span>
                <span className="text-[14px] leading-relaxed text-[#aaa]">{line}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
      <section aria-labelledby="sell-form" className={`${css.panel} self-start md:p-8`}>
        <div className="mb-6 grid gap-2">
          <p className={css.eyebrow}>Seller request</p>
          <h2 id="sell-form" className={css.h2}>Send us the details</h2>
        </div>
        <ContactForm extra={[SELLING]} messageLabel="Tell us about it"
          placeholder="What it is, its condition or level, your price and where it is" submitLabel="Send request"
          send={(f) => shopPost('/enquiries', { ...f, kind: 'seller' })}
          sent={(f) => `The EQ365 team will reply to ${f.email}.`} />
      </section>
    </div>
  );
}
