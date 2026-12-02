'use client';
// One draft on Results review: check the rows class by class, edit them,
// approve classes, then publish the approved ones. Publishing runs the
// normal import (same name matching, series checks and undo), so nothing
// reaches public pages before an admin approves it here.
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BTN, BTN_DANGER, BTN_PRIMARY, CARD, H1, SUB, badge, BADGE } from '../../../../../lib/admin-tokens';
import { useAdminApi } from '../../../../../components/useAdminApi';
import { fmtDay, fmtRange, nzDay } from '../../../../../lib/dates';
import { classKey, commitLockReason, renameClass, setClassSeries } from '../../../../../lib/importReview';
import { runImportChunks } from '../../../../../lib/importRun';
import { approvedRows, checkFingerprint, clearCheck, failedApproved, loadCheck, rowsForTarget, saveCheck, sourceLabel, unpublishedRows } from '../../../../../lib/resultDrafts';
import ReviewTable from '../../../assistant/ReviewTable';
import LiveResults from '../../../../../components/LiveResults';
import { useConfirm } from '../../../../../components/useConfirm';

const APPROVE_BTN = 'whitespace-nowrap rounded-md border px-2.5 py-1 text-[12px] font-semibold cursor-pointer transition-[background-color,border-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] motion-reduce:active:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold disabled:opacity-40 disabled:cursor-not-allowed';
const ACK_BOX = 'mb-2 rounded-md border border-gold/50 bg-ink p-2.5 text-[13px]';
const store = () => { try { return window.localStorage; } catch { return null; } };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// The shared lock reasons speak of the import's "Validate"; here it is "Check for problems".
const LOCK_WORDING = {
  'Approve at least one class': 'Approve at least one class first (step 2)',
  'Validate first': 'Press Check for problems first (step 3)',
  'Rows changed — validate again': 'Results changed since the last check. Press Check again',
  'Resume the stopped commit below': 'Resume the stopped publish above',
  'Every approved result failed the check': 'Every approved result failed the check. Fix the rows marked failed, then Check again',
};
// What a reviewer does here, in order; shown as numbered steps.
const STEPS = [
  'Read each class and fix anything wrong in place.',
  'Approve the classes that are right. Mark the rest Don’t publish.',
  'Check for problems, then publish the approved classes.',
];
// Rows already live for the same rider + horse + class are updated from the
// draft (blanks filled, differences fixed) instead of refused as duplicates.
const IMPORT_OPTIONS = { update_existing: true };
// Class states, in the order the progress bar shows them.
const STATES = [
  ['live', 'live', 'bg-sky'],
  ['approved', 'approved', 'bg-moss'],
  ['skipped', 'not publishing', 'bg-faint'],
  ['waiting', 'waiting', 'bg-[#3A3A3A]'],
];

// Segmented bar + legend: how many classes are live, approved, skipped, waiting.
function ClassProgress({ counts }) {
  const classes = STATES.reduce((n, [k]) => n + counts[k], 0);
  const total = classes || 1;
  return (
    <div>
      <p className="mb-1.5 text-[13px] font-semibold text-body">{plural(classes, 'class', 'classes')} in this results file</p>
      <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full" role="img"
        aria-label={STATES.map(([k, l]) => `${counts[k]} ${l}`).join(', ')}>
        {STATES.filter(([k]) => counts[k] > 0).map(([k, , color]) => (
          <span key={k} className={`${color} h-full transition-[flex-grow] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none`} style={{ flexGrow: counts[k] }} />
        ))}
      </div>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
        {STATES.filter(([k]) => counts[k] > 0 || k === 'approved').map(([k, label, color]) => (
          <span key={k} className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span aria-hidden="true" className={`h-2 w-2 rounded-full ${color}`} />
            <b className="text-white tabular-nums">{counts[k]}</b> {label}
          </span>
        ))}
      </p>
    </div>
  );
}

function Ack({ checked, onChange, children }) {
  return (
    <label className="mt-2 flex items-center gap-2 text-body cursor-pointer">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-gold" />
      {children}
    </label>
  );
}

export default function ResultDraftReview() {
  const { id } = useParams();
  const call = useAdminApi();
  const [draft, setDraft] = useState(null);
  const [records, setRecords] = useState([]);
  const [approved, setApproved] = useState([]);
  const [skipped, setSkipped] = useState([]);
  const [seriesKeys, setSeriesKeys] = useState([]);
  // Classes already in the target event: a draft class can be added to one
  // of them (another source with other class titles, e.g. completing results).
  const [eventClasses, setEventClasses] = useState([]);
  const [preview, setPreview] = useState(null);
  // No series warning here: the reviewer sets series per class in the table,
  // and a class without one simply counts toward no series.
  const seriesAck = true;
  const [namesAck, setNamesAck] = useState(false);
  const [provisionalAck, setProvisionalAck] = useState(false);
  // Publish stopped part-way: { from, saved, error, batchId } (rows before `from` are live).
  const [resume, setResume] = useState(null);
  const [busy, setBusy] = useState(null);
  const [progress, setProgress] = useState(null);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [confirm, confirmDialog] = useConfirm();
  // Saves run one at a time, each with the version the previous one
  // returned, so quick clicks never trip the two-reviewer conflict check.
  // Clicks made while a save is in flight are merged into ONE next save, and
  // the screen keeps the local choice until the queue is empty, so a burst of
  // Approve clicks shows at once and never flickers back.
  const version = useRef(0);
  const saving = useRef(Promise.resolve());
  const pending = useRef(null);
  const flushing = useRef(false);

  async function load() {
    try {
      const d = await call(`/admin/result-drafts/${id}`);
      setDraft(d); setRecords(d.records || []); setApproved(d.approved || []); setSkipped(d.skipped || []); version.current = d.version;
    } catch (e) { setErr(/401|403/.test(e.message) ? 'Admin login required.' : e.message); }
  }
  useEffect(() => {
    load();
    call('/admin/series').then((d) => setSeriesKeys((d || []).map((x) => x.series_key).filter(Boolean))).catch(() => {});
  }, [id]);

  const open = draft?.status === 'open';
  const published = draft?.published || [];
  const liveEventId = draft?.live_event_id || draft?.event_id;
  useEffect(() => {
    if (!draft?.event_id) return;
    call(`/admin/events/${draft.event_id}/results`).then((d) => setEventClasses(d?.classes || [])).catch(() => {});
  }, [draft?.event_id]);
  // Classes marked Don't publish (skipped) leave the table too; they are listed below with an undo.
  const settled = useMemo(() => [...published, ...skipped], [published, skipped]);
  const { rows: visible, at } = useMemo(() => unpublishedRows(records, settled), [records, settled]);
  const classCount = useMemo(() => new Set(visible.map(classKey)).size, [visible]);
  const approvedSet = useMemo(() => new Set(approved), [approved]);
  const toPublish = useMemo(() => approvedRows(records, approved), [records, approved]);
  // Fingerprint of exactly what "Check for problems" sends; a saved check is
  // only shown again while this is unchanged (see lib/resultDrafts.js).
  const checkFp = useMemo(() => (draft ? checkFingerprint(rowsForTarget(visible, targetOf(draft)), targetOf(draft)) : null), [draft, visible]);
  useEffect(() => {
    if (!checkFp || preview || !open) return;
    const saved = loadCheck(store(), id, checkFp);
    if (saved) setPreview(saved);
  }, [checkFp, open]);

  // Every change is saved at once; `version` stops two reviewers from
  // overwriting each other (the server answers 409 and we reload).
  function save(change) {
    setErr(''); setNotice('');
    pending.current = { ...(pending.current || {}), ...change };
    if (flushing.current) return saving.current;
    flushing.current = true;
    saving.current = (async () => {
      while (pending.current) {
        const body = pending.current;
        pending.current = null;
        try {
          const d = await call(`/admin/result-drafts/${id}`, { method: 'PUT', body: JSON.stringify({ ...body, version: version.current }) });
          version.current = d.version;
          if (d.status !== 'open') { pending.current = null; await load(); break; }
          // Newer clicks are still queued: keep showing them, not this older answer.
          if (!pending.current) { setApproved(d.approved); setSkipped(d.skipped); }
        } catch (e) {
          pending.current = null;
          setErr(e.message);
          await load();
          break;
        }
      }
      flushing.current = false;
    })();
    return saving.current;
  }
  function changeRecords(next, { stale = true } = {}) {
    setRecords(next);
    setPreview((p) => (stale && p ? { ...p, stale: true } : null));
    setResume(null);
    return save({ records: next, approved });
  }
  const editRecord = (i, field, value) => changeRecords(records.map((r, k) => {
    if (k !== at[i]) return r;
    const next = { ...r, [field]: value };
    if (value === '') delete next[field];
    return next;
  }));
  const replaceName = (field, from, to) => {
    const editable = new Set(at);
    return changeRecords(records.map((r, k) => (editable.has(k) && r[field] === from ? { ...r, [field]: to } : r)));
  };
  const renameClassRows = (indexes, name) => changeRecords(renameClass(records, indexes.map((i) => at[i]), name));
  const classSeries = (indexes, key) => changeRecords(setClassSeries(records, indexes.map((i) => at[i]), key));
  // '' = match the class by its title (default), else that existing class id.
  const setTargetClass = (indexes, classId) => {
    const rows = new Set(indexes.map((i) => at[i]));
    return changeRecords(records.map((r, k) => {
      if (!rows.has(k)) return r;
      const { class_id: _, ...rest } = r;
      return classId ? { ...rest, class_id: classId } : rest;
    }));
  };
  const deleteRecord = (i) => changeRecords(records.filter((_, k) => k !== at[i]), { stale: false });
  // New row goes right after the last row of its class, with the class fields copied.
  function addRow(group, fields) {
    // Rows are shown sorted by placing, so the last one in the file is the highest index.
    const last = Math.max(...group.rows.map((r) => at[r.index]));
    const base = records[last];
    const row = { class_name: base.class_name, ...(base.class_raw ? { class_raw: base.class_raw } : {}),
      ...(base.class_date ? { class_date: base.class_date } : {}), ...(base.series_key ? { series_key: base.series_key } : {}), ...fields };
    if (!row.placing) delete row.placing;
    return changeRecords([...records.slice(0, last + 1), row, ...records.slice(last + 1)], { stale: false });
  }
  function setApproval(keys) {
    setApproved(keys);
    setResume(null);
    return save({ approved: keys });
  }
  const toggleClass = (key) => setApproval(approvedSet.has(key) ? approved.filter((k) => k !== key) : [...approved, key]);
  function setSkip(key, on) {
    const next = on ? [...skipped, key] : skipped.filter((k) => k !== key);
    setSkipped(next);
    if (on) setApproved((a) => a.filter((k) => k !== key));
    setResume(null);
    return save({ skipped: next });
  }

  async function validate() {
    setErr(''); setNotice('');
    setBusy('validate');
    try {
      const fp = checkFp;
      const p = await runImportChunks(call, rowsForTarget(visible, targetOf(draft)), { dry: true, target: targetOf(draft), options: IMPORT_OPTIONS, onProgress: setProgress });
      const at = Date.now();
      setPreview({ ...p, checkedAt: at });
      saveCheck(store(), id, fp, p, at);
    } catch (e) { setErr(e.message); }
    setBusy(null); setProgress(null);
  }

  async function publish(from = 0) {
    setErr(''); setNotice('');
    setBusy('publish');
    await saving.current;
    const batchId = resume?.batchId || crypto.randomUUID();
    const keys = [...approved];
    try {
      const d = await runImportChunks(call, rowsForTarget(toPublish, targetOf(draft)), {
        dry: false, from, batchId, target: targetOf(draft), options: IMPORT_OPTIONS, onProgress: setProgress,
        acks: { series_ack: seriesAck, names_ack: namesAck, provisional_ack: provisionalAck },
      });
      const saved = (resume?.saved || 0) + d.summary.ok;
      if (d.failedAt !== undefined) {
        setResume({ from: d.failedAt, saved, error: d.error, batchId });
      } else {
        await call(`/admin/result-drafts/${id}/published`, { method: 'POST', body: JSON.stringify({ keys, batch_id: batchId }) });
        const failed = toPublish.length - saved;
        setResume(null); setPreview(null); clearCheck(store(), id);
        const updatedNote = d.summary.updated ? ` ${plural(d.summary.updated, 'result that was already live was', 'results that were already live were')} updated.` : '';
        setNotice(`Published ${plural(saved, 'result', 'results')} in ${plural(keys.length, 'class', 'classes')}.${updatedNote}${failed > 0 ? ` ${failed} row(s) failed checks and were not saved.` : ''} They now show under Live results below, where you can still fix them.`);
        await load();
      }
    } catch (e) { setErr(e.message); }
    setBusy(null); setProgress(null);
  }

  async function discard() {
    if (!(await confirm({ title: 'Discard this draft?', body: 'Classes that are not published yet are thrown away. Classes already live stay live. To bring the rest back you would import the file again.', confirmLabel: 'Discard draft' }))) return;
    setBusy('discard');
    try {
      await call(`/admin/result-drafts/${id}/discard`, { method: 'POST', body: '{}' });
      clearCheck(store(), id);
      await load();
    } catch (e) { setErr(e.message); }
    setBusy(null);
  }

  if (!draft) {
    return (
      <>
        <BackLink />
        <h1 className={H1}>Results review</h1>
        {err ? <section className={CARD}><p className="text-blood text-sm">{err}</p></section>
          : <section className={CARD}><p className="text-muted text-sm">Loading…</p></section>}
      </>
    );
  }

  const approvedToPublish = approved.length;
  const ungroundedCount = toPublish.filter((r) => r.ungrounded?.length).length;
  const provisionalCount = toPublish.filter((r) => r.results_approved === false).length;
  const seriesBlocking = (preview?.summary?.series_blocking || []);
  const failedN = failedApproved(preview, visible, approved, classKey);
  const goLive = toPublish.length - failedN;
  const updateCount = (preview?.rows || []).filter((r) => r.preview?.updated).length;
  const lockReason = !approvedToPublish ? 'Approve at least one class' : (commitLockReason({
    preview, resume, seriesBlockingCount: seriesBlocking.length, seriesAck,
    ungroundedCount, namesAck, provisionalCount, provisionalAck,
  }) || (goLive <= 0 ? 'Every approved result failed the check' : null));
  const eventName = draft.event_name || draft.event?.name || 'Events named in the rows';
  const eventDate = draft.event_date || draft.event?.date_start;

  return (
    <>
      {confirmDialog}
      <BackLink />
      <h1 className={`${H1} [overflow-wrap:anywhere]`}>{eventName}</h1>
      <div className={`${SUB} flex flex-wrap items-center gap-x-2 gap-y-1.5`}>
        <span className={`${badge(BADGE.gold)} whitespace-nowrap`}>{sourceLabel(draft.source)}</span>
        {!draft.event_id && draft.event && <span className={`${badge(BADGE.blue)} whitespace-nowrap`}>New event</span>}
        {eventDate && <span className="whitespace-nowrap">{fmtRange(eventDate, draft.event?.date_end || eventDate)}</span>}
        {draft.filename && <span className="[overflow-wrap:anywhere]"><span className="text-faint">File:</span> {draft.filename}</span>}
        <span className="whitespace-nowrap"><span className="text-faint">Sent</span> {fmtDay(draft.created_at)}{draft.created_by_name ? ` by ${draft.created_by_name}` : ''}</span>
      </div>
      {err && <section className={CARD} role="alert"><p className="text-blood text-sm">{err}</p></section>}
      {notice && <section className={CARD} role="status"><p className="text-moss text-sm">{notice}</p></section>}
      {!open && (
        <section className={CARD}>
          <p className="text-sm text-body">This draft is <b>{draft.status}</b>.{draft.status === 'published' ? ' Every class is live or skipped.' : ' Nothing more can be published from it.'}</p>
        </section>
      )}

      {open && (
        <section className={CARD}>
          <ClassProgress counts={{ live: published.length, approved: approvedToPublish, skipped: skipped.length, waiting: classCount - approvedToPublish }} />
          <ol className="mt-4 grid gap-2 text-[13px] text-muted sm:grid-cols-3">
            {STEPS.map((step, i) => (
              <li key={step} className="flex gap-2.5">
                <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-line text-[11px] font-semibold text-body">{i + 1}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <button className={`${BTN} disabled:opacity-50`} disabled={!!busy || !classCount || approvedToPublish === classCount}
              onClick={() => setApproval([...new Set(visible.map(classKey))])}>Approve all {plural(classCount, 'class', 'classes')}</button>
            {approvedToPublish > 0 && (
              <button className={`${BTN} disabled:opacity-50`} disabled={!!busy} onClick={() => setApproval([])}>Clear approvals</button>
            )}
            <button className={`${BTN} disabled:opacity-50`} disabled={!!busy || !visible.length} onClick={validate}>
              {busy === 'validate' ? `Checking… ${progress ? `${progress.done}/${progress.total}` : ''}` : preview ? 'Check again' : 'Check for problems'}
            </button>
            {preview?.checkedAt && !preview.stale && busy !== 'validate' && (
              <span className="text-[12px] text-faint">Last checked {checkedWhen(preview.checkedAt)}</span>
            )}
          </div>

          {resume && (
            <div role="alert" className="mt-3 rounded-md border border-blood/50 bg-ink p-2.5 text-[13px] text-body">
              <p><b className="text-blood">Publishing stopped at row {resume.from + 1}.</b> {resume.error}</p>
              <p className="mt-1 text-muted">{resume.from === 0 ? 'Nothing was published.' : `${resume.saved} row(s) are live already. Resume to finish.`}</p>
              <button className={`${BTN_DANGER} mt-2`} disabled={!!busy} onClick={() => publish(resume.from)}>Resume from row {resume.from + 1}</button>
            </div>
          )}

          <div className="mt-3">
            {preview?.stale && (
              <p role="status" className="mb-2 rounded-md border border-gold/50 bg-ink px-2.5 py-1.5 text-[13px] text-gold">
                You changed rows since the last check. Check again before publishing.
              </p>
            )}
            {updateCount > 0 && !preview?.stale && (
              <p role="status" className="mb-2 rounded-md border border-sky/50 bg-ink px-2.5 py-1.5 text-[13px] text-body">
                {plural(updateCount, 'result is', 'results are')} already live and will be updated from this file: blanks filled, differences replaced. Values this file leaves blank stay as they are. Undo puts the old values back.
              </p>
            )}
            {ungroundedCount > 0 && (
              <div className={ACK_BOX}>
                <p className="font-semibold text-gold">{plural(ungroundedCount, 'approved row has', 'approved rows have')} names the assistant could not find in the source</p>
                <p className="mt-0.5 text-faint">They are marked red in the table. Check them against the results file.</p>
                <Ack checked={namesAck} onChange={setNamesAck}>I checked these names</Ack>
              </div>
            )}
            {provisionalCount > 0 && (
              <div className={ACK_BOX}>
                <p className="font-semibold text-gold">{plural(provisionalCount, 'approved row is', 'approved rows are')} provisional: the organiser has not approved them yet</p>
                <Ack checked={provisionalAck} onChange={setProvisionalAck}>Publish provisional results anyway</Ack>
              </div>
            )}
          </div>

          {visible.length > 0 ? (
            <ReviewTable records={visible} preview={preview} seriesKeys={seriesKeys} disabled={!!busy}
              onEdit={editRecord} onReplace={replaceName} onRenameClass={renameClassRows} onClassSeries={classSeries} onDelete={deleteRecord}
              seriesAck={seriesAck} namesAck={namesAck} defaultOnlyIssues={false} onAddRow={addRow}
              pageScroll startCollapsed collapsed={approvedSet} groupStatus={(g) => (approvedSet.has(g.key) ? 'approved' : 'waiting')} groupTone={(g) => (approvedSet.has(g.key) ? 'border-l-moss bg-greenbg/40' : null)}
              groupActions={(g) => {
                const on = approvedSet.has(g.key);
                const target = g.rows.every((r) => records[at[r.index]]?.class_id === records[at[g.rows[0].index]]?.class_id)
                  ? records[at[g.rows[0].index]]?.class_id || '' : '';
                return (
                  <span className="inline-flex flex-wrap gap-1.5">
                    {eventClasses.length > 0 && (
                      <select value={target} disabled={!!busy} onChange={(e) => setTargetClass(g.rows.map((r) => r.index), e.target.value)}
                        aria-label={`Class on the site for ${g.name || 'class'}`}
                        title="Add these results to a class that is already on the site, for example to complete or correct it"
                        className="max-w-[220px] rounded-md border border-line bg-ink px-2 py-1 text-[12px] text-body">
                        <option value="">Match class by title</option>
                        {eventClasses.map((c) => <option key={c.id} value={c.id}>Into: {c.name}{c.class_date ? ` · ${c.class_date}` : ''}</option>)}
                      </select>
                    )}
                    <button type="button" aria-pressed={on} disabled={!!busy} onClick={() => toggleClass(g.key)}
                      aria-label={`${on ? 'Undo approval of' : 'Approve'} ${g.name || 'class'}`}
                      title={on ? 'Approved. Click to undo, the class goes back to waiting.' : 'Approve this class for publishing'}
                      className={`group ${APPROVE_BTN} ${on ? 'border-moss bg-moss text-black' : 'border-moss/60 bg-transparent text-moss hover:bg-greenbg'}`}>
                      {on ? (<><span className="group-hover:hidden group-focus-visible:hidden">✓ Approved</span><span className="hidden group-hover:inline group-focus-visible:inline">Undo approval</span></>) : 'Approve'}
                    </button>
                    <button type="button" disabled={!!busy} onClick={() => setSkip(g.key, true)}
                      aria-label={`Don't publish ${g.name || 'class'}`} title="Keep this class off the site. You can undo this below the table."
                      className={`${APPROVE_BTN} border-line bg-transparent text-muted hover:border-blood/60 hover:text-blood`}>
                      Don’t publish
                    </button>
                  </span>
                );
              }} />
          ) : (
            <p className="text-sm text-muted">Every class of this draft is published or skipped.</p>
          )}

          {skipped.length > 0 && (
            <div className="mt-4 border-t border-line pt-3">
              <h2 className="text-[14px] font-semibold">Not publishing ({skipped.length})</h2>
              <p className="mt-0.5 text-[12px] text-faint">Changed your mind? Bring a class back and approve it. Until you publish, every choice can be changed.</p>
              <ul className="mt-2 flex flex-wrap gap-2 text-[13px] text-muted">
                {skipped.map((k) => (
                  <li key={k} className="inline-flex max-w-full items-center gap-2 rounded-md border border-line bg-ink px-2.5 py-1">
                    <span className="line-through decoration-faint [overflow-wrap:anywhere]">{classLabel(records, k)}</span>
                    <button type="button" disabled={!!busy} onClick={() => setSkip(k, false)}
                      title="Put this class back in the table to approve it after all"
                      className="whitespace-nowrap bg-transparent border-0 p-0 text-[12px] font-medium text-body underline decoration-line underline-offset-4 cursor-pointer hover:decoration-muted disabled:opacity-50">Bring back</button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <button className={`${BTN_DANGER} disabled:opacity-50`} disabled={!!busy} onClick={discard}>Discard draft</button>
            <span className="text-[12px] text-faint">Discarding never removes classes that are already live.</span>
          </div>
        </section>
      )}

      {open && (
        <div className="sticky bottom-3 z-20 mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-card px-5 py-3.5 shadow-[0_8px_24px_rgba(0,0,0,0.5)] backdrop-blur">
          <div className="min-w-0 flex-1 text-[13px]" aria-live="polite">
            {busy === 'publish' && progress ? (
              <>
                <p className="text-body">Publishing {progress.done} of {progress.total} rows…</p>
                <div className="mt-1.5 h-1.5 rounded bg-[#2A2A2A]"><div className="h-1.5 rounded bg-gold transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${Math.round((100 * progress.done) / progress.total)}%` }} /></div>
              </>
            ) : lockReason ? (
              <p className="text-muted"><span className="font-semibold text-body">Next:</span> {LOCK_WORDING[lockReason] || lockReason}</p>
            ) : (
              <p className="text-body">
                <b className="text-moss">Ready.</b> {plural(approvedToPublish, 'class', 'classes')}, {plural(goLive, 'result', 'results')} will go live.
                {failedN > 0 && <span className="text-gold"> {plural(failedN, 'failed result is', 'failed results are')} left out.</span>}
              </p>
            )}
          </div>
          <button className={`${BTN_PRIMARY} shrink-0`} disabled={!!busy || !!lockReason} onClick={async () => {
            if (await confirm({ title: `Publish ${plural(approvedToPublish, 'class', 'classes')}?`, body: `${plural(goLive, 'result', 'results')} go live on the public site and count in rankings. You can undo the whole import later under CSV import.`, confirmLabel: 'Publish', danger: false })) publish(0);
          }}>
            {busy === 'publish' ? 'Publishing…' : approvedToPublish ? `Publish ${plural(approvedToPublish, 'approved class', 'approved classes')}` : 'Publish'}
          </button>
        </div>
      )}

      {published.length > 0 && (
        <section className={CARD}>
          <h2 className="text-[15px] font-semibold">Live results</h2>
          <p className="mb-3 mt-1 text-[13px] text-muted">
            {plural(published.length, 'class is', 'classes are')} already on the site. Fix anything here, it saves at once and points are recalculated.
            To take back the whole publish, use Undo under Admin → Import.
          </p>
          {liveEventId
            ? <LiveResults eventId={liveEventId} key={`${liveEventId}-${published.length}`} />
            : <ul className="text-[13px] text-muted">{published.map((k) => <li key={k} className="[overflow-wrap:anywhere]">{classLabel(records, k)}</li>)}</ul>}
        </section>
      )}
    </>
  );
}

// "Open Horse 1.10m · 2026-11-14" for a class key (shows the edited name).
function classLabel(records, key) {
  const row = records.find((r) => classKey(r) === key);
  const date = row?.class_date ? (nzDay(row.class_date) ? fmtDay(row.class_date) : row.class_date) : '';
  return `${row?.class_name || key.split('|')[0]}${date ? ` · ${date}` : ''}`;
}

function checkedWhen(at) {
  const mins = Math.round((Date.now() - at) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  return `at ${new Date(at).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' })}`;
}

function targetOf(draft) {
  if (draft?.event_id) return { event_id: draft.event_id };
  if (draft?.event) return { event: draft.event };
  return {};
}

function BackLink() {
  return <Link href="/admin/results/review" className="mb-2 inline-block lg:hidden text-[13px] text-muted no-underline hover:text-white">← Results review</Link>;
}
