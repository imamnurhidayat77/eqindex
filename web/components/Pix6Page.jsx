'use client';
// Screen change animation for installed PIX6 (Imam 2026-12-17 "feel native").
// Each path gets a fresh wrapper so its enter animation runs: a pushed screen
// slides in from the right, Back slides in from the left, a tab switch only
// fades. The animation lives in a display-mode: standalone media query, so
// the PIX6 website in a browser tab does not move.
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import css from './Pix6Chrome.module.css';

export const isTabRoot = (p) => ['/', '/picks', '/picks/app', '/picks/leaderboard', '/picks/me'].includes(p);

export default function Pix6Page({ children }) {
  const pathname = usePathname() || '/';
  const popped = useRef(false);
  useEffect(() => {
    const onPop = () => { popped.current = true; };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  // Decided once per path, so a later re-render never restarts the animation.
  const entered = useRef({ path: null, dir: 'tab' });
  if (entered.current.path !== pathname) {
    entered.current = { path: pathname, dir: isTabRoot(pathname) ? 'tab' : popped.current ? 'back' : 'push' };
  }
  useEffect(() => { popped.current = false; }, [pathname]);
  return <div key={pathname} data-enter={entered.current.dir} className={css.page}>{children}</div>;
}
