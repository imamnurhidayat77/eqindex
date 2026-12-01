'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { CARD, H1, H2, SUB, TABLE, TABLEWRAP, TD, TH, NUM, BTN, BTN_PRIMARY, LINK, badge, BADGE } from '../lib/admin-tokens';
import { useAdminApi } from './useAdminApi';
import EntityPicker from './EntityPicker';
import { ConfirmDialog } from './Modal';
import { fmtDay } from '../lib/dates';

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
    intro: 'Combine two records of the same horse. Results, photos and follows move to the horse you keep. Every merge is previewed first and can be undone.',
    ruleNote: 'Same name ignoring case, spaces and punctuation, or only a stud suffix apart (NZ, GNZ, MVNZ). Check birth year and parents before merging: similar names can be different horses.',
    aiNote: 'Claude compares similar names with birth year, sire and dam, riders and events, and suggests pairs that look like the same horse, also with typos or a different spelling. It never merges: you preview and confirm each one.',
    partners: 'Riders',
    columns: [
      { label: 'Born', cell: (h) => h.yob || '—' },
      { label: 'Sire × Dam', muted: true, cell: (h) => [h.sire, h.dam].filter(Boolean).join(' × ') || '—' },
    ],
  },
  riders: {
    one: 'rider', One: 'Rider', many: 'riders', title: 'Merge riders', publicPath: '/riders',
    intro: 'Combine two records of the same rider. Results, photos, follows and claims move to the rider you keep. Every merge is previewed first and can be undone.',
    ruleNote: 'Same name ignoring case, spaces and punctuation. Check region and horses before merging: two riders can share a name.',
    aiNote: 'Claude compares similar names with region, horses and events, and suggests pairs that look like the same rider, also with typos, initials or a different spelling. It never merges: you preview and confirm each one.',
    partners: 'Horses',
    columns: [{ label: 'Region', cell: (r) => r.region || '—' }],
  },
};
const CONFIDENCE_BADGE = { high: BADGE.green, medium: BADGE.goldfill };
const years = (x) => (x.first_year ? (x.first_year === x.last_year ? String(x.first_year) : `${x.first_year}–${x.last_year}`) : '—');
const summary = (moved = {}) => Object.entries(moved).filter(([, n]) => n > 0)
  .map(([k, n]) => `${n} ${MOVED_LABELS[k] || REMOVED_LABELS[k] || k}`).join(', ') || 'nothing to move';

export default function MergeRecords({ kind }) {
  const K = KINDS[kind];
  const call = useAdminApi();
  const [groups, setGroups] = useState(null);
  const [history, setHistory] = useState([]);
  const [hidden, setHidden] = useState([]);
  const [keep, setKeep] = useState({}); // group index -> id to keep
  const [dup, setDup] = useState(null);
  const [into, setInto] = useState(null);
  const [preview, setPreview] = useState(null); // {from, into, data}
  const [confirm, setConfirm] = useState(false);
  const [undo, setUndo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [ai, setAi] = useState(null); // {candidates, suggestions} from the AI scan
  const [aiKeep, setAiKeep] = useState({}); // suggestion index -> id to keep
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

  async function runPreview(from, to) {
    setBusy(true); setMsg(''); setPreview(null);
    try {
      const d = await call(`/admin/${kind}/merge`, { method: 'POST', body: JSON.stringify({ from_id: from.id, into_id: to.id, dry_run: true }) });
      setPreview({ from, into: to, data: d });
    } catch (e) { setMsg(e.message); }
    setBusy(false);
  }
  // Drop AI suggestions a merge (record gone) or a "not a duplicate" mark settled.
  const dropAi = (keepIf) => setAi((a) => (a ? { ...a, suggestions: a.suggestions.filter(keepIf) } : a));
  const settleMerged = (id) => dropAi((s) => !s.items.some((x) => x.id === id));
  const settleMarked = (ids) => dropAi((s) => !s.items.every((x) => ids.includes(x.id)));
  async function runScan() {
    setScanning(true); setAiError(''); setAiKeep({});
    try { setAi(await call(`/admin/${kind}/duplicates/ai-scan`, { method: 'POST' })); } catch (e) { setAiError(e.message); }
    setScanning(false);
  }
  async function doMerge() {
    setBusy(true); setMsg('');
    try {
      const d = await call(`/admin/${kind}/merge`, { method: 'POST', body: JSON.stringify({ from_id: preview.from.id, into_id: preview.into.id, dry_run: false }) });
      setMsg(`Merged ${preview.from.name} into ${preview.into.name}: moved ${summary(d.moved)}. You can undo it below.`);
      settleMerged(preview.from.id);
      setPreview(null); setDup(null); setInto(null); setKeep({});
      await load();
    } catch (e) { setMsg(e.message); }
    setBusy(false); setConfirm(false);
  }
  async function markDifferent(g) {
    setBusy(true); setMsg('');
    try {
      await call(`/admin/${kind}/not-duplicates`, { method: 'POST', body: JSON.stringify({ ids: g.map((h) => h.id) }) });
      setMsg(`Marked ${g.map((h) => h.name).join(' and ')} as different ${K.many}. They won't be suggested again.`);
      settleMarked(g.map((h) => h.id));
      setPreview(null); setKeep({});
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
  const keepRadio = (group, x, checked, onPick) => (
    <input type="radio" name={group} checked={checked} onChange={onPick} aria-label={`Keep ${x.name}`} />
  );
  // Preview with the picked record kept and the other one merged into it.
  const previewPair = (pair, keepId) => runPreview(pair.find((x) => x.id !== keepId), pair.find((x) => x.id === keepId));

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
          <p className="mt-3 text-[13px] text-muted" role="status">
            {ai.suggestions.length
              ? `${ai.suggestions.length} likely ${ai.suggestions.length === 1 ? 'duplicate' : 'duplicates'} out of ${ai.candidates} similar-name pairs checked.`
              : `No likely duplicates among ${ai.candidates} similar-name pairs checked.`}
          </p>
        )}
        {ai && ai.suggestions.length > 0 && (
          <div className="mt-3 flex flex-col gap-3">
            {ai.suggestions.map((sg, si) => {
              const keepId = aiKeep[si] || sg.items[0].id;
              return (
                <div key={sg.items.map((x) => x.id).join('|')} className="rounded-lg border border-line bg-ink p-3">
                  <p className="flex flex-wrap items-baseline gap-2 text-[13px]">
                    <span className={badge(CONFIDENCE_BADGE[sg.confidence])}>{sg.confidence === 'high' ? 'Likely' : 'Possible'}</span>
                    <span className="text-body">{sg.reason}</span>
                  </p>
                  <div className={`${TABLEWRAP} mt-2`}>
                    <table className={TABLE}>
                      <thead><tr>
                        <th className={TH}>Keep</th><th className={TH}>{K.One}</th><th className={`${TH} ${NUM}`}>Rounds</th><th className={TH}>Years</th>
                        {K.columns.map((c) => <th key={c.label} className={TH}>{c.label}</th>)}
                        <th className={TH}>{K.partners}</th>
                      </tr></thead>
                      <tbody>
                        {sg.items.map((x) => (
                          <tr key={x.id}>
                            <td className={TD}>{keepRadio(`ai-keep-${si}`, x, keepId === x.id, () => setAiKeep({ ...aiKeep, [si]: x.id }))}</td>
                            <td className={TD}>{nameLink(x)}</td>
                            <td className={`${TD} ${NUM}`}>{x.rounds}</td>
                            <td className={TD}>{years(x)}</td>
                            {K.columns.map((c) => <td key={c.label} className={`${TD} ${c.muted ? 'text-muted' : ''}`}>{c.cell(x)}</td>)}
                            <td className={`${TD} text-muted`}>{x.partners?.length ? x.partners.join(', ') : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button disabled={busy} className={BTN} onClick={() => previewPair(sg.items, keepId)}>Preview merge</button>
                    <button disabled={busy} className={BTN} onClick={() => markDifferent(sg.items)}>Not a duplicate</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className={CARD}>
        <h2 className={H2}>Possible duplicates</h2>
        <p className="text-[13px] text-muted mb-3">{K.ruleNote}</p>
        {groups === null && <p className="text-[13px] text-muted">Looking for duplicates…</p>}
        {groups && !groups.length && <p className="text-[13px] text-muted">No likely duplicates found.</p>}
        <div className="flex flex-col gap-3">
          {(groups || []).map((g, gi) => {
            const keepId = keep[gi] || g[0].id;
            return (
              <div key={g.map((x) => x.id).join('|')} className="rounded-lg border border-line bg-ink p-3">
                <div className={TABLEWRAP}>
                  <table className={TABLE}>
                    <thead><tr>
                      <th className={TH}>Keep</th><th className={TH}>{K.One}</th><th className={`${TH} ${NUM}`}>Rounds</th>
                      {K.columns.map((c) => <th key={c.label} className={TH}>{c.label}</th>)}
                    </tr></thead>
                    <tbody>
                      {g.map((x) => (
                        <tr key={x.id}>
                          <td className={TD}>{keepRadio(`keep-${gi}`, x, keepId === x.id, () => setKeep({ ...keep, [gi]: x.id }))}</td>
                          <td className={TD}>{nameLink(x)}</td>
                          <td className={`${TD} ${NUM}`}>{x.rounds}</td>
                          {K.columns.map((c) => <td key={c.label} className={`${TD} ${c.muted ? 'text-muted' : ''}`}>{c.cell(x)}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {g.length === 2 && <button disabled={busy} className={BTN} onClick={() => previewPair(g, keepId)}>Preview merge</button>}
                  <button disabled={busy} className={BTN} onClick={() => markDifferent(g)}>Not a duplicate</button>
                </div>
                {g.length > 2 && <p className="mt-2 text-[12px] text-muted">More than two records: merge them one pair at a time below.</p>}
              </div>
            );
          })}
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
        <h2 className={H2}>Merge any two {K.many}</h2>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-[12px] text-muted">Duplicate (will be removed)
            <EntityPicker kind={K.one} value={dup} onPick={setDup} placeholder={`Search ${K.one}…`} width={260} /></label>
          <span aria-hidden="true" className="pb-2 text-muted">→</span>
          <label className="flex flex-col gap-1 text-[12px] text-muted">{K.One} to keep
            <EntityPicker kind={K.one} value={into} onPick={setInto} placeholder={`Search ${K.one}…`} width={260} /></label>
          <button disabled={busy || !dup || !into || dup.id === into.id} className={BTN} onClick={() => runPreview(dup, into)}>Preview merge</button>
        </div>
      </section>

      {preview && (
        <section ref={previewRef} className={`${CARD} border-gold/50`}>
          <h2 className={H2}>Preview</h2>
          <p className="mt-2 text-sm">
            <b className="text-white">{preview.from.name}</b> <span className="text-muted">merges into</span> <b className="text-white">{preview.into.name}</b>
          </p>
          <ul className="mt-2 list-disc pl-5 text-[13px] text-muted">
            <li>Moves {summary(preview.data.moved)}.</li>
            {Object.keys(preview.data.filled || {}).length > 0 && <li>Fills empty fields on {preview.into.name}: {Object.keys(preview.data.filled).join(', ')}.</li>}
            {Object.values(preview.data.removed || {}).some((n) => n > 0) && <li>Clears {summary(preview.data.removed)} of {preview.from.name}.</li>}
            <li>&ldquo;{preview.from.name}&rdquo; becomes a name alias, so future imports land on {preview.into.name}. Its old page link redirects.</li>
          </ul>
          <div className="mt-3 flex gap-2">
            <button disabled={busy} className={BTN_PRIMARY} onClick={() => setConfirm(true)}>Merge</button>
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

      {confirm && preview && (
        <ConfirmDialog title={`Merge ${preview.from.name} into ${preview.into.name}?`}
          body={`Results, photos and follows move to ${preview.into.name} and ratings recalculate. ${preview.from.name} is removed as a separate ${K.one}. You can undo this from Merge history.`}
          confirmLabel="Merge" danger={false} busy={busy} onCancel={() => setConfirm(false)} onConfirm={doMerge} />
      )}
      {undo && (
        <ConfirmDialog title={`Undo merge of ${undo.from_name}?`}
          body={`${undo.from_name} comes back as its own ${K.one} with the results, photos and follows it had before the merge.`}
          confirmLabel="Undo merge" danger={false} busy={busy} onCancel={() => setUndo(null)} onConfirm={doUndo} />
      )}
    </>
  );
}
