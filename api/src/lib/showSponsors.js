// Show and class sponsors (migration 143): input checks and the queries the
// console, the public pages and sign-off share. Routes in routes/showSponsors.js.
const { LiveInputError, UUID_RE } = require('./liveScoring');

const TIERS = ['naming', 'major', 'supporter'];
const LOGO_MIMES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_LOGO_BYTES = 500 * 1024;
const MAX_SHOW_SPONSORS = 40;
const MAX_DEAL = 300;
const MAX_CONTACT = 160;

// Sponsor name and website from the console. A website typed without
// https:// gets it, so "takapoto.co.nz" works.
function cleanSponsor(body, { create = false } = {}) {
  const b = body && typeof body === 'object' ? body : {};
  const out = {};
  if (create || 'name' in b) {
    const name = String(b.name ?? '').trim().replace(/\s+/g, ' ');
    if (!name) throw new LiveInputError('Give the sponsor a name');
    if (name.length > 120) throw new LiveInputError('Sponsor name is too long (max 120 characters)');
    out.name = name;
  }
  if ('link_url' in b) {
    let url = String(b.link_url ?? '').trim();
    if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
    if (url && (url.length > 300 || !/^https?:\/\/[^\s/$.?#][^\s]*\.[^\s]{2,}/i.test(url))) throw new LiveInputError('Website must be a web address like takapoto.co.nz');
    out.link_url = url || null;
  }
  // The sponsor's offer to riders ("10% off feed for riders at this show") and
  // how to reach them, shown on the show's sponsor page.
  for (const [k, label, max] of [['deal_text', 'Show deal', MAX_DEAL], ['contact', 'Contact', MAX_CONTACT]]) {
    if (!(k in b)) continue;
    const t = String(b[k] ?? '').trim().replace(/\s+/g, ' ');
    if (t.length > max) throw new LiveInputError(`${label} is too long (max ${max} characters)`);
    out[k] = t || null;
  }
  return out;
}

// The show's sponsor list: [{ sponsor_id, tier }] in display order.
function cleanSponsorList(list) {
  if (!Array.isArray(list)) throw new LiveInputError('Send the sponsor list');
  if (list.length > MAX_SHOW_SPONSORS) throw new LiveInputError(`At most ${MAX_SHOW_SPONSORS} sponsors per show`);
  const seen = new Set();
  return list.map((x, i) => {
    const id = String(x?.sponsor_id || '');
    if (!UUID_RE.test(id)) throw new LiveInputError('Unknown sponsor');
    if (seen.has(id)) throw new LiveInputError('A sponsor is listed twice');
    seen.add(id);
    const tier = TIERS.includes(x?.tier) ? x.tier : 'supporter';
    return { sponsor_id: id, tier, sort: i };
  });
}

// Detected image type of an upload (never the client's word), or a refusal.
async function checkLogo(file) {
  if (!file?.buffer?.length) return null;
  if (file.buffer.length > MAX_LOGO_BYTES) throw new LiveInputError('Logo is too big, keep it under 500 KB');
  const { fileTypeFromBuffer } = await import('file-type');
  const t = await fileTypeFromBuffer(file.buffer).catch(() => null);
  if (!t || !LOGO_MIMES.includes(t.mime)) throw new LiveInputError('Logo must be a PNG, JPEG or WebP image');
  return t.mime;
}

// Rows of the library that a show may use: its organiser's logos, or the
// show's own when no organiser is linked. $1 = event id.
const LIBRARY_WHERE = `s.active AND (s.organizer_id = (SELECT organizer_id FROM events WHERE id = $1)
  OR (s.event_id = $1 AND (SELECT organizer_id FROM events WHERE id = $1) IS NULL))`;

const logoUrl = (s) => (s.has_logo ? `/show-sponsors/${s.id}/logo?v=${new Date(s.logo_updated_at).getTime()}` : null);
const publicSponsor = (s) => ({ name: s.name, link_url: s.link_url, logo_url: logoUrl(s), tier: s.tier, deal_text: s.deal_text || null, contact: s.contact || null });

// A show's sponsors for public pages, naming first.
async function showSponsorsOf(db, eventId) {
  const { rows } = await db.query(
    `SELECT s.id, s.name, s.link_url, s.deal_text, s.contact, s.logo IS NOT NULL AS has_logo, s.logo_updated_at, es.tier
       FROM event_sponsors es JOIN show_sponsors s ON s.id = es.sponsor_id
      WHERE es.event_id = $1 AND s.active
      ORDER BY array_position(ARRAY['naming','major','supporter'], es.tier), es.sort`, [eventId]);
  return rows.map(publicSponsor);
}

// One class's sponsor for public pages, or null.
async function classSponsorOf(db, sponsorId) {
  if (!sponsorId) return null;
  const { rows } = await db.query(
    'SELECT id, name, link_url, deal_text, contact, logo IS NOT NULL AS has_logo, logo_updated_at FROM show_sponsors WHERE id = $1', [sponsorId]);
  return rows[0] ? publicSponsor(rows[0]) : null;
}

// May this show use this sponsor? (it is in the show's library)
async function inLibrary(db, eventId, sponsorId) {
  const { rows } = await db.query(`SELECT 1 FROM show_sponsors s WHERE s.id = $2 AND ${LIBRARY_WHERE}`, [eventId, sponsorId]);
  return rows.length > 0;
}

module.exports = {
  TIERS, LOGO_MIMES, MAX_LOGO_BYTES, cleanSponsor, cleanSponsorList, checkLogo, LIBRARY_WHERE, logoUrl,
  showSponsorsOf, classSponsorOf, inLibrary,
};
