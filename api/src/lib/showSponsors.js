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
  // The sponsor's offer to riders ("10% off feed for riders at this show"),
  // how to reach them, and (EQMarket, migration 158) a line about the
  // business and an offer that runs all season.
  for (const [k, label, max] of [['deal_text', 'Show deal', MAX_DEAL], ['contact', 'Contact', MAX_CONTACT],
    ['about', 'About', MAX_DEAL], ['season_deal', 'Season deal', MAX_DEAL]]) {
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
// EQMarket (migration 158): every active sponsor with something to offer.
// A sponsor is listed when it has a season deal, or a show deal / about line
// and sponsors a show (or class) that has not finished yet. Its upcoming
// shows come along so riders can open each show's sponsor page.
const MARKET_SQL = `
  WITH upcoming AS (
    SELECT DISTINCT ON (x.sponsor_id, e.id) x.sponsor_id, e.id, e.name, e.date_start
      FROM (SELECT sponsor_id, event_id FROM event_sponsors
            UNION SELECT sponsor_id, event_id FROM live_classes WHERE sponsor_id IS NOT NULL) x
      JOIN events e ON e.id = x.event_id
     WHERE e.date_end >= CURRENT_DATE AND e.is_active IS NOT FALSE
  )
  SELECT s.id, s.name, s.link_url, s.contact, s.about, s.deal_text, s.season_deal,
         s.logo IS NOT NULL AS has_logo, s.logo_updated_at, o.name AS organiser,
         COALESCE(json_agg(json_build_object('id', u.id, 'name', u.name, 'date_start', u.date_start) ORDER BY u.date_start)
                  FILTER (WHERE u.id IS NOT NULL), '[]') AS shows
    FROM show_sponsors s
    LEFT JOIN organizers o ON o.id = s.organizer_id
    LEFT JOIN upcoming u ON u.sponsor_id = s.id
   WHERE s.active
   GROUP BY s.id, o.name
  HAVING s.season_deal IS NOT NULL
      OR (COUNT(u.id) > 0 AND (s.deal_text IS NOT NULL OR s.about IS NOT NULL))
   ORDER BY (s.season_deal IS NOT NULL) DESC, lower(s.name)
   LIMIT 200`;
const marketSponsor = (s) => ({
  id: s.id, name: s.name, link_url: s.link_url, logo_url: logoUrl(s), contact: s.contact || null, about: s.about || null,
  show_deal: s.deal_text || null, season_deal: s.season_deal || null, organiser: s.organiser || null, shows: s.shows,
});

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
  showSponsorsOf, classSponsorOf, inLibrary, MARKET_SQL, marketSponsor,
};
