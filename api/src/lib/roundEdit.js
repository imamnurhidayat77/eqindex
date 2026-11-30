// Input check for PATCH /admin/rounds/:id (editing a live result). Pure, so
// the rules are unit-tested (round-edit.test.mjs). Only these fields can be
// edited; totals, clear round and points are derived by the route and DB.
const STATUSES = ['finished', 'eliminated', 'retired', 'withdrawn', 'disqualified'];
const MAX_NAME = 200;
const MAX_SECONDS = 100000;
const MAX_FAULTS = 1000;

class RoundEditError extends Error {}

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

module.exports = { cleanRoundPatch, STATUSES, RoundEditError };
