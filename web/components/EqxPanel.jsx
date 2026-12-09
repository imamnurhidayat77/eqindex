'use client';
// EQX on a horse's profile (Charles 2026-12-10): the horse's status (for
// sale, lease, syndication) with a message form for buyers, and for the
// member who listed it, change it, mark it sold or withdraw it. Any signed-in
// member can list a horse; an admin approves it first unless they are the
// horse's verified owner.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAuth } from './auth';
import { AREA, FIELD, FormField } from './AdminForm';
import { BTN, BTN_GHOST, BTN_PRIMARY } from '../lib/tokens';
import { EQX_STATUS, EQX_TYPES, eqxPrice } from '../lib/eqx.mjs';
import { toCents, toDollars } from '../lib/eq365.mjs';
import { eqxCall } from '../lib/eqx-api';
import { EqxIcon } from './EqxTag';
import EqxContact from './EqxContact';

function ListingForm({ horseId, mine, user, onSaved, onCancel }) {
  const [f, setF] = useState({
    listing_type: mine?.listing_type || 'sale', price: toDollars(mine?.price_cents), region: mine?.region || '',
    seller_name: mine?.seller_name || user?.name || '', description: mine?.description || '',
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const price = toCents(f.price);
    if (Number.isNaN(price)) { setErr('Price must be a number, like 25000'); return; }
    setBusy(true); setErr('');
    try {
      onSaved(await eqxCall(`/api/eqx/horses/${horseId}`, { method: 'POST', body: {
        listing_type: f.listing_type, price_cents: price, region: f.region, seller_name: f.seller_name, description: f.description,
      } }));
    } catch (e2) { setErr(e2.message); setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <fieldset className="sm:col-span-2">
        <legend className="mb-2 text-[13px] font-medium text-body">Status</legend>
        <div className="flex flex-wrap gap-2">
          {EQX_TYPES.map((t) => (
            <label key={t.key} className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm transition-colors duration-150 ${f.listing_type === t.key ? 'border-muted bg-card2 text-white' : 'border-line text-body hover:text-white'}`}>
              <input type="radio" name="listing_type" value={t.key} checked={f.listing_type === t.key} onChange={set('listing_type')} className="sr-only" />
              <EqxIcon status={t} size={14} />{t.label}
            </label>
          ))}
        </div>
      </fieldset>
      <FormField label={f.listing_type === 'lease' ? 'Lease price (NZ$)' : 'Price (NZ$)'} optional hint="Leave empty for price on enquiry.">
        <input className={FIELD} inputMode="decimal" maxLength={12} value={f.price} onChange={set('price')} placeholder="25000" />
      </FormField>
      <FormField label="Where the horse is" optional><input className={FIELD} maxLength={60} value={f.region} onChange={set('region')} placeholder="Waikato" /></FormField>
      <FormField label="Your name" required hint="Shown to buyers. Your email stays private, messages reach you by email." wide>
        <input className={FIELD} required maxLength={100} value={f.seller_name} onChange={set('seller_name')} />
      </FormField>
      <FormField label="About the horse" optional wide>
        <textarea className={AREA} rows={4} maxLength={2000} value={f.description} onChange={set('description')} placeholder="Temperament, level, why it is for sale, vetting" />
      </FormField>
      {err && <p role="alert" className="text-[13px] text-blood sm:col-span-2">{err}</p>}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button type="submit" className={BTN_PRIMARY} disabled={busy}>{busy ? 'Saving…' : mine ? 'Save changes' : 'List on EQX'}</button>
        <button type="button" className={BTN_GHOST} onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}

function StatusLine({ listing }) {
  const s = EQX_STATUS[listing.listing_type];
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
      <span className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] font-semibold"
        style={s ? { color: s.color, backgroundColor: `${s.color}1f`, borderColor: `${s.color}59` } : undefined}>
        {s && <EqxIcon status={s} size={12} />}{s?.label || 'Listed'} on EQX
      </span>
      <span className={`tabular-nums ${listing.price_cents == null ? 'text-[13px] text-muted' : 'text-[17px] font-semibold text-white'}`}>{eqxPrice(listing)}</span>
      {(listing.region || listing.seller_name) && <span className="text-[13px] text-muted">{[listing.region, listing.seller_name && `listed by ${listing.seller_name}`].filter(Boolean).join(' · ')}</span>}
    </div>
  );
}

export default function EqxPanel({ horseId, horseName }) {
  const { user } = useAuth();
  const [d, setD] = useState(null);
  const [mode, setMode] = useState(null); // 'form' | 'contact'
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    eqxCall(`/api/eqx/horses/${horseId}`).then(setD).catch(() => setD({ listing: null, mine: null, can_list: false }));
  }, [horseId, user?.id]);

  if (!d) return null;
  const { listing, mine } = d;

  async function close(status) {
    if (busy) return;
    setBusy(status); setErr('');
    try {
      await eqxCall(`/api/my-listings/${mine.id}/close`, { method: 'POST', body: { status } });
      setD({ listing: null, mine: null, can_list: true });
      setMode(null);
    } catch (e) { setErr(e.message); }
    setBusy('');
  }
  const saved = (row) => { setD({ listing: row.status === 'live' ? row : null, mine: row, can_list: true }); setMode(null); };

  if (!listing && !mine && !(user && d.can_list)) return null;
  return (
    <section aria-label="EQX" className="mt-5 border-t border-line pt-5 [&>*]:max-w-3xl">
      {mode === 'form' ? (
        <>
          <h2 className="mb-1 text-[15px] font-semibold text-white">{mine ? 'Change your EQX listing' : `List ${horseName} on EQX`}</h2>
          <p className="mb-4 text-[13px] text-muted">EQX lists every horse marked for sale, lease or syndication. {mine ? '' : 'An admin checks a new listing before it shows, unless you are the verified owner.'}</p>
          <ListingForm horseId={horseId} mine={mine} user={user} onSaved={saved} onCancel={() => setMode(null)} />
        </>
      ) : mine ? (
        <div className="flex !max-w-none flex-col gap-3 rounded-lg border border-line bg-black/20 px-5 py-4">
          <StatusLine listing={mine} />
          <p className="text-[13px] text-muted">
            {mine.status === 'live' ? 'Your listing is live on EQX. Messages from buyers reach you by email.' : 'Your listing is waiting for an admin to approve it. It is not public yet.'}
          </p>
          {err && <p role="alert" className="text-[13px] text-blood">{err}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BTN} onClick={() => setMode('form')}>Change</button>
            {mine.status === 'live' && <button type="button" className={BTN} disabled={!!busy} onClick={() => close('sold')}>{busy === 'sold' ? 'Saving…' : 'Mark as sold'}</button>}
            <button type="button" className={BTN_GHOST} disabled={!!busy} onClick={() => close('archived')}>{busy === 'archived' ? 'Withdrawing…' : 'Withdraw'}</button>
          </div>
        </div>
      ) : listing ? (
        <div className="flex !max-w-none flex-col gap-3 rounded-lg border border-line bg-black/20 px-5 py-4">
          <StatusLine listing={listing} />
          {listing.description && <p className="max-w-[75ch] whitespace-pre-line text-[14px] leading-relaxed text-body">{listing.description}</p>}
          {mode === 'contact'
            ? <EqxContact listing={listing} horseName={horseName} />
            : <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={BTN_PRIMARY} onClick={() => setMode('contact')}>Message the owner</button>
                <Link href="/eqx" className={BTN_GHOST}>More horses on EQX</Link>
              </div>}
        </div>
      ) : (
        <div className="flex !max-w-none flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-lg border border-line bg-black/20 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="inline-flex shrink-0 items-center gap-0.5" aria-hidden="true">
              {EQX_TYPES.map((t) => <EqxIcon key={t.key} status={t} size={14} />)}
            </span>
            <p className="m-0 text-[13px] leading-snug text-muted">
              <span className="font-semibold text-white">For sale, lease or syndication?</span>{' '}
              List {horseName} on EQX and buyers message you directly.
            </p>
          </div>
          <button type="button" className={`${BTN} shrink-0`} onClick={() => setMode('form')}>List on EQX</button>
        </div>
      )}
    </section>
  );
}
