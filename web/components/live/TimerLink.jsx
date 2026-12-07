'use client';
// Timer link (beta): reads times from a timing unit on USB serial (Web Serial,
// Chrome and Edge on a laptop), e.g. an ALGE Timy set to send run times.
// One connection for the page; every score pad sees the last time.
import { useEffect, useState } from 'react';
import { parseTimerLine } from '../../lib/score-queue.mjs';

const BAUD = 9600;
const state = { port: null, last: null, listeners: new Set(), error: '' };
const emit = () => state.listeners.forEach((fn) => fn({ ...state }));

async function readLines(port) {
  const decoder = new TextDecoderStream();
  port.readable.pipeTo(decoder.writable).catch(() => {});
  const reader = decoder.readable.getReader();
  let buf = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      const lines = buf.split(/\r?\n|\r/);
      buf = lines.pop();
      for (const l of lines) {
        const secs = parseTimerLine(l);
        if (secs !== null) { state.last = { secs, at: Date.now() }; emit(); }
      }
    }
  } catch (e) { state.error = 'The timer was disconnected'; }
  state.port = null; emit();
}

export const timerSupported = () => typeof navigator !== 'undefined' && 'serial' in navigator;

export async function connectTimer() {
  try {
    const port = await navigator.serial.requestPort();
    await port.open({ baudRate: BAUD });
    state.port = port; state.error = ''; emit();
    readLines(port);
  } catch (e) {
    if (e?.name !== 'NotFoundError') { state.error = 'Could not open the timer. Check the cable and the baud rate (9600).'; emit(); }
  }
}

export function useTimer() {
  const [s, setS] = useState({ ...state });
  useEffect(() => { state.listeners.add(setS); return () => state.listeners.delete(setS); }, []);
  return s;
}
