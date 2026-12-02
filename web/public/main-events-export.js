/* Main Events → EQIndex results export (bookmarklet).
 *
 * main-events.com sits behind a Cloudflare bot check, so EQIndex cannot read
 * it from a server. An admin opens the show in their own browser and clicks
 * this bookmarklet: it reads the class pages (same site, same session, one at
 * a time), maps the results table to the EQIndex import CSV and downloads
 * main-events-<event>.csv. That file goes into Admin > Import Assistant and
 * then Results review like any other import.
 *
 * Works on a show's Classes page (reads every class it links to) or on one
 * class page (reads just that class). Admin > Import Assistant turns this
 * file into the bookmark link. Pure parts are exposed for the unit test
 * (web/lib/__tests__/main-events-export.test.mjs).
 */
(function (root) {
  var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  var STATUS = { E: 'E', EL: 'E', ELIM: 'E', R: 'R', RT: 'R', RET: 'R', W: 'W', WD: 'W', NS: 'W', DNS: 'W', DQ: 'DQ', DSQ: 'DQ' };
  // Faults bigger than this with a decimal part are a time typed into the faults column.
  var MAX_FRACTIONAL_FAULTS = 20;
  var CSV_COLUMNS = ['class_name', 'class_date', 'height_cm', 'horse_name', 'rider_name', 'placing', 'status',
    'faults', 'time', 'round2_faults', 'round2_time', 'jumpoff_faults', 'jumpoff_time', 'prize', 'sire', 'notes', 'source_url'];
  var VERSION = 'v12'; // shown in the status box, so a stale bookmark is easy to spot
  var DELAY_MS = 1500; // between class pages, to stay a polite visitor

  // Header cell → field. Main Events lets each show pick its columns, so map by name.
  function headerKey(text, title, nameSeen) {
    var h = String(text || '').toLowerCase().replace(/[^a-z0-9$]/g, '');
    var t = String(title || '').toLowerCase();
    if (h === 'name') {
      if (/rider/.test(t)) return 'rider_name';
      if (/horse|pony/.test(t)) return 'horse_name';
      return nameSeen ? 'rider_name' : 'horse_name';
    }
    if (h === 'horse' || h === 'pony' || h === 'horsepony') return 'horse_name';
    if (h === 'rider') return 'rider_name';
    if (h === 'sire') return 'sire';
    if (h === 'status') return 'entry_status';
    if (h === 'pl' || h === 'place' || h === 'placing' || h === 'pos') return 'placing';
    // Full classification (every finisher); "Pl" then only lists prize places.
    if (h === 'rank') return 'rank';
    // Some shows label the jump-off / phase 2 faults "TOT F" next to "JO T".
    if (h === 'totf' || h === 'totalf' || h === 'totfaults' || h === 'totalfaults') return 'total_faults';
    if (h === 'notes' || h === 'note' || h === 'comments') return 'notes';
    // Some showjumping classes only publish one "% Score" column, which holds the faults.
    if (h === 'score' || h === 'score%') return 'faults';
    if (h === '$pm' || h === 'pm' || h === 'prize' || h === 'prizemoney') return 'prize';
    var m = h.match(/^(r1|rd1|round1|ph1|phase1|r2|rd2|round2|ph2|phase2|jo|jumpoff)?(f|flt|flts|faults|pen|penalties|t|time)$/);
    if (!m) return null;
    var round = !m[1] || /1$/.test(m[1]) ? '' : (/^(jo|jumpoff)$/.test(m[1]) ? 'jumpoff_' : 'round2_');
    return round + (/^t/.test(m[2]) ? 'time' : 'faults');
  }

  function toNumber(v) {
    var s = String(v == null ? '' : v).trim().replace(/^\$/, '').replace(/,/g, '');
    if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
    return Number(s);
  }

  function statusCode(v) {
    var s = String(v || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
    return STATUS[s] || null;
  }

  // "24 Oct 2026" → "2026-10-24".
  function isoDate(v) {
    var m = String(v || '').match(/(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/);
    if (!m || !MONTHS[m[2].toLowerCase()]) return '';
    var mo = MONTHS[m[2].toLowerCase()], d = Number(m[1]);
    return m[3] + '-' + (mo < 10 ? '0' : '') + mo + '-' + (d < 10 ? '0' : '') + d;
  }

  // "1.10" → 110, "90cm" → 90. Ranges and words are left to the importer.
  function heightCm(v) {
    var s = String(v || '').trim().toLowerCase();
    var m = s.match(/^(\d(?:\.\d{1,2})?)\s*m?$/);
    if (m) return Math.round(Number(m[1]) * 100);
    m = s.match(/^(\d{2,3})\s*cm$/);
    return m ? Number(m[1]) : '';
  }

  // A faults cell that is really a time (same value as the time cell, or a
  // big number with decimals) — seen live at Northland, Labour Weekend 2026.
  function looksLikeTime(faults, time) {
    if (faults === null) return false;
    return (time !== null && faults === time && faults !== 0) || (faults % 1 !== 0 && faults > MAX_FRACTIONAL_FAULTS);
  }

  // Faults and time typed into each other's cells (time under "F", faults
  // under "T") — seen live at Northland, class 7 — or a time typed under "F"
  // with the time cell left empty (Northland class 14). Returns [faults, time].
  function unswap(faults, time) {
    var timeInFaults = faults !== null && faults % 1 !== 0 && faults > MAX_FRACTIONAL_FAULTS;
    var faultsInTime = time !== null && time % 1 === 0 && time < MAX_FRACTIONAL_FAULTS;
    if (timeInFaults && faultsInTime) return [time, faults];
    if (timeInFaults && time === null) return [null, faults];
    return [faults, time];
  }

  // One class: { title, info: {label: value}, headers: [{text, title}], rows: [[cell]] }
  // → { records, skipped, odd } in import-CSV field names.
  // url: the class page, kept on every row so review can link back to it.
  function parseClass(cls, url) {
    var keys = [], nameSeen = false;
    (cls.headers || []).forEach(function (h) {
      var k = headerKey(h.text, h.title, nameSeen);
      if (k === 'horse_name') nameSeen = true;
      keys.push(k);
    });
    var info = cls.info || {};
    var className = String(cls.title || '').replace(/\s+/g, ' ').replace(/^\d+[A-Za-z]?\s*-\s*/, '').trim();
    var base = { class_name: className, class_date: isoDate(info['Start Date']), height_cm: heightCm(info.Height) };
    if (url) base.source_url = url;
    var out = { records: [], skipped: 0, odd: 0, nameless: [] };
    (cls.rows || []).forEach(function (cells) {
      var raw = {};
      keys.forEach(function (k, i) { if (k && raw[k] === undefined) raw[k] = String(cells[i] == null ? '' : cells[i]).replace(/\s+/g, ' ').trim(); });
      if (!raw.horse_name || !raw.rider_name) {
        // A placed row with no horse or rider name can't be imported: list it
        // so the admin can add that row by hand in review.
        if (raw.horse_name || raw.rider_name || raw.placing || raw.rank) {
          if (toNumber(raw.rank || raw.placing)) out.nameless.push(className + ' (place ' + (raw.rank || raw.placing) + ')');
        }
        return;
      }
      if (/scratch/i.test(raw.entry_status || '')) { out.skipped++; return; }
      var rec = Object.assign({}, base, { horse_name: raw.horse_name, rider_name: raw.rider_name });
      if (raw.sire && raw.sire !== '-' && !/^unknown$/i.test(raw.sire)) rec.sire = raw.sire;
      var notes = [];
      var status = statusCode(raw.rank) || statusCode(raw.placing) || statusCode(raw.faults) || statusCode(raw.notes) || statusCode(raw.entry_status);
      var placeText = raw.rank || raw.placing || '';
      var placing = toNumber(String(placeText).replace(/^=|(st|nd|rd|th)$/gi, ''));
      if (placing !== null && placing >= 1) rec.placing = placing;
      if (status) rec.status = status;
      var r1 = unswap(toNumber(raw.faults), toNumber(raw.time));
      var faults = r1[0], time = r1[1];
      if (looksLikeTime(faults, time)) {
        notes.push('Main Events faults cell read ' + raw.faults + ', check faults');
        faults = null;
        out.odd++;
      }
      var r2f = toNumber(raw.round2_faults), r2t = toNumber(raw.round2_time);
      var jo = unswap(toNumber(raw.jumpoff_faults), toNumber(raw.jumpoff_time));
      var jof = jo[0], jot = jo[1];
      // A time of 0 means the round was never entered (e.g. Central HB fills
      // every cell with 0 before results arrive), so that round has no data.
      if (time === 0) { time = null; faults = null; }
      if (r2t === 0) { r2f = null; r2t = null; }
      if (jot === 0) { jof = null; jot = null; }
      var total = toNumber(raw.total_faults);
      // "R2 F" of 0 with no R2 time is a placeholder, not a second round.
      if (r2f === 0 && r2t === null) r2f = null;
      // "TOT F" beside "JO T" holds the jump-off faults only (Canterbury A&P:
      // R1 4 faults, TOT F 0, winner), not a running total.
      if (jof === null && total !== null && jot !== null && r2f === null && r2t === null) jof = total;
      // Jump-off cells filled with the round 1 time (no jump-off was ridden).
      var joCopied = (jof !== null && (looksLikeTime(jof, jot) || jof === time)) || (jot !== null && jot === time && (jof === null || jof === faults || jof === time));
      if (joCopied) { jof = null; jot = null; }
      var r2Copied = (r2f !== null && (looksLikeTime(r2f, r2t) || r2f === time)) || (r2t !== null && r2t === time);
      if (r2Copied) { r2f = null; r2t = null; }
      if (faults !== null) rec.faults = faults;
      if (time !== null) rec.time = time;
      if (r2f !== null) rec.round2_faults = r2f;
      if (r2t !== null) rec.round2_time = r2t;
      if (jof !== null) rec.jumpoff_faults = jof;
      if (jot !== null) rec.jumpoff_time = jot;
      var prize = toNumber(raw.prize);
      if (prize) rec.prize = prize;
      var hasResult = rec.placing || rec.status || faults !== null || time !== null;
      if (!hasResult) { out.skipped++; return; }
      if (raw.notes && !statusCode(raw.notes)) notes.push(raw.notes);
      if (notes.length) rec.notes = notes.join('. ');
      out.records.push(rec);
    });
    return out;
  }

  function csvCell(v) {
    var s = v == null ? '' : String(v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function toCsv(records) {
    var lines = [CSV_COLUMNS.join(',')];
    records.forEach(function (r) { lines.push(CSV_COLUMNS.map(function (c) { return csvCell(r[c]); }).join(',')); });
    return lines.join('\n') + '\n';
  }

  // ---- Browser side (not unit-tested; checked against a saved class page).

  function readClassDoc(doc) {
    var h1 = doc.querySelector('h1');
    var info = {};
    doc.querySelectorAll('dl dt').forEach(function (dt) {
      var dd = dt.nextElementSibling;
      if (dd && dd.tagName === 'DD') info[dt.textContent.trim()] = dd.textContent.trim();
    });
    var table = null;
    doc.querySelectorAll('table').forEach(function (t) {
      if (table) return;
      var cells = Array.prototype.map.call(t.querySelectorAll('thead th, tr:first-child th'), function (th) { return headerKey(th.textContent, '', false); });
      if (cells.indexOf('horse_name') >= 0 || cells.indexOf('rider_name') >= 0) table = t;
    });
    if (!table) return null;
    var headers = Array.prototype.map.call(table.querySelectorAll(table.querySelector('thead') ? 'thead th' : 'tr:first-child th'), function (th) {
      var a = th.querySelector('[title]');
      return { text: th.textContent.trim(), title: a ? a.getAttribute('title') : '' };
    });
    var rows = [];
    table.querySelectorAll('tr').forEach(function (tr) {
      var cells = tr.querySelectorAll('td');
      if (cells.length) rows.push(Array.prototype.map.call(cells, function (td) { return td.textContent; }));
    });
    return { title: h1 ? h1.textContent : '', info: info, headers: headers, rows: rows };
  }

  function classLinks(doc, here) {
    var seen = {}, out = [];
    doc.querySelectorAll('a[href*="/classlist/"]').forEach(function (a) {
      var m = a.href.match(/^(https:\/\/(?:www\.)?main-events\.com\/event\/\d+\/[^/]+\/classlist\/\d+\/[^/?#]+)/);
      if (m && !seen[m[1]] && m[1] !== here) { seen[m[1]] = 1; out.push(m[1]); }
    });
    return out;
  }

  function panel() {
    var el = document.createElement('div');
    el.setAttribute('role', 'status');
    el.style.cssText = 'position:fixed;z-index:2147483647;top:16px;right:16px;max-width:360px;padding:14px 16px;background:#111;color:#fff;font:14px/1.45 system-ui,sans-serif;border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.35);white-space:pre-line';
    document.body.appendChild(el);
    return function (text, done) {
      el.textContent = text;
      if (done) {
        var close = document.createElement('button');
        close.textContent = 'Close';
        close.style.cssText = 'display:block;margin-top:10px;padding:6px 12px;border:0;border-radius:6px;background:#d4a72c;color:#000;font:600 13px system-ui,sans-serif;cursor:pointer';
        close.onclick = function () { el.remove(); };
        el.appendChild(close);
      }
    };
  }

  function download(name, text) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // One plain request per class page. A refusal (Cloudflare challenge or
  // rate limit) is the site asking us to back off: the run stops there.
  async function loadPage(url) {
    var res = await fetch(url, { credentials: 'include' });
    var doc = res.ok ? new DOMParser().parseFromString(await res.text(), 'text/html') : null;
    if (!doc || /just a moment|security verification/i.test(doc.title || '')) {
      var refused = new Error('refused (' + res.status + ')');
      refused.refused = true;
      throw refused;
    }
    return doc;
  }

  async function run() {
    var say = panel();
    if (!/(^|\.)main-events\.com$/.test(location.hostname)) {
      say('Open a show on main-events.com first (its Classes page or one class), then click this bookmark again.', true);
      return;
    }
    var here = location.href.split(/[?#]/)[0];
    var onClass = /\/classlist\/\d+\//.test(here);
    var pages = onClass ? [null] : classLinks(document, here);
    if (!pages.length) {
      say('No classes found on this page. Open the show\'s Classes tab (or one class) and click the bookmark again.', true);
      return;
    }
    var records = [], nameless = [], skipped = 0, odd = 0, empty = 0, otherSection = 0, failed = 0, noTable = 0, sample = '', lastError = '', stoppedAt = -1;
    for (var i = 0; i < pages.length; i++) {
      say('Reading class ' + (i + 1) + ' of ' + pages.length + '… (' + VERSION + ')');
      var doc = document;
      if (pages[i]) {
        try {
          doc = await loadPage(pages[i]);
        } catch (e) {
          failed++;
          lastError = e.message;
          if (e.refused) { stoppedAt = i; break; }
          continue;
        }
        await new Promise(function (r) { setTimeout(r, DELAY_MS); });
      }
      var cls = readClassDoc(doc);
      if (!cls) { noTable++; continue; }
      if (cls.info.Section && !/jump/i.test(cls.info.Section)) { otherSection++; continue; }
      var got = parseClass(cls, pages[i] || here);
      nameless = nameless.concat(got.nameless);
      if (!got.records.length) {
        empty++;
        if (!sample && cls.rows.length) sample = cls.headers.map(function (h) { return h.text.replace(/\s+/g, ' '); }).join(' | ') + ' / ' + cls.rows.length + ' rows';
        continue;
      }
      records = records.concat(got.records);
      skipped += got.skipped;
      odd += got.odd;
    }
    if (stoppedAt >= 0) {
      say([
        'Main Events refused class ' + (stoppedAt + 1) + ' of ' + pages.length + ' (' + lastError + '), so the run stopped (' + VERSION + ').',
        'Nothing was downloaded. Wait at least an hour before running it on this show again.',
      ].join('\n'), true);
      return;
    }
    if (!records.length) {
      say([
        'No results found yet in ' + pages.length + ' class(es) (' + VERSION + ').',
        noTable ? noTable + ' page(s) had no results table.' : '',
        nameless.length ? 'Placed but with no horse or rider name on Main Events: ' + nameless.join('; ') + '.' : '',
        failed ? failed + ' could not be opened (' + lastError + ').' : '',
        sample ? 'Columns seen: ' + sample : '',
      ].filter(Boolean).join('\n'), true);
      return;
    }
    var ev = here.match(/\/event\/(\d+)\/([^/]+)/);
    download('main-events-' + (ev ? ev[1] + '-' + ev[2] : 'results') + '.csv', toCsv(records));
    var classes = {};
    records.forEach(function (r) { classes[r.class_name + '|' + r.class_date] = 1; });
    say([
      'Downloaded ' + records.length + ' results from ' + Object.keys(classes).length + ' class(es).',
      empty ? empty + ' class(es) have no results yet.' : '',
      otherSection ? otherSection + ' non-jumping class(es) left out.' : '',
      skipped ? skipped + ' entries with no result left out.' : '',
      nameless.length ? nameless.length + ' placed row(s) have no horse or rider name on Main Events, add them by hand in review: ' + nameless.join('; ') + '.' : '',
      odd ? odd + ' row(s) have a faults value that looks like a time: see the notes column in review.' : '',
      failed ? failed + ' class page(s) could not be opened: run it again later.' : '',
      'Next: upload the CSV in EQIndex Admin > Import Assistant.',
    ].filter(Boolean).join('\n'), true);
  }

  root.mainEventsExport = { readClassDoc: readClassDoc, headerKey: headerKey, parseClass: parseClass, toCsv: toCsv, isoDate: isoDate, heightCm: heightCm };
  if (typeof document !== 'undefined' && typeof location !== 'undefined' && !root.__mainEventsNoRun) run();
})(typeof window !== 'undefined' ? window : globalThis);
