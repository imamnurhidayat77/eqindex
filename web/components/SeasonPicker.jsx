import Link from 'next/link';
import { ALL_SEASONS } from '../lib/profile-season.mjs';

// Season switch on rider and horse profiles: a segmented control of plain
// links (?season=), so the choice is shareable and works without JavaScript.
export default function SeasonPicker({ seasons, value }) {
  if (!seasons?.length) return null;
  const options = [...seasons.map((s) => ({ key: s.key, label: s.label })), { key: ALL_SEASONS, label: 'All seasons' }];
  const current = options.find((o) => o.key === value);
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
      <div className="text-[13px] text-muted">
        Showing <span className="font-medium text-white">{value === ALL_SEASONS ? 'all seasons' : `the ${current?.label} season`}</span>
      </div>
      <nav aria-label="Season" className="inline-flex rounded-lg border border-line bg-ink p-0.5">
        {options.map((o) => {
          const active = o.key === value;
          return (
            <Link key={o.key} href={`?season=${o.key}`} scroll={false} aria-current={active ? 'page' : undefined}
              className={`rounded-md px-3 py-1.5 text-[13px] font-medium tabular-nums transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-white/10 ${
                active ? 'bg-card2 text-white shadow-sm' : 'text-muted hover:text-white'
              }`}>
              {o.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
