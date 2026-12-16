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

// Podium order on screen: 2nd, 1st, 3rd.
export const podiumOrder = (rows) => [rows[1], rows[0], rows[2]].filter(Boolean);

// Hero first: a day you can still pick in, then the soonest. Closed days after.
export const heroOrder = (days) => [...days].sort((a, b) => (b.open_classes > 0) - (a.open_classes > 0)
  || String(a.game_date).localeCompare(String(b.game_date)));
