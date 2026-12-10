// EQMedia pre-book from a show entry (Charles 2026-12-10: "your prebook for
// Media can be linked into your Events entry"). The entry pays the organiser,
// a pre-book pays EQMedia, so it is its own checkout on EQMedia's
// /api/reel-orders. The order page finds the booking again by show + email + horse.

// One option per horse of the entry (a cart can hold several), with its classes.
export function prebookHorses(o) {
  const orders = o.cart || [{ horse_name: o.horse_name, classes: o.classes }];
  const byHorse = new Map();
  for (const x of orders) {
    const key = x.horse_name.trim().toLowerCase();
    const prev = byHorse.get(key);
    const classes = (x.classes || []).filter((c) => !c.scratched);
    byHorse.set(key, { horse_name: prev?.horse_name || x.horse_name, classes: [...(prev?.classes || []), ...classes] });
  }
  return [...byHorse.values()];
}

// Has this horse a pre-book already (paid, in production or delivered)?
export const bookedFor = (bookings, horseName) =>
  (bookings || []).filter((b) => b.horse_name.trim().toLowerCase() === horseName.trim().toLowerCase());

// The /api/reel-orders body. Same entry + horse + product = same key, so a
// double tap or a second try reuses the open checkout instead of a second booking.
export function prebookBody({ o, horse, product, token, origin }) {
  const dates = horse.classes.map((c) => c.class_date).filter(Boolean).sort();
  const back = `/enter/order/${encodeURIComponent(o.ref)}?t=${encodeURIComponent(token)}`;
  const horseNo = prebookHorses(o).findIndex((h) => h.horse_name === horse.horse_name);
  return {
    product_id: product.id,
    event_id: o.event_id,
    email: o.email,
    horse_name: horse.horse_name,
    class_name: horse.classes.map((c) => c.name).join('; ').slice(0, 160) || null,
    shooting_date: dates[0] || null,
    music_mode: 'choose_for_me',
    return_base: origin,
    success_path: `${back}&media=1`,
    cancel_path: back,
    idempotency_key: `en${o.ref.replace(/[^A-Za-z0-9]/g, '')}${String(product.id).replace(/-/g, '')}h${Math.max(horseNo, 0)}`,
  };
}
