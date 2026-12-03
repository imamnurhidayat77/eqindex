// Deterministic parser for EvoEvents results PDFs (Show Jumping Waitemata,
// Float Factory, … — same platform layout). The browser extracts the PDF
// line-aware (see web/app/admin/assistant/page.jsx pickFile): table rows
// survive as lines, class sections carry Hide/View-full + Sponsored-by
// markers, and lone rider-column fragments keep a tab prefix when the
// header geometry allows it. Anything unparsed falls through to the AI
// mapper (lib/ai.js).

const STATUS_WORD = {
  E: 'eliminated', EL: 'eliminated', ELIM: 'eliminated',
  R: 'retired', RET: 'retired',
  W: 'withdrawn', WD: 'withdrawn', NS: 'withdrawn',
  DQ: 'disqualified',
};

// Timetable rows (ignored, only counted): carry day/time/entries markers
// a results title never has.
const TIMETABLE_MARK = /\b(Sat|Sun)\b|out of|Finished|\(Planned\)|Scheduled|\bRING\b|Locn|Discipline/i;
// Rules-number, with or without the Art prefix (Article/Art:/Art238 and
// the spaced "Art 238 2.1" all seen). Bare 3-digit numbers also match —
// the Hide/Sponsored evidence + non-row guards below keep it precise.
// "Article 38.2.1" (a typo for 238.2.1) seen live at Feilding: two digits
// count only right after "Art…".
const RULES_NUM = /(?:Art\w*\s*:?\s*)?\d{3}(?:\.\d)?(?:\.\d)?|\bArt\w*\s*:?\s*\d{2}\.\d/i;
// A bare "12  Hide  View full" line after a title carries the class number.
// Newer exports print just "277  Hide" (no "View full").
// A course-map link may sit between them: "45  SJ map  Hide".
const HIDE_LINE = /^\d*\s*(?:SJ map\s+)?Hide(\s+View full|\s*$)/i;
// Title line that ends in its own section marker: "… Art 238.2.2  ✓  Approved  Hide".
const HIDE_END = /\sHide(\s+View full)?\s*$/i;
// Approval badge newer exports put after the title ("✓  Approved").
const APPROVED_TAIL = /\s+✓?\s*Approved\s*$/i;
// Web-page exports ("FIRST ROUND / FINAL ROUND" tables) print round 2 in
// the same row: place, time, time pen, jump pen, total for round 1, then
// "Rnd 1 Place, Rnd 2 Time, Rnd 2 TP, Rnd 2 JP, Rnd 2 Total".
const ROUND1_RESULT_COLS = 5;
const ROUND2_ROW_NUMS = 10;
// One per class that has results in web-page exports — the safety gate
// compares this count with the classes actually parsed.
const RESULTS_APPROVED = /Results approved/gi;
const RESULTS_APPROVED_LINE = /Results approved/i;
// Lines only a class title carries (rules article, section marker, approval
// badge) — never a result row, sponsor line or judge line.
const TITLEISH = /\sHide\s*$|✓\s*Approved\b|\bArt\w*\s*:?\s*\d{3}|\b\d{3}\.\d\.\d/i;
// Two Titlecase words, neither shouty — very likely a person's name.
const PERSON_LIKE = /^[A-Z][a-z'-]+ [A-Z][a-z'-]+$/;

function looksEvoEvents(text) {
  const t = String(text || '');
  return /Back No/i.test(t) && (RULES_NUM.test(t) || /Hide\s+View full/i.test(t));
}

function num(v) {
  if (v === undefined || v === null) return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

// PDF text artefacts inside a result row (seen live, Nov 2026):
//  - the prize-money icon prints as a lone "$" between horse and rider
//    ("Centaire Max  $  Kathryn Loiselle"), read as the rider;
//  - a macron vowel is split out of its word ("Golden P  ā  ua"), giving
//    horse "Golden P" and rider "ā".
const MACRON = 'āēīōūĀĒĪŌŪ';
function cleanPdfLine(line) {
  // NFC first: some prints split "ā" into "a" + a combining macron (Wanganui "Golden Pāua").
  return String(line).normalize('NFC')
    .replace(/(^|\s)\$(?=\s|$)/g, '$1')
    .replace(new RegExp(`(\\p{L})[ \\t]{2,}([${MACRON}])[ \\t]{2,}(\\p{Ll})`, 'gu'), '$1$2$3')
    .replace(new RegExp(`(\\p{L})[ \\t]{2,}([${MACRON}])(?=[ \\t]{2,}|$)`, 'gu'), '$1$2')
    .replace(new RegExp(`(^|[ \\t]{2,})([${MACRON}])[ \\t]{2,}(\\p{Ll})`, 'gu'), '$1$2$3');
}

function splitFields(line) {
  return String(line).split(/\s{2,}|\t/).map((s) => s.trim()).filter((s) => s !== '');
}

// A lone "." is an empty cell in some prints ("0  .  0", seen live at
// Waitemata): the cell between 0 penalties and a 0 total is 0, never NaN.
function cellNum(t) {
  return /^\.+$/.test(String(t)) ? 0 : Number(t);
}

function isNumericTok(t) {
  return /^[\d.]+$/.test(t) || STATUS_WORD[String(t).toUpperCase()] !== undefined;
}

// A number row starts with a back/draw number and carries at least two
// more result tokens (placing/time/penalties/status). A "13  Redcliffs
// G Six" style backNo+horse fragment has none, so it stays a fragment.
function isNumberRow(fields) {
  if (!fields.length || !/^\d+$/.test(fields[0])) return false;
  return fields.slice(1).filter(isNumericTok).length >= 2;
}

function parsePenalties(nums) {
  // [time_penalties, jump_penalties, total?] → faults = jump, tf = time.
  if (nums.length >= 2) return { faults: nums[1], time_faults: nums[0] };
  if (nums.length === 1) return { faults: nums[0], time_faults: 0 };
  return { faults: 0, time_faults: 0 };
}

function cleanTitle(raw) {
  let name = String(raw).trim().replace(/\s+/g, ' ');
  // Mid-line sponsor clause keeping the rules number:
  // "… 1.35 Sponsored by Auckland Show Jumping Art 238 2.2" → "… 1.35 Art 238 2.2".
  name = name.replace(/\s+(Kindly\s+)?Sponsor\w*(\s+by)?\s+(.+?)\s+((?:Art\w*\s*:?\s*)\d[\d.\s]*)$/i, ' $4');
  // Trailing sponsor clause: "… A5 Kindly Sponsored by Float Factory" → "… A5".
  name = name.replace(/\s+(Kindly\s+)?Sponsor\w*(\s+by)?\s.*$/i, '');
  name = name.replace(/\u2063/g, '');
  name = name.replace(/\s+Hide(\s+View full)?\s*$/i, '').replace(/\s+SJ (?:plan|map)\s*$/i, '')
    .replace(APPROVED_TAIL, '').trim();
  name = name.replace(/\s+Per Series Conditions\.?\s*$/i, '')
    .replace(/\s+As per series conditions\.?\s*$/i, '').trim();
  // Timetabled exports: "12:40  Property Brokers …" / "14:30  29  Mainland …".
  name = name.replace(/^(\d+\s+)?\d{1,2}:\d{2}\s+/, '$1');
  const lead = name.match(/^(\d+)\s+(.+)$/);
  if (lead) name = `${lead[1]} ${lead[2].trim()}`;
  return name;
}

// A class title: not timetable, not a row, with rules/Art evidence or a
// sponsor mention, plus a Hide/View-full neighbour (whose leading number
// is the class number). The neighbour may sit on the same line.
// "33  Hide  View full" / "2004  Hide": a class number with the Hide marker
// on its own line, the title on the line before or after.
const NUM_HIDE = /^\d+\s+Hide(\s+View full)?$/i;
// Marker joinTimedHide puts on a timetabled title it folded, so the title is
// taken even without rules words ("Practice Round - 80cm"). cleanTitle drops it.
const TIMED_TITLE = /^\d+\s{2}\u2063\S.*\sHide(\s+View full)?$/;

// Class title for a results table whose title line is in a layout
// isTitleBlock does not know: the title-like line itself, with its class
// number from the line before or after when that line is only a number
// (optionally with the Hide marker). '' when nothing usable is left.
function recoverTitle(lines, li) {
  let name = cleanTitle(lines[li].trim());
  if (!name || name.split(/\s+/).length < 2) return '';
  if (!/^\d+\s/.test(name)) {
    for (const near of [lines[li - 1], lines[li + 1]]) {
      const m = (near || '').trim().match(/^(\d+)(?:\s+(?:SJ (?:map|plan)\s+)?Hide(?:\s+View full)?)?$/i);
      if (m) { name = `${m[1]} ${name}`; break; }
    }
  }
  return name;
}

function isTitleBlock(lines, li) {
  const trimmed = lines[li].trim();
  if (!trimmed || trimmed.length < 12) return false;
  if (/^Sponsored by /i.test(trimmed) || /^CLASSES$/i.test(trimmed)) return false;
  if (TIMETABLE_MARK.test(trimmed)) return false;
  if (/Back No|RESULTS|FIRST ROUND/i.test(trimmed)) return false;
  if (/^No entries or results/i.test(trimmed)) return false;
  const f = splitFields(trimmed);
  if (isNumberRow(f)) return false;
  // Split titles: "33  Hide  View full" on the line before the title, or
  // "2004  Hide" right after a title without rules or sponsor words.
  const bareHide = (l) => NUM_HIDE.test((l || '').trim());
  if ((bareHide(lines[li - 1]) || bareHide(lines[li + 1])) && trimmed.split(/\s+/).length >= 3) return true;
  // Folded timetabled title (see joinTimedHide): "6  Practice Round - 80cm  Hide".
  if (TIMED_TITLE.test(trimmed)) return true;
  // "227" on its own line, then "Introductory Pony 80cm AM5 IJO  Hide  View full".
  if (/^\d+$/.test((lines[li - 1] || '').trim()) && HIDE_END.test(trimmed)
    && trimmed.replace(HIDE_END, '').trim().split(/\s+/).length >= 2) return true;
  if (!RULES_NUM.test(trimmed) && !/Sponsor/i.test(trimmed)
    && !/Series|Stakes|Championship|Futurity|Grand Prix|Mini-Prix/i.test(trimmed)) return false;
  // A bare "18  Sponsored by GJ Gardner" overflow line is not a title:
  // without rules evidence the core must carry real words.
  if (!RULES_NUM.test(trimmed)) {
    const core = trimmed.replace(/^\d+\s+/, '').replace(/^Sponsor\w*(\s+by)?\s+/i, '')
      .replace(/\s+Sponsor\w*(\s+by)?.*$/i, '')
      .replace(/\s+Hide\s+View full\s*$/i, '').trim();
    if (core.split(/\s+/).filter(Boolean).length < 3) return false;
  }
  // Same-line sponsor mention is sufficient evidence (timetable sponsor
  // lines always carry day/entries markers and are excluded above).
  if (/Sponsor/i.test(trimmed) && !/^Sponsored by /i.test(trimmed)) return true;
  if (/Hide\s+View full/i.test(trimmed) || HIDE_END.test(trimmed)) return true;
  for (let k = 1; k <= 4; k++) {
    if (HIDE_LINE.test((lines[li + k] || '').trim())) return true;
  }
  return false;
}

// Timetabled exports put the start time next to the class number:
// "9:20  1  Hide", "14:41  6" + "\tHide", or "2" + "10:42  Hide". Fold each
// into the plain "<no>  Hide" line the title rules know.
function joinTimedHide(lines) {
  const out = [];
  const T = '\\d{1,2}:\\d{2}';
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    const nxt = (lines[i + 1] || '').trim();
    let m = t.match(new RegExp(`^${T}\\s+(\\d+)\\s+(?:SJ (?:plan|map)\\s+)?(Hide(?:\\s+View full)?)$`, 'i'));
    if (m) { out.push(`${m[1]}  ${m[2]}`); continue; }
    m = t.match(new RegExp(`^${T}\\s+(\\d+)$`));
    if (m && /^Hide(\s+View full)?$/i.test(nxt)) { out.push(`${m[1]}  ${nxt}`); i++; continue; }
    m = t.match(/^(\d+)$/);
    const h = nxt.match(new RegExp(`^${T}\\s+(Hide(?:\\s+View full)?)$`, 'i'));
    if (m && h) { out.push(`${m[1]}  ${h[1]}`); i++; continue; }
    // Whole title on the timed line, its number on the line before or in it:
    // "11:00  6  Practice Round - 80cm  Hide", "11" + "15:15  Practice Round - 1.20m  Hide",
    // "15:00  30" + "ClipMyHorse … World Cup … Hide" (Great Lake Taupo 2026).
    const TITLE_HIDE = '(\\S.*?\\s+Hide(?:\\s+View full)?)';
    let tm = t.match(new RegExp(`^${T}\\s+(\\d+)\\s+${TITLE_HIDE}$`, 'i'));
    if (tm) { out.push(`${tm[1]}  \u2063${tm[2]}`); continue; }
    tm = nxt.match(new RegExp(`^${T}\\s+${TITLE_HIDE}$`, 'i'));
    if (m && tm) { out.push(`${m[1]}  \u2063${tm[1]}`); i++; continue; }
    m = t.match(new RegExp(`^${T}\\s+(\\d+)$`));
    tm = nxt.match(new RegExp(`^${TITLE_HIDE}$`, 'i'));
    if (m && tm && !/^\d+\s/.test(nxt)) { out.push(`${m[1]}  \u2063${tm[1]}`); i++; continue; }
    out.push(lines[i]);
  }
  return out;
}

// The EvoEvents site menu bar, printed again at a page break. Seen live
// (Manawatu A&P 2026) between a class title and its "Results approved" line,
// where it made the reader think the title was missing.
const SITE_MENU_LINE = /^Events\s+Series\s+Join a Club\b.*\bLog\s*out$/i;

function parseEvoEvents(text) {
  const src = String(text || '');
  const rawLines = joinTimedHide(src.split(/\r?\n/).map(cleanPdfLine).filter((l) => !SITE_MENU_LINE.test(l.trim())));
  const hasTabs = /^\t/m.test(src);
  const records = [];
  let dropped = 0;
  let ambiguous = 0;
  const warnings = [];
  const classSizes = new Map();

  let classesExpected = 0;
  const headMatch = src.match(/(\d+)\s*classes/);
  if (headMatch) classesExpected = parseInt(headMatch[1], 10);

  let inResults = false;
  let mode = null; // 'single' | 'double'
  let round2Cols = false; // header carries "Rnd 2 Time …" columns
  let titleTail = false; // just after a title: skip until the table header
  let currentTitle = null;
  let titlesDetected = 0;
  // Rows emitted under a title whose own "Results approved" marker never
  // came (e.g. an empty class swallowing the next class's rows).
  let approvedForTitle = false;
  let titleClosed = false; // "No entries or results" seen for this title
  // Structural misfile signal (works with or without approval markers):
  // after a class has rows, a title-like line that was NOT taken as a title
  // and then a new results table = a class we failed to recognise.
  let rowsInClass = 0;
  let titleishSinceRows = false;
  let missedSections = 0;
  // Title-like line seen after a class's rows (TITLEISH but not a layout
  // isTitleBlock knows). When a new results table follows, it is taken as
  // that table's class title instead of blocking the whole file.
  let lastTitleish = null;
  const recovered = [];
  // Approval markers not directly after a recognised title: a title was missed.
  let strayApprovals = 0;
  let hideMarkers = 0;
  let orphans = []; // rows parsed before any title (assigned to next title)
  let pendH = [], pendR = [], pendSingles = [];
  // Pending row awaiting trailing name fragments (single-frag lines right
  // after its number row extend it; anything else closes it).
  let pendingRow = null;
  let trailSide = null; // 'horse' | 'rider' | 'alt'
  let linesSinceFlush = 99;

  const finalizePending = () => {
    if (pendingRow && (!pendingRow.horse_name || !pendingRow.rider_name)) {
      const ix = records.indexOf(pendingRow);
      if (ix >= 0) records.splice(ix, 1);
      const ox = orphans.indexOf(pendingRow);
      if (ox >= 0) orphans.splice(ox, 1);
      dropped++;
    }
    pendingRow = null;
    trailSide = null;
    linesSinceFlush = 99;
  };

  const flushOrphans = (title) => {
    for (const r of orphans) {
      r.class_name = title;
      records.push(r);
      classSizes.set(title, (classSizes.get(title) || 0) + 1);
    }
    orphans = [];
  };

  const emit = (rec) => {
    rec.approvedTitle = approvedForTitle; // temp: resolved after the loop
    rowsInClass++;
    titleishSinceRows = false;
    if (currentTitle) {
      rec.class_name = currentTitle;
      records.push(rec);
      classSizes.set(currentTitle, (classSizes.get(currentTitle) || 0) + 1);
    } else {
      orphans.push(rec);
    }
  };

  // Merge pair-derived fragments + a number row's own name fields.
  // texts: non-numeric fields after backNo (0-2: horse and/or rider).
  const mergeNames = (texts) => {
    const pool = pendSingles.splice(0);
    let horse = pendH.join(' ').trim();
    let rider = pendR.join(' ').trim();
    // Single-mode rows are complete lines: stray pair fragments must not
    // corrupt them — count and drop instead.
    if (mode === 'single' && texts.length >= 2 && (horse || rider)) {
      ambiguous += pendH.length + pendR.length;
      horse = ''; rider = '';
    }
    pendH = []; pendR = [];
    if (texts.length >= 2) {
      horse = [horse, texts[0]].join(' ').trim();
      rider = [rider, texts[1]].join(' ').trim();
      if (pool.length) ambiguous += pool.length;
    } else if (texts.length === 1) {
      const t = texts[0];
      if (horse && !rider) rider = [pool.join(' '), t].join(' ').trim();
      else if (rider && !horse) horse = [horse, t, pool.join(' ')].join(' ').trim();
      else if (!horse && !rider) {
        // Lone name field: a person-like "Anya Wade" is the rider, a
        // "Aria GNZ" the horse; the pool fills the other side.
        if (PERSON_LIKE.test(t)) rider = [pool.join(' '), t].join(' ').trim();
        else horse = [t, pool.join(' ')].join(' ').trim();
      } else {
        horse = [horse, t].join(' ').trim();
        if (pool.length) ambiguous += pool.length;
      }
    } else {
      const h = horse ? [horse] : [], r = rider ? [rider] : [];
      pool.forEach((frag, idx) => { (idx % 2 === 0 ? h : r).push(frag); });
      horse = h.join(' ').trim();
      rider = r.join(' ').trim();
    }
    return { horse_name: horse || null, rider_name: rider || null };
  };

  // Single-item digit-led lines ("3  Tennessee  Hannah  1  64.01 …"):
  // positional parse, names split 1/1 or 2/2, else pooled.
  const parseFlatRow = (line) => {
    const toks = line.trim().split(/\s+/);
    if (!/^\d+$/.test(toks[0] || '') || toks.length < 6) return null;
    let end = toks.length;
    const trailStatus = [];
    while (end > 1 && STATUS_WORD[String(toks[end - 1]).toUpperCase()] !== undefined) {
      trailStatus.unshift(toks[end - 1]);
      end--;
    }
    while (end > 1 && /^[\d.]+$/.test(toks[end - 1])) end--;
    const nums = toks.slice(end, end + (toks.length - end - trailStatus.length)).map(cellNum);
    const middle = toks.slice(1, end);
    if (middle.some((t) => isNumericTok(t))) return null;
    if (!trailStatus.length && nums.length < 2) return null;
    let texts = [];
    if (middle.length === 2) texts = [middle[0], middle[1]];
    else if (middle.length === 4) texts = [`${middle[0]} ${middle[1]}`, `${middle[2]} ${middle[3]}`];
    else if (middle.length === 1) texts = middle;
    else return null;
    return { texts, nums, flatStatus: trailStatus.length ? STATUS_WORD[String(trailStatus[0]).toUpperCase()] : null };
  };

  const takeTitle = (titleText) => {
    finalizePending();
    currentTitle = titleText;
    titlesDetected++;
    approvedForTitle = false;
    titleClosed = false;
    rowsInClass = 0;
    titleishSinceRows = false;
    flushOrphans(titleText);
    pendH = []; pendR = []; pendSingles = [];
    titleTail = true;
  };

  for (let li = 0; li < rawLines.length; li++) {
    const line = rawLines[li];
    if (!line.trim()) continue;
    const trimmed = line.trim();
    if (/Hide\s+View full/i.test(trimmed)) hideMarkers++;
    if (/^No entries or results/i.test(trimmed)) {
      approvedForTitle = false;
      titleClosed = true;
    } else if (RESULTS_APPROVED_LINE.test(trimmed)) {
      if (titleTail && !titleClosed && currentTitle) approvedForTitle = true;
      else strayApprovals++;
    }

    // Section boundaries.
    if (/PRELIMINARY TIMETABLE|ARENA TIMETABLES|Timetable for |Live Scoring/i.test(trimmed)) {
      finalizePending();
      inResults = false; mode = null; titleTail = false;
      pendH = []; pendR = []; pendSingles = [];
      continue;
    }
    if (/^(Contact|About|Unsubscribe|Terms of Service|Privacy|Cookie|OUR SPONSORS)/i.test(trimmed)
      || /EvoEvents\. All rights|What should we build/i.test(trimmed)) {
      finalizePending();
      inResults = false; mode = null; titleTail = false;
      continue;
    }
    // Show hunter tables (scored, no faults or times) are not show jumping
    // results: skip their rows until the next show jumping table.
    if (/SHOW HUNTER RESULTS|^Back No\s.*\bSH Results\b/i.test(trimmed)) {
      finalizePending();
      inResults = false; mode = null; titleTail = false;
      titleishSinceRows = false;
      pendH = []; pendR = []; pendSingles = [];
      continue;
    }
    // "No entries or results to show for this class yet." is an empty class,
    // not a results table (Brookby 2026: five empty waitlist classes).
    const emptyClass = /^No entries or results/i.test(trimmed);
    if (emptyClass) { titleishSinceRows = false; continue; }
    if (/RESULTS|FIRST ROUND|Back No/i.test(trimmed)) {
      if (rowsInClass > 0 && titleishSinceRows) {
        const guess = lastTitleish ? recoverTitle(rawLines, lastTitleish) : '';
        if (guess) { takeTitle(guess); recovered.push(guess); titleTail = false; } else missedSections++;
      }
      titleishSinceRows = false;
    }
    if (/RESULTS|FIRST ROUND/i.test(trimmed) && !/Back No/i.test(trimmed)) {
      finalizePending();
      inResults = true;
      titleTail = false;
      if (/FIRST ROUND/i.test(trimmed)) mode = 'double';
      continue;
    }
    if (/Back No/i.test(trimmed)) {
      finalizePending();
      inResults = true;
      titleTail = false;
      mode = /Rnd 1|JO Time/i.test(trimmed) ? 'double' : 'single';
      // Newer exports say "Rnd 2 Time …", older ones "JO Time …" (also for
      // two-phase classes); both have the same columns.
      round2Cols = /Rnd 2 Time|JO Time/i.test(trimmed);
      pendH = []; pendR = []; pendSingles = [];
      continue;
    }

    // Class title (works inside and outside results: the first title of
    // the day prints before its RESULTS block, after the timetable).
    const isTitle = isTitleBlock(rawLines, li);
    if (!isTitle && rowsInClass > 0 && TITLEISH.test(trimmed)) { titleishSinceRows = true; lastTitleish = li; }
    if (isTitle) {
      let raw = trimmed;
      if (/^[-–]\s/.test(trimmed) && li > 0) {
        const prev = (rawLines[li - 1] || '').trim();
        if (prev && !TIMETABLE_MARK.test(prev) && !/Back No|RESULTS/i.test(prev)) raw = `${prev} ${trimmed}`;
      }
      let name = cleanTitle(raw);
      // Newer exports print the class number on its own line BEFORE a title
      // that ends in "Hide" ("276" / "JAN DAVIS … ✓ Approved  Hide").
      const prevLine = (rawLines[li - 1] || '').trim();
      if (!/^\d+\s/.test(name) && HIDE_END.test(trimmed) && /^\d+$/.test(prevLine)) name = `${prevLine} ${name}`;
      // "33  Hide  View full" on the line before the title.
      const prevNum = prevLine.match(NUM_HIDE) && prevLine.match(/^(\d+)/);
      if (!/^\d+\s/.test(name) && prevNum) name = `${prevNum[1]} ${name}`;
      for (let k = 1; k <= 3; k++) {
        const nxt = (rawLines[li + k] || '').trim();
        const mNum = nxt.match(/^(\d+)\s*((?:SJ map\s+)?Hide.*)?$/i);
        if (mNum && !/^\d+\s/.test(name)) {
          name = `${mNum[1]} ${name}`;
          li += k;
          if (/^Hide\s+View full$/i.test((rawLines[li + 1] || '').trim())) li++;
          break;
        }
        // "5  Wrightsons Real Estate  Hide  View full": sponsor overflow
        // carrying the class number + Hide marker — take the number but
        // don't consume the line (titleTail skips it next). Same when the
        // Hide marker sits on the following line ("18  Sponsored …").
        const mOverflow = nxt.match(/^(\d+)\b/);
        if (mOverflow && !/^\d+\s/.test(name)
          && (/Hide\s+View full/i.test(nxt) || HIDE_LINE.test((rawLines[li + k + 1] || '').trim()))) {
          name = `${mOverflow[1]} ${name}`;
          break;
        }
        if (!/^(\d+)?\s*$/.test(nxt) && k > 1) break;
      }
      takeTitle(name);
      continue;
    }
    if (!inResults) continue;
    if (titleTail) continue; // sponsor overflow, class number, Hide lines…
    if (/^CLASSES$/i.test(trimmed) || /^Hide\s+View full$/i.test(trimmed)
      || /^Sponsored by /i.test(trimmed) || /^No entries or results/i.test(trimmed)) {
      continue;
    }
    if (/^\d+$/.test(trimmed)) continue; // stray class numbers
    if (NUM_HIDE.test(trimmed)) continue; // "33  Hide  View full" next to a title

    const tabbed = /^\t/.test(line);
    const fields = splitFields(line);

    const handleRow = (texts, nums, flatStatus, round2Status = null) => {
      const names = mergeNames(texts);
      let status = flatStatus || null;
      if (!status) {
        for (const f of texts) {
          const w = STATUS_WORD[String(f).toUpperCase()];
          if (w) { status = w; break; }
        }
      }
      const rec = { ...names };
      // Placing is an official fact: a retired/withdrawn rider can still be
      // classified (e.g. 2nd after retiring in the jump-off), so keep it
      // alongside the status instead of nulling it.
      if (status) rec.status = status;
      if (nums.length) {
        rec.placing = nums[0];
        if (rec.placing === 0) rec.placing = null;
      }
      if (!status) {
        rec.time = nums.length > 1 ? nums[1] : null;
        Object.assign(rec, parsePenalties(nums.slice(2, 5)));
        if (mode === 'double' && nums.length > 5) rec.format = 'Jump-off';
        if (round2Cols && !round2Status && nums.length === ROUND2_ROW_NUMS) {
          rec.round2_time = nums[6];
          // "Rnd 2 Total" can carry the round-1 penalties too (two-phase
          // classes print the running total), so take TP + JP of round 2.
          rec.round2_faults = nums[7] + nums[8];
        }
      }
      // Eliminated/retired in round 2 only: the round-1 result and official
      // placing stand; the round-2 outcome is kept as a note.
      if (round2Status) rec.notes = `Round 2: ${round2Status}`;
      linesSinceFlush = 0;
      if (!rec.horse_name || !rec.rider_name) {
        const hasHorse = !!rec.horse_name, hasRider = !!rec.rider_name;
        trailSide = hasHorse && !hasRider ? 'rider' : (!hasHorse && hasRider ? 'horse' : 'alt');
        emit(rec);
        pendingRow = rec;
      } else {
        trailSide = null;
        emit(rec);
        pendingRow = null;
        linesSinceFlush = 99;
      }
    };

    if (isNumberRow(fields)) {
      const rest = fields.slice(1);
      const texts = rest.filter((f) => !isNumericTok(f));
      const nums = rest.filter((f) => /^[\d.]+$/.test(f)).map(cellNum);
      // A status code (R/E/W/DQ) sitting in its own column isNumericTok but
      // not numeric — without this it would be silently dropped and the row
      // misread as finished.
      const resultToks = rest.filter(isNumericTok);
      const statusAt = resultToks.findIndex((f) => STATUS_WORD[String(f).toUpperCase()]);
      const rowStatus = statusAt >= 0 ? STATUS_WORD[String(resultToks[statusAt]).toUpperCase()] : null;
      if (round2Cols && statusAt >= ROUND1_RESULT_COLS) handleRow(texts, nums, null, rowStatus);
      else handleRow(texts, nums, rowStatus);
      continue;
    }
    const flat = fields.length <= 1 ? parseFlatRow(line) : null;
    if (flat) {
      handleRow(flat.texts, flat.nums, flat.flatStatus);
      continue;
    }
    if (fields.length <= 1 && /^\s*\d+\s+\S/.test(line)
      && line.trim().split(/\s+/).filter(isNumericTok).length >= 4) {
      // Digit-led line with plenty of numbers that no rule could place —
      // count it as lost rather than leaking its words into other rows.
      dropped++;
      continue;
    }

    // Fragment line (wrapped horse/rider names).
    linesSinceFlush++;
    if (pendingRow && trailSide && linesSinceFlush <= 3) {
      if (tabbed) {
        pendingRow.rider_name = `${pendingRow.rider_name || ''} ${trimmed}`.trim();
      } else if (fields.length >= 2) {
        let [left, right] = [fields[0], fields.slice(1).join('  ')];
        const bm = left.match(/^(\d+)\s+(.+)$/);
        if (bm) left = bm[2];
        pendingRow.horse_name = `${pendingRow.horse_name || ''} ${left}`.trim();
        pendingRow.rider_name = `${pendingRow.rider_name || ''} ${right}`.trim();
      } else if (fields.length === 1) {
        const frag = fields[0];
        const bm = frag.match(/^(\d+)\s+(.+)$/);
        const val = bm ? bm[2] : frag;
        if (!hasTabs) {
          if (trailSide === 'horse') pendingRow.horse_name = `${pendingRow.horse_name || ''} ${val}`.trim();
          else if (trailSide === 'rider') pendingRow.rider_name = `${pendingRow.rider_name || ''} ${val}`.trim();
          else if (trailSide === 'alt') {
            pendingRow.rider_name = `${pendingRow.rider_name || ''} ${val}`.trim();
            trailSide = 'alt2';
          } else {
            pendingRow.horse_name = `${pendingRow.horse_name || ''} ${val}`.trim();
            trailSide = 'alt';
          }
        } else if (bm) {
          pendingRow.horse_name = `${pendingRow.horse_name || ''} ${val}`.trim();
        } else {
          ambiguous++;
          pendingRow = null;
          trailSide = null;
        }
      }
      continue;
    }
    if (pendingRow) finalizePending();

    if (tabbed) {
      pendR.push(trimmed);
    } else if (fields.length >= 2) {
      let [left, right] = [fields[0], fields.slice(1).join('  ')];
      const bm = left.match(/^(\d+)\s+(.+)$/);
      if (bm && !isNumberRow(fields)) left = bm[2];
      pendH.push(left);
      if (right) pendR.push(right);
    } else if (fields.length === 1) {
      const frag = fields[0];
      const bm = frag.match(/^(\d+)\s+(.+)$/);
      // Column geometry (tab = rider) beats guessing; without tabs the
      // fragment pools for the next number row to resolve.
      if (bm) pendH.push(bm[2]);
      else if (hasTabs) pendH.push(frag);
      else pendSingles.push(frag);
    }
  }
  finalizePending();

  if (pendH.length || pendR.length || pendSingles.length) {
    ambiguous += pendH.length + pendR.length + pendSingles.length;
  }

  // Web-page exports escape apostrophes SQL-style ("Grace O''Leary"); names
  // are final only now (trailing fragments may extend them after emit).
  for (const r of records) {
    for (const k of ['horse_name', 'rider_name']) if (typeof r[k] === 'string') r[k] = r[k].replace(/''/g, "'");
  }

  // A narrow print cuts the right-hand columns: the second round loses its
  // jump penalties and running total (seen live: CD Spring Fling, Auckland).
  // A three-section table (Rnd 1, Rnd 2, jump-off) is wider than the page's
  // own scroll box, so no paper size helps (Egmont 2026 at A1). Such a class
  // is left out with a warning when it is not a series class. A cut series
  // class, or a cut table whose class is unknown, still blocks the file.
  const cutTitles = [];
  let cutUnknown = 0;
  {
    const titles = [...classSizes.keys()].sort((a, b) => b.length - a.length);
    let lastTitle = null;
    for (const l of rawLines) {
      const t = l.replace(/\s+/g, ' ').trim();
      const hit = titles.find((name) => t === name || t.startsWith(`${name} `));
      if (hit) lastTitle = hit;
      if (/^Back No\b.*\bRnd 1 Place\b/i.test(t) && !/(Rnd 2 Total|Final Total)\s*$/i.test(t)) {
        if (lastTitle && !cutTitles.includes(lastTitle)) cutTitles.push(lastTitle);
        else if (!lastTitle) cutUnknown++;
      }
    }
  }
  const isSeriesClass = (name) => seriesLike(name) || suggestSeriesKey(name) || youngHorseSeries(name);
  const cutSeries = cutTitles.filter(isSeriesClass);
  const cutLeftOut = cutTitles.filter((name) => !isSeriesClass(name));
  if (cutLeftOut.length && !cutSeries.length && !cutUnknown) {
    const out = new Set(cutLeftOut);
    let removed = 0;
    for (let i = records.length - 1; i >= 0; i--) {
      if (out.has(records[i].class_name)) { records.splice(i, 1); removed++; }
    }
    for (const name of cutLeftOut) classSizes.delete(name);
    warnings.push(`${cutLeftOut.length} class(es) left out because their results table is cut off on the right (${removed} rows, not a series class): ${cutLeftOut.join(' · ')}`);
  }
  const cutHeaders = cutSeries.length + cutUnknown + (cutSeries.length || cutUnknown ? cutLeftOut.length : 0);

  const classesFound = classSizes.size;
  if (dropped) warnings.push(`${dropped} row(s) skipped (missing class/rider/horse)`);
  if (ambiguous) warnings.push(`${ambiguous} name fragment(s) could not be paired confidently — check split names`);
  // The header class total includes empty and not-yet-run classes, so a
  // shortfall alone is not evidence of loss. Every class section carries a
  // Hide/View-full marker — warn only if some markers never became titles.
  if (titlesDetected < hideMarkers) {
    warnings.push(`found ${titlesDetected} of ~${hideMarkers} class sections — upload the missing days/rings separately or paste them`);
  } else if (classesExpected && classesFound < classesExpected - 4) {
    warnings.push(`timetable lists ~${classesExpected} classes but only ${classesFound} had rows (the rest may be empty or not yet run)`);
  }

  // Safety gate: a web-page export marks every class that has results.
  // Fewer parsed classes means rows were filed under the wrong class
  // (seen live: 4 of 30) — refuse rather than misfile.
  const resultsSections = (src.match(RESULTS_APPROVED) || []).length;
  const problems = [];
  if (missedSections) problems.push(`${missedSections} results table(s) sit under a class title I could not read`);
  // Every title came from the fallback: the layout is unknown, do not trust it.
  // Only titles that got rows matter: an empty class is never imported.
  const recoveredUsed = recovered.filter((t) => classSizes.has(t));
  if (recovered.length && recovered.length >= titlesDetected) problems.push('no class title was in a layout I know');
  else if (recoveredUsed.length) {
    warnings.push(`${recoveredUsed.length} class title(s) were in an unusual layout, check their names in review: ${recoveredUsed.slice(0, 6).join(' · ')}${recoveredUsed.length > 6 ? ' …' : ''}`);
  }
  if (strayApprovals) problems.push(`${strayApprovals} approved class section(s) did not match a class title`);
  const blocking = cutHeaders
    ? `${cutHeaders} results table(s) are cut off on the right: the second round's jump penalties and total are missing. Print the results page again in landscape at a smaller scale (the header must end with "Rnd 2 Total" or "Final Total"), then upload that file.`
    : problems.length
    ? `Parsed ${classesFound} classes, but ${problems.join(' and ')} — rows may be under the wrong class. Do not commit this file: send it to the EQIndex team (its layout is new to the reader) or ask the organiser for their official results PDF or CSV.`
    : null;

  // Web-page exports mark approved classes; elsewhere approval is unknown.
  const provisional = new Map();
  for (const r of records) {
    placeSecondRound(r); // "Rnd 2" is a jump-off or a Phase II by article
    if (resultsSections) {
      r.results_approved = r.approvedTitle;
      if (!r.approvedTitle) provisional.set(r.class_name, (provisional.get(r.class_name) || 0) + 1);
    }
    delete r.approvedTitle;
  }

  return {
    records, dropped, ambiguous, warnings, classesExpected, classesFound, resultsSections, blocking,
    provisional: [...provisional].map(([name, rows]) => ({ name, rows })),
  };
}

const { placeSecondRound } = require('./secondRound');
const { seriesLike, suggestSeriesKey, youngHorseSeries } = require('./seriesKeys');

module.exports = { parseEvoEvents, looksEvoEvents, isTitleBlock, joinTimedHide };
