// Sponsor brands (migration 169): one `sponsors` row per brand, used by
// EQMedia (kind 'official') and by the organisers' show sponsor libraries
// (show_sponsors.sponsor_id). Name, website, about and logo belong to the
// brand; linked library rows carry a copy kept in step by syncBrand, so the
// public pages and logo URLs of migration 143 work unchanged.
const BRAND_KINDS = ['official', 'brand'];
const INVITE_DAYS = 14;
const DAY_MS = 86400000;
const SEARCH_LIMIT = 8;

// Same rule as SQL brand_key(): case and runs of spaces ignored.
const brandKey = (name) => String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

const inviteExpired = (inv, now = Date.now()) => now - new Date(inv.created_at).getTime() > INVITE_DAYS * DAY_MS;

// Why a member cannot accept this invite, or null.
function inviteAcceptError(inv, { email, verified, brandUserId, now = Date.now() }) {
  if (!inv || inv.status !== 'pending') return 'This invite is no longer open';
  if (inviteExpired(inv, now)) return 'This invite has expired. Ask the organiser to send a new one.';
  if (brandKey(inv.email) !== brandKey(email)) return 'This invite was sent to another email address';
  if (!verified) return 'Confirm your email address first, then accept the invite';
  if (brandUserId) return 'This brand already has an account';
  return null;
}

// Who may change a linked brand's name, website, about or logo from an
// organiser console: nobody once the brand runs its own account (or is an
// EQMedia sponsor); otherwise only while this organiser is its only user.
function organiserEditError(brand, otherLibraries) {
  if (!brand) return null;
  if (brand.user_id || brand.kind === 'official') return `${brand.name} runs its own brand profile. Ask them to change it.`;
  if (otherLibraries > 0) return `${brand.name} is used by other organisers too. Invite the brand to run its profile, or ask an admin.`;
  return null;
}

// Which brand fields a merge keeps: the brand it goes into, with its gaps
// filled from the duplicate. Both accounts set and different: refused.
function mergeError(from, into) {
  if (!from || !into) return 'Brand not found';
  if (from.id === into.id) return 'Pick two different brands';
  if (from.kind !== 'brand') return 'An EQMedia sponsor cannot be merged away. Merge the other brand into it.';
  if (from.user_id && into.user_id && from.user_id !== into.user_id) return 'Both brands have their own account. Ask one of them to step back first.';
  return null;
}

// Copies the brand onto every library row linked to it. The brand is the
// truth for name, website and about; a brand without a logo leaves the
// organiser's own logo in place (dropping a logo is updateBrand's job).
async function syncBrand(db, brandId) {
  await db.query(
    `UPDATE show_sponsors s SET name = left(b.name, 120),
            link_url = CASE WHEN b.website ~* '^https?://' AND length(b.website) <= 300 THEN b.website
                            WHEN b.website IS NULL THEN NULL ELSE s.link_url END,
            about = left(b.about, 300),
            logo = COALESCE(b.logo, s.logo), logo_mime = COALESCE(b.logo_mime, s.logo_mime),
            logo_updated_at = CASE WHEN b.logo IS NULL THEN s.logo_updated_at ELSE b.logo_updated_at END
       FROM sponsors b WHERE b.id = $1 AND s.sponsor_id = b.id`, [brandId]);
}

// Links a library row to a brand. The brand fills its gaps (website, about,
// logo) from the row first, so linking never loses what the organiser had.
async function linkRow(db, rowId, brandId) {
  await db.query('UPDATE show_sponsors SET sponsor_id = $2 WHERE id = $1', [rowId, brandId]);
  await db.query(
    `UPDATE sponsors b SET website = COALESCE(b.website, s.link_url), about = COALESCE(b.about, s.about),
            logo = COALESCE(b.logo, s.logo), logo_mime = COALESCE(b.logo_mime, s.logo_mime),
            logo_updated_at = CASE WHEN b.logo IS NULL THEN s.logo_updated_at ELSE b.logo_updated_at END
       FROM show_sponsors s WHERE s.id = $1 AND b.id = $2`, [rowId, brandId]);
  await syncBrand(db, brandId);
}

// Writes brand fields ({ name, link_url, about, logo }: logo { buffer, mime }
// to replace, null to drop, undefined to keep) and copies them to the shows.
async function updateBrand(db, brandId, f) {
  const sets = []; const vals = [];
  const put = (col, x) => { vals.push(x); sets.push(`${col} = $${vals.length + 1}`); };
  if ('name' in f && f.name) put('name', f.name);
  if ('link_url' in f) put('website', f.link_url ?? null);
  if ('about' in f) put('about', f.about ?? null);
  if (f.logo) { put('logo', f.logo.buffer); put('logo_mime', f.logo.mime); sets.push('logo_updated_at = NOW()'); }
  else if (f.logo === null) sets.push('logo = NULL', 'logo_mime = NULL', 'logo_updated_at = NULL');
  if (!sets.length) return;
  await db.query(`UPDATE sponsors SET ${sets.join(', ')} WHERE id = $1`, [brandId, ...vals]);
  if (f.logo === null) await db.query('UPDATE show_sponsors SET logo = NULL, logo_mime = NULL, logo_updated_at = NULL WHERE sponsor_id = $1', [brandId]);
  await syncBrand(db, brandId);
}

const brandLogoUrl = (b) => (b.has_logo ? `/brands/${b.id}/logo?v=${new Date(b.logo_updated_at).getTime()}` : null);

const BRAND_COLS = `b.id, b.name, b.website, b.about, b.kind, b.user_id, b.logo IS NOT NULL AS has_logo, b.logo_updated_at`;
const brandView = (b) => ({
  id: b.id, name: b.name, website: b.website || null, about: b.about || null, logo_url: brandLogoUrl(b),
  official: b.kind === 'official', claimed: !!b.user_id,
});

module.exports = {
  BRAND_KINDS, INVITE_DAYS, SEARCH_LIMIT, BRAND_COLS,
  brandKey, inviteExpired, inviteAcceptError, organiserEditError, mergeError,
  syncBrand, linkRow, updateBrand, brandLogoUrl, brandView,
};
