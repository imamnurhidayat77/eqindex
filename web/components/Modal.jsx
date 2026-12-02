'use client';
import { useEffect, useRef } from 'react';
import { BTN_DANGER, BTN_PRIMARY } from '../lib/tokens';

// Shared admin dialog (shadcn-style): quiet overlay, rounded panel with a thin
// border, title + muted description, content, actions right-aligned.
// ESC or a backdrop click closes it, and focus moves into the panel on open.
export default function Modal({ title, sub, onClose, children, footer, wide = false }) {
  const panel = useRef(null);
  // Callers pass inline arrows, so keep the latest in a ref and run the
  // open/close effect once (otherwise focus would jump on every keystroke).
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) closeRef.current?.(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const back = document.activeElement;
    const first = panel.current?.querySelector('input, select, textarea, [data-autofocus]');
    (first || panel.current)?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
      if (back && typeof back.focus === 'function') back.focus({ preventScroll: true });
    };
  }, []);
  return (
    <div className="fixed inset-0 z-[80] isolate flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div aria-hidden="true" onClick={onClose} className="modal-fade absolute inset-0 bg-black/70" />
      <div ref={panel} tabIndex={-1}
        className={`modal-pop relative w-full ${wide ? 'max-w-2xl' : 'max-w-lg'} max-h-[90vh] overflow-y-auto rounded-xl border border-line bg-card shadow-2xl outline-none`}>
        <div className="flex items-start justify-between gap-3 px-6 pt-6">
          <div className="min-w-0">
            <h2 className="text-[17px] font-semibold leading-snug text-white [overflow-wrap:anywhere]">{title}</h2>
            {sub && <p className="mt-1 text-[13px] leading-relaxed text-muted">{sub}</p>}
          </div>
          <button onClick={onClose} aria-label="Close dialog"
            className="-mr-2 -mt-1 shrink-0 inline-flex h-8 w-8 items-center justify-center rounded-md text-faint hover:bg-white/[0.06] hover:text-white cursor-pointer transition-colors duration-150 ease-out">
            <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
          </button>
        </div>
        <div className="px-6 pt-5 pb-6">{children}</div>
        {footer && (
          <div className="flex flex-col-reverse gap-2 border-t border-line px-6 py-4 sm:flex-row sm:justify-end">{footer}</div>
        )}
      </div>
    </div>
  );
}

// Secondary dialog button (Cancel).
export const BTN_OUTLINE = 'rounded-md border border-line bg-transparent px-4 py-2 text-[13px] font-medium text-body hover:bg-white/[0.04] hover:text-white cursor-pointer transition-colors duration-150 ease-out disabled:opacity-50';

// Labelled form row for dialogs: label on top, optional hint underneath.
export function Field({ label, hint, wide = false, children }) {
  return (
    <label className={`flex flex-col gap-1.5 ${wide ? 'md:col-span-2' : ''}`}>
      <span className="text-[13px] font-medium text-body">{label}</span>
      {children}
      {hint && <span className="text-[12px] leading-snug text-faint">{hint}</span>}
    </label>
  );
}

// Standard Cancel + Save pair for edit dialogs.
export function EditActions({ busy, onCancel, onSave, saveLabel = 'Save changes', disabled = false }) {
  return [
    <button key="cancel" type="button" onClick={onCancel} disabled={busy} className={BTN_OUTLINE}>Cancel</button>,
    <button key="save" type="button" onClick={onSave} disabled={busy || disabled}
      className={`${BTN_PRIMARY} disabled:opacity-60 disabled:cursor-wait`}>
      {busy ? 'Saving…' : saveLabel}
    </button>,
  ];
}

// Destructive confirm in modal form (replaces window.confirm).
export function ConfirmDialog({ title, body, confirmLabel = 'Delete', danger = true, busy = false, onCancel, onConfirm }) {
  return (
    <Modal title={title} onClose={onCancel}
      footer={[
        <button key="cancel" onClick={onCancel} disabled={busy} className={BTN_OUTLINE}>Cancel</button>,
        <button key="ok" onClick={onConfirm} disabled={busy}
          className={`${danger ? BTN_DANGER : BTN_PRIMARY} disabled:opacity-60 disabled:cursor-wait`}>
          {busy ? 'Working…' : confirmLabel}
        </button>,
      ]}>
      <div className="text-sm text-muted leading-relaxed">{body}</div>
    </Modal>
  );
}
