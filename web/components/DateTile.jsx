import { nzDay } from '../lib/dates';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Calendar-page tile for an event card: month over the first day (NZ time).
// Decorative: the card also prints the full date range as text.
export default function DateTile({ start, accent = false }) {
  const k = nzDay(start);
  if (!k) return null;
  const [, m, d] = k.split('-').map(Number);
  return (
    <span aria-hidden="true"
      className={`flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-xl border ${
        accent ? 'border-gold/40 bg-goldbg' : 'border-line bg-card2'}`}>
      <span className={`text-[11px] font-medium leading-none ${accent ? 'text-gold' : 'text-muted'}`}>{MONTHS[m - 1]}</span>
      <span className="mt-1 font-display text-[22px] leading-none tabular-nums text-white">{d}</span>
    </span>
  );
}
