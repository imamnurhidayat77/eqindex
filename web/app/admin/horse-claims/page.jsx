'use client';
// Horse claims (Imam 2026-12-10, migration 159): members asking to be
// recorded as a horse's owner, co-owner or agent. Every claim carries an
// ESNZ number or "not registered" with a note (168). Approving an owner
// claim makes them the primary owner; a co-owner or agent is added beside
// the owner. Conflict: two people say they own the horse; its EQX listing
// waits paused until one claim is decided.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CARD, EMPTY, H1, SUB, TABLE, TABLEWRAP, TD, TH, BTN_PRIMARY, BTN_DANGER } from '../../../lib/admin-tokens';
import { useAdminApi } from '../../../components/useAdminApi';
import { TableRowsSk } from '../../../components/Skeletons';
import { fmtDay } from '../../../lib/dates';
import { useConfirm } from '../../../components/useConfirm';
import { hrefFor } from '../../../lib/products';

const RELATION = { owner: 'Owner', co_owner: 'Co-owner', agent: 'Agent for the owner' };
const TABS = [['pending', 'Waiting'], ['approved', 'Approved'], ['rejected', 'Turned down']];

export default function AdminHorseClaims() {
  const [status, setStatus] = useState('pending');
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [confirm, confirmDialog] = useConfirm();
  const call = useAdminApi();
  async function load(s = status) {
    setErr('');
    try { setRows(await call(`/admin/horse-claims?status=${s}`)); }
    catch (e) { setErr(/401|403/.test(e.message) ? 'Admin login required.' : e.message); setRows([]); }
  }
  useEffect(() => { setRows(null); load(status); }, [status]);
  async function decide(c, approve) {
    if (approve && c.relation === 'owner' && c.current_owner && !(await confirm({ title: `Replace ${c.current_owner} as owner?`, body: `${c.horse_name} already has a primary owner. Approving makes ${c.claimant} the primary owner and removes ${c.current_owner}.`, confirmLabel: 'Approve claim' }))) return;
    if (!approve && !(await confirm({ title: 'Turn down this claim?', body: `${c.claimant} gets an email asking for anything that shows they own or sell ${c.horse_name}.`, confirmLabel: 'Turn down' }))) return;
    setBusy(c.id); setErr('');
    // Optimistic: the row leaves the Waiting list at once.
    setRows((r) => r.filter((x) => x.id !== c.id));
    try { await call(`/admin/horse-claims/${c.id}`, { method: 'POST', body: JSON.stringify({ approve }) }); }
    catch (e) { setErr(e.message); await load(); }
    setBusy('');
  }
  return (
    <>
      <h1 className={H1}>Horse claims</h1>
      <p className={SUB}>Members asking to be recorded as a horse&apos;s owner. Check the ESNZ number against the register; a horse marked not registered needs a convincing note. Approving an owner makes them the primary owner, who lists the horse on EQX.</p>
      <div className="mb-4 flex w-fit gap-1 rounded-md border border-line bg-card2 p-1" role="tablist" aria-label="Claim status">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={status === k} onClick={() => setStatus(k)}
            className={`rounded border-0 px-3.5 py-[7px] text-[13px] transition-colors duration-150 ${status === k ? 'bg-ink font-medium text-white' : 'bg-transparent text-muted hover:text-white'}`}>{label}</button>
        ))}
      </div>
      {err && <section className={CARD}><p role="alert" className="text-sm text-blood">{err}</p></section>}
      <section className={CARD}>
        <div className={TABLEWRAP}>
          <table className={TABLE}>
            <thead><tr><th className={TH}>Horse</th><th className={TH}>Claimant</th><th className={TH}>Says they are</th><th className={TH}>ESNZ no.</th><th className={TH}>Note</th><th className={TH}>Sent</th>{status === 'pending' && <th className={TH}></th>}</tr></thead>
            <tbody>
              {(rows || []).map((c) => (
                <tr key={c.id}>
                  <td className={TD}>
                    <Link href={hrefFor(`/horses/${c.horse_slug || c.horse_id}`)} className="font-semibold text-white no-underline hover:underline">{c.horse_name}</Link>
                    {c.current_owner && <div className="text-[12px] text-muted">Owner now: {c.current_owner}</div>}
                    {c.conflict && <span className="mt-1 inline-flex whitespace-nowrap rounded-full border border-ember/60 px-2 py-px text-[11px] font-semibold text-ember" title="More than one person says they own this horse">Ownership conflict</span>}
                  </td>
                  <td className={TD}>{c.claimant}<div className="text-[12px] text-muted">{c.claimant_email}</div></td>
                  <td className={TD}>{RELATION[c.relation] || c.relation}</td>
                  <td className={`${TD} tabular-nums`}>{c.esnz_unregistered
                    ? <span className="inline-flex whitespace-nowrap rounded-full border border-gold/50 px-2 py-px text-[11px] font-semibold text-gold">Not registered</span>
                    : c.esnz_number || '–'}</td>
                  <td className={`${TD} max-w-[320px] text-muted [overflow-wrap:anywhere]`}>{c.note || '–'}</td>
                  <td className={`${TD} text-muted`}>{fmtDay(c.created_at)}</td>
                  {status === 'pending' && (
                    <td className={TD}>
                      <span className="flex gap-2">
                        <button className={BTN_PRIMARY} disabled={!!busy} onClick={() => decide(c, true)}>Approve</button>
                        <button className={BTN_DANGER} disabled={!!busy} onClick={() => decide(c, false)}>Turn down</button>
                      </span>
                    </td>
                  )}
                </tr>
              ))}
              {rows && !rows.length && <tr><td colSpan={7} className={EMPTY}>{status === 'pending' ? 'No claims waiting.' : 'Nothing here yet.'}</td></tr>}
              {rows === null && <TableRowsSk rows={4} />}
            </tbody>
          </table>
        </div>
      </section>
      {confirmDialog}
    </>
  );
}
