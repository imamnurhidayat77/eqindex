// Sister sites of EQMedia and links into their one-login handshake
// (lib/cross-login.js). Pure: safe in client components.
export const CONTINUE_PATH = '/auth/continue';
// This site's key in ?from= (web/lib/bossmedia.js EQMEDIA).
export const EQMEDIA = 'eqmedia';
// The sister sites the handshake may talk to: an allowlist, never a URL from
// the query (a foreign site could log the visitor into its own account).
// NEXT_PUBLIC_* must be spelled out in full for Next to inline them.
const clean = (v) => String(v || '').trim().replace(/\/+$/, '');
export function sisterUrls(env = {
  NEXT_PUBLIC_EQINDEX_URL: process.env.NEXT_PUBLIC_EQINDEX_URL,
  NEXT_PUBLIC_EQEVENTS_URL: process.env.NEXT_PUBLIC_EQEVENTS_URL,
  NEXT_PUBLIC_EQ365_URL: process.env.NEXT_PUBLIC_EQ365_URL,
  NEXT_PUBLIC_EQX_URL: process.env.NEXT_PUBLIC_EQX_URL,
  NEXT_PUBLIC_PIX6_URL: process.env.NEXT_PUBLIC_PIX6_URL,
}) {
  return {
    // Same defaults as the header chips (components/figma.jsx).
    eqindex: clean(env.NEXT_PUBLIC_EQINDEX_URL || 'https://eqindex.vercel.app'),
    eqevents: clean(env.NEXT_PUBLIC_EQEVENTS_URL || 'https://eqevents.vercel.app'),
    eq365: clean(env.NEXT_PUBLIC_EQ365_URL),
    eqx: clean(env.NEXT_PUBLIC_EQX_URL),
    pix6: clean(env.NEXT_PUBLIC_PIX6_URL),
  };
}

// A link from here into a sister site's handshake (logs the visitor in there).
export function crossUrl(base, path) {
  if (!base) return null;
  return `${base}${CONTINUE_PATH}?next=${encodeURIComponent(path)}&from=${EQMEDIA}`;
}

