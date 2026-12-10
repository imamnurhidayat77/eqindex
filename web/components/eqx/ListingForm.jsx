'use client';
// EQX's own listing form (Imam 2026-12-11), used by /eqx/list and My
// listings: the horse when it is not on EQIndex, the listing itself, and its
// photos. API: /api/eqx/listings in api/src/routes/eq365.js.
import { useState } from 'react';
import { AREA, FIELD, FormField } from '../AdminForm';
import Dropdown from '../Dropdown';
import { EqxIcon } from '../EqxTag';
import { API } from '../../lib/api';
import { EQX_TYPES, NZ_REGIONS } from '../../lib/eqx.mjs';
import { toCents, toDollars } from '../../lib/eq365.mjs';
import { eqxCall } from '../../lib/eqx-api';

export const MAX_PHOTOS = 8;
const SEXES = ['Mare', 'Gelding', 'Stallion'];
const SELECT = `${FIELD} w-full`;

// Fields sit in 2 columns on tablets, 3 on desktop; WIDE spans the whole row.
const GRID = 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3';
const WIDE = 'lg:col-span-full';

// Blank (or saved) manual horse, as the inputs hold it.
export const manualHorse = (d = {}) => ({
  name: d.name || '', sex: d.sex || '', year_of_birth: d.year_of_birth ? String(d.year_of_birth) : '', breed: d.breed || '',
  colour: d.colour || '', height: d.height || '', sire: d.sire || '', dam: d.dam || '', discipline: d.discipline || '',
  level: d.level || '', esnz_number: d.esnz_number || '',
});

export function ManualHorseFields({ value, onChange }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.value });
  return (
    <div className={GRID}>
      <FormField label="Horse name" required wide>
        <input className={FIELD} required maxLength={120} value={value.name} onChange={set('name')} placeholder="As on its papers" />
      </FormField>
      <FormField label="Sex" optional>
        <Dropdown variant="input" block ariaLabel="Sex" value={value.sex || null} placeholder="Choose"
          options={SEXES.map((s) => ({ value: s, label: s }))} onSelect={(o) => onChange({ ...value, sex: o.value })} />
      </FormField>
      <FormField label="Year of birth" optional>
        <input className={FIELD} inputMode="numeric" maxLength={4} value={value.year_of_birth} onChange={set('year_of_birth')} placeholder="2016" />
      </FormField>
      <FormField label="Breed" optional><input className={FIELD} maxLength={60} value={value.breed} onChange={set('breed')} placeholder="NZ Warmblood" /></FormField>
      <FormField label="Colour" optional><input className={FIELD} maxLength={40} value={value.colour} onChange={set('colour')} placeholder="Bay" /></FormField>
      <FormField label="Height" optional><input className={FIELD} maxLength={20} value={value.height} onChange={set('height')} placeholder="16.2hh" /></FormField>
      <FormField label="ESNZ number" optional><input className={FIELD} maxLength={40} value={value.esnz_number} onChange={set('esnz_number')} /></FormField>
      <FormField label="Sire" optional><input className={FIELD} maxLength={80} value={value.sire} onChange={set('sire')} /></FormField>
      <FormField label="Dam" optional><input className={FIELD} maxLength={80} value={value.dam} onChange={set('dam')} /></FormField>
      <FormField label="Discipline" optional><input className={FIELD} maxLength={60} value={value.discipline} onChange={set('discipline')} placeholder="Show jumping" /></FormField>
      <FormField label="Level" optional><input className={FIELD} maxLength={60} value={value.level} onChange={set('level')} placeholder="1.20m" /></FormField>
    </div>
  );
}

// Listing inputs from a saved listing (or blank).
export const listingDraft = (l, user) => ({
  listing_type: l?.listing_type || 'sale', price: toDollars(l?.price_cents), on_request: !!l && l.price_cents == null,
  shares: l?.details?.shares ? String(l.details.shares) : '', region: l?.region || '', description: l?.description || '',
  video_url: l?.video_url || '', seller_name: l?.seller_name || user?.name || '',
});

// Request body for a listing draft, or { error } a person can act on.
export function listingBody(f) {
  const price = f.on_request ? null : toCents(f.price);
  if (Number.isNaN(price)) return { error: 'Price must be a number, like 25000' };
  if (!f.on_request && price === null) return { error: 'Add a price, or tick price on enquiry' };
  if (!f.region) return { error: 'Choose the region the horse is in' };
  return {
    listing_type: f.listing_type, price_cents: price, price_on_request: f.on_request, shares: f.listing_type === 'syndicate' ? f.shares : null,
    region: f.region, description: f.description, video_url: f.video_url, seller_name: f.seller_name,
  };
}

export function ListingFields({ value, onChange }) {
  const set = (k) => (e) => onChange({ ...value, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const lease = value.listing_type === 'lease';
  return (
    <div className={GRID}>
      <fieldset className={`sm:col-span-2 ${WIDE}`}>
        <legend className="mb-2 text-[13px] font-medium text-body">Listing type</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {EQX_TYPES.map((t) => {
            const on = value.listing_type === t.key;
            return (
              <label key={t.key} style={on ? { borderColor: `${t.color}99`, background: `${t.color}14` } : undefined}
                className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2.5 text-sm transition-[border-color,background-color,color] duration-150 has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-white/15 ${on ? 'text-white' : 'border-line text-body hover:text-white'}`}>
                <input type="radio" name="listing_type" value={t.key} checked={on} onChange={set('listing_type')} className="sr-only" />
                <EqxIcon status={t} size={15} />{t.label}
              </label>
            );
          })}
        </div>
      </fieldset>
      <FormField label={lease ? 'Lease price (NZ$)' : 'Price (NZ$)'} required={!value.on_request} hint={lease ? 'For the whole lease, or say the terms in the description.' : null}>
        <input className={FIELD} inputMode="decimal" maxLength={12} disabled={value.on_request} value={value.on_request ? '' : value.price}
          onChange={set('price')} placeholder={value.on_request ? 'On enquiry' : '25000'} />
      </FormField>
      <label className="flex items-center gap-2 self-end pb-2 text-sm text-body sm:pb-2.5">
        <input type="checkbox" checked={value.on_request} onChange={set('on_request')} className="h-4 w-4 accent-[#F5B700]" />
        Price on enquiry
      </label>
      <FormField label="Region" required>
        <Dropdown variant="input" block ariaLabel="Region" value={value.region || null} placeholder="Where the horse is"
          options={NZ_REGIONS.map((r) => ({ value: r, label: r }))} onSelect={(o) => onChange({ ...value, region: o.value })} />
      </FormField>
      <FormField label="Description" required wide className={WIDE} hint="Temperament, level, why it is for sale or lease, vetting, anything a buyer asks first.">
        <textarea className={AREA} rows={5} required maxLength={4000} value={value.description} onChange={set('description')} />
      </FormField>
      {value.listing_type === 'syndicate' && (
        <FormField label="Shares on offer" optional hint="How many shares buyers can take.">
          <input className={FIELD} inputMode="numeric" maxLength={3} value={value.shares} onChange={set('shares')} placeholder="4" />
        </FormField>
      )}
      <FormField label="Video link" optional hint="YouTube or Vimeo.">
        <input className={FIELD} type="url" maxLength={300} value={value.video_url} onChange={set('video_url')} placeholder="https://youtu.be/…" />
      </FormField>
      <FormField label="Your name, shown to buyers" required>
        <input className={FIELD} required maxLength={100} autoComplete="name" value={value.seller_name} onChange={set('seller_name')} />
      </FormField>
      <p className={`text-[12px] leading-relaxed text-faint sm:col-span-2 ${WIDE}`}>
        Buyers message you through EQX. Your email stays hidden and replies go straight to you. EQX takes no part in the deal.
      </p>
    </div>
  );
}

// Photos on a saved listing: upload one at a time, remove, first is the cover.
export function Photos({ listing, onChange }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function add(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || busy) return;
    setBusy(true); setErr('');
    try {
      const fd = new FormData();
      fd.set('image', file);
      const res = await fetch(`${API}/api/my-listings/${listing.id}/images`, { method: 'POST', credentials: 'include', body: fd });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'That photo did not upload, try again');
      onChange(j.data);
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  }
  async function remove(key) {
    if (busy) return;
    setBusy(true); setErr('');
    try { onChange(await eqxCall(`/api/my-listings/${listing.id}/images`, { method: 'PUT', body: { keys: listing.image_keys.filter((k) => k !== key) } })); } catch (e2) { setErr(e2.message); }
    setBusy(false);
  }
  const images = listing.images || [];
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-wrap gap-2">
        {images.map((src, i) => (
          <li key={src} className="relative h-24 w-24 overflow-hidden rounded-md border border-line">
            <img src={src} alt={`Photo ${i + 1}${i === 0 ? ', cover' : ''}`} className="h-full w-full object-cover" />
            {i === 0 && <span className="absolute bottom-1 left-1 rounded bg-black/75 px-1.5 text-[10px] font-semibold text-white">Cover</span>}
            <button type="button" onClick={() => remove(listing.image_keys[i])} disabled={busy} aria-label={`Remove photo ${i + 1}`}
              className="absolute right-1 top-1 h-7 w-7 rounded bg-black/75 text-[14px] leading-7 text-white transition-[transform] duration-150 active:scale-[0.94]">×</button>
          </li>
        ))}
        {images.length < MAX_PHOTOS && (
          <li>
            <label className={`flex h-24 w-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-dashed border-white/25 text-[12px] text-muted transition-colors duration-150 hover:border-white/50 hover:text-white has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-white/15 ${busy ? 'opacity-60' : ''}`}>
              <span aria-hidden="true" className="text-[20px] leading-none">+</span>{busy ? 'Uploading…' : 'Add photo'}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={add} disabled={busy} />
            </label>
          </li>
        )}
      </ul>
      <p className="text-[12px] text-faint">Up to {MAX_PHOTOS} photos, JPEG, PNG or WebP. The first one is the cover.</p>
      {err && <p role="alert" className="text-[13px] text-blood">{err}</p>}
    </div>
  );
}
