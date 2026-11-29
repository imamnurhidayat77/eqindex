// Below this many moments the event page shows a compact strip instead of
// the full showcase header, so one or two cards never sit under a giant title.
export const MOMENTS_SHOWCASE_MIN = 3;
// One full row of the 5-column event grid.
export const MOMENTS_STRIP_LIMIT = 5;

export function momentsLayout(count) {
  if (!count) return 'hidden';
  return count < MOMENTS_SHOWCASE_MIN ? 'compact' : 'full';
}
