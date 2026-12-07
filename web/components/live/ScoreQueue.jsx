'use client';
// Offline scoring: the bar that shows scores kept on this device and sends
// them when the connection is back (on "online", every 15 s, or on tap).
import { useCallback, useEffect, useState } from 'react';
import { useAdminApi } from '../useAdminApi';
import { QUEUE_EVENT, flushQueue, readQueue } from '../../lib/score-queue.mjs';

const RETRY_MS = 15000;

export function useScoreQueue(onSent) {
  const call = useAdminApi();
  const [items, setItems] = useState([]);
  const [refused, setRefused] = useState([]);
  const [sending, setSending] = useState(false);
  const flush = useCallback(async () => {
    if (!readQueue().length) return;
    setSending(true);
    const out = await flushQueue((x) => call(x.path, { method: 'POST', body: JSON.stringify(x.body) }));
    setSending(false);
    if (out.refused.length) setRefused((r) => [...r, ...out.refused]);
    if (out.sent) onSent?.();
  }, [onSent]);
  useEffect(() => {
    const sync = () => setItems(readQueue());
    sync();
    window.addEventListener(QUEUE_EVENT, sync);
    window.addEventListener('storage', sync);
    window.addEventListener('online', flush);
    const t = setInterval(flush, RETRY_MS);
    return () => {
      window.removeEventListener(QUEUE_EVENT, sync);
      window.removeEventListener('storage', sync);
      window.removeEventListener('online', flush);
      clearInterval(t);
    };
  }, [flush]);
  return { items, refused, sending, flush, clearRefused: () => setRefused([]) };
}

// classId: count this class's scores first, still mention the rest.
export function QueueBar({ queue, classId }) {
  const { items, refused, sending, flush, clearRefused } = queue;
  if (!items.length && !refused.length) return null;
  const here = items.filter((x) => x.class_id === classId).length;
  return (
    <div role="status" aria-live="polite" className="mb-4 space-y-2">
      {items.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border border-ember/50 bg-emberbg px-4 py-3 text-[13px]">
          <span className="text-body">
            <b className="font-semibold text-white">No connection.</b> {here || items.length} {(here || items.length) === 1 ? 'score is' : 'scores are'} saved on this device
            {here && here < items.length ? ` (${items.length - here} in other classes)` : ''} and will be sent when the internet is back. Keep this page open.
          </span>
          <button type="button" className="font-medium text-white underline cursor-pointer disabled:opacity-50" disabled={sending} onClick={flush}>{sending ? 'Sending…' : 'Send now'}</button>
        </div>
      )}
      {refused.map((x) => (
        <div key={x.key} className="flex flex-wrap items-center justify-between gap-3 border border-blood/50 px-4 py-3 text-[13px]">
          <span className="text-body">Not saved: {x.rider_name} ({x.round === 'r2' ? 'second round' : 'round 1'}). {x.error} Enter it again.</span>
          <button type="button" className="text-muted underline cursor-pointer" onClick={clearRefused}>Dismiss</button>
        </div>
      ))}
    </div>
  );
}

// Entry ids with a score waiting on this device.
export const queuedEntries = (items, classId) => new Set(items.filter((x) => x.class_id === classId).map((x) => x.entry_id));
