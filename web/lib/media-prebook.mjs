// EQMedia pre-book from a show entry (Charles 2026-12-10: "your prebook for
// Media can be linked into your Events entry"). The entry pays the organiser,
// a pre-book pays EQMedia, so the order page sends the rider to EQMedia's own
// pre-book page with the entry filled in (Imam 2026-12-10), and finds the
// booking again by show + email + pair. One booking per rider + horse pair,
// like the start list the film crew works from.

const norm = (s) => String(s || '').trim().toLowerCase();
const pairKey = (rider, horse) => `${norm(rider)}|${norm(horse)}`;

// One option per rider + horse of the entry (a cart can hold several), with its classes.
export function prebookPairs(o) {
  const orders = o.cart || [{ rider_name: o.rider_name, horse_name: o.horse_name, classes: o.classes }];
  const byPair = new Map();
  for (const x of orders) {
    const key = pairKey(x.rider_name, x.horse_name);
    const prev = byPair.get(key);
    const classes = (x.classes || []).filter((c) => !c.scratched);
    byPair.set(key, { key, rider_name: prev?.rider_name || x.rider_name, horse_name: prev?.horse_name || x.horse_name, classes: [...(prev?.classes || []), ...classes] });
  }
  return [...byPair.values()];
}

// The bookings of this pair. An older booking without a rider counts for its horse.
export const bookedFor = (bookings, pair) => (bookings || []).filter((b) =>
  norm(b.horse_name) === norm(pair.horse_name) && (!b.rider_name || norm(b.rider_name) === norm(pair.rider_name)));

// EQMedia's own pre-book page for this pair: the show is chosen and rider,
// horse, classes and the earliest class date are filled in (still editable there).
export function prebookUrl(base, o, pair) {
  const q = new URLSearchParams({ event: o.event_id, rider: pair.rider_name, horse: pair.horse_name });
  const classes = pair.classes.map((c) => c.name).join('; ').slice(0, 160);
  if (classes) q.set('class', classes);
  const date = pair.classes.map((c) => c.class_date).filter(Boolean).sort()[0];
  if (date) q.set('date', date);
  return `${base}/pre-book?${q}`;
}
