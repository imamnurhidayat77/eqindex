// QR code as one SVG path, drawn in the browser (no external QR service).
// Same approach as web-bossmedia/lib/qr-svg.mjs.
import { encode } from 'uqr';

// Quiet zone in modules: scanners need 4 by spec.
const QUIET_ZONE = 4;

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

// The entry ref inside a scanned QR (the check-in link) or typed by hand.
const REF_IN_TEXT = /EN-[A-Z0-9]{6}/;
export function refFrom(text) {
  const m = String(text || '').toUpperCase().replace(/\s+/g, '').match(REF_IN_TEXT);
  return m ? m[0] : null;
}

export const checkinPath = (ref) => `/organizer/checkin?ref=${encodeURIComponent(ref)}`;
