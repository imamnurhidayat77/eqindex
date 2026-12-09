'use client';
// Admin form for one EQ365 product (new or existing) plus its photos.
// Prices are typed in dollars and sent as cents. Photos can be added once the
// product is saved, because the server files them under the product id.
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { API } from '../../lib/api';
import { BTN, BTN_PRIMARY, H1, SUB } from '../../lib/admin-tokens';
import { AREA, CheckField, FIELD, FILE, FormCard, FormField, FormNotice, FormSection } from '../AdminForm';
import { AdminCardsSk } from '../Skeletons';
import EntityPicker from '../EntityPicker';
import { useAdminApi } from '../useAdminApi';
import { HORSE_DETAILS, LISTING_TYPES, MARKETS, toCents, toDollars } from '../../lib/eq365.mjs';
import { tracked } from '../../lib/saving.mjs';
import { hrefFor } from '../../lib/products';

const BLANK = {
  market: 'market', title: '', slug: '', category_id: '', summary: '', description: '', brand: '', condition: 'new',
  sale_mode: 'buy', price: '', shipping: '', stock: '', listing_type: 'sale', horse: null, details: {},
  seller_name: '', seller_email: '', region: '', featured: false, status: 'draft', video_url: '',
};

function fromProduct(p) {
  return {
    ...BLANK, market: p.market, title: p.title, slug: p.slug, category_id: p.category_id || '', summary: p.summary || '',
    description: p.description || '', brand: p.brand || '', condition: p.condition || 'new', sale_mode: p.sale_mode,
    price: toDollars(p.price_cents), shipping: toDollars(p.shipping_cents || null), stock: p.stock ?? '',
    listing_type: p.listing_type || 'sale', horse: p.horse, details: p.details || {}, seller_name: p.seller_name || '',
    seller_email: p.seller_email || '', region: p.region || '', featured: !!p.featured, status: p.status, video_url: p.video_url || '',
  };
}

function Photos({ id, images, keys, onChange }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function upload(e) {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (!files.length || busy) return;
    setBusy(true); setErr('');
    try {
      for (const f of files) {
        const body = new FormData();
        body.append('image', f);
        const res = await tracked(fetch(`${API}/admin/eq365/products/${id}/images`, { method: 'POST', credentials: 'include', body }));
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j.error || 'Upload failed');
        onChange(j.data);
      }
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  }
  async function save(next) {
    setErr('');
    try {
      const res = await tracked(fetch(`${API}/admin/eq365/products/${id}/images`, {
        method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keys: next }),
      }));
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not save the photos');
      onChange(j.data);
    } catch (e2) { setErr(e2.message); }
  }
  const cover = (k) => save([k, ...keys.filter((x) => x !== k)]);
  const remove = (k) => save(keys.filter((x) => x !== k));
  return (
    <FormSection title="Photos" description="Up to 8 JPEG, PNG or WebP photos, 12 MB each. The first one is the cover." cols={1}>
      <FormNotice>{err}</FormNotice>
      {images.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {images.map((src, i) => (
            <li key={keys[i]} className="overflow-hidden rounded-lg border border-line bg-ink">
              <img src={src} alt={`Photo ${i + 1}`} className="aspect-[4/3] w-full object-cover" />
              <div className="flex items-center justify-between gap-2 px-2 py-1.5 text-[12px]">
                {i === 0 ? <span className="text-gold">Cover</span>
                  : <button type="button" className="text-muted hover:text-white" onClick={() => cover(keys[i])}>Make cover</button>}
                <button type="button" className="text-muted hover:text-blood" onClick={() => remove(keys[i])}>Remove</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {images.length < 8 && (
        <div className="flex items-center gap-3">
          <input className={FILE} type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy} onChange={upload} aria-label="Add photos" />
          {busy && <span className="text-[13px] text-muted" role="status">Uploading…</span>}
        </div>
      )}
    </FormSection>
  );
}

export default function ProductEditor({ id = null }) {
  const call = useAdminApi();
  const router = useRouter();
  const created = useSearchParams().get('created') === '1';
  const [f, setF] = useState(id ? null : BLANK);
  const [photos, setPhotos] = useState({ images: [], image_keys: [] });
  const [cats, setCats] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState(created ? 'Product saved. Add photos below, then set it Live.' : '');

  useEffect(() => {
    call('/admin/eq365/categories').then(setCats).catch(() => {});
    if (id) {
      call(`/admin/eq365/products/${id}`).then((p) => { setF(fromProduct(p)); setPhotos({ images: p.images, image_keys: p.image_keys }); })
        .catch((e) => setErr(e.message));
    }
  }, [id]);

  if (!f) return <>{err ? <FormNotice>{err}</FormNotice> : <AdminCardsSk n={2} />}</>;

  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const setDetail = (k) => (e) => setF({ ...f, details: { ...f.details, [k]: e.target.value } });
  const isX = f.market === 'x';
  const buy = !isX && f.sale_mode === 'buy';
  const marketCats = cats.filter((c) => c.market === f.market);

  async function save(e) {
    e.preventDefault();
    if (busy) return;
    const price = toCents(f.price);
    const shipping = toCents(f.shipping);
    if (Number.isNaN(price) || Number.isNaN(shipping)) { setErr('Prices must be numbers, like 120 or 89.50'); return; }
    setBusy(true); setErr(''); setMsg('');
    try {
      const p = await call(id ? `/admin/eq365/products/${id}` : '/admin/eq365/products', {
        method: id ? 'PUT' : 'POST',
        body: JSON.stringify({
          market: f.market, title: f.title, slug: id ? f.slug : '', category_id: f.category_id || null, summary: f.summary,
          description: f.description, brand: f.brand, condition: isX ? null : f.condition, sale_mode: isX ? 'enquire' : f.sale_mode,
          price_cents: price, shipping_cents: shipping, stock: buy ? f.stock : null, listing_type: isX ? f.listing_type : null,
          horse_id: isX ? f.horse?.id || null : null, details: isX ? f.details : {}, seller_name: f.seller_name,
          seller_email: f.seller_email, region: f.region, featured: f.featured, status: f.status, video_url: isX ? f.video_url : null,
        }),
      });
      if (!id) { router.replace(`/admin/eq365/products/${p.id}?created=1`); return; }
      setF(fromProduct({ ...p, horse: p.horse }));
      setMsg('Saved.');
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  }

  return (
    <form onSubmit={save}>
      <Link href="/admin/eq365/products" className="mb-2 inline-block text-[13px] text-muted no-underline hover:text-white">← Products</Link>
      <h1 className={H1}>{id ? f.title || 'Product' : 'Add a product'}</h1>
      <p className={SUB}>{id ? <>Shop page: <a href={hrefFor(`/eq365/p/${f.slug}`)} target="_blank" rel="noreferrer" className="text-body underline decoration-line underline-offset-4">/eq365/p/{f.slug}</a></> : 'Save as Draft first to add photos, then set it Live.'}</p>
      <FormNotice>{err}</FormNotice>
      <FormNotice tone="ok">{msg}</FormNotice>

      <FormCard footer={<>
        <Link href="/admin/eq365/products" className={`${BTN} no-underline text-center`}>Cancel</Link>
        <button type="submit" className={BTN_PRIMARY} disabled={busy}>{busy ? 'Saving…' : id ? 'Save changes' : 'Save product'}</button>
      </>}>
        <FormSection title="Listing">
          <FormField label="Marketplace" required>
            <select className={FIELD} value={f.market} onChange={(e) => setF({ ...f, market: e.target.value, category_id: '' })} disabled={!!id && f.market === 'x'}>
              {MARKETS.map((m) => <option key={m.key} value={m.key}>{m.name}</option>)}
            </select>
          </FormField>
          <FormField label="Category" optional>
            <select className={FIELD} value={f.category_id} onChange={set('category_id')}>
              <option value="">None</option>
              {marketCats.map((c) => <option key={c.id} value={c.id}>{c.name}{c.active ? '' : ' (hidden)'}</option>)}
            </select>
          </FormField>
          <FormField label="Title" required wide><input className={FIELD} required maxLength={120} value={f.title} onChange={set('title')} /></FormField>
          <FormField label="Short summary" optional wide hint="One line under the title on cards."><input className={FIELD} maxLength={200} value={f.summary} onChange={set('summary')} /></FormField>
          <FormField label="Description" optional wide><textarea className={AREA} rows={6} maxLength={8000} value={f.description} onChange={set('description')} /></FormField>
          {!isX && <FormField label="Brand" optional><input className={FIELD} maxLength={80} value={f.brand} onChange={set('brand')} /></FormField>}
          {!isX && (
            <FormField label="Condition">
              <select className={FIELD} value={f.condition} onChange={set('condition')}><option value="new">New</option><option value="used">Used</option></select>
            </FormField>
          )}
          {isX && (
            <FormField label="Listing type">
              <select className={FIELD} value={f.listing_type} onChange={set('listing_type')}>
                {Object.entries(LISTING_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </FormField>
          )}
          {isX && (
            <FormField label="EQIndex horse" optional hint="Links the listing to the horse's results.">
              <EntityPicker kind="horse" value={f.horse} onPick={(h) => setF({ ...f, horse: h ? { id: h.id, name: h.name } : null })} placeholder="Search a horse" />
            </FormField>
          )}
          {isX && (
            <FormField label="Video" optional hint="A YouTube or Vimeo link, shown under the photos.">
              <input className={FIELD} type="url" maxLength={300} value={f.video_url} onChange={set('video_url')} placeholder="https://youtu.be/…" />
            </FormField>
          )}
        </FormSection>

        {isX && (
          <FormSection title="Horse facts" description="Shown as a facts table on the listing. Leave blank what does not apply." cols={3}>
            {HORSE_DETAILS.map(([k, label]) => <FormField key={k} label={label} optional><input className={FIELD} maxLength={80} value={f.details[k] || ''} onChange={setDetail(k)} /></FormField>)}
          </FormSection>
        )}

        <FormSection title="Price and selling" cols={3}>
          {!isX && (
            <FormField label="How it sells">
              <select className={FIELD} value={f.sale_mode} onChange={set('sale_mode')}><option value="buy">Add to cart, pay by card</option><option value="enquire">Contact the seller</option></select>
            </FormField>
          )}
          <FormField label="Price (NZ$)" required={buy} optional={!buy} hint={isX ? 'Needed for sale and lease. Blank shows "Price on enquiry" for syndicates and embryos.' : undefined}>
            <input className={FIELD} inputMode="decimal" value={f.price} onChange={set('price')} placeholder="0.00" />
          </FormField>
          {buy && <FormField label="Delivery (NZ$)" optional hint="Blank is free. One fee per order, the highest wins."><input className={FIELD} inputMode="decimal" value={f.shipping} onChange={set('shipping')} placeholder="0.00" /></FormField>}
          {buy && <FormField label="Stock" optional hint="Blank means no limit."><input className={FIELD} inputMode="numeric" value={f.stock} onChange={set('stock')} /></FormField>}
        </FormSection>

        <FormSection title="Seller" description="Enquiries go to this email. Without one they go to the EQ365 admins. The email is never shown in the shop." cols={3}>
          <FormField label="Seller name" optional><input className={FIELD} maxLength={100} value={f.seller_name} onChange={set('seller_name')} /></FormField>
          <FormField label="Seller email" optional><input className={FIELD} type="email" maxLength={200} value={f.seller_email} onChange={set('seller_email')} /></FormField>
          <FormField label="Region" optional><input className={FIELD} maxLength={60} value={f.region} onChange={set('region')} placeholder="e.g. Waikato" /></FormField>
        </FormSection>

        <FormSection title="Visibility">
          <FormField label="Status">
            <select className={FIELD} value={f.status} onChange={set('status')}>
              <option value="draft">Draft (hidden)</option><option value="live">Live</option><option value="sold">Sold (shown as sold)</option><option value="archived">Archived (hidden)</option>
            </select>
          </FormField>
          <div className="flex items-end pb-1"><CheckField label="Featured on the shop home (featured items with a photo fill the home banner, sponsor deals first)" checked={f.featured} onChange={set('featured')} /></div>
        </FormSection>

        {id && <Photos id={id} images={photos.images} keys={photos.image_keys} onChange={setPhotos} />}
      </FormCard>
    </form>
  );
}
