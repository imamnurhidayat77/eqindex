// Pick Six (Charles 2026-12-10): display helpers and the instant checks the
// picker shows while a player taps. The API (api/src/lib/pickSix.js) has the
// final say on every save; these only mirror its rules for quick feedback.

export const PICKS = 5;
export const MAX_PER_RIDER = 2;
export const STATUS_LABEL = { open: 'Open', locked: 'Locked', scored: 'Scored', cancelled: 'Cancelled' };

const riderKey = (name) => String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');

// Why this starter cannot be added to the lineup right now (null = it can).
export function blockedReason(starter, picks, starters) {
  if (picks.includes(starter.id)) return null;
  if (starter.scratched) return 'Scratched';
  if (picks.length >= PICKS) return `${PICKS} picked`;
  const byId = new Map(starters.map((s) => [s.id, s]));
  const same = picks.filter((id) => riderKey(byId.get(id)?.rider_name) === riderKey(starter.rider_name)).length;
  if (same >= MAX_PER_RIDER) return `${MAX_PER_RIDER} of this rider's horses already picked`;
  return null;
}

// Tap a horse: add or remove it. Removing the White Knight clears it.
export function togglePick(state, starter, starters) {
  if (state.picks.includes(starter.id)) {
    return { picks: state.picks.filter((id) => id !== starter.id), white_knight: state.white_knight === starter.id ? null : state.white_knight };
  }
  if (blockedReason(starter, state.picks, starters)) return state;
  return { ...state, picks: [...state.picks, starter.id] };
}

// What still stops a submit (empty = ready). Scratched picks must be replaced first.
export function submitProblems(state, starters) {
  const byId = new Map(starters.map((s) => [s.id, s]));
  const out = [];
  const scratched = state.picks.map((id) => byId.get(id)).filter((s) => !s || s.scratched);
  if (scratched.length) out.push(`Replace ${scratched.map((s) => s?.horse_name || 'a withdrawn horse').join(', ')} (scratched)`);
  if (state.picks.length < PICKS) out.push(`Pick ${PICKS - state.picks.length} more ${PICKS - state.picks.length === 1 ? 'horse' : 'horses'}`);
  if (!state.white_knight) out.push('Tap the crown on one horse to make it your White Knight');
  return out;
}

// "4 of 6 classes entered": submitted entries only.
export const enteredCount = (classes) => classes.filter((c) => c.mine?.submitted).length;

// "1", "=3" for a shared placing.
export const rankText = (row) => `${row.shared ? '=' : ''}${row.rank}`;

export function ordinal(n) {
  if (!Number.isInteger(n)) return '';
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');
  return `${n}${s}`;
}
