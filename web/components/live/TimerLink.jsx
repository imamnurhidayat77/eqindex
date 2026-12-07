'use client';
// Timer link (beta): reads times from a timing unit on USB serial (Web Serial,
// Chrome and Edge on a laptop), e.g. an ALGE Timy set to send run times.
// One connection for the page; every score pad sees the last time.
import { useEffect, useState } from 'react';
import { TIMERS, DEFAULT_TIMER, timerKey, makeLineParser } from '../../lib/timers.mjs';

const CHOICE_KEY = 'eq-timer-kind';
const state = { port: null, last: null, listeners: new Set(), error: '', kind: DEFAULT_TIMER };
if (typeof localStorage !== 'undefined') state.kind = timerKey(localStorage.getItem(CHOICE_KEY));
const emit = () => state.listeners.forEach((fn) => fn({ ...state }));

async function readLines(port, parse) {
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
        const secs = parse(l);
        if (secs !== null) { state.last = { secs, at: Date.now() }; emit(); }
      }
    }
  } catch (e) { state.error = 'The timer was disconnected'; }
  state.port = null; emit();
}

export const timerSupported = () => typeof navigator !== 'undefined' && 'serial' in navigator;

export function chooseTimer(kind) {
  state.kind = timerKey(kind);
  try { localStorage.setItem(CHOICE_KEY, state.kind); } catch { /* private mode */ }
  emit();
}

async function openPort(port) {
  await port.open({ baudRate: TIMERS[state.kind].baud });
  state.port = port; state.error = ''; emit();
  readLines(port, makeLineParser(state.kind));
}

// After a reload the browser still remembers the port the scorer picked:
// open it again without asking.
let resumed = false;
async function resumeTimer() {
  if (resumed || state.port || !timerSupported()) return;
  resumed = true;
  try {
    const [port] = await navigator.serial.getPorts();
    if (port) await openPort(port);
  } catch { /* the Connect button still works */ }
}

export async function connectTimer() {
  try {
    await openPort(await navigator.serial.requestPort());
  } catch (e) {
    const { baud } = TIMERS[state.kind];
    if (e?.name !== 'NotFoundError') { state.error = `Could not open the timer. Check the cable and that the unit sends at ${baud} baud.`; emit(); }
  }
}

export function useTimer() {
  const [s, setS] = useState({ ...state });
  useEffect(() => { state.listeners.add(setS); resumeTimer(); return () => state.listeners.delete(setS); }, []);
  return s;
}
