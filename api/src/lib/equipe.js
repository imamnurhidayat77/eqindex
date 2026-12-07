// Equipe meeting fetcher (Node mirror of ingest/providers/equipe.py).
// Public JSON API, no auth. Keeps the SAME conventions (upper-bound
// heights, series guess, start_order, elim handling) so JS and Python
// imports produce identical canonical records.
const BASE = 'https://online.equipe.com';
const UA = { 'User-Agent': 'eqindex-import/1.0' };

async function eqGet(path) {
  const res = await fetch(`${BASE}${path}`, { headers: UA });
  if (!res.ok) throw new Error(`Equipe fetch failed (${res.status}) ${path}`);
  return res.json();
}

// Heights in cm, kept to what a class can be (classes_height_cm_check:
// 50 to 200). Anything outside is a typo in the title and is dropped.
const MIN_CM = 50, MAX_CM = 200;
const sane = (cm) => (cm >= MIN_CM && cm <= MAX_CM ? cm : null);
// A value of 10 or more given in metres is really cm ("1.40-150m" means 1.50m).
const toCm = (v, unit) => Math.round(unit === 'm' && v < 10 ? v * 100 : v);

function parseHeight(raw) {
  if (raw === null || raw === undefined) return null;
  const vals = String(raw).match(/\d+(?:\.\d+)?/g);
  if (!vals) return null;
  return sane(toCm(Math.max(...vals.map(Number)), 'm'));
}

function rangeUpper(name) {
  let best = null;
  const re = /(\d+(?:\.\d+)?)\s*[-/]\s*(\d+(?:\.\d+)?)\s*(cm|m)\b/gi;
  let m;
  while ((m = re.exec(name || ''))) {
    const v = sane(toCm(Number(m[2]), m[3].toLowerCase()));
    if (v !== null && (best === null || v > best)) best = v;
  }
  return best;
}

const { youngHorseSeries } = require('./seriesKeys');

function classify(name) {
  const n = (name || '').toLowerCase();
  if (n.includes('grand prix')) return ['Grand Prix', n.includes('pony') ? 'pony-grand-prix-series' : 'grand-prix-series'];
  if (n.includes('mini prix')) return ['Premier', null];
  // One series per age (five/six/seven-yo-series): there is no single young horse series.
  if (n.includes('young horse') || / year old /.test(` ${n} `)) return ['Young Horse', youngHorseSeries(name)];
  if (n.includes('young rider')) return ['Open', 'young-rider-series'];
  if (n.includes('junior rider')) return ['Open', 'junior-rider-series'];
  if (n.includes('amateur rider') || n.includes('amateur')) return ['Amateur', 'amateur-rider-series'];
  if (/\bpro[ -]?am\b/.test(n)) return ['Open', 'pro-am-series'];
  if (n.startsWith('open pony') || n.includes(' open pony ')) return ['Open', null];
  if (n.startsWith('open horse') || n.includes(' open horse ')) return ['Open', null];
  if (n.startsWith('intro')) return ['Standard', null];
  return ['Standard', null];
}

function cleanNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const f = Number(v);
  if (!Number.isFinite(f) || f >= 999) return null;
  return f;
}

// Penalties of a second phase or jump-off: fence faults + time faults.
function secondPenalties(p2) {
  return (cleanNum(p2.fence_faults) ?? 0) + (cleanNum(p2.time_faults) ?? 0);
}

// What the second round of a class section is, from Equipe's own round
// captions (rounds[].caption_key): 'jump_off' (first_round > jump_off),
// 'two_phase' (phase_one > phase_two) or 'two_round' (round_one > round_two).
// Falls back to the class name when Equipe gives no captions.
function secondKind(rounds, name) {
  const keys = (rounds || []).map((r) => String((r && r.caption_key) || '').toLowerCase());
  if (keys.includes('jump_off')) return 'jump_off';
  if (keys.includes('phase_two')) return 'two_phase';
  if (keys.includes('round_two')) return 'two_round';
  return /\bIJO\b|\bAM5\b|\b261\./i.test(name || '') ? 'jump_off' : 'two_phase';
}

// Equipe marks a round that was not finished with a status (retired,
// eliminated, did_not_start, suspended, ...) and 999 sentinels.
function roundFailed(r) {
  const st = String((r && r.status) || '').trim().toLowerCase();
  if (st && st !== 'finished' && st !== 'ok') return st;
  const ff = Number(r && r.fence_faults);
  return Number.isFinite(ff) && ff >= 999 ? 'not finished' : null;
}

// Fill the second round (Phase II, second round or jump-off) on a record.
function applySecond(rec, p2, kind) {
  if (p2.fence_faults === undefined && p2.time === undefined && !p2.status) return;
  const jo = kind === 'jump_off';
  if (jo) rec.format = 'Jump-off';
  else if (kind === 'two_phase') rec.format = 'Two-phase';
  // Two rounds (Round 1 / Round 2) store like Phase II but have no class
  // format of their own: marked for the review screen only.
  else if (kind === 'two_round') rec.round_kind = 'two_round';
  const failed = roundFailed(p2);
  const label = jo ? 'Jump-off' : kind === 'two_phase' ? 'Phase II' : 'Round 2';
  if (failed) {
    // No score: leave faults empty instead of a fake 0 (which reads as clear).
    rec.notes = `${label}: ${failed.replace(/_/g, ' ')}`;
    return;
  }
  const pen = secondPenalties(p2);
  const t = cleanNum(p2.time);
  if (jo) { rec.jumpoff_faults = pen; if (t !== null) rec.jumpoff_time = t; }
  else { rec.round2_faults = pen; if (t !== null) rec.round2_time = t; }
}

function statusOf(start, p1) {
  const rs = String(p1.status || '').trim().toLowerCase();
  if (rs === 'eliminated') return 'E';
  if (rs === 'retired') return 'R';
  if (rs === 'withdrawn') return 'W';
  const prev = String(start.result_preview || '').trim().toUpperCase();
  if (['E', 'EL', 'ELIM', 'ELIMINATED'].includes(prev)) return 'E';
  if (['R', 'RET', 'RETIRED'].includes(prev)) return 'R';
  if (['WD', 'NS', 'DNS', 'W', 'WITHDRAWN'].includes(prev)) return 'W';
  return 'finished';
}

async function equipeRecords(meetingId, { seriesMap = {}, skipPractice = true } = {}) {
  const sched = await eqGet(`/api/v1/meetings/${meetingId}/schedule`);
  const meeting = sched.display_name || sched.name || `Equipe ${meetingId}`;
  const classes = (sched.meeting_classes || []).filter((c) => c.discipline === 'show_jumping');
  // Review links each class back to the show on Equipe Online.
  const showUrl = `https://online.equipe.com/shows/${encodeURIComponent(meetingId)}`;
  const records = [], skipped = [];
  // Small concurrency: fast but polite.
  const queue = [...classes];
  async function worker() {
    while (queue.length) {
      const cls = queue.shift();
      const name = (cls.name || '').trim();
      const cno = String(cls.class_no || '');
      if (skipPractice && name.toLowerCase().includes('practice')) {
        skipped.push([cno, name, 'practice skipped']);
        continue;
      }
      let [ctype, series] = classify(name);
      if (cno && seriesMap[cno]) series = seriesMap[cno];
      let height = parseHeight(cls.fence_height);
      const nameHigh = rangeUpper(name);
      if (nameHigh && (height === null || nameHigh > height)) height = nameHigh;
      for (const sec of cls.class_sections || []) {
        if (!['results', 'finished', 'final'].includes(sec.state)) continue;
        let detail;
        try {
          detail = await eqGet(`/api/v1/class_sections/${sec.id}`);
        } catch (e) {
          skipped.push([cno, name, `section fetch: ${e.message}`]);
          continue;
        }
        for (const s of detail.starts || []) {
          const rider = (s.rider_name || '').trim();
          const horse = (s.horse_name || '').trim();
          if (!rider || !horse) { skipped.push([cno, name, 'missing rider/horse']); continue; }
          if (s.ridden === false) { skipped.push([cno, name, `DNS ${rider}/${horse}`]); continue; }
          const ph = {};
          for (const r of s.results || []) {
            // Skip Equipe's combined 'ShowJumpingTotal' row (phase 3, no time).
            if (r && r.type && r.type !== 'ShowJumping') continue;
            if (r && r.phase !== undefined && r.phase !== null) ph[Number(r.phase)] = r;
          }
          const p1 = ph[1] || {}, p2 = ph[2] || {};
          const status = statusOf(s, p1);
          let so = null;
          const sn = parseInt(String(s.start_no || '').trim(), 10);
          // Equipe uses negative numbers for late/scratch entries —
          // not a real start order, so leave it NULL (rule not applied).
          if (Number.isInteger(sn) && sn >= 1) so = sn;
          if (status !== 'finished') {
            records.push({
              class_name: name, class_no: cno || undefined, class_type: ctype,
              class_date: cls.date || undefined, rider_name: rider, horse_name: horse,
              placing: undefined, faults: 0, time_faults: 0, height_cm: height ?? undefined,
              status, series_key: series || undefined, start_order: so ?? undefined, source_url: showUrl,
            });
            continue;
          }
          const rec = {
            class_name: name, class_no: cno || undefined, class_type: ctype,
            class_date: cls.date || undefined, rider_name: rider, horse_name: horse,
            placing: s.rank ?? undefined, faults: cleanNum(p1.fence_faults) ?? 0,
            time: cleanNum(p1.time), time_faults: cleanNum(p1.time_faults) ?? 0,
            height_cm: height ?? undefined, status, series_key: series || undefined,
            start_order: so ?? undefined, prize: s.prize ?? undefined, source_url: showUrl,
          };
          // Second round: its penalties (fences + time), as Equipe shows them.
          // The class format follows Equipe's round captions.
          applySecond(rec, p2, secondKind(detail.rounds || sec.rounds, name));
          if (name.toLowerCase().includes('practice')) rec.notes = 'practice round';
          records.push(Object.fromEntries(Object.entries(rec).filter(([, v]) => v !== undefined)));
        }
      }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  return { meeting, records, skipped };
}

// Live scoring start lists: the show-jumping classes of a meeting (one row
// per class section), then the starters of one section in start order.
async function equipeMeetingSections(meetingId) {
  const sched = await eqGet(`/api/v1/meetings/${encodeURIComponent(meetingId)}/schedule`);
  const sections = [];
  for (const c of (sched.meeting_classes || []).filter((x) => x.discipline === 'show_jumping')) {
    for (const sec of c.class_sections || []) {
      sections.push({
        section_id: String(sec.id), class_no: String(c.class_no || ''), name: (c.name || '').trim(),
        class_date: c.date || null, height_cm: parseHeight(c.fence_height) ?? rangeUpper(c.name), state: sec.state || null,
      });
    }
  }
  return { meeting: sched.display_name || sched.name || `Equipe ${meetingId}`, sections };
}

// Starters with a rider and horse. Equipe gives late entries a negative
// start number: they go to the end, in the order Equipe lists them.
async function equipeStartList(sectionId) {
  const detail = await eqGet(`/api/v1/class_sections/${encodeURIComponent(sectionId)}`);
  const rows = (detail.starts || [])
    .map((s, i) => ({ rider_name: String(s.rider_name || '').trim(), horse_name: String(s.horse_name || '').trim(), no: parseInt(String(s.start_no ?? ''), 10), i }))
    .filter((s) => s.rider_name && s.horse_name);
  const key = (s) => (Number.isInteger(s.no) && s.no >= 1 ? s.no : Infinity);
  return rows.sort((a, b) => key(a) - key(b) || a.i - b.i).map(({ rider_name, horse_name }) => ({ rider_name, horse_name }));
}

module.exports = { equipeMeetingSections, equipeStartList, equipeRecords, parseHeight, rangeUpper, classify, secondPenalties, secondKind, roundFailed, applySecond };
