'use client';
// Results review inbox: every import waits here as a draft until its
// classes are approved and published (migration 127).
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CARD, EMPTY, H1, SUB, TABLE, TABLEWRAP, TD, TH, NUM, badge, BADGE } from '../../../../lib/tokens';
import { useAdminApi } from '../../../../components/useAdminApi';
import { TableRowsSk } from '../../../../components/Skeletons';
import { nzDay } from '../../../../lib/dates';
import { sourceLabel } from '../../../../lib/resultDrafts';

const TABS = [['open', 'Waiting'], ['published', 'Published'], ['discarded', 'Discarded']];
const TAB_BTN = 'rounded-md px-4 py-1.5 font-semibold bg-transparent border-0 cursor-pointer transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold';
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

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
              className={`${TAB_BTN} ${status === v ? 'bg-[#2a3342] text-gold' : 'text-muted hover:text-white'}`}>{l}</button>
          ))}
        </div>
        <div className={TABLEWRAP}>
          <table className={TABLE}>
            <thead>
              <tr>
                <th className={TH}>Event</th><th className={TH}>Source</th>
                <th className={`${TH} ${NUM}`}>Classes</th><th className={`${TH} ${NUM}`}>Approved</th>
                <th className={TH}>Sent</th><th className={TH}><span className="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody>
              {!loading && rows.map((d) => (
                <tr key={d.id}>
                  <td className={`${TD} min-w-[200px]`}>
                    <Link href={`/admin/results/review/${d.id}`} className="font-bold text-white no-underline hover:underline [overflow-wrap:anywhere]">
                      {d.event_name || 'Events named in the rows'}
                    </Link>
                    <div className="text-[12px] text-muted">
                      {d.event_date ? nzDay(d.event_date) : ''}{d.event_date ? ' · ' : ''}{plural(d.rows, 'row', 'rows')}
                      {d.filename ? <span className="[overflow-wrap:anywhere]"> · {d.filename}</span> : null}
                    </div>
                  </td>
                  <td className={TD}><span className={`${badge(BADGE.gold)} whitespace-nowrap`}>{sourceLabel(d.source)}</span></td>
                  <td className={`${TD} ${NUM}`}>{d.classes}</td>
                  <td className={`${TD} ${NUM} whitespace-nowrap`}>
                    <span className={d.approved ? 'text-gold font-bold' : 'text-muted'}>{d.approved}</span>
                    {d.published > 0 && <span className="text-muted"> · {d.published} live</span>}
                  </td>
                  <td className={`${TD} text-muted whitespace-nowrap`}>{nzDay(d.created_at)}{d.created_by_name ? <div className="text-[12px] text-faint">{d.created_by_name}</div> : null}</td>
                  <td className={`${TD} text-right`}>
                    <Link href={`/admin/results/review/${d.id}`} className="whitespace-nowrap text-[13px] font-bold text-gold no-underline hover:underline">
                      {status === 'open' ? 'Review →' : 'View →'}
                    </Link>
                  </td>
                </tr>
              ))}
              {!rows.length && !loading && (
                <tr><td colSpan={6} className={EMPTY}>
                  {status === 'open'
                    ? <>Nothing waiting. Import results with the <Link href="/admin/assistant" className="text-gold">Import Assistant</Link> or <Link href="/admin/import" className="text-gold">CSV import</Link> and they land here.</>
                    : 'Nothing here yet.'}
                </td></tr>
              )}
              {loading && <TableRowsSk rows={4} />}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
