import Link from 'next/link';
import { hrefFor } from '../lib/products';

// EQX status pill next to a horse's name (for sale, lease or syndication), one
// colour per status. Charles 2026-12-10: click it to go to EQX, filtered to
// that status. No hooks, so server pages can render it too.
export function EqxIcon({ status, size = 15 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 4.5A1.5 1.5 0 0 1 4.5 3h7.4a1.5 1.5 0 0 1 1.06.44l7.6 7.6a1.5 1.5 0 0 1 0 2.12l-7.4 7.4a1.5 1.5 0 0 1-2.12 0l-7.6-7.6A1.5 1.5 0 0 1 3 11.9V4.5z" fill={status.color} />
      <circle cx="8" cy="8" r="1.9" fill="#0b0b0b" />
    </svg>
  );
}

// "Listed via agent" (Imam 2026-12-11): the EQX listing is run by the
// owner's agent, not the owner.
export function AgentBadge() {
  return (
    <span className="inline-flex w-fit shrink-0 items-center whitespace-nowrap rounded-full border border-line px-2 py-px text-[11px] font-semibold leading-[16px] text-muted">
      Listed via agent
    </span>
  );
}

// A small pill (icon + status word), so it reads without hovering
// (Imam 2026-12-10: the icon alone was easy to miss).
export default function EqxTag({ status }) {
  if (!status) return null;
  const label = `${status.label} on EQX`;
  return (
    <Link href={hrefFor(`/eqx?type=${status.key}`)} aria-label={label} title={label}
      style={{ color: status.color, backgroundColor: `${status.color}1f`, borderColor: `${status.color}59` }}
      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-1.5 py-px align-[1px] text-[11px] font-semibold leading-[16px] no-underline transition-[filter] duration-150 hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/60">
      <EqxIcon status={status} size={11} />{status.label}
    </Link>
  );
}
