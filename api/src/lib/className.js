// Class-name normaliser for imports: "1029 STIRRUP & STONE PHOTOGRAPHY
// Intro Hack 65cm Art 238.2.1" → name "Intro Hack 65cm", sponsor
// "STIRRUP & STONE PHOTOGRAPHY", class_number 1029, rules "Art 238.2.1".
// The original text is always kept (classes.raw_name) and series tagging
// keeps matching on it, so nothing is lost when a guess is wrong.
// Pure (no DB): the import preview shows the result and admins can edit it.

const MAX_NAME = 200;
const MAX_PREFIX_WORDS = 6;
const MIN_NAME = 3;

// One rules number: "238.2.2", "261.5.1.2", spaced "238 2.2" / "261 5.1.2".
const ROMAN = String.raw`(?:\s*\((?:i{1,3}|I{1,3})\))`;
const NUM = String.raw`\d{3}(?:(?:\.\d{1,2})+|\.?\s\d(?:\.\d{1,2})+)${ROMAN}?`;
// Sub-article after a comma: "Art 273.3.3.1, 2.2 (ii)".
const SUB_NUM = String.raw`\d(?:\.\d{1,2})+${ROMAN}`;
const ART_WORD = String.raw`Art(?:icle)?s?\.?\s*:*\s*`;
// "Art 238.2.2 / 245.3", "Article 238.2.2, Article 245.3", "Articles 273 3.3.1 and 273 2.2.2 (i)".
const RULES_RE = new RegExp(
  String.raw`\(?(?:(?:${ART_WORD})?${NUM}|${ART_WORD}\d{3}(?![\d.]))(?:\s*(?:,|/|&|-|and|\.)?\s*(?:${ART_WORD})?(?:${NUM}|${SUB_NUM}))*\)?`, 'gi');
// Article prefix left without a usable number ("Article 38.2.1" typo).
const ART_LEFTOVER = new RegExp(String.raw`\b${ART_WORD}(?=\d)`, 'gi');
// Judging / jump-off codes printed after the article.
const CODE_RE = /(?<![\w.])(?:IJO\*?|AM\s?[1-9]|A\s?[1-9]|Table\s+[A-C])(?!\w|\.\d)\*?/gi;

// "Kindly sponsored by X", "presented by X" → sponsor X (to end of name).
const SPONSOR_CLAUSE = /[\s.,-]*\b(?:Kind\w*\s+|Proudly\s+)?(?:sponsor\w*|presented)\s+by\s+(.+)$/i;
// "… Series in conj with CSJ Horsetrucks 1.10-1.20" → co-sponsor.
const CONJ_CLAUSE = /\s+in\s+conj(?:unction)?\.?\s+with\s+(.+?)(?=\s+\d|\s*\*|$)/i;
// Remarks that are not part of the class: "(this class is part of …)",
// "*Hussey Paint & Panel South Island Series*", "WINNERS RUG", "INCLUDES …".
const REMARKS = [
  /\s*\*[^*]+\*/g,
  /\s*\((?![^)]*\bphase\b)[^)]*\)/gi,
  /[\s.]*\bwinners?\s+rugs?\b/gi,
  /[\s.]*\bincludes\b.*$/i,
  /[\s.]*\b(?:as\s+)?per\s+series\s+conditions\.?/gi,
  /[\s.]*\b(?:part\s+of|also\s+a|round\s+\d+:)\s.*$/i,
  // "1.30m & 1.40m will be run in conjunction …": keep the class height before it.
  /\s+(?:\S+\s+){0,3}will\s+be\s+run\b.*$/i,
  /\s+highest\s+placed?\b.*$/i,
  // A second sentence is a remark: "Premier League. All clears go through".
  /\.\s+\S.*$/,
];

// Words a class name starts with. Text before the first one is a sponsor.
const CORE = /\b(?:intro\w*|intcutory|introcutory|intoductory|open|horses?|pony|ponies|hacks?|junior|amateur|pro[\s-]?am(?:ateur)?|young|cat(?:egory)?\s*[a-e]\b|[0-9][\s-]*(?:y\.?o\.?|years?)\b|grand\s+prix|mini[\s-]?prix|champion\w*|welcome|stakes|novice|equitation|speed|accumulator|puissance|derby|ladies|masters|veterans?|children|tertiary|premier\s+league|south\s+island|north\s+island|riders?\s+choice|emerging\s+stars|interschools?|futurity|(?:\d+(?:\.\d+)?\s*(?:cm|m))|1\.\d\d?)\b/i;
// Sponsor names that contain a CORE word ("Dunstan Horsefeeds" is fine,
// "Still Waters Sport Horses" is not) — matched before the CORE search.
const SPONSOR_WITH_CORE = /^(?:[\w&'.-]+\s+){0,3}(?:(?:sport|performance)\s+horses?|horse\s*feeds?|horse\s+business)\b/i;
// Words that always belong to the class, never to a sponsor: rider
// categories and heights. A sponsor clause that runs into one of them
// ("in conj with River Gorge Cottages Amateur Rider Series", "sponsored by
// Jumps Ltd 1.20m") ends there and the rest stays in the name.
const CLASS_WORDS = /\b(?:amateur|pro[\s-]?am(?:ateur)?|junior|pony|ponies|young\s+(?:horse|rider)s?|children|ladies|masters|veterans?|novice|intro\w*|grand\s+prix|mini[\s-]?prix|\d+(?:\.\d+)?\s*cm\b|\d(?:\.\d{1,2})?\s*m\b|1\.\d\d?(?:\s*-\s*1\.\d\d?)?)/i;
function splitSponsor(text) {
  const at = text.search(CLASS_WORDS);
  if (at < 0) return { sponsor: text, keep: '' };
  return { sponsor: text.slice(0, at), keep: text.slice(at) };
}

// Leading class number, unless it is part of the class ("5 Year Old …", "2 Phase").
const LEAD_NUMBER = /^(\d{1,4})\s+(?!(?:-?\s*y\.?o\b|-?\s*years?\b|phase\b|bar\b))/i;

const squash = (s) => s.replace(/\s+/g, ' ').trim();
// Separators stranded by a removal: "1.10m : 2 Phase", "Open Horse 1.10m -".
const tidy = (s) => squash(s
  .replace(/\s+[,:;.]\s+/g, ' ')
  .replace(/\s+-\s*-\s+/g, ' - ')
  .replace(/^[\s\-–:;,.]+|[\s\-–:;,.]+$/g, ''));

function isAllCapsWord(w) {
  return w.length > 1 && /[A-Z]/.test(w) && w === w.toUpperCase() && /^[A-Z0-9&'.-]+$/.test(w);
}

// Leading ALL-CAPS run of 2+ words before mixed-case text ("HORSE BUSINESS
// Introductory Pony") is a sponsor, unless every word is a class word ("PRO AM Rider").
function capsSponsor(s) {
  const words = s.split(' ');
  let n = 0;
  while (n < words.length && isAllCapsWord(words[n])) n++;
  if (n < 2 || n >= words.length || n > MAX_PREFIX_WORDS) return null;
  const run = words.slice(0, n);
  if (run.every((w) => CORE.test(w) || /^(?:AM|PRO|SI|NI|NZ)$/.test(w))) return null;
  return { sponsor: run.join(' '), rest: words.slice(n).join(' ') };
}

function prefixSponsor(s) {
  const known = s.match(SPONSOR_WITH_CORE);
  if (known) return { sponsor: known[0].trim(), rest: s.slice(known[0].length).trim() };
  const caps = capsSponsor(s);
  if (caps) return caps;
  const at = s.search(CORE);
  if (at <= 0) return null;
  const pre = s.slice(0, at).trim();
  if (!pre || pre.split(' ').length > MAX_PREFIX_WORDS || /^\d+$/.test(pre)) return null;
  return { sponsor: pre, rest: s.slice(at) };
}

function cleanClassName(raw) {
  const original = squash(String(raw ?? ''));
  // "Series.1.10-1.20m" → "Series 1.10-1.20m"
  let s = original.replace(/([a-z])\.(\d)/gi, '$1 $2');
  let classNumber = null;
  const sponsors = [];
  const rules = [];

  const lead = s.match(LEAD_NUMBER);
  if (lead && lead[0].length < s.length) {
    classNumber = Number(lead[1]);
    s = s.slice(lead[0].length);
  }
  s = s.replace(RULES_RE, (m) => { rules.push(m.trim().replace(/^\((.*)\)$/, '$1')); return ' '; })
    .replace(ART_LEFTOVER, ' ')
    .replace(CODE_RE, (m) => { rules.push(m.trim()); return ' '; });
  s = squash(s);
  const clause = s.match(SPONSOR_CLAUSE);
  if (clause) {
    const { sponsor, keep } = splitSponsor(clause[1].replace(/\(.*$/, ''));
    if (tidy(sponsor)) sponsors.push(tidy(sponsor));
    s = `${s.slice(0, clause.index)} ${keep}`;
  }
  const conj = s.match(CONJ_CLAUSE);
  if (conj) {
    // "in conj with River Gorge Cottages Amateur Rider Series": the sponsor
    // ends where the class words start, and those words stay in the name.
    const { sponsor, keep } = splitSponsor(conj[1]);
    if (tidy(sponsor)) sponsors.push(tidy(sponsor));
    s = `${s.slice(0, conj.index)} ${keep}${s.slice(conj.index + conj[0].length)}`;
  }
  for (const re of REMARKS) s = s.replace(re, ' ');
  s = tidy(s);
  const pre = prefixSponsor(s);
  // Keep the prefix when only a height would be left ("Phase 1 - Pegasus
  // Style Phase, 70cm" must not become "70cm").
  if (pre && pre.rest.length >= MIN_NAME && !/^\d+(?:\.\d+)?\s*c?m$/i.test(pre.rest.trim())) {
    // A stray mark before the name ("*Open Pony …") is not a sponsor.
    if (/[a-z0-9]/i.test(pre.sponsor)) sponsors.unshift(tidy(pre.sponsor));
    s = pre.rest;
  }
  s = tidy(s.replace(/\(\s*([^)]*phase[^)]*)\)/i, '$1'));
  // Nothing sensible left (e.g. a bare "40"): keep the original text.
  const name = s.length >= MIN_NAME ? s : original;
  return {
    name: name.slice(0, MAX_NAME),
    raw_name: original,
    sponsor: sponsors.filter(Boolean).join(' / ') || null,
    class_number: classNumber,
    rules: rules.length ? rules.join(' ') : null,
  };
}

// Import Assistant records: clean class_name in place, keep the original in
// class_raw. class_raw is set on every row, so the import never cleans a
// name again (rows carrying it were cleaned before or edited by an admin).
function cleanRecordClassNames(records) {
  for (const r of records || []) {
    if (!r || r.class_raw || !r.class_name) continue;
    const c = cleanClassName(r.class_name);
    r.class_raw = c.raw_name;
    r.class_name = c.name;
    if (c.sponsor) r.class_sponsor = c.sponsor;
    if (c.rules) r.class_rules = c.rules;
    if (c.class_number !== null && !r.class_no) r.class_no = String(c.class_number);
  }
  return records;
}

const MAX_CLASS_NUMBER = 99999;
const toClassNumber = (v) => {
  const n = Number(String(v ?? '').trim());
  return String(v ?? '').trim() && Number.isInteger(n) && n >= 0 && n <= MAX_CLASS_NUMBER ? n : null;
};

// One import row's class. Rows from the Import Assistant carry the original
// title in class_raw and their class_name is final (possibly edited by an
// admin in the review table). Rows without it (plain CSV) are cleaned here.
function importClassParts(name, { raw, sponsor, number, rules } = {}) {
  const given = squash(String(name ?? ''));
  const extra = { sponsor: sponsor || null, class_number: toClassNumber(number), rules: rules || null };
  if (!given) return { name: '', raw_name: '', ...extra };
  if (raw) return { name: given.slice(0, MAX_NAME), raw_name: squash(raw), ...extra };
  const c = cleanClassName(given);
  return {
    ...c,
    sponsor: extra.sponsor || c.sponsor,
    class_number: extra.class_number ?? c.class_number,
    rules: extra.rules || c.rules,
  };
}

module.exports = { cleanClassName, cleanRecordClassNames, importClassParts };
