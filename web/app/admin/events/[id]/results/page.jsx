'use client';
// Edit results of a live event: fix any round, delete a round, or hide a
// whole class (it leaves the event page, rankings and horse/rider history,
// and comes back with Show). Every change is saved at once and audited.
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { CARD, H1, SUB, TABLE, TD, TH, NUM, badge, BADGE } from '../../../../../lib/admin-tokens';
import { FIELD } from '../../../../../components/AdminForm';
import { useAdminApi } from '../../../../../components/useAdminApi';
import Modal, { ConfirmDialog, EditActions, Field } from '../../../../../components/Modal';
import { PencilIcon, TrashIcon, ROW_ACTION } from '../../../../../components/AdminTable';
import Dropdown from '../../../../../components/Dropdown';
import { fmtDay, fmtRange } from '../../../../../lib/dates';
import { STATUSES } from '../../../assistant/ReviewTable';

const SMALL_BTN = 'whitespace-nowrap rounded-md border px-2.5 py-1 text-[12px] font-bold cursor-pointer bg-transparent transition-[background-color,border-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] motion-reduce:active:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold disabled:opacity-40 disabled:cursor-not-allowed';
const NAME_CELL = 'min-w-[160px] [overflow-wrap:anywhere]';
const ROUND_FIELDS = ['finish_place', 'rider', 'horse', 'jump_faults', 'time_faults', 'time_seconds', 'status'];
const label = (st) => st.charAt(0).toUpperCase() + st.slice(1);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const shown = (v) => (v === null || v === undefined ? '' : String(Number(v)));

export default function EditEventResults() {
  const { id } = useParams();
  const call = useAdminApi();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  // Edit dialogs: a round ({ kind: 'round', row }) or a class name ({ kind: 'class', row }).
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');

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

  function roundForm(r) {
    return {
      finish_place: r.finish_place ?? '', rider: r.rider || '', horse: r.horse || '',
      jump_faults: shown(r.jump_faults), time_faults: shown(r.time_faults), time_seconds: shown(r.time_seconds),
      status: STATUSES.includes(r.status) ? r.status : 'finished',
    };
  }
  function editRound(r) { setForm(roundForm(r)); setFormErr(''); setEditing({ kind: 'round', row: r }); }
  function editClass(c) { setForm({ name: c.name || '' }); setFormErr(''); setEditing({ kind: 'class', row: c }); }

  async function saveRound() {
    const round = editing.row;
    const before = roundForm(round);
    const patch = {};
    for (const k of ROUND_FIELDS) {
      const v = typeof form[k] === 'string' ? form[k].trim() : form[k];
      if (String(v) !== String(before[k])) patch[k] = v;
    }
    if (!Object.keys(patch).length) { setEditing(null); return; }
    setSaving(true); setFormErr('');
    try {
      const d = await call(`/admin/rounds/${round.id}`, { method: 'PATCH', body: JSON.stringify(patch) });
      setData((cur) => ({ ...cur, rounds: cur.rounds.map((r) => (r.id === round.id ? { ...r, ...d, rider: d.rider ?? r.rider, horse: d.horse ?? r.horse } : r)) }));
      setEditing(null);
    } catch (e) { setFormErr(e.message); }
    setSaving(false);
  }
  async function saveClass() {
    const cls = editing.row;
    const name = form.name.replace(/\s+/g, ' ').trim();
    if (!name) { setFormErr('Name cannot be empty.'); return; }
    if (name === cls.name) { setEditing(null); return; }
    setSaving(true); setFormErr('');
    try {
      await call(`/admin/classes/${cls.id}`, { method: 'PATCH', body: JSON.stringify({ name }) });
      setData((cur) => ({ ...cur, classes: cur.classes.map((c) => (c.id === cls.id ? { ...c, name } : c)) }));
      setEditing(null);
    } catch (e) { setFormErr(e.message); }
    setSaving(false);
  }
  async function deleteRound() {
    const round = confirmDelete;
    if (!round) return;
    setErr(''); setBusyId(round.id);
    try {
      await call(`/admin/rounds/${round.id}`, { method: 'DELETE' });
      setData((cur) => ({ ...cur, rounds: cur.rounds.filter((r) => r.id !== round.id) }));
      setConfirmDelete(null);
    } catch (e) { setErr(e.message); setConfirmDelete(null); }
    setBusyId(null);
  }
  async function setVisible(cls, on) {
    setErr(''); setBusyId(cls.id);
    try {
      await call(`/admin/classes/${cls.id}`, { method: 'PATCH', body: JSON.stringify({ is_active: on }) });
      setData((cur) => ({ ...cur, classes: cur.classes.map((c) => (c.id === cls.id ? { ...c, is_active: on } : c)) }));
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
      <p className="mb-6 rounded-lg border border-line bg-card px-4 py-3 text-[13px] text-muted">
        <b className="text-body">These results are live.</b> Use the pencil to edit a result or a class name. <b className="text-body">Hide class</b> takes a class off the public site without deleting it.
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
              <div className="min-w-[180px] flex-1 max-w-[520px] flex items-center gap-1">
                <h2 className={`text-[15px] font-semibold [overflow-wrap:anywhere] ${on ? 'text-white' : 'text-muted'}`}>{cls.name}</h2>
                <button type="button" title="Rename class" aria-label={`Rename ${cls.name}`} disabled={busy}
                  onClick={() => editClass(cls)} className={ROW_ACTION}><PencilIcon /></button>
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
              <div className={`relative overflow-x-auto rounded-md border border-line ${on ? '' : '[&_*]:!text-faint'}`}>
                <table className={TABLE}>
                  <thead>
                    <tr>
                      <th className={`${TH} ${NUM}`}>Place</th><th className={TH}>Rider</th><th className={TH}>Horse</th>
                      <th className={`${TH} ${NUM}`}>Faults</th><th className={`${TH} ${NUM}`}>Time faults</th><th className={`${TH} ${NUM}`}>Time</th>
                      <th className={TH}>Status</th><th className={`${TH} ${NUM}`}>Pts</th><th className={TH}><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => {
                      const rb = busyId === r.id;
                      const who = `${r.rider} on ${r.horse}`;
                      return (
                          <tr key={r.id} className="align-middle">
                            <td className={`${TD} ${NUM}`}>{r.finish_place ?? '–'}</td>
                            <td className={`${TD} ${NAME_CELL} text-white`}>{r.rider}</td>
                            <td className={`${TD} ${NAME_CELL}`}>{r.horse}</td>
                            <td className={`${TD} ${NUM} text-muted`}>{shown(r.jump_faults) || '–'}</td>
                            <td className={`${TD} ${NUM} text-muted`}>{shown(r.time_faults) || '–'}</td>
                            <td className={`${TD} ${NUM} text-muted`}>{shown(r.time_seconds) || '–'}</td>
                            <td className={`${TD} text-muted`}>{label(STATUSES.includes(r.status) ? r.status : 'finished')}</td>
                            <td className={`${TD} ${NUM} font-semibold ${Number(r.points) > 0 ? 'text-white' : 'text-faint'}`}>{r.points != null ? Number(r.points) : '–'}</td>
                            <td className={`${TD} whitespace-nowrap text-right`}>
                              <span className="inline-flex gap-0.5">
                                <button type="button" title={`Edit ${who}`} aria-label={`Edit ${who}`} disabled={rb}
                                  onClick={() => editRound(r)} className={ROW_ACTION}><PencilIcon /></button>
                                <button type="button" title={`Delete ${who}`} aria-label={`Delete ${who}`} disabled={rb}
                                  onClick={() => setConfirmDelete(r)} className={`${ROW_ACTION} hover:!text-blood hover:!bg-redbg/60`}><TrashIcon /></button>
                              </span>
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
      {editing?.kind === 'round' && (
        <Modal title="Edit result" sub={`${editing.row.rider} on ${editing.row.horse}`} wide onClose={() => setEditing(null)}
          footer={EditActions({ busy: saving, onCancel: () => setEditing(null), onSave: saveRound })}>
          {formErr && <p role="alert" className="mb-4 rounded-md border border-blood/40 bg-redbg/40 px-3 py-2 text-[13px] text-blood">{formErr}</p>}
          <div className="grid gap-x-4 gap-y-4 md:grid-cols-2">
            <Field label="Rider" hint="Type an existing name to move the result, or a new name to create the rider.">
              <input className={FIELD} value={form.rider} maxLength={200} onChange={(e) => setForm({ ...form, rider: e.target.value })} />
            </Field>
            <Field label="Horse">
              <input className={FIELD} value={form.horse} maxLength={200} onChange={(e) => setForm({ ...form, horse: e.target.value })} />
            </Field>
            <Field label="Place">
              <input className={`${FIELD} tabular-nums`} inputMode="numeric" value={form.finish_place} placeholder="–" onChange={(e) => setForm({ ...form, finish_place: e.target.value })} />
            </Field>
            <Field label="Status">
              <Dropdown variant="input" ariaLabel="Status" value={form.status} block
                options={STATUSES.map((st) => ({ value: st, label: label(st) }))}
                onSelect={(o) => setForm({ ...form, status: o.value })} />
            </Field>
            <Field label="Faults">
              <input className={`${FIELD} tabular-nums`} inputMode="decimal" value={form.jump_faults} placeholder="0" onChange={(e) => setForm({ ...form, jump_faults: e.target.value })} />
            </Field>
            <Field label="Time faults">
              <input className={`${FIELD} tabular-nums`} inputMode="decimal" value={form.time_faults} placeholder="0" onChange={(e) => setForm({ ...form, time_faults: e.target.value })} />
            </Field>
            <Field label="Time (seconds)" hint="Points and clear round are recalculated on save.">
              <input className={`${FIELD} tabular-nums`} inputMode="decimal" value={form.time_seconds} placeholder="–" onChange={(e) => setForm({ ...form, time_seconds: e.target.value })} />
            </Field>
          </div>
        </Modal>
      )}
      {editing?.kind === 'class' && (
        <Modal title="Rename class" sub={event.name} onClose={() => setEditing(null)}
          footer={EditActions({ busy: saving, onCancel: () => setEditing(null), onSave: saveClass })}>
          {formErr && <p role="alert" className="mb-4 rounded-md border border-blood/40 bg-redbg/40 px-3 py-2 text-[13px] text-blood">{formErr}</p>}
          <Field label="Class name" hint={editing.row.raw_name && editing.row.raw_name !== editing.row.name ? `Imported as: ${editing.row.raw_name}` : undefined}>
            <input className={FIELD} value={form.name} maxLength={200} onChange={(e) => setForm({ ...form, name: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter') saveClass(); }} />
          </Field>
        </Modal>
      )}
      {confirmDelete && (
        <ConfirmDialog
          title="Delete this result?"
          body={<><p className="mb-2 font-semibold text-body">{confirmDelete.rider} on {confirmDelete.horse}</p><p>It leaves the event page, rankings and history at once. The full row stays in the Audit log.</p></>}
          confirmLabel="Delete result"
          busy={busyId === confirmDelete.id}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={deleteRound}
        />
      )}
      <p className="text-[12px] text-faint">Need a missing result? Use <Link href="/admin/results/add" className="text-sky">Add result</Link>. Deleted results are kept in the Audit log.</p>
    </>
  );
}

function BackLink() {
  return <Link href="/admin/events" className="mb-2 inline-block lg:hidden text-[13px] text-sky no-underline hover:underline">← Events</Link>;
}
