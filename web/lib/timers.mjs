// Timing units the timer link can read (Web Serial). Only settings found in
// the maker's manual are listed; "Plain" covers any unit that prints the run time.
import { parseTimerLine } from './score-queue.mjs';

export const TIMERS = {
  plain: { label: 'Plain run time', baud: 9600, note: 'Any unit that sends the run time as text, like 72.45.' },
  alge: { label: 'ALGE Timy / TdC 8001', baud: 38400, note: 'Channel 0 = start, channel 1 = finish. Run time = finish minus start.' },
};
export const DEFAULT_TIMER = 'plain';
export const timerKey = (k) => (TIMERS[k] ? k : DEFAULT_TIMER);

// ALGE impulse line, e.g. " 0033 C0 07:50:40.2828 00": channel and time of day in seconds.
const ALGE_RE = /\bC(\d{1,2})\s+(\d{1,2}):(\d{2}):(\d{2})[.,](\d{1,4})/;
export function parseImpulse(line) {
  const m = ALGE_RE.exec(String(line || ''));
  if (!m) return null;
  const secs = Number(m[2]) * 3600 + Number(m[3]) * 60 + Number(m[4]) + Number(`0.${m[5]}`);
  return { channel: Number(m[1]), secs };
}

// One parser per connection: line in, run time in seconds (or null) out.
export function makeLineParser(kind) {
  if (timerKey(kind) !== 'alge') return parseTimerLine;
  let startedAt = null;
  return (line) => {
    const hit = parseImpulse(line);
    if (!hit) return null;
    if (hit.channel === 0) { startedAt = hit.secs; return null; }
    if (hit.channel !== 1 || startedAt === null) return null;
    const run = hit.secs - startedAt;
    startedAt = null;
    return run > 0 && run < 600 ? Math.round(run * 100) / 100 : null;
  };
}
