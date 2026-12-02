// Sire (stallion) helpers for Admin > Missing stallions. horses.sire is free
// text; the DB trigger canonical_sire() (migration 114) snaps every write to
// one spelling. sireCanon() mirrors it so a preview shows what will be saved.
const { UUID_RE } = require('./breeders');

const NAME_MAX = 100; // same cut as the CSV import's cleanName
const cleanSireName = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
// Same as SQL sire_key(): letters and digits only, lower case.
const sireKey = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '') || null;

// aliases: [{ alias, canonical_name }]; spellings: [{ sire, n }] horses per
// spelling. Returns name -> canonical spelling, like canonical_sire():
// explicit alias first, else the spelling most horses use, else the input.
function sireCanon(aliases, spellings) {
  const byAlias = new Map(), byCanonical = new Map(), mostUsed = new Map();
  for (const a of aliases) {
    if (sireKey(a.alias)) byAlias.set(sireKey(a.alias), a.canonical_name);
    if (sireKey(a.canonical_name) && !byCanonical.has(sireKey(a.canonical_name))) byCanonical.set(sireKey(a.canonical_name), a.canonical_name);
  }
  const sorted = [...spellings].sort((x, y) => y.n - x.n || String(x.sire).localeCompare(String(y.sire)));
  for (const s of sorted) if (sireKey(s.sire) && !mostUsed.has(sireKey(s.sire))) mostUsed.set(sireKey(s.sire), s.sire);
  return (name) => {
    const k = sireKey(name);
    if (!k) return cleanSireName(name);
    return byAlias.get(k) || byCanonical.get(k) || mostUsed.get(k) || cleanSireName(name);
  };
}

// Pure: sheet rows [{ id, sire }] + horses (Map lower-case id -> { id, name,
// sire }) + canon (from sireCanon) + known sire keys -> the changes a sheet
// import would make. Blank sire cells are skipped (never clear); the same
// sire in another spelling or as a known alias is no change.
function planSireImport(rows, horsesById, canon, knownKeys) {
  const out = [], problems = [];
  const seenNew = new Set();
  for (const r of rows) {
    const id = String(r.id ?? '').trim();
    const typed = cleanSireName(r.sire);
    if (!sireKey(typed)) continue;
    if (!UUID_RE.test(id)) { problems.push(`bad Horse ID "${id}" (sire "${typed}")`); continue; }
    const horse = horsesById.get(id.toLowerCase());
    if (!horse) { problems.push(`horse ${id} no longer exists (merged or deleted), sire "${typed}"`); continue; }
    if (typed.length > NAME_MAX) { problems.push(`${horse.name}: sire longer than ${NAME_MAX} characters`); continue; }
    const sire = canon(typed);
    const k = sireKey(sire);
    if (k === sireKey(canon(horse.sire))) continue;
    const isNew = !knownKeys.has(k) && !seenNew.has(k);
    if (isNew) seenNew.add(k);
    out.push({ id: horse.id, horse: horse.name, old_sire: horse.sire || '', new_sire: sire, new_to_list: isNew ? 'yes' : '' });
  }
  return { out, problems };
}

module.exports = { cleanSireName, sireKey, sireCanon, planSireImport, NAME_MAX };
