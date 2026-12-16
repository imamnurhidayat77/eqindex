'use client';
// Catches the browser's "Please fill out this field" bubble inside PIX6
// forms and shows the app's own message instead, next to the form.
import { useState } from 'react';
import { fieldMessage } from '../lib/pix6-validation.mjs';

// The visible label of a field: its <label> text without the control's own text.
function labelOf(input) {
  const label = input.labels?.[0] || input.closest('label');
  const text = label ? [...label.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').trim() : '';
  return text || input.getAttribute('aria-label') || input.placeholder || 'This field';
}

export default function Pix6FormGuard({ children }) {
  const [msg, setMsg] = useState('');
  const onInvalid = (e) => {
    e.preventDefault();
    const input = e.target;
    // The first invalid field of a submit wins; later ones in the same pass are ignored.
    if (input.form && input.form.dataset.guarded === '1') return;
    if (input.form) { input.form.dataset.guarded = '1'; setTimeout(() => { delete input.form.dataset.guarded; }, 0); }
    setMsg(fieldMessage(input.validity, { label: labelOf(input), type: input.type, minLength: input.minLength }));
    input.setAttribute('aria-invalid', 'true');
    input.focus();
  };
  const onInput = (e) => {
    if (e.target.getAttribute('aria-invalid')) e.target.removeAttribute('aria-invalid');
    if (msg) setMsg('');
  };
  return (
    <div onInvalidCapture={onInvalid} onInputCapture={onInput}>
      {msg && <p role="alert" className="mb-4 rounded-xl bg-blood/10 px-3 py-2.5 text-[14px] text-blood">{msg}</p>}
      {children}
    </div>
  );
}
