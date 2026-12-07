import Link from 'next/link';
import Avatar from './Avatar';
import { classWinners, featuredClass } from '../lib/event-highlights.mjs';

// "Winners" panel on the event page: the headline class big, every other
// class winner in a compact list. Built from the same groups as ClassResults.
const OTHER_WINNERS = 8;
const present = (v) => v !== null && v !== undefined;
const metres = (cm) => (cm ? `${(Number(cm) / 100).toFixed(2)}m` : null);
const horseHref = (r) => `/horses/${r.horse_slug || r.horse_id}`;
const riderHref = (r) => `/riders/${r.rider_slug || r.rider_id}`;

// The round that decided the class: jump-off, then round 2, then round 1.
function decider(r) {
  if (present(r.jumpoff_faults) || present(r.jumpoff_time_seconds)) {
    return { label: 'Jump-off', faults: r.jumpoff_faults, time: r.jumpoff_time_seconds };
  }
  if (present(r.round2_faults) || present(r.round2_time_seconds)) {
    return { label: 'Round 2', faults: r.round2_faults, time: r.round2_time_seconds };
  }
  return { label: null, faults: r.total_faults, time: r.time_seconds };
}
const faultsText = (f) => (present(f) ? (Number(f) === 0 ? 'Clear' : `${Number(f)} faults`) : null);
const resultText = (r) => {
  const d = decider(r);
  return [d.label, faultsText(d.faults), present(d.time) ? `${d.time}s` : null].filter(Boolean).join(' · ');
};

const MEDAL = { 1: 'bg-gold text-ink', 2: 'bg-[#B9BEC2] text-ink', 3: 'bg-[#B88160] text-ink' };
const Place = ({ n }) => (
  <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[12px] font-bold ${MEDAL[n]}`}>{n}</span>
);

function Featured({ w }) {
  const [win, ...rest] = w.podium;
  const g = w.group;
  return (
    <section className="flex min-w-0 flex-col gap-5 rounded-2xl border border-gold/30 bg-card p-6">
      <div>
        <p className="text-[13px] font-semibold text-gold">Feature class winner</p>
        <h3 className="mt-1 font-display text-[17px] text-white">{g.name}{metres(g.height_cm) ? <span className="text-muted"> · {metres(g.height_cm)}</span> : null}</h3>
      </div>
      <div className="flex items-center gap-4">
        <Avatar name={win.horse} kind="horse" size="lg" tone="gold" />
        <div className="min-w-0">
          <Link href={horseHref(win)} className="block font-display text-[22px] leading-tight text-white no-underline [overflow-wrap:anywhere] hover:text-gold md:text-[26px]">{win.horse}</Link>
          <span className="mt-1 flex items-center gap-2 text-[14px] text-muted">
            <Avatar name={win.rider} size="sm" />
            <Link href={riderHref(win)} className="truncate text-body no-underline hover:text-white">{win.rider}</Link>
          </span>
        </div>
      </div>
      <p className="text-[14px] tabular-nums text-body">{resultText(win)}</p>
      {rest.length > 0 && (
        <ol className="flex flex-col gap-2 border-t border-rowline pt-4">
          {rest.map((r) => (
            <li key={r.id} className="flex items-center gap-3 text-[13px]">
              <Place n={r.finish_place} />
              <span className="min-w-0 flex-1 truncate"><span className="font-semibold text-white">{r.horse}</span><span className="text-muted"> · {r.rider}</span></span>
              <span className="shrink-0 tabular-nums text-muted">{resultText(r)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function OtherWinners({ list }) {
  if (!list.length) return null;
  return (
    <section className="min-w-0 rounded-2xl border border-line bg-card p-6">
      <h3 className="font-display text-[17px] text-white">Class winners</h3>
      <ul className="mt-2">
        {list.map(({ group: g, podium: [win] }) => (
          <li key={g.class_id || g.name} className="flex items-center gap-3 border-t border-rowline py-3 first:border-0">
            <Avatar name={win.horse} kind="horse" size="sm" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px]"><Link href={horseHref(win)} className="font-semibold text-white no-underline hover:text-gold">{win.horse}</Link><span className="text-muted"> · {win.rider}</span></span>
              <span className="block truncate text-[12px] text-muted">{g.name}</span>
            </span>
            <span className="shrink-0 text-right text-[12px] tabular-nums text-muted">
              {metres(g.height_cm) && <span className="block text-body">{metres(g.height_cm)}</span>}
              {faultsText(decider(win).faults)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function EventWinners({ groups }) {
  const winners = classWinners(groups);
  const top = featuredClass(winners);
  if (!top) return null;
  const others = winners.filter((w) => w !== top)
    .sort((a, b) => (Number(b.group.height_cm) || 0) - (Number(a.group.height_cm) || 0))
    .slice(0, OTHER_WINNERS);
  return (
    <div className="mb-8 grid items-start gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <Featured w={top} />
      <OtherWinners list={others} />
    </div>
  );
}
