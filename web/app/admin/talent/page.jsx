'use client';
import { useEffect, useMemo, useState } from 'react';
import { API } from '../../../lib/api';
import { CARD, EMPTY, H1, SUB, TABLE, TABLEWRAP, TD, TH, BTN_PRIMARY, LINK } from '../../../lib/admin-tokens';
import { FIELD, LABEL } from '../../../components/AdminForm';
import { useAdminApi } from '../../../components/useAdminApi';
import { TableRowsSk } from '../../../components/Skeletons';
import Modal, { ConfirmDialog, BTN_OUTLINE } from '../../../components/Modal';
import { PencilIcon, TrashIcon, ROW_ACTION } from '../../../components/AdminTable';
import Dropdown from '../../../components/Dropdown';
import Combobox from '../../../components/Combobox';
import TalentFern from '../../../components/TalentFern';
import { TALENT_LEVELS, talentLevel } from '../../../lib/talent';

const EMPTY_FORM = { level: 'potential', rider_name: '', horse_name: '' };
const LEVEL_OPTIONS = TALENT_LEVELS.map((l) => ({ value: l.key, label: `${l.fern} · ${l.squad}` }));
const SQUAD_FILTERS = [{ value: '', label: 'Squad: All' }, ...TALENT_LEVELS.map((l) => ({ value: l.key, label: `Squad: ${l.fern}` }))];
const LINK_FILTERS = [
  { value: '', label: 'EQIndex: All' },
  { value: 'linked', label: 'EQIndex: Has results' },
  { value: 'missing', label: 'EQIndex: No results yet' },
];
// Name box that suggests existing EQIndex riders or horses as you type
// (/admin/lookup). A name not in EQIndex yet can still be kept as typed.
function NameField({ type, value, onChange, placeholder, ariaLabel }) {
  const [options, setOptions] = useState([]);
  useEffect(() => {
    const q = value.trim();
    if (q.length < 2) { setOptions([]); return undefined; }
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`${API}/admin/lookup?type=${type}&q=${encodeURIComponent(q)}`, { credentials: 'include' });
        if (res.ok) setOptions(((await res.json()).data || []).map((r) => ({ value: r.id, label: r.name })));
      } catch { /* keep the last list */ }
    }, 200);
    return () => clearTimeout(t);
  }, [type, value]);
  return (
    <Combobox value={value} onChange={onChange} options={options} allowCreate createLabel="Not in EQIndex yet, use"
      placeholder={placeholder} ariaLabel={ariaLabel} maxLength={120} />
  );
}

const isLinked = (r) => r.riders.length > 0 && (!r.horse_name || r.horses.length > 0);
const memberLabel = (r) => (r.horse_name ? `${r.rider_name} with ${r.horse_name}` : r.rider_name);

// What a squad name matches in EQIndex: a link, a warning for a name shared
// by more than one record, or a note that it has no results yet.
function Match({ name, records, kind }) {
  if (!name) return <span className="text-faint">—</span>;
  const base = kind === 'horse' ? '/horses' : '/riders';
  return (
    <div className="min-w-0">
      <b className="break-words">{name}</b>
      <div className="text-[12px]">
        {!records.length && <span className="text-faint">No results in EQIndex yet</span>}
        {records.length === 1 && records[0].name.toLowerCase() !== name.toLowerCase() && (
          <span className="text-muted">Matched by alias: <a className={LINK} href={`${base}/${records[0].slug || records[0].id}`} target="_blank" rel="noopener noreferrer">{records[0].name}</a></span>
        )}
        {records.length === 1 && records[0].name.toLowerCase() === name.toLowerCase() && (
          <a className={`${LINK} text-muted`} href={`${base}/${records[0].slug || records[0].id}`} target="_blank" rel="noopener noreferrer">Open profile</a>
        )}
        {records.length > 1 && (
          <span className="text-ember">Matches {records.length} records: {records.map((x) => x.name).join(', ')}. Merge them so only one shows the fern.</span>
        )}
      </div>
    </div>
  );
}

export default function AdminTalentSquads() {
  const call = useAdminApi();
  const [seasons, setSeasons] = useState([]);
  const [season, setSeason] = useState('');
  const [squadF, setSquadF] = useState('');
  const [linkF, setLinkF] = useState('');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  const [editing, setEditing] = useState(null); // {} for new, a row for edit
  const [form, setForm] = useState(EMPTY_FORM);
  const [deleting, setDeleting] = useState(null);
  const [err, setErr] = useState('');
  const [formErr, setFormErr] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`${API}/seasons`).then((r) => r.json()).then((j) => {
      const list = j.data || [];
      setSeasons(list);
      setSeason((list.find((s) => s.is_current) || list[0])?.key || '');
    }).catch(() => setErr('Could not load seasons.'));
  }, []);

  async function load() {
    if (!season) return;
    setLoading(true); setErr('');
    try { setRows(await call(`/admin/talent-squads?season=${encodeURIComponent(season)}`) || []); }
    catch (e) { setErr(e.message); }
    setLoading(false);
  }
  useEffect(() => { load(); }, [season]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => (!squadF || r.level === squadF)
      && (!linkF || (linkF === 'linked') === isLinked(r))
      && (!needle || `${r.rider_name} ${r.horse_name || ''}`.toLowerCase().includes(needle)));
  }, [rows, squadF, linkF, q]);
  const groups = useMemo(() => TALENT_LEVELS.map((l) => ({ level: l, rows: shown.filter((r) => r.level === l.key) })), [shown]);
  const filtered = squadF || linkF || q.trim();
  const seasonLabel = seasons.find((s) => s.key === season)?.label || season;
  const unmatched = rows.filter((r) => !r.riders.length).length;

  function open(r) {
    setEditing(r || {});
    setForm(r ? { level: r.level, rider_name: r.rider_name, horse_name: r.horse_name || '' } : EMPTY_FORM);
    setFormErr('');
  }

  async function save() {
    setBusy(true); setFormErr('');
    try {
      const body = JSON.stringify({ ...form, season });
      if (editing.id) await call(`/admin/talent-squads/${editing.id}`, { method: 'PATCH', body });
      else await call('/admin/talent-squads', { method: 'POST', body });
      setNotice(`${memberLabel({ rider_name: form.rider_name.trim(), horse_name: form.horse_name.trim() })} saved in the ${talentLevel(form.level).squad}.`);
      setEditing(null);
      await load();
    } catch (e) { setFormErr(e.message); }
    setBusy(false);
  }

  async function remove() {
    const r = deleting;
    setBusy(true); setErr('');
    try {
      await call(`/admin/talent-squads/${r.id}`, { method: 'DELETE' });
      setNotice(`${memberLabel(r)} removed from the ${talentLevel(r.level).squad}.`);
      setDeleting(null);
      await load();
    } catch (e) { setErr(e.message); setDeleting(null); }
    setBusy(false);
  }

  return (
    <>
      <h1 className={H1}>Talent squads</h1>
      <p className={SUB}>ESNZ talent squads per season. Riders and horses here get a coloured fern next to their name on the public site. Names are matched to EQIndex by name or alias, so someone with no results yet gets the fern as soon as their results are imported. Only the current season shows on the site.</p>
      {err && <section className={CARD}><p className="text-blood text-sm" role="alert">{err}</p></section>}
      {notice && <section className={CARD}><p className="text-moss text-sm" role="status">{notice}</p></section>}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Dropdown variant="input" ariaLabel="Season" value={season}
          options={seasons.map((s) => ({ value: s.key, label: `Season ${s.label}${s.is_current ? ' (current)' : ''}` }))}
          onSelect={(o) => setSeason(o.value)} />
        <Dropdown variant="input" ariaLabel="Filter by squad" value={squadF} options={SQUAD_FILTERS} onSelect={(o) => setSquadF(o.value)} />
        <Dropdown variant="input" ariaLabel="Filter by EQIndex match" value={linkF} options={LINK_FILTERS} onSelect={(o) => setLinkF(o.value)} />
        <input className={FIELD} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search rider or horse…"
          aria-label="Search squad members" style={{ maxWidth: 240, width: '100%' }} />
        {!loading && !!rows.length && (
          <span className="text-[13px] text-muted">{filtered ? `${shown.length} of ${rows.length}` : rows.length} entries{unmatched ? ` · ${unmatched} not in EQIndex yet` : ''}</span>
        )}
        <button className={`${BTN_PRIMARY} ml-auto`} onClick={() => open(null)} disabled={!season}>+ Add to squad</button>
      </div>

      {loading && <section className={CARD}><table className={TABLE}><tbody><TableRowsSk rows={6} /></tbody></table></section>}
      {!loading && !rows.length && (
        <section className={CARD}><p className={EMPTY}>No squad members for {seasonLabel} yet.</p></section>
      )}
      {!loading && !!rows.length && !shown.length && (
        <section className={CARD}><p className={EMPTY}>No squad members match these filters.</p></section>
      )}
      {!loading && groups.filter((g) => g.rows.length).map(({ level, rows: list }) => (
        <section key={level.key} className={CARD} aria-labelledby={`squad-${level.key}`}>
          <h2 id={`squad-${level.key}`} className="mb-3 flex items-center gap-2 text-[15px] font-semibold">
            <TalentFern level={level} size={20} />
            {level.squad}
            <span className="text-[13px] font-normal text-muted">{level.fern} · {list.length}</span>
          </h2>
          <div className={TABLEWRAP}>
            <table className={`${TABLE} min-w-[560px] table-fixed`}>
              <thead><tr>
                <th className={`${TH} w-[45%]`}>Rider</th><th className={`${TH} w-[45%]`}>Horse</th><th className={`${TH} w-20`}><span className="sr-only">Actions</span></th>
              </tr></thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.id}>
                    <td className={`${TD} max-w-[360px] align-top`}><Match name={r.rider_name} records={r.riders} kind="rider" /></td>
                    <td className={`${TD} max-w-[360px] align-top`}><Match name={r.horse_name} records={r.horses} kind="horse" /></td>
                    <td className={`${TD} whitespace-nowrap text-right align-top`}>
                      <span className="inline-flex gap-0.5">
                        <button title={`Edit ${memberLabel(r)}`} aria-label={`Edit ${memberLabel(r)}`} onClick={() => open(r)} className={ROW_ACTION}><PencilIcon /></button>
                        <button title={`Remove ${memberLabel(r)}`} aria-label={`Remove ${memberLabel(r)}`} onClick={() => setDeleting(r)}
                          className={`${ROW_ACTION} hover:!text-blood hover:!bg-redbg/60`}><TrashIcon /></button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      {editing && (
        <Modal title={editing.id ? `Edit ${memberLabel(editing)}` : `Add to a ${seasonLabel} squad`}
          sub="Pick the rider and horse from EQIndex as you type. Both get the squad's fern."
          onClose={() => setEditing(null)}
          footer={[
            <button key="c" onClick={() => setEditing(null)} disabled={busy} className={BTN_OUTLINE}>Cancel</button>,
            <button key="s" onClick={save} disabled={busy || !form.rider_name.trim()}
              className={`${BTN_PRIMARY} disabled:opacity-60`}>{busy ? 'Saving…' : editing.id ? 'Save changes' : 'Add to squad'}</button>,
          ]}>
          {formErr && <p className="text-blood text-sm mb-3" role="alert">{formErr}</p>}
          <div className="grid gap-4">
            <label className="flex flex-col gap-2"><span className={LABEL}>Squad</span>
              <Dropdown variant="input" ariaLabel="Squad" value={form.level} options={LEVEL_OPTIONS} block
                onSelect={(o) => setForm({ ...form, level: o.value })} /></label>
            <label className="flex flex-col gap-2"><span className={LABEL}>Rider</span>
              <NameField type="rider" value={form.rider_name} onChange={(v) => setForm((f) => ({ ...f, rider_name: v }))} placeholder="Start typing a rider" ariaLabel="Rider" /></label>
            <label className="flex flex-col gap-2"><span className={LABEL}>Horse (optional)</span>
              <NameField type="horse" value={form.horse_name} onChange={(v) => setForm((f) => ({ ...f, horse_name: v }))} placeholder="Start typing a horse" ariaLabel="Horse" />
              <span className="text-[12px] text-muted">For the High Performance squads, which name a horse. Add one entry per horse.</span></label>
          </div>
        </Modal>
      )}

      {deleting && (
        <ConfirmDialog
          title={`Remove ${memberLabel(deleting)}?`}
          body={`They lose the ${talentLevel(deleting.level).fern.toLowerCase()} unless they are in another squad this season.`}
          confirmLabel="Remove"
          busy={busy}
          onCancel={() => setDeleting(null)}
          onConfirm={remove}
        />
      )}
    </>
  );
}
