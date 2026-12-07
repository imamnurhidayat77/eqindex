'use strict';
// Show office rules (pure, no DB), the Equipe-style tools around a show:
//   riderClashes  riders with two starts too close together on one day
//   realPace      seconds per rider measured from the scores already saved
//   ringPlan      projected start and end of every class in one ring and day
//   prizeSplit    prize money per entry from placings (ties share)
//   gstIncluded   GST inside a GST-inclusive NZ price (15%)
//   cleanPrizes   input check for a class prize list
const L = require('./liveScoring');

const DEFAULT_GAP_MIN = 10;
const DEFAULT_CHANGEOVER_MIN = 10;
const MAX_PRIZE_PLACES = 20;
const MAX_PRIZE_CENTS = 10_000_000; // NZ$100,000 per place
const GST_RATE = 0.15;

class OfficeInputError extends Error { constructor(m) { super(m); this.status = 400; } }

// classes: { id, name, ring, class_date, starts_at, delay_minutes, interval_seconds, status }
// entries: { id, live_class_id, rider_name, horse_name, start_order, scratched }
// Signed-off classes are history and are skipped.
function riderClashes(classes, entries, gapMin = DEFAULT_GAP_MIN) {
  const byClass = new Map();
  for (const e of entries) {
    if (!byClass.has(e.live_class_id)) byClass.set(e.live_class_id, []);
    byClass.get(e.live_class_id).push(e);
  }
  const starts = new Map(); // date|rider -> [{...}]
  for (const c of classes) {
    if (c.status === 'official' || !c.starts_at) continue;
    const list = byClass.get(c.id) || [];
    const times = L.estimatedTimes(c, list);
    for (const e of list) {
      const t = times[e.id];
      if (!t) continue;
      const k = `${c.class_date}|${L.riderKey(e.rider_name)}`;
      if (!starts.has(k)) starts.set(k, []);
      starts.get(k).push({ entry_id: e.id, class_id: c.id, class_name: c.name, ring: c.ring || null, time: t, minutes: L.toMinutes(t), horse_name: e.horse_name, rider_name: e.rider_name, date: c.class_date });
    }
  }
  const out = [];
  for (const list of starts.values()) {
    list.sort((a, b) => a.minutes - b.minutes);
    for (let i = 1; i < list.length; i += 1) {
      const a = list[i - 1], b = list[i];
      if (a.class_id === b.class_id) continue; // spacing inside one class is the draw's job
      const gap = b.minutes - a.minutes;
      if (gap < gapMin) {
        const strip = ({ minutes, ...rest }) => rest;
        out.push({ rider_name: a.rider_name, date: a.date, gap_minutes: gap, first: strip(a), second: strip(b) });
      }
    }
  }
  return out.sort((x, y) => (x.date + x.first.time).localeCompare(y.date + y.first.time));
}

// Median seconds between riders, from the first round-1 score of each rider.
// Gaps over 10 minutes are breaks (course walk, arena work) and are left out.
function realPace(stamps, minSamples = 3) {
  const t = stamps.map((s) => new Date(s).getTime()).filter(Number.isFinite).sort((a, b) => a - b);
  const gaps = [];
  for (let i = 1; i < t.length; i += 1) {
    const g = (t[i] - t[i - 1]) / 1000;
    if (g > 0 && g <= 600) gaps.push(g);
  }
  if (gaps.length < minSamples) return null;
  gaps.sort((a, b) => a - b);
  const mid = Math.floor(gaps.length / 2);
  return Math.round(gaps.length % 2 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2);
}

// One ring, one day, in running order. Each class:
//   { id, starts_at, delay_minutes, interval_seconds, pace_seconds, starters, done, status }
// A class cannot start before the one before it ends plus a changeover.
// nowMinutes places a running class: its end = now + riders left x pace.
function ringPlan(classes, { nowMinutes = null, changeover = DEFAULT_CHANGEOVER_MIN } = {}) {
  let prevEnd = null;
  return classes.map((c) => {
    const planned = L.toMinutes(c.starts_at);
    const pace = (Number(c.pace_seconds) || Number(c.interval_seconds) || 90) / 60;
    const starters = Number(c.starters) || 0;
    const done = Math.min(Number(c.done) || 0, starters);
    if (planned === null) return { id: c.id, projected_start: null, projected_end: null, late_by: 0, suggested_delay: Number(c.delay_minutes) || 0 };
    const own = planned + (Number(c.delay_minutes) || 0);
    let start, end;
    if (c.status === 'official') {
      start = own; end = own + starters * pace;
      if (nowMinutes !== null && end > nowMinutes) end = nowMinutes;
    } else if (c.status === 'live' && nowMinutes !== null) {
      start = own; end = Math.max(nowMinutes, own) + (starters - done) * pace;
    } else {
      start = prevEnd === null ? own : Math.max(own, prevEnd + changeover);
      if (nowMinutes !== null && start < nowMinutes && c.status === 'scheduled' && prevEnd !== null) start = Math.max(start, nowMinutes);
      end = start + starters * pace;
    }
    // An empty class takes no ring time, so it does not push the next one.
    if (starters > 0 || c.status !== 'scheduled') prevEnd = end;
    const lateBy = Math.round(start - own);
    return {
      id: c.id,
      projected_start: fromMin(start),
      projected_end: fromMin(end),
      late_by: c.status === 'scheduled' && starters > 0 ? lateBy : 0,
      suggested_delay: c.status === 'scheduled' ? Math.round(start - planned) : Number(c.delay_minutes) || 0,
    };
  });
}
const fromMin = (m) => {
  const x = ((Math.round(m) % 1440) + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
};

// placings: [{ entry_id, place }] (place null = not placed; HC rows carry no place).
// prizes: cents per place, prizes[0] = 1st. Tied riders share the money of
// the places they cover, evenly (cents rounded down, the rest to the first).
function prizeSplit(placings, prizes) {
  const list = (prizes || []).map((p) => Number(p) || 0);
  const byPlace = new Map();
  for (const r of placings) {
    if (!r.place) continue;
    if (!byPlace.has(r.place)) byPlace.set(r.place, []);
    byPlace.get(r.place).push(r.entry_id);
  }
  const out = {};
  for (const [place, ids] of [...byPlace].sort((a, b) => a[0] - b[0])) {
    const pot = list.slice(place - 1, place - 1 + ids.length).reduce((s, v) => s + v, 0);
    if (!pot) continue;
    const each = Math.floor(pot / ids.length);
    ids.forEach((id, i) => { out[id] = each + (i === 0 ? pot - each * ids.length : 0); });
  }
  return out;
}

// NZ prices are GST inclusive: GST = price x 3/23.
const gstIncluded = (cents) => Math.round((Number(cents) || 0) * GST_RATE / (1 + GST_RATE));

function cleanPrizes(v) {
  if (v === null || v === undefined || v === '') return [];
  if (!Array.isArray(v)) throw new OfficeInputError('Prize money must be a list of amounts');
  if (v.length > MAX_PRIZE_PLACES) throw new OfficeInputError(`Prize money covers at most ${MAX_PRIZE_PLACES} places`);
  const out = v.map((x) => {
    const n = Number(x);
    if (!Number.isInteger(n) || n < 0 || n > MAX_PRIZE_CENTS) throw new OfficeInputError('Each prize must be an amount in cents');
    return n;
  });
  while (out.length && !out[out.length - 1]) out.pop();
  return out;
}

// GST number: 8 or 9 digits, dashes and spaces allowed (NZ IRD format).
function cleanGstNumber(v) {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const digits = String(v).replace(/[\s-]/g, '');
  if (!/^\d{8,9}$/.test(digits)) throw new OfficeInputError('GST number is 8 or 9 digits, like 123-456-789');
  return digits.length === 8 ? `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}` : `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
}

module.exports = {
  riderClashes, realPace, ringPlan, prizeSplit, gstIncluded, cleanPrizes, cleanGstNumber, OfficeInputError,
  DEFAULT_GAP_MIN, DEFAULT_CHANGEOVER_MIN, MAX_PRIZE_PLACES,
};
