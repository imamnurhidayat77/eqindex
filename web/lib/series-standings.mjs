// Series standings come from the API one row per rider × horse. The public
// page regroups them: young horse series rank the horse (Charles: "it's the
// horse not the riders"), every other series ranks the rider.
export const HORSE_RANKED_SERIES = new Set(['five-yo-series', 'six-yo-series', 'seven-yo-series']);

const pts = (v) => Number(v) || 0;
const byTotal = (a, b) => b.total - a.total;

export function groupByRider(standings) {
  const groups = {};
  for (const r of standings || []) {
    const k = r.rider || 'Unknown rider';
    const g = (groups[k] ||= {
      key: k, rider: k,
      rd: r.rider_id ? { id: r.rider_id, rider_slug: r.rider_slug } : null,
      total: 0, horses: [],
    });
    g.total += pts(r.total);
    g.horses.push({
      horse: r.horse, total: pts(r.total), dropped: pts(r.dropped), scores: r.events || {},
      h: r.horse_id ? { id: r.horse_id, horse_slug: r.horse_slug } : null,
    });
  }
  return Object.values(groups)
    .map((g) => ({ ...g, horses: g.horses.sort(byTotal) }))
    .sort(byTotal);
}

export function groupByHorse(standings) {
  const groups = {};
  for (const r of standings || []) {
    const k = r.horse_id || r.horse || 'Unknown horse';
    const g = (groups[k] ||= {
      key: k, horse: r.horse || 'Unknown horse',
      h: r.horse_id ? { id: r.horse_id, horse_slug: r.horse_slug } : null,
      total: 0, riders: [],
    });
    g.total += pts(r.total);
    g.riders.push({
      rider: r.rider || 'Unknown rider', total: pts(r.total), dropped: pts(r.dropped),
      rd: r.rider_id ? { id: r.rider_id, rider_slug: r.rider_slug } : null,
    });
  }
  return Object.values(groups)
    .map((g) => ({ ...g, riders: g.riders.sort(byTotal) }))
    .sort(byTotal);
}
