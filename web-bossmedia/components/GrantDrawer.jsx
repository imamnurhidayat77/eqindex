'use client';
// Give a volunteer part of the organizer's balance. Hold to confirm, because a
// grant can't be undone. One idempotency key per drawer, so a retry after a
// lost response never pays twice.
import { useCallback, useEffect, useRef, useState } from 'react';
import { nzdc, studio } from '../lib/studio';
import { useFocusTrap } from '../lib/focus-trap';
import { QUICK_AMOUNTS, amountProblem, parseAmountCents, volunteerError } from '../lib/volunteers.mjs';
import HoldConfirmButton from './HoldConfirmButton';
import { Icon } from './figma';
import s from './Organizer.module.css';

const NOTE_MAX = 200;
const newRef = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : undefined);

export default function GrantDrawer({ volunteer, event, balanceCents, onClose, onGranted }) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0); // remounts the hold button after a failure
  const clientRef = useRef(newRef());
  const rootRef = useRef(null);

  const closeRef = useRef(onClose);
  closeRef.current = () => { if (!busy) onClose(); };
  const onEscape = useCallback(() => closeRef.current(), []);
  useFocusTrap(rootRef, { onClose: onEscape });
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  const cents = parseAmountCents(amount);
  const problem = amountProblem(cents, balanceCents);
  const who = volunteer.name || volunteer.email;

  async function give() {
    if (problem || busy) { setTouched(true); return; }
    setBusy(true); setError('');
    try {
      const r = await studio.post('/api/wallet/grant', {
        to_user_id: volunteer.user_id, amount_cents: cents, event_id: event.id,
        reason: note.trim() || undefined, client_ref: clientRef.current,
      });
      onGranted(r?.data || r, cents);
    } catch (err) {
      setError(volunteerError(err.message));
      setBusy(false);
      setAttempt((n) => n + 1);
    }
  }

  return (
    <div className={s.scrim} onMouseDown={(e) => { if (e.target === e.currentTarget) closeRef.current(); }}>
      <div ref={rootRef} className={`${s.drawer} ${s.drawerNarrow}`} role="dialog" aria-modal="true" aria-labelledby="grant-title">
        <div className={s.drawerForm}>
          <header className={s.drawerHead}>
            <p className={s.drawerEyebrow}>Give balance</p>
            <h2 id="grant-title">{who}</h2>
            <p>For volunteering at {event.name}. They get an email and can spend it on photos. It can’t be cashed out or taken back.</p>
          </header>
          <div className={s.drawerBody}>
            {error && <p className={s.formAlert} role="alert">{error}</p>}
            <div className={s.balanceLine}>
              <span>Your balance</span>
              <strong>{balanceCents === undefined ? '…' : nzdc(balanceCents || 0)}</strong>
            </div>
            <fieldset className={s.group}>
              <legend>Amount</legend>
              <div className={s.quick} role="group" aria-label="Quick amounts">
                {QUICK_AMOUNTS.map((q) => (
                  <button key={q} type="button" aria-pressed={cents === q}
                    disabled={balanceCents !== undefined && q > Number(balanceCents || 0)}
                    onClick={() => { setAmount(String(q / 100)); setTouched(true); setError(''); }}>
                    {nzdc(q)}
                  </button>
                ))}
              </div>
              <label className={s.field} htmlFor="grant-amount">
                <span>Or type an amount (NZ$)</span>
                <input id="grant-amount" name="amount" type="text" inputMode="decimal" autoComplete="off"
                  value={amount} placeholder="e.g. 25" onBlur={() => setTouched(true)}
                  onChange={(e) => { setAmount(e.target.value); setError(''); }}
                  aria-invalid={touched && problem ? true : undefined}
                  aria-describedby={touched && problem ? 'grant-amount-err' : undefined} />
                {touched && problem && <span id="grant-amount-err" className={s.fieldError}>{problem}</span>}
              </label>
            </fieldset>
            <label className={s.field} htmlFor="grant-note">
              <span>Note <em>Optional, they see it</em></span>
              <input id="grant-note" type="text" value={note} maxLength={NOTE_MAX}
                onChange={(e) => setNote(e.target.value)} placeholder="e.g. Thanks for running the gate on Saturday" />
            </label>
          </div>
          <footer className={s.drawerFoot}>
            <button type="button" className="st-btn-ghost" onClick={() => closeRef.current()} disabled={busy}>Cancel</button>
            {problem ? (
              <button type="button" className="st-btn" onClick={() => setTouched(true)}>Give balance</button>
            ) : (
              <HoldConfirmButton key={attempt} className="st-btn" disabled={busy}
                label={busy ? 'Giving…' : `Hold to give ${nzdc(cents)}`} onConfirm={give} />
            )}
          </footer>
        </div>
        <button type="button" className={s.drawerClose} onClick={() => closeRef.current()} aria-label="Close">
          <Icon name="close" size={18} />
        </button>
      </div>
    </div>
  );
}
