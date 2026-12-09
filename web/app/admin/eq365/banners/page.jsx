'use client';
// EQ365 home banners (migration 156): the slides that lead the shop home
// carousel, sponsor ads included. Listings fill the rest of the five slots.
// The image can be added once the banner is saved (filed under its id).
import { useEffect, useState } from 'react';
import { API } from '../../../../lib/api';
import { BTN, BTN_PRIMARY, CARD, H1, H2, SUB } from '../../../../lib/admin-tokens';
import { AREA, CheckField, FIELD, FILE, FormField, FormNotice, FormSection } from '../../../../components/AdminForm';
import { useAdminApi } from '../../../../components/useAdminApi';
import { AdminCardsSk } from '../../../../components/Skeletons';
import { tracked } from '../../../../lib/saving.mjs';
import HeroCarousel from '../../../../components/eq365/HeroCarousel';

const BLANK = { title: '', body: '', button_label: 'Learn more', link_url: '', sponsor_name: '', starts_at: '', ends_at: '', sort_order: '0', active: false };

// datetime-local wants "YYYY-MM-DDTHH:mm" in local time.
const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const fromBanner = (b) => ({ ...BLANK, ...b, body: b.body || '', sponsor_name: b.sponsor_name || '', sort_order: String(b.sort_order),
  starts_at: toLocalInput(b.starts_at), ends_at: toLocalInput(b.ends_at) });
const toBody = (f) => ({ ...f, starts_at: f.starts_at ? new Date(f.starts_at).toISOString() : null, ends_at: f.ends_at ? new Date(f.ends_at).toISOString() : null });

function status(b) {
  const now = Date.now();
  if (!b.active) return 'Off';
  if (!b.image) return 'Needs an image';
  if (b.starts_at && new Date(b.starts_at) > now) return 'Scheduled';
  if (b.ends_at && new Date(b.ends_at) <= now) return 'Ended';
  return 'Live';
}

function Editor({ banner, onSaved, onClose }) {
  const call = useAdminApi();
  const [f, setF] = useState(banner ? fromBanner(banner) : BLANK);
  const [image, setImage] = useState(banner?.image || null);
  const [id, setId] = useState(banner?.id || null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  async function save(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr('');
    try {
      const b = await call(id ? `/admin/eq365/banners/${id}` : '/admin/eq365/banners', { method: id ? 'PUT' : 'POST', body: JSON.stringify(toBody(f)) });
      setId(b.id); onSaved(b);
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  }

  async function upload(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || busy) return;
    setBusy(true); setErr('');
    try {
      const body = new FormData();
      body.append('image', file);
      const res = await tracked(fetch(`${API}/admin/eq365/banners/${id}/image`, { method: 'POST', credentials: 'include', body }));
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Upload failed');
      setImage(j.data.image); onSaved(j.data);
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  }

  const preview = { id: id || 'preview', ...f, body: f.body || null, sponsor_name: f.sponsor_name || null, link_url: f.link_url || '/', image };
  return (
    <section className={CARD}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className={H2}>{id ? 'Edit banner' : 'New banner'}</h2>
        <button type="button" className={BTN} onClick={onClose}>Close</button>
      </div>
      <FormNotice>{err}</FormNotice>
      <form onSubmit={save} className="grid gap-6">
        <FormSection title="What it says">
          <FormField label="Title" required wide><input className={FIELD} required maxLength={80} value={f.title} onChange={set('title')} /></FormField>
          <FormField label="Offer line" optional wide hint="One short line under the title"><textarea className={AREA} rows={2} maxLength={160} value={f.body} onChange={set('body')} /></FormField>
          <FormField label="Button label" required><input className={FIELD} required maxLength={24} value={f.button_label} onChange={set('button_label')} /></FormField>
          <FormField label="Link" required hint="A page on EQ365 (/eq365/market) or a sponsor site (https://…)">
            <input className={FIELD} required maxLength={300} placeholder="/eq365/market" value={f.link_url} onChange={set('link_url')} />
          </FormField>
          <FormField label="Sponsor name" optional hint="Set for a paid ad: the slide then says Sponsored">
            <input className={FIELD} maxLength={80} value={f.sponsor_name} onChange={set('sponsor_name')} />
          </FormField>
        </FormSection>
        <FormSection title="When it shows">
          <FormField label="Starts" optional><input type="datetime-local" className={FIELD} value={f.starts_at} onChange={set('starts_at')} /></FormField>
          <FormField label="Ends" optional><input type="datetime-local" className={FIELD} value={f.ends_at} onChange={set('ends_at')} /></FormField>
          <FormField label="Order" hint="Lower numbers come first"><input className={`${FIELD} w-24`} inputMode="numeric" value={f.sort_order} onChange={set('sort_order')} /></FormField>
          <CheckField label="Show on the shop home" hint="Only shows once it has an image" checked={f.active} onChange={set('active')} />
        </FormSection>
        <div><button className={BTN_PRIMARY} disabled={busy}>{busy ? 'Saving…' : id ? 'Save banner' : 'Create banner'}</button></div>
      </form>
      <div className="mt-6 grid gap-3">
        <h3 className="text-[13px] font-medium text-body">Image</h3>
        {id
          ? <FormField label="Upload a wide image" hint="JPEG, PNG or WebP up to 12 MB. Keep words out of the image: the title and button are added on top.">
              <input className={FILE} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={upload} />
            </FormField>
          : <p className="text-[13px] text-muted">Create the banner first, then add its image.</p>}
      </div>
      {image && f.title && (
        <div className="mt-6 grid gap-2">
          <h3 className="text-[13px] font-medium text-body">Preview</h3>
          <HeroCarousel banners={[preview]} />
        </div>
      )}
    </section>
  );
}

export default function Eq365Banners() {
  const call = useAdminApi();
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState(undefined); // undefined: closed, null: new, object: existing
  useEffect(() => { call('/admin/eq365/banners').then(setRows).catch((e) => setErr(e.message)); }, []);

  const saved = (b) => setRows((list) => (list.some((x) => x.id === b.id) ? list.map((x) => (x.id === b.id ? b : x)) : [...list, b])
    .sort((a, c) => a.sort_order - c.sort_order));
  async function remove(b) {
    if (!window.confirm(`Delete the banner "${b.title}" and its image? This cannot be undone.`)) return;
    try {
      await call(`/admin/eq365/banners/${b.id}`, { method: 'DELETE' });
      setRows((list) => list.filter((x) => x.id !== b.id));
      if (editing?.id === b.id) setEditing(undefined);
    } catch (e) { setErr(e.message); }
  }

  return (
    <>
      <h1 className={H1}>Home banners</h1>
      <p className={SUB}>Banners lead the carousel on the shop home, in order, then featured listings fill it up to five slides. Use them for shop news and sponsor ads.</p>
      <FormNotice>{err}</FormNotice>
      {editing === undefined
        ? <div className="mb-6"><button className={BTN_PRIMARY} onClick={() => setEditing(null)}>New banner</button></div>
        : <Editor key={editing?.id || 'new'} banner={editing} onSaved={saved} onClose={() => setEditing(undefined)} />}
      {!rows ? <AdminCardsSk n={2} /> : rows.length === 0 ? (
        <section className={CARD}><p className="text-sm text-muted">No banners yet. Until there are, the carousel shows featured listings.</p></section>
      ) : (
        <ul className="grid gap-3">
          {rows.map((b) => (
            <li key={b.id} className={`${CARD} !mb-0 flex flex-wrap items-center gap-4`}>
              <span className="block h-16 w-28 shrink-0 overflow-hidden rounded-md bg-ink">
                {b.image && <img src={b.image} alt="" className="h-full w-full object-cover" />}
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block truncate text-sm text-body">{b.title}</strong>
                <span className="block truncate text-[12px] text-muted">{status(b)} · order {b.sort_order}{b.sponsor_name ? ` · Sponsored by ${b.sponsor_name}` : ''} · {b.link_url}</span>
              </span>
              <span className="flex gap-2">
                <button className={BTN} onClick={() => setEditing(b)}>Edit</button>
                <button className={BTN} onClick={() => remove(b)}>Delete</button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
