// Admin console tokens: the shared tokens with the console's own spacing.
// One rhythm everywhere: 24px between page header, cards and sections,
// 24px card padding on desktop, table text lined up with card titles.
export * from './tokens';

// Consoles keep their smaller page title.
export const H1 = 'font-display text-[20px] md:text-[24px] font-semibold tracking-tight mb-1';
export const SUB = 'text-muted text-sm leading-relaxed mb-6 max-w-3xl';
export const CARD = 'bg-card border border-line rounded-xl p-5 md:p-6 mb-6';
export const H2 = 'font-display text-[16px] font-semibold tracking-tight mb-1';
// Tables bleed 8px into the card padding so cell text lines up with the title.
// m-cards: one card per row on phones (app/site.module.css).
export const TABLEWRAP = 'm-cards overflow-x-auto relative -mx-2';
export const TH = 'text-left text-[13px] text-muted font-medium px-2 pt-2.5 pb-3 border-b border-line whitespace-nowrap';
