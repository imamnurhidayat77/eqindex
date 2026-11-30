'use client';
import { useCallback, useRef, useState } from 'react';
import { ConfirmDialog } from './Modal';

// Promise-based confirm for risky one-click actions:
//   const [confirm, confirmDialog] = useConfirm();
//   if (!(await confirm({ title, body, confirmLabel }))) return;
//   ...render {confirmDialog} once in the component.
export function useConfirm() {
  const [ask, setAsk] = useState(null);
  const resolver = useRef(null);
  const confirm = useCallback((opts) => new Promise((resolve) => {
    resolver.current = resolve;
    setAsk(opts);
  }), []);
  const close = (ok) => { resolver.current?.(ok); resolver.current = null; setAsk(null); };
  const dialog = ask ? (
    <ConfirmDialog
      title={ask.title}
      body={ask.body}
      confirmLabel={ask.confirmLabel || 'Confirm'}
      danger={ask.danger !== false}
      onCancel={() => close(false)}
      onConfirm={() => close(true)}
    />
  ) : null;
  return [confirm, dialog];
}
