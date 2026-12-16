// PIX6 app home (installed app, Imam 2026-12-17): countdown to a game day's
// first class and the state shown on its hero card. Pure, unit-tested.

const NZ = 'Pacific/Auckland';

// NZ wall-clock date + "HH:MM" -> epoch ms (handles daylight saving).
export function nzEpoch(date, hhmm) {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = String(hhmm || '00:00').split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: NZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(guess)).map((p) => [p.type, p.value]));
  const asNz = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return guess - (asNz - guess);
}

// 2d 4h · 3h 05m · 12:09 (under an hour, minutes:seconds).
export function countdownText(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

// Hero state of a game day: 'soon' (first class still to start), 'live'
// (started, classes still open), 'closed' (nothing left to pick).
export function dayPhase(day, now) {
  const start = day.first_start ? nzEpoch(day.game_date, day.first_start) : null;
  if (start && now < start && day.open_classes) return { phase: 'soon', msLeft: start - now };
  return { phase: day.open_classes ? 'live' : 'closed', msLeft: 0 };
}

// Podium order on screen: 2nd, 1st, 3rd. Always three steps (null = open
// spot) so a podium of one or two players stays centred.
export const podiumOrder = (rows) => [rows[1] || null, rows[0] || null, rows[2] || null];

// Hero first: a day you can still pick in, then the soonest. Closed days after.
export const heroOrder = (days) => [...days].sort((a, b) => (b.open_classes > 0) - (a.open_classes > 0)
  || String(a.game_date).localeCompare(String(b.game_date)));

// Game day screen (redesign 2026-12-17): the one line above the Lock in
// button that says what to do next.
export function pickHint(state, picks = 5) {
  const left = picks - state.picks.length;
  if (left > 0) return `Pick ${left} more ${left === 1 ? 'horse' : 'horses'}`;
  if (!state.white_knight) return 'Crown a White Knight: tap a horse in your team';
  return 'Team ready. Lock it in before the class starts';
}

// A day is live once any of its classes has started and is waiting on results.
export const dayIsLive = (classes) => classes.some((c) => c.status === 'locked');

// Share card text: the day, the player's total and place, points per class.
export function shareSummary(view, me) {
  const classes = view.classes.map((c, i) => ({
    label: `C${i + 1}`,
    points: c.status === 'scored' && c.mine?.final ? c.mine.final.points : null,
  }));
  return {
    title: view.event.name,
    date: view.date,
    total: me?.total ?? 0,
    place: me ? `${me.shared ? '=' : ''}${me.rank}` : null,
    players: view.leaderboard.length,
    classes,
  };
}
