'use client';
// One draft on Results review: check the rows class by class, edit them,
// approve classes, then publish the approved ones. Publishing runs the
// normal import (same name matching, series checks and undo), so nothing
// reaches public pages before an admin approves it here.
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BTN, BTN_DANGER, BTN_PRIMARY, CARD, H1, SUB, badge, BADGE } from '../../../../../lib/tokens';
import { useAdminApi } from '../../../../../components/useAdminApi';
import { nzDay } from '../../../../../lib/dates';
import { classKey, commitLockReason, renameClass } from '../../../../../lib/importReview';
import { runImportChunks } from '../../../../../lib/importRun';
import { approvedRows, sourceLabel, unpublishedRows } from '../../../../../lib/resultDrafts';
import ReviewTable from '../../../assistant/ReviewTable';

const APPROVE_BTN = 'whitespace-nowrap rounded-md border px-2.5 py-1 text-[12px] font-bold cursor-pointer transition-[background-color,border-color,color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] motion-reduce:active:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold disabled:opacity-40 disabled:cursor-not-allowed';
const ACK_BOX = 'mb-2 rounded-md border border-gold/50 bg-ink p-2.5 text-[13px]';
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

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
  const [preview, setPreview] = useState(null);
  const [seriesAck, setSeriesAck] = useState(false);
  const [namesAck, setNamesAck] = useState(false);
  const [provisionalAck, setProvisionalAck] = useState(false);
  // Publish stopped part-way: { from, saved, error, batchId } (rows before `from` are live).
  const [resume, setResume] = useState(null);
  const [busy, setBusy] = useState(null);
  const [progress, setProgress] = useState(null);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  // Saves run one after another, each with the version the previous one
  // returned, so quick clicks never trip the two-reviewer conflict check.
  const version = useRef(0);
  const saving = useRef(Promise.resolve());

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
  // Skipped classes leave the table too; they are listed below with an undo.
  const settled = useMemo(() => [...published, ...skipped], [published, skipped]);
  const { rows: visible, at } = useMemo(() => unpublishedRows(records, settled), [records, settled]);
  const classCount = useMemo(() => new Set(visible.map(classKey)).size, [visible]);
  const approvedSet = useMemo(() => new Set(approved), [approved]);
  const toPublish = useMemo(() => approvedRows(records, approved), [records, approved]);

  // Every change is saved at once; `version` stops two reviewers from
  // overwriting each other (the server answers 409 and we reload).
  function save(change) {
    setErr(''); setNotice('');
    saving.current = saving.current.then(async () => {
      try {
        const d = await call(`/admin/result-drafts/${id}`, { method: 'PUT', body: JSON.stringify({ ...change, version: version.current }) });
        version.current = d.version;
        setApproved(d.approved); setSkipped(d.skipped);
        if (d.status !== 'open') await load();
      } catch (e) {
        setErr(e.message);
        await load();
      }
    });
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
  const deleteRecord = (i) => changeRecords(records.filter((_, k) => k !== at[i]), { stale: false });
  // New row goes right after the last row of its class, with the class fields copied.
  function addRow(group, fields) {
    const last = at[group.rows[group.rows.length - 1].index];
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
      setPreview(await runImportChunks(call, visible, { dry: true, target: targetOf(draft), onProgress: setProgress }));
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
      const d = await runImportChunks(call, toPublish, {
        dry: false, from, batchId, target: targetOf(draft), onProgress: setProgress,
        acks: { series_ack: seriesAck, names_ack: namesAck, provisional_ack: provisionalAck },
      });
      const saved = (resume?.saved || 0) + d.summary.ok;
      if (d.failedAt !== undefined) {
        setResume({ from: d.failedAt, saved, error: d.error, batchId });
      } else {
        await call(`/admin/result-drafts/${id}/published`, { method: 'POST', body: JSON.stringify({ keys, batch_id: batchId }) });
        const failed = toPublish.length - saved;
        setResume(null); setPreview(null);
        setNotice(`Published ${plural(saved, 'result', 'results')} in ${plural(keys.length, 'class', 'classes')}.${failed > 0 ? ` ${failed} row(s) failed checks and were not saved.` : ''} Made a mistake? Undo it under Admin → CSV Import → Undoable imports.`);
        await load();
      }
    } catch (e) { setErr(e.message); }
    setBusy(null); setProgress(null);
  }

  async function discard() {
    if (!confirmDiscard) { setConfirmDiscard(true); return; }
    setBusy('discard');
    try {
      await call(`/admin/result-drafts/${id}/discard`, { method: 'POST', body: '{}' });
      await load();
    } catch (e) { setErr(e.message); }
    setConfirmDiscard(false);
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
  const lockReason = !approvedToPublish ? 'Approve at least one class' : commitLockReason({
    preview, resume, seriesBlockingCount: seriesBlocking.length, seriesAck,
    ungroundedCount, namesAck, provisionalCount, provisionalAck,
  });
  const eventName = draft.event_name || draft.event?.name || 'Events named in the rows';
  const eventDate = draft.event_date || draft.event?.date_start;

  return (
    <>
      <BackLink />
      <h1 className={`${H1} [overflow-wrap:anywhere]`}>{eventName}</h1>
      <p className={SUB}>
        {eventDate ? `${nzDay(eventDate)} · ` : ''}{draft.event_id ? '' : draft.event ? 'new event · ' : ''}
        <span className={`${badge(BADGE.gold)} align-middle`}>{sourceLabel(draft.source)}</span>
        {draft.filename ? <span className="[overflow-wrap:anywhere]"> · {draft.filename}</span> : null}
        {' · '}sent {nzDay(draft.created_at)}{draft.created_by_name ? ` by ${draft.created_by_name}` : ''}
      </p>
      {err && <section className={CARD} role="alert"><p className="text-blood text-sm">{err}</p></section>}
      {notice && <section className={CARD} role="status"><p className="text-moss text-sm">{notice}</p></section>}
      {!open && (
        <section className={CARD}>
          <p className="text-sm text-body">This draft is <b>{draft.status}</b>.{draft.status === 'published' ? ' Every class is live or skipped.' : ' Nothing more can be published from it.'}</p>
        </section>
      )}

      {open && (
        <section className={CARD}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="text-[14px] text-body">
              <b className="text-gold tabular-nums">{approvedToPublish}</b> of {plural(classCount, 'class', 'classes')} approved
              <span className="text-muted"> · {plural(visible.length, 'row', 'rows')} to review</span>
              {published.length > 0 && <span className="text-muted"> · {plural(published.length, 'class', 'classes')} already live</span>}
            </p>
            <span className="flex-1" />
            <button className={`${BTN} disabled:opacity-50`} disabled={!!busy || !classCount || approvedToPublish === classCount}
              onClick={() => setApproval([...new Set(visible.map(classKey))])}>Approve all</button>
            {approvedToPublish > 0 && (
              <button className={`${BTN} disabled:opacity-50`} disabled={!!busy} onClick={() => setApproval([])}>Clear approvals</button>
            )}
            <button className={`${BTN} disabled:opacity-50`} disabled={!!busy || !visible.length} onClick={validate}>
              {busy === 'validate' ? `Checking… ${progress ? `${progress.done}/${progress.total}` : ''}` : preview ? 'Check again' : 'Check results'}
            </button>
            <button className={BTN_PRIMARY} disabled={!!busy || !!lockReason} onClick={() => publish(0)}>
              {busy === 'publish' ? `Publishing… ${progress ? `${progress.done}/${progress.total}` : ''}` : `Publish ${plural(approvedToPublish, 'class', 'classes')}`}
            </button>
          </div>
          {lockReason && !busy && <p className="mt-1 text-right text-[12px] text-faint" aria-live="polite">Publish locked: {lockReason}</p>}
          {!!progress && progress.total > 0 && (
            <div className="mt-2 h-1.5 rounded bg-[#2A2A2A]"><div className="h-1.5 rounded bg-gold transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${Math.round((100 * progress.done) / progress.total)}%` }} /></div>
          )}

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
            {ungroundedCount > 0 && (
              <div className={ACK_BOX}>
                <p className="font-bold text-gold">{plural(ungroundedCount, 'approved row has', 'approved rows have')} names the assistant could not find in the source</p>
                <p className="mt-0.5 text-faint">They are marked red in the table. Check them against the results file.</p>
                <Ack checked={namesAck} onChange={setNamesAck}>I checked these names</Ack>
              </div>
            )}
            {provisionalCount > 0 && (
              <div className={ACK_BOX}>
                <p className="font-bold text-gold">{plural(provisionalCount, 'approved row is', 'approved rows are')} provisional: the organiser has not approved them yet</p>
                <Ack checked={provisionalAck} onChange={setProvisionalAck}>Publish provisional results anyway</Ack>
              </div>
            )}
            {seriesBlocking.length > 0 && (
              <div className={ACK_BOX}>
                <p className="font-bold text-gold">{plural(seriesBlocking.length, 'class looks', 'classes look')} like series classes but {seriesBlocking.length === 1 ? 'has' : 'have'} no series tag</p>
                <ul className="mt-1 text-muted">
                  {seriesBlocking.slice(0, 6).map((b) => <li key={b.name} className="[overflow-wrap:anywhere]">{b.name} · {b.rows} row(s)</li>)}
                  {seriesBlocking.length > 6 && <li>…and {seriesBlocking.length - 6} more</li>}
                </ul>
                <p className="mt-1 text-faint">Pick a series in the table and check again, or confirm.</p>
                <Ack checked={seriesAck} onChange={setSeriesAck}>These classes are not series classes</Ack>
              </div>
            )}
          </div>

          {visible.length > 0 ? (
            <ReviewTable records={visible} preview={preview} seriesKeys={seriesKeys} disabled={!!busy}
              onEdit={editRecord} onReplace={replaceName} onRenameClass={renameClassRows} onDelete={deleteRecord}
              seriesAck={seriesAck} namesAck={namesAck} defaultOnlyIssues={false} onAddRow={addRow}
              groupActions={(g) => {
                const on = approvedSet.has(g.key);
                return (
                  <span className="inline-flex gap-1.5">
                    <button type="button" aria-pressed={on} disabled={!!busy} onClick={() => toggleClass(g.key)}
                      aria-label={`${on ? 'Unapprove' : 'Approve'} ${g.name || 'class'}`}
                      className={`${APPROVE_BTN} ${on ? 'border-moss bg-greenbg text-moss' : 'border-line bg-transparent text-body hover:border-gold/60 hover:text-white'}`}>
                      {on ? '✓ Approved' : 'Approve'}
                    </button>
                    <button type="button" disabled={!!busy} onClick={() => setSkip(g.key, true)}
                      aria-label={`Skip ${g.name || 'class'}: do not publish it`} title="Do not publish this class"
                      className={`${APPROVE_BTN} border-line bg-transparent text-muted hover:border-blood/60 hover:text-blood`}>
                      Skip
                    </button>
                  </span>
                );
              }} />
          ) : (
            <p className="text-sm text-muted">Every class of this draft is published or skipped.</p>
          )}

          {skipped.length > 0 && (
            <div className="mt-4 border-t border-line pt-3">
              <h2 className="text-[14px] font-bold">Skipped, will not be published ({skipped.length})</h2>
              <ul className="mt-1 text-[13px] text-muted">
                {skipped.map((k) => (
                  <li key={k} className="flex flex-wrap items-center gap-2 py-0.5">
                    <span className="[overflow-wrap:anywhere]">{classLabel(records, k)}</span>
                    <button type="button" disabled={!!busy} onClick={() => setSkip(k, false)}
                      className="bg-transparent border-0 p-0 text-[12px] font-bold text-sky cursor-pointer hover:underline disabled:opacity-50">Undo skip</button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <button className={`${BTN_DANGER} disabled:opacity-50`} disabled={!!busy} onClick={discard}
              onBlur={() => setConfirmDiscard(false)}>
              {confirmDiscard ? 'Click again to discard' : 'Discard draft'}
            </button>
            <span className="text-[12px] text-faint">Discarding never removes classes that are already live.</span>
          </div>
        </section>
      )}

      {published.length > 0 && (
        <section className={CARD}>
          <h2 className="text-[15px] font-bold mb-1">Live classes ({published.length})</h2>
          <ul className="text-[13px] text-muted">
            {published.map((k) => <li key={k} className="[overflow-wrap:anywhere]">{classLabel(records, k)}</li>)}
          </ul>
          <p className="mt-1.5 text-[12px] text-faint">Fix a live class under Admin → Classes, or undo the whole publish under Admin → CSV Import → Undoable imports.</p>
        </section>
      )}
    </>
  );
}

// "Open Horse 1.10m · 2026-11-14" for a class key (shows the edited name).
function classLabel(records, key) {
  const row = records.find((r) => classKey(r) === key);
  return `${row?.class_name || key.split('|')[0]}${row?.class_date ? ` · ${row.class_date}` : ''}`;
}

function targetOf(draft) {
  if (draft?.event_id) return { event_id: draft.event_id };
  if (draft?.event) return { event: draft.event };
  return {};
}

function BackLink() {
  return <Link href="/admin/results/review" className="mb-2 inline-block text-[13px] text-sky no-underline hover:underline">← Results review</Link>;
}
