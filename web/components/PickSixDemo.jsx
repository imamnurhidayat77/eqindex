'use client';
// PIX6 demo game day: the real day page, played against lib/pick-six-demo.mjs
// in this browser (localStorage) instead of the API. Reset wipes it.
import { useMemo, useState } from 'react';
import PickSixDay from './PickSixDay';
import { DEMO_STORE_KEY, demoView, emptyDemo, revealDemo, saveEntry } from '../lib/pick-six-demo.mjs';

const nzToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland' }).format(new Date());

function readState() {
  try { return JSON.parse(localStorage.getItem(DEMO_STORE_KEY)) || emptyDemo(); } catch { return emptyDemo(); }
}

export default function PickSixDemo() {
  const [round, setRound] = useState(0);
  const source = useMemo(() => ({
    load: async () => demoView(readState(), nzToday()),
    save: async (classId, body) => {
      localStorage.setItem(DEMO_STORE_KEY, JSON.stringify(saveEntry(readState(), classId, body)));
      return { reload: true, advance: !!body.submit, note: 'Team confirmed. You can change it until you reveal results.' };
    },
    reveal: async () => { localStorage.setItem(DEMO_STORE_KEY, JSON.stringify(revealDemo(readState()))); },
  }), []);
  const reset = () => { localStorage.removeItem(DEMO_STORE_KEY); setRound((n) => n + 1); };

  const banner = (
    <div role="note" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-gold/40 bg-goldbg/40 px-5 py-4">
      <span className="rounded-full bg-gold px-2.5 py-0.5 text-[12px] font-semibold uppercase tracking-wide text-black">Demo</span>
      <p className="min-w-0 flex-1 basis-[28ch] text-[14px] text-white">
        Practice day with fictional horses and riders. Pick a team for all six classes, then reveal the results against five sample players. Nothing leaves this browser and it never counts on the real leaderboards.
      </p>
      <button type="button" onClick={reset}
        className="h-10 shrink-0 cursor-pointer rounded-lg border border-line px-4 text-[13px] font-semibold text-white transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] hover:bg-card2 active:scale-[0.97] motion-reduce:active:scale-100">
        Reset demo
      </button>
    </div>
  );
  return <PickSixDay key={round} source={source} banner={banner} />;
}
