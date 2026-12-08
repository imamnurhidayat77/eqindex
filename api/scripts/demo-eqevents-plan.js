// Pure plan for the EQEvents demo show (no database): the programme, the
// fictional riders and horses, start lists, scores and entry orders. Same
// input date = same plan, so a re-seed gives the same show.
// Used by scripts/demo-eqevents.js, tested in demo-eqevents.test.mjs.

// Marks every demo show in events (source MANUAL + this external id).
const DEMO_SHOW_ID = 'eqevents-demo';
const DEMO_EVENT_ID = 'takapoto-summer-show';
// Demo entry refs all start EN-DM, so they are easy to spot anywhere.
const REF_PREFIX = 'EN-DM';
const REF_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEMO_EMAIL_DOMAIN = 'example.com'; // reserved domain, never delivered
const ACTOR = 'Takapoto scorer';
const STABLING_CENTS = 15000;
const ALLOWED_SECONDS = 76;

const ARENA_1 = 'Trinity Hill Wines Sand Arena 1';
const ARENA_2 = 'Flicket Sand Arena 2';

// Programme copied from the Takapoto World Cup Final show on EQEvents
// (event 87bcf907). day: 0 = day before the demo day, 1 = demo day, 2 = day after.
// state on the demo: official (results), live (one class running), scheduled.
const PROGRAMME = [
  [1, 0, '08:30', ARENA_1, 'Open Horse 1.20m', 120, 'none', 3500, '238.2.1', [20000, 15000, 12000, 10000, 8000, 6000]],
  [2, 0, '10:00', ARENA_1, 'Open Horse 1.30m', 130, 'none', 3000, '238.2.1', [20000, 15000, 12000, 10000, 8000, 6000]],
  [3, 0, '11:30', ARENA_1, 'Open Horse 1.45m', 145, 'jump_off', 4500, '238.2.2', [25000, 20000, 15000, 10000, 8000]],
  [4, 0, '08:00', ARENA_2, 'Open Horse 1.00m', 100, 'none', 3000, '238.2.1', [10000, 8000, 6000, 4000, 4000, 4000]],
  [5, 0, '09:30', ARENA_2, 'Open Horse 1.10m', 110, 'none', 3500, '238.2.1', [15000, 10000, 8000, 6000, 5000, 4000]],
  [6, 0, '11:00', ARENA_2, 'Open Pony 1.15m', 115, 'none', 3500, '238.2.1', [10000, 8000, 6000, 4000, 4000, 4000], 'pony'],
  [7, 1, '08:30', ARENA_1, '5 year old horses 1.10m, Special 2 Phase', 110, 'two_phase', 3500, '274.2.5.1', [20000, 15000, 12000, 10000, 8000, 6000], 'yh5'],
  [8, 1, '10:00', ARENA_1, '6 year old horses 1.20m, Special 2 Phase', 120, 'two_phase', 3500, '274.2.5.1', [20000, 15000, 12000, 10000, 8000, 6000], 'yh6'],
  [9, 1, '11:30', ARENA_1, '7 year old horses 1.30m, Special 2 Phase', 130, 'two_phase', 3500, '274.2.5.1', [20000, 15000, 12000, 10000, 8000, 6000], 'yh7'],
  [10, 1, '13:00', ARENA_1, 'Open Horse 1.20m, Two Phase', 120, 'two_phase', 3500, '274.1.5.3', [20000, 15000, 12000, 10000, 8000, 6000]],
  [11, 1, '14:30', ARENA_1, 'Open Horse 1.35m', 135, 'none', 4500, '238.2.1', [25000, 20000, 15000, 10000, 8000, 8000]],
  [12, 1, '16:00', ARENA_1, 'Open Horse 1.45m', 145, 'none', 4500, '238.2.1', [25000, 20000, 15000, 10000, 8000]],
  [13, 1, '08:00', ARENA_2, 'Open Horse 1.00m', 100, 'none', 3000, '238.2.1', [15000, 10000, 8000, 6000, 5000, 4000]],
  [14, 1, '09:30', ARENA_2, 'Open Pony 1.20m', 120, 'jump_off', 2500, '238.2.2', [10000, 8000, 6000, 4000, 4000, 4000], 'pony'],
  [15, 1, '11:00', ARENA_2, 'Amateur Rider 1.10m', 110, 'jump_off', 3500, '238.2.2', [20000, 15000, 12000, 10000, 8000, 6000]],
  [16, 1, '12:30', ARENA_2, 'Open Horse 1.10m', 110, 'none', 3000, '238.2.1', [15000, 10000, 8000, 6000, 5000, 4000]],
  [17, 1, '14:00', ARENA_2, 'Open Horse 1.30m', 130, 'jump_off', 3500, '238.2.2', [20000, 15000, 12000, 10000, 8000, 6000]],
  [18, 1, '15:30', ARENA_2, 'Junior Rider 1.20m', 120, 'jump_off', 3500, '238.2.2', [20000, 15000, 12000, 10000, 8000, 6000]],
  [19, 2, '08:00', ARENA_1, 'Open Horse 1.05m Championship', 105, 'jump_off', 3500, '238.2.2', [20000, 15000, 12000, 10000, 8000, 6000]],
  [20, 2, '09:30', ARENA_1, 'Pro Am Rider 1.25m', 125, 'jump_off', 4000, '238.2.2', [20000, 15000, 12000, 10000, 8000, 6000]],
  [21, 2, '11:00', ARENA_1, 'Open Horse 1.35m Championship', 135, 'jump_off', 4000, '238.2.2', [35000, 25000, 15000, 12000, 10000, 8000]],
  [22, 2, '12:30', ARENA_1, 'Open Horse 1.45m Grand Prix', 145, 'jump_off', 15000, '238.2.2', [100000, 75000, 55000, 30000, 20000, 15000]],
  [23, 2, '14:00', ARENA_1, 'FEI Jumping World Cup Qualifier', 145, 'jump_off', 35000, null, []],
  [24, 2, '08:00', ARENA_2, 'Open Horse 1.15m Championship', 115, 'jump_off', 3500, '238.2.2', [20000, 15000, 12000, 10000, 8000, 6000]],
  [25, 2, '09:30', ARENA_2, 'Open Horse 1.25m Championship', 125, 'jump_off', 4000, '238.2.2', [30000, 20000, 15000, 10000, 8000, 6000]],
  [26, 2, '11:00', ARENA_2, 'Open Pony Grand Prix 1.15-1.20m', 120, 'jump_off', 3500, '261.5.1.2', [20000, 15000, 12000, 10000, 8000, 6000], 'pony'],
  [27, 2, '12:30', ARENA_2, 'Young Rider 1.35m', 135, 'jump_off', 4000, '238.2.2', [20000, 15000, 12000, 10000, 8000, 6000]],
].map(([class_no, day, starts_at, ring, name, height_cm, format, entry_fee_cents, article, prize_cents, pool = 'horse']) =>
  ({ class_no, day, starts_at, ring, name, height_cm, format, entry_fee_cents, article, prize_cents, pool }));

// Demo-day picture: one class live in Arena 1 (Arena 2 between classes),
// the morning done, the afternoon and the last day still to come.
const LIVE_CLASS_NO = 10;
const DEMO_DAY_OFFICIAL = new Set([7, 8, 9, 13, 14, 15, 16]);
const LIVE_SCORED = 7;
const MIN_GAP_MIN = 15; // more than the 10 minutes the console warns about, room for a scratch
const MAX_PER_DAY = 3; // classes one horse jumps in a day // riders already done in the live class
const DELAYED = { 11: 10 }; // class_no -> minutes behind

function classState(c) {
  if (c.day === 0 || DEMO_DAY_OFFICIAL.has(c.class_no)) return 'official';
  if (c.class_no === LIVE_CLASS_NO) return 'live';
  return 'scheduled';
}

// Fictional people and horses. The seed warns if any name already exists in
// EQIndex, so a demo row can never be mistaken for a real one.
const RIDERS = [
  'Aria Whitcombe', 'Ben Harland', 'Chloe Paterson-Reid', 'Daniel Okoro', 'Ella Fairbairn', 'Finn McAllister',
  'Georgia Tane', 'Hamish Strachan', 'Isla Penrose', 'Jack Winterbourne', 'Kate Mahony', 'Liam Te Rangi',
  'Maddie Ashworth', 'Nate Kingsford', 'Olivia Brennan-Hale', 'Paige Lockwood', 'Quinn Archer', 'Rosie Thornbury',
  'Sam Delacey', 'Tessa Rainford', 'Will Ngata', 'Zoe Carrington', 'Alex Morven', 'Brooke Halswell',
  'Cameron Ferriday', 'Dana Whitfield', 'Ethan Rawlinson', 'Frankie Oduya', 'Harriet Kemble', 'Josh Pemberton',
  'Lena Marchetti', 'Matt Rotherham',
];
const PONY_RIDERS = ['Mia Kerridge', 'Lucy Tamati', 'Ruby Calloway', 'Ollie Penhaligon', 'Sophie Wrenfield', 'Charlie Daventry', 'Ava Moncrieff', 'Hannah Kurae'];
const HORSES = [
  'Kowhai Bay', 'Silver Totara', 'Matariki Dream', 'Copper Ridge', 'Southern Lark', 'Tui Song', 'Ironsand Blue',
  'Kahu Rise', 'Bellbird Lane', 'Moonlit Harbour', 'Ruapehu Gold', 'Driftwood Star', 'Kauri Legend', 'Whitebait Willy',
  'Pohutukawa Pearl', 'Glacier Mint', 'Harbour Lights Z', 'Stormy Kaimai', 'Clover Heights', 'Rimu Royale',
  'Takitimu Spirit', 'Saltmarsh Sunday', 'Ember Valley', 'Northern Quill', 'Fernleaf Fable', 'Riverstone Rio',
  'Blue Kereru', 'Midnight Manuka', 'Golden Tussock', 'Highland Hoku', 'Cobalt Coast', 'Wild Flax',
  'Kaiteriteri Kiss', 'Mangrove Mist', 'Shingle Creek', 'Taupata Thunder', 'Velvet Kahikatea', 'Wairere Wish',
  'Arrowtown Ace', 'Breakwater Bay', 'Canterbury Comet', 'Dunstan Dancer', 'Estuary Echo', 'Foxglove Fern',
  'Gannet Point', 'Hokitika Hero', 'Inlet Image', 'Juniper Jazz',
  'Kapiti Knight', 'Lakeside Legend', 'Marlborough Mist', 'Nelson Noble', 'Otago Outlaw', 'Piha Prince', 'Queenstown Quest', 'Rangitoto Ruby',
];
const YOUNG_HORSES = {
  yh5: ['Kaimai Junior', 'Little Totara', 'Sunrise Kiwa', 'Breeze Of Hope', 'Rata Bloom', 'Tiny Tornado', 'Sandspit Sonny'],
  yh6: ['Harbour Echo', 'Silverfern Sky', 'Pukeko Prince', 'Starlit Kowhai', 'Bay Of Rain', 'Opal Bridge', 'Kereru Kid'],
  yh7: ['Tasman Tide', 'Kingfisher Lane', 'Copperhead Z', 'Whanau Pride', 'Saffron Hill', 'Raupo Rascal', 'Totara Tango'],
};
const PONIES = ['Pip Squeak', 'Buttons Galore', 'Tinkerbell Too', 'Marmite Magic', 'Hokey Pokey', 'Pebble Beach', 'Sir Jellybean', 'Kiwi Fruitcake'];

// Small seeded PRNG (mulberry32) so a date always gives the same show.
function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  const pick = (list) => list[Math.floor(next() * list.length)];
  const shuffle = (list) => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
    return out;
  };
  return { next, int, pick, shuffle };
}

const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const toMinutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const hhmm = (mins) => `${String(Math.floor(mins / 60) % 24).padStart(2, '0')}:${String(Math.round(mins) % 60).padStart(2, '0')}`;
// NZ wall-clock time on a day, as "YYYY-MM-DD HH:MM" (the seed converts with AT TIME ZONE).
const local = (day, mins) => `${addDays(day, Math.floor(mins / 1440))} ${hhmm(((mins % 1440) + 1440) % 1440)}`;
const emailOf = (name) => `${name.toLowerCase().replace(/[^a-z]+/g, '.').replace(/^\.|\.$/g, '')}@${DEMO_EMAIL_DOMAIN}`;

// Rider + horse pairs. level = highest class height the pair jumps.
function combos(r) {
  const out = [];
  // The top end needs a field for the Grand Prix and the World Cup class.
  const levels = [145, 145, 135, 135, 130, 125, 120, 115, 110, 105, 100, 120];
  HORSES.forEach((horse, i) => {
    out.push({ rider: RIDERS[i % RIDERS.length], horse, pool: 'horse', level: levels[i % levels.length] });
  });
  for (const [pool, horses] of Object.entries(YOUNG_HORSES)) {
    horses.forEach((horse) => out.push({ rider: r.pick(RIDERS), horse, pool, level: 145 }));
  }
  PONIES.forEach((horse, i) => out.push({ rider: PONY_RIDERS[i], horse, pool: 'pony', level: 120 }));
  return out;
}

const eligible = (cls, c) => cls.pool === c.pool && (cls.pool !== 'horse' || (cls.height_cm <= c.level && cls.height_cm >= c.level - 25));

// r1 result: mostly clears and 4 faults, now and then a rail too many,
// a time fault, an elimination or a retirement.
function firstRound(r) {
  const x = r.next();
  const time = Number((62 + r.next() * 14).toFixed(2));
  if (x < 0.03) return { status: 'eliminated', faults: null, time_faults: 0, time_seconds: null };
  if (x < 0.05) return { status: 'retired', faults: null, time_faults: 0, time_seconds: null };
  if (x < 0.47) return { status: 'finished', faults: 0, time_faults: 0, time_seconds: time };
  if (x < 0.50) return { status: 'finished', faults: 0, time_faults: 1, time_seconds: ALLOWED_SECONDS + 1 + Number((r.next() * 3).toFixed(2)) };
  if (x < 0.80) return { status: 'finished', faults: 4, time_faults: 0, time_seconds: time };
  if (x < 0.95) return { status: 'finished', faults: 8, time_faults: 0, time_seconds: time };
  return { status: 'finished', faults: 12, time_faults: 0, time_seconds: time };
}

function secondRound(r) {
  const x = r.next();
  const time = Number((33 + r.next() * 13).toFixed(2));
  if (x < 0.05) return { status: 'retired', faults: null, time_faults: 0, time_seconds: null };
  if (x < 0.60) return { status: 'finished', faults: 0, time_faults: 0, time_seconds: time };
  if (x < 0.90) return { status: 'finished', faults: 4, time_faults: 0, time_seconds: time };
  return { status: 'finished', faults: 8, time_faults: 0, time_seconds: time };
}

const clear = (s) => s.status === 'finished' && s.faults === 0 && s.time_faults === 0;

// demoDay = the presentation day (YYYY-MM-DD, NZ). The show runs from the
// day before to the day after.
// Minutes to move every demo-day class so the live class looks like it started
// a few minutes before now: the riders already scored plus one. nowMinutes is
// the NZ clock (minutes after midnight). Kept inside the day: the first class
// cannot start before 00:00 and the last must start by 23:00.
function anchorShift(nowMinutes) {
  const live = PROGRAMME.find((c) => c.class_no === LIVE_CLASS_NO);
  const interval = live.height_cm >= 135 ? 150 : 120;
  const wanted = nowMinutes - Math.ceil(LIVE_SCORED * interval / 60 + 1) - toMinutes(live.starts_at);
  const day = PROGRAMME.filter((c) => c.day === 1).map((c) => toMinutes(c.starts_at));
  const shift = Math.max(-Math.min(...day), Math.min(23 * 60 - Math.max(...day), wanted));
  return { shift, clamped: shift !== wanted };
}

// Pool of a class from its name (who may enter it).
function poolOf(name) {
  if (/pony/i.test(name)) return 'pony';
  const age = /\b([567]) ?year ?old\b/i.exec(name);
  return age ? `yh${age[1]}` : 'horse';
}

// demoDay: the day the show is "running" (day 1 of 0..2).
// opts.programme: classes to fill ({ class_no, day, starts_at, ring, name,
//   height_cm, format, entry_fee_cents, interval_seconds? }), default PROGRAMME.
// opts.startAfter: { class_no: last start_order already in the class }.
// opts.ordersBefore: YYYY-MM-DD, entries were made before this day (default demoDay).
// opts.stablingCents: price of the required stabling extra (0 = none).
// opts.shiftMinutes: move the demo-day classes (from anchorShift).
// opts.allScheduled: a show still to come (entries and start lists, no scores).
function buildPlan(demoDay, opts = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(demoDay)) || Number.isNaN(Date.parse(`${demoDay}T00:00:00Z`))) {
    throw new Error('demo day must be YYYY-MM-DD');
  }
  const r = rng(Number(demoDay.replace(/-/g, '')) + (opts.allScheduled ? 1 : 0));
  const firstDay = addDays(demoDay, -1);
  const pairs = combos(r);
  const perDay = new Map(); // `${pairIndex}|${day}` -> classes that day
  const busy = new Map(); // `${rider or horse}|${day}` -> start times (minutes) already given

  const shift = Math.round(opts.shiftMinutes || 0);
  // Demo-day classes move together by `shift` minutes (see anchorShift).
  const programme = (opts.programme || PROGRAMME).map((p) => ({
    ...p, pool: p.pool || poolOf(p.name),
    starts_at: p.day === 1 && shift && p.starts_at ? hhmm(toMinutes(p.starts_at) + shift) : p.starts_at,
  }));
  const startAfter = opts.startAfter || {};
  const ordersBefore = opts.ordersBefore && opts.ordersBefore < demoDay ? opts.ordersBefore : demoDay;
  const stabling = opts.stablingCents ?? STABLING_CENTS;
  const classes = programme.map((p) => {
    const date = addDays(firstDay, p.day);
    const state = opts.allScheduled ? 'scheduled' : classState(p);
    const interval = p.interval_seconds || (p.height_cm >= 135 ? 150 : p.pool === 'pony' ? 105 : 120);
    const offset = startAfter[p.class_no] || 0;
    const want = p.pool === 'horse' ? r.int(10, 15) : r.int(6, 7);
    const picked = [];
    const firstSlot = toMinutes(p.starts_at || '08:00') + offset * (interval / 60);
    for (const i of r.shuffle(pairs.map((_, k) => k))) {
      if (picked.length >= want) break;
      const key = `${i}|${p.day}`;
      if (!eligible(p, pairs[i]) || (perDay.get(key) || 0) >= MAX_PER_DAY) continue;
      // One rider rides one horse per class unless the field is short.
      if (picked.some((k) => pairs[k].rider === pairs[i].rider)) continue;
      // Nobody (rider or horse) starts twice within MIN_GAP_MIN on one day.
      const at = firstSlot + picked.length * (interval / 60);
      const marks = [`${pairs[i].rider}|${p.day}`, `${pairs[i].horse}|${p.day}`];
      if (marks.some((m) => (busy.get(m) || []).some((t) => Math.abs(t - at) < MIN_GAP_MIN))) continue;
      picked.push(i);
      perDay.set(key, (perDay.get(key) || 0) + 1);
      for (const m of marks) busy.set(m, [...(busy.get(m) || []), at]);
    }
    const scratchOne = picked.length > 6 && r.next() < 0.5;
    const entries = picked.map((pair, k) => ({ pair, start_order: offset + k + 1, scratched: scratchOne && k === picked.length - 3 }));

    // Scores: every starter of an official class, the first LIVE_SCORED of the live one.
    const start = toMinutes(p.starts_at || '08:00') + (DELAYED[p.class_no] || 0) + offset * (interval / 60);
    let slot = 0, scoredLive = 0, current = null;
    for (const e of entries) {
      if (e.scratched) continue;
      const at = start + slot * (interval / 60);
      slot += 1;
      const ride = state === 'official' || (state === 'live' && scoredLive < LIVE_SCORED);
      if (state === 'live' && !ride && current === null) current = e.start_order;
      if (!ride) continue;
      if (state === 'live') scoredLive += 1;
      e.r1 = { ...firstRound(r), at: at + 1.5 };
      // Jump-off riders come back after the round; Phase II follows straight on.
      if (p.format !== 'none' && clear(e.r1)) {
        const later = p.format === 'jump_off' ? start + entries.length * (interval / 60) + slot : at + 2.5;
        e.r2 = { ...secondRound(r), at: later };
      }
    }
    const ends = start + (slot + 4) * (interval / 60) + 10;
    return {
      ...p, class_date: date, state, interval_seconds: interval, delay_minutes: DELAYED[p.class_no] || 0,
      entries, current_start_order: current, signed_off_local: state === 'official' ? local(date, ends) : null,
    };
  });

  // One paid entry order per pair for all its classes (stabling on each).
  const refs = new Set();
  const makeRef = () => {
    let ref;
    do ref = REF_PREFIX + Array.from({ length: 4 }, () => r.pick([...REF_CHARS])).join('');
    while (refs.has(ref));
    refs.add(ref);
    return ref;
  };
  const orders = [];
  pairs.forEach((pair, i) => {
    const mine = classes.filter((c) => c.entries.some((e) => e.pair === i));
    if (!mine.length) return;
    const x = r.next();
    const method = x < 0.6 ? 'stripe' : x < 0.9 ? 'bank' : 'cash';
    const createdMins = -r.int(5, 25) * 1440 + r.int(8 * 60, 21 * 60);
    const paidMins = createdMins + (method === 'bank' ? r.int(1, 2) * 1440 : method === 'cash' ? 0 : r.int(2, 9));
    orders.push({
      ref: makeRef(), pair: i, rider_name: pair.rider, horse_name: pair.horse, email: emailOf(pair.rider),
      status: 'paid', source: method === 'cash' ? 'office' : 'online', payment_method: method,
      created_local: local(ordersBefore, createdMins), paid_local: local(ordersBefore, paidMins),
      classes: mine.map((c) => c.class_no),
      total_cents: mine.reduce((s, c) => s + c.entry_fee_cents, 0) + stabling,
    });
  });
  // A few late entries for the last day still waiting on a bank transfer:
  // not in any start list yet (a place is held), so the console has unpaid entries to show.
  const lastDayFor = (pair) => classes.filter((c) => c.day === 2 && eligible(c, pair) && c.state === 'scheduled').slice(0, 2);
  const late = [
    { rider: 'Grace Elmsworth', horse: 'Puriri Prince', pool: 'horse', level: 125 },
    { rider: 'Tom Havelock', horse: 'Lady Kawau', pool: 'horse', level: 135 },
    { rider: 'Ivy Brannigan', horse: 'Mohua Magic', pool: 'horse', level: 115 },
  ];
  for (const pair of late) {
    const mine = lastDayFor(pair);
    orders.push({
      ref: makeRef(), pair: null, rider_name: pair.rider, horse_name: pair.horse, email: emailOf(pair.rider),
      status: 'pending', source: 'online', payment_method: 'bank', pending_hours_ago: r.int(4, 20),
      classes: mine.map((c) => c.class_no), total_cents: mine.reduce((s, c) => s + c.entry_fee_cents, 0) + stabling,
    });
  }
  const byPair = new Map(orders.filter((o) => o.pair !== null).map((o) => [o.pair, o.ref]));
  for (const c of classes) for (const e of c.entries) e.order_ref = byPair.get(e.pair);

  return {
    demoDay, firstDay, lastDay: addDays(demoDay, 1), pairs, classes, orders,
    entryWindow: { opens_local: `${addDays(demoDay, -35)} 09:00`, closes_local: `${addDays(demoDay, -4)} 17:00` },
  };
}

// ---- Sponsors and volunteers (migration 152) ----
// Contacts and sign-ups use @example.com: that is also how cleanup finds them
// in the real World Cup Final, jobs by title plus reward text, prices end in 500.
// Nothing here says "demo" in a column people can see.
const SPONSORS = [
  { name: 'Southern Cross Saddlery', tier: 'naming', link_url: 'https://example.com/saddlery', deal_text: '15% off all rugs and saddle pads for riders at this show.', contact: 'Hannah Pryce, hannah@example.com' },
  { name: 'Ridgeline Equine Vets', tier: 'major', link_url: 'https://example.com/vets', deal_text: 'Free health check for every horse stabled at the show.', contact: 'Dr Sam Ellery, 021 555 0142, sam@example.com' },
  { name: 'Tui Valley Feeds', tier: 'supporter', link_url: 'https://example.com/feeds', deal_text: 'Buy 5 bags, get the 6th free. Show the entry confirmation at the stand.', contact: 'Rob Matheson, rob@example.com' },
  { name: 'Harbour Farm Supplies', tier: 'supporter', link_url: 'https://example.com/farm', deal_text: null, contact: 'orders@example.com' },
];
// Class names that get a sponsor price: the first match of each, no sponsor yet.
const SPONSOR_ASKS = [['Open Horse 1.20m', 24500], ['Open Horse 1.35m Championship', 39500], ['Open Horse 1.45m Grand Prix', 149500]];
const JOBS = [
  { title: 'Parking attendant', day: 0, starts: '07:00', ends: '10:00', needed: 2, reward: 'Free entry to the riders BBQ', signups: ['Jess Whitaker', 'Leo Brandt'] },
  { title: 'Gate steward', day: 0, starts: '08:00', ends: '12:00', needed: 4, reward: 'Lunch and a show cap', signups: ['Tamsin Rowe', 'Callum Fitch'] },
  { title: 'Ring crew', day: 1, starts: '08:00', ends: '15:00', needed: 6, reward: '$40 fuel voucher', signups: ['Ngaire Pohatu', 'Dylan Crowe', 'Mel Ashby', 'Owen Tait'] },
  { title: 'Riders BBQ helper', day: 1, starts: '17:00', ends: '20:00', needed: 3, reward: 'BBQ dinner and a drink', signups: [] },
];
const ENQUIRIES = [
  { business: 'Kauri Coast Motors', name: 'Dean Harlow', offer_cents: 20000, class_name: 'Open Horse 1.20m', message: 'We would like to put our name on a class. Can you send details?', status: 'new' },
  { business: 'Pearl Bay Accountants', name: 'Priya Nair', offer_cents: null, class_name: null, message: 'Interested in sponsoring the whole show next season.', status: 'contacted' },
];
const slug = (t) => t.toLowerCase().replace(/[^a-z]+/g, '.').replace(/^\.|\.$/g, '');
const jobsFor = (firstDay) => JOBS.map((j) => ({
  ...j, job_date: addDays(firstDay, j.day),
  signups: j.signups.map((name) => ({ name, email: `${slug(name)}@${DEMO_EMAIL_DOMAIN}` })),
}));

module.exports = {
  SPONSORS, SPONSOR_ASKS, ENQUIRIES, JOBS, jobsFor,
  buildPlan, anchorShift, eligible, clear, poolOf, classState, PROGRAMME, LIVE_CLASS_NO, DEMO_SHOW_ID, DEMO_EVENT_ID, REF_PREFIX, ACTOR,
  STABLING_CENTS, ARENA_1, ARENA_2, local, addDays, hhmm, toMinutes,
};
