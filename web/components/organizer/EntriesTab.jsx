'use client';
// Entries (ESNZ spec 6.1 step 7): every entry of the show with filters, the
// office actions (take a late or on-the-day entry, mark paid in cash or by
// bank, cancel an unpaid entry, scratch from a class, move to another class)
// and a CSV export. Paid entries are on the start lists already.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BTN, BTN_PRIMARY, CARD } from '../../lib/admin-tokens';
import { AREA, FIELD, FormField } from '../AdminForm';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import Dropdown from '../Dropdown';
import Modal, { BTN_OUTLINE, ConfirmDialog } from '../Modal';
import { fmtDay, nzDateTime } from '../../lib/dates';
import { money } from '../../lib/live.mjs';
import { METHOD_LABEL, csvName, entryCounts, filterEntries, programme, refundableOf, toCsv } from '../../lib/organizer.mjs';
import { Note, downloadCsv } from './bits';

const FILTERS = [['all', 'All'], ['paid', 'Paid'], ['unpaid', 'Not paid'], ['office', 'Office'], ['cancelled', 'Cancelled']];
const PAY_OPTIONS = [['cash', 'Cash'], ['bank', 'Bank transfer'], ['free', 'Free (waived)']];
const ACTION = 'text-[13px] text-body hover:text-white cursor-pointer disabled:opacity-50';

export default function EntriesTab({ view, reload }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [orders, setOrders] = useState(null);
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [paying, setPaying] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const [moving, setMoving] = useState(null);
  const [refunding, setRefunding] = useState(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState({});
  const base = `${live.api}/events/${view.show.id}`;

  const load = useCallback(async () => {
    try { setOrders(await call(`${base}/entries`)); } catch (e) { setMsg({ err: e.message }); setOrders([]); }
  }, [base]);
  useEffect(() => { load(); }, [load]);

  async function act(key, path, body, ok) {
    setBusy(key); setMsg({});
    try {
      await call(`${base}/orders/${path}`, { method: 'POST', body: JSON.stringify(body || {}) });
      setMsg({ ok }); await load(); reload();
      return true;
    } catch (e) { setMsg({ err: e.message }); return false; }
    finally { setBusy(''); }
  }

  const shown = useMemo(() => filterEntries(orders, filter, q), [orders, filter, q]);
  const counts = entryCounts(orders);

  function exportCsv() {
    const csv = toCsv([
      ['ref', 'Entry'], ['status', 'Status'], [(o) => METHOD_LABEL[o.payment_method] || '', 'Paid by'], ['source', 'Source'],
      ['rider_name', 'Rider'], ['horse_name', 'Horse'], ['email', 'Email'], ['phone', 'Phone'],
      [(o) => o.classes.map((c) => `${c.class_no ? `${c.class_no} ` : ''}${c.name}${c.hc ? ' (HC)' : ''}${c.late ? ' (late)' : ''}${c.scratched ? ' (scratched)' : ''}`).join('; '), 'Classes'],
      [(o) => ((o.classes.reduce((sum, c) => sum + (c.scratched ? c.refund_due_cents || 0 : 0), 0)) / 100).toFixed(2), 'Credit due NZD'],
      [(o) => o.extras.map((x) => x.name).join('; '), 'Extras'], [(o) => (o.total_cents / 100).toFixed(2), 'Total NZD'],
      [(o) => (o.paid_at ? nzDateTime(o.paid_at) : ''), 'Paid at'], ['note', 'Note'],
    ], shown);
    downloadCsv(csvName(view.show.name, 'entries', filter !== 'all' && filter), csv);
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Entry filter" className="flex flex-wrap gap-2">
          {FILTERS.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}
              className={`border px-3 py-1.5 text-[13px] cursor-pointer transition-colors duration-150 ease-out ${filter === k ? 'border-white text-white' : 'border-line text-muted hover:text-white'}`}>
              {label} <span className="tabular-nums text-faint">{counts[k]}</span>
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <button className={BTN} onClick={exportCsv} disabled={!shown.length}>Export CSV</button>
          <button className={`${BTN_PRIMARY} h-10 px-5 text-[14px]`} onClick={() => setAdding(true)}>Add entry</button>
        </div>
      </div>
      <input className={`${FIELD} mt-4 w-full max-w-md`} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search rider, horse, email or entry number" aria-label="Search entries" />
      <div className="mt-3"><Note ok={msg.ok} err={msg.err} /></div>

      <div className={`${CARD} mt-4 !p-0`}>
        {orders === null && <p className="p-8 text-center text-muted">Loading…</p>}
        {orders?.length === 0 && <p className="p-8 text-center text-muted">No entries yet. Online entries appear here as riders pay, office entries when you add them.</p>}
        {orders?.length > 0 && !shown.length && <p className="p-8 text-center text-muted">No entries match.</p>}
        <ul className="divide-y divide-line">
          {shown.map((o) => (
            <li key={o.ref} className="px-5 py-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[15px] text-white [overflow-wrap:anywhere]">{o.rider_name}<span className="text-muted"> · {o.horse_name}</span></p>
                  <p className="mt-0.5 text-[12px] text-muted [overflow-wrap:anywhere]">
                    {o.ref} · {o.source === 'office' ? 'Office' : 'Online'} · {nzDateTime(o.created_at)}{o.email ? ` · ${o.email}` : ''}{o.phone ? ` · ${o.phone}` : ''}
                  </p>
                  {o.note && <p className="mt-1 text-[12px] text-muted">Note: {o.note}</p>}
                </div>
                <div className="text-right">
                  <p className="tabular-nums text-white">{money(o.total_cents)}</p>
                  <PayState o={o} />
                </div>
              </div>
              <ul className="mt-3 flex flex-wrap gap-2">
                {o.classes.map((c) => (
                  <li key={c.id} className={`flex items-center gap-2 border px-2.5 py-1 text-[13px] ${c.scratched ? 'border-line text-faint' : 'border-line text-body'}`}>
                    <span className={c.scratched ? 'line-through' : ''}>{c.class_no ? `${c.class_no}. ` : ''}{c.name}{c.hc ? ' (HC)' : ''}{c.late ? <span className="ml-1 text-ember">late</span> : null}{c.start_order && !c.scratched ? <span className="ml-1 text-faint no-underline">#{c.start_order}</span> : null}</span>
                    {c.scratched && c.refund_due_cents != null && <span className="text-[12px] text-ember">credit {money(c.refund_due_cents)}</span>}
                    {o.status !== 'cancelled' && !c.scored && (
                      <span className="flex gap-2 no-underline [text-decoration:none]">
                        {o.status === 'paid' && (
                          <button className="text-[12px] text-muted hover:text-white cursor-pointer" disabled={!!busy}
                            onClick={() => act(`${o.ref}${c.id}`, `${o.ref}/scratch`, { class_id: c.id, scratched: !c.scratched }, c.scratched ? 'Back on the start list.' : `Scratched from ${c.name}. Credit due under your refund policy is shown on the class.`)}>
                            {busy === `${o.ref}${c.id}` ? (c.scratched ? 'Restoring…' : 'Scratching…') : c.scratched ? 'Restore' : 'Scratch'}
                          </button>
                        )}
                        {!c.scratched && <button className="text-[12px] text-muted hover:text-white cursor-pointer" onClick={() => setMoving({ o, from: c })}>Move</button>}
                      </span>
                    )}
                  </li>
                ))}
                {o.extras.map((x) => <li key={x.name} className="border border-dashed border-line px-2.5 py-1 text-[13px] text-muted">{x.name}</li>)}
              </ul>
              {o.status === 'paid' && (refundableOf(o) > 0 || o.refunded_cents > 0) && (
                <div className="mt-3 flex flex-wrap items-center gap-4 text-[13px]">
                  {o.refunded_cents > 0 && <span className="text-moss">Refunded {money(o.refunded_cents)}</span>}
                  {refundableOf(o) > 0 && <button className={ACTION} onClick={() => setRefunding(o)}>Refund {money(refundableOf(o))}</button>}
                </div>
              )}
              {o.status === 'pending' && (
                <div className="mt-3 flex gap-4">
                  <button className={ACTION} onClick={() => setPaying(o)}>Mark paid</button>
                  <button className={`${ACTION} text-muted hover:text-blood`} onClick={() => setCancelling(o)}>Cancel entry</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>

      {adding && <OfficeEntry view={view} onClose={() => setAdding(false)} onSaved={async (ref) => { setAdding(false); setMsg({ ok: `Entry ${ref} added.` }); await load(); reload(); }} />}
      {paying && <PayDialog o={paying} busy={busy === paying.ref} onClose={() => setPaying(null)}
        onPay={async (method) => { if (await act(paying.ref, `${paying.ref}/paid`, { method }, `${paying.ref} marked paid. The rider is on the start lists.`)) setPaying(null); }} />}
      {cancelling && (
        <ConfirmDialog title={`Cancel ${cancelling.ref}?`} body={`${cancelling.rider_name} on ${cancelling.horse_name} loses the held places. This cannot be undone.`}
          confirmLabel="Cancel entry" busy={busy === cancelling.ref} onCancel={() => setCancelling(null)}
          onConfirm={async () => { await act(cancelling.ref, `${cancelling.ref}/cancel`, {}, 'Entry cancelled.'); setCancelling(null); }} />
      )}
      {refunding && <RefundDialog o={refunding} busy={busy === `r${refunding.ref}`} onClose={() => setRefunding(null)}
        onRefund={async (body) => { if (await act(`r${refunding.ref}`, `${refunding.ref}/refund`, body, `Refund of ${money(body.amount_cents)} recorded for ${refunding.ref}.`)) setRefunding(null); }} />}
      {moving && <MoveDialog view={view} moving={moving} busy={busy === 'move'} onClose={() => setMoving(null)}
        onMove={async (to) => { if (await act('move', `${moving.o.ref}/move`, { from_class_id: moving.from.id, to_class_id: to }, 'Moved. The rider goes to the end of the new start list.')) setMoving(null); }} />}
    </>
  );
}

function PayState({ o }) {
  if (o.status === 'paid') return <p className="text-[12px] text-moss">Paid · {METHOD_LABEL[o.payment_method] || 'Card (online)'}</p>;
  if (o.status === 'cancelled') return <p className="text-[12px] text-faint">Cancelled</p>;
  return <p className="text-[12px] text-ember">{o.payment_method === 'bank' ? (o.rider_paid_at ? `Rider says paid ${new Date(o.rider_paid_at).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' })}, check your account` : 'Waiting for bank transfer') : 'Not paid'}{o.hold_expired ? ' · places released' : ''}</p>;
}

// Card payments go back through Stripe (to the rider's card, 5 to 10 days).
// Cash and bank entries: the office pays back by hand and records it here.
function RefundDialog({ o, busy, onClose, onRefund }) {
  const [amount, setAmount] = useState((refundableOf(o) / 100).toFixed(2));
  const [note, setNote] = useState('');
  const card = !o.payment_method || o.payment_method === 'stripe';
  const cents = Math.round(Number(amount) * 100);
  const max = o.total_cents - (o.refunded_cents || 0);
  const bad = !Number.isFinite(cents) || cents <= 0 || cents > max;
  return (
    <Modal title={`Refund ${o.ref}`} sub={`${o.rider_name} on ${o.horse_name} · paid ${money(o.total_cents)}${o.refunded_cents ? `, ${money(o.refunded_cents)} refunded` : ''}`} onClose={onClose}
      footer={<>
        <button type="button" className={BTN_OUTLINE} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={BTN_PRIMARY} disabled={busy || bad} onClick={() => onRefund({ amount_cents: cents, note })}>
          {busy ? 'Refunding…' : card ? `Refund ${bad ? '' : money(cents)} to card` : `Record ${bad ? '' : money(cents)} paid back`}
        </button>
      </>}>
      <p className="mb-4 text-[13px] text-muted">
        {card ? 'Stripe sends the money back to the rider\'s card. It shows on their statement in 5 to 10 days and cannot be undone.'
          : `Paid by ${METHOD_LABEL[o.payment_method] || 'hand'}: pay the rider back yourself, then record it here.`}
      </p>
      <FormField label="Amount (NZ$)" hint={`The credit from scratches is filled in. At most ${money(max)}.`}>
        <input inputMode="decimal" className={FIELD} value={amount} onChange={(e) => setAmount(e.target.value)} />
      </FormField>
      <div className="mt-3">
        <FormField label="Note" optional>
          <input className={FIELD} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Vet certificate, withdrew before closing" />
        </FormField>
      </div>
    </Modal>
  );
}

function PayDialog({ o, busy, onClose, onPay }) {
  const [method, setMethod] = useState(o.payment_method === 'bank' ? 'bank' : 'cash');
  return (
    <Modal title={`Mark ${o.ref} paid`} sub={`${o.rider_name} on ${o.horse_name} · ${money(o.total_cents)}`} onClose={onClose}
      footer={<>
        <button type="button" className={BTN_OUTLINE} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={BTN_PRIMARY} onClick={() => onPay(method)} disabled={busy}>{busy ? 'Saving…' : 'Mark paid'}</button>
      </>}>
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-[13px] text-muted">How was it paid?</legend>
        {PAY_OPTIONS.map(([v, label]) => (
          <label key={v} className="flex cursor-pointer items-center gap-3 border border-line px-3 py-2.5 text-[14px] has-[:checked]:border-white">
            <input type="radio" name="method" value={v} checked={method === v} onChange={() => setMethod(v)} className="accent-white" />{label}
          </label>
        ))}
      </fieldset>
    </Modal>
  );
}

function MoveDialog({ view, moving, busy, onClose, onMove }) {
  const taken = new Set(moving.o.classes.map((c) => c.id));
  const options = view.classes.filter((c) => !taken.has(c.id) && c.status !== 'official')
    .map((c) => ({ value: c.id, label: `${fmtDay(c.class_date)} · ${c.class_no ? `${c.class_no}. ` : ''}${c.name}` }));
  const [to, setTo] = useState('');
  return (
    <Modal title={`Move ${moving.o.rider_name}`} sub={`From ${moving.from.name}. The fee already paid stays as it is.`} onClose={onClose}
      footer={<>
        <button type="button" className={BTN_OUTLINE} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={BTN_PRIMARY} onClick={() => onMove(to)} disabled={busy || !to}>{busy ? 'Moving…' : 'Move'}</button>
      </>}>
      <FormField label="Move to">
        <Dropdown block searchable variant="input" value={to} placeholder="Pick a class" ariaLabel="Class to move to" options={options} onSelect={(o) => setTo(o.value)} />
      </FormField>
    </Modal>
  );
}

// Late or on-the-day entry taken by the show office.
function OfficeEntry({ view, onClose, onSaved }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [form, setForm] = useState({ rider_name: '', horse_name: '', email: '', phone: '', note: '', payment: 'cash' });
  const [classIds, setClassIds] = useState([]);
  const [extras, setExtras] = useState([]);
  const [extraIds, setExtraIds] = useState([]);
  const [hcIds, setHcIds] = useState([]);
  const [officeFee, setOfficeFee] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    call(`${live.api}/events/${view.show.id}/setup`).then((d) => {
      setExtras(d.extras.filter((x) => x.active));
      setOfficeFee(d.settings?.office_fee_cents || 0);
    }).catch(() => setExtras([]));
  }, []);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggle = (list, setList, id) => setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const open = view.classes.filter((c) => c.status !== 'official');
  const fee = (c) => (hcIds.includes(c.id) && c.hc_fee_cents != null ? c.hc_fee_cents : c.entry_fee_cents || 0);
  const total = classIds.length ? open.filter((c) => classIds.includes(c.id)).reduce((s, c) => s + fee(c), 0)
    + extras.filter((x) => x.required || extraIds.includes(x.id)).reduce((s, x) => s + x.price_cents, 0) + officeFee : 0;

  async function save() {
    setBusy(true); setErr('');
    try {
      const { ref } = await call(`${live.api}/events/${view.show.id}/office-entries`, {
        method: 'POST', body: JSON.stringify({ ...form, class_ids: classIds, extra_ids: extraIds, hc_class_ids: hcIds.filter((id) => classIds.includes(id)) }),
      });
      await onSaved(ref);
    } catch (e) { setErr(e.message); setBusy(false); }
  }

  return (
    <Modal wide title="Add entry" sub="Late, phone or on-the-day entry. Goes on the start lists as soon as it is paid. Place limits do not apply." onClose={onClose}
      footer={<>
        <span className="mr-auto self-center text-[14px] tabular-nums text-white">Total {money(total)}{officeFee > 0 && classIds.length ? <span className="ml-2 text-[12px] text-muted">incl. office fee {money(officeFee)}</span> : null}</span>
        <button type="button" className={BTN_OUTLINE} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={BTN_PRIMARY} onClick={save} disabled={busy || !classIds.length}>{busy ? 'Saving…' : 'Add entry'}</button>
      </>}>
      <div className="grid gap-4 md:grid-cols-2">
        <FormField label="Rider" required><input className={FIELD} value={form.rider_name} onChange={set('rider_name')} maxLength={120} /></FormField>
        <FormField label="Horse" required><input className={FIELD} value={form.horse_name} onChange={set('horse_name')} maxLength={120} /></FormField>
        <FormField label="Email" optional><input type="email" className={FIELD} value={form.email} onChange={set('email')} maxLength={200} /></FormField>
        <FormField label="Phone" optional><input className={FIELD} value={form.phone} onChange={set('phone')} maxLength={40} inputMode="tel" /></FormField>
        <FormField label="Payment">
          <Dropdown block variant="input" value={form.payment} ariaLabel="Payment"
            options={[...PAY_OPTIONS, ['unpaid', 'Not paid yet']].map(([value, label]) => ({ value, label }))}
            onSelect={(o) => setForm((f) => ({ ...f, payment: o.value }))} />
        </FormField>
        <FormField label="Note" optional><input className={FIELD} value={form.note} onChange={set('note')} maxLength={300} placeholder="Paid at the secretary's tent" /></FormField>
      </div>
      <p className="mt-6 text-[13px] font-medium text-body">Classes</p>
      <div className="mt-2 max-h-72 overflow-y-auto border border-line">
        {programme(open).map((d) => (
          <div key={d.day}>
            <p className="eyebrow bg-card2 px-3 py-2">{fmtDay(d.day)}</p>
            {d.rings.flatMap((r) => r.classes).map((c) => (
              <label key={c.id} className="flex cursor-pointer items-center justify-between gap-3 border-t border-line px-3 py-2 text-[14px]">
                <span className="flex items-center gap-3">
                  <input type="checkbox" checked={classIds.includes(c.id)} onChange={() => toggle(classIds, setClassIds, c.id)} className="accent-white" />
                  {c.class_no ? `${c.class_no}. ` : ''}{c.name}<span className="text-[12px] text-muted">{c.ring || ''}</span>
                </span>
                <span className="flex items-center gap-3">
                  {c.hc_allowed && classIds.includes(c.id) && (
                    <span role="presentation" onClick={(e) => e.stopPropagation()} className="flex items-center gap-1.5 text-[12px] text-muted">
                      <input type="checkbox" aria-label={`Ride ${c.name} HC`} checked={hcIds.includes(c.id)} onChange={() => toggle(hcIds, setHcIds, c.id)} className="accent-white" />HC
                    </span>
                  )}
                  <span className="tabular-nums text-muted">{c.entry_fee_cents == null ? 'No fee' : money(fee(c))}</span>
                </span>
              </label>
            ))}
          </div>
        ))}
      </div>
      {extras.length > 0 && (
        <>
          <p className="mt-5 text-[13px] font-medium text-body">Extras</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {extras.map((x) => (
              <label key={x.id} className="flex cursor-pointer items-center justify-between gap-3 border border-line px-3 py-2 text-[14px]">
                <span className="flex items-center gap-3">
                  <input type="checkbox" checked={x.required || extraIds.includes(x.id)} disabled={x.required} onChange={() => toggle(extraIds, setExtraIds, x.id)} className="accent-white" />
                  {x.name}{x.required && <span className="text-[12px] text-muted">required</span>}
                </span>
                <span className="tabular-nums text-muted">{money(x.price_cents)}</span>
              </label>
            ))}
          </div>
        </>
      )}
      <div className="mt-4"><Note err={err} /></div>
    </Modal>
  );
}
