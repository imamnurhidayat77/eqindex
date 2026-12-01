// Input check for PATCH /admin/rounds/:id (editing a live result). Pure, so
// the rules are unit-tested (round-edit.test.mjs). Only these fields can be
// edited; totals, clear round and points are derived by the route and DB.
const STATUSES = ['finished', 'eliminated', 'retired', 'withdrawn', 'disqualified'];
const MAX_NAME = 200;
const MAX_SECONDS = 100000;
const MAX_FAULTS = 1000;

class RoundEditError extends Error {}

// Penalties a round is ranked on. Two-phase classes (round2_*, no jump-off)
// count Phase I + Phase II, as Equipe's Total does. A jump-off only splits
// the clears, so it is not added.
function totalFaults({ jump_faults, time_faults, round2_faults, jumpoff_faults }) {
  const n = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0);
  const twoPhase = (jumpoff_faults === null || jumpoff_faults === undefined) && round2_faults !== null && round2_faults !== undefined;
  return n(jump_faults) + n(time_faults) + (twoPhase ? n(round2_faults) : 0);
}

const blank = (v) => v === null || v === '' || (typeof v === 'string' && !v.trim());

function number(v, label, { integer = false, min = 0, max }) {
  if (blank(v)) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) {
    throw new RoundEditError(`${label} must be ${integer ? 'a whole number' : 'a number'} from ${min} to ${max}`);
  }
  return n;
}

// body → { fields: {column: value}, rider, horse }. Unknown keys are ignored.
function cleanRoundPatch(body) {
  const b = body && typeof body === 'object' ? body : {};
  const fields = {};
  if ('finish_place' in b) fields.finish_place = number(b.finish_place, 'Place', { integer: true, min: 1, max: 10000 });
  if ('jump_faults' in b) fields.jump_faults = number(b.jump_faults, 'Faults', { max: MAX_FAULTS }) ?? 0;
  if ('time_faults' in b) fields.time_faults = number(b.time_faults, 'Time faults', { max: MAX_FAULTS }) ?? 0;
  if ('time_seconds' in b) fields.time_seconds = number(b.time_seconds, 'Time', { max: MAX_SECONDS });
  // Second phase / jump-off: blank clears it (the rider did not go).
  if ('round2_faults' in b) fields.round2_faults = number(b.round2_faults, 'Phase II faults', { max: MAX_FAULTS });
  if ('round2_time_seconds' in b) fields.round2_time_seconds = number(b.round2_time_seconds, 'Phase II time', { max: MAX_SECONDS });
  if ('jumpoff_faults' in b) fields.jumpoff_faults = number(b.jumpoff_faults, 'Jump-off faults', { max: MAX_FAULTS });
  if ('jumpoff_time_seconds' in b) fields.jumpoff_time_seconds = number(b.jumpoff_time_seconds, 'Jump-off time', { max: MAX_SECONDS });
  if ('status' in b) {
    if (!STATUSES.includes(b.status)) throw new RoundEditError(`Status must be one of: ${STATUSES.join(', ')}`);
    fields.status = b.status;
  }
  const name = (v, label) => {
    if (v === undefined) return null;
    const t = String(v ?? '').trim();
    if (!t) throw new RoundEditError(`${label} cannot be empty`);
    if (t.length > MAX_NAME) throw new RoundEditError(`${label} is too long`);
    return t;
  };
  const rider = name(b.rider, 'Rider');
  const horse = name(b.horse, 'Horse');
  if (!Object.keys(fields).length && !rider && !horse) throw new RoundEditError('Nothing to change');
  return { fields, rider, horse };
}

module.exports = { cleanRoundPatch, totalFaults, STATUSES, RoundEditError };
