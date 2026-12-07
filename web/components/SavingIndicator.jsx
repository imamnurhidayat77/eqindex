'use client';
import { useEffect, useState } from 'react';
import { onSaving } from '../lib/saving.mjs';

// Quick saves (under SHOW_AFTER_MS) never flash it.
const SHOW_AFTER_MS = 150;

// One "Saving…" pill for every API write in the app, so a click always gets
// an answer even where the button itself has no busy label.
export default function SavingIndicator() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    let timer = null;
    const off = onSaving((n) => {
      clearTimeout(timer);
      if (n > 0) timer = setTimeout(() => setShown(true), SHOW_AFTER_MS);
      else setShown(false);
    });
    return () => { off(); clearTimeout(timer); };
  }, []);
  return (
    <div role="status" aria-live="polite"
      className={`print:hidden pointer-events-none fixed bottom-4 right-4 z-[90] flex items-center gap-2 border border-line bg-card2 px-3 py-2 text-[13px] text-white shadow-xl transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${shown ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'}`}>
      {shown && <><span className="spinner" aria-hidden="true" />Saving…</>}
    </div>
  );
}
