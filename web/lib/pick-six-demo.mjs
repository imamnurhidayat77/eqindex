// PIX6 demo game day (Imam 2026-12-11): a practice day anyone can play at any
// time, without logging in. Six classes from the Takapoto show programme with
// the fictional demo riders and horses (no real horse gets a made-up result).
// Everything runs in this browser and lives in localStorage only: nothing is
// sent to the API, so it never mixes with real games. "Reset demo" (reset())
// is the whole cleanup.
//
// Submitting a class runs it straight away: the Dark Horse is drawn, the
// class gets a random result and five sample players are scored next to you.
// Same scoring as the real game (api/src/lib/pickSix.js): 10/8/6/4/2/1 for
// 1st to 6th, White Knight double, ties on most winners then most seconds.
import { PICKS, MAX_PER_RIDER, blockedReason } from './pick-six.mjs';

export const DEMO_STORE_KEY = 'pix6-demo-v1';
export const DEMO_EVENT = { id: 'demo', name: 'Takapoto Summer Show (demo)', venue: 'Takapoto Estate' };
const POINTS = [10, 8, 6, 4, 2, 1];
const WHITE_KNIGHT_FACTOR = 2;
const STARTERS_PER_CLASS = 10;
const SAMPLE_PLAYERS = ['Alex T.', 'Brooke H.', 'Cam F.', 'Dana W.', 'Ethan R.'];

// Day three of the Takapoto programme (demo show, api/scripts/demo-eqevents-plan.js).
const CLASSES = [
  ['19', 'Open Horse 1.05m Championship', '08:00', 'Arena 1', 105],
  ['24', 'Open Horse 1.15m Championship', '08:00', 'Arena 2', 115],
  ['20', 'Pro Am Rider 1.25m', '09:30', 'Arena 1', 125],
  ['25', 'Open Horse 1.25m Championship', '09:30', 'Arena 2', 125],
  ['21', 'Open Horse 1.35m Championship', '11:00', 'Arena 1', 135],
  ['22', 'Open Horse 1.45m Grand Prix', '12:30', 'Arena 1', 145],
];
const RIDERS = [
  'Aria Whitcombe', 'Ben Harland', 'Chloe Paterson-Reid', 'Daniel Okoro', 'Ella Fairbairn', 'Finn McAllister',
  'Georgia Tane', 'Hamish Strachan', 'Isla Penrose', 'Jack Winterbourne', 'Kate Mahony', 'Liam Te Rangi',
];
const HORSES = [
  'Kowhai Bay', 'Silver Totara', 'Matariki Dream', 'Copper Ridge', 'Southern Lark', 'Tui Song', 'Ironsand Blue',
  'Kahu Rise', 'Bellbird Lane', 'Moonlit Harbour', 'Ruapehu Gold', 'Driftwood Star', 'Kauri Legend', 'Whitebait Willy',
  'Pohutukawa Pearl', 'Glacier Mint', 'Harbour Lights Z', 'Stormy Kaimai', 'Clover Heights', 'Rimu Royale',
  'Takitimu Spirit', 'Saltmarsh Sunday', 'Ember Valley', 'Northern Quill', 'Fernleaf Fable', 'Riverstone Rio',
];

// Ten starters per class; some riders have two horses, so the two-per-rider rule shows up.
export const DEMO_CLASSES = CLASSES.map(([no, name, startsAt, ring, height], ci) => ({
  id: `demo-${no}`, class_no: no, name, starts_at: startsAt, ring, height_cm: height, sponsor_name: null,
  starters: Array.from({ length: STARTERS_PER_CLASS }, (_, j) => ({
    id: `demo-${no}-${j + 1}`,
    start_order: j + 1,
    horse_name: HORSES[(ci * 4 + j) % HORSES.length],
    rider_name: RIDERS[(ci * 2 + Math.floor(j * 0.7)) % RIDERS.length],
    scratched: false,
  })),
}));

const pointsFor = (place, wk) => (place >= 1 && place <= POINTS.length ? POINTS[place - 1] : 0) * (wk ? WHITE_KNIGHT_FACTOR : 1);
const randomIndex = (n) => Math.floor(Math.random() * n);
const shuffle = (list, rnd) => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = rnd(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
};
const riderKey = (name) => String(name || '').trim().toLowerCase();
// Starters that could still join a full lineup as its Dark Horse: not in it,
// and their rider not over the two-horse limit (same rule as the real draw).
function fitting(ids, starters) {
  const byId = new Map(starters.map((s) => [s.id, s]));
  const riders = ids.map((id) => riderKey(byId.get(id)?.rider_name));
  return starters.filter((s) => !ids.includes(s.id) && riders.filter((r) => r === riderKey(s.rider_name)).length < MAX_PER_RIDER);
}

function lineupFor(ids, whiteKnight, starters, rnd) {
  const pool = fitting(ids, starters);
  const dark = pool.length ? pool[rnd(pool.length)] : null;
  return { picks: ids, white_knight: whiteKnight, dark_horse: dark ? dark.id : null };
}

// A random valid lineup for a sample player.
function sampleLineup(starters, rnd) {
  let ids = [];
  for (const s of shuffle(starters, rnd)) if (ids.length < PICKS && !blockedReason(s, ids, starters)) ids = [...ids, s.id];
  return lineupFor(ids, ids[rnd(ids.length)], starters, rnd);
}

// Run one class: draw the Dark Horse, a finishing order and the sample players' lineups.
export function runClass(state, classId, rnd = randomIndex) {
  const c = DEMO_CLASSES.find((x) => x.id === classId);
  const mine = state.classes?.[classId];
  if (!c || !mine || mine.result) return state;
  const order = shuffle(c.starters.map((s) => s.id), rnd);
  const result = {
    places: Object.fromEntries(order.map((id, i) => [id, i + 1])),
    mine: lineupFor(mine.picks, mine.white_knight, c.starters, rnd),
    samples: SAMPLE_PLAYERS.map(() => sampleLineup(c.starters, rnd)),
  };
  return { ...state, classes: { ...state.classes, [classId]: { ...mine, result } } };
}

// Lineup with places and points, in the shape the day page shows.
function scored(lineup, starters, places) {
  const byId = new Map(starters.map((s) => [s.id, s]));
  const horse = (id, extra) => {
    const s = byId.get(id);
    const place = places[id] ?? null;
    return { entry_id: id, horse_name: s.horse_name, rider_name: s.rider_name, place, points: pointsFor(place, extra.white_knight), ...extra };
  };
  const horses = [
    ...lineup.picks.map((id) => horse(id, { white_knight: id === lineup.white_knight, replaced: null })),
    ...(lineup.dark_horse ? [horse(lineup.dark_horse, { white_knight: false, dark_horse: true })] : []),
  ];
  const count = (p) => horses.filter((h) => h.place === p).length;
  return { points: horses.reduce((n, h) => n + h.points, 0), horses, counted: true, firsts: count(1), seconds: count(2) };
}

function rankRows(rows) {
  const same = (a, b) => a.total === b.total && a.firsts === b.firsts && a.seconds === b.seconds;
  rows.sort((a, b) => b.total - a.total || b.firsts - a.firsts || b.seconds - a.seconds || (b.me - a.me));
  rows.forEach((r, i) => {
    r.rank = i > 0 && same(r, rows[i - 1]) ? rows[i - 1].rank : i + 1;
    r.shared = (i > 0 && same(r, rows[i - 1])) || (i < rows.length - 1 && same(r, rows[i + 1]));
  });
  return rows;
}

// The demo day in the same shape as GET /pick-six/days/:eventId/:date.
export function demoView(state, date) {
  const players = [{ name: 'Demo player', me: true }, ...SAMPLE_PLAYERS.map((name) => ({ name: `${name} (sample)`, me: false }))]
    .map((p) => ({ ...p, total: 0, firsts: 0, seconds: 0, classes: {} }));
  const classes = DEMO_CLASSES.map((c) => {
    const m = state.classes?.[c.id];
    const r = m?.result;
    if (r) {
      [r.mine, ...r.samples].forEach((lineup, i) => {
        const s = scored(lineup, c.starters, r.places);
        const p = players[i];
        p.classes[c.id] = s;
        p.total += s.points; p.firsts += s.firsts; p.seconds += s.seconds;
      });
    }
    return {
      ...c,
      status: r ? 'scored' : 'open',
      mine: m ? { picks: m.picks, white_knight: m.white_knight, submitted: !!r, final: r ? players[0].classes[c.id] : null } : null,
    };
  });
  const played = classes.some((c) => c.status === 'scored');
  return {
    demo: true,
    event: DEMO_EVENT,
    date,
    final: classes.every((c) => c.status === 'scored'),
    classes,
    leaderboard: played ? rankRows(players) : [],
    signed_in: true,
  };
}

// Save a draft, or submit (which runs the class).
export function saveEntry(state, classId, { picks, white_knight: wk, submit }, rnd = randomIndex) {
  const next = { ...state, classes: { ...state.classes, [classId]: { picks: [...picks], white_knight: wk || null } } };
  return submit ? runClass(next, classId, rnd) : next;
}

export const emptyDemo = () => ({ classes: {} });
