'use client';
import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth, safeNext } from '../../components/auth';
import AuthShell, { FIELD, INPUT_H, SUBMIT, ERROR_BOX } from '../../components/AuthShell';
import { H1, INP, BTN, BTN_PRIMARY, LINK } from '../../lib/tokens';

// Roles a visitor may pick (the API allows only these three). Organisers,
// photographers and sponsors get their accounts from EQIndex, never here.
const ROLES = [
  { value: 'RIDER', title: 'Rider', text: 'Enter shows and see My entries' },
  { value: 'PUBLIC', title: 'Supporter', text: 'Parent, owner or fan' },
  { value: 'COACH', title: 'Coach', text: 'Follow the riders you coach' },
];
const MIN_PASSWORD = 8;

function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}

function RegisterForm() {
  const { user, loading, register, logout } = useAuth();
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next')) || '/';
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'RIDER' });
  const [show, setShow] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyOut, setBusyOut] = useState(false);
  const [claimSent, setClaimSent] = useState(false);
  // Account created: navigation is in flight.
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!loading && user && !done) router.replace(next);
  }, [loading, user, done, next, router]);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const short = form.password.length > 0 && form.password.length < MIN_PASSWORD;

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setErr('');
    if (form.password.length < MIN_PASSWORD) { setErr(`Password must be at least ${MIN_PASSWORD} characters.`); return; }
    setBusy(true);
    try {
      const res = await register({ name: form.name.trim(), email: form.email.trim(), password: form.password, role: form.role });
      if (res?.claim_sent) { setClaimSent(true); setBusy(false); return; }
      setDone(true);
      // Full page load so the destination streams in with its skeleton.
      window.location.assign(next);
    } catch (ex) { setErr(ex.message); setBusy(false); }
  }

  if (done) {
    return (
      <AuthShell>
        <h1 className={H1}>Creating your account</h1>
        <p className="mt-3 flex items-center gap-2 text-sm text-muted" role="status">
          <span className="spinner spinner-gold" aria-hidden="true" /> Taking you in…
        </p>
      </AuthShell>
    );
  }
  if (claimSent) {
    return (
      <AuthShell>
        <p className="eyebrow">Check your email</p>
        <h1 className={`${H1} mt-3`}>This email is already with us</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          Earlier entries or orders used <b className="text-body">{form.email.trim()}</b>, so we sent a link there. Open it
          within one hour to set your password, and those entries and orders stay with your account. Check your spam folder if it
          does not arrive in a few minutes.
        </p>
        <p className="mt-8 border-t border-line pt-6 text-sm text-muted">
          <Link className={LINK} href="/login">Back to log in</Link>
        </p>
      </AuthShell>
    );
  }
  if (!loading && user) {
    return (
      <AuthShell>
        <h1 className={H1}>Already logged in</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          You are logged in as <b className="text-body">{user.name}</b> ({user.email}). Taking you to your page…
        </p>
        <div className="mt-6 flex flex-col gap-3">
          <Link href={next} className={`${BTN_PRIMARY} ${SUBMIT} no-underline`}>Continue</Link>
          <button
            onClick={async () => { if (busyOut) return; setBusyOut(true); try { await logout(); } finally { setBusyOut(false); router.refresh(); } }}
            disabled={busyOut}
            className={`${BTN} ${SUBMIT} disabled:cursor-wait disabled:opacity-60`}
          >
            {busyOut && <Spinner />}
            {busyOut ? 'Logging out…' : `Log out ${user.name.split(' ')[0]} to make a new account`}
          </button>
        </div>
      </AuthShell>
    );
  }
  return (
    <AuthShell>
      <h1 className={H1}>Create account</h1>
      <p className="mb-7 text-sm leading-relaxed text-muted">Free. Entering a show without an account still works, an account just keeps it all together.</p>
      <form onSubmit={submit} className="flex flex-col gap-5">
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium text-body">I am a</legend>
          <div className="grid grid-cols-3 border border-line">
            {ROLES.map((r, i) => {
              const on = form.role === r.value;
              return (
                <label key={r.value}
                  className={`relative cursor-pointer px-3 py-3 transition-colors duration-150 ${i ? 'border-l border-line' : ''} ${on ? 'bg-card2 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.55)]' : 'hover:bg-card2/60'} has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-gold`}>
                  <input type="radio" name="role" value={r.value} checked={on} onChange={set('role')} className="sr-only" />
                  {on && <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[2px] bg-white" />}
                  <span className={`block text-[14px] font-semibold ${on ? 'text-white' : 'text-muted'}`}>{r.title}</span>
                  <span className="mt-0.5 block text-[12px] leading-snug text-faint">{r.text}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
        <label className={FIELD}>Full name
          <input className={`${INP} ${INPUT_H}`} required maxLength={100} autoComplete="name"
            placeholder="Sophie Bennett" value={form.name} onChange={set('name')} />
        </label>
        <label className={FIELD}>Email address
          <input className={`${INP} ${INPUT_H}`} type="email" required autoComplete="email"
            placeholder="you@example.co.nz" value={form.email} onChange={set('email')} />
        </label>
        <div className={FIELD}>
          <label htmlFor="register-password">Password</label>
          <span className="relative block">
            <input id="register-password" className={`${INP} ${INPUT_H} pr-16`} type={show ? 'text' : 'password'} required
              minLength={MIN_PASSWORD} maxLength={72} autoComplete="new-password" aria-describedby="register-password-hint"
              value={form.password} onChange={set('password')} />
            <button type="button" onClick={() => setShow((v) => !v)} aria-pressed={show}
              aria-label={show ? 'Hide password' : 'Show password'}
              className="absolute right-1 top-1/2 h-9 -translate-y-1/2 px-3 text-[13px] text-muted hover:text-white">
              {show ? 'Hide' : 'Show'}
            </button>
          </span>
          <span id="register-password-hint" className={`text-[12px] font-normal ${short ? 'text-blood' : 'text-faint'}`}>
            At least {MIN_PASSWORD} characters{short ? `, ${MIN_PASSWORD - form.password.length} more to go` : ''}.
          </span>
        </div>
        {err && <p role="alert" className={ERROR_BOX}>{err}</p>}
        <button className={`${BTN_PRIMARY} ${SUBMIT} mt-1`} disabled={busy}>
          {busy && <Spinner />}{busy ? 'Creating account…' : 'Create account'}
        </button>
        <p className="text-[12px] leading-relaxed text-faint">
          By creating an account you agree to the <Link className={LINK} href="/terms">Terms</Link> and <Link className={LINK} href="/privacy">Privacy policy</Link>.
        </p>
      </form>
      <div className="mt-8 space-y-2 border-t border-line pt-6 text-sm text-muted">
        <p>Have an account?{' '}
          <Link className={LINK} href={next !== '/' ? `/login?next=${encodeURIComponent(next)}` : '/login'}>Log in</Link></p>
        <p>Running a show? <Link className={LINK} href="/register/organizer">Apply for an organiser account</Link></p>
      </div>
    </AuthShell>
  );
}

export default function Register() {
  return (
    <div className="md:py-6">
      <Suspense>
        <RegisterForm />
      </Suspense>
    </div>
  );
}
