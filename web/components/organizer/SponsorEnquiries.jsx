'use client';
// Sponsors tab > Sponsor enquiries: businesses that asked to sponsor the show or a
// class from the public sponsor page (/enter/[id]/sponsor). The organiser
// calls them and tracks where each one is. A status change shows at once.
import { useEffect, useState } from 'react';
import { CARD } from '../../lib/admin-tokens';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import Dropdown from '../Dropdown';
import { money } from '../../lib/live.mjs';
import { nzDateTime } from '../../lib/dates';
import { Note } from './bits';

const STATUS = [['new', 'New'], ['contacted', 'Contacted'], ['agreed', 'Agreed'], ['declined', 'Declined']];
const STATUS_OPTIONS = STATUS.map(([value, label]) => ({ value, label }));

export default function SponsorEnquiries({ showId, canManage }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const base = `${live.api}/shows/${showId}/sponsor-enquiries`;
  useEffect(() => { call(base).then(setRows).catch((e) => { setRows([]); setErr(e.message); }); }, [base]);

  // Flips at once, saves behind, back if it fails.
  async function setStatus(q, status) {
    const before = q.status;
    setRows((rs) => rs.map((r) => (r.id === q.id ? { ...r, status } : r))); setErr('');
    try { await call(`${base}/${q.id}`, { method: 'PATCH', body: JSON.stringify({ status }) }); }
    catch (e) { setRows((rs) => rs.map((r) => (r.id === q.id ? { ...r, status: before } : r))); setErr(e.message); }
  }

  const fresh = rows?.filter((r) => r.status === 'new').length || 0;
  return (
    <div className={CARD}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-[16px] font-semibold text-white">Sponsor enquiries{fresh ? <span className="ml-2 align-middle text-[12px] font-medium text-gold">{fresh} new</span> : null}</h3>
          <p className="mt-1 max-w-2xl text-[13px] text-muted">Businesses that want to sponsor this show or a class. They come from the show's sponsor page. To put a class up for sponsorship, give it a price in the programme.</p>
        </div>
        <a href={`/enter/${showId}/sponsor`} target="_blank" rel="noopener noreferrer" className="text-[13px] text-body underline decoration-line underline-offset-4 hover:text-white">Sponsor page ↗</a>
      </div>
      {!rows ? <p className="mt-4 text-[13px] text-muted">Loading…</p> : (
        <ul className="mt-5 divide-y divide-line border-y border-line">
          {!rows.length && <li className="py-4 text-[14px] text-muted">No enquiries yet.</li>}
          {rows.map((q) => (
            <li key={q.id} className="flex flex-wrap items-start gap-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold text-white [overflow-wrap:anywhere]">{q.business}
                  <span className="ml-2 font-normal text-muted">{q.class_name ? `for ${q.class_name}` : 'for the whole show'}{q.offer_cents != null ? `, offers ${money(q.offer_cents)}` : ''}</span>
                </span>
                <span className="block text-[13px] text-body [overflow-wrap:anywhere]">
                  {q.name} · <a className="underline decoration-line underline-offset-4" href={`mailto:${q.email}`}>{q.email}</a>
                  {q.phone && <> · <a className="underline decoration-line underline-offset-4" href={`tel:${q.phone.replace(/\s/g, '')}`}>{q.phone}</a></>}
                </span>
                {q.message && <span className="mt-1 block whitespace-pre-line text-[13px] text-muted [overflow-wrap:anywhere]">{q.message}</span>}
                <span className="mt-1 block text-[12px] text-faint">{nzDateTime(q.created_at)}</span>
              </span>
              <span className="w-36 shrink-0">
                {canManage
                  ? <Dropdown block variant="input" value={q.status} options={STATUS_OPTIONS} ariaLabel={`Status of ${q.business}`} onSelect={(o) => setStatus(q, o.value)} />
                  : <span className="text-[13px] text-muted">{STATUS.find(([k]) => k === q.status)?.[1]}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3"><Note err={err} /></div>
    </div>
  );
}
