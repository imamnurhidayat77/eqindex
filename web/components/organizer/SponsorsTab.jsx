'use client';
// Sponsors: the show's sponsors and their deals, which classes have a sponsor
// or are looking for one, and the offers that came in from the public
// sponsor page. Class sponsors and asking prices are set per class in
// Build > Programme.
import { useEffect, useState } from 'react';
import { CARD } from '../../lib/admin-tokens';
import { useAdminApi } from '../useAdminApi';
import { useLiveConsole } from '../../lib/live-console';
import { fmtDay } from '../../lib/dates';
import { money } from '../../lib/live.mjs';
import { Stat } from './bits';
import ShowSponsors from './ShowSponsors';
import SponsorEnquiries from './SponsorEnquiries';

// Build's class dialog keeps its own copy of the logo library: tell it to reload.
export const SPONSORS_CHANGED = 'eq-sponsors-changed';

export default function SponsorsTab({ view }) {
  const call = useAdminApi();
  const live = useLiveConsole();
  const [sponsors, setSponsors] = useState(null);
  const load = async () => {
    setSponsors(await call(`${live.api}/shows/${view.show.id}/sponsors`).catch(() => ({ library: [], show: [] })));
    window.dispatchEvent(new Event(SPONSORS_CHANGED));
  };
  useEffect(() => { load(); }, [view.show.id]);

  const sponsored = view.classes.filter((c) => c.sponsor_name);
  const wanted = view.classes.filter((c) => !c.sponsor_name && c.sponsor_price_cents != null);
  const rows = [...sponsored, ...wanted];
  return (
    <>
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Stat label="Show sponsors" value={sponsors ? sponsors.show.length : '…'} />
        <Stat label="Classes sponsored" value={`${sponsored.length}/${view.classes.length}`} />
        <Stat label="Looking for a sponsor" value={wanted.length} sub={wanted.length ? `${money(wanted.reduce((n, c) => n + c.sponsor_price_cents, 0))} asked in total` : undefined} />
      </div>
      <ShowSponsors showId={view.show.id} data={sponsors} reload={load} canManage={!!view.can?.manage} />
      <div className={CARD}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-[16px] font-semibold text-white">Class sponsors</h3>
            <p className="mt-1 max-w-2xl text-[13px] text-muted">Pick a class sponsor, or give the class an asking price so it shows on the sponsor page, in Build &gt; Programme (Edit on the class).</p>
          </div>
          <a href={`/organizer/shows/${view.show.id}?tab=build#programme`} className="text-[13px] text-body underline decoration-line underline-offset-4 hover:text-white">Open Programme</a>
        </div>
        <ul className="mt-5 divide-y divide-line border-y border-line">
          {!rows.length && <li className="py-4 text-[14px] text-muted">No class has a sponsor or an asking price yet.</li>}
          {rows.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 text-[14px]">
              <span className="min-w-0 flex-1">
                <span className="block text-white [overflow-wrap:anywhere]">{c.class_no ? <span className="mr-2 tabular-nums text-faint">{c.class_no}</span> : null}{c.name}</span>
                <span className="block text-[12px] text-muted">{[fmtDay(c.class_date), c.ring].filter(Boolean).join(' · ')}</span>
              </span>
              {c.sponsor_name
                ? <span className="shrink-0 text-[13px] text-moss [overflow-wrap:anywhere]">Presented by {c.sponsor_name}</span>
                : <span className="shrink-0 text-[13px] text-gold">Looking for a sponsor · {money(c.sponsor_price_cents)}</span>}
            </li>
          ))}
        </ul>
      </div>
      <SponsorEnquiries showId={view.show.id} canManage={!!view.can?.manage} />
    </>
  );
}
