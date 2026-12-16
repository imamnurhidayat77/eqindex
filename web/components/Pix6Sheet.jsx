'use client';
// Bottom sheet for PIX6 (horse details, team slot actions). Closes on the
// backdrop, Escape, the Close button, or a drag down on its top (Imam
// 2026-12-17 "feel native"): it follows the finger, and a long enough drag
// or a quick flick closes it, otherwise it springs back. Focus moves in and
// back out; the page behind does not scroll while it is open.
import { useCallback, useEffect, useRef } from 'react';
import ui from './Pix6Ui.module.css';

const CLOSE_AT = 100; // px dragged down that closes the sheet
const FLICK = 0.5; // px per ms: a flick this fast closes it whatever the distance
const OUT_MS = 200;
const WIDE = '(min-width: 1024px)'; // matches Pix6Ui.module.css .sheet dialog breakpoint
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export default function Pix6Sheet({ title, onClose, children }) {
  const ref = useRef(null);
  const backdrop = useRef(null);
  const drag = useRef(null);
  const closing = useRef(false);

  // Slide out (fade with reduced motion), then unmount.
  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    const el = ref.current;
    if (!el || reduced()) { onClose(); return; }
    // Bottom sheet slides down; the centred dialog on wide screens fades out.
    const dialog = window.matchMedia?.(WIDE).matches;
    el.style.transition = `transform ${OUT_MS}ms ${EASE}, opacity ${OUT_MS}ms ease`;
    el.style.transform = dialog ? 'scale(0.96)' : 'translateY(100%)';
    if (dialog) el.style.opacity = '0';
    if (backdrop.current) { backdrop.current.style.transition = `opacity ${OUT_MS}ms ease`; backdrop.current.style.opacity = '0'; }
    setTimeout(onClose, OUT_MS);
  }, [onClose]);

  useEffect(() => {
    const before = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    ref.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, [close]);

  const onDown = (e) => {
    if (drag.current || closing.current) return; // one finger only
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, y: e.clientY, t: performance.now(), dy: 0 };
    ref.current.style.transition = 'none';
  };
  const onMove = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dy = e.clientY - d.y;
    // Down follows the finger, up only gives a little (rubber band).
    d.dy = dy > 0 ? dy : -Math.min(24, Math.sqrt(-dy) * 2);
    ref.current.style.transform = `translateY(${d.dy}px)`;
  };
  const onUp = (e) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    const speed = d.dy / Math.max(1, performance.now() - d.t);
    if (d.dy > CLOSE_AT || (d.dy > 10 && speed > FLICK)) { close(); return; }
    ref.current.style.transition = `transform 240ms ${EASE}`;
    ref.current.style.transform = '';
  };

  return (
    <>
      <div ref={backdrop} className={ui.backdrop} onClick={close} aria-hidden="true" />
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className={`${ui.sheet} outline-none [overscroll-behavior:contain]`}>
        <div className={ui.grab} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} aria-hidden="true">
          <div className={ui.handle} />
        </div>
        {children}
        <button type="button" onClick={close} className={`${ui.soft} mt-3 h-12 w-full cursor-pointer rounded-2xl text-[15px] font-semibold`}>Close</button>
      </div>
    </>
  );
}
