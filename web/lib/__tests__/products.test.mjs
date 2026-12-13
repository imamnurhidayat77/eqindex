// Unit: EQIndex / EQEvents route split (lib/products.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { productOf, currentProduct, redirectFor, hrefFor, onSite, EQINDEX, EQEVENTS, SHARED } from '../products.js';
import { adminNavFor, ADMIN_ITEMS, SHOP_ADMIN_NAV, isShopAdmin } from '../admin-nav.js';

const URLS = { [EQINDEX]: 'https://eqindex.example', [EQEVENTS]: 'https://eqevents.example' };

test('productOf: show running pages are EQEvents, data pages EQIndex', () => {
  for (const p of ['/enter', '/enter/12/new', '/live', '/live/4', '/live/4/board', '/organizer', '/organizer/shows/9/ring', '/admin/live', '/admin/live/3', '/admin/organizers']) {
    assert.equal(productOf(p), EQEVENTS, p);
  }
  for (const p of ['/events', '/events/7', '/series/gold', '/standings', '/riders/2', '/horses', '/stallions/x', '/breeders', '/watchlist', '/glossary', '/admin/horses', '/admin/results/review/4']) {
    assert.equal(productOf(p), EQINDEX, p);
  }
  for (const p of ['/auth/continue', '/auth/handoff', '/', '/login', '/register', '/register/organizer', '/forgot', '/account', '/privacy', '/admin', '/admin/users', '/admin/activity', '/admin/settings']) {
    assert.equal(productOf(p), SHARED, p);
  }
});

test('productOf: prefixes match whole segments only', () => {
  assert.equal(productOf('/livestock'), EQINDEX);
  assert.equal(productOf('/admin/liveliness'), EQINDEX);
  assert.equal(productOf('/industry'), EQINDEX);
});

test('currentProduct: only the two known names, else combined site', () => {
  assert.equal(currentProduct('eqevents'), EQEVENTS);
  assert.equal(currentProduct(' EQIndex '), EQINDEX);
  assert.equal(currentProduct(''), null);
  assert.equal(currentProduct('boss'), null);
});

test('redirectFor: other product pages move to the other site, path and query kept', () => {
  assert.equal(redirectFor('/enter/5', '?t=abc', EQINDEX, URLS), 'https://eqevents.example/auth/continue?next=%2Fenter%2F5%3Ft%3Dabc&from=eqindex');
  assert.equal(redirectFor('/horses/9', '', EQEVENTS, URLS), 'https://eqindex.example/auth/continue?next=%2Fhorses%2F9&from=eqevents');
  assert.equal(redirectFor('/enter/5', '', EQEVENTS, URLS), null);
  assert.equal(redirectFor('/login', '?next=/x', EQEVENTS, URLS), null);
});

test('redirectFor: never redirects in combined mode or without the other URL', () => {
  assert.equal(redirectFor('/enter', '', null, URLS), null);
  assert.equal(redirectFor('/enter', '', EQINDEX, { [EQINDEX]: 'https://eqindex.example', [EQEVENTS]: '' }), null);
});

test('hrefFor: relative on its own site, absolute across sites', () => {
  assert.equal(hrefFor('/enter/3?x=1', EQINDEX, URLS), 'https://eqevents.example/auth/continue?next=%2Fenter%2F3%3Fx%3D1&from=eqindex');
  assert.equal(hrefFor('/enter/3', EQEVENTS, URLS), '/enter/3');
  assert.equal(hrefFor('/account', EQINDEX, URLS), '/account');
  assert.equal(hrefFor('/enter', null, URLS), '/enter');
});

test('onSite: combined mode shows everything', () => {
  assert.equal(onSite(EQEVENTS, null), true);
  assert.equal(onSite(EQEVENTS, EQINDEX), false);
  assert.equal(onSite(SHARED, EQEVENTS), true);
});

test('adminNavFor: each admin lists only its own pages plus the shared ones', () => {
  const hrefs = (product) => adminNavFor(product).flatMap((s) => s.items.map((i) => i.href));
  const EQ365_ADMIN = ['/admin/eq365', '/admin/eq365/listings', '/admin/eq365/products', '/admin/eq365/enquiries', '/admin/eq365/banners', '/admin/eq365/categories'];
  // Other admins don't mention the shop; the shop admin lists its own pages.
  assert.deepEqual(hrefs(EQEVENTS), ['/admin', '/admin/live', '/admin/organizers', '/admin/sponsor-exchange', '/admin/brands', '/admin/users', '/admin/activity', '/admin/settings']);
  assert.ok(!hrefs(EQINDEX).some((h) => h.startsWith('/admin/eq365')));
  assert.deepEqual(SHOP_ADMIN_NAV.flatMap((s) => s.items.map((i) => i.href)), EQ365_ADMIN);
  assert.ok(isShopAdmin('/admin/eq365/listings') && isShopAdmin('/admin/eq365') && !isShopAdmin('/admin/eq3650') && !isShopAdmin('/admin'));
  assert.deepEqual(hrefs('eq365'), [...EQ365_ADMIN, '/admin/users', '/admin/activity', '/admin/settings']);
  const data = hrefs(EQINDEX);
  assert.ok(!data.includes('/admin/live') && !data.includes('/admin/organizers'));
  assert.ok(data.includes('/admin/horses') && data.includes('/admin/users') && data.includes('/admin/data'));
  assert.ok(!data.includes('/admin/eqx') && !data.includes('/admin/horse-claims'));
  assert.deepEqual(hrefs('eqx'), ['/admin/eqx', '/admin/horse-claims', '/admin/users', '/admin/activity', '/admin/settings']);
  assert.equal(hrefs(null).length, ADMIN_ITEMS.length - EQ365_ADMIN.length + 1);
  assert.ok(adminNavFor(EQEVENTS).every((s) => s.items.length), 'no empty sections');
});

test('EQ365: its page is its own product, served here until it has a URL', async () => {
  const { EQ365, sisterSites } = await import('../products.js');
  assert.equal(productOf('/eq365'), EQ365);
  assert.equal(productOf('/admin/eq365/products'), EQ365);
  assert.equal(currentProduct('eq365'), EQ365);
  assert.equal(redirectFor('/eq365', '', EQINDEX, URLS), null);
  assert.equal(redirectFor('/eq365', '', EQINDEX, { ...URLS, [EQ365]: 'https://eq365.example' }),
    'https://eq365.example/auth/continue?next=%2Feq365&from=eqindex');
});

test('sisterSites: other products with a URL, EQ365 always', async () => {
  const { EQ365, sisterSites } = await import('../products.js');
  const hrefs = (product, urls) => sisterSites(product, urls).map((s) => `${s.label} ${s.href}`);
  assert.deepEqual(hrefs(null, {}), ['EQ365 /eq365', 'EQX /eqx', 'PIX6 /picks']);
  assert.deepEqual(hrefs(EQINDEX, URLS), ['EQEvents https://eqevents.example/auth/continue?next=%2F&from=eqindex', 'EQ365 /eq365', 'EQX /eqx', 'PIX6 /picks']);
  assert.deepEqual(hrefs(EQ365, { ...URLS, [EQ365]: 'https://eq365.example' }),
    ['EQIndex https://eqindex.example/auth/continue?next=%2F&from=eq365', 'EQEvents https://eqevents.example/auth/continue?next=%2F&from=eq365', 'EQX /eqx', 'PIX6 /picks']);
});

test('otherSites: the other split sites that have a URL', async () => {
  const { EQ365, otherSites } = await import('../products.js');
  const all = { ...URLS, [EQ365]: 'https://eq365.example' };
  assert.deepEqual(otherSites(EQ365, all), [EQINDEX, EQEVENTS]);
  assert.deepEqual(otherSites(EQINDEX, URLS), [EQEVENTS]);
  assert.deepEqual(otherSites(null, all), []);
});

test('EQX: its own site (Charles 2026-12-10), served here until it has a URL', async () => {
  const { EQX, hrefFor } = await import('../products.js');
  assert.equal(productOf('/eqx'), EQX);
  assert.equal(productOf('/admin/eqx'), EQX);
  assert.equal(productOf('/admin/horse-claims'), EQX);
  assert.equal(productOf('/horses/pania'), EQINDEX);
  assert.equal(currentProduct('eqx'), EQX);
  assert.equal(redirectFor('/eqx', '?type=sale', EQINDEX, URLS), null);
  const all = { ...URLS, [EQX]: 'https://eqx.example' };
  assert.equal(redirectFor('/eqx', '?type=sale', EQINDEX, all), 'https://eqx.example/auth/continue?next=%2Feqx%3Ftype%3Dsale&from=eqindex');
  assert.equal(hrefFor('/eqx?type=lease', EQINDEX, all), 'https://eqx.example/auth/continue?next=%2Feqx%3Ftype%3Dlease&from=eqindex');
  assert.equal(hrefFor('/eqx?type=lease', EQX, all), '/eqx?type=lease');
  assert.equal(redirectFor('/horses/pania', '', EQX, all), 'https://eqindex.example/auth/continue?next=%2Fhorses%2Fpania&from=eqx');
});

test('PIX6: its own site (Charles 2026-12-10), served here until it has a URL', async () => {
  const { PIX6, brandParts } = await import('../products.js');
  assert.equal(productOf('/picks'), PIX6);
  assert.equal(productOf('/picks/5/2026-12-12'), PIX6);
  assert.equal(productOf('/pick-six'), PIX6);
  assert.equal(currentProduct('pix6'), PIX6);
  assert.equal(redirectFor('/picks', '', EQEVENTS, URLS), null);
  const all = { ...URLS, [PIX6]: 'https://pix6.example' };
  assert.equal(redirectFor('/picks', '', EQEVENTS, all), 'https://pix6.example/auth/continue?next=%2Fpicks&from=eqevents');
  assert.equal(redirectFor('/live/4', '', PIX6, all), 'https://eqevents.example/auth/continue?next=%2Flive%2F4&from=pix6');
  assert.deepEqual(brandParts('PIX6'), ['PIX', '6']);
  assert.deepEqual(brandParts('EQEvents'), ['EQ', 'Events']);
});
