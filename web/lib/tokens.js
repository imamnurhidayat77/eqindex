// Shared Tailwind UI tokens — single source for repeated patterns.
// Prefer these over hand-written classes so every page stays consistent.
// Type: 5 steps (display 28 / title 17 / label 13 / body 14 / meta 11-12).
// Radius: surfaces 8px, controls 6px, pills only for status. One accent (gold)
// reserved for the primary action and the key figure on a screen.
export const CARD = 'bg-card border border-line rounded-xl px-5 py-5 mb-6';
// Public page title: one size everywhere (Imam 2026-12-07), 30px phone / 40px desktop.
export const H1 = 'font-display text-[30px] md:text-[40px] font-semibold leading-[1.1] [letter-spacing:-0.04em] mb-2';
export const SUB = 'text-muted text-sm mb-4';
export const H2 = 'font-display text-[16px] font-semibold tracking-tight mb-1';
export const H3 = 'font-display text-[13px] font-semibold';
export const TABLE = 'w-full border-collapse text-sm';
// relative: keeps absolutely positioned bits (sr-only labels) inside the
// scroller, so a wide table can't widen the whole page on phones.
export const TABLEWRAP = 'overflow-x-auto relative';
export const TH = 'text-left text-[13px] text-muted font-medium px-2 py-2.5 border-b border-line whitespace-nowrap';
export const TD = 'px-2 py-[11px] border-b border-rowline';
export const NUM = 'text-right tabular-nums';
export const EMPTY = 'px-2 py-10 text-center text-muted';
export const BTN = 'bg-card2 border border-line text-body rounded-md px-3.5 py-2 text-sm hover:text-white transition-[color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] motion-reduce:active:scale-100';
export const BTN_PRIMARY = 'bg-gold text-black font-semibold rounded-md px-4 py-2 text-[13px] hover:brightness-110 active:brightness-95 active:scale-[0.97] transition-[filter,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:active:scale-100 disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100';
export const BTN_DANGER = 'bg-redbg border border-blood/40 text-blood rounded-md px-3.5 py-2 text-sm hover:brightness-125 transition-colors';
export const BTN_GHOST = 'rounded-md px-2 py-2 text-[13px] text-muted hover:text-white transition-colors';
export const BTN_SECONDARY = 'border border-ember/60 text-ember rounded-md px-3.5 py-2 text-sm hover:bg-emberbg transition-colors';
export const INP = 'bg-ink border border-line text-body rounded-md px-3 py-2 text-sm placeholder:text-faint transition-[border-color,box-shadow] duration-150 ease-out hover:border-faint/40 focus:outline-none focus-visible:border-muted focus-visible:ring-[3px] focus-visible:ring-white/10';
export const MUT = 'text-muted';
// One link style everywhere: body text, underline on hover. Gold stays for
// the primary action and the key figure, so links don't compete with it.
export const LINK = 'text-body underline decoration-line underline-offset-4 hover:decoration-muted transition-colors';
export const badge = (color) =>
  `inline-block text-[11px] font-medium rounded-md px-2 py-0.5 ${color}`;
export const BADGE = {
  gold: 'border border-gold/40 text-gold',
  goldfill: 'bg-goldbg text-gold',
  green: 'bg-greenbg text-moss',
  gray: 'bg-line text-muted',
  blue: 'bg-bluebg text-sky',
  red: 'bg-redbg text-blood',
};
// Unified status pill: label → classes. Use for trends, tiers, placings, difficulty.
// Only two labels earn colour: the top result (gold) and a drop (red).
// Everything else is a quiet grey pill, so the one that matters stands out.
export function statusBadge(label) {
  const l = String(label || '').toLowerCase();
  if (/(elite|peak|1st|win)/.test(l)) return badge(BADGE.goldfill);
  if (/(declin|below|drop)/.test(l)) return badge(BADGE.red);
  return badge(BADGE.gray);
}
