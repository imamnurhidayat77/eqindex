// Live scoring pilot (migration 138): the pure rules, unit-tested in
// live-scoring.test.mjs. Routes live in routes/liveScoring.js.
//
//   estimatedTimes  start time per rider (class start + delay + n x interval)
//   currentScores   latest scoring event per entry and round
//   rankEntries     provisional placings for one-round, jump-off and two-phase
//   signOffBlockers what still stops a class being signed off
//   officialRecords the class as POST /admin/import records
//   cleanScore / cleanClass / cleanStartList  input checks at the API boundary

const crypto = require('crypto');

const FORMATS = ['none', 'jump_off', 'two_phase'];
const SERIES_KEY_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;
const NOT_SERIES = 'none';
const ROUNDS = ['r1', 'r2'];
const SCORE_STATUSES = ['finished', 'eliminated', 'retired', 'withdrawn'];
// Removing a score adds a row with this status; the earlier rows stay in the history.
const VOIDED = 'voided';
// POST /admin/import status letters.
const STATUS_LETTER = { eliminated: 'E', retired: 'R', withdrawn: 'W' };
const IMPORT_FORMAT = { jump_off: 'Jump-off', two_phase: 'Two-phase' };
const SECOND_ROUND_LABEL = { jump_off: 'Jump-off', two_phase: 'Phase II' };
const MAX_NAME = 120;
const MAX_CLASS_NAME = 200;
const MAX_REASON = 300;
const MAX_ENTRIES = 300;
const MAX_FAULTS = 999;
const MAX_SECONDS = 9999;
const MINUTES_PER_DAY = 24 * 60;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

class LiveInputError extends Error {
  constructor(message) { super(message); this.status = 400; }
}

const blank = (v) => v === null || v === undefined || (typeof v === 'string' && !v.trim());

function number(v, label, { min = 0, max }) {
  if (blank(v)) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new LiveInputError(`${label} must be a number from ${min} to ${max}`);
  return Math.round(n * 100) / 100;
}

function text(v, label, max, { required = true } = {}) {
  const t = String(v ?? '').trim().replace(/\s+/g, ' ');
  if (!t) {
    if (required) throw new LiveInputError(`${label} is required`);
    return null;
  }
  if (t.length > max) throw new LiveInputError(`${label} is too long (max ${max} characters)`);
  return t;
}

// 'HH:MM' -> minutes after midnight.
const toMinutes = (hhmm) => {
  const m = TIME_RE.exec(String(hhmm || '').slice(0, 5));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const fromMinutes = (mins) => {
  const m = ((Math.round(mins) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

// Estimated start per entry id, Equipe style: the first rider goes at the
// class start, every next rider one interval later. Scratched riders keep no
// slot. Delay shifts every time. null when the class has no start time.
function estimatedTimes(cls, entries) {
  const start = toMinutes(cls.starts_at);
  const out = {};
  if (start === null) return out;
  const step = Number(cls.interval_seconds) / 60;
  const base = start + Number(cls.delay_minutes || 0);
  let slot = 0;
  for (const e of [...entries].sort((a, b) => a.start_order - b.start_order)) {
    if (e.scratched) continue;
    out[e.id] = fromMinutes(base + slot * step);
    slot += 1;
  }
  return out;
}

// Delay (minutes) that puts the given entry's estimated time at nowMinutes.
function delayToMatch(cls, entries, entryId, nowMinutes) {
  const noDelay = estimatedTimes({ ...cls, delay_minutes: 0 }, entries)[entryId];
  if (!noDelay) return null;
  let d = nowMinutes - toMinutes(noDelay);
  // Across midnight: take the nearest way round.
  if (d > MINUTES_PER_DAY / 2) d -= MINUTES_PER_DAY;
  if (d < -MINUTES_PER_DAY / 2) d += MINUTES_PER_DAY;
  return Math.round(d);
}

// Latest scoring event per entry and round: { [entryId]: { r1, r2 } }.
// scores: rows with entry_id, round, created_at (any order).
function currentScores(scores) {
  const out = {};
  for (const s of scores) {
    const slot = (out[s.entry_id] ||= {});
    const prev = slot[s.round];
    if (!prev || new Date(s.created_at) >= new Date(prev.created_at)) slot[s.round] = s;
  }
  // A removed score counts as no score at all.
  for (const slot of Object.values(out)) for (const r of Object.keys(slot)) if (slot[r].status === VOIDED) delete slot[r];
  return out;
}

const penalties = (s) => (s ? Number(s.faults || 0) + Number(s.time_faults || 0) : null);
const timeOf = (s) => (s && s.time_seconds !== null && s.time_seconds !== undefined ? Number(s.time_seconds) : Infinity);
const finished = (s) => !!s && s.status === 'finished';
// Clear in round 1: goes on to the jump-off or Phase II.
const qualifies = (format, r1) => format !== 'none' && finished(r1) && penalties(r1) === 0;

// Sort key for a ranked entry: lower is better, compared element by element.
// Tier 0: finished the second round. Tier 1: qualified but failed it.
// Tier 2: qualified, second round still to come. Tier 3: everyone else
// who finished round 1.
function rankKey(format, r1, r2) {
  if (qualifies(format, r1)) {
    if (finished(r2)) return [0, penalties(r2), timeOf(r2)];
    if (r2) return [1, 0, timeOf(r1)];
    return [2, 0, timeOf(r1)];
  }
  return [3, penalties(r1), timeOf(r1)];
}
const compareKeys = (a, b) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
};

// Provisional placings. entries: { id, start_order, scratched, hc }, scores as
// currentScores() returns them. Every entry comes back once, in this order:
// placed (finished round 1), then not placed (E/R/W in round 1), then still
// to go, then scratched. Equal keys share a place. An HC (hors concours)
// starter keeps its state but takes no place and moves no one down.
function rankEntries(format, entries, scores) {
  const rows = entries.map((e) => {
    const s = scores[e.id] || {};
    const r1 = s.r1 || null, r2 = s.r2 || null;
    let state = 'to_go';
    if (e.scratched) state = 'scratched';
    else if (r1 && !finished(r1)) state = 'not_placed';
    else if (r1) state = 'placed';
    return {
      entry: e, r1, r2, state, place: null,
      second_round_due: state === 'placed' && qualifies(format, r1) && !r2,
      key: state === 'placed' ? rankKey(format, r1, r2) : null,
    };
  });
  const placed = rows.filter((r) => r.state === 'placed' && !r.entry.hc).sort((a, b) => compareKeys(a.key, b.key) || a.entry.start_order - b.entry.start_order);
  placed.forEach((r, i) => { r.place = i > 0 && compareKeys(r.key, placed[i - 1].key) === 0 ? placed[i - 1].place : i + 1; });
  const byOrder = (state) => rows.filter((r) => r.state === state).sort((a, b) => a.entry.start_order - b.entry.start_order);
  const hcRode = rows.filter((r) => r.state === 'placed' && r.entry.hc).sort((a, b) => compareKeys(a.key, b.key) || a.entry.start_order - b.entry.start_order);
  return [...placed, ...hcRode, ...byOrder('not_placed'), ...byOrder('to_go'), ...byOrder('scratched')]
    .map(({ key, ...r }) => r);
}

// Reasons the class cannot be signed off yet (empty = ready).
function signOffBlockers(format, ranked) {
  const out = [];
  const toGo = ranked.filter((r) => r.state === 'to_go');
  if (toGo.length) out.push(`${toGo.length} rider${toGo.length === 1 ? ' has' : 's have'} no score yet: ${toGo.slice(0, 5).map((r) => r.entry.rider_name).join(', ')}${toGo.length > 5 ? ', …' : ''}`);
  const due = ranked.filter((r) => r.second_round_due);
  if (due.length) {
    const label = SECOND_ROUND_LABEL[format];
    out.push(`${due.length} clear round${due.length === 1 ? '' : 's'} still need a ${label} score (or mark them Withdrawn): ${due.slice(0, 5).map((r) => r.entry.rider_name).join(', ')}${due.length > 5 ? ', …' : ''}`);
  }
  if (!ranked.some((r) => r.state === 'placed' || r.state === 'not_placed')) out.push('Nobody has been scored in this class');
  return out;
}

// The signed-off class as POST /admin/import records (same columns the
// Equipe importer sends), so placing, points and undo work as for any import.
function officialRecords(cls, ranked) {
  const out = [];
  for (const r of ranked) {
    if (r.state !== 'placed' && r.state !== 'not_placed') continue;
    if (r.entry.hc) continue; // HC: not a competitor, never in the official results
    const rec = {
      class_name: cls.name, class_date: String(cls.class_date).slice(0, 10),
      rider_name: r.entry.rider_name, horse_name: r.entry.horse_name,
      start_order: r.entry.start_order,
    };
    if (cls.height_cm) rec.height_cm = cls.height_cm;
    if (cls.series_key && cls.series_key !== NOT_SERIES) rec.series_key = cls.series_key;
    if (cls.sponsor_name) rec.class_sponsor = cls.sponsor_name;
    if (r.state === 'not_placed') {
      Object.assign(rec, { faults: 0, time_faults: 0, status: STATUS_LETTER[r.r1.status] });
      out.push(rec);
      continue;
    }
    Object.assign(rec, {
      placing: r.place, faults: Number(r.r1.faults || 0), time_faults: Number(r.r1.time_faults || 0),
    });
    if (r.r1.time_seconds !== null && r.r1.time_seconds !== undefined) rec.time = Number(r.r1.time_seconds);
    if (IMPORT_FORMAT[cls.format]) rec.format = IMPORT_FORMAT[cls.format];
    if (r.r2) {
      if (finished(r.r2)) {
        const prefix = cls.format === 'jump_off' ? 'jumpoff' : 'round2';
        rec[`${prefix}_faults`] = penalties(r.r2);
        if (r.r2.time_seconds !== null && r.r2.time_seconds !== undefined) rec[`${prefix}_time`] = Number(r.r2.time_seconds);
      } else {
        // Same as the Equipe import: a failed second round has no score, a note says why.
        rec.notes = `${SECOND_ROUND_LABEL[cls.format]}: ${r.r2.status}`;
      }
    }
    out.push(rec);
  }
  return out;
}

// Fisher-Yates with crypto randomness: the start-order draw must be fair.
function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// POST /admin/live/classes/:id/scores body -> clean score.
function cleanScore(body) {
  const b = body && typeof body === 'object' ? body : {};
  if (!UUID_RE.test(String(b.entry_id || ''))) throw new LiveInputError('Pick a rider to score');
  const round = ROUNDS.includes(b.round) ? b.round : null;
  if (!round) throw new LiveInputError('Round must be r1 or r2');
  const status = b.status === undefined ? 'finished' : b.status;
  if (status !== VOIDED && !SCORE_STATUSES.includes(status)) throw new LiveInputError(`Status must be one of: ${SCORE_STATUSES.join(', ')}`);
  const score = {
    entry_id: b.entry_id, round, status,
    faults: number(b.faults, 'Faults', { max: MAX_FAULTS }),
    time_faults: number(b.time_faults, 'Time faults', { max: MAX_FAULTS }) ?? 0,
    time_seconds: number(b.time_seconds, 'Time', { max: MAX_SECONDS }),
    reason: text(b.reason, 'Reason', MAX_REASON, { required: false }),
    client_key: blank(b.client_key) ? null : String(b.client_key).slice(0, 80),
  };
  if (status === 'finished') {
    if (score.faults === null) throw new LiveInputError('Enter the faults (0 for a clear round)');
  } else {
    // A rider who did not finish, or whose score is removed, has no faults or time.
    Object.assign(score, { faults: null, time_faults: 0, time_seconds: null });
  }
  return score;
}

// Create / PATCH body -> columns. create=true requires the basics.
function cleanClass(body, { create = false } = {}) {
  const b = body && typeof body === 'object' ? body : {};
  const out = {};
  const has = (k) => create || k in b;
  if (create) {
    if (!UUID_RE.test(String(b.event_id || ''))) throw new LiveInputError('Pick the event');
    out.event_id = b.event_id;
  }
  if (has('name')) out.name = text(b.name, 'Class name', MAX_CLASS_NAME);
  if (has('class_date')) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.class_date || ''))) throw new LiveInputError('Class date must be YYYY-MM-DD');
    out.class_date = b.class_date;
  }
  if ('ring' in b) out.ring = text(b.ring, 'Ring', 60, { required: false });
  // Schedule extras: rules article ("238 2.1") and a short note under the name.
  if ('article' in b) out.article = text(b.article, 'Article', 40, { required: false });
  if ('note' in b) out.note = text(b.note, 'Class note', 200, { required: false });
  if ('height_cm' in b) {
    const h = number(b.height_cm, 'Height', { min: 50, max: 200 });
    out.height_cm = h === null ? null : Math.round(h);
  }
  if (has('format')) {
    const f = b.format ?? 'none';
    if (!FORMATS.includes(f)) throw new LiveInputError(`Format must be one of: ${FORMATS.join(', ')}`);
    out.format = f;
  }
  if ('starts_at' in b) {
    if (blank(b.starts_at)) out.starts_at = null;
    else if (toMinutes(b.starts_at) === null) throw new LiveInputError('Start time must be HH:MM (24 hour)');
    else out.starts_at = String(b.starts_at).slice(0, 5);
  }
  if ('interval_seconds' in b) {
    const s = number(b.interval_seconds, 'Interval', { min: 15, max: 1800 });
    if (s === null) throw new LiveInputError('Interval is required');
    out.interval_seconds = Math.round(s);
  }
  if ('delay_minutes' in b) {
    const d = number(b.delay_minutes, 'Delay', { min: -600, max: 600 });
    out.delay_minutes = d === null ? 0 : Math.round(d);
  }
  if ('current_entry_id' in b) {
    if (b.current_entry_id !== null && !UUID_RE.test(String(b.current_entry_id))) throw new LiveInputError('Unknown rider');
    out.current_entry_id = b.current_entry_id;
  }
  if ('entry_fee_cents' in b) {
    const f = number(b.entry_fee_cents, 'Entry fee', { max: 100000 });
    out.entry_fee_cents = f === null ? null : Math.round(f);
  }
  if ('entries_open' in b) out.entries_open = b.entries_open === true;
  // HC (hors concours): rides and is scored, no placing. Fee blank = the normal fee.
  if ('hc_allowed' in b) out.hc_allowed = b.hc_allowed === true;
  // Class sponsor from the show's sponsor library (the route checks it belongs).
  if ('sponsor_id' in b) {
    if (!blank(b.sponsor_id) && !UUID_RE.test(String(b.sponsor_id))) throw new LiveInputError('Unknown sponsor');
    out.sponsor_id = blank(b.sponsor_id) ? null : String(b.sponsor_id);
  }
  // Open for sponsorship at this price while the class has no sponsor (blank = not offered).
  if ('sponsor_price_cents' in b) {
    const f = number(b.sponsor_price_cents, 'Sponsorship price', { max: 10000000 });
    out.sponsor_price_cents = f === null ? null : Math.round(f);
  }
  if ('hc_fee_cents' in b) {
    const f = number(b.hc_fee_cents, 'HC fee', { max: 100000 });
    out.hc_fee_cents = f === null ? null : Math.round(f);
  }
  if ('class_no' in b) {
    const n = number(b.class_no, 'Class number', { min: 1, max: 999 });
    out.class_no = n === null ? null : Math.round(n);
  }
  if ('max_entries' in b) {
    const n = number(b.max_entries, 'Place limit', { min: 1, max: 500 });
    out.max_entries = n === null ? null : Math.round(n);
  }
  // Prize money per place in cents, [0] = 1st (lazy require: showOffice requires this file).
  if ('prize_cents' in b) out.prize_cents = require('./showOffice').cleanPrizes(b.prize_cents);
  if ('series_key' in b) {
    // A series_info key, 'none' (not a series class), or blank = guess from the class name.
    const k = blank(b.series_key) ? '' : String(b.series_key).trim();
    if (k && !SERIES_KEY_RE.test(k)) throw new LiveInputError('Unknown series');
    out.series_key = k || null;
  }
  if (!create && !Object.keys(out).length) throw new LiveInputError('Nothing to change');
  return out;
}

// Random start order that keeps a rider's horses apart (Equipe-style rider
// spacing). Target gap: up to MAX_SPACING starts between the same rider's
// rounds, smaller when the class is too small for it. Greedy: among riders
// whose last start is far enough back, take the one with the most horses
// still to place (so the big strings never get stuck at the end), ties
// broken at random. Returns { order: [ids], spacing } where spacing is the
// smallest distance actually reached (null when no rider has two horses).
const MAX_SPACING = 5;
const riderKey = (name) => String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
function spacedDraw(entries, rnd = (n) => crypto.randomInt(n)) {
  const groups = new Map();
  for (const e of shuffle(entries)) {
    const k = riderKey(e.rider_name);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(e.id);
  }
  const most = Math.max(0, ...[...groups.values()].map((g) => g.length));
  const n = entries.length;
  const target = most > 1 ? Math.max(1, Math.min(MAX_SPACING, Math.floor((n - 1) / (most - 1)))) : 0;
  const last = new Map();
  const order = [];
  let spacing = null;
  for (let pos = 0; pos < n; pos++) {
    const open = [...groups].filter(([, ids]) => ids.length);
    let ok = open.filter(([k]) => !last.has(k) || pos - last.get(k) >= target);
    if (!ok.length) ok = open; // cannot keep the gap: take what is left
    const top = Math.max(...ok.map(([, ids]) => ids.length));
    const best = ok.filter(([, ids]) => ids.length === top);
    const [k, ids] = best[rnd(best.length)];
    if (last.has(k)) spacing = spacing === null ? pos - last.get(k) : Math.min(spacing, pos - last.get(k));
    last.set(k, pos);
    order.push(ids.shift());
  }
  return { order, spacing };
}

// Same rider on the same horse, whatever the case or spacing.
const pairKey = (rider, horse) => `${String(rider).trim().toLowerCase().replace(/\s+/g, ' ')}|${String(horse).trim().toLowerCase().replace(/\s+/g, ' ')}`;

// PUT start list body -> [{ id|null, rider_name, horse_name, scratched }] in start order.
function cleanStartList(body) {
  const list = body && Array.isArray(body.entries) ? body.entries : null;
  if (!list) throw new LiveInputError('entries must be a list');
  if (list.length > MAX_ENTRIES) throw new LiveInputError(`A class can have at most ${MAX_ENTRIES} riders`);
  const seen = new Set();
  const pairs = new Set();
  return list.map((e, i) => {
    const id = e && e.id ? String(e.id) : null;
    if (id && (!UUID_RE.test(id) || seen.has(id))) throw new LiveInputError(`Row ${i + 1}: unknown rider id`);
    if (id) seen.add(id);
    const row = {
      id,
      rider_name: text(e && e.rider_name, `Row ${i + 1}: rider`, MAX_NAME),
      horse_name: text(e && e.horse_name, `Row ${i + 1}: horse`, MAX_NAME),
      scratched: !!(e && e.scratched),
    };
    // Results keep one row per rider and horse in a class (round_results unique).
    const pair = pairKey(row.rider_name, row.horse_name);
    if (pairs.has(pair)) throw new LiveInputError(`Row ${i + 1}: ${row.rider_name} on ${row.horse_name} is already in the start list`);
    pairs.add(pair);
    return row;
  });
}

// A scorer reorders or scratches riders who have not gone yet. `order` is
// [{id, scratched}] covering exactly the riders already in the class; riders who
// have a score or are on course (`fixedIds`) keep their place and their scratch state.
// Returns the clean list; nothing here can add, remove or rename a rider.
function checkReorder(entries, fixedIds, body) {
  const list = body && Array.isArray(body.order) ? body.order : null;
  if (!list) throw new LiveInputError('order must be a list');
  if (list.length !== entries.length) throw new LiveInputError('The start list changed while you were editing. Reload and try again.');
  const known = new Map(entries.map((e) => [e.id, e]));
  const seen = new Set();
  const clean = list.map((e, i) => {
    const id = String(e && e.id);
    if (!known.has(id) || seen.has(id)) throw new LiveInputError('The start list changed while you were editing. Reload and try again.');
    seen.add(id);
    if (e.scratched !== undefined && typeof e.scratched !== 'boolean') throw new LiveInputError(`Row ${i + 1}: scratched must be true or false`);
    return { id, scratched: e.scratched === undefined ? known.get(id).scratched : e.scratched };
  });
  const before = [...entries].sort((a, b) => a.start_order - b.start_order);
  for (const [i, e] of before.entries()) {
    if (!fixedIds.has(e.id)) continue;
    if (clean[i].id !== e.id || clean[i].scratched !== e.scratched) {
      throw new LiveInputError(`${e.rider_name} has already gone, so their place cannot change`);
    }
  }
  return clean;
}

module.exports = {
  checkReorder,
  FORMATS, ROUNDS, SCORE_STATUSES, VOIDED, UUID_RE, LiveInputError, NOT_SERIES,
  estimatedTimes, delayToMatch, shuffle, spacedDraw, riderKey, MAX_SPACING, currentScores, rankEntries, signOffBlockers, officialRecords,
  cleanScore, cleanClass, cleanStartList, toMinutes, pairKey,
};
