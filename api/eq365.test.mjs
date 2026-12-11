// Unit: EQ365 marketplace rules (src/lib/eq365.js). No DB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('./src/lib/eq365.js');

const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';

test('cleanProduct: tack is second-hand, enquiry only, needs a price, slug from title', () => {
  const p = E.cleanProduct({ market: 'market', title: 'Prestige X-Jump 17" Saddle', price_cents: 250000, stock: '2', condition: 'new', sale_mode: 'buy' });
  assert.equal(p.slug, 'prestige-x-jump-17-saddle');
  assert.equal(p.sale_mode, 'enquire');
  assert.equal(p.condition, 'used');
  assert.equal(p.stock, null);
  assert.equal(p.status, 'draft');
  assert.throws(() => E.cleanProduct({ market: 'market', title: 'No price' }), /Add a price/);
  assert.throws(() => E.cleanProduct({ market: 'supplements', title: 'Joint powder', price_cents: 5000 }), /Marketplace/);
  assert.throws(() => E.cleanProduct({ market: 'market', title: 'Bad', price_cents: 1.5 }), /whole number/);
  assert.throws(() => E.cleanProduct({ market: 'shop', title: 'x', price_cents: 100 }), /Marketplace/);
});

test('cleanProduct: EQX horses are always enquiries, keep only known details', () => {
  const p = E.cleanProduct({ market: 'x', title: 'Smart 7yo mare', sale_mode: 'buy', price_cents: 800000, stock: 3,
    listing_type: 'lease', details: { age: '7', height: '16.2hh', secret: 'x' }, seller_email: 'Owner@Example.com' });
  assert.equal(p.sale_mode, 'enquire');
  assert.equal(p.stock, null);
  assert.equal(p.listing_type, 'lease');
  assert.deepEqual(p.details, { age: '7', height: '16.2hh' });
  assert.equal(p.seller_email, 'owner@example.com');
  assert.throws(() => E.cleanProduct({ market: 'x', title: 'x', listing_type: 'auction' }), /Listing type/);
});

const order = { name: 'Sam', email: 'Sam@Example.com', address: { line1: '1 Main Rd', city: 'Taupo', postcode: '3330' },
  lines: [{ product_id: ID1, qty: 1 }, { product_id: ID1, qty: 2 }, { product_id: ID2, qty: 1 }] };

test('cleanOrder: merges repeat lines, checks address and cart', () => {
  const o = E.cleanOrder(order);
  assert.equal(o.buyer_email, 'sam@example.com');
  assert.deepEqual(o.lines, [{ product_id: ID1, qty: 3 }, { product_id: ID2, qty: 1 }]);
  assert.throws(() => E.cleanOrder({ ...order, lines: [] }), /empty/);
  assert.throws(() => E.cleanOrder({ ...order, address: { ...order.address, postcode: '33' } }), /4 digits/);
  assert.throws(() => E.cleanOrder({ ...order, lines: [{ product_id: 'x', qty: 1 }] }), /no longer exists/);
  assert.throws(() => E.cleanOrder({ ...order, lines: [{ product_id: ID1, qty: 0 }] }), /Quantity/);
});

test('priceOrder: database prices, one delivery fee, stock and status checked', () => {
  const rows = [
    { id: ID1, title: 'Rug', status: 'live', sale_mode: 'buy', price_cents: 10000, shipping_cents: 1500, stock: 5 },
    { id: ID2, title: 'Boots', status: 'live', sale_mode: 'buy', price_cents: 2500, shipping_cents: 900, stock: null },
  ];
  const lines = [{ product_id: ID1, qty: 3 }, { product_id: ID2, qty: 1 }];
  const p = E.priceOrder(lines, rows);
  assert.equal(p.subtotal_cents, 32500);
  assert.equal(p.shipping_cents, 1500);
  assert.equal(p.total_cents, 34000);
  assert.deepEqual(p.lines[0], { product_id: ID1, title: 'Rug', unit_cents: 10000, qty: 3 });
  assert.throws(() => E.priceOrder([{ product_id: ID1, qty: 6 }], rows), /Only 5 of Rug left/);
  assert.throws(() => E.priceOrder([{ product_id: ID1, qty: 1 }], [{ ...rows[0], stock: 0 }]), /sold out/);
  assert.throws(() => E.priceOrder([{ product_id: ID1, qty: 1 }], [{ ...rows[0], status: 'draft' }]), /no longer for sale/);
  assert.throws(() => E.priceOrder([{ product_id: ID1, qty: 1 }], [{ ...rows[0], sale_mode: 'enquire' }]), /no longer for sale/);
});

test('order refs, tokens and status moves', () => {
  assert.match(E.newRef(), E.REF_RE);
  const t = E.newToken();
  assert.ok(E.tokenMatches(t, t));
  assert.ok(!E.tokenMatches('', ''));
  assert.ok(!E.tokenMatches(t, `${t}x`));
  assert.ok(E.nextOrderStatus('paid', 'shipped'));
  assert.ok(E.nextOrderStatus('pending', 'cancelled'));
  assert.ok(!E.nextOrderStatus('pending', 'shipped'));
  assert.ok(!E.nextOrderStatus('shipped', 'cancelled'));
});

test('cleanEnquiry and cleanCategory', () => {
  assert.throws(() => E.cleanEnquiry({ name: 'A', email: 'bad', message: 'hi' }), /email/);
  assert.equal(E.cleanEnquiry({ name: 'A', email: 'a@b.co', message: ' hi ' }).message, 'hi');
  assert.deepEqual(E.cleanCategory({ market: 'market', name: 'Hoof & Coat' }),
    { market: 'market', name: 'Hoof & Coat', slug: 'hoof-coat', sort: 0, active: true });
});

test('cleanHorseListing: EQX status from the allowlist, price optional, name required', () => {
  const h = E.cleanHorseListing({ listing_type: 'lease', price_cents: '450000', description: ' Kind mare ', seller_name: ' Kate ' });
  assert.deepEqual(h, { listing_type: 'lease', price_cents: 450000, description: 'Kind mare', region: null, seller_name: 'Kate' });
  assert.equal(E.cleanHorseListing({ listing_type: 'syndicate', seller_name: 'Kate' }).price_cents, null);
  assert.throws(() => E.cleanHorseListing({ listing_type: 'embryo', seller_name: 'Kate' }), /Status/);
  assert.throws(() => E.cleanHorseListing({ listing_type: 'sale' }), /Your name/);
});

test('cleanTackListing: second-hand tack needs title, description, region and a price', () => {
  const ok = { title: 'GP saddle 17"', description: 'Used one season', price_cents: 120000, region: 'Waikato', seller_name: 'Sam' };
  assert.equal(E.cleanTackListing(ok).price_cents, 120000);
  assert.throws(() => E.cleanTackListing({ ...ok, price_cents: 50 }), /at least NZ\$1/);
  assert.throws(() => E.cleanTackListing({ ...ok, price_cents: '' }), /at least NZ\$1/);
  assert.throws(() => E.cleanTackListing({ ...ok, region: ' ' }), /Region/);
  assert.equal(E.cleanTackListing(ok).video_url, null);
  assert.equal(E.cleanTackListing({ ...ok, video_url: 'https://youtu.be/dQw4w9WgXcQ' }).video_url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.throws(() => E.cleanTackListing({ ...ok, video_url: 'https://evil.example/v.mp4' }), /YouTube or Vimeo/);
});

test('member listings: only admins and verified horse owners skip review', () => {
  assert.equal(E.memberStartStatus({ isAdmin: true }), 'live');
  assert.equal(E.memberStartStatus({ isHorseOwner: true }), 'live');
  assert.equal(E.memberStartStatus({}), 'draft');
  assert.match(E.memberSlug('Kiwi Gold — for sale!'), /^kiwi-gold-for-sale-[0-9a-f]{6}$/);
});

test('cleanVideoUrl: YouTube and Vimeo only, stored canonical', () => {
  assert.equal(E.cleanVideoUrl('https://youtu.be/dQw4w9WgXcQ?t=3'), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(E.cleanVideoUrl('https://m.youtube.com/watch?v=dQw4w9WgXcQ&list=x'), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(E.cleanVideoUrl('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(E.cleanVideoUrl('https://vimeo.com/76979871'), 'https://vimeo.com/76979871');
  assert.equal(E.cleanVideoUrl(''), null);
  assert.throws(() => E.cleanVideoUrl('https://evil.example.com/watch?v=dQw4w9WgXcQ'), /YouTube or Vimeo/);
  assert.throws(() => E.cleanVideoUrl('https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ'), /YouTube or Vimeo/);
  assert.throws(() => E.cleanVideoUrl('javascript:alert(1)'), /YouTube or Vimeo/);
  assert.throws(() => E.cleanVideoUrl('https://www.youtube.com/watch?v=<script>'), /no video/);
  assert.equal(E.cleanProduct({ market: 'market', title: 'Rug', price_cents: 1000, video_url: 'https://youtu.be/dQw4w9WgXcQ' }).video_url, null);
});

test('cleanReview: paid orders only, items on the order, 1 to 5 stars, first name shown', () => {
  const o = { status: 'shipped', buyer_name: 'Aleksandra Wiśniewska-Kowalczyk', lines: [{ product_id: ID1 }] };
  const r = E.cleanReview({ product_id: ID1, rating: '5', body: ' Fits well ' }, o);
  assert.deepEqual(r, { product_id: ID1, rating: 5, body: 'Fits well', author: 'Aleksandra' });
  assert.throws(() => E.cleanReview({ product_id: ID1, rating: 5, body: 'x' }, { ...o, status: 'pending' }), /once the order is paid/);
  assert.throws(() => E.cleanReview({ product_id: ID2, rating: 5, body: 'x' }, o), /not on this order/);
  assert.throws(() => E.cleanReview({ product_id: ID1, rating: 6, body: 'x' }, o), /1 to 5/);
  assert.throws(() => E.cleanReview({ product_id: ID1, rating: 4.5, body: 'x' }, o), /1 to 5/);
  assert.throws(() => E.cleanReview({ product_id: ID1, rating: 4, body: ' ' }, o), /Review is required/);
  assert.equal(E.firstName('  '), 'A buyer');
});

test('cleanBanner: links are site paths or https only, dates in order', () => {
  const b = E.cleanBanner({ title: '  Spring sale ', link_url: '/eq365/market?category=rugs', sort_order: '2', active: true });
  assert.equal(b.title, 'Spring sale');
  assert.equal(b.button_label, 'Learn more');
  assert.equal(b.link_url, '/eq365/market?category=rugs');
  assert.equal(b.sort_order, 2);
  assert.equal(b.active, true);
  assert.equal(E.cleanBanner({ title: 'x', link_url: 'https://sponsor.example/deal' }).link_url, 'https://sponsor.example/deal');
  assert.equal(E.cleanBanner({ title: 'x', link_url: '/x', active: 'true' }).active, false);
  for (const bad of ['javascript:alert(1)', 'http://sponsor.example', '//evil.example', '/\\evil.example', 'data:text/html,x', 'sponsor.example']) {
    assert.throws(() => E.cleanBanner({ title: 'x', link_url: bad }), /Link must/, bad);
  }
  assert.throws(() => E.cleanBanner({ link_url: '/x' }), /Title is required/);
  assert.throws(() => E.cleanBanner({ title: 'x' }), /Link is required/);
  assert.throws(() => E.cleanBanner({ title: 'x', link_url: '/x', starts_at: '2026-12-10', ends_at: '2026-12-01' }), /after the start/);
  assert.throws(() => E.cleanBanner({ title: 'x', link_url: '/x', ends_at: 'soon' }), /valid date/);
  assert.throws(() => E.cleanBanner({ title: 'x', link_url: '/x', sort_order: 5000 }), /Order/);
  assert.equal(E.cleanBanner({ title: 'a'.repeat(200), body: 'b'.repeat(400), link_url: '/x' }).title.length, 80);
});

test('horse claim: relation required, ESNZ number checked, note trimmed', () => {
  assert.throws(() => E.cleanHorseClaim({}), /how you are linked/);
  assert.throws(() => E.cleanHorseClaim({ relation: 'friend' }), /how you are linked/);
  assert.throws(() => E.cleanHorseClaim({ relation: 'owner', esnz_number: '<b>' }), /ESNZ number/);
  assert.deepEqual(E.cleanHorseClaim({ relation: 'co_owner', esnz_number: ' NZ-1234 ', note: ' hi ' }),
    { relation: 'co_owner', esnz_number: 'NZ-1234', esnz_unregistered: false, note: 'hi' });
  // Proof: an ESNZ number, or "not registered" with a short note.
  assert.throws(() => E.cleanHorseClaim({ relation: 'agent' }), /ESNZ registration number/);
  assert.throws(() => E.cleanHorseClaim({ relation: 'owner', esnz_unregistered: true, note: 'no' }), /not registered/);
  assert.deepEqual(E.cleanHorseClaim({ relation: 'owner', esnz_unregistered: true, esnz_number: '123', note: 'Imported from Australia last month' }),
    { relation: 'owner', esnz_number: null, esnz_unregistered: true, note: 'Imported from Australia last month' });
});

test('cleanManualHorse: name required, sex and year checked, blanks dropped', () => {
  const h = E.cleanManualHorse({ name: ' Big Red ', sex: 'Mare', year_of_birth: '2016', breed: '', sire: 'Cassini II', esnz_number: 'NZ 123' }, 2026);
  assert.deepEqual(h, { name: 'Big Red', sex: 'Mare', year_of_birth: 2016, sire: 'Cassini II', esnz_number: 'NZ 123' });
  assert.throws(() => E.cleanManualHorse({}), /Horse name/);
  assert.throws(() => E.cleanManualHorse({ name: 'X', sex: 'Unicorn' }), /Sex/);
  assert.throws(() => E.cleanManualHorse({ name: 'X', year_of_birth: 1970 }, 2026), /1990/);
  assert.throws(() => E.cleanManualHorse({ name: 'X', year_of_birth: 2030 }, 2026), /Year of birth/);
  assert.throws(() => E.cleanManualHorse({ name: 'X', esnz_number: '<b>' }), /ESNZ/);
});

test('cleanEqxListing: type allowlist, price on request, shares only for syndication', () => {
  const base = { listing_type: 'syndicate', region: 'Waikato', description: 'Scopey', seller_name: 'Kate' };
  assert.equal(E.cleanEqxListing({ ...base, shares: '4' }).shares, 4);
  assert.equal(E.cleanEqxListing({ ...base, listing_type: 'sale', shares: '4' }).shares, null);
  assert.equal(E.cleanEqxListing({ ...base, price_cents: 500000, price_on_request: true }).price_cents, null);
  assert.equal(E.cleanEqxListing({ ...base, price_cents: 500000 }).price_cents, 500000);
  assert.throws(() => E.cleanEqxListing({ ...base, shares: 0 }), /at least 1/);
  assert.throws(() => E.cleanEqxListing({ ...base, listing_type: 'embryo' }), /Listing type/);
  assert.throws(() => E.cleanEqxListing({ ...base, region: '' }), /Region/);
  assert.throws(() => E.cleanEqxListing({ ...base, video_url: 'https://evil.example/x' }), /YouTube or Vimeo/);
});

test('eqxStartStatus: manual horses and unverified members wait for review', () => {
  assert.equal(E.eqxStartStatus({ isHorseOwner: true }), 'live');
  assert.equal(E.eqxStartStatus({ isHorseOwner: true, manual: true }), 'draft');
  assert.equal(E.eqxStartStatus({ isAdmin: true, manual: true }), 'live');
  assert.equal(E.eqxStartStatus({}), 'draft');
});
