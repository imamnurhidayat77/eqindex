'use client';
// Show-level entry settings in the live console: when online entry opens and
// closes, fees (office, late, change), the scratch and refund policy, a note
// and contact for riders, and the extras an entry can add (stabling, ...).
// HC (non-competing) is set per class in the programme.
import { useEffect, useRef, useState } from 'react';
import { BTN, H2 } from '../../lib/admin-tokens';
import { AREA, FIELD, FormField } from '../AdminForm';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import { money, refundLines, toCents } from '../../lib/live.mjs';
import Switch from '../Switch';
import { useConfirm } from '../useConfirm';

const EMPTY_EXTRA = { name: '', price: '', note: '', required: false };
// Typing pauses this long before the settings save by themselves.
const AUTOSAVE_MS = 800;
const dollars = (c) => (c == null ? '' : String(c / 100));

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
  const [confirm, confirmDialog] = useConfirm();
  const [form, setForm] = useState(null);
  const [extras, setExtras] = useState([]);
  const [extra, setExtra] = useState(EMPTY_EXTRA);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const saved = useRef(''); // JSON of the form as the server has it
  const base = `${live.api}/events/${eventId}`;
  // Card payments go to the organiser's own Stripe account.
  const [stripe, setStripe] = useState(null); // { connected, charges_enabled, organizer_name } | { error }
  useEffect(() => {
    setStripe(null);
    call(`${live.api}/shows/${eventId}/payments`).then(setStripe).catch((e) => setStripe({ error: e.message }));
  }, [eventId]);
  async function connectStripe() {
    setBusy('connect'); setErr('');
    try { const d = await call(`${live.api}/shows/${eventId}/payments/connect`, { method: 'POST' }); window.location.assign(d.url); return; }
    catch (x) { setErr(x.message); }
    setBusy('');
  }

  async function load() {
    const d = await call(`${base}/setup`);
    const s = d.settings || {};
    const next = {
      opens_at: toLocalInput(s.opens_at), closes_at: toLocalInput(s.closes_at), info: s.info || '',
      contact_email: s.contact_email || '', change_fee: dollars(s.change_fee_cents), office_fee: dollars(s.office_fee_cents),
      late_entries: !!s.late_entries, late_fee: dollars(s.late_fee_cents),
      refund_before: String(s.refund_before_pct ?? 100), refund_after: String(s.refund_after_pct ?? 0), refund_note: s.refund_note || '',
      gst_number: s.gst_number || '',
      pay_card: s.pay_card !== false, pay_bank: !!s.pay_bank, card_fee_pct: String(s.card_fee_pct ?? 0), card_fee_fixed: dollars(s.card_fee_fixed_cents ?? 0),
      bank_account_name: s.bank_account_name || '', bank_account_number: s.bank_account_number || '', bank_note: s.bank_note || '', bank_hold_days: String(s.bank_hold_days ?? 3),
    };
    saved.current = JSON.stringify(next);
    setForm(next);
    setExtras(d.extras.filter((x) => x.active));
  }
  // Extras change on their own: reloading them must not wipe what is being typed above.
  async function loadExtras() {
    setExtras((await call(`${base}/setup`)).extras.filter((x) => x.active));
  }
  useEffect(() => {
    setForm(null); setErr(''); setMsg('');
    load().catch((e) => setErr(e.message));
  }, [eventId]);

  async function run(step, fn, done) {
    setBusy(step); setErr(''); setMsg('');
    try { await fn(); setMsg(done); await loadExtras(); onSaved?.(); } catch (x) { setErr(x.message); }
    setBusy('');
  }

  // Saves the settings as they stand. Returns false (and says why) when something is not valid yet.
  async function persist(f) {
    if (!f.opens_at || !f.closes_at) { setErr('Not saved yet: set when entries open and when they close'); return false; }
    const fees = { change_fee_cents: ['Change fee', f.change_fee], office_fee_cents: ['Office fee', f.office_fee], late_fee_cents: ['Late entry fee', f.late_fee] };
    const cents = {};
    const fixed = toCents(f.card_fee_fixed);
    if (Number.isNaN(fixed)) { setErr('Not saved yet: fixed card fee must be an amount in dollars, like 0.30'); return false; }
    for (const [k, [label, v]] of Object.entries(fees)) {
      cents[k] = toCents(v);
      if (Number.isNaN(cents[k])) { setErr(`Not saved yet: ${label} must be an amount in dollars, like 10`); return false; }
    }
    setBusy('settings'); setErr(''); setMsg('');
    try {
      await call(`${base}/setup`, {
        method: 'PUT',
        body: JSON.stringify({
          opens_at: fromLocalInput(f.opens_at), closes_at: fromLocalInput(f.closes_at),
          info: f.info, contact_email: f.contact_email, ...cents, late_entries: f.late_entries,
          refund_before_pct: f.refund_before, refund_after_pct: f.refund_after, refund_note: f.refund_note,
          gst_number: f.gst_number,
          pay_card: f.pay_card, pay_bank: f.pay_bank, card_fee_pct: f.card_fee_pct, card_fee_fixed_cents: fixed ?? 0,
          bank_account_name: f.bank_account_name, bank_account_number: f.bank_account_number, bank_note: f.bank_note, bank_hold_days: f.bank_hold_days,
        }),
      });
      saved.current = JSON.stringify(f);
      setMsg('All changes saved.'); onSaved?.();
    } catch (x) { setErr(x.message); setBusy(''); return false; }
    setBusy('');
    return true;
  }

  // Every change saves itself shortly after typing stops, like the switches elsewhere.
  useEffect(() => {
    if (!form || JSON.stringify(form) === saved.current) return undefined;
    setMsg('');
    const t = setTimeout(() => persist(form), AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [form]);

  function addExtra(e) {
    e.preventDefault();
    const price = toCents(extra.price);
    if (price === null || Number.isNaN(price)) { setErr('Give the extra a price in dollars, like 150 (0 for free)'); return; }
    run('extra', async () => {
      await call(`${base}/extras`, {
        method: 'POST',
        body: JSON.stringify({ name: extra.name, note: extra.note, price_cents: price, required: extra.required }),
      });
      setExtra(EMPTY_EXTRA);
    }, 'Extra added.');
  }

  async function removeExtra(x) {
    if (!(await confirm({ title: `Remove ${x.name}?`, body: `Riders can no longer add it to an entry (${money(x.price_cents)}). Entries that already have it keep it.`, confirmLabel: 'Remove extra' }))) return;
    run(`rm-${x.id}`, () => call(`${base}/extras/${x.id}`, { method: 'DELETE' }), `${x.name} removed.`);
  }
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const setX = (k) => (e) => setExtra((f) => ({ ...f, [k]: e.target.value }));

  if (!form) return err ? <p role="alert" className="mb-4 text-[13px] text-blood">{err}</p> : <p className="mb-4 text-[13px] text-muted">Loading entry settings…</p>;
  return (
    <div className="grid gap-x-10 gap-y-8 xl:grid-cols-2">
      {confirmDialog}
      <form id="entry-settings" onSubmit={(e) => e.preventDefault()} className="contents">
        <section className="min-w-0 order-1">
          <h3 className={`${H2} mb-1`}>Entry window</h3>
        <p className="mb-3 text-[13px] text-muted">Online entry for the whole show opens and closes on its own at these times (your computer's time zone). Each class can still be closed with its own switch.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Entries open" required>
            <input type="datetime-local" className={`${FIELD} [color-scheme:dark]`} value={form.opens_at} onChange={set('opens_at')} required />
          </FormField>
          <FormField label="Entries close" required hint="Usually a few days before the show, so you can make the draw.">
            <input type="datetime-local" className={`${FIELD} [color-scheme:dark]`} value={form.closes_at} onChange={set('closes_at')} required />
          </FormField>
          <FormField label="Late entries" wide>
            <span className="flex h-9 items-center gap-3 text-[13px] text-muted">
              <Switch on={form.late_entries} onFlip={() => setForm((f) => ({ ...f, late_entries: !f.late_entries }))} label="Take late entries" />
              {form.late_entries ? 'Taken after entries close, until each class starts' : 'No online entries after entries close'}
            </span>
          </FormField>
        </div>
        </section>
        <section className="min-w-0 order-2 border-t border-line pt-5 xl:border-0 xl:pt-0">
          <h3 className={`${H2} mb-1`}>Fees</h3>
        <p className="mb-3 text-[13px] text-muted">On top of each class's entry fee (set per class in the programme).</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Office fee (NZ$)" optional hint="Once per horse, never refunded.">
            <input inputMode="decimal" className={FIELD} value={form.office_fee} onChange={set('office_fee')} placeholder="15" />
          </FormField>
          <FormField label="Late entry fee (NZ$)" optional hint="Per class, after entries close.">
            <input inputMode="decimal" className={FIELD} value={form.late_fee} onChange={set('late_fee')} placeholder="20" disabled={!form.late_entries} />
          </FormField>
          <FormField label="Change fee (NZ$)" optional hint="Per change after entries close.">
            <input inputMode="decimal" className={FIELD} value={form.change_fee} onChange={set('change_fee')} placeholder="10" />
          </FormField>
          <FormField label="GST number" optional hint="Printed on riders' receipts, which then count as tax invoices.">
            <input inputMode="numeric" className={FIELD} value={form.gst_number} maxLength={14} onChange={set('gst_number')} placeholder="123-456-789" />
          </FormField>
        </div>
        </section>
        <section className="min-w-0 border-t border-line pt-5 order-3">
          <h3 className={`${H2} mb-1`}>Scratching and refunds</h3>
        <p className="mb-3 text-[13px] text-muted">Riders see this on the entry form. When you scratch a paid rider, the console works out the credit due. You pay it back yourself, outside EQEvents.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Refund before entries close (%)">
            <input type="number" inputMode="numeric" min={0} max={100} className={FIELD} value={form.refund_before} onChange={set('refund_before')} />
          </FormField>
          <FormField label="Refund after entries close (%)">
            <input type="number" inputMode="numeric" min={0} max={100} className={FIELD} value={form.refund_after} onChange={set('refund_after')} />
          </FormField>
          <FormField label="Policy note" optional wide hint="For example vet or medical certificates.">
            <input className={FIELD} value={form.refund_note} maxLength={500} onChange={set('refund_note')} placeholder="Full refund after closing with a vet or medical certificate." />
          </FormField>
        </div>
        <ul className="mt-3 list-disc space-y-0.5 pl-5 text-[13px] text-faint">
          {refundLines({ closes_at: true, before_pct: Number(form.refund_before), after_pct: Number(form.refund_after), note: form.refund_note.trim() }, toCents(form.office_fee) || 0)
            .map((t) => <li key={t}>{t}</li>)}
        </ul>
        </section>
        <section className="min-w-0 border-t border-line pt-5 order-5 xl:col-span-2" id="payments">
          <h3 className={`${H2} mb-1`}>How riders pay</h3>
          <p className="mb-3 text-[13px] text-muted">Card payments go straight to your own Stripe account, EQEvents never holds the money. Bank transfers you tick off yourself when they arrive.</p>
          <div className="grid gap-x-10 gap-y-6 xl:grid-cols-2">
            <div className="min-w-0">
              <span className="flex items-center gap-3 text-[13px] font-semibold text-body">
                <Switch on={form.pay_card} onFlip={() => setForm((f) => ({ ...f, pay_card: !f.pay_card }))} label="Take card payments" /> Card (Stripe)
              </span>
              <div className="mt-3 rounded border border-line p-3 text-[13px]" aria-live="polite">
                {!stripe && <p className="text-muted">Checking your Stripe account…</p>}
                {stripe?.error && <p className="text-blood">{stripe.error}</p>}
                {stripe && !stripe.error && stripe.charges_enabled && <p className="text-moss">Stripe is connected for {stripe.organizer_name}. Card payments are paid out to you by Stripe.</p>}
                {stripe && !stripe.error && !stripe.charges_enabled && (
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="min-w-0 flex-1 text-muted">{stripe.connected ? 'Finish setting up your Stripe account to take cards.' : 'Connect your Stripe account to take cards. Until then riders can only pay by bank transfer.'}</p>
                    <button type="button" className={BTN} disabled={!!busy} onClick={connectStripe}>{busy === 'connect' ? 'Opening Stripe…' : stripe.connected ? 'Continue with Stripe' : 'Connect Stripe'}</button>
                  </div>
                )}
              </div>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                <FormField label="Card fee (%)" optional hint="Added to the rider's total when they pay by card. Stripe charges you about 3%.">
                  <input inputMode="decimal" className={FIELD} value={form.card_fee_pct} onChange={set('card_fee_pct')} placeholder="3" />
                </FormField>
                <FormField label="Plus fixed (NZ$)" optional hint="For example 0.30.">
                  <input inputMode="decimal" className={FIELD} value={form.card_fee_fixed} onChange={set('card_fee_fixed')} placeholder="0.30" />
                </FormField>
              </div>
            </div>
            <div className="min-w-0">
              <span className="flex items-center gap-3 text-[13px] font-semibold text-body">
                <Switch on={form.pay_bank} onFlip={() => setForm((f) => ({ ...f, pay_bank: !f.pay_bank }))} label="Take bank transfers" /> Bank transfer
              </span>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                <FormField label="Account name" required={form.pay_bank}>
                  <input className={FIELD} value={form.bank_account_name} maxLength={120} onChange={set('bank_account_name')} disabled={!form.pay_bank} />
                </FormField>
                <FormField label="Account number" required={form.pay_bank}>
                  <input className={FIELD} value={form.bank_account_number} maxLength={60} onChange={set('bank_account_number')} placeholder="12-3456-7890123-00" disabled={!form.pay_bank} />
                </FormField>
                <FormField label="Note for riders" optional wide hint="The entry reference is shown as the payment reference.">
                  <input className={FIELD} value={form.bank_note} maxLength={300} onChange={set('bank_note')} disabled={!form.pay_bank} />
                </FormField>
                <FormField label="Hold places for (days)" hint="Unpaid transfers lose their places after this. Mark them paid in Entries.">
                  <input type="number" inputMode="numeric" min={1} max={14} className={FIELD} value={form.bank_hold_days} onChange={set('bank_hold_days')} disabled={!form.pay_bank} />
                </FormField>
              </div>
            </div>
          </div>
        </section>
        <section className="min-w-0 border-t border-line pt-5 order-5 xl:col-span-2">
          <h3 className={`${H2} mb-1`}>For riders</h3>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <FormField label="Contact email" optional>
            <input type="email" className={FIELD} value={form.contact_email} maxLength={200} onChange={set('contact_email')} placeholder="office@yourshow.nz" />
          </FormField>
          <FormField label="Show information" optional wide hint="Shown at the top of the entry form.">
            <textarea className={AREA} rows={3} maxLength={2000} value={form.info} onChange={set('info')} placeholder="Official ESNZ show. Stabling is compulsory for horses staying overnight." />
          </FormField>
        </div>
        </section>
        <div className="flex flex-wrap items-center gap-4 order-6 xl:col-span-2">
          <p role={err ? 'alert' : 'status'} className={`text-[13px] ${err ? 'text-blood' : busy === 'settings' ? 'text-muted' : 'text-moss'}`}>
            {err || (busy === 'settings' ? 'Saving…' : msg || 'Changes save by themselves.')}
          </p>
        </div>
      </form>
      <section className="min-w-0 border-t border-line pt-5 order-4">
        <h3 className={`${H2} mb-1`}>Extras</h3>
        <p className="mb-3 text-[13px] text-muted">Added per horse, like stabling or a ground fee. HC (non-competing) starts are set per class in the programme.</p>
        <ul className="mb-4 divide-y divide-rowline">
          {!extras.length && <li className="py-2 text-[13px] text-muted">No extras yet.</li>}
          {extras.map((x) => (
            <li key={x.id} className="flex items-center gap-3 py-2">
              <span className="min-w-0 flex-1 text-[13px]">
                <span className="block font-semibold text-body [overflow-wrap:anywhere]">{x.name}{x.required && <span className="ml-2 font-normal text-muted">required</span>}</span>
                <span className="block text-muted [overflow-wrap:anywhere]">{x.note || ' '}</span>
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
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <label className="flex cursor-pointer items-center gap-2 text-[13px] text-muted">
              <input type="checkbox" className="h-4 w-4 accent-white" checked={extra.required} onChange={() => setExtra((f) => ({ ...f, required: !f.required }))} />
              Required for every entry
            </label>
            <button className={`${BTN} ml-auto`} disabled={!!busy}>{busy === 'extra' ? 'Adding…' : 'Add extra'}</button>
          </div>
        </form>
      </section>
    </div>
  );
}
