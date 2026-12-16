// PIX6 forms show their own message instead of the browser's validation
// bubble (Imam 2026-12-17: no browser-style alerts in the app). Pure, tested.
export function fieldMessage(validity, { label = 'This field', type = 'text', minLength = 0 } = {}) {
  if (validity.valueMissing) return `${label} is required.`;
  if (validity.typeMismatch && type === 'email') return 'Enter a valid email address, like you@example.co.nz.';
  if (validity.tooShort) return `${label} needs at least ${minLength} characters.`;
  if (validity.tooLong) return `${label} is too long.`;
  if (validity.patternMismatch || validity.typeMismatch) return `Check the ${label.toLowerCase()}.`;
  return `Check the ${label.toLowerCase()}.`;
}
