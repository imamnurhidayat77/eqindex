'use client';
// Phone gestures for installed PIX6 (Imam 2026-12-17 "feel native"):
// - Pull down at the top of a screen to refresh it. The screen gets a
//   cancelable `pix6:refresh` event and reloads its own data (handlers call
//   preventDefault and return their promise in e.detail.wait); a screen with
//   no handler gets router.refresh().
// - Swipe right from the left edge to go Back, on any screen that has Back.
// Both only in standalone mode and only for touch. Listeners are passive, so
// scrolling is never blocked; the indicators move with the finger.
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { isStandalone } from '../lib/pix6-install.mjs';
import css from './Pix6Chrome.module.css';

const PULL_AT = 70; // px of (damped) pull that refreshes
const EDGE = 24; // px from the left edge where a Back swipe may start
const BACK_AT = 80; // px of swipe that goes Back

// Screens call this to reload their data on a pull.
export function onPix6Refresh(reload) {
  const handler = (e) => { e.preventDefault(); e.detail.wait.push(Promise.resolve(reload())); };
  window.addEventListener('pix6:refresh', handler);
  return () => window.removeEventListener('pix6:refresh', handler);
}

// Rubber band: the further you pull, the less it moves.
const damp = (dy) => Math.min(120, dy * 0.5);

export default function Pix6Gestures({ back, onBack }) {
  const router = useRouter();
  const pullRef = useRef(null);
  const edgeRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const state = useRef({ busy: false });
  const live = useRef({ back, onBack });
  live.current = { back, onBack };

  useEffect(() => {
    if (!isStandalone()) return undefined;
    let g = null; // the gesture in progress

    const paintPull = (d, animate) => {
      const el = pullRef.current;
      if (!el) return;
      el.style.transition = animate ? 'transform 200ms cubic-bezier(0.23, 1, 0.32, 1), opacity 200ms' : 'none';
      el.style.transform = `translateY(${d - 56}px) rotate(${d * 3}deg)`;
      el.style.opacity = String(Math.min(1, d / PULL_AT));
    };
    const paintEdge = (d, animate) => {
      const el = edgeRef.current;
      if (!el) return;
      el.style.transition = animate ? 'transform 200ms cubic-bezier(0.23, 1, 0.32, 1), opacity 200ms' : 'none';
      el.style.transform = `translateX(${Math.min(d, BACK_AT + 20) * 0.6 - 48}px)`;
      el.style.opacity = String(Math.min(1, d / BACK_AT));
    };

    const start = (e) => {
      if (g || e.touches.length !== 1 || state.current.busy) { g = null; return; }
      // Not while a sheet or dialog is open.
      if (document.querySelector('[aria-modal="true"]')) return;
      const t = e.touches[0];
      const edge = live.current.back && t.clientX < EDGE;
      const top = window.scrollY <= 0;
      if (!edge && !top) return;
      g = { x: t.clientX, y: t.clientY, kind: null, edge, top, d: 0, path: window.location.pathname };
    };
    const move = (e) => {
      if (!g) return;
      const t = e.touches[0];
      const dx = t.clientX - g.x;
      const dy = t.clientY - g.y;
      if (!g.kind) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (g.edge && dx > 0 && Math.abs(dx) > Math.abs(dy)) g.kind = 'back';
        else if (g.top && dy > 0 && Math.abs(dy) > Math.abs(dx) && window.scrollY <= 0) g.kind = 'pull';
        else { g = null; return; }
      }
      if (g.kind === 'pull') { g.d = damp(Math.max(0, dy)); paintPull(g.d, false); }
      else { g.d = Math.max(0, dx); paintEdge(g.d, false); }
    };
    const end = () => {
      if (!g) return;
      const { kind, d, path } = g;
      g = null;
      if (kind === 'back') {
        paintEdge(0, true);
        // iOS may run its own Back swipe too: act only if the screen did not already change.
        if (d >= BACK_AT) setTimeout(() => { if (window.location.pathname === path) live.current.onBack(); }, 60);
        return;
      }
      if (kind !== 'pull') return;
      if (d < PULL_AT) { paintPull(0, true); return; }
      paintPull(PULL_AT, true);
      state.current.busy = true;
      setBusy(true);
      if (navigator.vibrate) navigator.vibrate(8);
      const wait = [];
      const handled = !window.dispatchEvent(new CustomEvent('pix6:refresh', { cancelable: true, detail: { wait } }));
      if (!handled) router.refresh();
      // Keep the spinner up at least a moment, so the refresh is seen.
      Promise.allSettled([...wait, new Promise((r) => setTimeout(r, 500))]).then(() => {
        state.current.busy = false;
        setBusy(false);
        paintPull(0, true);
      });
    };

    window.addEventListener('touchstart', start, { passive: true });
    window.addEventListener('touchmove', move, { passive: true });
    window.addEventListener('touchend', end);
    window.addEventListener('touchcancel', end);
    return () => {
      window.removeEventListener('touchstart', start);
      window.removeEventListener('touchmove', move);
      window.removeEventListener('touchend', end);
      window.removeEventListener('touchcancel', end);
    };
  }, [router]);

  return (
    <>
      <div ref={pullRef} className={`${css.pull} ${busy ? css.pullSpin : ''}`} aria-hidden="true">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          <path d="M20 12a8 8 0 1 1-2.34-5.66" /><path d="M20 4v4.5h-4.5" />
        </svg>
      </div>
      {busy && <span role="status" className="sr-only">Refreshing</span>}
      <div ref={edgeRef} className={css.edge} aria-hidden="true">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m14.5 5.5-6.5 6.5 6.5 6.5" /></svg>
      </div>
    </>
  );
}
