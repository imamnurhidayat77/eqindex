// Pick Six (Charles 2026-12-10): a free game on EQEvents. The organiser
// features six live classes on a show day. Per class a player picks five
// horses and names one White Knight (double points). When the class locks,
// scratched picks are filled at random and one Dark Horse is drawn for each
// player independently. Scores come from the official placings; nothing is
// stored as points, so a corrected result simply scores again.
//
// Pure rules here (unit-tested in pick-six.test.mjs); routes/pickSix.js does
// the database work.
const crypto = require('crypto');
const { riderKey, UUID_RE } = require('./liveScoring');
const { divisionFor } = require('../scoring/calc');

const PICKS = 5;
const CLASSES_PER_DAY = 6;
const MAX_PER_RIDER = 2;
// Official placing 1st..6th. The White Knight scores double, outside the top six scores 0.
const POINTS = [10, 8, 6, 4, 2, 1];
const WHITE_KNIGHT_FACTOR = 2;
const STATUS = { open: 'open', locked: 'locked', scored: 'scored', cancelled: 'cancelled' };

class PickSixError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const horseKey = (name) => String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
const randomIndex = (n) => crypto.randomInt(n);

// Horses a player can pick: on the start list, not scratched, not HC (an HC
// starter takes no placing, so it could never score).
const eligible = (entries) => entries.filter((e) => !e.scratched && !e.hc);

function pointsFor(place, whiteKnight = false) {
  const base = Number.isInteger(place) && place >= 1 && place <= POINTS.length ? POINTS[place - 1] : 0;
  return whiteKnight ? base * WHITE_KNIGHT_FACTOR : base;
}

// Player-facing class state. Scored = the officials signed the class off.
function playerStatus(game, liveClass) {
  if (game.cancelled_at) return STATUS.cancelled;
  if (!game.locked_at) return STATUS.open;
  return liveClass.status === 'official' ? STATUS.scored : STATUS.locked;
}

// The class has started in EQEvents: a rider is on course or has a score.
const hasStarted = (liveClass) => liveClass.status !== 'scheduled' || !!liveClass.current_entry_id;
const shouldLock = (game, liveClass) => !game.locked_at && !game.cancelled_at && hasStarted(liveClass);

// PUT entry body -> { picks, white_knight, submit }. Shape only: the class
// rules are in checkLineup, which needs the start list.
function cleanEntry(body) {
  const b = body && typeof body === 'object' ? body : {};
  if (!Array.isArray(b.picks)) throw new PickSixError('picks must be a list');
  if (b.picks.length > PICKS) throw new PickSixError(`Pick at most ${PICKS} horses`);
  const picks = b.picks.map(String);
  if (picks.some((id) => !UUID_RE.test(id))) throw new PickSixError('Unknown horse in your picks');
  if (new Set(picks).size !== picks.length) throw new PickSixError('Each horse can be picked once');
  const wk = b.white_knight === null || b.white_knight === undefined || b.white_knight === '' ? null : String(b.white_knight);
  if (wk && !picks.includes(wk)) throw new PickSixError('Your White Knight must be one of your five horses');
  return { picks, white_knight: wk, submit: b.submit === true };
}

// Problems with a lineup against the class start list (empty = fine).
// A draft only has to be possible; a submitted entry must be complete.
function checkLineup({ picks, white_knight: wk, submit }, entries) {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const out = [];
  const horses = new Set();
  const riders = new Map();
  for (const id of picks) {
    const e = byId.get(id);
    if (!e) { out.push('One of your horses is no longer in this class'); continue; }
    if (e.hc) out.push(`${e.horse_name} rides HC (not competing), pick another horse`);
    if (e.scratched && submit) out.push(`${e.horse_name} is scratched, pick a replacement`);
    const h = horseKey(e.horse_name);
    if (horses.has(h)) out.push(`${e.horse_name} is already in your lineup`);
    horses.add(h);
    const r = riderKey(e.rider_name);
    riders.set(r, (riders.get(r) || 0) + 1);
    if (riders.get(r) === MAX_PER_RIDER + 1) out.push(`${e.rider_name} rides more than ${MAX_PER_RIDER} of your horses`);
  }
  if (submit) {
    if (picks.length !== PICKS) out.push(`Pick ${PICKS} horses (you have ${picks.length})`);
    if (!wk) out.push('Name one of your five as your White Knight');
  }
  return out;
}

// Could this horse join the lineup? Not already in it (same entry or same
// horse) and its rider would not go over the limit.
function fits(lineup, e) {
  if (lineup.some((x) => x.entry_id === e.id || horseKey(x.horse_name) === horseKey(e.horse_name))) return false;
  const k = riderKey(e.rider_name);
  return lineup.filter((x) => x.entry_id && riderKey(x.rider_name) === k).length < MAX_PER_RIDER;
}

const slot = (e, extra) => ({ entry_id: e.id, horse_name: e.horse_name, rider_name: e.rider_name, ...extra });

// The final lineup at lock, against the active start list (`snapshot`, from
// eligible()). Step 1: a pick that is no longer starting is replaced at
// random from horses that fit, keeping White Knight status. Step 2: one Dark
// Horse drawn uniformly from the horses that still fit. No horse that fits =
// the slot stays empty (scores 0). Rider names come from the snapshot, so a
// changed rider counts as the new rider for the draws.
function resolveLineup(entry, snapshot, rnd = randomIndex) {
  const active = new Map(snapshot.map((e) => [e.id, e]));
  const lineup = [];
  const gaps = [];
  for (const id of entry.picks) {
    const e = active.get(id);
    const wk = id === entry.white_knight;
    if (e) lineup.push(slot(e, { white_knight: wk, replaced: null }));
    else gaps.push({ wk, entry_id: id, horse_name: entry.names?.[id] || null });
  }
  for (const g of gaps) {
    const pool = snapshot.filter((e) => fits(lineup, e));
    const replaced = { entry_id: g.entry_id, horse_name: g.horse_name };
    lineup.push(pool.length
      ? slot(pool[rnd(pool.length)], { white_knight: g.wk, replaced })
      : { entry_id: null, horse_name: null, rider_name: null, white_knight: g.wk, replaced });
  }
  const pool = snapshot.filter((e) => fits(lineup, e));
  const dark = pool.length ? slot(pool[rnd(pool.length)], { white_knight: false, dark_horse: true }) : null;
  return { picks: lineup, dark_horse: dark };
}

// Every horse in a final lineup, Dark Horse included.
const lineupHorses = (final) => [...(final?.picks || []), ...(final?.dark_horse ? [final.dark_horse] : [])];

// Class score from the final lineup and the official place per entry id
// (Map). Each horse comes back with its place and points for display.
function scoreLineup(final, places) {
  const horses = lineupHorses(final).map((h) => {
    const place = h.entry_id ? places.get(h.entry_id) ?? null : null;
    return { ...h, place, points: pointsFor(place, h.white_knight) };
  });
  return { points: horses.reduce((s, h) => s + h.points, 0), horses };
}

// How many distinct horses in the lineup finished `place` (tiebreakers).
function countPlace(final, places, place) {
  return new Set(lineupHorses(final).filter((h) => h.entry_id && places.get(h.entry_id) === place).map((h) => h.entry_id)).size;
}

// Daily leaderboard. classes: [{ id, status, places: Map|null }] (places only
// when scored). entries: [{ user_id, name, live_class_id, final }] (locked,
// submitted entries). A class not entered, cancelled or not yet scored counts 0.
// Ties: most first places, then most seconds, then a shared placing.
function leaderboard(classes, entries) {
  const byClass = new Map(classes.map((c) => [c.id, c]));
  const players = new Map();
  for (const en of entries) {
    const c = byClass.get(en.live_class_id);
    if (!c) continue;
    const p = players.get(en.user_id) || { user_id: en.user_id, name: en.name, total: 0, firsts: 0, seconds: 0, classes: {} };
    players.set(en.user_id, p);
    const counts = c.status === STATUS.scored;
    const scored = counts ? scoreLineup(en.final, c.places) : { points: 0, horses: lineupHorses(en.final).map((h) => ({ ...h, place: null, points: 0 })) };
    p.classes[c.id] = { points: scored.points, horses: scored.horses, counted: counts };
    p.total += scored.points;
    if (counts) {
      p.firsts += countPlace(en.final, c.places, 1);
      p.seconds += countPlace(en.final, c.places, 2);
    }
  }
  const key = (p) => [p.total, p.firsts, p.seconds];
  const same = (a, b) => key(a).every((v, i) => v === key(b)[i]);
  const rows = [...players.values()].sort((a, b) => b.total - a.total || b.firsts - a.firsts || b.seconds - a.seconds
    || String(a.name).localeCompare(String(b.name)));
  rows.forEach((p, i) => {
    p.rank = i > 0 && same(p, rows[i - 1]) ? rows[i - 1].rank : i + 1;
    p.shared = (i > 0 && same(p, rows[i - 1])) || (i < rows.length - 1 && same(p, rows[i + 1]));
  });
  return rows;
}

// The day is final once every featured class is scored or cancelled.
const dayFinal = (statuses) => statuses.length === CLASSES_PER_DAY
  && statuses.every((s) => s === STATUS.scored || s === STATUS.cancelled);

// First day of the NZ show season (August to July) that `day` falls in.
function seasonStart(day) {
  const y = Number(day.slice(0, 4));
  return Number(day.slice(5, 7)) >= 8 ? `${y}-08-01` : `${y - 1}-08-01`;
}

// Season leaderboard: every game day's board (leaderboard() rows) summed per
// player. Same ties as a day: most first places, then most seconds.
function seasonBoard(dayBoards) {
  const players = new Map();
  for (const board of dayBoards) {
    for (const r of board) {
      const p = players.get(r.user_id) || { user_id: r.user_id, name: r.name, total: 0, firsts: 0, seconds: 0, days: 0, day_wins: 0 };
      players.set(r.user_id, p);
      p.total += r.total;
      p.firsts += r.firsts;
      p.seconds += r.seconds;
      p.days += 1;
      if (r.rank === 1 && r.total > 0) p.day_wins += 1;
    }
  }
  const rows = [...players.values()].sort((a, b) => b.total - a.total || b.firsts - a.firsts || b.seconds - a.seconds
    || String(a.name).localeCompare(String(b.name)));
  const same = (a, b) => a.total === b.total && a.firsts === b.firsts && a.seconds === b.seconds;
  rows.forEach((p, i) => {
    p.rank = i > 0 && same(p, rows[i - 1]) ? rows[i - 1].rank : i + 1;
    p.shared = (i > 0 && same(p, rows[i - 1])) || (i < rows.length - 1 && same(p, rows[i + 1]));
  });
  return rows;
}

// Organiser selection body -> live class ids (at most six, no repeats).
function cleanSelection(body) {
  const list = body && Array.isArray(body.class_ids) ? body.class_ids.map(String) : null;
  if (!list) throw new PickSixError('class_ids must be a list');
  if (list.length > CLASSES_PER_DAY) throw new PickSixError(`Feature at most ${CLASSES_PER_DAY} classes per day`);
  if (list.some((id) => !UUID_RE.test(id))) throw new PickSixError('Unknown class');
  if (new Set(list).size !== list.length) throw new PickSixError('Each class can be featured once');
  return list;
}

// Public name on the leaderboard: first name and last initial ("Sam W.").
function displayName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Player';
  return parts.length === 1 ? parts[0].slice(0, 30) : `${parts[0].slice(0, 30)} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

// Horse form on PIX6 start lists (Charles 2026-12-16, "Midnight Star (24 @ 55%)"
// with a Gold, Silver and Bronze ring): classes started, clear rate, and the
// clear rate inside each of those divisions (null = no rounds there). Rounds
// count like the EQIndex horse page division summary: a jump-off or second
// round is a round of its own, and World Cup classes count as Gold.
const FORM_DIVISIONS = ['gold', 'silver', 'bronze'];
const hasValue = (v) => v !== null && v !== undefined && v !== '';
const isZero = (v) => hasValue(v) && Number(v) === 0;
const percent = (t) => (t.rounds ? Math.round((100 * t.clears) / t.rounds) : null);

function roundTally(r) {
  const second = hasValue(r.jumpoff_faults) || hasValue(r.round2_faults);
  const firstClear = !!r.clear_round;
  const secondClear = firstClear && (isZero(r.jumpoff_faults) || isZero(r.round2_faults));
  return { rounds: second ? 2 : 1, clears: (firstClear ? 1 : 0) + (secondClear ? 1 : 0) };
}

// results: one horse's class results { class_id, height_cm, is_world_cup,
// clear_round, jumpoff_faults, round2_faults }; divisions: scoring height bands.
function horseForm(results, divisions) {
  if (!results?.length) return null;
  const all = { rounds: 0, clears: 0 };
  const byDiv = Object.fromEntries(FORM_DIVISIONS.map((k) => [k, { rounds: 0, clears: 0 }]));
  for (const r of results) {
    const t = roundTally(r);
    const key = r.is_world_cup ? 'gold' : divisionFor(r.height_cm, false, { divisions });
    for (const sum of [all, byDiv[key]].filter(Boolean)) { sum.rounds += t.rounds; sum.clears += t.clears; }
  }
  return {
    classes: new Set(results.map((r) => r.class_id)).size,
    clear_pct: percent(all),
    divisions: Object.fromEntries(FORM_DIVISIONS.map((k) => [k, percent(byDiv[k])])),
  };
}

module.exports = {
  PICKS, CLASSES_PER_DAY, MAX_PER_RIDER, POINTS, STATUS, PickSixError,
  eligible, pointsFor, playerStatus, hasStarted, shouldLock, cleanEntry, checkLineup,
  resolveLineup, scoreLineup, leaderboard, seasonBoard, seasonStart, dayFinal, cleanSelection, displayName, horseKey, horseForm,
};
