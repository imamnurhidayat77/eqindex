'use client';
import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth, safeNext } from '../../components/auth';
import AuthShell, { FIELD, INPUT_H, SUBMIT, ERROR_BOX } from '../../components/AuthShell';
import { H1, INP, BTN, BTN_PRIMARY, LINK } from '../../lib/tokens';
import { SITE_NAME } from '../../lib/products';
import { loginReason } from '../../lib/public-paths';

// An explicit ?next= wins. Without one, admins land on the admin dashboard,
// show organisers on their organiser console, everyone else on the home page.
const HOME_BY_ROLE = { ADMIN: '/admin', ORGANIZER: '/organizer' };
const homeFor = (u) => HOME_BY_ROLE[u?.role] || '/';

function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}

function LoginForm() {
  const { user, loading, login, verifyMfa, logout } = useAuth();
  const router = useRouter();
  const asked = safeNext(useSearchParams().get('next'));
  const next = asked || homeFor(user);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [challenge, setChallenge] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyOut, setBusyOut] = useState(false);
  // Login just succeeded: navigation is in flight. Show a loading screen
  // (never the "Already logged in" card) until the destination commits.
  const [done, setDone] = useState(false);
  // Already authenticated (back button / stale link): forward instead of
  // stranding on a dead-end card. All hooks stay above every early return.
  useEffect(() => {
    if (!done && !loading && user) router.replace(next);
  }, [done, loading, user, next, router]);

  // Full page load (not router.push) so the destination's SSR streams in
  // with its own skeleton.
  function land(me) {
    setDone(true);
    window.location.assign(asked || homeFor(me));
  }
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setErr(''); setBusy(true);
    try {
      const me = await login(email.trim(), password);
      if (me?.mfa_required) { setChallenge(me.challenge); setBusy(false); return; }
      land(me);
    } catch (ex) { setErr(ex.message); setBusy(false); }
  }
  async function submitCode(e) {
    e.preventDefault();
    if (busy) return;
    const token = code.replace(/\s/g, '');
    if (!/^\d{6}$/.test(token)) { setErr('Enter the 6-digit code from your authenticator app.'); return; }
    setErr(''); setBusy(true);
    try { land(await verifyMfa(challenge, token)); }
    catch (ex) { setErr(ex.message); setBusy(false); }
  }

  if (done) {
    return (
      <AuthShell>
        <h1 className={H1}>Signing you in</h1>
        <p className="mt-3 flex items-center gap-2 text-sm text-muted" role="status">
          <span className="spinner spinner-gold" aria-hidden="true" /> Taking you to your page…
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
            {busyOut ? 'Logging out…' : `Log out ${user.name.split(' ')[0]} and switch account`}
          </button>
        </div>
      </AuthShell>
    );
  }
  if (challenge) {
    return (
      <AuthShell>
        <p className="eyebrow">Two-step check</p>
        <h1 className={`${H1} mt-3`}>Enter your code</h1>
        <p className="mb-7 text-sm leading-relaxed text-muted">Open your authenticator app and type the 6-digit code for {SITE_NAME}.</p>
        <form onSubmit={submitCode} className="flex flex-col gap-5">
          <label className={FIELD}>Authenticator code
            <input className={`${INP} ${INPUT_H} tracking-[0.3em] tabular-nums`} required autoFocus inputMode="numeric"
              autoComplete="one-time-code" maxLength={7} placeholder="123456" value={code} onChange={(e) => setCode(e.target.value)} />
          </label>
          {err && <p role="alert" className={ERROR_BOX}>{err}</p>}
          <button className={`${BTN_PRIMARY} ${SUBMIT}`} disabled={busy}>
            {busy && <Spinner />}{busy ? 'Checking…' : 'Verify and log in'}
          </button>
        </form>
        <button type="button" onClick={() => { setChallenge(''); setCode(''); setPassword(''); setErr(''); }}
          className="mt-5 text-sm text-muted underline decoration-line underline-offset-4 hover:text-white">
          Use a different account
        </button>
      </AuthShell>
    );
  }
  return (
    <AuthShell>
      <h1 className={H1}>Log in</h1>
      {loginReason(asked) && <p role="status" className="mb-3 border border-line px-3 py-2 text-sm leading-relaxed text-body">{loginReason(asked)}</p>}
      <p className="mb-7 text-sm leading-relaxed text-muted">Welcome back. Use the email you signed up with.</p>
      <form onSubmit={submit} className="flex flex-col gap-5">
        <label className={FIELD}>Email address
          <input className={`${INP} ${INPUT_H}`} type="email" required autoComplete="email" autoFocus
            placeholder="you@example.co.nz" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <div className={FIELD}>
          <span className="flex items-center justify-between">
            <label htmlFor="login-password">Password</label>
            <Link href="/forgot" className="text-[13px] font-normal text-muted underline decoration-line underline-offset-4 hover:text-white">Forgot password?</Link>
          </span>
          <span className="relative block">
            <input id="login-password" className={`${INP} ${INPUT_H} pr-16`} type={show ? 'text' : 'password'} required
              autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <button type="button" onClick={() => setShow((v) => !v)} aria-pressed={show}
              aria-label={show ? 'Hide password' : 'Show password'}
              className="absolute right-1 top-1/2 h-9 -translate-y-1/2 px-3 text-[13px] text-muted hover:text-white">
              {show ? 'Hide' : 'Show'}
            </button>
          </span>
        </div>
        {err && <p role="alert" className={ERROR_BOX}>{err}</p>}
        <button className={`${BTN_PRIMARY} ${SUBMIT} mt-1`} disabled={busy}>
          {busy && <Spinner />}{busy ? 'Logging in…' : 'Log in'}
        </button>
      </form>
      <p className="mt-8 border-t border-line pt-6 text-sm text-muted">
        New to {SITE_NAME}?{' '}
        <Link className={LINK} href={asked ? `/register?next=${encodeURIComponent(asked)}` : '/register'}>Create an account</Link>
      </p>
    </AuthShell>
  );
}

export default function Login() {
  return (
    <div className="md:py-6">
      <Suspense>
        <LoginForm />
      </Suspense>
    </div>
  );
}
