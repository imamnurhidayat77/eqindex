// What a brief offers and asks, in the order a rider reads it. Shared by the
// brief list, the brief page and the brand's own pages.
import { fmtDay } from '../../lib/dates';
import { logoSrc } from '../../lib/sponsors.mjs';
import { LEVEL_LABEL, SEEKING_LABEL } from '../../lib/sponsor-exchange.mjs';

// The brand's EQMarket logo when the brief is linked to one, else nothing
// (the brand name is always written next to it).
export function BrandMark({ b, size = 'md' }) {
  if (!b.logo_url) return null;
  const box = size === 'sm' ? 'h-10 w-20' : 'h-14 w-28';
  return (
    <span className={`flex ${box} shrink-0 items-center justify-center bg-white p-1.5`}>
      <img src={logoSrc(b.logo_url)} alt="" className="h-full w-full object-contain" />
    </span>
  );
}

export const briefGives = (b) => [SEEKING_LABEL[b.gives], b.gives_amount].filter(Boolean).join(': ');
export const briefWho = (b) => [b.levels.map((l) => LEVEL_LABEL[l]).join(', '), b.region].filter(Boolean).join(' · ');

export default function BriefFacts({ b }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 text-[14px] sm:grid-cols-2">
      <div><dt className="text-[12px] text-muted">Looking for</dt><dd className="mt-0.5 text-body">{b.riders_wanted} {b.riders_wanted === 1 ? 'rider' : 'riders'} · {briefWho(b)}</dd></div>
      <div><dt className="text-[12px] text-muted">The brand gives</dt><dd className="mt-0.5 text-body [overflow-wrap:anywhere]">{briefGives(b)}</dd></div>
      <div><dt className="text-[12px] text-muted">Period</dt><dd className="mt-0.5 tabular-nums text-body">{fmtDay(b.period_start)} to {fmtDay(b.period_end)}</dd></div>
      <div><dt className="text-[12px] text-muted">Apply by</dt><dd className="mt-0.5 tabular-nums text-body">{fmtDay(b.apply_by)}</dd></div>
    </dl>
  );
}
