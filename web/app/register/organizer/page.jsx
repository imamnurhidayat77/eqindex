'use client';
import Link from 'next/link';
import { useState } from 'react';
import { API } from '../../../lib/api';
import { useAuth } from '../../../components/auth';
import Dropdown from '../../../components/Dropdown';
import AuthShell, { FIELD, INPUT_H, SUBMIT, ERROR_BOX } from '../../../components/AuthShell';
import { H1, INP, BTN_PRIMARY, LINK } from '../../../lib/tokens';
import { SITE_NAME } from '../../../lib/products';

// Organiser application. The ORGANIZER role is never self-granted: this
// page makes a normal account (when signed out) and sends an application
// (corrections, entity_type 'organizer') that an admin approves in
// Admin > Organisers. Approval needs an account with the same email.
const REGIONS = [
  'Northland', 'Auckland', 'Waikato', 'Bay of Plenty', 'Gisborne', 'Hawke’s Bay',
  'Taranaki', 'Manawatū-Whanganui', 'Wellington', 'Tasman', 'Nelson', 'Marlborough',
  'West Coast', 'Canterbury', 'Otago', 'Southland', 'Nationwide',
];
const MIN_PASSWORD = 8;
const MIN_ABOUT = 20;

async function sendApplication({ name, email, org, region, about, phone }) {
  const message = [
    `Organiser application from ${name} <${email}>`,
    '',
    `Organisation: ${org}`,
    `Region: ${region}`,
    phone ? `Phone: ${phone}` : null,
    '',
    `Shows:\n${about}`,
  ].filter((x) => x !== null).join('\n');
  const res = await fetch(`${API}/corrections`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: name.slice(0, 100),
      email,
      // "Organizer application — <org>": the API names the organiser from this on approval.
      subject: `Organizer application — ${org}`.slice(0, 150),
      entity_type: 'organizer',
      message: message.slice(0, 5000),
    }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || 'Could not send your application, try again.');
}

export default function OrganiserApply() {
  const { user, loading, register } = useAuth();
  const [f, setF] = useState({ name: '', email: '', password: '', org: '', region: '', about: '', phone: '' });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sent, setSent] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setErr('');
    if (!user && f.password.length < MIN_PASSWORD) { setErr(`Password must be at least ${MIN_PASSWORD} characters.`); return; }
    if (!f.region) { setErr('Choose the region your shows are in.'); return; }
    if (f.about.trim().length < MIN_ABOUT) { setErr('Tell us a little about the shows you run (a sentence or two).'); return; }
    setBusy(true);
    try {
      const name = (user?.name || f.name).trim();
      const email = (user?.email || f.email).trim().toLowerCase();
      let claimSent = false;
      if (!user) {
        const res = await register({ name, email, password: f.password, role: 'PUBLIC' });
        claimSent = !!res?.claim_sent;
      }
      await sendApplication({ name, email, org: f.org.trim(), region: f.region, about: f.about.trim(), phone: f.phone.trim() });
      setSent({ email, claimSent });
    } catch (ex) { setErr(ex.message); }
    setBusy(false);
  }

  if (sent) {
    return (
      <div className="md:py-6"><AuthShell>
        <p className="eyebrow">Application sent</p>
        <h1 className={`${H1} mt-3`}>Thanks, we have it</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          The {SITE_NAME} team reviews every organiser application and replies to <b className="text-body">{sent.email}</b>.
          Once approved, log in and you land in the organiser console.
        </p>
        {sent.claimSent && (
          <p className="mt-3 text-sm leading-relaxed text-muted">
            This email already had entries or orders, so we also sent a link to set your password. Open it within one hour.
          </p>
        )}
        <p className="mt-8 border-t border-line pt-6 text-sm text-muted"><Link className={LINK} href="/">Back to home</Link></p>
      </AuthShell></div>
    );
  }

  return (
    <div className="md:py-6"><AuthShell>
      <p className="eyebrow">For show organisers</p>
      <h1 className={`${H1} mt-3`}>Run your show on {SITE_NAME}</h1>
      <p className="mb-7 text-sm leading-relaxed text-muted">
        Entries, start lists, live scoring and results in one place. Tell us about your shows and we will set up your organiser account.
      </p>
      <form onSubmit={submit} className="flex flex-col gap-5">
        {loading ? (
          <p className="text-sm text-muted" role="status">Checking your account…</p>
        ) : user ? (
          <p className="border border-line bg-card2 px-3 py-2.5 text-[13px] text-muted">
            Applying as <b className="text-body">{user.name}</b> ({user.email}).
          </p>
        ) : (
          <>
            <label className={FIELD}>Your name
              <input className={`${INP} ${INPUT_H}`} required maxLength={100} autoComplete="name" value={f.name} onChange={set('name')} />
            </label>
            <label className={FIELD}>Email address
              <input className={`${INP} ${INPUT_H}`} type="email" required autoComplete="email"
                placeholder="you@example.co.nz" value={f.email} onChange={set('email')} />
            </label>
            <div className={FIELD}>
              <label htmlFor="org-password">Password</label>
              <span className="relative block">
                <input id="org-password" className={`${INP} ${INPUT_H} pr-16`} type={show ? 'text' : 'password'} required
                  minLength={MIN_PASSWORD} maxLength={72} autoComplete="new-password" value={f.password} onChange={set('password')} />
                <button type="button" onClick={() => setShow((v) => !v)} aria-pressed={show}
                  aria-label={show ? 'Hide password' : 'Show password'}
                  className="absolute right-1 top-1/2 h-9 -translate-y-1/2 px-3 text-[13px] text-muted hover:text-white">
                  {show ? 'Hide' : 'Show'}
                </button>
              </span>
              <span className="text-[12px] font-normal text-faint">At least {MIN_PASSWORD} characters. Already have an account? <Link className={LINK} href="/login?next=/register/organizer">Log in first</Link>.</span>
            </div>
          </>
        )}
        <label className={FIELD}>Club, show or organisation
          <input className={`${INP} ${INPUT_H}`} required minLength={2} maxLength={100}
            placeholder="Takapoto Estate" value={f.org} onChange={set('org')} />
        </label>
        <div className={FIELD}>
          <span>Region</span>
          <Dropdown ariaLabel="Region" value={f.region} placeholder="Choose a region" block searchable
            options={REGIONS.map((r) => ({ value: r, label: r }))}
            onSelect={(o) => setF({ ...f, region: o.value })} buttonClassName="h-11" />
        </div>
        <label className={FIELD}>Your shows
          <textarea className={`${INP} min-h-[110px] w-full text-[15px] leading-relaxed`} required maxLength={3000}
            placeholder="Which shows you run, roughly when, and how many riders." value={f.about} onChange={set('about')} />
        </label>
        <label className={FIELD}><span>Phone <span className="font-normal text-faint">(optional)</span></span>
          <input className={`${INP} ${INPUT_H}`} type="tel" maxLength={40} autoComplete="tel" value={f.phone} onChange={set('phone')} />
        </label>
        {err && <p role="alert" className={ERROR_BOX}>{err}</p>}
        <button className={`${BTN_PRIMARY} ${SUBMIT} mt-1`} disabled={busy || loading}>
          {busy && <span className="spinner" aria-hidden="true" />}{busy ? 'Sending…' : 'Send application'}
        </button>
      </form>
    </AuthShell></div>
  );
}
