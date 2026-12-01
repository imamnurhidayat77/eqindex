'use client';
// Edit the live (published) results of one event in the same table as
// Results review: classes grouped by day, click a cell to fix it, series per
// class, add or delete a rider, hide a class. Every change saves at once to
// the live tables, is rescored by the DB and audited.
// Used by Admin → Events → Edit results and by Results review (Live results).
import { useEffect, useMemo, useState } from 'react';
import { CARD, badge, BADGE } from '../lib/admin-tokens';
import { FIELD } from './AdminForm';
import { useAdminApi } from './useAdminApi';
import Modal, { EditActions, Field } from './Modal';
import ReviewTable from '../app/admin/assistant/ReviewTable';

const SMALL_BTN = 'whitespace-nowrap rounded-md border px-2.5 py-1 text-[12px] font-semibold cursor-pointer bg-transparent transition-[background-color,border-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] motion-reduce:active:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold disabled:opacity-40 disabled:cursor-not-allowed';
// Review table field → PATCH /admin/rounds/:id field.
const ROUND_FIELD = {
  placing: 'finish_place', rider_name: 'rider', horse_name: 'horse', faults: 'jump_faults', time: 'time_seconds', status: 'status',
  round2_faults: 'round2_faults', round2_time: 'round2_time_seconds', jumpoff_faults: 'jumpoff_faults', jumpoff_time: 'jumpoff_time_seconds',
};
const num = (v) => (v === null || v === undefined ? '' : String(Number(v)));

// Live rounds → review records (one per round), in class order.
function toRecords(classes, rounds) {
  const byClass = new Map(classes.map((c) => [c.id, c]));
  const order = new Map(classes.map((c, i) => [c.id, i]));
  return [...rounds]
    .filter((r) => byClass.has(r.class_id))
    .sort((a, b) => order.get(a.class_id) - order.get(b.class_id))
    .map((r) => {
      const c = byClass.get(r.class_id);
      return {
        id: r.id, class_id: c.id,
        class_name: c.name, class_raw: c.raw_name || c.name, class_date: (c.class_date || '').slice(0, 10),
        ...(c.series_key ? { series_key: c.series_key } : {}),
        placing: r.finish_place ?? '', rider_name: r.rider, horse_name: r.horse,
        faults: num(r.jump_faults), time_faults: num(r.time_faults), time: num(r.time_seconds),
        round2_faults: num(r.round2_faults), round2_time: num(r.round2_time_seconds),
        jumpoff_faults: num(r.jumpoff_faults), jumpoff_time: num(r.jumpoff_time_seconds),
        ...(r.status && r.status !== 'finished' ? { status: r.status } : {}),
        points: r.points,
      };
    });
}

export default function LiveResults({ eventId, onLoaded = null }) {
  const call = useAdminApi();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [seriesKeys, setSeriesKeys] = useState([]);
  const [details, setDetails] = useState(null); // class being edited in the details dialog
  const [form, setForm] = useState({});
  const [formErr, setFormErr] = useState('');

  async function load() {
    try {
      const d = await call(`/admin/events/${eventId}/results`);
      setData(d); onLoaded?.(d);
    } catch (e) { setErr(/401|403/.test(e.message) ? 'Admin login required.' : e.message); }
  }
  useEffect(() => { load(); }, [eventId]);
  useEffect(() => {
    call('/admin/series').then((d) => setSeriesKeys((d || []).map((x) => x.series_key).filter(Boolean))).catch(() => {});
  }, []);

  const records = useMemo(() => (data ? toRecords(data.classes, data.rounds) : []), [data]);
  const classOf = useMemo(() => new Map((data?.classes || []).map((c) => [c.id, c])), [data]);
  // Points shown like a dry run. `stale` keeps open classes open after a save.
  const preview = useMemo(() => ({
    dry_run: true, stale: true,
    rows: records.map((r, i) => ({ line: i + 1, ok: true, preview: { points: r.points != null ? Number(r.points) : '–' } })),
  }), [records]);
  const classFor = (group) => classOf.get(records[group.rows[0].index]?.class_id);

  // Runs one change, then reads the event back (points and names come from the DB).
  async function run(fn) {
    setErr(''); setBusy(true);
    try { await fn(); } catch (e) { setErr(e.message); }
    await load();
    setBusy(false);
  }
  const patchClass = (id, body) => call(`/admin/classes/${id}`, { method: 'PATCH', body: JSON.stringify(body) });

  const onEdit = (index, field, value) => {
    const rec = records[index];
    const key = ROUND_FIELD[field];
    if (!rec || !key) return;
    const v = field === 'status' ? (value || 'finished') : value;
    return run(() => call(`/admin/rounds/${rec.id}`, { method: 'PATCH', body: JSON.stringify({ [key]: v }) }));
  };
  const onDelete = (index) => run(() => call(`/admin/rounds/${records[index].id}`, { method: 'DELETE' }));
  const onRenameClass = (indexes, name) => run(() => patchClass(records[indexes[0]].class_id, { name }));
  const onClassSeries = (indexes, key) => run(() => patchClass(records[indexes[0]].class_id, { series_key: key || '' }));
  const onAddRow = (group, f) => run(() => call('/admin/results', {
    method: 'POST',
    body: JSON.stringify({ class_id: records[group.rows[0].index].class_id, rider_name: f.rider_name, horse_name: f.horse_name, placing: f.placing }),
  }).catch((e) => { throw new Error(/duplicate/.test(e.message) ? 'That rider and horse already have a result in this class.' : e.message); }));
  const setVisible = (cls, on) => run(() => patchClass(cls.id, { is_active: on }));

  function openDetails(cls) {
    setForm({ class_date: (cls.class_date || '').slice(0, 10), height_cm: cls.height_cm ?? '' });
    setFormErr(''); setDetails(cls);
  }
  async function saveDetails() {
    const patch = {};
    if (form.class_date !== (details.class_date || '').slice(0, 10)) patch.class_date = form.class_date;
    if (String(form.height_cm).trim() !== String(details.height_cm ?? '')) patch.height_cm = String(form.height_cm).trim();
    if (!Object.keys(patch).length) { setDetails(null); return; }
    setBusy(true); setFormErr('');
    try { await patchClass(details.id, patch); setDetails(null); await load(); }
    catch (e) { setFormErr(e.message); }
    setBusy(false);
  }

  if (!data) return <section className={CARD}><p className={err ? 'text-blood text-sm' : 'text-muted text-sm'}>{err || 'Loading…'}</p></section>;
  const empty = data.classes.filter((c) => !data.rounds.some((r) => r.class_id === c.id));

  return (
    <>
      {err && <p role="alert" className="mb-3 rounded-md border border-blood/40 bg-redbg/40 px-3 py-2 text-[13px] text-blood">{err}</p>}
      {!records.length
        ? <p className="text-sm text-muted">This event has no live results yet.</p>
        : (
          <ReviewTable live records={records} preview={preview} seriesKeys={seriesKeys} disabled={busy}
            onEdit={onEdit} onReplace={() => {}} onRenameClass={onRenameClass} onClassSeries={onClassSeries}
            onDelete={onDelete} onAddRow={onAddRow} defaultOnlyIssues={false} pageScroll startCollapsed
            groupTone={(g) => (classFor(g)?.is_active === false ? 'border-l-gold opacity-70' : 'border-l-transparent')}
            groupActions={(g) => {
              const cls = classFor(g);
              if (!cls) return null;
              const on = cls.is_active !== false;
              return (
                <span className="inline-flex items-center gap-1.5">
                  {!on && <span className={`${badge(BADGE.gold)} whitespace-nowrap`}>Hidden</span>}
                  <button type="button" disabled={busy} onClick={() => openDetails(cls)} aria-label={`Date and height of ${cls.name}`}
                    className={`${SMALL_BTN} border-line text-body hover:border-faint/60 hover:text-white`}>Date &amp; height</button>
                  <button type="button" disabled={busy} onClick={() => setVisible(cls, !on)} aria-pressed={!on}
                    aria-label={`${on ? 'Hide' : 'Show'} ${cls.name}`}
                    title={on ? 'Take this class off the public site without deleting it' : 'Put this class back on the public site'}
                    className={`${SMALL_BTN} ${on ? 'border-line text-body hover:border-blood/60 hover:text-blood' : 'border-moss text-moss hover:bg-greenbg'}`}>
                    {on ? 'Hide class' : 'Show class'}
                  </button>
                </span>
              );
            }} />
        )}
      {empty.length > 0 && (
        <p className="mt-2 text-[12px] text-faint">Classes with no results: {empty.map((c) => c.name).join(', ')}.</p>
      )}
      {details && (
        <Modal title="Date and height" sub={details.name} onClose={() => setDetails(null)}
          footer={EditActions({ busy, onCancel: () => setDetails(null), onSave: saveDetails })}>
          {formErr && <p role="alert" className="mb-4 rounded-md border border-blood/40 bg-redbg/40 px-3 py-2 text-[13px] text-blood">{formErr}</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Date">
              <input type="date" className={`${FIELD} w-full`} value={form.class_date} min={data.event.date_start?.slice(0, 10)} max={data.event.date_end?.slice(0, 10)}
                onChange={(e) => setForm({ ...form, class_date: e.target.value })} />
            </Field>
            <Field label="Height (cm)">
              <input className={`${FIELD} w-full tabular-nums`} inputMode="numeric" value={form.height_cm} placeholder="–"
                onChange={(e) => setForm({ ...form, height_cm: e.target.value })} />
            </Field>
          </div>
        </Modal>
      )}
    </>
  );
}

