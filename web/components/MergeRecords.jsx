'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { CARD, H1, H2, SUB, TABLE, TABLEWRAP, TD, TH, NUM, BTN, BTN_PRIMARY, LINK, badge, BADGE } from '../lib/admin-tokens';
import { useAdminApi } from './useAdminApi';
import EntityPicker from './EntityPicker';
import { ConfirmDialog } from './Modal';
import { fmtDay } from '../lib/dates';
import { groupKey, planMerges, profileNotes } from '../lib/merge-plan.mjs';

// Merge duplicate horses or riders (/admin/horses/merge, /admin/riders/merge).
// Every merge is previewed first (the API runs the real merge and rolls it
// back), then confirmed, and can be undone from the history list. Old URLs
// of the merged record keep working. The AI scan only suggests pairs.
const MOVED_LABELS = {
  round_results: 'results', media: 'photos', packages: 'photo packages', watchlist_entity: 'watchlist follows',
  watchlist_horse: 'combination follows', watchlist_rider: 'combination follows', horse_aliases: 'name aliases',
  rider_aliases: 'name aliases', health_records: 'health notes', training_records: 'training notes',
  correction_reports: 'correction reports', credit_bundles: 'credit bundles', claimed_photos: 'claimed photos',
  rider_claims: 'profile claims', coach_athletes: 'coach rosters', saved_comparisons_a: 'saved comparisons',
  saved_comparisons_b: 'saved comparisons',
};
const REMOVED_LABELS = {
  ranking_snapshots: 'old ranking snapshots', watchlist_items: 'duplicate follows', rider_claims: 'duplicate claims',
  coach_athletes: 'duplicate coach links', rider_not_duplicates: '"not a duplicate" marks',
};
const KINDS = {
  horses: {
    one: 'horse', One: 'Horse', many: 'horses', title: 'Merge horses', publicPath: '/horses',
    intro: 'Combine records of the same horse. Results, photos and follows move to the horse you keep. Tick several groups to merge them in one go. Every merge is previewed first and can be undone.',
    ruleNote: 'Same name ignoring case, spaces and punctuation, or only a stud suffix apart (NZ, GNZ, MVNZ). Check birth year and parents before merging: similar names can be different horses.',
    aiNote: 'The AI compares similar names with birth year, sire and dam, riders and events, and suggests pairs that look like the same horse, also with typos or a different spelling. It never merges: you preview and confirm.',
    partners: 'Riders',
    columns: [
      { label: 'Born', cell: (h) => h.yob || '—' },
      { label: 'Sire × Dam', muted: true, cell: (h) => [h.sire, h.dam].filter(Boolean).join(' × ') || '—' },
    ],
  },
  riders: {
    one: 'rider', One: 'Rider', many: 'riders', title: 'Merge riders', publicPath: '/riders',
    intro: 'Combine records of the same rider. Results, photos, follows and claims move to the rider you keep. Tick several groups to merge them in one go. Every merge is previewed first and can be undone.',
    ruleNote: 'Same name ignoring case, spaces and punctuation. Check region and horses before merging: two riders can share a name.',
    aiNote: 'The AI compares similar names with region, horses and events, and suggests pairs that look like the same rider, also with typos, initials or a different spelling. It never merges: you preview and confirm.',
    partners: 'Horses',
    columns: [{ label: 'Region', cell: (r) => r.region || '—' }],
  },
};
const CONFIDENCE_BADGE = { high: BADGE.green, medium: BADGE.goldfill };
const years = (x) => (x.first_year ? (x.first_year === x.last_year ? String(x.first_year) : `${x.first_year}–${x.last_year}`) : '—');
const NOTHING = 'nothing to move';
const summary = (moved = {}) => Object.entries(moved).filter(([, n]) => n > 0)
  .map(([k, n]) => `${n} ${MOVED_LABELS[k] || REMOVED_LABELS[k] || k}`).join(', ') || NOTHING;

export default function MergeRecords({ kind }) {
  const K = KINDS[kind];
  const call = useAdminApi();
  const [groups, setGroups] = useState(null);
  const [history, setHistory] = useState([]);
  const [hidden, setHidden] = useState([]);
  const [keep, setKeep] = useState({}); // group key -> id to keep
  const [selected, setSelected] = useState({}); // group key -> items, for "Merge selected"
  const [dups, setDups] = useState([]); // manual merge: records to remove
  const [into, setInto] = useState(null); // manual merge: record to keep
  const [preview, setPreview] = useState(null); // {pairs, results} from a dry run
  const [confirm, setConfirm] = useState(false);
  const [undo, setUndo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [ai, setAi] = useState(null); // {candidates, suggestions} from the AI scan
  const [scanning, setScanning] = useState(false);
  const [aiError, setAiError] = useState('');

  async function load() {
    try {
      const [g, h, n] = await Promise.all([call(`/admin/${kind}/duplicates`), call(`/admin/${kind}/merges`),
        call(`/admin/${kind}/not-duplicates`)]);
      setGroups(Array.isArray(g) ? g : []);
      setHistory(Array.isArray(h) ? h : []);
      setHidden(Array.isArray(n) ? n : []);
    } catch (e) { setMsg(e.message); setGroups([]); }
  }
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  // The preview card sits below the lists: bring it into view when it opens.
  const previewRef = useRef(null);
  useEffect(() => { if (preview) previewRef.current?.scrollIntoView({ block: 'nearest' }); }, [preview]);

  const keepOf = (items) => keep[groupKey(items)] || items[0].id;
  const selectedGroups = Object.values(selected).map((items) => ({ items, keepId: keepOf(items) }));
  const selectedPairs = planMerges(selectedGroups);
  const toggle = (items) => setSelected((cur) => {
    const k = groupKey(items);
    const next = { ...cur };
    if (next[k]) delete next[k]; else next[k] = items;
    return next;
  });
  const selectAll = (lists) => setSelected((cur) => ({ ...cur, ...Object.fromEntries(lists.map((items) => [groupKey(items), items])) }));

  async function runPreview(pairs) {
    if (!pairs.length) return;
    setBusy(true); setMsg(''); setPreview(null);
    try {
      const d = await call(`/admin/${kind}/merge`, { method: 'POST', body: JSON.stringify({
        pairs: pairs.map((p) => ({ from_id: p.from.id, into_id: p.into.id })), dry_run: true }) });
      setPreview({ pairs, results: d.results });
    } catch (e) { setMsg(e.message); }
    setBusy(false);
  }
  // Drop AI suggestions a merge (record gone) or a "not a duplicate" mark settled.
  const dropAi = (keepIf) => setAi((a) => (a ? { ...a, suggestions: a.suggestions.filter(keepIf) } : a));
  async function runScan() {
    setScanning(true); setAiError('');
    try { setAi(await call(`/admin/${kind}/duplicates/ai-scan`, { method: 'POST' })); } catch (e) { setAiError(e.message); }
    setScanning(false);
  }
  const okPairs = (preview?.results || []).filter((r) => r.ok);
  async function doMerge() {
    setBusy(true); setMsg('');
    try {
      const d = await call(`/admin/${kind}/merge`, { method: 'POST', body: JSON.stringify({
        pairs: okPairs.map((r) => ({ from_id: r.from_id, into_id: r.into_id })), dry_run: false }) });
      const done = d.results.filter((r) => r.ok);
      const failed = d.results.filter((r) => !r.ok);
      setMsg(`Merged ${done.length} ${done.length === 1 ? K.one : K.many}${done.length === 1 ? `: ${done[0].from_name} into ${done[0].into_name}` : ''}. You can undo each one under Merge history.`
        + (failed.length ? ` Not merged: ${failed.map((r) => `${r.from_name} (${r.error})`).join('; ')}.` : ''));
      const gone = new Set(done.map((r) => r.from_id));
      dropAi((sg) => !sg.items.some((x) => gone.has(x.id)));
      setPreview(null); setSelected({}); setDups([]); setInto(null);
      await load();
    } catch (e) { setMsg(e.message); }
    setBusy(false); setConfirm(false);
  }
  async function markDifferent(g) {
    setBusy(true); setMsg('');
    try {
      await call(`/admin/${kind}/not-duplicates`, { method: 'POST', body: JSON.stringify({ ids: g.map((h) => h.id) }) });
      setMsg(`Marked ${g.map((h) => h.name).join(' and ')} as different ${K.many}. They won't be suggested again.`);
      const ids = g.map((h) => h.id);
      dropAi((sg) => !sg.items.every((x) => ids.includes(x.id)));
      setSelected((cur) => { const next = { ...cur }; delete next[groupKey(g)]; return next; });
      setPreview(null);
      await load();
    } catch (e) { setMsg(e.message); }
    setBusy(false);
  }
  async function restorePair(p) {
    setBusy(true); setMsg('');
    try {
      await call(`/admin/${kind}/not-duplicates/restore`, { method: 'POST', body: JSON.stringify({ a_id: p.a_id, b_id: p.b_id }) });
      setMsg(`${p.a_name} and ${p.b_name} can be suggested as duplicates again.`);
      await load();
    } catch (e) { setMsg(e.message); }
    setBusy(false);
  }
  async function doUndo() {
    setBusy(true); setMsg('');
    try {
      await call(`/admin/${kind}/merges/${undo.id}/undo`, { method: 'POST' });
      setMsg(`Undone: ${undo.from_name} is back as its own ${K.one}.`);
      await load();
    } catch (e) { setMsg(e.message); }
    setBusy(false); setUndo(null);
  }

  const nameLink = (x) => <Link className={LINK} href={`${K.publicPath}/${x.slug || x.id}`} target="_blank">{x.name}</Link>;
  const names = (items) => items.map((x) => x.name).join(' and ');

  // One duplicate group (rule-based or AI): select box, keep radios, actions.
  // Called as a function (not <GroupCard/>) so React keeps the DOM between renders.
  function groupCard({ items, header, extraCols = false }) {
    const k = groupKey(items);
    const keepId = keepOf(items);
    const isSel = Boolean(selected[k]);
    return (
      <div key={k} className={`rounded-lg border bg-ink p-3 ${isSel ? 'border-muted' : 'border-line'}`}>
        <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
          <label className="flex min-h-[24px] cursor-pointer items-center gap-2 text-[13px] text-muted">
            <input type="checkbox" checked={isSel} onChange={() => toggle(items)} aria-label={`Select ${names(items)}`} />
            Select
          </label>
          {header}
        </div>
        <div className={`${TABLEWRAP} mt-2`}>
          <table className={TABLE}>
            <thead><tr>
              <th className={TH}>Keep</th><th className={TH}>{K.One}</th><th className={`${TH} ${NUM}`}>Rounds</th>
              {extraCols && <th className={TH}>Years</th>}
              {K.columns.map((c) => <th key={c.label} className={TH}>{c.label}</th>)}
              {extraCols && <th className={TH}>{K.partners}</th>}
            </tr></thead>
            <tbody>
              {items.map((x) => (
                <tr key={x.id}>
                  <td className={TD}><input type="radio" name={`keep-${k}`} checked={keepId === x.id}
                    onChange={() => setKeep({ ...keep, [k]: x.id })} aria-label={`Keep ${x.name}`} /></td>
                  <td className={TD}>{nameLink(x)}</td>
                  <td className={`${TD} ${NUM}`}>{x.rounds}</td>
                  {extraCols && <td className={TD}>{years(x)}</td>}
                  {K.columns.map((c) => <td key={c.label} className={`${TD} ${c.muted ? 'text-muted' : ''}`}>{c.cell(x)}</td>)}
                  {extraCols && <td className={`${TD} text-muted`}>{x.partners?.length ? x.partners.join(', ') : '—'}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button disabled={busy} className={BTN} onClick={() => runPreview(planMerges([{ items, keepId }]))}>
            {items.length > 2 ? `Preview merge of ${items.length - 1}` : 'Preview merge'}
          </button>
          <button disabled={busy} className={BTN} onClick={() => markDifferent(items)}>Not a duplicate</button>
        </div>
      </div>
    );
  }
  const selectAllButton = (lists) => lists.length > 1 && (
    <button disabled={busy} className="text-[13px] text-body underline decoration-line underline-offset-4 hover:decoration-muted bg-none border-0 cursor-pointer"
      onClick={() => selectAll(lists)}>Select all {lists.length}</button>
  );
  const manualPairs = into ? planMerges([{ items: [into, ...dups.filter((d) => d.id !== into.id)], keepId: into.id }]) : [];

  return (
    <>
      <div className="mb-1 text-[12px] text-faint"><Link href={`/admin/${kind}`} className="text-muted hover:text-white">{K.One}s</Link></div>
      <h1 className={H1}>{K.title}</h1>
      <p className={SUB}>{K.intro}</p>
      {msg && <section className={CARD} role="status"><p className="text-sm text-body">{msg}</p></section>}

      <section className={CARD} aria-busy={scanning}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-3xl">
            <h2 className={H2}>AI duplicate scan</h2>
            <p className="text-[13px] text-muted">{K.aiNote}</p>
          </div>
          <button disabled={scanning || busy} className={BTN_PRIMARY} onClick={runScan}>
            {scanning ? 'Scanning…' : ai ? 'Scan again' : 'Scan with AI'}
          </button>
        </div>
        {scanning && <p className="mt-3 text-[13px] text-muted" role="status">Checking similar names. This can take up to a minute.</p>}
        {aiError && <p className="mt-3 rounded-md border border-blood/40 bg-redbg/40 px-3 py-2 text-[13px] text-blood" role="alert">{aiError}</p>}
        {ai && !scanning && (
          <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px] text-muted" role="status">
            <span>{ai.suggestions.length
              ? `${ai.suggestions.length} likely ${ai.suggestions.length === 1 ? 'duplicate' : 'duplicates'} out of ${ai.candidates} similar-name pairs checked.`
              : `No likely duplicates among ${ai.candidates} similar-name pairs checked.`}</span>
            {selectAllButton(ai.suggestions.map((sg) => sg.items))}
          </div>
        )}
        {ai && ai.suggestions.length > 0 && (
          <div className="mt-3 flex flex-col gap-3">
            {ai.suggestions.map((sg) => groupCard({ items: sg.items, extraCols: true, header: (
                <p className="flex min-w-0 flex-1 flex-wrap items-baseline gap-2 text-[13px]">
                  <span className={badge(CONFIDENCE_BADGE[sg.confidence])}>{sg.confidence === 'high' ? 'Likely' : 'Possible'}</span>
                  <span className="text-body">{sg.reason}</span>
                </p>
              ) }))}
          </div>
        )}
      </section>

      <section className={CARD}>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className={H2}>Possible duplicates</h2>
          {selectAllButton(groups || [])}
        </div>
        <p className="text-[13px] text-muted mb-3">{K.ruleNote}</p>
        {groups === null && <p className="text-[13px] text-muted">Looking for duplicates…</p>}
        {groups && !groups.length && <p className="text-[13px] text-muted">No likely duplicates found.</p>}
        <div className="flex flex-col gap-3">
          {(groups || []).map((g) => groupCard({ items: g }))}
        </div>
      </section>

      {hidden.length > 0 && (
        <section className={CARD}>
          <h2 className={H2}>Marked as different {K.many}</h2>
          <p className="text-[13px] text-muted mb-2">These pairs are no longer suggested. Restore one if it was marked by mistake.</p>
          <ul className="flex flex-col gap-1 text-[13px]">
            {hidden.map((p) => (
              <li key={`${p.a_id}|${p.b_id}`} className="flex flex-wrap items-center gap-2">
                {nameLink({ id: p.a_id, slug: p.a_slug, name: p.a_name })}
                <span className="text-muted">and</span>
                {nameLink({ id: p.b_id, slug: p.b_slug, name: p.b_name })}
                <span className="text-faint">· {fmtDay(p.created_at)}{p.marked_by ? ` · ${p.marked_by}` : ''}</span>
                <button disabled={busy} className="text-[13px] text-body underline decoration-line underline-offset-4 hover:decoration-muted bg-none border-0 cursor-pointer" onClick={() => restorePair(p)}>Restore</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={CARD}>
        <h2 className={H2}>Merge {K.many} by hand</h2>
        <p className="text-[13px] text-muted">Pick the {K.one} to keep, then add every duplicate that should fold into it.</p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-[12px] text-muted">{K.One} to keep
            <EntityPicker kind={K.one} value={into} onPick={setInto} placeholder={`Search ${K.one}…`} width={260} /></label>
          <label className="flex flex-col gap-1 text-[12px] text-muted">Add a duplicate (will be removed)
            <EntityPicker kind={K.one} value={null} placeholder={`Search ${K.one}…`} width={260}
              onPick={(x) => x && setDups((cur) => (cur.some((d) => d.id === x.id) ? cur : [...cur, x]))} /></label>
          <button disabled={busy || !manualPairs.length} className={BTN} onClick={() => runPreview(manualPairs)}>
            {manualPairs.length > 1 ? `Preview merge of ${manualPairs.length}` : 'Preview merge'}
          </button>
        </div>
        {dups.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2" aria-label="Duplicates to merge">
            {dups.map((d) => (
              <li key={d.id} className="flex items-center gap-1 rounded-full border border-line bg-ink py-1 pl-3 pr-1 text-[13px]">
                <span className={d.id === into?.id ? 'text-faint line-through' : 'text-body'}>{d.name}</span>
                <button className="flex h-6 w-6 items-center justify-center rounded-full text-muted hover:bg-card2 hover:text-white"
                  aria-label={`Remove ${d.name}`} onClick={() => setDups((cur) => cur.filter((x) => x.id !== d.id))}>×</button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {preview && (
        <section ref={previewRef} className={`${CARD} border-gold/50`}>
          <h2 className={H2}>Preview</h2>
          <p className="text-[13px] text-muted">
            {okPairs.length} of {preview.results.length} {preview.results.length === 1 ? 'merge' : 'merges'} ready. Each old name becomes an alias, so future imports land on the {K.one} you keep, and old page links redirect.
          </p>
          <ul className="mt-3 flex flex-col divide-y divide-rowline text-[13px]">
            {preview.results.map((r) => (
              <li key={`${r.from_id}>${r.into_id}`} className="py-2">
                <p><b className="text-white">{r.from_name}</b> <span className="text-muted">merges into</span> <b className="text-white">{r.into_name}</b></p>
                {r.ok ? (
                  <p className="text-muted">
                    {summary(r.moved) === NOTHING ? 'Nothing to move.' : `Moves ${summary(r.moved)}.`}
                    {profileNotes(r).filled.length > 0 && ` Fills ${profileNotes(r).filled.join(', ')}.`}
                    {Object.values(r.removed || {}).some((n) => n > 0) && ` Clears ${summary(r.removed)}.`}
                  </p>
                ) : <p className="text-blood">Can&rsquo;t merge: {r.error}</p>}
                {r.ok && profileNotes(r).conflicts.length > 0 && (
                  <p className="text-gold">Different on the two {K.many}: {profileNotes(r).conflicts.join('; ')}. Edit the kept {K.one} after merging if the dropped value is right.</p>
                )}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex gap-2">
            <button disabled={busy || !okPairs.length} className={BTN_PRIMARY} onClick={() => setConfirm(true)}>
              {okPairs.length > 1 ? `Merge ${okPairs.length}` : 'Merge'}
            </button>
            <button disabled={busy} className={BTN} onClick={() => setPreview(null)}>Cancel</button>
          </div>
        </section>
      )}

      <section className={CARD}>
        <h2 className={H2}>Merge history</h2>
        <div className={`${TABLEWRAP} mt-2`}>
          <table className={TABLE}>
            <thead><tr><th className={TH}>When</th><th className={TH}>Merged</th><th className={TH}>Into</th><th className={`${TH} ${NUM}`}>Results moved</th><th className={TH}>By</th><th className={TH} /></tr></thead>
            <tbody>
              {history.map((m) => (
                <tr key={m.id}>
                  <td className={TD}>{fmtDay(m.created_at)}</td>
                  <td className={TD}>{m.from_name}</td>
                  <td className={TD}>{m.into_slug ? <Link className={LINK} href={`${K.publicPath}/${m.into_slug}`}>{m.into_name}</Link> : (m.into_name || '—')}</td>
                  <td className={`${TD} ${NUM}`}>{m.rounds_moved}</td>
                  <td className={`${TD} text-muted`}>{m.merged_by || '—'}</td>
                  <td className={TD}>{m.undone_at
                    ? <span className="text-[12px] text-muted">Undone {fmtDay(m.undone_at)}</span>
                    : <button disabled={busy} className="text-[13px] text-body underline decoration-line underline-offset-4 hover:decoration-muted bg-none border-0 cursor-pointer" onClick={() => setUndo(m)}>Undo</button>}</td>
                </tr>
              ))}
              {!history.length && <tr><td colSpan={6} className="px-2 py-4 text-[13px] text-muted">No merges yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {selectedPairs.length > 0 && !preview && (
        <div className="sticky bottom-4 z-10 mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-card2 px-4 py-3 shadow-lg" role="region" aria-label="Selected merges">
          <span className="text-[13px] text-body">
            {selectedGroups.length} {selectedGroups.length === 1 ? 'group' : 'groups'} selected · {selectedPairs.length} {selectedPairs.length === 1 ? K.one : K.many} to merge
          </span>
          <div className="flex gap-2">
            <button disabled={busy} className={BTN_PRIMARY} onClick={() => runPreview(selectedPairs)}>Preview merge of {selectedPairs.length}</button>
            <button disabled={busy} className={BTN} onClick={() => setSelected({})}>Clear</button>
          </div>
        </div>
      )}

      {confirm && preview && (
        <ConfirmDialog title={okPairs.length > 1 ? `Merge ${okPairs.length} ${K.many}?` : `Merge ${okPairs[0]?.from_name} into ${okPairs[0]?.into_name}?`}
          body={`Results, photos and follows move to the ${K.one} you keep and ratings recalculate. Each duplicate is removed as a separate ${K.one}. You can undo every merge from Merge history.`}
          confirmLabel={okPairs.length > 1 ? `Merge ${okPairs.length}` : 'Merge'} danger={false} busy={busy} onCancel={() => setConfirm(false)} onConfirm={doMerge} />
      )}
      {undo && (
        <ConfirmDialog title={`Undo merge of ${undo.from_name}?`}
          body={`${undo.from_name} comes back as its own ${K.one} with the results, photos and follows it had before the merge.`}
          confirmLabel="Undo merge" danger={false} busy={busy} onCancel={() => setUndo(null)} onConfirm={doUndo} />
      )}
    </>
  );
}
