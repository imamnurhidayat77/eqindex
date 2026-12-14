'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CARD, EMPTY, H1, SUB, TABLE, TABLEWRAP, TD, TH, NUM, BTN, BTN_PRIMARY, LINK } from '../../../../lib/admin-tokens';
import { FIELD } from '../../../../components/AdminForm';
import Combobox from '../../../../components/Combobox';
import { useAdminApi } from '../../../../components/useAdminApi';
import { TableRowsSk } from '../../../../components/Skeletons';
import Dropdown from '../../../../components/Dropdown';
import { Pagination } from '../../../../components/list-controls';
import { usePaged } from '../../../../components/usePaged';
import { fmtDay } from '../../../../lib/dates';
import ImportSheet from './ImportSheet';
import SaveAll from './SaveAll';
import { bulkBreederChanges } from '../../../../lib/breeder-bulk.mjs';

// Same window as NEW_HORSE_DAYS in api/src/routes/breeders.js.
const NEW_DAYS = 30;
const SCOPES = [
  { value: 'new', label: `Added: Last ${NEW_DAYS} days` },
  { value: 'all', label: 'Added: Any time' },
];

// Horses per AI request, the API limit (AI_MAX_HORSES in api/src/lib/breederSuggest.js).
const AI_BATCH = 30;
const SOURCE_LABEL = { name: 'Name match', ai: 'AI guess' };
const showOptions = (all, suggested) => [
  { value: 'all', label: `Show: All horses (${all})` },
  { value: 'suggested', label: `Show: Suggested (${suggested})` },
];

function Suggestion({ s, onUse, disabled }) {
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[12px]">
      <span className="text-muted">{SOURCE_LABEL[s.source]}:</span>
      <button type="button" className={`${LINK} font-semibold`} onClick={() => onUse(s.breeder)} disabled={disabled}
        title={s.reason || undefined} aria-label={`Use ${s.breeder} as breeder`}>{s.breeder}</button>
      {s.source === 'name' && s.reason && <span className="text-faint">{s.reason}</span>}
    </div>
  );
}

// The suggestion as a list row: the master spelling, its horse count, and why.
function suggestedOption(s, options) {
  const known = options.find((o) => o.label.toLowerCase() === s.breeder.toLowerCase());
  return { value: s.breeder, label: known?.label || s.breeder, meta: known?.meta, hint: s.source === 'ai' ? `AI guess${s.reason ? `: ${s.reason}` : ''}` : s.reason };
}

const horsesMeta = (n) => `${n} horse${n === 1 ? '' : 's'}`;

// value lives in the page so Save all can use what was picked in each row.
function BreederCell({ horse, options, value, setValue, onSaved }) {
  const call = useAdminApi();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function save(e) {
    e.preventDefault();
    const breeder = value.trim();
    if (!breeder) return;
    setBusy(true); setErr('');
    try {
      await call(`/admin/horses/${horse.id}`, { method: 'PATCH', body: JSON.stringify({ breeder }) });
      onSaved(horse, breeder);
    } catch (e2) { setErr(e2.message); setBusy(false); }
  }
  return (
    <div className="min-w-[260px]">
    <form onSubmit={save} className="flex items-center gap-2">
      <Combobox className="flex-1" value={value} onChange={setValue} options={options} allowCreate createLabel="New breeder"
        pinned={horse.suggestion ? { title: 'Suggested', options: [suggestedOption(horse.suggestion, options)] } : undefined}
        placeholder="Type or pick a breeder" ariaLabel={`Breeder for ${horse.name}`} maxLength={200} disabled={busy} />
      <button type="submit" className={`${BTN_PRIMARY} disabled:opacity-60`} disabled={busy || !value.trim()}>{busy ? 'Saving…' : 'Save'}</button>
      {err && <span className="text-blood text-[12px]" role="alert">{err}</span>}
    </form>
    {horse.suggestion && !value && <Suggestion s={horse.suggestion} onUse={setValue} disabled={busy} />}
    </div>
  );
}

export default function MissingBreeders() {
  const call = useAdminApi();
  const [scope, setScope] = useState('new');
  const [show, setShow] = useState('all');
  const [rows, setRows] = useState([]);
  const [breeders, setBreeders] = useState([]);
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [reload, setReload] = useState(0);
  const [progress, setProgress] = useState(null); // { done, total } while AI runs
  const [asked, setAsked] = useState(() => new Set()); // horses AI already answered for
  const [picks, setPicks] = useState({}); // horse id -> breeder typed or picked in its row
  const [saveAll, setSaveAll] = useState(null); // changes under review in the Save all dialog
  const stopRef = useRef(false);

  const loadBreeders = () => call('/admin/breeders').then((b) => setBreeders(b || [])).catch(() => {});
  useEffect(() => { loadBreeders(); }, [reload]);
  useEffect(() => {
    (async () => {
      setLoading(true); setErr('');
      try { setRows(await call(`/admin/breeders/missing?scope=${scope}`) || []); }
      catch (e) { setErr(e.message); }
      setLoading(false);
    })();
  }, [scope, reload]);

  // Most used breeders first, so the short list shows the likely ones.
  const breederOptions = useMemo(() => [...breeders].sort((x, y) => y.horses - x.horses || x.name.localeCompare(y.name))
    .map((b) => ({ value: b.name, label: b.name, meta: horsesMeta(b.horses) })), [breeders]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    // Horses with a suggestion first; sort is stable, so each group stays newest first.
    return rows.filter((r) => (!needle || r.name.toLowerCase().includes(needle)) && (show === 'all' || r.suggestion))
      .sort((x, y) => Number(Boolean(y.suggestion)) - Number(Boolean(x.suggestion)));
  }, [rows, q, show]);
  const { view, pager } = usePaged(shown);

  const suggestedCount = useMemo(() => rows.filter((r) => r.suggestion).length, [rows]);
  const bulk = useMemo(() => bulkBreederChanges(shown, picks), [shown, picks]);

  // Ask AI about every listed horse with no suggestion yet, AI_BATCH at a time.
  // Horses AI already answered for are not asked again until the page reloads.
  const unmatched = shown.filter((h) => !h.suggestion && !asked.has(h.id));
  async function askAi() {
    const todo = unmatched;
    stopRef.current = false;
    setErr(''); setNotice('');
    setProgress({ done: 0, total: todo.length });
    let found = 0, done = 0;
    for (let i = 0; i < todo.length && !stopRef.current; i += AI_BATCH) {
      const batch = todo.slice(i, i + AI_BATCH);
      try {
        const res = await call('/admin/breeders/missing/ai', { method: 'POST', body: JSON.stringify({ ids: batch.map((h) => h.id) }) }) || [];
        const byId = new Map(res.map((x) => [x.id, x]));
        setRows((cur) => cur.map((r) => (byId.has(r.id) ? { ...r, suggestion: byId.get(r.id) } : r)));
        setAsked((cur) => new Set([...cur, ...batch.map((h) => h.id)]));
        found += res.length; done += batch.length;
        setProgress({ done, total: todo.length });
      } catch (e) { setErr(e.message); break; }
    }
    setProgress(null);
    if (done) setNotice(`AI checked ${done} horse${done === 1 ? '' : 's'} and suggested a breeder for ${found}. Check before saving.`);
  }

  function bulkSaved(out) {
    const done = new Set(out.applied.map((a) => a.id));
    setRows((cur) => cur.filter((r) => !done.has(r.id)));
    setSaveAll(null);
    loadBreeders();
    setNotice(`${out.updated} horse${out.updated === 1 ? '' : 's'} got a breeder.`
      + (out.skipped ? ` ${out.skipped} left alone because they got a breeder meanwhile.` : ''));
  }

  function saved(horse, breeder) {
    setRows((cur) => cur.filter((r) => r.id !== horse.id));
    setBreeders((cur) => {
      const hit = cur.find((b) => b.name.toLowerCase() === breeder.toLowerCase());
      return hit ? cur.map((b) => (b === hit ? { ...b, horses: b.horses + 1 } : b)) : [...cur, { name: breeder, horses: 1 }];
    });
    setNotice(`${horse.name}: breeder set to “${breeder}”.`);
  }

  return (
    <>
      <h1 className={H1}>Missing breeders</h1>
      <p className={SUB}>Horses with no breeder, suggested first, then newest. Suggestions are hints from the name, check before saving.</p>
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
          <button type="button" className={`${BTN} sm:ml-auto disabled:opacity-60`} onClick={askAi} disabled={loading || !unmatched.length}
            title="Ask AI about every listed horse that has no suggestion yet">
            Suggest with AI ({unmatched.length})
          </button>
        )}
        <button type="button" className={`${BTN} disabled:opacity-60`} disabled={loading || !!progress || !bulk.length}
          onClick={() => { setNotice(''); setSaveAll(bulk); }}
          title="Review and save the picked or suggested breeder of every listed horse">Save all ({bulk.length})</button>
        <button type="button" className={BTN} onClick={() => { setNotice(''); setImporting(true); }}>Import sheet</button>
      </div>
      {importing && <ImportSheet onClose={() => setImporting(false)} onImported={() => setReload((x) => x + 1)} />}
      {saveAll && <SaveAll changes={saveAll} breeders={breeders} onClose={() => setSaveAll(null)} onSaved={bulkSaved} />}
      <section className={CARD}>
        <div className={TABLEWRAP}>
          <table className={TABLE}>
            <thead><tr>
              <th className={TH}>Horse</th><th className={TH}>Added</th><th className={`${TH} ${NUM}`}>Starts</th>
              <th className={TH}>Last seen</th><th className={TH}>Breeder</th>
            </tr></thead>
            <tbody>
              {!loading && view.map((h) => (
                <tr key={h.id}>
                  <td className={`${TD} max-w-[280px]`}>
                    <a className="font-semibold break-words hover:underline" href={`/horses/${h.slug || h.id}`} target="_blank" rel="noopener noreferrer">{h.name}</a>
                    {(h.sire || h.dam || h.year_of_birth) && (
                      <div className="text-faint text-[11px]">{[h.year_of_birth, [h.sire, h.dam].filter(Boolean).join(' x ')].filter(Boolean).join(' · ')}</div>
                    )}
                  </td>
                  <td className={`${TD} text-muted whitespace-nowrap`}>{fmtDay(h.created_at)}</td>
                  <td className={`${TD} ${NUM}`}>{h.starts}</td>
                  <td className={`${TD} text-muted text-[12px] max-w-[240px]`}>
                    {h.last_event ? <>{h.last_event}{h.last_rider && <div className="text-faint">{h.last_rider}</div>}</> : '—'}
                  </td>
                  <td className={TD}><BreederCell horse={h} options={breederOptions} onSaved={saved}
                    value={picks[h.id] || ''} setValue={(v) => setPicks((cur) => ({ ...cur, [h.id]: v }))} /></td>
                </tr>
              ))}
              {!view.length && !loading && (
                <tr><td colSpan={5} className={EMPTY}>
                  {rows.length ? 'No horses match.' : scope === 'new' ? `Every horse added in the last ${NEW_DAYS} days has a breeder.` : 'Every horse has a breeder.'}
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
