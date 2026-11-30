'use client';
import { useEffect, useState } from 'react';
import { Pagination } from '../../../components/list-controls';
import { usePaged } from '../../../components/usePaged';
import { CARD, EMPTY, H1, SUB, TABLE, TABLEWRAP, TD, TH, badge, BADGE } from '../../../lib/admin-tokens';
import { FIELD, LABEL } from '../../../components/AdminForm';
import Dropdown from '../../../components/Dropdown';
import { useAdminApi } from '../../../components/useAdminApi';
import { TableRowsSk } from '../../../components/Skeletons';
import { RowBtn, Count } from '../../../components/TableBits';
import { actionLabel, actorName, detailText } from '../../../lib/admin-nav';
import { nzDateTime } from '../../../lib/dates';

const ACT_CLS = { review: 'goldfill', claim: 'blue', training: 'green', health: 'green', watchlist: 'gray', comparison: 'gray', coach: 'blue' };
const ENTITIES = ['', 'horse', 'rider', 'event', 'series', 'user', 'combination', 'entity'];

export default function AdminActivity() {
  const [rows, setRows] = useState([]);
  const [actions, setActions] = useState([]);
  const [f, setF] = useState({ action: '', entity: '', actor: '', since: '', until: '' });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const call = useAdminApi();
  async function load(filters) {
    setLoading(true); setErr('');
    try {
      const p = new URLSearchParams({ limit: '100' });
      for (const [k, v] of Object.entries(filters)) if (v) p.set(k, v);
      setRows(await call(`/admin/activity?${p}`) || []);
    } catch (e) {
      if (/401|403/.test(e.message)) { setErr('Admin login required.'); setRows([]); }
      else setErr(e.message);
    }
    setLoading(false);
  }
  useEffect(() => {
    call('/admin/activity/actions').then((d) => setActions(d || [])).catch(() => { /* optional */ });
  }, []);
  useEffect(() => {
    const t = setTimeout(() => load(f), f.actor ? 350 : 0);
    return () => clearTimeout(t);
  }, [f.action, f.entity, f.actor, f.since, f.until]);
  const set = (k) => (v) => setF((prev) => ({ ...prev, [k]: typeof v === 'object' && v?.value !== undefined ? v.value : v }));
  const dirty = Object.values(f).some(Boolean);
  const { view, pager } = usePaged(rows);
  return (
    <>
      <h1 className={H1}>Audit log</h1>
      <p className={SUB}>Every material change, who made it, and when.</p>
      <div className="mb-6 rounded-xl border border-line bg-card p-5 flex flex-wrap gap-4 items-end">
        <label className="flex flex-col gap-2"><span className={LABEL}>Action</span>
          <Dropdown variant="input" ariaLabel="Action filter" value={f.action} placeholder="All actions" searchable
            options={[{ value: '', label: 'All actions' }, ...actions.map((a) => ({ value: a.action, label: `${actionLabel(a.action)} (${a.n})` }))]}
            onSelect={(o) => setF((p) => ({ ...p, action: o.value }))} buttonClassName="min-w-[190px]" menuClassName="min-w-[220px]" /></label>
        <label className="flex flex-col gap-2"><span className={LABEL}>Entity</span>
          <Dropdown variant="input" ariaLabel="Entity filter" value={f.entity} placeholder="All entities"
            options={ENTITIES.map((e) => ({ value: e, label: e || 'All entities' }))}
            onSelect={(o) => setF((p) => ({ ...p, entity: o.value }))} buttonClassName="min-w-[150px]" /></label>
        <label className="flex flex-col gap-2"><span className={LABEL}>Actor</span>
          <input className={FIELD} value={f.actor} onChange={(e) => set('actor')(e.target.value)} placeholder="name or email…" style={{ width: 170 }} /></label>
        <label className="flex flex-col gap-2"><span className={LABEL}>Since</span>
          <input className={`${FIELD} py-[7px]`} type="date" value={f.since} onChange={(e) => set('since')(e.target.value)} /></label>
        <label className="flex flex-col gap-2"><span className={LABEL}>Until</span>
          <input className={`${FIELD} py-[7px]`} type="date" value={f.until} onChange={(e) => set('until')(e.target.value)} /></label>
        {dirty && <span className="pb-2"><RowBtn onClick={() => setF({ action: '', entity: '', actor: '', since: '', until: '' })} tone="muted">Reset ✕</RowBtn></span>}
        <span className="ml-auto text-[12px] text-faint pb-2">{!loading && <Count n={rows.length} one="entry" many="entries" />}</span>
      </div>
      {err && <section className={CARD}><p className="text-blood text-sm">{err}</p></section>}
      <section className={CARD}>
        <div className={TABLEWRAP}>
        <table className={TABLE}>
          <thead><tr><th className={TH}>When</th><th className={TH}>Actor</th><th className={TH}>Action</th><th className={TH}>Entity</th><th className={TH}>Detail</th></tr></thead>
          <tbody>
            {view.map((r) => (
              <tr key={r.id}>
                <td className={`${TD} text-muted whitespace-nowrap tabular-nums`}>{nzDateTime(r.created_at)}</td>
                <td className={`${TD} whitespace-nowrap`} title={r.actor}>{actorName(r.actor)}</td>
                <td className={TD}><span className={`${badge(BADGE[ACT_CLS[r.action.split('.')[0]] || 'gray'])} whitespace-nowrap`} title={r.action}>{actionLabel(r.action)}</span></td>
                <td className={`${TD} text-muted whitespace-nowrap`}>{actionLabel(r.entity_type)}</td>
                <td className={`${TD} text-[12px] text-faint [overflow-wrap:anywhere]`} title={r.entity_id ? `id ${r.entity_id}` : undefined}>{detailText(r.detail) || '—'}</td>
              </tr>
            ))}
            {!rows.length && !loading && !err && <tr><td colSpan={5} className={EMPTY}>No audit entries match these filters.</td></tr>}
            {loading && <TableRowsSk rows={6} />}
          </tbody>
        </table>
        </div>
        <Pagination {...pager} />
      </section>
    </>
  );
}
