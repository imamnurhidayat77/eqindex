// Unit: EQ365 shop helpers (lib/eq365.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { addToCart, setQty, cartCount, cartView, parseCart, money, priceLabel, toCents, toDollars, MAX_QTY, horseFacts, heroPick, isSponsorDeal, daysUntil, inDays, videoEmbed, takeUnseen } from '../eq365.mjs';

test('money and price labels', () => {
  assert.equal(money(125000), '$1,250');
  assert.equal(money(1250), '$12.50');
  assert.equal(priceLabel({ market: 'x', price_cents: null }), 'Price on enquiry');
  assert.equal(priceLabel({ market: 'market', price_cents: null }), 'Ask for price');
  assert.equal(priceLabel({ market: 'x', price_cents: 50000, listing_type: 'lease' }), '$500 lease');
});

test('cart: add merges, qty capped, zero removes', () => {
  let c = addToCart([], 'a');
  c = addToCart(c, 'a', 2);
  c = addToCart(c, 'b');
  assert.deepEqual(c, [{ id: 'a', qty: 3 }, { id: 'b', qty: 1 }]);
  assert.equal(cartCount(c), 4);
  assert.equal(addToCart(c, 'a', 99)[0].qty, MAX_QTY);
  assert.deepEqual(setQty(c, 'a', 0), [{ id: 'b', qty: 1 }]);
  assert.deepEqual(parseCart('nope'), []);
  assert.deepEqual(parseCart('[{"id":"a","qty":2},{"id":5,"qty":1}]'), [{ id: 'a', qty: 2 }]);
});

test('cartView: fresh prices, stock cap, unsold items dropped, one delivery fee', () => {
  const products = [
    { id: 'a', title: 'Rug', status: 'live', sale_mode: 'buy', in_stock: true, stock: 2, price_cents: 10000, shipping_cents: 1500 },
    { id: 'b', title: 'Boots', status: 'live', sale_mode: 'buy', in_stock: true, stock: null, price_cents: 2500, shipping_cents: 900 },
    { id: 'c', title: 'Saddle', status: 'sold', sale_mode: 'buy', in_stock: false, stock: 0, price_cents: 1, shipping_cents: 0 },
  ];
  const v = cartView([{ id: 'a', qty: 5 }, { id: 'b', qty: 1 }, { id: 'c', qty: 1 }, { id: 'zz', qty: 1 }], products);
  assert.equal(v.lines[0].qty, 2);
  assert.equal(v.subtotal, 22500);
  assert.equal(v.shipping, 1500);
  assert.equal(v.total, 24000);
  assert.deepEqual(v.gone, ['Saddle', 'An item']);
  assert.equal(cartView([], products).total, 0);
});

test('admin money fields', () => {
  assert.equal(toCents('1,250.50'), 125050);
  assert.equal(toCents(''), null);
  assert.ok(Number.isNaN(toCents('abc')));
  assert.equal(toDollars(125000), '1250');
  assert.equal(toDollars(1250), '12.50');
});

test('horse facts line, hero pick and sponsor deals', () => {
  assert.equal(horseFacts({ details: { age: '8', height: '16.2hh', level: '1.30m', sex: 'Gelding' }, region: 'Waikato' }), '8yo · 16.2hh · 1.30m · Waikato');
  assert.equal(horseFacts({ details: { age: 'Rising 5' } }), 'Rising 5');
  assert.equal(horseFacts({}), '');
  const gear = { id: 'g', market: 'market', status: 'live', images: ['a.jpg'] };
  const horse = { id: 'h', market: 'x', status: 'live', images: ['b.jpg'] };
  assert.equal(heroPick([gear, horse]).id, 'h');
  assert.equal(heroPick([gear, { ...horse, images: [] }]).id, 'g');
  assert.equal(heroPick([{ ...gear, status: 'sold' }]), null);
  assert.equal(isSponsorDeal({ category: { slug: 'sponsor-deals' } }), true);
  assert.equal(isSponsorDeal({ category: null }), false);
});

test('days until a show, on New Zealand dates', () => {
  // A show on 10 Dec NZ is stored as 2026-12-09T11:00Z (NZ midnight).
  const now = new Date('2026-12-09T01:00:00Z'); // 9 Dec, 2pm in NZ
  assert.equal(daysUntil('2026-12-09T11:00:00.000Z', now), 1);
  assert.equal(daysUntil('2026-12-20T11:00:00.000Z', now), 12);
  assert.equal(daysUntil('nope', now), null);
  assert.equal(inDays(0), 'today');
  assert.equal(inDays(1), 'tomorrow');
  assert.equal(inDays(5), 'in 5 days');
});

test('video embeds only for canonical YouTube and Vimeo URLs', () => {
  assert.equal(videoEmbed('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  assert.equal(videoEmbed('https://vimeo.com/76979871'), 'https://player.vimeo.com/video/76979871?dnt=1');
  assert.equal(videoEmbed('https://evil.example.com/x'), null);
  assert.equal(videoEmbed(null), null);
});

test('takeUnseen: live items not shown before, each once per page', () => {
  const seen = new Set(['a']);
  const items = [{ id: 'a', status: 'live' }, { id: 'b', status: 'sold' }, { id: 'c', status: 'live' }, { id: 'd', status: 'live' }, null];
  assert.deepEqual(takeUnseen(items, seen, 1).map((p) => p.id), ['c']);
  assert.deepEqual(takeUnseen(items, seen, 5).map((p) => p.id), ['d']);
  assert.deepEqual(takeUnseen(undefined, seen, 3), []);
});
