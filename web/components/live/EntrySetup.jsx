'use client';
// Show-level entry settings in the live console: when online entry opens and
// closes, a note and contact for riders, the change fee, and the extras an
// entry can add (stabling, casual start with a height limit, ...).
import { useEffect, useState } from 'react';
import { BTN, BTN_PRIMARY, H2 } from '../../lib/admin-tokens';
import { AREA, FIELD, FormField } from '../AdminForm';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import { money, toCents } from '../../lib/live.mjs';

const EMPTY_EXTRA = { name: '', price: '', note: '', max_height_cm: '', required: false };

// ISO time <-> the browser's datetime-local value (the console runs in NZ).
const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);

export default function EntrySetup({ eventId, onSaved }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [form, setForm] = useState(null);
  const [extras, setExtras] = useState([]);
  const [extra, setExtra] = useState(EMPTY_EXTRA);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const base = `${live.api}/events/${eventId}`;

  async function load() {
    const d = await call(`${base}/setup`);
    const s = d.settings || {};
    setForm({
      opens_at: toLocalInput(s.opens_at), closes_at: toLocalInput(s.closes_at), info: s.info || '',
      contact_email: s.contact_email || '', change_fee: s.change_fee_cents == null ? '' : String(s.change_fee_cents / 100),
    });
    setExtras(d.extras.filter((x) => x.active));
  }
  useEffect(() => {
    setForm(null); setErr(''); setMsg('');
    load().catch((e) => setErr(e.message));
  }, [eventId]);

  async function run(step, fn, done) {
    setBusy(step); setErr(''); setMsg('');
    try { await fn(); setMsg(done); await load(); onSaved?.(); } catch (x) { setErr(x.message); }
    setBusy('');
  }

  function saveSettings(e) {
    e.preventDefault();
    const fee = toCents(form.change_fee);
    if (Number.isNaN(fee)) { setErr('Change fee must be an amount in dollars, like 10'); return; }
    run('settings', () => call(`${base}/setup`, {
      method: 'PUT',
      body: JSON.stringify({
        opens_at: fromLocalInput(form.opens_at), closes_at: fromLocalInput(form.closes_at),
        info: form.info, contact_email: form.contact_email, change_fee_cents: fee,
      }),
    }), 'Entry settings saved.');
  }

  function addExtra(e) {
    e.preventDefault();
    const price = toCents(extra.price);
    if (price === null || Number.isNaN(price)) { setErr('Give the extra a price in dollars, like 150 (0 for free)'); return; }
    run('extra', async () => {
      await call(`${base}/extras`, {
        method: 'POST',
        body: JSON.stringify({ name: extra.name, note: extra.note, price_cents: price, required: extra.required, max_height_cm: extra.max_height_cm || null }),
      });
      setExtra(EMPTY_EXTRA);
    }, 'Extra added.');
  }

  const removeExtra = (x) => run(`rm-${x.id}`, () => call(`${base}/extras/${x.id}`, { method: 'DELETE' }), `${x.name} removed.`);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const setX = (k) => (e) => setExtra((f) => ({ ...f, [k]: e.target.value }));

  if (!form) return err ? <p role="alert" className="mb-4 text-[13px] text-blood">{err}</p> : <p className="mb-4 text-[13px] text-muted">Loading entry settings…</p>;
  return (
    <div className="mb-6 grid gap-6 border-b border-line pb-6 xl:grid-cols-2">
      <form onSubmit={saveSettings} className="min-w-0">
        <h3 className={`${H2} mb-1`}>Entry window</h3>
        <p className="mb-3 text-[13px] text-muted">Online entry for the whole show opens and closes on its own at these times (your computer's time zone). Each class can still be closed with its own switch.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Entries open" optional hint="Empty = open now.">
            <input type="datetime-local" className={FIELD} value={form.opens_at} onChange={set('opens_at')} />
          </FormField>
          <FormField label="Entries close" optional hint="Empty = open until each class starts.">
            <input type="datetime-local" className={FIELD} value={form.closes_at} onChange={set('closes_at')} />
          </FormField>
          <FormField label="Contact email" optional>
            <input type="email" className={FIELD} value={form.contact_email} maxLength={200} onChange={set('contact_email')} placeholder="office@yourshow.nz" />
          </FormField>
          <FormField label="Change fee (NZ$)" optional hint="Per change after entries close.">
            <input inputMode="decimal" className={FIELD} value={form.change_fee} onChange={set('change_fee')} placeholder="10" />
          </FormField>
          <FormField label="Show information" optional wide hint="Shown at the top of the entry form.">
            <textarea className={AREA} rows={3} maxLength={2000} value={form.info} onChange={set('info')} placeholder="Official ESNZ show. Stabling is compulsory for horses staying overnight." />
          </FormField>
        </div>
        <button className={`${BTN_PRIMARY} mt-4`} disabled={!!busy}>{busy === 'settings' ? 'Saving…' : 'Save entry settings'}</button>
      </form>
      <div className="min-w-0">
        <h3 className={`${H2} mb-1`}>Extras</h3>
        <p className="mb-3 text-[13px] text-muted">Added per horse. A height limit makes the extra a casual start: riders who pick it can only enter classes up to that height.</p>
        <ul className="mb-4 divide-y divide-rowline">
          {!extras.length && <li className="py-2 text-[13px] text-muted">No extras yet.</li>}
          {extras.map((x) => (
            <li key={x.id} className="flex items-center gap-3 py-2">
              <span className="min-w-0 flex-1 text-[13px]">
                <span className="block font-semibold text-body [overflow-wrap:anywhere]">{x.name}{x.required && <span className="ml-2 font-normal text-muted">required</span>}</span>
                <span className="block text-muted [overflow-wrap:anywhere]">{[x.note, x.max_height_cm != null && `classes up to ${x.max_height_cm}cm`].filter(Boolean).join(' · ') || ' '}</span>
              </span>
              <span className="shrink-0 tabular-nums text-[13px]">{money(x.price_cents)}</span>
              <button type="button" className={BTN} disabled={!!busy} onClick={() => removeExtra(x)}>{busy === `rm-${x.id}` ? 'Removing…' : 'Remove'}</button>
            </li>
          ))}
        </ul>
        <form onSubmit={addExtra} className="grid gap-3 sm:grid-cols-2">
          <FormField label="Name" required>
            <input className={FIELD} value={extra.name} maxLength={80} onChange={setX('name')} placeholder="Stabling" required />
          </FormField>
          <FormField label="Price (NZ$)" required>
            <input inputMode="decimal" className={FIELD} value={extra.price} onChange={setX('price')} placeholder="150" required />
          </FormField>
          <FormField label="Note" optional>
            <input className={FIELD} value={extra.note} maxLength={200} onChange={setX('note')} placeholder="Per horse, whole show" />
          </FormField>
          <FormField label="Height limit (cm)" optional hint="Only for a casual start.">
            <input type="number" inputMode="numeric" min={50} max={200} className={FIELD} value={extra.max_height_cm} onChange={setX('max_height_cm')} placeholder="110" />
          </FormField>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <label className="flex cursor-pointer items-center gap-2 text-[13px] text-muted">
              <input type="checkbox" className="h-4 w-4 accent-white" checked={extra.required} onChange={() => setExtra((f) => ({ ...f, required: !f.required }))} />
              Required for every entry
            </label>
            <button className={`${BTN} ml-auto`} disabled={!!busy}>{busy === 'extra' ? 'Adding…' : 'Add extra'}</button>
          </div>
        </form>
      </div>
      {(err || msg) && <p role={err ? 'alert' : 'status'} className={`text-[13px] xl:col-span-2 ${err ? 'text-blood' : 'text-moss'}`}>{err || msg}</p>}
    </div>
  );
}
