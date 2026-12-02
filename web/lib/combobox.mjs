// Pure helpers for components/Combobox.jsx (kept apart so they can be tested).

const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

// Options whose label contains every word of the query. A label that starts
// with the query ranks first, then a word that starts with it, then any match.
// Options in the same rank keep their order (e.g. most used first).
export function rankOptions(options, query, limit = 50) {
  const q = norm(query);
  if (!q) return options.slice(0, limit);
  const words = q.split(' ');
  const scored = [];
  options.forEach((o, i) => {
    const label = norm(o.label);
    if (!words.every((w) => label.includes(w))) return;
    const rank = label.startsWith(q) ? 0 : label.split(' ').some((w) => w.startsWith(words[0])) ? 1 : 2;
    scored.push({ o, rank, i });
  });
  scored.sort((a, b) => a.rank - b.rank || a.i - b.i);
  return scored.slice(0, limit).map((s) => s.o);
}

// Splits a label into [{ text, hit }] parts so matched query words can be
// highlighted. Case-insensitive, keeps the label's own spelling.
export function highlightParts(label, query) {
  const text = String(label ?? '');
  const words = norm(query).split(' ').filter(Boolean);
  if (!words.length) return [{ text, hit: false }];
  const lower = text.toLowerCase();
  const marks = new Array(text.length).fill(false);
  for (const w of words) {
    let at = lower.indexOf(w);
    while (at >= 0) {
      for (let k = at; k < at + w.length; k++) marks[k] = true;
      at = lower.indexOf(w, at + w.length);
    }
  }
  const parts = [];
  for (let i = 0; i < text.length; i++) {
    const last = parts[parts.length - 1];
    if (last && last.hit === marks[i]) last.text += text[i];
    else parts.push({ text: text[i], hit: marks[i] });
  }
  return parts;
}

// True when the typed text is not already one of the options (case and
// spacing ignored), so the list can offer "Create …".
export function isNewValue(options, query) {
  const q = norm(query);
  return Boolean(q) && !options.some((o) => norm(o.label) === q);
}
