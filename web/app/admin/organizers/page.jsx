'use client';
// Organiser accounts for the show console (/organizer/live):
// 1. approve organiser requests (correction_reports with entity_type 'organizer'),
// 2. link shows to an organiser so they can run entries and live scoring.
import { useEffect, useMemo, useState } from 'react';
import { CARD, EMPTY, H1, H2, SUB, TABLE, TABLEWRAP, TD, TH, BTN, BTN_PRIMARY, badge, BADGE } from '../../../lib/admin-tokens';
import { FIELD, LABEL } from '../../../components/AdminForm';
import { useAdminApi } from '../../../components/useAdminApi';
import { useConfirm } from '../../../components/useConfirm';
import { AdminCardsSk } from '../../../components/Skeletons';
import { fmtDay } from '../../../lib/dates';
import Switch from '../../../components/Switch';

const OPEN = ['open', 'in_review'];

export default function AdminOrganizers() {
  const call = useAdminApi();
  const [confirm, confirmDialog] = useConfirm();
  const [requests, setRequests] = useState([]);
  const [orgs, setOrgs] = useState([]);
  const [events, setEvents] = useState([]);
  const [q, setQ] = useState('');
  const [onlyLinked, setOnlyLinked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  // Entry payments: EQEvents' default fee, a fee per organiser, the demo switch.
  const [pay, setPay] = useState(null); // { fee, card } as typed
  const [fees, setFees] = useState({}); // organiser id -> typed override
  async function loadPay() {
    try { const d = await call('/admin/entry-payments'); setPay({ fee: String(d.application_fee_pct), card: d.platform_card }); }
    catch (e) { setErr(e.message); }
  }
  async function savePay() {
    if (busy) return;
    setBusy('pay'); setErr(''); setMsg('');
    try {
      const d = await call('/admin/entry-payments', { method: 'PUT', body: JSON.stringify({ application_fee_pct: pay.fee, platform_card: pay.card }) });
      setPay({ fee: String(d.application_fee_pct), card: d.platform_card });
      setMsg('Entry payment settings saved.');
    } catch (e) { setErr(e.message); }
    setBusy(null);
  }
  async function saveOrgFee(o) {
    if (busy) return;
    setBusy(`fee-${o.id}`); setErr(''); setMsg('');
    try {
      await call(`/admin/organizers/${o.id}/application-fee`, { method: 'PATCH', body: JSON.stringify({ application_fee_pct: fees[o.id] ?? '' }) });
      setMsg(`${o.name}: fee saved.`);
      setFees(({ [o.id]: _, ...rest }) => rest);
      await loadAll();
    } catch (e) { setErr(e.message); }
    setBusy(null);
  }

  async function loadAll() {
    setErr('');
    try {
      const [open, review, o] = await Promise.all([
        call('/admin/corrections?status=open'),
        call('/admin/corrections?status=in_review'),
        call('/admin/organizers'),
      ]);
      setRequests([...open, ...review].filter((r) => r.entity_type === 'organizer'));
      setOrgs(o);
    } catch (e) { setErr(e.message); }
    setLoading(false);
  }
  async function loadEvents(term) {
    try { setEvents(await call(`/admin/events${term ? `?q=${encodeURIComponent(term)}` : ''}`)); }
    catch (e) { setErr(e.message); }
  }
  useEffect(() => { loadAll(); loadEvents(''); loadPay(); }, []);
  useEffect(() => {
    const t = setTimeout(() => loadEvents(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  async function approve(r) {
    if (busy) return;
    setBusy(r.id); setErr(''); setMsg('');
    try {
      const d = await call('/admin/organizers/approve', { method: 'POST', body: JSON.stringify({ correction_id: r.id }) });
      setMsg(`${d.organizer?.name || r.email} is now an organiser. Link their shows below.`);
      await loadAll();
    } catch (e) { setErr(e.message); }
    setBusy(null);
  }
  async function reject(r) {
    if (busy) return;
    if (!(await confirm({ title: 'Reject this request?', body: `${r.email} stays a normal account. The decision is in the audit log.`, confirmLabel: 'Reject request' }))) return;
    setBusy(r.id); setErr(''); setMsg('');
    try {
      await call(`/admin/corrections/${r.id}`, { method: 'POST', body: JSON.stringify({ status: 'rejected', resolved_note: 'Organiser request rejected' }) });
      await loadAll();
    } catch (e) { setErr(e.message); }
    setBusy(null);
  }
  async function link(ev, organizerId) {
    if (busy) return;
    setBusy(ev.id); setErr(''); setMsg('');
    try {
      await call(`/admin/events/${ev.id}/organizer`, { method: 'PATCH', body: JSON.stringify({ organizer_id: organizerId || null }) });
      const org = orgs.find((o) => o.id === organizerId);
      setMsg(organizerId ? `${ev.name} is now run by ${org?.name || 'this organiser'}.` : `${ev.name} has no organiser now.`);
      await Promise.all([loadEvents(q.trim()), loadAll()]);
    } catch (e) { setErr(e.message); }
    setBusy(null);
  }

  const activeOrgs = orgs.filter((o) => o.is_active);
  const shownEvents = useMemo(() => (onlyLinked ? events.filter((e) => e.organizer_id) : events).slice(0, 60), [events, onlyLinked]);

  return (
    <>
      <h1 className={H1}>Organisers</h1>
      <p className={SUB}>Approve organiser accounts and choose which shows they run. An organiser only sees entries and live scoring for shows linked to them.</p>
      {err && <section className={CARD}><p className="text-blood text-sm">{err}</p></section>}
      {msg && <section className={CARD}><p className="text-moss text-sm">{msg}</p></section>}

      <section className={CARD}>
        <h2 className={H2}>Requests</h2>
        <p className="text-muted text-[13px] mb-4">People who asked to become an organiser. They need an EQEvents account with the same email first.</p>
        {loading ? <AdminCardsSk n={1} /> : !requests.length ? <p className={EMPTY}>No open organiser requests.</p> : (
          <div className="flex flex-col gap-3">
            {requests.map((r) => (
              <div key={r.id} className="rounded-lg border border-line p-4 flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-white font-semibold">{r.subject || r.name}</div>
                  <div className="text-faint text-[12px] [overflow-wrap:anywhere]">{r.name} · {r.email} · {fmtDay(r.created_at)}</div>
                  {r.message && <p className="text-sm mt-1.5 whitespace-pre-line">{r.message}</p>}
                </div>
                <div className="flex gap-2">
                  <button className={BTN_PRIMARY} disabled={busy === r.id} onClick={() => approve(r)}>{busy === r.id ? 'Working…' : 'Approve as organiser'}</button>
                  <button className="rounded-md px-3 py-2 text-sm text-muted hover:text-blood hover:bg-redbg/60 cursor-pointer transition-colors duration-150 ease-out disabled:opacity-50" disabled={busy === r.id} onClick={() => reject(r)}>Reject</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className={CARD}>
        <h2 className={H2}>Entry payments</h2>
        <p className="text-muted text-[13px] mb-4">Card entries are paid to each organiser's own Stripe account, EQEvents never holds the money. The fee below is EQEvents' cut of each card entry (not of bank transfers). Each organiser can have their own fee in the table below.</p>
        {!pay ? <AdminCardsSk n={1} /> : (
          <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
            <label className="flex flex-col gap-2"><span className={LABEL}>Default fee (% of the entry total)</span>
              <input className={`${FIELD} w-32`} inputMode="decimal" value={pay.fee} onChange={(e) => setPay((p) => ({ ...p, fee: e.target.value }))} placeholder="0" /></label>
            <div className="flex flex-col gap-2"><span className={LABEL}>Demo: let the EQEvents Stripe account take cards</span>
              <span className="flex h-9 items-center gap-3 text-[13px] text-muted">
                <Switch on={pay.card} onFlip={() => setPay((p) => ({ ...p, card: !p.card }))} label="Platform account takes cards for organisers without Stripe" />
                {pay.card ? 'On: money goes to the EQEvents account. Demos only.' : 'Off: cards only for organisers who connected Stripe.'}
              </span></div>
            <button className={BTN_PRIMARY} disabled={busy === 'pay'} onClick={savePay}>{busy === 'pay' ? 'Saving…' : 'Save'}</button>
          </div>
        )}
      </section>

      <section className={CARD}>
        <h2 className={H2}>Organisers</h2>
        {loading ? <AdminCardsSk n={1} /> : !orgs.length ? <p className={EMPTY}>No organisers yet.</p> : (
          <div className={TABLEWRAP}>
            <table className={TABLE}>
              <thead><tr><th className={TH}>Organiser</th><th className={TH}>Login</th><th className={TH}>Shows</th><th className={TH}>Stripe</th><th className={TH}>Fee (%)</th><th className={TH}>Status</th></tr></thead>
              <tbody>
                {orgs.map((o) => (
                  <tr key={o.id}>
                    <td className={`${TD} text-white font-semibold`}>{o.name}</td>
                    <td className={`${TD} [overflow-wrap:anywhere]`}>{o.user_email || o.contact_email || '—'}</td>
                    <td className={`${TD} tabular-nums`}>{o.events}</td>
                    <td className={TD}><span className={badge(o.stripe_charges_enabled ? BADGE.green : BADGE.gray)}>{o.stripe_charges_enabled ? 'Connected' : o.stripe_account_id ? 'Unfinished' : 'Not connected'}</span></td>
                    <td className={TD}>
                      <span className="flex items-center gap-2">
                        <input className={`${FIELD} w-20`} inputMode="decimal" aria-label={`Fee for ${o.name}`} placeholder={pay ? pay.fee : ''}
                          value={fees[o.id] ?? (o.application_fee_pct ?? '')} onChange={(e) => setFees((f) => ({ ...f, [o.id]: e.target.value }))} />
                        {fees[o.id] !== undefined && <button className={BTN} disabled={busy === `fee-${o.id}`} onClick={() => saveOrgFee(o)}>{busy === `fee-${o.id}` ? 'Saving…' : 'Save'}</button>}
                      </span>
                    </td>
                    <td className={TD}><span className={badge(o.is_active ? BADGE.green : BADGE.gray)}>{o.is_active ? 'Active' : 'Inactive'}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className={CARD}>
        <h2 className={H2}>Shows</h2>
        <p className="text-muted text-[13px] mb-4">Pick the organiser that runs each show. They can then open it in their organiser console.</p>
        <div className="flex flex-wrap gap-3 items-end mb-4">
          <label className="flex flex-col gap-2"><span className={LABEL}>Find a show</span>
            <input className={`${FIELD} w-[min(340px,80vw)]`} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Takapoto" /></label>
          <label className="flex items-center gap-2 h-9 text-sm cursor-pointer">
            <input type="checkbox" checked={onlyLinked} onChange={(e) => setOnlyLinked(e.target.checked)} /> Only shows with an organiser
          </label>
        </div>
        {!shownEvents.length ? <p className={EMPTY}>{q.trim() ? 'No shows match this search.' : 'No shows.'}</p> : (
          <div className={TABLEWRAP}>
            <table className={TABLE}>
              <thead><tr><th className={TH}>Show</th><th className={TH}>Date</th><th className={TH}>Organiser</th></tr></thead>
              <tbody>
                {shownEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td className={`${TD} text-white`}>{ev.name}</td>
                    <td className={`${TD} whitespace-nowrap`}>{fmtDay(ev.date_start)}</td>
                    <td className={TD}>
                      <select className={`${FIELD} w-[min(260px,60vw)]`} aria-label={`Organiser for ${ev.name}`}
                        value={ev.organizer_id || ''} disabled={busy === ev.id || !activeOrgs.length}
                        onChange={(e) => link(ev, e.target.value)}>
                        <option value="">No organiser</option>
                        {activeOrgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                        {ev.organizer_id && !activeOrgs.some((o) => o.id === ev.organizer_id) && <option value={ev.organizer_id}>{ev.organizer_name || 'Inactive organiser'}</option>}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {confirmDialog}
    </>
  );
}
