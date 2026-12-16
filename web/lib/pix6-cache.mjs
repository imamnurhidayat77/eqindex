// PIX6 screens open at once (Imam 2026-12-17 "feel native"): the last copy
// of each API answer is kept on this phone and shown first, then the fresh
// one replaces it. Personal data, so it is wiped on log out and whenever a
// different player signs in on the same phone.
const PREFIX = 'pix6c:';
const OWNER = `${PREFIX}owner`;

const store = () => { try { return window.localStorage; } catch { return null; } };

export function readCache(path) {
  try { return JSON.parse(store()?.getItem(PREFIX + path) || 'null'); } catch { return null; }
}

export function writeCache(path, data) {
  try { store()?.setItem(PREFIX + path, JSON.stringify(data)); } catch { /* full or blocked: the screen just loads normally */ }
}

export function clearCache() {
  const s = store();
  if (!s) return;
  Object.keys(s).filter((k) => k.startsWith(PREFIX)).forEach((k) => s.removeItem(k));
}

// Call when the signed-in player is known: a different player (or none) drops the old copies.
export function cacheOwner(userId) {
  const s = store();
  if (!s) return;
  const id = userId || 'anon';
  if (s.getItem(OWNER) !== id) { clearCache(); s.setItem(OWNER, id); }
}

// Shows the kept copy at once (if any), then fetches and replaces it.
// A failed fetch keeps the kept copy on screen; `onFail` runs only when there was none.
export function cachedLoad(path, fetcher, onData, onFail) {
  const kept = readCache(path);
  if (kept != null) onData(kept);
  return fetcher().then((d) => { writeCache(path, d); onData(d); })
    .catch((e) => { if (kept == null) onFail?.(e); });
}
