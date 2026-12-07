// Counts API writes in flight so one indicator can show "Saving…" for any
// button that saves, wherever it is (no button is left looking dead).
let inFlight = 0;
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn(inFlight));

export function onSaving(fn) { listeners.add(fn); return () => listeners.delete(fn); }

// Wraps a write: counts it while it runs, whatever the outcome.
export async function tracked(promise) {
  inFlight += 1; emit();
  try { return await promise; } finally { inFlight -= 1; emit(); }
}

export const isWrite = (opts) => !!opts?.method && String(opts.method).toUpperCase() !== 'GET';
