'use client';
import { useEffect, useMemo, useState } from 'react';
import { CARD, EMPTY, H1, SUB, TABLE, TABLEWRAP, TD, TH, NUM, BTN_PRIMARY, LINK } from '../../../lib/admin-tokens';
import { FIELD, AREA, LABEL } from '../../../components/AdminForm';
import { useAdminApi } from '../../../components/useAdminApi';
import { TableRowsSk } from '../../../components/Skeletons';
import Modal, { ConfirmDialog, BTN_OUTLINE } from '../../../components/Modal';
import { PencilIcon, TrashIcon, ROW_ACTION } from '../../../components/AdminTable';
import Dropdown from '../../../components/Dropdown';
import { Pagination } from '../../../components/list-controls';
import { usePaged } from '../../../components/usePaged';

const EMPTY_FORM = { name: '', country: '', region: '', website: '', notes: '' };
const USE_FILTERS = [
  { value: '', label: 'Horses: All' },
  { value: 'used', label: 'Horses: Has horses' },
  { value: 'unused', label: 'Horses: None' },
];
const horsesLabel = (n) => `${n} horse${n === 1 ? '' : 's'}`;

export default function AdminBreeders() {
  const call = useAdminApi();
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');
  const [useF, setUseF] = useState('');
  const [editing, setEditing] = useState(null); // {} for new, a row for edit
  const [form, setForm] = useState(EMPTY_FORM);
  const [deleting, setDeleting] = useState(null);
  const [moveTo, setMoveTo] = useState('');
  const [err, setErr] = useState('');
  const [formErr, setFormErr] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true); setErr('');
    try { setRows(await call('/admin/breeders') || []); }
    catch (e) { setErr(e.message); }
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => (!needle || r.name.toLowerCase().includes(needle) || (r.region || '').toLowerCase().includes(needle))
      && (!useF || (useF === 'used') === r.horses > 0));
  }, [rows, q, useF]);
  const { view, pager } = usePaged(shown);

  function open(r) {
    setEditing(r || {});
    setForm(r ? { name: r.name, country: r.country || '', region: r.region || '', website: r.website || '', notes: r.notes || '' } : EMPTY_FORM);
    setFormErr('');
  }
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function save() {
    setBusy(true); setFormErr('');
    try {
      const body = JSON.stringify(form);
      if (editing.id) {
        const out = await call(`/admin/breeders/${editing.id}`, { method: 'PATCH', body });
        setNotice(out?.horses ? `Saved. ${horsesLabel(out.horses)} now show “${form.name.trim()}”.` : `“${form.name.trim()}” saved.`);
      } else {
        await call('/admin/breeders', { method: 'POST', body });
        setNotice(`“${form.name.trim()}” added.`);
      }
      setEditing(null);
      await load();
    } catch (e) { setFormErr(e.message); }
    setBusy(false);
  }

  async function remove() {
    const r = deleting;
    setBusy(true); setErr('');
    try {
      const qs = r.horses ? (moveTo ? `?move_to=${moveTo}` : '?clear=1') : '';
      const out = await call(`/admin/breeders/${r.id}${qs}`, { method: 'DELETE' });
      setNotice(out?.moved_to ? `“${r.name}” deleted. ${horsesLabel(out.horses)} moved to “${out.moved_to}”.`
        : out?.horses ? `“${r.name}” deleted. ${horsesLabel(out.horses)} now have no breeder.` : `“${r.name}” deleted.`);
      setDeleting(null);
      await load();
    } catch (e) { setErr(e.message); setDeleting(null); }
    setBusy(false);
  }

  const moveOptions = deleting ? [
    { value: '', label: 'Leave those horses without a breeder' },
    ...rows.filter((r) => r.id !== deleting.id).map((r) => ({ value: r.id, label: r.name })),
  ] : [];

  return (
    <>
      <h1 className={H1}>Breeders / Producers</h1>
      <p className={SUB}>The list horses pick their breeder from. Renaming a breeder updates every horse that uses it. A breeder typed on a horse that is not here yet is added automatically.</p>
      {err && <section className={CARD}><p className="text-blood text-sm">{err}</p></section>}
      {notice && <section className={CARD}><p className="text-moss text-sm">{notice}</p></section>}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input className={FIELD} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search breeder or region…"
          aria-label="Search breeders" style={{ maxWidth: 320, width: '100%' }} />
        <Dropdown variant="input" ariaLabel="Filter by horses" value={useF} options={USE_FILTERS} onSelect={(o) => setUseF(o.value)} />
        <button className={`${BTN_PRIMARY} ml-auto`} onClick={() => open(null)}>+ New breeder</button>
      </div>
      <section className={CARD}>
        <div className={TABLEWRAP}>
          <table className={TABLE}>
            <thead><tr>
              <th className={TH}>Breeder</th><th className={TH}>Region</th><th className={TH}>Country</th>
              <th className={`${TH} ${NUM}`}>Horses</th><th className={TH}><span className="sr-only">Actions</span></th>
            </tr></thead>
            <tbody>
              {!loading && view.map((r) => (
                <tr key={r.id}>
                  <td className={`${TD} max-w-[360px]`}>
                    <b className="break-words">{r.name}</b>
                    {r.website && <div className="text-[11px] truncate"><a className={LINK} href={r.website} target="_blank" rel="noopener noreferrer">{r.website.replace(/^https?:\/\//, '')}</a></div>}
                  </td>
                  <td className={`${TD} text-muted`}>{r.region || '—'}</td>
                  <td className={`${TD} text-muted`}>{r.country || '—'}</td>
                  <td className={`${TD} ${NUM}`}>
                    {r.horses ? <a className={LINK} href={`/breeders/${encodeURIComponent(r.name)}`} target="_blank" rel="noopener noreferrer">{r.horses}</a> : <span className="text-faint">0</span>}
                  </td>
                  <td className={`${TD} whitespace-nowrap text-right`}>
                    <span className="inline-flex gap-0.5">
                      <button title={`Edit ${r.name}`} aria-label={`Edit ${r.name}`} onClick={() => open(r)} className={ROW_ACTION}><PencilIcon /></button>
                      <button title={`Delete ${r.name}`} aria-label={`Delete ${r.name}`} onClick={() => { setMoveTo(''); setDeleting(r); }}
                        className={`${ROW_ACTION} hover:!text-blood hover:!bg-redbg/60`}><TrashIcon /></button>
                    </span>
                  </td>
                </tr>
              ))}
              {!view.length && !loading && <tr><td colSpan={5} className={EMPTY}>{rows.length ? 'No breeders match.' : 'No breeders yet.'}</td></tr>}
              {loading && <TableRowsSk rows={6} />}
            </tbody>
          </table>
        </div>
        <Pagination {...pager} />
      </section>

      {editing && (
        <Modal title={editing.id ? `Edit ${editing.name}` : 'New breeder'}
          sub={editing.id && editing.horses ? `Used by ${horsesLabel(editing.horses)}. A new name shows on all of them.` : 'Shown on horse profiles exactly as typed.'}
          onClose={() => setEditing(null)}
          footer={[
            <button key="c" onClick={() => setEditing(null)} disabled={busy} className={BTN_OUTLINE}>Cancel</button>,
            <button key="s" onClick={save} disabled={busy || !form.name.trim()}
              className={`${BTN_PRIMARY} disabled:opacity-60`}>{busy ? 'Saving…' : editing.id ? 'Save changes' : 'Add breeder'}</button>,
          ]}>
          {formErr && <p className="text-blood text-sm mb-3" role="alert">{formErr}</p>}
          <div className="grid gap-4 md:grid-cols-2">
            <label className="flex flex-col gap-2 md:col-span-2"><span className={LABEL}>Name</span>
              <input className={FIELD} value={form.name} onChange={set('name')} placeholder="Waikato Stud" maxLength={200} autoFocus /></label>
            <label className="flex flex-col gap-2"><span className={LABEL}>Region</span>
              <input className={FIELD} value={form.region} onChange={set('region')} placeholder="Waikato" maxLength={80} /></label>
            <label className="flex flex-col gap-2"><span className={LABEL}>Country</span>
              <input className={FIELD} value={form.country} onChange={set('country')} placeholder="NZL" maxLength={60} /></label>
            <label className="flex flex-col gap-2 md:col-span-2"><span className={LABEL}>Website</span>
              <input className={FIELD} type="url" value={form.website} onChange={set('website')} placeholder="https://…" maxLength={300} /></label>
            <label className="flex flex-col gap-2 md:col-span-2"><span className={LABEL}>Notes (admin only)</span>
              <textarea className={AREA} rows={3} value={form.notes} onChange={set('notes')} maxLength={2000} /></label>
          </div>
        </Modal>
      )}

      {deleting && (
        <ConfirmDialog
          title={`Delete “${deleting.name}”?`}
          confirmLabel={deleting.horses && moveTo ? 'Move horses and delete' : 'Delete breeder'}
          busy={busy}
          onCancel={() => setDeleting(null)}
          onConfirm={remove}
          body={deleting.horses ? (
            <div className="flex flex-col gap-3">
              <p>{horsesLabel(deleting.horses)} use this breeder. Use this to fold a misspelt duplicate into the right breeder.</p>
              <label className="flex flex-col gap-2"><span className={LABEL}>Move those horses to</span>
                <Dropdown variant="input" ariaLabel="Move horses to" value={moveTo} options={moveOptions} searchable block
                  onSelect={(o) => setMoveTo(o.value)} /></label>
            </div>
          ) : 'No horses use this breeder.'}
        />
      )}
    </>
  );
}
