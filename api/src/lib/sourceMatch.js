// Match stored round_results rows to the records of their original source
// (Equipe meeting or EvoEvents text), for repair and sync scripts.
const fs = require('node:fs');

const SECOND_NOTE = /^(Round 2|Phase II|Jump-off): /;
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');
// Horse names: team suffixes ("Prima Versarchi (CHB Gold)") are not part of the name.
const horseKey = (s) => norm(String(s || '').replace(/\s*\([^)]*\)\s*$/, ''));
// Same class title? Sources and DB differ in the class number prefix and in
// a trailing sponsor clause: compare without the number (numbers, when both
// have one, must agree) and accept one title as the start of the other.
const leadNo = (s) => (String(s || '').trim().match(/^(\d+)\s/) || [])[1] || null;
const noNum = (s) => norm(String(s || '').trim().replace(/^\d+\s+/, ''));
function sameTitle(a, b) {
  const na = leadNo(a), nb = leadNo(b);
  if (na && nb && na !== nb) return false;
  const x = noNum(a), y = noNum(b);
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 10 && long.startsWith(short);
}

const STATUS = { E: 'eliminated', R: 'retired', W: 'withdrawn', DQ: 'disqualified' };
function dbStatus(s) {
  if (!s) return 'finished';
  const k = String(s).trim();
  return STATUS[k.toUpperCase()] || k.toLowerCase();
}

// sources: { equipe: Map(eventId -> [meetingId]), evo: Map(eventId -> [txt path]) }
async function sourceRecords(sources, eventId) {
  if (sources.equipe.has(eventId)) {
    const { equipeRecords } = require('./equipe.js');
    const out = [];
    for (const id of sources.equipe.get(eventId)) out.push(...(await equipeRecords(id)).records);
    return out;
  }
  if (sources.evo.has(eventId)) {
    const { parseEvoEvents } = require('./evoevents.js');
    const out = [];
    for (const f of sources.evo.get(eventId)) {
      // The EvoEvents reader needs the line layout the admin assistant makes
      // from a PDF (pdfjs, one line per row): pass that text as a .txt file.
      if (/\.pdf$/i.test(f)) throw new Error(`${f}: pass the extracted text (.txt), not the PDF`);
      out.push(...parseEvoEvents(fs.readFileSync(f, 'utf8')).records);
    }
    return out;
  }
  return null;
}

function parseSourceArgs(args) {
  const sources = { equipe: new Map(), evo: new Map() };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--equipe' || args[i] === '--evo') {
      const [ev, val] = String(args[i + 1] || '').split('=');
      if (!ev || !val) throw new Error(`${args[i]} needs <eventId>=<value>`);
      const m = sources[args[i].slice(2)];
      m.set(ev, [...(m.get(ev) || []), val]); // several files (days, rings) per event
      i++;
    }
  }
  return sources;
}

// Lookup for one event's source: row -> the one matching source record, or
// null when there is none or it is ambiguous. row needs rider, horse,
// raw_name, class_name, class_date, start_order and the second-round columns.
function indexSource(recs) {
  const byKey = new Map();
  for (const r of recs) {
    const k = `${norm(r.rider_name)}|${horseKey(r.horse_name)}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(r);
  }
  const lookup = (row) => {
    const list = byKey.get(`${norm(row.rider)}|${horseKey(row.horse)}`) || [];
    // The original title (raw_name) first, the cleaned name only as fallback:
    // cleaned names repeat across days. A numbered raw_name is precise.
    const titles = row.raw_name && leadNo(row.raw_name) ? [row.raw_name] : [row.raw_name, row.class_name].filter(Boolean);
    const hasSecond = [row.round2_faults, row.round2_time_seconds, row.jumpoff_faults, row.jumpoff_time_seconds]
      .some((v) => v !== null && v !== undefined);
    const srcSecond = (r) => [r.round2_faults, r.round2_time, r.jumpoff_faults, r.jumpoff_time].some((v) => v !== undefined && v !== null)
      || SECOND_NOTE.test(r.notes || '');
    for (const title of titles) {
      const hits = list.filter((r) => sameTitle(title, r.class_name)
        && (!r.class_date || !row.class_date || r.class_date === row.class_date));
      if (hits.length === 1) return hits[0];
      if (hits.length > 1 && row.start_order) {
        const so = hits.filter((r) => Number(r.start_order) === Number(row.start_order));
        if (so.length === 1) return so[0];
      }
      if (hits.length > 1) {
        const sec = hits.filter((r) => srcSecond(r) === hasSecond);
        if (sec.length === 1) return sec[0];
      }
      if (hits.length > 1) return null; // ambiguous: keep the row as it is
    }
    return null;
  };
  // Every source record of this pair, whatever its class (to find rows filed
  // under the wrong class).
  lookup.allFor = (row) => byKey.get(`${norm(row.rider)}|${horseKey(row.horse)}`) || [];
  return lookup;
}

module.exports = { SECOND_NOTE, norm, horseKey, leadNo, sameTitle, dbStatus, sourceRecords, parseSourceArgs, indexSource };
