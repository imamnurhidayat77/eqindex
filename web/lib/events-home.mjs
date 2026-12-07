// EQEvents home helper: the entry-close countdown shown on show cards.
// Pure, so it is tested.

// "Closes today", "Closes tomorrow", "Closes in 12 days", or '' once closed or unknown.
export function closesIn(closesAt, now = Date.now()) {
  if (!closesAt) return '';
  const ms = new Date(closesAt).getTime() - now;
  if (Number.isNaN(ms) || ms <= 0) return '';
  const days = Math.ceil(ms / 86400000);
  return days <= 1 ? (ms < 86400000 / 2 ? 'Closes today' : 'Closes tomorrow') : `Closes in ${days} days`;
}
