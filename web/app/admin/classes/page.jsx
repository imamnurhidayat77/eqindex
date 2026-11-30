'use client';
import { useEffect, useState } from 'react';
import { CARD, H1, SUB, TABLE, TABLEWRAP, TD, TH, NUM } from '../../../lib/admin-tokens';
import { FIELD } from '../../../components/AdminForm';
import { useAdminApi } from '../../../components/useAdminApi';
import { TableEmpty } from '../../../components/EmptyState';
import { Pagination } from '../../../components/list-controls';
import Switch, { LabeledSwitch } from '../../../components/Switch';
import Dropdown from '../../../components/Dropdown';
import { keyOptions, keyLabel, FALLBACK_CATS } from '../../../lib/categories';
import { fmtDay } from '../../../lib/dates';
import Modal, { EditActions, Field } from '../../../components/Modal';
import { PencilIcon, ROW_ACTION } from '../../../components/AdminTable';

// Class rider-category options come from the rider_categories master table
// (Admin → Categories). Stored values are master keys; '' = open/unrestricted.

// Per-class on/off switches. Switched-off classes stay in the DB (audit trail,
// profiles keep raw history) but are excluded from rankings, trends and every
// aggregate. Category-wide switches live under Admin → Settings.
export default function AdminClasses() {
  const [q, setQ] = useState('');
  const [fTracked, setFTracked] = useState('');
  const [fWC, setFWC] = useState('');
  const [fCat, setFCat] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(15);
  const [busyId, setBusyId] = useState(null);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');
  const call = useAdminApi();
  const [cats, setCats] = useState(null);
  useEffect(() => {
    let live = true;
    call('/admin/categories').then((d) => { if (live) setCats(d || []); }).catch(() => { if (live) setCats([]); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function load(query) {
    setLoading(true); setErr('');
    try {
      const p = new URLSearchParams({ limit: '200' });
      if (query.trim().length >= 2) p.set('q', query.trim());
      setRows(await call(`/admin/classes?${p}`) || []); setPage(1);
    } catch (e) { setErr(e.message); setRows([]); }
    setLoading(false);
  }
  useEffect(() => {
    const t = setTimeout(() => load(q), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [q]);
  async function flip(r) {
    setBusyId(r.id);
    try {
      const updated = await call(`/admin/classes/${r.id}`, {
        method: 'PATCH', body: JSON.stringify({ is_active: !(r.is_active ?? true) }),
      });
      setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, ...(updated || {}), is_active: updated?.is_active ?? !(r.is_active ?? true) } : x)));
    } catch (e) { setErr(e.message); }
    setBusyId(null);
  }

  async function flipWC(r) {
    setBusyId(r.id);
    try {
      const updated = await call(`/admin/classes/${r.id}`, {
        method: 'PATCH', body: JSON.stringify({ is_world_cup: !(r.is_world_cup ?? false) }),
      });
      setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, ...(updated || {}), is_world_cup: updated?.is_world_cup ?? !(r.is_world_cup ?? false) } : x)));
    } catch (e) { setErr(e.message); }
    setBusyId(null);
  }
  function startEdit(r) {
    setForm({
      name: r.name || '', class_type: r.class_type || '', height_cm: r.height_cm ?? '',
      rider_category: r.rider_category || '', is_active: r.is_active ?? true, is_world_cup: !!r.is_world_cup,
    });
    setFormErr(''); setEditing(r);
  }
  async function save() {
    const r = editing;
    const name = form.name.replace(/\s+/g, ' ').trim();
    if (!name) { setFormErr('Name cannot be empty.'); return; }
    const h = String(form.height_cm).trim();
    if (h && !/^\d{1,3}$/.test(h)) { setFormErr('Height must be a whole number of centimetres.'); return; }
    const next = {
      name, class_type: form.class_type.trim() || null, height_cm: h ? Number(h) : null,
      rider_category: form.rider_category || null, is_active: !!form.is_active, is_world_cup: !!form.is_world_cup,
    };
    const before = {
      name: r.name, class_type: r.class_type || null, height_cm: r.height_cm ?? null,
      rider_category: r.rider_category || null, is_active: r.is_active ?? true, is_world_cup: !!r.is_world_cup,
    };
    const patch = Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== before[k]));
    if (!Object.keys(patch).length) { setEditing(null); return; }
    setSaving(true); setFormErr('');
    try {
      const updated = await call(`/admin/classes/${r.id}`, { method: 'PATCH', body: JSON.stringify(patch) });
      setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, ...patch, ...(updated || {}) } : x)));
      setEditing(null);
    } catch (e) { setFormErr(e.message); }
    setSaving(false);
  }
  const filtered = rows.filter((r) => (!fTracked || (fTracked === 'on') === ((r.is_active ?? true) !== false))
    && (!fWC || (fWC === 'yes') === !!r.is_world_cup)
    && (!fCat || (fCat === 'open' ? !r.rider_category : r.rider_category === fCat)));
  const anyFilter = !!(fTracked || fWC || fCat);
  const pages = Math.max(1, Math.ceil(filtered.length / perPage));
  const safePage = Math.min(page, pages);
  const view = filtered.slice((safePage - 1) * perPage, safePage * perPage);
  const isCapped = q.trim().length < 2 && rows.length >= 200;
  const filterSel = (label, value, set, options) => (
    <Dropdown variant="input" ariaLabel={`Filter by ${label.toLowerCase()}`} value={value}
      options={[{ value: '', label: `${label}: All` }, ...options.map((o) => ({ ...o, label: `${label}: ${o.label}` }))]}
      onSelect={(o) => { set(o.value); setPage(1); }} />
  );
  const catList = cats === null ? FALLBACK_CATS : cats;
  const offN = filtered.filter((r) => r.is_active === false).length;

  return (
    <>
      <h1 className={H1}>Classes</h1>
      <p className={SUB}>
        Edit a class with the pencil. Tracked classes count in rankings and trends{offN > 0 && <>, <b className="text-body">{offN} switched off</b> in this view</>}.
        Category-wide switches live under Settings.
      </p>
      {err && <section className={CARD}><p className="text-blood text-sm">{err}</p></section>}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search class or event…" aria-label="Search class or event (at least 2 characters)"
          className={`${FIELD} w-full max-w-[320px]`} />
        {filterSel('Tracked', fTracked, setFTracked, [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }])}
        {filterSel('Category', fCat, setFCat, [{ value: 'open', label: 'Open' }, ...keyOptions(cats === null ? FALLBACK_CATS : cats)])}
        {filterSel('World Cup', fWC, setFWC, [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }])}
        {anyFilter && (
          <button type="button" onClick={() => { setFTracked(''); setFWC(''); setFCat(''); setPage(1); }}
            className="rounded-md px-2 py-[7px] text-[12px] text-muted hover:text-white bg-transparent border-0 cursor-pointer">Reset</button>
        )}
      </div>
      <section className={CARD}>
        <div className={TABLEWRAP}>
        <table className={TABLE}>
          <thead><tr>
            <th className={TH}>Class</th><th className={TH}>Event</th><th className={TH}>Date</th>
            <th className={TH}>Type</th><th className={`${TH} ${NUM}`}>Ht</th>
            <th className={`${TH} ${NUM}`}>Rounds</th><th className={TH}>Category</th><th className={TH}>Tracked</th><th className={TH}>World Cup</th>
            <th className={TH}><span className="sr-only">Edit</span></th>
          </tr></thead>
          <tbody>
            {view.map((r) => {
              const on = r.is_active ?? true;
              return (
                <tr key={r.id} className={on ? '' : '[&_*]:!text-faint'}>
                  <td className={`${TD} min-w-[280px]`}>
                    <button type="button" onClick={() => startEdit(r)}
                      className="text-left font-semibold text-white bg-transparent border-0 p-0 cursor-pointer hover:underline underline-offset-2 [overflow-wrap:anywhere]">
                      {r.name}
                    </button>
                    {r.raw_name && r.raw_name !== r.name && (
                      <p className="mt-0.5 text-[12px] text-faint [overflow-wrap:anywhere]">Original: {r.raw_name}</p>
                    )}
                  </td>
                  <td className={`${TD} text-muted`}>{r.event_name}</td>
                  <td className={`${TD} text-muted whitespace-nowrap`}>{fmtDay(r.class_date)}</td>
                  <td className={TD}>{r.class_type || '—'}</td>
                  <td className={`${TD} ${NUM} text-muted`}>{r.height_cm ? `${r.height_cm}cm` : '—'}</td>
                  <td className={`${TD} ${NUM} text-muted`}>{r.round_count}</td>
                  <td className={TD}>
                    <span className="inline-block whitespace-nowrap rounded-md border border-line px-2 py-0.5 text-[12px] text-muted">
                      {r.rider_category ? keyLabel(catList, r.rider_category) : 'Open'}
                    </span>
                  </td>
                  <td className={TD}>
                    <Switch
                      on={on}
                      onFlip={() => flip(r)}
                      label={`${r.name} tracked`}
                      disabled={busyId === r.id}
                      size="sm"
                    />
                  </td>
                  <td className={TD}>
                    <Switch
                      on={!!r.is_world_cup}
                      onFlip={() => flipWC(r)}
                      label={`${r.name} World Cup class`}
                      disabled={busyId === r.id}
                      size="sm"
                    />
                  </td>
                  <td className={`${TD} text-right`}>
                    <button title={`Edit ${r.name}`} aria-label={`Edit ${r.name}`} onClick={() => startEdit(r)} className={ROW_ACTION}><PencilIcon /></button>
                  </td>
                </tr>
              );
            })}
            {!view.length && !loading && (
              <TableEmpty icon="📋" title={q || anyFilter ? 'No classes match' : 'No classes recorded yet'} hint={q || anyFilter ? 'Try a different search or filter.' : 'Classes appear here once results are imported.'} />
            )}
            {loading && <tr><td colSpan={10} className="px-2 py-4">
              <span className="flex flex-col gap-2 py-1" aria-hidden="true" aria-label="Loading">
                {[0, 1, 2].map((i) => <span key={i} className="sk h-3.5 w-full" />)}
              </span>
            </td></tr>}
          </tbody>
        </table>
        </div>
        {isCapped && <p className="mt-3 text-[12px] text-faint">Showing the latest 200 classes. Search by class or event to find older ones.</p>}
        <Pagination page={safePage} pages={pages} setPage={setPage} perPage={perPage} setPerPage={setPerPage} total={filtered.length} perPageOptions={[15, 25, 50, 100]} variant="input" />
      </section>

      {editing && (
        <Modal title="Edit class" sub={editing.event_name ? `${editing.event_name}${editing.class_date ? `, ${fmtDay(editing.class_date)}` : ''}` : undefined}
          onClose={() => setEditing(null)}
          footer={EditActions({ busy: saving, onCancel: () => setEditing(null), onSave: save })}>
          {formErr && <p role="alert" className="mb-4 rounded-md border border-blood/40 bg-redbg/40 px-3 py-2 text-[13px] text-blood">{formErr}</p>}
          <div className="grid gap-x-4 gap-y-4 md:grid-cols-2">
            <Field label="Name" wide hint={editing.raw_name && editing.raw_name !== editing.name ? `Imported as: ${editing.raw_name}` : 'Shown on the event page and in rider and horse history.'}>
              <input className={FIELD} value={form.name} maxLength={200} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="Type">
              <input className={FIELD} value={form.class_type} maxLength={60} placeholder="e.g. Open" onChange={(e) => setForm({ ...form, class_type: e.target.value })} />
            </Field>
            <Field label="Height (cm)">
              <input className={FIELD} inputMode="numeric" value={form.height_cm} placeholder="e.g. 110" onChange={(e) => setForm({ ...form, height_cm: e.target.value })} />
            </Field>
            <Field label="Rider category" wide hint="Open means any rider. A category limits the class to that Weekend Best bucket.">
              <Dropdown variant="input" ariaLabel="Rider category" value={form.rider_category} block
                options={[{ value: '', label: 'Open' }, ...keyOptions(catList, form.rider_category)]}
                onSelect={(o) => setForm({ ...form, rider_category: o.value })} />
            </Field>
            <Field label="Tracked" hint="Off keeps the class but leaves it out of rankings and trends.">
              <LabeledSwitch on={!!form.is_active} onFlip={() => setForm({ ...form, is_active: !form.is_active })} label="Tracked" onText="On" offText="Off" />
            </Field>
            <Field label="World Cup class">
              <LabeledSwitch on={!!form.is_world_cup} onFlip={() => setForm({ ...form, is_world_cup: !form.is_world_cup })} label="World Cup class" onText="Yes" offText="No" />
            </Field>
          </div>
        </Modal>
      )}
    </>
  );
}
