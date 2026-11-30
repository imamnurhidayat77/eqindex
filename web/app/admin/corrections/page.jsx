'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CARD, EMPTY, H1, SUB, TABLE, TABLEWRAP, TD, TH, BTN, BTN_PRIMARY, BTN_DANGER, badge, BADGE } from '../../../lib/admin-tokens';
import { FIELD, LABEL } from '../../../components/AdminForm';
import { useAdminApi } from '../../../components/useAdminApi';
import { AdminCardsSk } from '../../../components/Skeletons';
import { fmtDay } from '../../../lib/dates';
import { Pagination } from '../../../components/list-controls';
import { usePaged } from '../../../components/usePaged';
import { useConfirm } from '../../../components/useConfirm';

const STATUSES = ['open', 'in_review', 'resolved', 'rejected'];
const statusLabel = (s) => { const t = s.replace('_', ' '); return t.charAt(0).toUpperCase() + t.slice(1); };
const stBadge = (s) => s === 'open' ? badge(BADGE.goldfill) : s === 'in_review' ? badge(BADGE.blue)
  : s === 'resolved' ? badge(BADGE.green) : badge(BADGE.gray);

export default function AdminCorrections() {
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState('open');
  const [q, setQ] = useState('');
  const [note, setNote] = useState({});
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [confirm, confirmDialog] = useConfirm();
  const seq = useRef(0);
  const call = useAdminApi();
  async function load() {
    // Sequence guard: fast filter switches must not let a stale
    // response overwrite the current filter's rows.
    const my = ++seq.current;
    setLoading(true); setErr('');
    try {
      const data = await call(`/admin/corrections?status=${status}`);
      if (seq.current === my) setRows(data);
    }
    catch (e) { if (seq.current === my) setErr(e.message); }
    if (seq.current === my) setLoading(false);
  }
  useEffect(() => { load(); }, [status]);
  async function decide(id, st) {
    if (st === 'rejected' && !(await confirm({ title: 'Reject this report?', body: 'It moves to Rejected with your note in the audit log.', confirmLabel: 'Reject report' }))) return;
    if (busyId) return;
    setBusyId(id); setErr('');
    try {
      await call(`/admin/corrections/${id}`, { method: 'POST', body: JSON.stringify({ status: st, resolved_note: note[id] || undefined }) });
      setNote((n) => { const c = { ...n }; delete c[id]; return c; });
      await load();
    } catch (e) { setErr(e.message); }
    setBusyId(null);
  }
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return rows;
    return rows.filter((r) => [r.subject, r.message, r.name, r.email].some((v) => String(v || '').toLowerCase().includes(t)));
  }, [rows, q]);
  const { view, pager } = usePaged(shown, 25);
  return (
    <>
      <h1 className={H1}>Corrections</h1>
      <p className={SUB}>Reports from the public about wrong results. Every decision is logged.</p>
      {err && <section className={CARD}><p className="text-blood text-sm">{err}</p></section>}
      <div className="mb-4 inline-flex rounded-md bg-card2 p-1 gap-1" role="tablist" aria-label="Report status">
        {STATUSES.map((s) => (
          <button key={s} role="tab" aria-selected={status === s} onClick={() => setStatus(s)}
            className={`rounded px-3 py-1.5 text-[13px] cursor-pointer transition-colors duration-150 ease-out ${status === s ? 'bg-white/10 text-white font-semibold' : 'text-muted hover:text-white'}`}>{statusLabel(s)}</button>
        ))}
      </div>
      <div className="mb-4">
        <input className={FIELD} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search subject, message or reporter…" aria-label="Search reports" style={{ maxWidth: 360, width: '100%' }} />
      </div>
      {view.map((r) => (
        <section className={`${CARD} !mb-3`} key={r.id}>
          <div className="flex flex-wrap gap-2 items-center mb-1.5">
            <b className="text-white">{r.subject}</b><span className={stBadge(r.status)}>{statusLabel(r.status)}</span>
            <span className="text-faint text-[12px] [overflow-wrap:anywhere]">{r.name} · {r.email} · {fmtDay(r.created_at)}</span>
          </div>
          <p className="text-sm">{r.message}</p>
          {r.entity_type && <p className="text-faint text-[12px] mt-1">About: {r.entity_type}{r.entity_id ? ` · ${String(r.entity_id).slice(0, 8)}` : ''}</p>}
          {(r.status === 'open' || r.status === 'in_review') && (
            <div className="flex flex-wrap gap-2 mt-2.5 items-end">
              <label className="flex flex-col gap-2"><span className={LABEL}>Resolution note</span>
                <input className={`${FIELD} w-[min(320px,80vw)]`} value={note[r.id] || ''} onChange={(e) => setNote({ ...note, [r.id]: e.target.value })} placeholder="Optional, shown in the audit log" disabled={busyId === r.id} /></label>
              {r.status === 'open' && <button className={BTN} disabled={busyId === r.id} onClick={() => decide(r.id, 'in_review')}>Take up</button>}
              <button className={BTN_PRIMARY} disabled={busyId === r.id} onClick={() => decide(r.id, 'resolved')}>{busyId === r.id ? 'Working…' : 'Resolve'}</button>
              <button className="rounded-md px-3 py-2 text-sm text-muted hover:text-blood hover:bg-redbg/60 cursor-pointer transition-colors duration-150 ease-out disabled:opacity-50" disabled={busyId === r.id} onClick={() => decide(r.id, 'rejected')}>Reject</button>
            </div>
          )}
          {r.resolved_note && <p className="text-moss text-[13px] mt-2">Resolution: {r.resolved_note}</p>}
        </section>
      ))}
      {shown.length > 0 && <Pagination {...pager} />}
      {!shown.length && !loading && <section className={CARD}><p className={EMPTY}>{q.trim() ? 'No reports match this search.' : `No ${statusLabel(status).toLowerCase()} reports.`}</p></section>}
      {loading && <AdminCardsSk n={3} />}
      {confirmDialog}
    </>
  );
}
