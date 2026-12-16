'use client';
// "Get alerts" for PIX6 (Web Push, API migration 172): a ping 15 minutes
// before a featured class locks and when its results are in. Shows only for
// logged-in players on a browser that can receive pushes.
// variant: 'button' (pill), 'icon' (round bell for a screen header), 'prompt'
// (card after a team is locked in, hidden once alerts are on).
import { useEffect, useState } from 'react';
import { API } from '../lib/api';
import ui from './Pix6Ui.module.css';
import { alertsState, isIos, isStandalone, keyBytes } from '../lib/pix6-install.mjs';
import { useAuth } from './auth';

const WHY = 'A ping 15 minutes before a class locks, and when its results are in.';

function BellIcon({ on }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className={`h-4 w-4 shrink-0 ${on ? 'text-gold' : ''}`} fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 8a5 5 0 0 1 10 0c0 4 1.5 5.5 1.5 5.5h-13S5 12 5 8ZM8.5 16.5a1.6 1.6 0 0 0 3 0" />
    </svg>
  );
}

const send = (method, body) => fetch(`${API}/push/subscriptions`, {
  method, credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
}).then((r) => (r.ok ? r : Promise.reject(new Error(String(r.status)))));

export default function Pix6Alerts({ className = '', variant = 'button' }) {
  const { user } = useAuth();
  const [setup, setSetup] = useState(null); // { show, key, reg }
  const [state, setState] = useState('off'); // off | busy | on | blocked
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!user || !('serviceWorker' in navigator)) { setSetup(null); return undefined; }
    let live = true;
    (async () => {
      const [reg, key] = await Promise.all([
        navigator.serviceWorker.getRegistration(),
        fetch(`${API}/push/key`, { cache: 'no-store' }).then((r) => r.json()).then((j) => j.data?.public_key).catch(() => null),
      ]);
      const show = alertsState({ loggedIn: true, hasPush: !!reg?.pushManager, hasWorker: !!reg, publicKey: key, ios: isIos(navigator), standalone: isStandalone() });
      const sub = show === 'ready' ? await reg.pushManager.getSubscription() : null;
      if (!live) return;
      setSetup({ show, key, reg });
      setState(sub ? 'on' : window.Notification?.permission === 'denied' ? 'blocked' : 'off');
    })().catch(() => {});
    return () => { live = false; };
  }, [user]);

  if (!setup || setup.show === 'hidden') return null;
  if (setup.show === 'install-first') {
    if (variant === 'icon') return null;
    return <p className={`text-[13px] text-muted ${className}`}>Add PIX6 to your Home Screen to get alerts.</p>;
  }

  const turnOn = async () => {
    setState('busy');
    setError(null);
    let sub = null;
    try {
      if (await Notification.requestPermission() !== 'granted') { setState('blocked'); return; }
      sub = await setup.reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(setup.key) });
      await send('POST', sub.toJSON());
      setState('on');
    } catch {
      await sub?.unsubscribe().catch(() => {});
      setState('off');
      setError('Alerts could not be turned on. Try again.');
    }
  };
  // Off at once; the browser and the server catch up behind it.
  const turnOff = async () => {
    setState('off');
    setError(null);
    const sub = await setup.reg.pushManager.getSubscription();
    if (!sub) return;
    send('DELETE', { endpoint: sub.endpoint }).catch(() => {});
    sub.unsubscribe().catch(() => {});
  };

  if (state === 'blocked') {
    if (variant === 'icon') return null;
    return <p className={`text-[13px] text-muted ${className}`}>Alerts are blocked for this site. Allow notifications in your browser settings to get them.</p>;
  }
  const on = state === 'on';
  const busy = state === 'busy';
  const toggle = on ? turnOff : turnOn;
  const errorLine = error && <p role="alert" className="text-[13px] text-blood">{error}</p>;

  if (variant === 'icon') {
    return (
      <button type="button" onClick={toggle} disabled={busy} aria-pressed={on} aria-busy={busy} title={WHY}
        aria-label={on ? 'Alerts on. Turn off' : 'Get alerts'}
        className={`${ui.soft} relative flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full disabled:cursor-wait ${on ? '!bg-gold/15' : ''} ${className}`}>
        <BellIcon on={on} />
        {!on && <span aria-hidden="true" className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-gold" />}
      </button>
    );
  }
  if (variant === 'prompt') {
    if (on) return null;
    return (
      <div className={`${ui.card} ${ui.rise} flex items-center gap-3 p-4 ${className}`}>
        <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gold/15"><BellIcon on /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-white">Don't miss the next class</p>
          <p className="text-[13px] text-muted">Get a ping 15 minutes before it locks, and when results are in.</p>
          {errorLine}
        </div>
        <button type="button" onClick={turnOn} disabled={busy} aria-busy={busy}
          className={`${ui.press} h-10 shrink-0 cursor-pointer rounded-full bg-white px-4 text-[14px] font-semibold text-black disabled:cursor-wait`}>{busy ? 'Turning on…' : 'Turn on'}</button>
      </div>
    );
  }
  return (
    <div className={`flex flex-col items-start gap-1 ${className}`}>
      <button type="button" onClick={toggle} disabled={busy} aria-pressed={on} aria-busy={busy} title={WHY}
        className={`${ui.soft} inline-flex h-11 cursor-pointer items-center gap-2 rounded-full px-4 text-[14px] font-semibold disabled:cursor-wait ${on ? '!bg-gold/15 text-white' : ''}`}>
        <BellIcon on={on} />
        {busy ? 'Turning on…' : on ? 'Alerts on' : 'Get alerts'}
      </button>
      {errorLine}
    </div>
  );
}
