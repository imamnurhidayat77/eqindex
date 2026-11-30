'use client';
// Edit results of a live event: fix any round, delete a round, or hide a
// whole class (it leaves the event page, rankings and horse/rider history,
// and comes back with Show). Every change is saved at once and audited.
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { CARD, H1, SUB, TABLE, TD, TH, NUM, badge, BADGE } from '../../../../../lib/tokens';
import { useAdminApi } from '../../../../../components/useAdminApi';
import EditCell from '../../../../../components/EditCell';
import { fmtDay, fmtRange } from '../../../../../lib/dates';
import { STATUSES } from '../../../assistant/ReviewTable';

const SMALL_BTN = 'whitespace-nowrap rounded-md border px-2.5 py-1 text-[12px] font-bold cursor-pointer bg-transparent transition-[background-color,border-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] motion-reduce:active:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold disabled:opacity-40 disabled:cursor-not-allowed';
const SELECT = 'rounded border border-line bg-ink px-1.5 py-1 text-[13px] text-body focus:border-gold/60 focus:outline-none disabled:opacity-60';
const NUM_INPUT = 'w-14 text-right tabular-nums';
const NAME_CELL = 'w-[30%] min-w-[180px]';
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const shown = (v) => (v === null || v === undefined ? '' : String(Number(v)));

export default function EditEventResults() {
  const { id } = useParams();
  const call = useAdminApi();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);

  async function load() {
    try { setData(await call(`/admin/events/${id}/results`)); }
    catch (e) { setErr(/401|403/.test(e.message) ? 'Admin login required.' : e.message); }
  }
  useEffect(() => { load(); }, [id]);

  const byClass = useMemo(() => {
    const m = new Map();
    for (const r of data?.rounds || []) {
      if (!m.has(r.class_id)) m.set(r.class_id, []);
      m.get(r.class_id).push(r);
    }
    return m;
  }, [data]);

  async function saveRound(round, field, value) {
    setErr(''); setBusyId(round.id);
    try {
      const d = await call(`/admin/rounds/${round.id}`, { method: 'PATCH', body: JSON.stringify({ [field]: value }) });
      setData((cur) => ({ ...cur, rounds: cur.rounds.map((r) => (r.id === round.id ? { ...r, ...d, rider: d.rider ?? r.rider, horse: d.horse ?? r.horse } : r)) }));
    } catch (e) {
      setErr(e.message);
      await load();
    }
    setBusyId(null);
  }
  async function deleteRound(round) {
    if (confirmDelete !== round.id) { setConfirmDelete(round.id); return; }
    setErr(''); setBusyId(round.id);
    try {
      await call(`/admin/rounds/${round.id}`, { method: 'DELETE' });
      setData((cur) => ({ ...cur, rounds: cur.rounds.filter((r) => r.id !== round.id) }));
    } catch (e) { setErr(e.message); }
    setConfirmDelete(null); setBusyId(null);
  }
  async function setVisible(cls, on) {
    setErr(''); setBusyId(cls.id);
    try {
      await call(`/admin/classes/${cls.id}`, { method: 'PATCH', body: JSON.stringify({ is_active: on }) });
      setData((cur) => ({ ...cur, classes: cur.classes.map((c) => (c.id === cls.id ? { ...c, is_active: on } : c)) }));
    } catch (e) { setErr(e.message); }
    setBusyId(null);
  }
  async function renameClass(cls, name) {
    setErr(''); setBusyId(cls.id);
    try {
      await call(`/admin/classes/${cls.id}`, { method: 'PATCH', body: JSON.stringify({ name }) });
      setData((cur) => ({ ...cur, classes: cur.classes.map((c) => (c.id === cls.id ? { ...c, name } : c)) }));
    } catch (e) { setErr(e.message); }
    setBusyId(null);
  }

  if (!data) {
    return (
      <>
        <BackLink />
        <h1 className={H1}>Edit results</h1>
        <section className={CARD}><p className={err ? 'text-blood text-sm' : 'text-muted text-sm'}>{err || 'Loading…'}</p></section>
      </>
    );
  }
  const { event, classes } = data;
  const hiddenN = classes.filter((c) => c.is_active === false).length;

  return (
    <>
      <BackLink />
      <h1 className={`${H1} [overflow-wrap:anywhere]`}>{event.name}</h1>
      <p className={SUB}>
        {fmtRange(event.date_start, event.date_end)}{' · '}{plural(classes.length, 'class', 'classes')}{hiddenN ? `, ${hiddenN} hidden` : ''}
      </p>
      <p className="-mt-2 mb-5 rounded-md border border-line bg-card px-3 py-2 text-[13px] text-muted">
        <b className="text-gold">These results are live.</b> A change saves as soon as you leave the cell. <b className="text-body">Hide class</b> takes a class off the public site without deleting it.
      </p>
      {err && <section className={CARD} role="alert"><p className="text-blood text-sm">{err}</p></section>}
      {!classes.length && <section className={CARD}><p className="text-muted text-sm">This event has no classes yet.</p></section>}
      {classes.map((cls) => {
        const rows = byClass.get(cls.id) || [];
        const on = cls.is_active !== false;
        const busy = busyId === cls.id;
        return (
          <section key={cls.id} className={`${CARD} ${on ? '' : 'border-dashed'}`}>
            <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <div className="min-w-[180px] flex-1 max-w-[460px]">
                <EditCell value={cls.name} label={`Class name, ${cls.name}`} keepIfEmpty disabled={busy}
                  className={`font-bold ${on ? 'text-white' : 'text-muted'}`} onSave={(v) => renameClass(cls, v)} />
              </div>
              <span className="text-[13px] text-muted whitespace-nowrap">{cls.class_date ? fmtDay(cls.class_date) : ''}{cls.class_date ? ' · ' : ''}{plural(rows.length, 'result', 'results')}</span>
              {!on && <span className={`${badge(BADGE.gold)} whitespace-nowrap`}>Hidden</span>}
              <span className="flex-1" />
              <button type="button" disabled={busy} onClick={() => setVisible(cls, !on)} aria-pressed={!on}
                aria-label={`${on ? 'Hide' : 'Show'} ${cls.name}`}
                className={`${SMALL_BTN} ${on ? 'border-line text-body hover:border-blood/60 hover:text-blood' : 'border-moss text-moss hover:bg-greenbg'}`}>
                {on ? 'Hide class' : 'Show class'}
              </button>
            </div>
            {rows.length > 0 && (
              <div className={`relative overflow-x-auto rounded-md border border-line ${on ? '' : 'opacity-60'}`}>
                <table className={TABLE}>
                  <thead>
                    <tr>
                      <th className={`${TH} ${NUM}`}>Place</th><th className={TH}>Rider</th><th className={TH}>Horse</th>
                      <th className={`${TH} ${NUM}`}>Faults</th><th className={`${TH} ${NUM}`}>Time faults</th><th className={`${TH} ${NUM}`}>Time</th>
                      <th className={TH}>Status</th><th className={`${TH} ${NUM}`}>Pts</th><th className={TH}><span className="sr-only">Delete</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => {
                      const rb = busyId === r.id;
                      const who = `${r.rider} on ${r.horse}`;
                      return (
                          <tr key={r.id} className="align-middle">
                            <td className={`${TD} ${NUM}`}><EditCell value={r.finish_place ?? ''} label={`Place, ${who}`} disabled={rb} className={NUM_INPUT} onSave={(v) => saveRound(r, 'finish_place', v)} /></td>
                            <td className={`${TD} ${NAME_CELL}`}><EditCell value={r.rider} label={`Rider, ${who}`} keepIfEmpty disabled={rb} onSave={(v) => saveRound(r, 'rider', v)} /></td>
                            <td className={`${TD} ${NAME_CELL}`}><EditCell value={r.horse} label={`Horse, ${who}`} keepIfEmpty disabled={rb} onSave={(v) => saveRound(r, 'horse', v)} /></td>
                            <td className={`${TD} ${NUM}`}><EditCell value={shown(r.jump_faults)} label={`Faults, ${who}`} disabled={rb} className={NUM_INPUT} onSave={(v) => saveRound(r, 'jump_faults', v)} /></td>
                            <td className={`${TD} ${NUM}`}><EditCell value={shown(r.time_faults)} label={`Time faults, ${who}`} disabled={rb} className={NUM_INPUT} onSave={(v) => saveRound(r, 'time_faults', v)} /></td>
                            <td className={`${TD} ${NUM}`}><EditCell value={shown(r.time_seconds)} label={`Time in seconds, ${who}`} disabled={rb} className={NUM_INPUT} onSave={(v) => saveRound(r, 'time_seconds', v)} /></td>
                            <td className={TD}>
                              <select aria-label={`Status, ${who}`} value={STATUSES.includes(r.status) ? r.status : 'finished'} disabled={rb}
                                onChange={(e) => saveRound(r, 'status', e.target.value)} className={SELECT}>
                                {STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
                              </select>
                            </td>
                            <td className={`${TD} ${NUM} font-bold ${Number(r.points) > 0 ? 'text-gold' : 'text-faint'}`}>{r.points != null ? Number(r.points) : '–'}</td>
                            <td className={TD}>
                              <button type="button" disabled={rb} onClick={() => deleteRound(r)} onBlur={() => setConfirmDelete(null)}
                                aria-label={confirmDelete === r.id ? `Confirm delete ${who}` : `Delete ${who}`}
                                className={`${SMALL_BTN} ${confirmDelete === r.id ? 'border-blood bg-redbg text-blood' : 'border-transparent text-faint hover:text-blood'}`}>
                                {confirmDelete === r.id ? 'Delete?' : '×'}
                              </button>
                            </td>
                          </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
      <p className="text-[12px] text-faint">Need a missing result? Use <Link href="/admin/results/add" className="text-sky">Add result</Link>. Deleted results are kept in the Audit log.</p>
    </>
  );
}

function BackLink() {
  return <Link href="/admin/events" className="mb-2 inline-block text-[13px] text-sky no-underline hover:underline">← Events</Link>;
}
