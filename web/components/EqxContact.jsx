'use client';
// Message the owner of an EQX horse. The API emails the seller (their email
// stays private) and keeps a copy for the EQIndex team.
import { useState } from 'react';
import { AREA, FIELD, FormField } from './AdminForm';
import { BTN_PRIMARY } from '../lib/tokens';
import { eqxCall } from '../lib/eqx-api';

export default function EqxContact({ listing, horseName }) {
  const [f, setF] = useState({ name: '', email: '', phone: '', message: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  if (done) {
    return (
      <p role="status" className="rounded-lg border border-moss/40 bg-greenbg px-4 py-3 text-sm text-body">
        Message sent. {listing.seller_name || 'The owner'} will reply to {f.email}.
      </p>
    );
  }
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr('');
    try {
      await eqxCall(`/api/eq365/products/${listing.id}/enquiries`, { method: 'POST', body: f });
      setDone(true);
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  }
  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <FormField label="Your name" required><input className={FIELD} required maxLength={100} autoComplete="name" value={f.name} onChange={set('name')} /></FormField>
      <FormField label="Email" required><input className={FIELD} type="email" required maxLength={200} autoComplete="email" value={f.email} onChange={set('email')} /></FormField>
      <FormField label="Phone" optional wide><input className={FIELD} type="tel" maxLength={40} autoComplete="tel" value={f.phone} onChange={set('phone')} /></FormField>
      <FormField label="Message" required wide>
        <textarea className={AREA} rows={3} required maxLength={2000} value={f.message} onChange={set('message')}
          placeholder={`Ask about ${horseName}, a viewing or a vet check`} />
      </FormField>
      {err && <p role="alert" className="text-[13px] text-blood sm:col-span-2">{err}</p>}
      <div className="sm:col-span-2">
        <button type="submit" className={BTN_PRIMARY} disabled={busy}>{busy ? 'Sending…' : 'Send message'}</button>
      </div>
    </form>
  );
}
