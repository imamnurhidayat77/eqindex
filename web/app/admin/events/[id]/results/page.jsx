'use client';
// Edit the results of a live event, in the same table as Results review.
// See components/LiveResults.jsx.
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BTN, CARD, H1, H2, SUB } from '../../../../../lib/admin-tokens';
import { fmtDay, fmtRange } from '../../../../../lib/dates';
import { useAdminApi } from '../../../../../components/useAdminApi';
import LiveResults from '../../../../../components/LiveResults';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export default function EditEventResults() {
  const { id } = useParams();
  const [info, setInfo] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const event = info?.event;
  const classes = info?.classes || [];
  const hiddenN = classes.filter((c) => c.is_active === false).length;
  return (
    <>
      <Link href="/admin/events" className="mb-2 inline-block lg:hidden text-[13px] text-muted no-underline hover:text-white">← Events</Link>
      <h1 className={`${H1} [overflow-wrap:anywhere]`}>{event?.name || 'Edit results'}</h1>
      {event && (
        <p className={SUB}>
          {fmtRange(event.date_start, event.date_end)}{' · '}{plural(classes.length, 'class', 'classes')}{hiddenN ? `, ${hiddenN} hidden` : ''}
        </p>
      )}
      <LiveNote />
      <LiveResults key={reloadKey} eventId={id} onLoaded={setInfo} />
      <DeletedResults eventId={id} onRestored={() => setReloadKey((k) => k + 1)} />
      <NotPublished eventId={id} />
      <p className="mt-4 text-[12px] text-faint">Deleted results are kept in the Audit log. To take back a whole import, use Undo under <Link href="/admin/import" className="text-body underline decoration-line underline-offset-4 hover:decoration-muted">CSV import</Link>.</p>
    </>
  );
}

function LiveNote() {
  return (
    <p className="mb-4 rounded-lg border border-line bg-card px-4 py-3 text-[13px] text-muted">
      <b className="text-body">These results are live.</b> Click any cell to fix it, it saves when you leave the cell and points are recalculated.
      Use <b className="text-body">Add row</b> inside a class for a missing rider, and <b className="text-body">Hide class</b> to take a class off the site without deleting it.
    </p>
  );
}

// Classes a reviewer marked Don't publish on Results review. They never went
// live, so they are not in the table above. "Back to review" takes the class
// out of Don't publish and opens its draft, where it can be approved and
// published like any other class.
function NotPublished({ eventId }) {
  const call = useAdminApi();
  const router = useRouter();
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    call(`/admin/events/${eventId}/skipped-classes`).then((d) => setList(d || [])).catch(() => setList([]));
  }, [eventId]);
  if (!list?.length) return null;

  async function reopen(c) {
    setErr(''); setBusy(c.draft_id + c.key);
    try {
      await call(`/admin/result-drafts/${c.draft_id}/unskip`, { method: 'POST', body: JSON.stringify({ keys: [c.key] }) });
      router.push(`/admin/results/review/${c.draft_id}`);
    } catch (e) { setErr(e.message); setBusy(''); }
  }

  return (
    <section className={`${CARD} mt-6`}>
      <h2 className={H2}>Not published</h2>
      <p className="mb-3 text-[13px] text-muted">
        Marked Don't publish on Results review, so these are not on the site. Changed your mind? Send the class back to review, then approve and publish it there.
      </p>
      {err && <p role="alert" className="mb-2 text-[13px] text-blood">{err}</p>}
      <ul className="divide-y divide-line">
        {list.map((c) => (
          <li key={c.draft_id + c.key} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <div className="min-w-0">
              <p className="text-[14px] font-semibold text-body [overflow-wrap:anywhere]">{c.class_name}</p>
              <p className="text-[12px] text-faint">
                {c.class_date ? `${fmtDay(c.class_date)} · ` : ''}{plural(c.rows, 'result', 'results')}{c.filename ? ` · ${c.filename}` : ''}
              </p>
            </div>
            <button className={`${BTN} disabled:opacity-50`} disabled={!!busy} onClick={() => reopen(c)}>
              {busy === c.draft_id + c.key ? 'Opening…' : 'Back to review'}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Classes whose results a bulk clean-up deleted (kept in the archive, see
// api/src/lib/archivedResults.js). Restore puts back one class: its results,
// and the horses and riders that were deleted with them, then shows the class.
// The first click runs a dry run so the admin sees the real numbers first.
function DeletedResults({ eventId, onRestored }) {
  const call = useAdminApi();
  const [list, setList] = useState(null);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const load = () => call(`/admin/events/${eventId}/archived`).then((d) => setList(d || [])).catch(() => setList([]));
  useEffect(() => { load(); }, [eventId]);
  if (!list?.length) return msg ? <p role="status" className="mt-6 text-[13px] text-muted">{msg}</p> : null;

  async function restore(c, dryRun) {
    setErr(''); setMsg(''); setBusy(c.class_id);
    try {
      const out = await call(`/admin/classes/${c.class_id}/restore-archived`, { method: 'POST', body: JSON.stringify({ dry_run: dryRun }) });
      if (dryRun) { setPreview({ classId: c.class_id, ...out }); }
      else {
        setPreview(null);
        setMsg(`${c.class_name}: ${plural(out.results, 'result', 'results')} restored and the class is shown again.`);
        await load(); onRestored();
      }
    } catch (e) { setErr(e.message); }
    setBusy('');
  }

  return (
    <section className={`${CARD} mt-6`}>
      <h2 className={H2}>Deleted results</h2>
      <p className="mb-3 text-[13px] text-muted">
        Removed in a bulk clean-up and kept in the archive. Restore one class at a time: its results come back with the horses and riders they need, and the class is shown on the site again.
      </p>
      {err && <p role="alert" className="mb-2 text-[13px] text-blood">{err}</p>}
      {msg && <p role="status" className="mb-2 text-[13px] text-body">{msg}</p>}
      <ul className="divide-y divide-line">
        {list.map((c) => {
          const p = preview?.classId === c.class_id ? preview : null;
          return (
            <li key={c.class_id} className="py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-body [overflow-wrap:anywhere]">{c.class_name}</p>
                  <p className="text-[12px] text-faint">
                    {c.class_date ? `${fmtDay(c.class_date)} · ` : ''}{plural(c.results, 'result', 'results')}
                    {c.horses ? ` · ${plural(c.horses, 'deleted horse', 'deleted horses')}` : ''}
                    {c.riders ? ` · ${plural(c.riders, 'deleted rider', 'deleted riders')}` : ''}
                    {c.is_active === false ? ' · class hidden' : ''}
                  </p>
                </div>
                {!p && (
                  <button className={`${BTN} disabled:opacity-50`} disabled={!!busy} onClick={() => restore(c, true)}>
                    {busy === c.class_id ? 'Checking…' : 'Restore…'}
                  </button>
                )}
              </div>
              {p && (
                <div className="mt-2 rounded-lg border border-line px-3 py-2.5 text-[13px] text-muted">
                  <p>
                    This brings back <b className="text-body">{plural(p.results, 'result', 'results')}</b>,{' '}
                    {plural(p.horses, 'horse', 'horses')} and {plural(p.riders, 'rider', 'riders')}, and shows the class again.
                    {p.skipped ? ` ${plural(p.skipped, 'result is', 'results are')} skipped because the horse or rider is gone for good.` : ''}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button className={`${BTN} disabled:opacity-50`} disabled={!!busy} onClick={() => restore(c, false)}>
                      {busy === c.class_id ? 'Restoring…' : 'Restore and show class'}
                    </button>
                    <button className="text-[13px] text-muted underline decoration-line underline-offset-4 hover:text-body" disabled={!!busy} onClick={() => setPreview(null)}>Cancel</button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
