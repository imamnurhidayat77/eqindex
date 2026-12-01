'use client';
// Results review inbox: every import waits here as a draft until its
// classes are approved and published (migration 127).
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CARD, EMPTY, H1, LINK, SUB, badge, BADGE } from '../../../../lib/admin-tokens';
import { useAdminApi } from '../../../../components/useAdminApi';
import { fmtDay } from '../../../../lib/dates';
import { sourceLabel } from '../../../../lib/resultDrafts';

const TABS = [['open', 'Waiting'], ['published', 'Published'], ['discarded', 'Discarded']];
const TAB_BTN = 'rounded-md px-4 py-1.5 font-semibold bg-transparent border-0 cursor-pointer transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold';
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const ROW_LINK = 'group flex flex-col gap-3 px-1 py-4 no-underline sm:flex-row sm:items-center sm:gap-5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold rounded-md';

// Classes done so far: live + approved out of all classes.
function DraftProgress({ d }) {
  const total = d.classes || 1;
  const live = Math.min(d.published || 0, total);
  const ok = Math.min(d.approved || 0, total - live);
  const skipped = Math.min(d.skipped || 0, total - live - ok);
  return (
    <div className="w-full sm:w-44">
      <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-[#2A2A2A]" aria-hidden="true">
        {live > 0 && <span className="bg-sky" style={{ flexGrow: live }} />}
        {ok > 0 && <span className="bg-moss" style={{ flexGrow: ok }} />}
        {skipped > 0 && <span className="bg-faint" style={{ flexGrow: skipped }} />}
        <span style={{ flexGrow: total - live - ok - skipped }} />
      </div>
      <p className="mt-1 text-[12px] text-muted tabular-nums">
        {ok} of {plural(d.classes, 'class', 'classes')} approved{live ? ` · ${live} live` : ''}{skipped ? ` · ${skipped} skipped` : ''}
      </p>
    </div>
  );
}

export default function ResultsReviewInbox() {
  const call = useAdminApi();
  const [status, setStatus] = useState('open');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    setLoading(true); setErr('');
    call(`/admin/result-drafts?status=${status}`)
      .then((d) => { if (live) setRows(d || []); })
      .catch((e) => { if (live) setErr(/401|403/.test(e.message) ? 'Admin login required.' : e.message); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [status]);

  return (
    <>
      <h1 className={H1}>Results review</h1>
      <p className={SUB}>Imported results wait here. Check each class, edit if needed, approve it, then publish. Nothing is public before that.</p>
      {err && <section className={CARD}><p className="text-blood text-sm">{err}</p></section>}
      <section className={CARD}>
        <div className="flex gap-1 rounded bg-card2 p-1 text-[13px] w-fit mb-3" role="tablist" aria-label="Draft status">
          {TABS.map(([v, l]) => (
            <button key={v} role="tab" aria-selected={status === v} onClick={() => setStatus(v)}
              className={`${TAB_BTN} ${status === v ? 'bg-card text-white shadow-sm' : 'text-muted hover:text-white'}`}>{l}</button>
          ))}
        </div>
        {loading && <p className="px-1 py-6 text-sm text-muted">Loading…</p>}
        {!loading && !rows.length && (
          <p className={EMPTY}>
            {status === 'open'
              ? <>Nothing waiting. Import results with the <Link href="/admin/assistant" className={LINK}>Import assistant</Link> or <Link href="/admin/import" className={LINK}>CSV import</Link> and they land here.</>
              : 'Nothing here yet.'}
          </p>
        )}
        {!loading && rows.length > 0 && (
          <ul className="divide-y divide-rowline">
            {rows.map((d) => (
              <li key={d.id}>
                <Link href={`/admin/results/review/${d.id}`} className={ROW_LINK}>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-white group-hover:underline [overflow-wrap:anywhere]">{d.event_name || 'Events named in the rows'}</span>
                      <span className={`${badge(BADGE.gray)} whitespace-nowrap`}>{sourceLabel(d.source)}</span>
                    </div>
                    <p className="mt-1 text-[12px] text-muted [overflow-wrap:anywhere]">
                      {d.event_date ? `${fmtDay(d.event_date)} · ` : ''}{plural(d.rows, 'row', 'rows')}
                      {d.filename ? ` · ${d.filename}` : ''}
                    </p>
                    <p className="mt-0.5 text-[12px] text-faint">Sent {fmtDay(d.created_at)}{d.created_by_name ? ` by ${d.created_by_name}` : ''}</p>
                  </div>
                  <DraftProgress d={d} />
                  <span className="whitespace-nowrap text-[13px] font-medium text-body group-hover:text-white">{status === 'open' ? 'Review →' : 'View →'}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
