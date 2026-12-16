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

export function installHint({ standalone, ios, hasPrompt, dismissedAt, now = Date.now() }) {
  if (standalone) return null;
  const dismissed = Number(dismissedAt) || 0;
  if (dismissed && now - dismissed < DISMISS_DAYS * DAY_MS) return null;
  if (hasPrompt) return 'prompt';
  return ios ? 'ios' : null;
}
