// Client-side hint only. The API enforces the real rule (8 to 72 chars).
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72;

const COMMON = ['password', '12345678', '123456789', 'qwerty', 'letmein', 'iloveyou', 'bossmedia', 'admin'];
const LABELS = ['Too short', 'Weak', 'Fair', 'Good', 'Strong'];

// score 0..4. 0 means it will be rejected.
export function passwordStrength(pw) {
  const s = String(pw || '');
  if (s.length < PASSWORD_MIN || s.length > PASSWORD_MAX) return { score: 0, label: s.length > PASSWORD_MAX ? 'Too long' : LABELS[0] };
  const lower = s.toLowerCase();
  if (COMMON.some((c) => lower.includes(c)) || /^(.)\1+$/.test(s)) return { score: 1, label: LABELS[1] };
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(s)).length;
  let score = 1;
  if (s.length >= 12) score++;
  if (s.length >= 16) score++;
  if (classes >= 3) score++;
  score = Math.min(4, Math.max(1, score));
  return { score, label: LABELS[score] };
}
