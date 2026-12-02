// Breeder master list helpers (migration 130). Same rules as the SQL
// breeder_norm(): case and runs of spaces don't make a different breeder.
const NAME_MAX = 200;
const TEXT_MAX = { country: 60, region: 80, website: 300, notes: 2000 };

const cleanBreederName = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const breederNorm = (v) => cleanBreederName(v).toLowerCase() || null;

// Validates an admin create/edit body. Returns { error } or { values } with
// only the fields that were sent (PATCH semantics); name is required on create.
function breederInput(body, { create = false } = {}) {
  const b = body || {};
  const values = {};
  if (create || b.name !== undefined) {
    const name = cleanBreederName(b.name);
    if (!name || name.length > NAME_MAX) return { error: `Name must be 1 to ${NAME_MAX} characters.` };
    values.name = name;
  }
  for (const [k, max] of Object.entries(TEXT_MAX)) {
    if (b[k] === undefined) continue;
    const v = String(b[k] ?? '').trim();
    if (v.length > max) return { error: `${k[0].toUpperCase()}${k.slice(1)} is too long (max ${max}).` };
    if (k === 'website' && v && !/^https?:\/\/[^\s]+$/i.test(v)) return { error: 'Website must start with http:// or https://' };
    values[k] = v || null;
  }
  return { values };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Pure: sheet rows [{ id, breeder }] + current horses (Map lower-case id →
// { id, name, breeder }) + master normalized names → the changes a breeder
// sheet import would make. A blank breeder is skipped (unknown, never clears);
// the same breeder in another spelling is no change. Used by Admin > Missing
// breeders > Import sheet and by scripts/import-breeders.mjs.
function planBreederImport(rows, horsesById, masterNorms) {
  const out = [], problems = [];
  const seenNew = new Set();
  for (const r of rows) {
    const id = String(r.id ?? '').trim();
    const breeder = cleanBreederName(r.breeder);
    if (!breeder) continue;
    if (!UUID_RE.test(id)) { problems.push(`bad Horse ID "${id}" (breeder "${breeder}")`); continue; }
    const horse = horsesById.get(id.toLowerCase());
    if (!horse) { problems.push(`horse ${id} no longer exists (merged or deleted), breeder "${breeder}"`); continue; }
    if (breeder.length > NAME_MAX) { problems.push(`${horse.name}: breeder longer than ${NAME_MAX} characters`); continue; }
    const n = breederNorm(breeder);
    if (n === breederNorm(horse.breeder)) continue;
    const isNew = !masterNorms.has(n) && !seenNew.has(n);
    if (isNew) seenNew.add(n);
    out.push({ id: horse.id, horse: horse.name, old_breeder: horse.breeder || '', new_breeder: breeder, new_to_master: isNew ? 'yes' : '' });
  }
  return { out, problems };
}

module.exports = { cleanBreederName, breederNorm, breederInput, planBreederImport, NAME_MAX, UUID_RE };
