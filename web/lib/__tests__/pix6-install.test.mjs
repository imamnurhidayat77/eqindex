import test from 'node:test';
import assert from 'node:assert/strict';
import { DISMISS_DAYS, installHint, isIos } from '../pix6-install.mjs';

const DAY = 24 * 60 * 60 * 1000;
const now = 1_800_000_000_000;

test('iPhone, iPad and iPadOS-as-Mac count as iOS, Android does not', () => {
  assert.equal(isIos({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }), true);
  assert.equal(isIos({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 }), true);
  assert.equal(isIos({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 }), false);
  assert.equal(isIos({ userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9)' }), false);
});

test('installed app never shows the hint', () => {
  assert.equal(installHint({ standalone: true, ios: true, hasPrompt: true, now }), null);
});

test('browser prompt wins, iOS gets the Share-menu hint, others nothing', () => {
  assert.equal(installHint({ standalone: false, ios: false, hasPrompt: true, now }), 'prompt');
  assert.equal(installHint({ standalone: false, ios: true, hasPrompt: false, now }), 'ios');
  assert.equal(installHint({ standalone: false, ios: false, hasPrompt: false, now }), null);
});

test('"Not now" hides it for the dismiss window, then it may come back', () => {
  const recent = now - (DISMISS_DAYS - 1) * DAY;
  const old = now - (DISMISS_DAYS + 1) * DAY;
  assert.equal(installHint({ standalone: false, ios: true, hasPrompt: false, dismissedAt: String(recent), now }), null);
  assert.equal(installHint({ standalone: false, ios: true, hasPrompt: false, dismissedAt: String(old), now }), 'ios');
  assert.equal(installHint({ standalone: false, ios: true, hasPrompt: false, dismissedAt: 'junk', now }), 'ios');
});
