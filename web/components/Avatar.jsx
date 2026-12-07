import { initials, nameHue } from '../lib/event-highlights.mjs';

const SIZES = { xl: 'h-16 w-16 text-[22px] font-display', xs: 'h-5 w-5 text-[9px]', sm: 'h-7 w-7 text-[11px]', md: 'h-9 w-9 text-[13px]', lg: 'h-12 w-12 text-[16px]' };

// Initials on a muted colour picked from the name. Riders are round, horses
// are rounded squares. Decorative: the name is always printed next to it.
// When Boss Media photos arrive, an <img> can take this slot.
export default function Avatar({ name, kind = 'rider', size = 'md' }) {
  const h = nameHue(name);
  return (
    <span aria-hidden="true"
      className={`inline-flex shrink-0 self-start select-none items-center justify-center font-semibold ${SIZES[size]} ${kind === 'horse' ? 'rounded-lg' : 'rounded-full'}`}
      style={{ background: `hsl(${h} 28% 22%)`, color: `hsl(${h} 55% 82%)`, boxShadow: `inset 0 0 0 1px hsl(${h} 30% 30%)` }}>
      {initials(name)}
    </span>
  );
}
