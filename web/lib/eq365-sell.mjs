// The EQ365 sell form and My listings: photo checks and order, the video
// link, field validation and listing status. Pure, so it is unit tested
// (lib/__tests__/eq365-sell.test.mjs). Limits mirror the API
// (api/src/routes/eq365.js: IMAGE_MIMES, IMAGE_MAX_BYTES; lib MAX_IMAGES).
import { toCents, videoEmbed } from './eq365.mjs';

export const MAX_PHOTOS = 8;
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const PHOTO_MAX_MB = 12;
const PHOTO_MAX_BYTES = PHOTO_MAX_MB * 1024 * 1024;

// Why a chosen file cannot be a listing photo, or null when it can.
export function photoProblem(file) {
  if (!file) return 'No file chosen';
  if (!PHOTO_TYPES.includes(file.type)) return `${file.name || 'That file'} is not a JPEG, PNG or WebP photo`;
  if (file.size > PHOTO_MAX_BYTES) return `${file.name || 'That photo'} is over ${PHOTO_MAX_MB} MB`;
  return null;
}

// The list with one item moved to a new place (the first is the cover).
export function movePhoto(list, from, to) {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

// A YouTube or Vimeo link in any common shape, as the canonical URL the API
// stores (api lib cleanVideoUrl), or null.
export function canonicalVideo(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.replace(/^(www\.|m\.)/, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.slice(1);
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = u.searchParams.get('v') || /^\/(?:embed|shorts|live)\/([^/]+)/.exec(u.pathname)?.[1] || null;
  } else if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const vid = /(\d{6,12})/.exec(u.pathname)?.[1];
    return vid ? `https://vimeo.com/${vid}` : null;
  }
  return id && /^[\w-]{11}$/.test(id) ? `https://www.youtube.com/watch?v=${id}` : null;
}

// Embed address for the small preview, or null.
export const videoPreview = (raw) => videoEmbed(canonicalVideo(raw));

// Blank (or saved) form values, as the inputs hold them.
export const tackDraft = (l, user) => ({
  title: l?.title || '', category_id: l?.category_id || '', brand: l?.brand || '',
  description: l?.description || '', price: l?.price_cents == null ? '' : String(l.price_cents / 100),
  region: l?.region || '', seller_name: l?.seller_name || user?.name || '', video_url: l?.video_url || '',
});

// Field errors a person can act on; empty when the listing can be sent.
export function tackErrors(f, photoCount) {
  const e = {};
  if (photoCount < 1) e.photos = 'Add at least one photo';
  if (f.video_url.trim() && !canonicalVideo(f.video_url)) e.video_url = 'Use a YouTube or Vimeo link';
  if (!f.title.trim()) e.title = 'Say what you are selling';
  if (!f.category_id) e.category_id = 'Choose a category';
  if (f.description.trim().length < 20) e.description = 'Add a few lines: size, age, condition, what is included';
  const price = toCents(f.price);
  if (price === null) e.price = 'Add a price';
  else if (Number.isNaN(price)) e.price = 'Price must be a number, like 450';
  else if (price < 100) e.price = 'Price must be at least $1';
  if (!f.region) e.region = 'Choose where it is';
  if (!f.seller_name.trim()) e.seller_name = 'Add the name buyers see';
  return e;
}

// Request body for /api/my-listings.
export const tackBody = (f) => ({
  title: f.title.trim(), category_id: f.category_id || null, brand: f.brand.trim(), description: f.description.trim(),
  price_cents: toCents(f.price), region: f.region, seller_name: f.seller_name.trim(), video_url: canonicalVideo(f.video_url),
});

// Status shown on My listings. Paused is an archived listing kept by its seller.
export function listingState(l) {
  if (l.status === 'archived' && l.details?.paused === true) return { key: 'paused', label: 'Paused' };
  return {
    draft: { key: 'draft', label: 'Pending review' },
    live: { key: 'live', label: 'Live' },
    sold: { key: 'sold', label: 'Sold' },
  }[l.status] || { key: 'archived', label: 'Removed' };
}
