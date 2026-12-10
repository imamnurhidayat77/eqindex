'use client';
// Public: one entry, opened from the link after paying (or the email). Shows
// paid / not paid, lets the rider pay again after going back from Stripe,
// and checks with Stripe directly when the payment is not showing yet. A paid
// rider can withdraw from a class that has not started and change horse
// (when the show does not charge for changes).
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { API } from '../../../../lib/api';
import { BTN, BTN_PRIMARY, CARD, H1 } from '../../../../lib/tokens';
import { fmtDay } from '../../../../lib/dates';
import { money, refundEstimate, refundLines } from '../../../../lib/live.mjs';
import { FIELD } from '../../../../components/AdminForm';
import { QrCode, TicketClasses, TicketItems } from '../../../../components/EntryTicket';
import { checkinPath } from '../../../../lib/qr-svg.mjs';
import MediaPrebook from '../../../../components/MediaPrebook';

// Right after Stripe sends the rider back, the webhook may still be on its way.
const CHECK_AFTER_RETURN_MS = 2500;
const fmtWhen = (iso) => new Date(iso).toLocaleString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export default function EntryOrder() {
  const { ref } = useParams();
  const search = useSearchParams();
  const token = search.get('t') || '';
  const justPaid = search.get('paid') === '1';
  const justBooked = search.get('media') === '1';
  const [o, setO] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const q = `?t=${encodeURIComponent(token)}`;

  async function load() {
    const r = await fetch(`${API}/entries/orders/${encodeURIComponent(ref)}${q}`, { cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Entry not found');
    setO(j.data);
    return j.data;
  }
  const [confirming, setConfirming] = useState(null); // class id about to be withdrawn
  const [horse, setHorse] = useState(null); // new horse name while editing
  async function post(path, body) {
    const r = await fetch(`${API}/entries/orders/${encodeURIComponent(ref)}/${path}${q}`, {
      method: 'POST', ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'That did not work, try again');
    return j.data;
  }
  async function check() {
    setBusy('check'); setErr('');
    try { await post('check'); await load(); } catch (x) { setErr(x.message); }
    setBusy('');
  }
  async function change(key, path, body, done) {
    setBusy(key); setErr('');
    try { await post(path, body); await load(); done?.(); } catch (x) { setErr(x.message); }
    setBusy('');
  }
  async function pay() {
    setBusy('pay'); setErr('');
    try { window.location.assign((await post('pay')).url); } catch (x) { setErr(x.message); setBusy(''); }
  }
  useEffect(() => {
    let t;
    load().then((d) => {
      if (justPaid && d.status === 'pending') t = setTimeout(check, CHECK_AFTER_RETURN_MS);
      // Back from the EQMedia checkout: its webhook may still be on its way.
      else if (justBooked && !d.media?.bookings?.length) t = setTimeout(() => load().catch(() => {}), CHECK_AFTER_RETURN_MS);
    })
      .catch((x) => setErr(x.message));
    return () => clearTimeout(t);
  }, [ref]);

  if (!o) {
    return (
      <main className="max-w-2xl mx-auto px-4 md:px-7 py-8">
        {err ? <section className={CARD}><p role="alert" className="text-[14px] text-muted">{err}</p></section> : <p className="text-[13px] text-muted">Loading…</p>}
      </main>
    );
  }
  const paid = o.status === 'paid';
  const byBank = o.status === 'pending' && o.method === 'bank';
  const cardFeeNow = o.card_fee_cents || 0;
  // What is still to pay: a whole cart is paid at once, through any of its entries.
  const owing = o.cart ? o.to_pay_cents + o.cart_card_fee_cents : o.total_cents + cardFeeNow;
  const open = o.classes.filter((c) => c.class_status === 'scheduled' && !c.scratched);
  const canChangeHorse = paid && open.length > 0 && !(o.change_fee_cents > 0);
  return (
    <main className="max-w-2xl mx-auto px-4 md:px-7 py-8">
      <p className="text-[13px] text-muted">Entry {o.ref}</p>
      <h1 className={`${H1} [overflow-wrap:anywhere]`}>{o.event_name}</h1>
      <div role="status" className={`my-5 rounded-lg border px-4 py-3 text-[14px] ${paid ? 'border-moss/40 bg-greenbg' : 'border-ember/40 bg-emberbg'}`}>
        {paid
          ? <><b className="text-moss">You're entered.</b> <span className="text-muted">{o.total_cents ? `Paid ${money(o.total_cents + cardFeeNow)}. ` : ''}Your name is on the start list of each class below.</span></>
          : byBank
            ? <><b className="text-ember">Waiting for your bank transfer.</b> <span className="text-muted">Your places are held until {fmtWhen(o.bank.pay_by)}. You are on the start list once the show office sees your payment.</span></>
            : <><b className="text-ember">Not paid yet.</b> <span className="text-muted">{justPaid ? 'Checking your payment…' : 'Your entry counts once it is paid.'}</span></>}
      </div>
      {paid && o.ticket && (
        <section className={CARD} aria-labelledby="ticket-title">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <QrCode text={`${window.location.origin}${checkinPath(o.ref)}`} label={`Ticket QR code for entry ${o.ref}`} />
            <div className="min-w-0">
              <h2 id="ticket-title" className="text-[15px] font-semibold">Your ticket</h2>
              <p className="mt-1 font-mono text-[22px] tracking-wide text-white">{o.ref}</p>
              <p className="mt-1 [overflow-wrap:anywhere]">{o.rider_name} <span className="text-muted">riding</span> {o.horse_name}</p>
              <p className="mt-2 text-[13px] text-muted">Show this code at the show office when you arrive. Staff scan it to check you in and hand over what you paid for. It holds your entry number only.</p>
              <Link className={`${BTN} mt-3 inline-flex h-10 items-center no-underline`} href={`/enter/order/${encodeURIComponent(o.ref)}/ticket${q}`}>Download ticket (PDF)</Link>
            </div>
          </div>
          <h3 className="mt-5 text-[13px] font-medium text-muted">Your starts</h3>
          <TicketClasses classes={o.ticket.classes} />
          <h3 className="mt-4 text-[13px] font-medium text-muted">Included</h3>
          <TicketItems items={o.ticket.items} />
          <p className="mt-3 text-[12px] text-faint">Start times are estimates and move if the ring runs late. The live page always has the latest.</p>
        </section>
      )}
      {paid && (o.media?.prebook_open || o.media?.bookings?.length > 0) && <MediaPrebook o={o} token={token} justBooked={justBooked} />}
      {byBank && (
        <section className={CARD}>
          <h2 className="mb-2 text-[15px] font-semibold">Pay by bank transfer</h2>
          <dl className="text-[14px]">
            {[['Amount', money(owing)], ['Account name', o.bank.account_name], ['Account number', o.bank.account_number], ['Reference', o.lead_ref]].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 py-1.5"><dt className="text-muted">{k}</dt><dd className="tabular-nums [overflow-wrap:anywhere] text-right">{v}</dd></div>
            ))}
          </dl>
          {o.bank.note && <p className="mt-2 text-[13px] text-muted [overflow-wrap:anywhere]">{o.bank.note}</p>}
          <p className="mt-2 text-[13px] text-faint">Use the reference so the office can match your payment. Keep this page's link to come back.</p>
          {o.rider_paid_at
            ? <p role="status" className="mt-4 border-t border-line pt-3 text-[14px] text-muted"><b className="text-body">You told the show office you paid</b> on {fmtWhen(o.rider_paid_at)}. They check their account and confirm your entry.</p>
            : <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-4">
                <button type="button" className={BTN} disabled={busy === 'sent'} onClick={() => change('sent', 'rider-paid')}>{busy === 'sent' ? 'One moment…' : "I've paid"}</button>
                <span className="text-[13px] text-muted">Tell the show office you sent the transfer.</span>
              </div>}
        </section>
      )}
      {o.cart && (
        <section className={CARD}>
          <h2 className="mb-1 text-[15px] font-semibold">Entered together</h2>
          <p className="mb-2 text-[13px] text-muted">{o.cart.length} riders in one order, paid once.{!paid && ` ${money(owing)} to pay for all of them.`}</p>
          <ul className="divide-y divide-rowline">
            {o.cart.map((x) => (
              <li key={x.ref} className="flex items-center justify-between gap-3 py-2 text-[14px]">
                <span className="min-w-0 [overflow-wrap:anywhere]">{x.rider_name} <span className="text-muted">on</span> {x.horse_name}</span>
                {x.ref === o.ref
                  ? <span className="shrink-0 text-[13px] text-muted">Shown below</span>
                  : <Link className="shrink-0 text-[13px] underline decoration-line underline-offset-4" href={`/enter/order/${x.ref}${q}`}>Open</Link>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className={CARD}>
        <p className="font-semibold [overflow-wrap:anywhere]">{o.rider_name} <span className="font-normal text-muted">riding</span> {o.horse_name}</p>
        <ul className="mt-3 divide-y divide-rowline">
          {o.classes.map((c) => (
            <li key={c.id} className="py-2.5">
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0">
                  <span className={`block [overflow-wrap:anywhere] ${c.scratched ? 'text-muted line-through' : ''}`}>{c.name}{c.hc ? ' (HC)' : ''}{c.late ? ' · late entry' : ''}</span>
                  <span className="block text-[13px] text-muted">
                    {c.scratched ? `Withdrawn${c.refund_due_cents ? ` · ${money(c.refund_due_cents)} credit` : ''}` : `${fmtDay(c.class_date)}${c.starts_at ? ` · starts ${c.starts_at}` : ''}`}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-3">
                  <span className="tabular-nums text-muted">{money(c.fee_cents)}</span>
                  {paid && !c.scratched && <Link className="text-[13px] underline decoration-line underline-offset-4" href={`/live/${c.id}`}>Start list</Link>}
                  {paid && !c.scratched && c.class_status === 'scheduled' && confirming !== c.id && (
                    <button type="button" className="text-[13px] text-muted underline decoration-line underline-offset-4 hover:text-white cursor-pointer" onClick={() => setConfirming(c.id)}>Withdraw</button>
                  )}
                </span>
              </div>
              {confirming === c.id && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-card2 px-3 py-2.5 text-[13px]">
                  <span className="text-body">
                    Withdraw from {c.name}? {refundEstimate(c.fee_cents, o.refund) ? `You get ${money(refundEstimate(c.fee_cents, o.refund))} back under the show's policy.` : 'No refund under the show\'s policy now.'} This cannot be undone online.
                  </span>
                  <span className="flex gap-2">
                    <button type="button" className={BTN} onClick={() => setConfirming(null)} disabled={!!busy}>Keep</button>
                    <button type="button" className={`${BTN} border-blood/60 text-white`} disabled={!!busy}
                      onClick={() => change(`w${c.id}`, 'withdraw', { class_id: c.id }, () => setConfirming(null))}>{busy === `w${c.id}` ? 'Withdrawing…' : 'Yes, withdraw'}</button>
                  </span>
                </div>
              )}
            </li>
          ))}
          {o.extras.map((x) => (
            <li key={x.id} className="flex items-center justify-between gap-3 py-2.5">
              <span className="min-w-0 [overflow-wrap:anywhere]">{x.name}</span>
              <span className="shrink-0 tabular-nums text-muted">{money(x.price_cents)}</span>
            </li>
          ))}
          {o.office_fee_cents > 0 && (
            <li className="flex items-center justify-between gap-3 py-2.5">
              <span className="min-w-0">Office fee</span>
              <span className="shrink-0 tabular-nums text-muted">{money(o.office_fee_cents)}</span>
            </li>
          )}
        </ul>
        {cardFeeNow > 0 && (
          <p className="mt-3 flex justify-between border-t border-line pt-3 text-[14px]"><span className="text-muted">Card fee</span><span className="tabular-nums">{money(cardFeeNow)}</span></p>
        )}
        <p className={`${cardFeeNow > 0 ? 'mt-1' : 'mt-3 border-t border-line pt-3'} flex justify-between text-[14px]`}><span className="text-muted">Total</span><b className="tabular-nums">{money(o.total_cents + cardFeeNow)}</b></p>
        {o.refunded_cents > 0 && <p className="mt-1 flex justify-between text-[14px]"><span className="text-muted">Refunded</span><span className="tabular-nums text-moss">{money(o.refunded_cents)}</span></p>}
        {paid && o.total_cents > 0 && (
          <p className="mt-3 text-right text-[13px]">
            <Link className="underline decoration-line underline-offset-4" href={`/enter/order/${encodeURIComponent(o.ref)}/receipt${q}`}>{o.invoice?.gst_number ? 'Tax invoice' : 'Receipt'}</Link>
          </p>
        )}
      </section>
      {canChangeHorse && (
        <section className={CARD}>
          {horse === null ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[14px] text-muted">Riding another horse? Change it for every class that has not started.</p>
              <button type="button" className={BTN} onClick={() => setHorse('')}>Change horse</button>
            </div>
          ) : (
            <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); change('horse', 'horse', { horse_name: horse }, () => setHorse(null)); }}>
              <label className="min-w-[12rem] flex-1 text-[13px] text-muted">New horse
                <input className={`${FIELD} mt-1`} value={horse} maxLength={120} autoFocus onChange={(e) => setHorse(e.target.value)} placeholder={o.horse_name} />
              </label>
              <button type="button" className={BTN} onClick={() => setHorse(null)} disabled={busy === 'horse'}>Cancel</button>
              <button className={BTN_PRIMARY} disabled={busy === 'horse' || horse.trim().length < 2}>{busy === 'horse' ? 'Saving…' : 'Save horse'}</button>
            </form>
          )}
        </section>
      )}
      {err && <p role="alert" className="mb-3 text-[14px] text-blood">{err}</p>}
      {!paid && byBank && o.can_pay_card && (
        <div className="flex flex-wrap items-center gap-3">
          <button className={`${BTN} h-11 px-5`} onClick={pay} disabled={!!busy}>{busy === 'pay' ? 'One moment…' : `Pay by card instead (${money(o.to_pay_cents + o.card_fee_if_card_cents)})`}</button>
          {o.card_fee_if_card_cents > 0 && <span className="text-[13px] text-muted">Includes a card fee of {money(o.card_fee_if_card_cents)}.</span>}
        </div>
      )}
      {!paid && !byBank && (
        <div className="flex flex-wrap gap-2">
          <button className={`${BTN_PRIMARY} h-11 px-5`} onClick={pay} disabled={!!busy}>{busy === 'pay' ? 'One moment…' : `Pay ${money(owing)}`}</button>
          <button className={`${BTN} h-11`} onClick={check} disabled={!!busy}>{busy === 'check' ? 'Checking…' : 'Already paid? Check payment'}</button>
        </div>
      )}
      {paid && (
        <div className="mt-6 text-[13px] text-muted">
          <p>
            Need another change? {o.contact_email ? <>Email <a className="underline decoration-line underline-offset-4" href={`mailto:${o.contact_email}`}>{o.contact_email}</a></> : 'Contact the show office'}
            {o.change_fee_cents > 0 ? `. Changes after entries close cost ${money(o.change_fee_cents)} each.` : '.'}
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">{refundLines(o.refund, o.office_fee_cents).map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
      )}
      <p className="mt-3 text-[12px] text-faint">Keep this page's link: it is how you get back to your entry.</p>
    </main>
  );
}
