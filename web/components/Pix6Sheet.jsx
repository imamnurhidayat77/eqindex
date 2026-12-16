'use client';
// Bottom sheet for PIX6 (horse details, team slot actions). Closes on the
// backdrop, Escape or the Close button; focus moves in and back out; the
// page behind does not scroll while it is open.
import { useEffect, useRef } from 'react';
import ui from './Pix6Ui.module.css';

export default function Pix6Sheet({ title, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const before = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    ref.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, [onClose]);

  return (
    <>
      <div className={ui.backdrop} onClick={onClose} aria-hidden="true" />
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className={`${ui.sheet} outline-none [overscroll-behavior:contain]`}>
        <div className={ui.handle} aria-hidden="true" />
        {children}
        <button type="button" onClick={onClose} className={`${ui.soft} mt-3 h-12 w-full cursor-pointer rounded-2xl text-[15px] font-semibold`}>Close</button>
      </div>
    </>
  );
}
