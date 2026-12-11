import { nzDay } from './dates.js';

// Sponsor Exchange on EQMarket (API routes/sponsorExchange.js, migration 166):
// labels for the choices the API allows, and small helpers the pages share.
export const LEVELS = [['pony', 'Pony'], ['junior', 'Junior'], ['young_rider', 'Young Rider'], ['amateur', 'Amateur'], ['open', 'Open']];
export const OFFERS = [
  ['logo_gear', 'Logo on rug or saddle pad'], ['social_posts', 'Social posts'], ['clinic', 'Clinics'],
  ['product_photos', 'Product photos'], ['stand_appearance', 'Appearances at your stand'],
];
export const SEEKING = [['product', 'Product'], ['cash', 'Cash'], ['discount', 'Discount'], ['mix', 'A mix']];
export const NETWORKS = [['instagram', 'Instagram'], ['facebook', 'Facebook'], ['tiktok', 'TikTok']];

const map = (pairs) => Object.fromEntries(pairs);
export const LEVEL_LABEL = map(LEVELS);
export const OFFER_LABEL = map(OFFERS);
export const SEEKING_LABEL = map(SEEKING);
export const NETWORK_LABEL = map(NETWORKS);

export const PITCH_MAX = 600;

// Followers as people read them: 2400 -> 2.4k.
export function followers(n) {
  if (n === null || n === undefined) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}m`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}

// 1 -> 1st, 2 -> 2nd, 11 -> 11th.
export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

// Query string from filter state, blanks left out.
export const toQuery = (f) => new URLSearchParams(Object.entries(f).filter(([, v]) => v !== '' && v !== null && v !== undefined)).toString();

// Checks the form before it is sent: the message names the field to fix.
export function briefProblem(f, today = nzDay(new Date())) {
  if (!f.brand_name.trim()) return 'Add your brand name';
  if (!f.title.trim()) return 'Add a title';
  if (!f.levels.length) return 'Pick at least one level';
  if (!f.asks.trim()) return 'Say what you ask of riders';
  if (!f.period_start || !f.period_end || !f.apply_by) return 'Add the start, end and apply by dates';
  if (f.period_end < f.period_start) return 'End date must be after the start date';
  if (f.apply_by > f.period_end) return 'Apply by date must be before the end date';
  if (f.apply_by < today) return 'Apply by date can not be in the past';
  return '';
}


// Brief status pill for the brand's own pages: [label, tone classes].
export const BRIEF_STATE = {
  pending: ['Waiting for review', 'border-line text-muted'],
  live: ['Live', 'border-moss/40 text-moss'],
  closed: ['Closed', 'border-line text-faint'],
  rejected: ['Needs a change', 'border-blood/40 text-blood'],
};
