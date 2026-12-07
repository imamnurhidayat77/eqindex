// Riders and horses a visitor follows on the live pages. Kept in this
// browser only (no account needed): [{ kind: 'rider' | 'horse', name }].
export const FOLLOW_KEY = 'eq-follow-v1';
export const FOLLOW_EVENT = 'eq-follow';
export const MAX_FOLLOW = 20;

export const followKey = (name) => String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
const storage = (store) => store ?? (typeof localStorage === 'undefined' ? null : localStorage);

export function readFollows(store) {
  try { const v = JSON.parse(storage(store)?.getItem(FOLLOW_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}

export const isFollowing = (list, kind, name) => list.some((f) => f.kind === kind && followKey(f.name) === followKey(name));

// Adds or removes. Returns the new list (unchanged when the list is full).
export function toggleFollow(kind, name, store) {
  const list = readFollows(store);
  const next = isFollowing(list, kind, name)
    ? list.filter((f) => !(f.kind === kind && followKey(f.name) === followKey(name)))
    : list.length >= MAX_FOLLOW ? list : [...list, { kind, name: String(name).trim() }];
  storage(store)?.setItem(FOLLOW_KEY, JSON.stringify(next));
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(FOLLOW_EVENT));
  return next;
}

export function followQuery(list) {
  const q = new URLSearchParams();
  for (const f of list) q.append(f.kind === 'horse' ? 'h' : 'r', f.name);
  return q.toString();
}

// Changes worth a notification between two polls of the followed starts:
// a result came in, or the rider is now next up / on course.
export function followAlerts(before, after) {
  const prev = new Map((before || []).map((s) => [s.entry_id, s]));
  const out = [];
  for (const s of after || []) {
    const p = prev.get(s.entry_id);
    if (!p) continue;
    const who = `${s.rider_name} on ${s.horse_name}`;
    if (!p.r1 && s.r1) out.push({ id: `${s.entry_id}-r1`, title: who, body: `${s.class_name}: ${s.place ? `placed ${s.place}` : 'result in'}` });
    else if (!p.r2 && s.r2) out.push({ id: `${s.entry_id}-r2`, title: who, body: `${s.class_name}: ${s.place ? `placed ${s.place}` : 'second round in'}` });
    else if (!p.on_course && s.on_course) out.push({ id: `${s.entry_id}-on`, title: who, body: `On course now in ${s.class_name}` });
    else if (!p.on_deck && s.on_deck) out.push({ id: `${s.entry_id}-deck`, title: who, body: `Up soon in ${s.class_name}${s.est_time ? `, about ${s.est_time}` : ''}` });
  }
  return out;
}
