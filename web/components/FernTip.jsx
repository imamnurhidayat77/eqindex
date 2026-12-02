'use client';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import FernIcon from './FernIcon';
import styles from './FernTip.module.css';

// Hover delay before the first tooltip opens; moving to the next fern within
// INSTANT_MS opens it at once with no fade (Emil: skip delay on subsequent).
const OPEN_DELAY_MS = 150;
const INSTANT_MS = 400;
const GAP = 8; // px between fern and card
const EDGE = 8; // px kept clear of the viewport edge
let lastClosedAt = 0;

// ESNZ squad card for a fern: hover (mouse), focus (keyboard) or tap (touch).
// Fixed position in a portal, so table scroll containers never clip it.
export default function FernTip({ level, label, season, children }) {
  const id = useId();
  const trigger = useRef(null);
  const card = useRef(null);
  const timer = useRef(null);
  const [open, setOpen] = useState(false);
  const [instant, setInstant] = useState(false);
  const [pos, setPos] = useState(null);

  const show = useCallback((now) => {
    clearTimeout(timer.current);
    const quick = now || Date.now() - lastClosedAt < INSTANT_MS;
    const go = () => { setInstant(quick); setOpen(true); };
    if (quick) go(); else timer.current = setTimeout(go, OPEN_DELAY_MS);
  }, []);
  const hide = useCallback(() => {
    clearTimeout(timer.current);
    setOpen((was) => { if (was) lastClosedAt = Date.now(); return false; });
    setPos(null);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  useLayoutEffect(() => {
    if (!open || !trigger.current || !card.current) return;
    const t = trigger.current.getBoundingClientRect();
    const c = card.current.getBoundingClientRect();
    const below = t.top - c.height - GAP < EDGE;
    const center = t.left + t.width / 2;
    const left = Math.min(Math.max(center - c.width / 2, EDGE), window.innerWidth - c.width - EDGE);
    setPos({
      left,
      top: below ? t.bottom + GAP : t.top - c.height - GAP,
      side: below ? 'bottom' : 'top',
      arrow: center - left,
    });
  }, [open]);

  // Close on Escape, scroll, resize, or a tap anywhere else.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') hide(); };
    const onDown = (e) => { if (!trigger.current?.contains(e.target)) hide(); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    document.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open, hide]);

  return (
    <>
      <span
        ref={trigger}
        tabIndex={0}
        role="img"
        aria-label={label}
        aria-describedby={open ? id : undefined}
        className={`${styles.trigger} inline-flex shrink-0 cursor-default rounded-[4px] align-[-3px]`}
        onPointerEnter={(e) => { if (e.pointerType === 'mouse') show(false); }}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') hide(); }}
        onFocus={() => show(true)}
        onBlur={hide}
        onClick={(e) => { e.stopPropagation(); e.preventDefault(); show(true); }}
      >
        {children}
      </span>
      {open && typeof document !== 'undefined' && createPortal(
        <div
          ref={card}
          id={id}
          role="tooltip"
          data-side={pos?.side || 'top'}
          data-instant={instant || undefined}
          className={`${styles.card} pointer-events-none fixed z-[90] flex max-w-[280px] items-center gap-3 rounded-lg border border-line bg-card2 py-2.5 pl-2.5 pr-3.5`}
          style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, visibility: pos ? 'visible' : 'hidden', '--arrow-x': `${pos?.arrow ?? 0}px` }}
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-ink/70 ring-1 ring-line">
            <FernIcon level={level} size={22} />
          </span>
          <span className="min-w-0">
            <span className="block text-[13px] font-semibold leading-tight text-white">{level.fern}</span>
            <span className="mt-0.5 block text-[12px] leading-snug text-muted">ESNZ {level.squad}</span>
            {season && <span className="mt-0.5 block text-[11px] leading-tight text-faint">Season {season}</span>}
          </span>
          <span aria-hidden="true" className={styles.arrow} />
        </div>,
        document.body,
      )}
    </>
  );
}
