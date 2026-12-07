import { initials } from '../lib/event-highlights.mjs';

const SIZES = { xl: 'h-16 w-16 text-[22px] font-display', xs: 'h-5 w-5 text-[9px]', sm: 'h-7 w-7 text-[11px]', md: 'h-9 w-9 text-[13px]', lg: 'h-12 w-12 text-[16px]' };

// Initials on a neutral tile, gold only for a winner or leader (tone="gold").
// Riders are round, horses are rounded squares. Decorative: the name is
// always printed next to it. When Boss Media photos arrive, an <img> can
// take this slot.
const TONES = {
  neutral: 'bg-card2 text-muted ring-1 ring-inset ring-line',
  gold: 'bg-gold/10 text-gold ring-1 ring-inset ring-gold/30',
};

export default function Avatar({ name, kind = 'rider', size = 'md', tone = 'neutral' }) {
  return (
    <span aria-hidden="true"
      className={`inline-flex shrink-0 self-start select-none items-center justify-center font-semibold ${SIZES[size]} ${TONES[tone]} ${kind === 'horse' ? 'rounded-lg' : 'rounded-full'}`}>
      {initials(name)}
    </span>
  );
}
