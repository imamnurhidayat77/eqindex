'use client';
import Link from 'next/link';
import { useState } from 'react';
import { API } from '../../lib/api';
import { H1, INP, BTN_PRIMARY, LINK } from '../../lib/tokens';
import AuthShell, { FIELD, INPUT_H, SUBMIT, ERROR_BOX } from '../../components/AuthShell';

// Same account system as Boss Media: POST /auth/forgot emails a one-hour
// reset link. The API answers ok whether or not the email exists, so this
// page never reveals who has an account.
export default function ForgotPage() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState('');
  async function submit(e) {
    e.preventDefault();
    setErr(''); setBusy(true);
    try {
      const res = await fetch(`${API}/auth/forgot`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
      setSent(true);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="md:py-6"><AuthShell>
      <h1 className={H1}>Reset your password</h1>
      {sent ? (
        <>
          <p className="text-muted text-sm mt-2">
            If <b className="text-body">{email.trim()}</b> has an account, a reset link is on its way.
            It works for one hour. Check your spam folder if it doesn&apos;t arrive in a few minutes.
          </p>
          <p className="mt-8 border-t border-line pt-6 text-sm text-muted"><Link className={LINK} href="/login">Back to log in</Link></p>
        </>
      ) : (
        <>
          <p className="mb-7 text-sm leading-relaxed text-muted">
            Enter the email you signed up with. EQIndex, EQEvents and EQMedia use the same login.
          </p>
          <form onSubmit={submit} className="flex flex-col gap-5">
            <label className={FIELD}>Email address
              <input className={`${INP} ${INPUT_H}`} type="email" required autoComplete="email" autoFocus
                placeholder="you@example.co.nz" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            {err && <p role="alert" className={ERROR_BOX}>{err}</p>}
            <button className={`${BTN_PRIMARY} ${SUBMIT} mt-1`} disabled={busy}>
              {busy && <span className="spinner" aria-hidden="true" />}{busy ? 'Sending…' : 'Email me a reset link'}</button>
          </form>
          <p className="mt-8 border-t border-line pt-6 text-sm text-muted"><Link className={LINK} href="/login">Back to log in</Link></p>
        </>
      )}
    </AuthShell></div>
  );
}
