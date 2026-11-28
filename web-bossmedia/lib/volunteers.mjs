// Pure helpers for the organizer Volunteers page (node --test can import them).
import { splitEvents } from './organizer-events.mjs';

export const GRANT_MAX_CENTS = 1000000; // mirrors the API anti-typo cap (NZ$10,000)
export const QUICK_AMOUNTS = [1000, 2000, 5000, 10000];

// "25", "25.5", "$25.50", "1,000" -> cents. Null when it is not a usable amount.
export function parseAmountCents(input) {
  const s = String(input ?? '').replace(/[\s,$]/g, '').replace(/^NZ/i, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const cents = Math.round(Number(s) * 100);
  return cents >= 1 ? cents : null;
}

// Why an amount can't be granted, or null when it can.
export function amountProblem(cents, balanceCents) {
  if (cents === null) return 'Enter an amount, like 25 or 25.50.';
  if (cents < 100) return 'The smallest grant is NZ$1.';
  if (cents > GRANT_MAX_CENTS) return 'The largest single grant is NZ$10,000.';
  if (balanceCents !== undefined && balanceCents !== null && cents > Number(balanceCents)) {
    return 'That is more than your balance.';
  }
  return null;
}

// The event a crew page opens on: the next live or upcoming one, else the latest past one.
export function defaultEventId(events, now = Date.now()) {
  const { current, past } = splitEvents(events, now);
  return (current[0] || past[0])?.id || '';
}

// API errors in the organizer's words.
export function volunteerError(message) {
  const m = String(message || '');
  if (/no user with that email/i.test(m)) return 'No Boss Media account uses that email yet. Ask them to sign up with it, then add them again.';
  if (/already on the roster/i.test(m)) return 'They are already on this event’s crew.';
  if (/cannot add yourself/i.test(m)) return 'You can’t add yourself to your own crew.';
  if (/insufficient balance/i.test(m)) return 'Your balance is too low for that amount.';
  if (/not on this event roster/i.test(m)) return 'They are no longer on this event’s crew.';
  if (/valid \{?email/i.test(m)) return 'That email doesn’t look right.';
  return m ? m.charAt(0).toUpperCase() + m.slice(1) : 'Something went wrong. Try again.';
}

export const initialOf = (name, email) => String(name || email || '?').trim().charAt(0).toUpperCase() || '?';
