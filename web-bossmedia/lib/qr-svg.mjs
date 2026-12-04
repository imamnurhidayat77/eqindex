// QR code as one SVG path, rendered in the browser so secrets (like the
// otpauth:// URI for two-factor) never leave the page for an external service.
import { encode } from 'uqr';

// Quiet zone in modules. Scanners need 4 by spec, the card padding adds the rest.
const QUIET_ZONE = 2;

export function qrPath(text, { ecc = 'M' } = {}) {
  const { data, size } = encode(String(text), { ecc, border: 0 });
  let d = '';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (data[y][x]) d += `M${x + QUIET_ZONE} ${y + QUIET_ZONE}h1v1h-1z`;
    }
  }
  return { size: size + QUIET_ZONE * 2, d };
}

// "ABCDEFGH..." -> "ABCD EFGH ..." so a typed key is easy to check by eye.
export function groupKey(secret, every = 4) {
  return String(secret || '').replace(/\s+/g, '').replace(new RegExp(`(.{${every}})(?=.)`, 'g'), '$1 ');
}
