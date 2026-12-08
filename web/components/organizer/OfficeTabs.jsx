'use client';
// Communications, Finance and Close (ESNZ spec 6.1 steps 7 and 8).
// Communications: notices riders see on the show page and the live page.
// Finance: money in by payment method, still owed, per class and extra.
// Close: what still blocks closing, then close the show with a note.
import { useEffect, useState } from 'react';
import { AREA, FormField } from '../AdminForm';
import { BTN, BTN_PRIMARY, CARD } from '../../lib/admin-tokens';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import Switch from '../Switch';
import { useConfirm } from '../useConfirm';
import { fmtDay, nzDateTime } from '../../lib/dates';
import { METHOD_LABEL, csvName, nzd, toCsv } from '../../lib/organizer.mjs';
import { ordinal } from '../../lib/profile-season.mjs';
import { Note, Stat, SECTION_TITLE, downloadCsv } from './bits';

// ---------------- Communications ----------------

export function CommsTab({ view, reload }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [message, setMessage] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState({});
  const [confirm, confirmDialog] = useConfirm();
  const base = `${live.api}/shows/${view.show.id}/notices`;
  async function run(key, fn, ok) {
    setBusy(key); setMsg({});
    try { await fn(); setMsg({ ok }); await reload(); } catch (e) { setMsg({ err: e.message }); }
    setBusy('');
  }
  // Its own status line, next to its button (not under the notice form).
  const [times, setTimes] = useState(null);
  async function sendTimes() {
    setBusy('times'); setTimes(null);
    try {
      const r = await call(`${live.api}/events/${view.show.id}/email-times`, { method: 'POST' });
      if (!r.sent && !r.failed) setTimes({ err: 'No paid rider with an email has a start yet.' });
      else setTimes(r.failed ? { err: `Sent ${r.sent}, ${r.failed} could not be sent. Try again later.` } : { ok: `Sent to ${r.sent} ${r.sent === 1 ? 'rider' : 'riders'}.` });
    } catch (e) { setTimes({ err: e.message }); }
    setBusy('');
  }
  const post = (e) => {
    e.preventDefault();
    run('post', async () => { await call(base, { method: 'POST', body: JSON.stringify({ message, urgent }) }); setMessage(''); setUrgent(false); }, 'Posted. Riders see it now.');
  };
  return (
    <>
      <p className="mb-6 max-w-2xl text-[14px] leading-relaxed text-muted">
        Notices show at the top of the show page and on every live class page of this show, so riders and spectators see changes straight away:
        a delay, a ring change, a course walk time. {view.orders.paid} paid {view.orders.paid === 1 ? 'entry' : 'entries'} so far.
      </p>
      <form onSubmit={post} className={CARD}>
        <h2 className={`${SECTION_TITLE} mb-4`}>New notice</h2>
        <FormField label="Message" hint={`${message.length}/500`}>
          <textarea className={AREA} rows={3} maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Main arena runs 30 minutes late after the lunch break." required />
        </FormField>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-3 text-[14px]">
            <Switch on={urgent} onFlip={() => setUrgent(!urgent)} label="Urgent" />
            {urgent ? 'Urgent: shown first, in red' : 'Normal'}
          </span>
          <button className={`${BTN_PRIMARY} h-10 px-5 text-[14px]`} disabled={busy === 'post' || !message.trim()}>{busy === 'post' ? 'Posting…' : 'Post notice'}</button>
        </div>
        <div className="mt-3"><Note ok={msg.ok} err={msg.err} /></div>
      </form>
      <div className={CARD}>
        {confirmDialog}
        <p className="eyebrow">Live notices</p>
        {!view.notices.length && <p className="py-6 text-center text-muted">No notices.</p>}
        <ul className="mt-3 divide-y divide-line">
          {view.notices.map((n) => (
            <li key={n.id} className="flex items-start justify-between gap-4 py-3">
              <div className="min-w-0">
                <p className={`text-[14px] ${n.urgent ? 'text-blood' : 'text-body'}`}>{n.urgent && <span className="mr-2 font-semibold uppercase tracking-[0.08em] text-[11px]">Urgent</span>}{n.message}</p>
                <p className="mt-1 text-[12px] text-faint">{nzDateTime(n.created_at)}</p>
              </div>
              <button className="text-[13px] text-muted hover:text-blood cursor-pointer" disabled={busy === n.id}
                onClick={async () => { if (await confirm({ title: 'Take down this notice?', body: 'Riders and spectators stop seeing it at once.', confirmLabel: 'Take down' })) run(n.id, () => call(`${base}/${n.id}`, { method: 'DELETE' }), 'Notice taken down.'); }}>{busy === n.id ? 'Taking down…' : 'Take down'}</button>
            </li>
          ))}
        </ul>
      </div>
      <div className={`${CARD} flex flex-wrap items-center justify-between gap-4`}>
        <div className="min-w-0 max-w-xl">
          <h2 className={SECTION_TITLE}>Email start times</h2>
          <p className="mt-1 text-[13px] text-muted">
            Every paid rider with an email gets their classes, start order and estimated times, with the link to their entry.
            Send it once the start lists are drawn. Riders also get an email when their entry is paid.
          </p>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <button className={`${BTN} h-10 px-5`} disabled={busy === 'times'} onClick={sendTimes}>{busy === 'times' ? 'Sending…' : 'Email riders their times'}</button>
          {times && <p role="status" className={`text-[12px] ${times.err ? 'text-blood' : 'text-moss'}`}>{times.err || times.ok}</p>}
        </div>
      </div>
    </>
  );
}

// ---------------- Finance ----------------

export function FinanceTab({ view }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [fin, setFin] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    call(`${live.api}/shows/${view.show.id}/finance`).then(setFin).catch((e) => setErr(e.message));
  }, [view.show.id]);
  if (!fin) return err ? <Note err={err} /> : <p className="text-muted">Loading…</p>;
  const { orders, totals } = fin;
  const classLabel = (c) => `${c.class_no ? `${c.class_no}. ` : ''}${c.name}`;
  function exportCsv() {
    const rows = [
      ...fin.methods.map((m) => ({ group: 'Paid by', item: METHOD_LABEL[m.method] || m.method, count: m.entries, cents: m.cents })),
      ...fin.classes.map((c) => ({ group: 'Class', item: `${classLabel(c)} (${fmtDay(c.class_date)})`, count: c.paid, cents: c.cents })),
      ...fin.extras.map((x) => ({ group: 'Extra', item: x.name, count: x.sold, cents: x.cents })),
      ...fin.refunds.map((r) => ({ group: 'Refunded', item: METHOD_LABEL[r.method] || 'Recorded by the office', count: r.refunds, cents: -r.cents })),
      { group: 'Total', item: 'Income after refunds', count: '', cents: totals.net_cents },
      { group: 'Total', item: 'GST included (3/23)', count: '', cents: totals.gst_cents },
      ...fin.prizes.flatMap((c) => c.winners.map((w) => ({ group: 'Prize money', item: `${classLabel(c)}: ${ordinal(w.place)} ${w.rider_name} / ${w.horse_name}`, count: '', cents: -w.cents }))),
      { group: 'Still owed', item: 'Unpaid entries', count: orders.unpaid, cents: orders.unpaid_cents },
    ];
    downloadCsv(csvName(view.show.name, 'finance'), toCsv([['group', 'Group'], ['item', 'Item'], ['count', 'Count'], [(r) => (r.cents / 100).toFixed(2), 'NZD']], rows));
  }
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Income" value={nzd(totals.net_cents)} sub={`${orders.paid} paid entries${totals.refunded_cents ? `, ${nzd(totals.refunded_cents)} refunded` : ''}`} />
        <Stat label="GST included" value={nzd(totals.gst_cents)} sub={fin.gst_number ? `GST no. ${fin.gst_number}` : 'Add your GST number under Build'} />
        <Stat label="Prize money" value={nzd(totals.prizes_cents)} sub={fin.prizes.length ? `${fin.prizes.length} ${fin.prizes.length === 1 ? 'class' : 'classes'} with prizes` : 'None set'} />
        <Stat label="Still owed" value={nzd(orders.unpaid_cents)} sub={`${orders.unpaid} unpaid, ${orders.cancelled} cancelled`} />
      </div>
      <div className="mt-6 flex justify-end"><button className={BTN} onClick={exportCsv}>Export CSV</button></div>
      <div className={`${CARD} mt-4`}>
        <p className="eyebrow">By payment method</p>
        <Table rows={fin.methods.map((m) => [METHOD_LABEL[m.method] || m.method, m.entries, nzd(m.cents)])} empty="No payments yet." head={['Method', 'Entries', 'Amount']} />
        {fin.refunds.length > 0 && (
          <Table rows={fin.refunds.map((r) => [r.method === 'stripe' ? 'Refunded to card' : 'Refunded by the office', r.refunds, `−${nzd(r.cents)}`])} head={['Refunds', 'Count', 'Amount']} />
        )}
        <p className="mt-3 text-[12px] text-faint">Card payments arrive through Stripe less Stripe's fee. Cash and bank transfers are what the office recorded. Prices include GST.</p>
      </div>
      <div className={CARD}>
        <p className="eyebrow">By class</p>
        <Table rows={fin.classes.map((c) => [classLabel(c), `${c.paid}${c.unpaid ? ` (+${c.unpaid} unpaid)` : ''}`, nzd(c.cents)])} empty="No classes." head={['Class', 'Paid entries', 'Fees']} />
      </div>
      {fin.extras.length > 0 && (
        <div className={CARD}>
          <p className="eyebrow">Extras</p>
          <Table rows={fin.extras.map((x) => [x.name, x.sold, nzd(x.cents)])} head={['Extra', 'Sold', 'Amount']} />
        </div>
      )}
      <div className={CARD}>
        <p className="eyebrow">Prize money</p>
        {fin.prizes.length ? fin.prizes.map((c) => (
          <div key={c.id} className="mt-4 first:mt-2">
            <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-[14px]">
              <span className="font-medium text-body">{classLabel(c)}</span>
              <span className="text-[12px] text-muted">{nzd(c.offered_cents)} offered{c.official ? '' : ', placings not official yet'}</span>
            </p>
            {c.winners.length
              ? <PrizeRows winners={c.winners} />
              : <p className="py-2 text-[13px] text-muted">No placings yet.</p>}
          </div>
        )) : <p className="py-4 text-muted">No prize money set. Add it per class under Build.</p>}
        <p className="mt-3 text-[12px] text-faint">Tied riders share the money of the places they cover. Pay winners yourself, outside EQEvents.</p>
      </div>
    </>
  );
}

function PrizeRows({ winners }) {
  return (
    <table className="mt-1 w-full border-collapse text-[14px]">
      <tbody>
        {winners.map((w, i) => (
          <tr key={i} className="border-t border-rowline">
            <td className="w-12 py-2 tabular-nums text-muted">{ordinal(w.place)}</td>
            <td className="py-2 text-body">{w.rider_name} <span className="text-muted">/ {w.horse_name}</span></td>
            <td className="py-2 text-right tabular-nums">{nzd(w.cents)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Table({ rows, head, empty }) {
  if (!rows.length) return <p className="py-4 text-muted">{empty}</p>;
  return (
    <div className="m-cards overflow-x-auto">
      <table className="mt-3 w-full border-collapse text-[14px]">
        <thead><tr className="text-left text-[12px] text-muted">{head.map((h, i) => <th key={h} className={`py-2 font-medium ${i ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r[0]} className="border-t border-rowline">{r.map((v, i) => <td key={i} className={`py-2.5 ${i ? 'text-right tabular-nums' : 'text-body'}`}>{v}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

// ---------------- Close ----------------

export function CloseTab({ view, reload }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const { show } = view;
  const blockers = view.steps.filter((s) => s.key === 'results' || s.key === 'close').flatMap((s) => s.issues)
    .filter((t) => !t.startsWith('Everything is official'));
  if (show.state === 'closed') {
    return (
      <div className={CARD}>
        <p className="eyebrow">Closed {nzDateTime(show.closed_at)}</p>
        <h2 className={`${SECTION_TITLE} mt-2`}>This show is closed.</h2>
        {show.close_note && <p className="mt-3 whitespace-pre-line text-[14px] text-body">{show.close_note}</p>}
        <p className="mt-3 text-[13px] text-muted">{view.orders.paid} paid entries, {nzd(view.orders.paid_cents)} taken, {view.classes.filter((c) => c.status === 'official').length} official classes.</p>
      </div>
    );
  }
  async function close() {
    setBusy(true); setErr('');
    try { await call(`${live.api}/shows/${show.id}/close`, { method: 'POST', body: JSON.stringify({ note }) }); await reload(); }
    catch (e) { setErr(e.message); }
    setBusy(false);
  }
  return (
    <div className={CARD}>
      <h2 className={`${SECTION_TITLE}`}>Close the show</h2>
      <p className="mt-2 max-w-2xl text-[14px] text-muted">Closing records that every class is official and the money is settled. Results stay public.</p>
      {blockers.length > 0 ? (
        <>
          <p className="eyebrow mt-6">Before you can close</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-[14px] text-body">{blockers.map((t) => <li key={t}>{t}</li>)}</ul>
        </>
      ) : <p className="mt-6 text-[14px] text-moss">Everything is official and settled.</p>}
      <div className="mt-6 max-w-xl">
        <FormField label="Closing note" optional hint="For your records: anything unusual, refunds made in cash, who to thank.">
          <textarea className={AREA} rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </FormField>
      </div>
      <div className="mt-4"><Note err={err} /></div>
      <button className={`${BTN_PRIMARY} mt-4 h-10 px-5 text-[14px]`} onClick={close} disabled={busy || blockers.length > 0 || show.state === 'draft'}>
        {busy ? 'Closing…' : 'Close show'}
      </button>
      {show.state === 'draft' && <p className="mt-2 text-[12px] text-muted">Publish the show first.</p>}
    </div>
  );
}
