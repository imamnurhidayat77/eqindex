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
    <div role="note" className="flex items-start gap-3 rounded-2xl border border-gold/30 bg-gold/5 px-4 py-3">
      <span className="mt-0.5 shrink-0 rounded-full bg-gold px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-black">Demo</span>
      <p className="min-w-0 flex-1 text-[13px] leading-snug text-white/80">
        Fictional horses. Pick all six classes, then reveal results against sample players. Never counts on the real boards.
      </p>
      <button type="button" onClick={reset}
        className="h-8 shrink-0 cursor-pointer rounded-full bg-white/10 px-3 text-[12px] font-semibold text-white transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.96] motion-reduce:active:scale-100">
        Reset
      </button>
    </div>
  );
  return <PickSixDay key={round} source={source} banner={banner} />;
}
