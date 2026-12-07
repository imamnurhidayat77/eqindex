// Scores saved while the ring has no internet: kept on this device
// (localStorage) and sent in order when the connection is back. The API
// ignores a repeat of the same client_key, so sending twice is safe.
export const QUEUE_KEY = 'eq-score-queue-v1';
export const QUEUE_EVENT = 'eq-score-queue';
const MAX_ITEMS = 500;

const storage = (store) => store ?? (typeof localStorage === 'undefined' ? null : localStorage);

export function readQueue(store) {
  const s = storage(store);
  try { const v = JSON.parse(s?.getItem(QUEUE_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}

function write(list, store) {
  storage(store)?.setItem(QUEUE_KEY, JSON.stringify(list.slice(-MAX_ITEMS)));
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(QUEUE_EVENT));
}

// item: { key (client_key), path, body, class_id, entry_id, rider_name, round, at }
export function enqueue(item, store) {
  const list = readQueue(store).filter((x) => x.key !== item.key);
  write([...list, item], store);
}

export function dequeue(key, store) {
  write(readQueue(store).filter((x) => x.key !== key), store);
}

// A fetch that never reached the server (no signal, DNS, proxy down).
export const isOffline = (e) => e instanceof TypeError || (typeof navigator !== 'undefined' && navigator.onLine === false);

// Send oldest first. send(item) resolves on success. A network failure stops
// the run (try again later); a refusal from the server drops the item and
// reports it, so one bad score never blocks the rest.
export async function flushQueue(send, store) {
  const out = { sent: 0, refused: [], offline: false };
  for (const item of readQueue(store)) {
    try { await send(item); dequeue(item.key, store); out.sent += 1; }
    catch (e) {
      if (isOffline(e)) { out.offline = true; break; }
      dequeue(item.key, store);
      out.refused.push({ ...item, error: e.message });
    }
  }
  return out;
}

// Timer output over USB serial, one line per time. Takes the last time on
// the line: "72.45", "1:12.45" or "00:01:12.450". Course times only (< 10 min).
export function parseTimerLine(line) {
  const tokens = String(line || '').match(/(\d{1,2}:){0,2}\d{1,2}[.,]\d{1,3}/g);
  if (!tokens) return null;
  const parts = tokens[tokens.length - 1].replace(',', '.').split(':').map(Number);
  const secs = parts.reduce((acc, p) => acc * 60 + p, 0);
  return Number.isFinite(secs) && secs > 0 && secs < 600 ? Math.round(secs * 100) / 100 : null;
}
