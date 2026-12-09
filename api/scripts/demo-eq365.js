// EQ365 demo catalogue for presenting the shop: a few gear, supplement and
// horse listings so every page has something in it. Every row has the seller
// email below (example.com, never delivered), and cleanup deletes by that
// email, so it removes exactly these and nothing an admin added.
//   node scripts/demo-eq365.js seed      add (or refresh) the demo listings
//   node scripts/demo-eq365.js cleanup   delete them again
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { Client } = require('pg');
const mediaStore = require('../src/lib/mediaStore');

const DEMO_EMAIL = 'eq365-demo@example.com';

// Free Pexels photos (pexels.com/license, no attribution needed), linked from
// their CDN. The API passes full URLs through unchanged
// (mediaStore.publicUrlOrPassthrough), so they need no upload.
const pexels = (...ids) => ids.map((id) => `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=1200`);
// Made-up packshots for products no stock photo shows (demo brands only),
// in demo-eq365-photos/. Seed uploads them to the public bucket like the
// admin photo upload does and stores the key.
const PACKSHOT_DIR = path.join(__dirname, 'demo-eq365-photos');
const packshot = (name) => [{ file: `${name}.jpg` }];
const PHOTOS = {
  'Close contact jumping saddle 17"': pexels(7883480),
  'Lightweight turnout rug 6\'3"': packshot('rug'),
  'Open front tendon boots, pair': packshot('boots'),
  'Anatomic snaffle bridle, cob': pexels(7882336, 12906028),
  'Competition jacket, navy, size 10': packshot('jacket'),
  'Show season farrier package': packshot('farrier'),
  'Joint support pellets 3 kg': packshot('joint'),
  'Calming paste, 3 syringes': packshot('paste'),
  'Hoof and coat formula 2 kg': packshot('hoof'),
  'Electrolyte powder 5 kg': packshot('electro'),
  'Demo Horse: 8yo Warmblood gelding, jumping 1.30m': pexels(1524620, 883630),
  'Demo Horse: schoolmaster mare for lease': pexels(3723115),
  'Demo Horse: 10% share in a Grand Prix prospect': pexels(11883167),
  'Demo Horse: embryo from a 1.50m mare': pexels(16813027, 37593725),
};

// [market, category slug, title, summary, price NZ$, delivery NZ$, stock, extra]
const PRODUCTS = [
  ['market', 'saddles', 'Close contact jumping saddle 17"', 'French-made, medium tree, one season of use.', 2450, 45, 1, { condition: 'used', brand: 'Demo Saddlery', featured: true }],
  ['market', 'rugs', 'Lightweight turnout rug 6\'3"', 'Waterproof 1200D shell with 50 g fill.', 189, 15, 8, { condition: 'new', brand: 'Southern Rugs' }],
  ['market', 'boots-protection', 'Open front tendon boots, pair', 'Shock-absorbing liner, size full.', 129, 9, 12, { condition: 'new', brand: 'Leap Equine' }],
  ['market', 'bridles-tack', 'Anatomic snaffle bridle, cob', 'Padded headpiece, rubber reins included.', 245, 12, 2, { condition: 'new', brand: 'Demo Saddlery' }],
  ['market', 'rider-wear', 'Competition jacket, navy, size 10', 'Worn twice, dry cleaned.', 160, 9, 1, { condition: 'used' }],
  ['market', 'sponsor-deals', 'Show season farrier package', '20% off shoeing for EQIndex members this season. Ask for the code.', null, null, null, { sale_mode: 'enquire', featured: true }],
  ['supplements', 'joints-mobility', 'Joint support pellets 3 kg', 'Glucosamine, MSM and hyaluronic acid. 60 days for a 500 kg horse.', 119, 12, 20, { brand: 'Kiwi Equine Nutrition', featured: true }],
  ['supplements', 'calming', 'Calming paste, 3 syringes', 'Magnesium and tryptophan for show days.', 54, 6, 30, { brand: 'Kiwi Equine Nutrition' }],
  ['supplements', 'hoof-coat', 'Hoof and coat formula 2 kg', 'Biotin, zinc and omega-3.', 79, 12, 15, { brand: 'Harbour Feeds' }],
  ['supplements', 'performance', 'Electrolyte powder 5 kg', 'For hot summer shows and long trucking days.', 89, 15, 2, { brand: 'Harbour Feeds' }],
];

// [category slug, title, summary, price NZ$ or null, listing type, details, region]
const HORSES = [
  ['for-sale', 'Demo Horse: 8yo Warmblood gelding, jumping 1.30m', 'Brave, careful and easy at shows. Vet check welcome.', 65000, 'sale',
    { age: '8', height: '16.2hh', sex: 'Gelding', breed: 'NZ Warmblood', level: '1.30m', sire: 'Demo Sire', dam: 'Demo Dam' }, 'Waikato'],
  ['for-lease', 'Demo Horse: schoolmaster mare for lease', 'Ideal first 1.10m horse for a young rider. Season lease.', 8000, 'lease',
    { age: '14', height: '16.0hh', sex: 'Mare', breed: 'Thoroughbred cross', level: '1.10m' }, 'Hawke\'s Bay'],
  ['syndication', 'Demo Horse: 10% share in a Grand Prix prospect', 'Join a syndicate aiming for World Cup classes next season.', null, 'syndicate',
    { age: '7', height: '17.0hh', sex: 'Stallion', breed: 'Holsteiner', level: '1.40m' }, 'Canterbury'],
  ['embryos', 'Demo Horse: embryo from a 1.50m mare', 'Frozen embryo, sire of your choice from the list.', 6500, 'embryo',
    { breed: 'NZ Warmblood', dam: 'Demo Dam' }, 'Manawatu'],
];

const slug = (s) => `demo-${s.toLowerCase().replace(/^demo horse: /, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`.slice(0, 90);
const cents = (d) => (d === null || d === undefined ? null : Math.round(d * 100));

// Deletes the demo rows and returns the bucket keys of their packshots
// (full URLs are Pexels links, nothing of ours to delete).
async function deleteRows(db) {
  const r = await db.query(`DELETE FROM eq365_products WHERE seller_email = $1 RETURNING images`, [DEMO_EMAIL]);
  console.log(`Removed ${r.rowCount} demo listings.`);
  return r.rows.flatMap((p) => p.images || []).filter((k) => !/^https?:\/\//i.test(k));
}

async function deletePhotos(keys) {
  if (!keys.length) return;
  try { console.log(`Deleted ${await mediaStore.deleteKeys(keys)} demo photos from storage.`); } catch (e) {
    console.error(`Could not delete demo photos (${e.message}): ${keys.join(', ')}`);
  }
}

async function cleanup(db) {
  await deletePhotos(await deleteRows(db));
}

// Pexels URLs stay as they are; packshots are uploaded under a fresh key.
async function resolvePhotos(list, uploaded) {
  const out = [];
  for (const item of list) {
    if (typeof item === 'string') { out.push(item); continue; }
    const key = mediaStore.keyFor('previews', 'eq365-demo', randomUUID(), 'jpg');
    await mediaStore.putBuffer(key, fs.readFileSync(path.join(PACKSHOT_DIR, item.file)), 'image/jpeg');
    uploaded.push(key);
    out.push(key);
  }
  return out;
}

async function seed(db) {
  const cats = new Map((await db.query('SELECT id, market, slug FROM eq365_categories')).rows.map((c) => [`${c.market}/${c.slug}`, c.id]));
  const rows = [
    ...PRODUCTS.map(([market, cat, title, summary, price, ship, stock, x]) => ({
      market, category_id: cats.get(`${market}/${cat}`), title, summary, brand: x.brand || null, condition: x.condition || 'new',
      sale_mode: x.sale_mode || 'buy', price_cents: cents(price), shipping_cents: cents(ship) || 0, stock,
      listing_type: null, details: {}, region: null, featured: !!x.featured, seller_name: x.brand || 'EQ365',
    })),
    ...HORSES.map(([cat, title, summary, price, type, details, region]) => ({
      market: 'x', category_id: cats.get(`x/${cat}`), title, summary, brand: null, condition: null, sale_mode: 'enquire',
      price_cents: cents(price), shipping_cents: 0, stock: null, listing_type: type, details,
      region, featured: type === 'sale', seller_name: 'Demo seller',
    })),
  ];
  const missing = rows.filter((p) => !PHOTOS[p.title]).map((p) => p.title);
  if (missing.length) throw new Error(`No photo for: ${missing.join(', ')}`);
  const uploaded = [];
  try {
    for (const p of rows) p.images = await resolvePhotos(PHOTOS[p.title], uploaded);
  } catch (e) { await deletePhotos(uploaded); throw e; }
  let oldKeys;
  try {
    await db.query('BEGIN');
    oldKeys = await deleteRows(db);
    for (const p of rows) {
      await db.query(
        `INSERT INTO eq365_products (slug, market, category_id, title, summary, description, brand, condition, sale_mode, price_cents,
           shipping_cents, stock, listing_type, details, seller_name, seller_email, region, featured, images, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,'live')`,
        [slug(p.title), p.market, p.category_id || null, p.title, p.summary,
          `${p.summary}\n\nDemo listing for the EQ365 presentation, not a real item.`, p.brand, p.condition, p.sale_mode,
          p.price_cents, p.shipping_cents, p.stock, p.listing_type, JSON.stringify(p.details), p.seller_name, DEMO_EMAIL,
          p.region, p.featured, p.images]);
    }
    await db.query('COMMIT');
  } catch (e) { await db.query('ROLLBACK').catch(() => {}); await deletePhotos(uploaded); throw e; }
  await deletePhotos(oldKeys);
  console.log(`Added ${rows.length} demo listings.`);
}

(async () => {
  const cmd = process.argv[2];
  if (!['seed', 'cleanup'].includes(cmd)) { console.error('Usage: node scripts/demo-eq365.js seed|cleanup'); process.exit(1); }
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try { await (cmd === 'seed' ? seed(db) : cleanup(db)); } catch (e) { await db.query('ROLLBACK').catch(() => {}); console.error(e.message); process.exitCode = 1; }
  await db.end();
})();
