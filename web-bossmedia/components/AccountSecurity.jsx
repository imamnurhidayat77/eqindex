'use client';
// Account > Profile > Security: password, two-factor (authenticator app) and
// sign out, as one settings list. The 2FA QR is drawn here in the browser
// from the otpauth:// URI, never through an external QR service, because the
// URI carries the secret.
import { useEffect, useMemo, useRef, useState } from 'react';
import { API } from '../lib/api';
import { safeError } from '../lib/errors';
import { qrPath, groupKey } from '../lib/qr-svg.mjs';
import { passwordStrength, PASSWORD_MIN, PASSWORD_MAX } from '../lib/password-strength.mjs';
import styles from './AccountSecurity.module.css';

const COPIED_MS = 1600;

async function post(path, body) {
  const r = await fetch(`${API}${path}`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'That didn’t work. Try again.');
  return j;
}

export default function AccountSecurity() {
  return (
    <div className={styles.list}>
      <PasswordRow />
      <TwoFactorRow />
      <SignOutRow />
    </div>
  );
}

function Row({ icon, title, badge, desc, action, children }) {
  return (
    <section className={styles.row}>
      <div className={styles.head}>
        <span className={styles.icon} aria-hidden="true">{icon}</span>
        <div className={styles.text}>
          <h4 className={styles.title}>{title}{badge}</h4>
          <p className={styles.desc}>{desc}</p>
        </div>
        {action && <div className={styles.action}>{action}</div>}
      </div>
      {children && <div className={styles.body}>{children}</div>}
    </section>
  );
}

function Notice({ kind, children }) {
  if (!children) return null;
  return <p className={kind === 'error' ? styles.error : styles.ok} role={kind === 'error' ? 'alert' : 'status'}>{children}</p>;
}

/* ---------- Password ---------- */

function PasswordRow() {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState('');
  return (
    <Row
      icon={<KeyIcon />}
      title="Password"
      desc={done || 'Changing it signs you out on every device.'}
      action={!open && <button type="button" className="st-btn-ghost" onClick={() => { setDone(''); setOpen(true); }}>Change password</button>}
    >
      {open && <PasswordForm onCancel={() => setOpen(false)} onDone={(m) => { setOpen(false); setDone(m); }} />}
    </Row>
  );
}

function PasswordForm({ onCancel, onDone }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const strength = passwordStrength(next);
  const mismatch = confirm.length > 0 && confirm !== next;

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    if (!current) { setErr('Enter your current password.'); return; }
    if (next.length < PASSWORD_MIN) { setErr(`New password needs at least ${PASSWORD_MIN} characters.`); return; }
    if (next.length > PASSWORD_MAX) { setErr(`New password can be at most ${PASSWORD_MAX} characters.`); return; }
    if (next === current) { setErr('Pick a password you haven’t used here.'); return; }
    if (next !== confirm) { setErr('The new passwords don’t match.'); return; }
    setBusy(true);
    try {
      const j = await post('/auth/password', { current, next });
      if (j.relogin) {
        onDone('Password changed. Taking you to sign in…');
        setTimeout(() => { window.location.href = '/login?next=/account'; }, 1200);
      } else {
        onDone('Password changed.');
      }
    } catch (e2) { setErr(safeError(e2.message)); setBusy(false); }
  };

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <PasswordField label="Current password" autoComplete="current-password" value={current} onChange={setCurrent} autoFocus />
      <PasswordField label="New password" autoComplete="new-password" value={next} onChange={setNext} describedBy="pw-strength" maxLength={PASSWORD_MAX} />
      <div id="pw-strength" className={styles.meter} data-score={next ? strength.score : undefined} aria-live="polite">
        <span className={styles.bars} aria-hidden="true"><i /><i /><i /><i /></span>
        <span className={styles.meterLabel}>{next ? strength.label : `At least ${PASSWORD_MIN} characters. A short phrase works well.`}</span>
      </div>
      <PasswordField label="Confirm new password" autoComplete="new-password" value={confirm} onChange={setConfirm} invalid={mismatch} maxLength={PASSWORD_MAX} />
      {mismatch && <p className={styles.hint}>Doesn’t match yet.</p>}
      <Notice kind="error">{err}</Notice>
      <div className={styles.buttons}>
        <button type="submit" className="st-btn" disabled={busy}>{busy ? 'Saving…' : 'Save new password'}</button>
        <button type="button" className="st-btn-ghost" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function PasswordField({ label, value, onChange, autoComplete, autoFocus, describedBy, invalid, maxLength }) {
  const [shown, setShown] = useState(false);
  return (
    <label className={styles.field}>
      <span className={styles.label}>{label}</span>
      <span className={styles.inputWrap}>
        <input
          className={styles.input}
          type={shown ? 'text' : 'password'}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          spellCheck={false}
          value={value}
          maxLength={maxLength}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className={styles.reveal}
          aria-label={shown ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          aria-pressed={shown}
          onClick={() => setShown((s) => !s)}
        >
          {shown ? <EyeOffIcon /> : <EyeIcon />}
        </button>
      </span>
    </label>
  );
}

/* ---------- Two-factor ---------- */

function TwoFactorRow() {
  const [st, setSt] = useState(null); // null while loading, then { enabled, eligible }
  const [setup, setSetup] = useState(null); // { secret, otpauth_url } while enrolling
  const [turningOff, setTurningOff] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => fetch(`${API}/auth/mfa/status`, { credentials: 'include' })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => setSt(j?.data || { enabled: false, eligible: false }))
    .catch(() => setSt({ enabled: false, eligible: false }));
  useEffect(() => { load(); }, []);

  if (!st?.eligible) return null;

  // Every start mints a brand new secret on the server, so a key that was
  // shown (or screenshotted) earlier and never confirmed is useless.
  const start = async () => {
    setErr(''); setMsg(''); setBusy(true);
    try { const j = await post('/auth/mfa/setup'); setSetup(j.data); }
    catch (e) { setErr(safeError(e.message)); }
    setBusy(false);
  };

  const badge = st.enabled
    ? <span className={styles.badgeOn}>On</span>
    : <span className={styles.badgeOff}>Off</span>;

  let action = null;
  if (!setup && !turningOff) {
    action = st.enabled
      ? <button type="button" className="st-btn-ghost" onClick={() => { setMsg(''); setErr(''); setTurningOff(true); }}>Turn off</button>
      : <button type="button" className="st-btn" disabled={busy} onClick={start}>{busy ? 'Starting…' : 'Set up'}</button>;
  }

  return (
    <Row
      icon={<ShieldIcon />}
      title="Two-factor authentication"
      badge={badge}
      desc={st.enabled
        ? 'A code from your authenticator app is required each time you sign in.'
        : 'Add a 6-digit code from an authenticator app to every sign-in. Strongly recommended for accounts that handle payouts or admin.'}
      action={action}
    >
      {setup && (
        <TwoFactorSetup
          setup={setup}
          onCancel={() => setSetup(null)}
          onDone={() => { setSetup(null); setMsg('Two-factor is on. You’ll be asked for a code from your next sign-in.'); load(); }}
        />
      )}
      {turningOff && (
        <TwoFactorOff
          onCancel={() => setTurningOff(false)}
          onDone={() => { setTurningOff(false); setMsg('Two-factor is off.'); load(); }}
        />
      )}
      {(msg || err) && !setup && !turningOff && <><Notice kind="ok">{msg}</Notice><Notice kind="error">{err}</Notice></>}
    </Row>
  );
}

function TwoFactorSetup({ setup, onCancel, onDone }) {
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState(false);
  const qr = useMemo(() => qrPath(setup.otpauth_url), [setup.otpauth_url]);
  const lastTried = useRef('');
  const codeInput = useRef(null);

  const verify = async (value) => {
    if (busy) return;
    setErr('');
    if (!/^\d{6}$/.test(value)) { setErr('Enter the 6-digit code from your authenticator app.'); return; }
    lastTried.current = value;
    setBusy(true);
    try { await post('/auth/mfa/verify', { token: value }); onDone(); }
    catch (e) {
      // Clear and refocus so the next code can be typed straight away.
      setErr(safeError(e.message)); setBusy(false); setCode(''); lastTried.current = '';
      codeInput.current?.focus();
    }
  };

  const onCode = (v) => {
    const digits = v.replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    // Submit on the 6th digit (typed or pasted), once per distinct code.
    if (digits.length === 6 && digits !== lastTried.current) verify(digits);
  };

  return (
    <ol className={styles.steps}>
      <li className={styles.step}>
        <span className={styles.stepNo} aria-hidden="true">1</span>
        <div>
          <p className={styles.stepTitle}>Get an authenticator app</p>
          <p className={styles.stepText}>Google Authenticator, Microsoft Authenticator, 1Password or any app that supports time-based codes.</p>
        </div>
      </li>
      <li className={styles.step}>
        <span className={styles.stepNo} aria-hidden="true">2</span>
        <div className={styles.stepMain}>
          <p className={styles.stepTitle}>Scan this QR code with the app</p>
          <div className={styles.qrWrap}>
            <svg className={styles.qr} viewBox={`0 0 ${qr.size} ${qr.size}`} role="img" aria-label="QR code for your authenticator app" shapeRendering="crispEdges">
              <rect width={qr.size} height={qr.size} fill="#fff" />
              <path d={qr.d} fill="#000" />
            </svg>
            <div className={styles.manual}>
              {!manual ? (
                <button type="button" className={styles.textBtn} onClick={() => setManual(true)}>
                  Can’t scan it? Enter a setup key instead
                </button>
              ) : (
                <>
                  <p className={styles.stepText}>In the app choose <strong>Enter a setup key</strong> and use:</p>
                  <dl className={styles.keyList}>
                    <dt>Account</dt><dd>Boss Media</dd>
                    <dt>Key</dt>
                    <dd className={styles.keyRow}>
                      <code className={styles.key}>{groupKey(setup.secret)}</code>
                      <CopyButton text={setup.secret} label="Copy setup key" />
                    </dd>
                    <dt>Type</dt><dd>Time-based</dd>
                  </dl>
                </>
              )}
            </div>
          </div>
        </div>
      </li>
      <li className={styles.step}>
        <span className={styles.stepNo} aria-hidden="true">3</span>
        <form className={styles.stepMain} onSubmit={(e) => { e.preventDefault(); verify(code); }} noValidate>
          <label className={styles.field}>
            <span className={styles.stepTitle}>Enter the 6-digit code the app shows</span>
            <input
              ref={codeInput}
              className={`${styles.input} ${styles.otp}`}
              value={code}
              onChange={(e) => onCode(e.target.value)}
              placeholder="000000"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={6}
              aria-invalid={!!err || undefined}
            />
          </label>
          <Notice kind="error">{err}</Notice>
          <div className={styles.buttons}>
            <button type="submit" className="st-btn" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Verify and turn on'}</button>
            <button type="button" className="st-btn-ghost" disabled={busy} onClick={onCancel}>Cancel</button>
          </div>
          <p className={styles.hint}>Codes change every 30 seconds. If one is rejected, wait for the next one and check your phone’s clock is set automatically.</p>
        </form>
      </li>
    </ol>
  );
}

function TwoFactorOff({ onCancel, onDone }) {
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    if (!password) { setErr('Enter your password to turn two-factor off.'); return; }
    setBusy(true);
    try { await post('/auth/mfa/disable', { password }); onDone(); }
    catch (e2) { setErr(safeError(e2.message)); setBusy(false); }
  };
  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <p className={styles.warn}>Your account will only be protected by your password. Confirm with your password to continue.</p>
      <PasswordField label="Current password" autoComplete="current-password" value={password} onChange={setPassword} autoFocus />
      <Notice kind="error">{err}</Notice>
      <div className={styles.buttons}>
        <button type="submit" className="st-btn-ghost st-btn-danger" disabled={busy}>{busy ? 'Turning off…' : 'Turn off two-factor'}</button>
        <button type="button" className="st-btn-ghost" disabled={busy} onClick={onCancel}>Keep it on</button>
      </div>
    </form>
  );
}

function CopyButton({ text, label }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); } catch { return; }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_MS);
  };
  // Both labels stay in the grid so the button never changes width
  // (text swap study: https://microinteractions.dev/markdown/text-swap.md).
  return (
    <button type="button" className={styles.copy} onClick={copy} aria-label={copied ? 'Copied' : label} data-copied={copied || undefined}>
      <span className={styles.copyLabel} aria-hidden={copied}>Copy</span>
      <span className={styles.copyLabel} aria-hidden={!copied}>Copied</span>
    </button>
  );
}

/* ---------- Sign out ---------- */

function SignOutRow() {
  const [busy, setBusy] = useState(false);
  const out = async () => {
    if (busy) return;
    setBusy(true);
    try { await fetch(`${API}/auth/logout`, { method: 'POST', credentials: 'include' }); } catch { /* leave anyway */ }
    window.location.href = '/';
  };
  return (
    <Row
      icon={<ExitIcon />}
      title="Sign out"
      desc="End your session on this device."
      action={<button type="button" className="st-btn-ghost st-btn-danger" disabled={busy} onClick={out}>{busy ? 'Signing out…' : 'Sign out'}</button>}
    />
  );
}

/* ---------- Icons (stroke, 20px) ---------- */

const svgProps = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' };
function KeyIcon() { return <svg {...svgProps}><circle cx="8" cy="15" r="4" /><path d="M10.8 12.2 20 3M16 7l3 3M14 9l2 2" /></svg>; }
function ShieldIcon() { return <svg {...svgProps}><path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6l-7-3Z" /><path d="m9 12 2 2 4-4" /></svg>; }
function ExitIcon() { return <svg {...svgProps}><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H4" /></svg>; }
function EyeIcon() { return <svg {...svgProps} width={18} height={18}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>; }
function EyeOffIcon() { return <svg {...svgProps} width={18} height={18}><path d="M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.9M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18" /></svg>; }
