'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CARD, EMPTY, H1, SUB, TABLE, TABLEWRAP, TD, TH, NUM, BTN, BTN_PRIMARY, LINK } from '../../../../lib/admin-tokens';
import { FIELD } from '../../../../components/AdminForm';
import { useAdminApi } from '../../../../components/useAdminApi';
import { TableRowsSk } from '../../../../components/Skeletons';
import Combobox from '../../../../components/Combobox';
import Dropdown from '../../../../components/Dropdown';
import { Pagination } from '../../../../components/list-controls';
import { usePaged } from '../../../../components/usePaged';
import { fmtDay } from '../../../../lib/dates';
import ImportSheet from './ImportSheet';

// Same window as NEW_HORSE_DAYS in api/src/routes/sires.js.
const NEW_DAYS = 30;
const SCOPES = [
  { value: 'new', label: `Added: Last ${NEW_DAYS} days` },
  { value: 'all', label: 'Added: Any time' },
];

// Horses per AI request, the API limit (AI_MAX_HORSES in api/src/lib/sireSuggest.js).
const AI_BATCH = 30;
const SIRE_MAX = 100;
const showOptions = (all, suggested) => [
  { value: 'all', label: `Show: All horses (${all})` },
  { value: 'suggested', label: `Show: Suggested (${suggested})` },
];

function Suggestion({ s, onUse, disabled }) {
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[12px]">
      <span className="text-muted">AI guess:</span>
      <button type="button" className={`${LINK} font-semibold`} onClick={() => onUse(s.sire)} disabled={disabled}
        title={s.reason || undefined} aria-label={`Use ${s.sire} as sire`}>{s.sire}</button>
      {s.reason && <span className="text-faint">{s.reason}</span>}
    </div>
  );
}

// The suggestion as a list row: the Stallions spelling, its horse count, and why.
function suggestedOption(s, options) {
  const known = options.find((o) => o.label.toLowerCase() === s.sire.toLowerCase());
  return { value: s.sire, label: known?.label || s.sire, meta: known?.meta, hint: `AI guess${s.reason ? `: ${s.reason}` : ''}` };
}

const horsesMeta = (n) => `${n} horse${n === 1 ? '' : 's'}`;

function SireCell({ horse, options, onSaved }) {
  const call = useAdminApi();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function save(e) {
    e.preventDefault();
    const sire = value.trim();
    if (!sire) return;
    setBusy(true); setErr('');
    try {
      await call(`/admin/horses/${horse.id}`, { method: 'PATCH', body: JSON.stringify({ sire }) });
      onSaved(horse, sire);
    } catch (e2) { setErr(e2.message); setBusy(false); }
  }
  return (
    <div className="min-w-[260px]">
    <form onSubmit={save} className="flex items-center gap-2">
      <Combobox className="flex-1" value={value} onChange={setValue} options={options} allowCreate createLabel="New stallion"
        pinned={horse.suggestion ? { title: 'Suggested', options: [suggestedOption(horse.suggestion, options)] } : undefined}
        placeholder="Type or pick a stallion" ariaLabel={`Sire of ${horse.name}`} maxLength={SIRE_MAX} disabled={busy} />
      <button type="submit" className={`${BTN_PRIMARY} disabled:opacity-60`} disabled={busy || !value.trim()}>{busy ? 'Saving…' : 'Save'}</button>
      {err && <span className="text-blood text-[12px]" role="alert">{err}</span>}
    </form>
    {horse.suggestion && !value && <Suggestion s={horse.suggestion} onUse={setValue} disabled={busy} />}
    </div>
  );
}

export default function MissingStallions() {
  const call = useAdminApi();
  const [scope, setScope] = useState('new');
  const [show, setShow] = useState('all');
  const [rows, setRows] = useState([]);
  const [sires, setSires] = useState([]);
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [reload, setReload] = useState(0);
  const [progress, setProgress] = useState(null); // { done, total } while AI runs
  const [asked, setAsked] = useState(() => new Set()); // horses AI already answered for
  const stopRef = useRef(false);
  const [namesTick, setNamesTick] = useState(0);

  useEffect(() => {
    call('/admin/stallions/names').then((s) => setSires(s || [])).catch(() => {});
  }, [reload, namesTick]);
  useEffect(() => {
    (async () => {
      setLoading(true); setErr('');
      try { setRows(await call(`/admin/stallions/missing?scope=${scope}`) || []); }
      catch (e) { setErr(e.message); }
      setLoading(false);
    })();
  }, [scope, reload]);

  // Already sorted most used first by the API, so the short list shows the likely ones.
  const sireOptions = useMemo(() => sires.map((s) => ({ value: s.name, label: s.name, meta: horsesMeta(s.horses) })), [sires]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    // Horses with a suggestion first; sort is stable, so each group stays newest first.
    return rows.filter((r) => (!needle || r.name.toLowerCase().includes(needle)) && (show === 'all' || r.suggestion))
      .sort((x, y) => Number(Boolean(y.suggestion)) - Number(Boolean(x.suggestion)));
  }, [rows, q, show]);
  const { view, pager } = usePaged(shown);

  const suggestedCount = useMemo(() => rows.filter((r) => r.suggestion).length, [rows]);

  // Ask AI about every listed horse with no suggestion yet, AI_BATCH at a time.
  // Horses AI already answered for are not asked again until the page reloads.
  const unasked = shown.filter((h) => !h.suggestion && !asked.has(h.id));
  async function askAi() {
    const todo = unasked;
    stopRef.current = false;
    setErr(''); setNotice('');
    setProgress({ done: 0, total: todo.length });
    let found = 0, done = 0;
    for (let i = 0; i < todo.length && !stopRef.current; i += AI_BATCH) {
      const batch = todo.slice(i, i + AI_BATCH);
      try {
        const res = await call('/admin/stallions/missing/ai', { method: 'POST', body: JSON.stringify({ ids: batch.map((h) => h.id) }) }) || [];
        const byId = new Map(res.map((x) => [x.id, x]));
        setRows((cur) => cur.map((r) => (byId.has(r.id) ? { ...r, suggestion: byId.get(r.id) } : r)));
        setAsked((cur) => new Set([...cur, ...batch.map((h) => h.id)]));
        found += res.length; done += batch.length;
        setProgress({ done, total: todo.length });
      } catch (e) { setErr(e.message); break; }
    }
    setProgress(null);
    if (done) setNotice(`AI checked ${done} horse${done === 1 ? '' : 's'} and knew the sire of ${found}. Check before saving.`);
  }

  function saved(horse, sire) {
    setRows((cur) => cur.filter((r) => r.id !== horse.id));
    setNamesTick((x) => x + 1); // the saved name may be new or an alias: refetch names and counts
    setNotice(`${horse.name}: sire set to “${sire}”.`);
  }

  return (
    <>
      <h1 className={H1}>Missing stallions</h1>
      <p className={SUB}>Horses with no sire, suggested first, then newest. Known spellings and aliases are saved as the one Stallions name.</p>
      {err && <section className={CARD}><p className="text-blood text-sm">{err}</p></section>}
      {notice && <section className={CARD}><p className="text-moss text-sm" role="status">{notice}</p></section>}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input className={FIELD} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search horse…"
          aria-label="Search horses" style={{ maxWidth: 320, width: '100%' }} />
        <Dropdown variant="input" ariaLabel="When the horse was added" value={scope} options={SCOPES} onSelect={(o) => setScope(o.value)} />
        <Dropdown variant="input" ariaLabel="Which horses to show" value={show} options={showOptions(rows.length, suggestedCount)} onSelect={(o) => setShow(o.value)}
          buttonClassName="min-w-[210px]" />
        {progress ? (
          <button type="button" className={`${BTN} sm:ml-auto`} onClick={() => { stopRef.current = true; }}
            aria-live="polite">Asking AI… {progress.done} of {progress.total} · Stop</button>
        ) : (
          <button type="button" className={`${BTN} sm:ml-auto disabled:opacity-60`} onClick={askAi} disabled={loading || !unasked.length}
            title="Ask AI about every listed horse that has no suggestion yet. It only answers when it knows the horse.">
            Suggest with AI ({unasked.length})
          </button>
        )}
        <button type="button" className={BTN} onClick={() => { setNotice(''); setImporting(true); }}>Import sheet</button>
      </div>
      {importing && <ImportSheet onClose={() => setImporting(false)} onImported={() => setReload((x) => x + 1)} />}
      <section className={CARD}>
        <div className={TABLEWRAP}>
          <table className={TABLE}>
            <thead><tr>
              <th className={TH}>Horse</th><th className={TH}>Added</th><th className={`${TH} ${NUM}`}>Starts</th>
              <th className={TH}>Last seen</th><th className={TH}>Sire</th>
            </tr></thead>
            <tbody>
              {!loading && view.map((h) => (
                <tr key={h.id}>
                  <td className={`${TD} max-w-[280px]`}>
                    <a className="font-semibold break-words hover:underline" href={`/horses/${h.slug || h.id}`} target="_blank" rel="noopener noreferrer">{h.name}</a>
                    {(h.year_of_birth || h.dam || h.breeder) && (
                      <div className="text-faint text-[11px]">{[h.year_of_birth, h.dam && `dam ${h.dam}`, h.breeder].filter(Boolean).join(' · ')}</div>
                    )}
                  </td>
                  <td className={`${TD} text-muted whitespace-nowrap`}>{fmtDay(h.created_at)}</td>
                  <td className={`${TD} ${NUM}`}>{h.starts}</td>
                  <td className={`${TD} text-muted text-[12px] max-w-[240px]`}>
                    {h.last_event ? <>{h.last_event}{h.last_rider && <div className="text-faint">{h.last_rider}</div>}</> : '—'}
                  </td>
                  <td className={TD}><SireCell horse={h} options={sireOptions} onSaved={saved} /></td>
                </tr>
              ))}
              {!view.length && !loading && (
                <tr><td colSpan={5} className={EMPTY}>
                  {rows.length ? 'No horses match.' : scope === 'new' ? `Every horse added in the last ${NEW_DAYS} days has a sire.` : 'Every horse has a sire.'}
                </td></tr>
              )}
              {loading && <TableRowsSk rows={6} />}
            </tbody>
          </table>
        </div>
        <Pagination {...pager} />
      </section>
    </>
  );
}
