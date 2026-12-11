'use client';
// Report a Sponsor Exchange message (link in every relayed email). Goes to the
// admin corrections inbox with the message reference, which the audit log ties
// to the sender.
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { API } from '../../../lib/api';
import { BTN_PRIMARY, H1, INP, SUB } from '../../../lib/tokens';

const PANEL = 'rounded-xl border border-line bg-card p-5 md:p-6';
const FIELD = 'flex min-w-0 flex-col gap-1 text-[12px] text-muted';
const REF_RE = /^SX-[0-9A-F]{8}$/;

function Report() {
  const raw = (useSearchParams().get('ref') || '').toUpperCase();
  const ref = REF_RE.test(raw) ? raw : '';
  const [f, setF] = useState({ name: '', email: '', message: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function send(e) {
    e.preventDefault();
    if (busy) return;
    if (!f.name.trim() || !f.email.trim() || !f.message.trim()) { setErr('Fill in your name, email and what happened'); return; }
    setBusy(true); setErr('');
    try {
      const res = await fetch(`${API}/corrections`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...f, subject: `Sponsor Exchange report ${ref || '(no reference)'}`, entity_type: 'sponsor', entity_id: ref || null }),
      });
      if (!res.ok) throw new Error(res.status === 429 ? 'Too many tries, please wait a few minutes' : 'That did not go through, try again');
      setDone(true);
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  }
  return (
    <div className="mx-auto max-w-[640px]">
      <h1 className={H1}>Report a message</h1>
      <p className={SUB}>Tell us about a message you got through the EQMarket Sponsor Exchange that was unwanted, rude or not what it seemed. Our team reads every report.</p>
      <section className={PANEL}>
        {done ? <p role="status" className="text-sm text-moss">Thanks, we have your report and will look into it.</p> : (
          <form onSubmit={send} noValidate className="flex flex-col gap-4">
            {ref && <p className="text-[13px] text-muted">Message reference <span className="font-mono text-body">{ref}</span></p>}
            <div className="grid gap-4 sm:grid-cols-2">
              <label className={FIELD}>Your name<input className={INP} value={f.name} onChange={set('name')} autoComplete="name" maxLength={100} /></label>
              <label className={FIELD}>Your email<input className={INP} type="email" inputMode="email" value={f.email} onChange={set('email')} autoComplete="email" maxLength={200} /></label>
            </div>
            <label className={FIELD}>What happened<textarea className={INP} rows={5} value={f.message} onChange={set('message')} maxLength={3000} /></label>
            {err && <p role="alert" className="text-[13px] text-blood">{err}</p>}
            <button type="submit" className={`${BTN_PRIMARY} w-fit`} disabled={busy}>{busy ? 'Sending…' : 'Send report'}</button>
          </form>
        )}
      </section>
    </div>
  );
}

export default function MarketReport() {
  return <Suspense><Report /></Suspense>;
}
