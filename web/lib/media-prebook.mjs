// EQMedia pre-book from a show entry (Charles 2026-12-10: "your prebook for
// Media can be linked into your Events entry"). The entry pays the organiser,
// a pre-book pays EQMedia, so it is its own checkout on EQMedia's
// /api/reel-orders. One booking per rider + horse pair, like the start list
// the film crew works from (Imam 2026-12-10: the rider is the one filmed).
// The order page finds bookings again by show + email + pair.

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

// The /api/reel-orders body. Same entry + pair + product = same key, so a
// double tap or a second try reuses the open checkout instead of a second booking.
export function prebookBody({ o, pair, product, token, origin }) {
  const dates = pair.classes.map((c) => c.class_date).filter(Boolean).sort();
  const back = `/enter/order/${encodeURIComponent(o.ref)}?t=${encodeURIComponent(token)}`;
  const pairNo = prebookPairs(o).findIndex((p) => p.key === pair.key);
  return {
    product_id: product.id,
    event_id: o.event_id,
    email: o.email,
    rider_name: pair.rider_name,
    horse_name: pair.horse_name,
    class_name: pair.classes.map((c) => c.name).join('; ').slice(0, 160) || null,
    shooting_date: dates[0] || null,
    music_mode: 'choose_for_me',
    return_base: origin,
    success_path: `${back}&media=1`,
    cancel_path: back,
    idempotency_key: `en${o.ref.replace(/[^A-Za-z0-9]/g, '')}${String(product.id).replace(/-/g, '')}p${Math.max(pairNo, 0)}`,
  };
}
