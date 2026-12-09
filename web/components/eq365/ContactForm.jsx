'use client';
// One message form for EQ365: a seller enquiry on a listing, Ask an expert,
// and Sell with EQ365. Name, email, optional phone, the caller's own extra
// fields, then the message. `send` posts it and throws a readable error.
import { useState } from 'react';
import { BTN_PRIMARY, INP } from '../../lib/tokens';

const LABEL = 'flex flex-col gap-1.5 text-[13px] text-muted';

function Extra({ field, value, onChange }) {
  const title = field.optional ? <span>{field.label} <span className="text-faint">(optional)</span></span> : field.label;
  return (
    <label className={`${LABEL} sm:col-span-2`}>{title}
      {field.options ? (
        <select className={INP} required={!field.optional} value={value} onChange={onChange}>
          <option value="" disabled>Choose one</option>
          {field.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      ) : (
        <input className={INP} required={!field.optional} maxLength={field.max || 300} value={value} onChange={onChange} placeholder={field.placeholder} />
      )}
    </label>
  );
}

export default function ContactForm({ heading, intro = null, extra = [], messageLabel = 'Message', placeholder, submitLabel = 'Send message', send, sent }) {
  const [f, setF] = useState(() => Object.fromEntries(['name', 'email', 'phone', 'message', ...extra.map((x) => x.key)].map((k) => [k, ''])));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  if (done) {
    return (
      <div role="status" className="rounded-xl border border-gold/30 bg-ink/70 p-5">
        <p className="text-[16px] font-semibold text-white">Message sent.</p>
        <p className="mt-1 text-[14px] text-muted">{sent(f)}</p>
      </div>
    );
  }
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr('');
    try { await send(f); setDone(true); } catch (e2) { setErr(e2.message); }
    setBusy(false);
  }
  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {heading && <p className="text-[15px] font-semibold text-white sm:col-span-2">{heading}</p>}
      {intro && <p className="-mt-1 text-[14px] text-muted sm:col-span-2">{intro}</p>}
      <label className={LABEL}>Name<input className={INP} required maxLength={100} autoComplete="name" value={f.name} onChange={set('name')} /></label>
      <label className={LABEL}>Email<input className={INP} type="email" required maxLength={200} autoComplete="email" value={f.email} onChange={set('email')} /></label>
      <label className={`${LABEL} sm:col-span-2`}><span>Phone <span className="text-faint">(optional)</span></span><input className={INP} type="tel" maxLength={40} autoComplete="tel" value={f.phone} onChange={set('phone')} /></label>
      {extra.map((x) => <Extra key={x.key} field={x} value={f[x.key]} onChange={set(x.key)} />)}
      <label className={`${LABEL} sm:col-span-2`}>{messageLabel}
        <textarea className={INP} rows={4} required maxLength={2000} value={f.message} onChange={set('message')} placeholder={placeholder} /></label>
      {err && <p role="alert" className="text-[13px] text-blood sm:col-span-2">{err}</p>}
      <button type="submit" className={`${BTN_PRIMARY} h-11 px-6 text-[14px] sm:col-span-2 sm:justify-self-start`} disabled={busy}>{busy ? 'Sending…' : submitLabel}</button>
    </form>
  );
}
