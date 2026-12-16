'use client';
// PIX6 as an installable app: registers the service worker (public/pix6-sw.js)
// and offers "add to home screen" on the game list. Rendered on the PIX6 site only.
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { DISMISS_KEY, installHint, isIos } from '../lib/pix6-install.mjs';
import css from './Pix6App.module.css';

// Only on the game list, never over a game day where the save bar sits at the bottom.
const HINT_PATHS = new Set(['/', '/picks']);
const EASE = 'ease-[cubic-bezier(0.23,1,0.32,1)]';

const readDismissed = () => { try { return localStorage.getItem(DISMISS_KEY); } catch { return null; } };
const saveDismissed = () => { try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* private mode */ } };
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

function ShareIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="inline h-4 w-4 -translate-y-px align-middle" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 2.5v10M6.5 6 10 2.5 13.5 6M6 9H4.5v8.5h11V9H14" />
    </svg>
  );
}

export default function Pix6App() {
  const pathname = usePathname();
  const [prompt, setPrompt] = useState(null);
  const [hint, setHint] = useState(null);

  useEffect(() => {
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/pix6-sw.js').catch(() => { /* the site works without it */ });
    }
    const decide = (hasPrompt) => setHint(installHint({
      standalone: isStandalone(), ios: isIos(navigator), hasPrompt, dismissedAt: readDismissed(),
    }));
    const onPrompt = (e) => { e.preventDefault(); setPrompt(e); decide(true); };
    const onInstalled = () => { setPrompt(null); setHint(null); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    decide(false);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (!hint || !HINT_PATHS.has(pathname)) return null;

  const dismiss = () => { setHint(null); saveDismissed(); };
  const install = async () => {
    setHint(null);
    prompt.prompt();
    const { outcome } = await prompt.userChoice.catch(() => ({ outcome: 'dismissed' }));
    if (outcome !== 'accepted') saveDismissed();
    setPrompt(null);
  };

  return (
    <div role="region" aria-label="Install PIX6"
      className={`${css.hint} fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md items-center gap-3 border border-line bg-card2 p-3 shadow-[0_8px_32px_rgba(0,0,0,0.6)] print:hidden`}>
      <img src="/pix6/icon-192.png" alt="" width="44" height="44" className="h-11 w-11 shrink-0 rounded-lg" />
      <div className="min-w-0 flex-1 text-[13px] leading-snug">
        <p className="font-semibold text-white">Put PIX6 on your home screen</p>
        {hint === 'ios'
          ? <p className="text-muted">Tap <ShareIcon /> Share, then <span className="text-white">Add to Home Screen</span>.</p>
          : <p className="text-muted">Opens full screen, one tap from your picks.</p>}
      </div>
      {hint === 'prompt' && (
        <button type="button" onClick={install}
          className={`h-10 shrink-0 cursor-pointer touch-manipulation select-none bg-gold px-4 text-[14px] font-semibold text-black transition-transform duration-150 ${EASE} active:scale-[0.97] motion-reduce:active:scale-100`}>
          Install
        </button>
      )}
      <button type="button" onClick={dismiss} aria-label="Not now"
        className={`flex h-10 w-10 shrink-0 cursor-pointer touch-manipulation select-none items-center justify-center text-muted transition-[color,transform] duration-150 ${EASE} hover:text-white active:scale-[0.97] motion-reduce:active:scale-100`}>
        <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 4l8 8M12 4l-8 8" /></svg>
      </button>
    </div>
  );
}
