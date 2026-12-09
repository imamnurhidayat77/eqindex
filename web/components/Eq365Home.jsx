'use client';
// EQ365 landing (Charles 2026-12-09): the three marketplaces that are coming,
// and a form to register interest. Nothing is bought or listed here yet, so
// the page makes no claims about listings, prices or numbers of users.
import { useState } from 'react';
import { API } from '../lib/api';
import { BTN_PRIMARY, BTN, INP, badge, BADGE } from '../lib/tokens';
import Dropdown from './Dropdown';
import AdminIcon from './AdminIcon';

const H2C = 'font-display text-[22px] font-semibold tracking-tight text-white';

// key = what the API stores (api/src/lib/eq365Interest.js MARKETS).
const MARKETS = [
  { key: 'market', name: 'EQMarket', icon: 'tag', line: 'New and second-hand gear, and deals from the sponsors who back the sport.',
    points: ['Saddles, rugs, boots, tack and more, new or used', 'Sponsor deals and discount codes', 'Contact sponsors and suppliers directly'] },
  { key: 'supplements', name: 'EQSupplements', icon: 'sparkle', line: 'Supplements from trusted brands, with an expert to ask before you buy.',
    points: ['Feeds and supplements from NZ brands', 'Ask a qualified advisor about your horse', 'Clear labels, no miracle claims'] },
  { key: 'x', name: 'EQX', icon: 'horse', line: 'Horses for sale and lease, syndicate shares and embryos.',
    points: ['Horses for sale and lease', 'Syndication shares and embryo sales', 'Every horse shows its official EQIndex record'] },
];

const ROLES = [
  { value: 'buyer', label: 'Buying' },
  { value: 'seller', label: 'Selling' },
  { value: 'brand', label: 'Brand or sponsor' },
  { value: 'breeder', label: 'Breeder' },
  { value: 'advisor', label: 'Advisor (nutrition, vet)' },
];

const EMPTY_FORM = { name: '', email: '', markets: [], role: 'buyer', note: '' };

function MarketCard({ m }) {
  return (
    <li className="flex flex-col gap-4 rounded-2xl border border-line bg-card p-6">
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-ink text-gold">
          <AdminIcon name={m.icon} className="h-5 w-5" />
        </span>
        <span className={badge(BADGE.gold)}>Coming soon</span>
      </div>
      <div>
        <h3 className="font-display text-[22px] font-semibold tracking-tight">
          <span className="text-white">EQ</span><span className="text-gold">{m.name.slice(2)}</span>
        </h3>
        <p className="mt-1 text-[14px] text-muted">{m.line}</p>
      </div>
      <ul className="flex flex-col gap-2 border-t border-rowline pt-4 text-[14px] text-body">
        {m.points.map((p) => <li key={p} className="flex gap-2"><span aria-hidden="true" className="text-gold">·</span>{p}</li>)}
      </ul>
    </li>
  );
}

function InterestForm() {
  const [f, setF] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sent, setSent] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const toggle = (key) => { setErr(''); setF((cur) => ({
    ...cur, markets: cur.markets.includes(key) ? cur.markets.filter((k) => k !== key) : [...cur.markets, key],
  })); };

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    if (!f.markets.length) { setErr('Pick at least one marketplace.'); return; }
    setErr(''); setBusy(true);
    try {
      const res = await fetch(`${API}/eq365/interest`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(f),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(res.status === 429 ? 'Too many tries. Please wait a minute and try again.' : j.error || 'We could not save that. Please try again.');
      setSent(f.email.trim());
      setF(EMPTY_FORM);
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  }

  if (sent) {
    return (
      <div role="status" className="rounded-2xl border border-gold/30 bg-ink/70 p-6">
        <p className="text-[17px] font-semibold text-white">You are on the list.</p>
        <p className="mt-1 text-[14px] text-muted">We will email <b className="text-body [overflow-wrap:anywhere]">{sent}</b> when EQ365 opens.</p>
        <button type="button" className={`${BTN} mt-4`} onClick={() => setSent(null)}>Register someone else</button>
      </div>
    );
  }

  const label = 'flex flex-col gap-1.5 text-[13px] text-muted';
  return (
    <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <fieldset className="md:col-span-2">
        <legend className="mb-2 text-[13px] text-muted">Interested in</legend>
        <div className="flex flex-wrap gap-2">
          {MARKETS.map((m) => {
            const on = f.markets.includes(m.key);
            return (
              <button key={m.key} type="button" aria-pressed={on} onClick={() => toggle(m.key)}
                className={`inline-flex h-10 items-center gap-2 rounded-lg border px-4 text-[14px] font-semibold transition-[border-color,background-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] motion-reduce:active:scale-100 ${
                  on ? 'border-gold bg-goldbg text-gold' : 'border-line bg-ink text-muted hover:text-white'}`}>
                <span aria-hidden="true" className="w-3 text-center">{on ? '✓' : '+'}</span>{m.name}
              </button>
            );
          })}
        </div>
      </fieldset>
      <label className={label}>Name
        <input className={INP} required maxLength={100} autoComplete="name" value={f.name} onChange={set('name')} /></label>
      <label className={label}>Email
        <input className={INP} type="email" required maxLength={200} autoComplete="email" value={f.email} onChange={set('email')} /></label>
      <label className={`${label} md:col-span-2`}>I am mostly
        <Dropdown ariaLabel="I am mostly" value={f.role} options={ROLES} onSelect={(o) => setF({ ...f, role: o.value })} /></label>
      <label className={`${label} md:col-span-2`}><span>Anything you want to buy, sell or offer? <span className="text-faint">(optional)</span></span>
        <textarea className={INP} rows={3} maxLength={1000} value={f.note} onChange={set('note')}
          placeholder="For example: selling a 17&quot; jumping saddle, or looking for a 1.20m horse to lease" /></label>
      <div className="flex flex-wrap items-center gap-3 md:col-span-2">
        <button type="submit" className={`${BTN_PRIMARY} h-11 px-6 text-[14px]`} disabled={busy}>{busy ? 'Saving…' : 'Register interest'}</button>
        <span className="text-[12px] text-faint">We only use your email to tell you when EQ365 opens.</span>
      </div>
      {err && <p role="alert" className="text-sm text-blood md:col-span-2">{err}</p>}
    </form>
  );
}

export default function Eq365Home() {
  return (
    <div className="flex flex-col gap-12">
      <section className="relative overflow-hidden rounded-2xl border border-line bg-card px-6 py-10 md:px-12 md:py-14"
        style={{ backgroundImage: 'radial-gradient(70% 90% at 90% 0%, rgba(216,181,94,0.13), transparent 70%)' }}>
        <p className="mb-4 text-[13px] font-medium text-gold">Coming soon to New Zealand</p>
        <h1 className="font-display text-[44px] font-semibold leading-[1.02] [letter-spacing:-0.045em] text-white md:text-[64px]">
          <span>EQ</span><span className="text-gold">365</span>
        </h1>
        <p className="mt-4 max-w-[30ch] font-display text-[24px] font-semibold leading-tight tracking-tight text-white md:text-[30px]">Everything for the horse, all year.</p>
        <p className="mt-4 max-w-[52ch] text-[17px] leading-relaxed text-muted">Gear, supplements and horses in one marketplace, from the people behind EQIndex, EQEvents and EQMedia.</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <a href="#interest" className={`${BTN_PRIMARY} inline-flex h-12 items-center px-6 text-[14px] no-underline hover:text-black`}>Register interest</a>
        </div>
      </section>

      <section aria-labelledby="markets">
        <h2 id="markets" className={`${H2C} mb-4`}>Three marketplaces</h2>
        <ul className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          {MARKETS.map((m) => <MarketCard key={m.key} m={m} />)}
        </ul>
      </section>

      <section id="interest" aria-labelledby="interest-title" className="scroll-mt-24 rounded-2xl border border-line bg-card p-6 md:p-8">
        <h2 id="interest-title" className={H2C}>Be first in</h2>
        <p className="mb-6 mt-1 max-w-[60ch] text-[14px] text-muted">Tell us what you want to buy, sell or offer. We will be in touch before EQ365 opens.</p>
        <InterestForm />
      </section>
    </div>
  );
}
