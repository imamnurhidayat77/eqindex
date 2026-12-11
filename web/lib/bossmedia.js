// The photo shop (built as Boss Media, now branded EQMedia, Charles
// 2026-12-08): EQIndex shows photos, buying happens there.
// Every photo/reel link in this app points out — nothing is sold here.
export const MEDIA_NAME = 'EQMedia';
// Its key in the one-login handshake (lib/cross-login.js, ?from=eqmedia).
export const EQMEDIA = 'eqmedia';
// Current live shop. bossmedia.nz is not live yet, so a Vercel project
// without NEXT_PUBLIC_BOSSMEDIA_URL (EQEvents) linked to a dead site.
const DEFAULT_MEDIA_URL = 'https://eqindex-t7do.vercel.app';
export const BOSSMEDIA_URL = (process.env.NEXT_PUBLIC_BOSSMEDIA_URL || DEFAULT_MEDIA_URL).replace(/\/+$/, '');

export const bossPhotoUrl = (id) => `${BOSSMEDIA_URL}/p/${encodeURIComponent(id)}`;

export const bossPhotosUrl = (params = {}) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== '' && v !== null && v !== undefined) q.set(k, String(v));
  }
  const s = q.toString();
  return `${BOSSMEDIA_URL}/photos${s ? `?${s}` : ''}`;
};

export const bossEventUrl = (slugOrId) => `${BOSSMEDIA_URL}/events/${encodeURIComponent(slugOrId)}`;
