// Which "add PIX6 to your home screen" hint to show, if any.
// Chrome/Edge/Android hand us an install prompt (beforeinstallprompt).
// iOS has none, so there we show how to do it from the Share menu.

export const DISMISS_KEY = 'pix6-install-dismissed';
// After "Not now" the hint stays away this long.
export const DISMISS_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

// iPadOS reports itself as a Mac, the touch screen gives it away.
export function isIos({ userAgent = '', maxTouchPoints = 0 } = {}) {
  return /iphone|ipad|ipod/i.test(userAgent) || (/macintosh/i.test(userAgent) && maxTouchPoints > 1);
}

// Opened from the home screen (installed app), in the browser only.
export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

export function installHint({ standalone, ios, hasPrompt, dismissedAt, now = Date.now() }) {
  if (standalone) return null;
  const dismissed = Number(dismissedAt) || 0;
  if (dismissed && now - dismissed < DISMISS_DAYS * DAY_MS) return null;
  if (hasPrompt) return 'prompt';
  return ios ? 'ios' : null;
}

// "Get alerts" (Web Push): who sees the button. iOS only delivers pushes to
// the installed home-screen app, so in Safari the install hint comes first.
export function alertsState({ loggedIn, hasPush, hasWorker, publicKey, ios, standalone }) {
  if (!loggedIn || !publicKey || !hasWorker) return 'hidden';
  if (ios && !standalone) return 'install-first';
  return hasPush ? 'ready' : 'hidden';
}

// VAPID public key (base64url) -> bytes for PushManager.subscribe.
export function keyBytes(base64url) {
  const b64 = String(base64url).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
