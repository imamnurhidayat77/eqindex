const DAYS_PER_WEEK = 7;

// Daily rows ({ day, rounds, imported }, oldest first) -> 7-day totals,
// labelled by each bucket's first day. Buckets end on the newest day, so
// only the oldest bucket can be short.
export function weeklyTotals(rows = []) {
  const out = [];
  for (let end = rows.length; end > 0; end -= DAYS_PER_WEEK) {
    const week = rows.slice(Math.max(0, end - DAYS_PER_WEEK), end);
    out.unshift({
      day: week[0].day,
      rounds: week.reduce((t, r) => t + (Number(r.rounds) || 0), 0),
      imported: week.reduce((t, r) => t + (Number(r.imported) || 0), 0),
    });
  }
  return out;
}
