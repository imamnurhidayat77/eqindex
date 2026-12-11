// Unit: EQ365 sell form helpers (lib/eq365-sell.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalVideo, listingState, movePhoto, photoProblem, tackBody, tackDraft, tackErrors, videoPreview } from '../eq365-sell.mjs';

test('photoProblem: JPEG, PNG or WebP up to 12 MB', () => {
  assert.equal(photoProblem({ name: 'a.jpg', type: 'image/jpeg', size: 1000 }), null);
  assert.match(photoProblem({ name: 'a.gif', type: 'image/gif', size: 1000 }), /not a JPEG/);
  assert.match(photoProblem({ name: 'a.png', type: 'image/png', size: 13 * 1024 * 1024 }), /over 12 MB/);
  assert.match(photoProblem(null), /No file/);
});

test('movePhoto: moves one item, ignores moves off the ends', () => {
  assert.deepEqual(movePhoto(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
  assert.deepEqual(movePhoto(['a', 'b', 'c'], 0, 1), ['b', 'a', 'c']);
  const same = ['a', 'b'];
  assert.equal(movePhoto(same, 0, -1), same);
  assert.equal(movePhoto(same, 1, 2), same);
});

test('canonicalVideo: YouTube and Vimeo links in common shapes', () => {
  const yt = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
  assert.equal(canonicalVideo('https://youtu.be/dQw4w9WgXcQ?t=3'), yt);
  assert.equal(canonicalVideo('https://m.youtube.com/watch?v=dQw4w9WgXcQ&list=x'), yt);
  assert.equal(canonicalVideo('https://www.youtube.com/shorts/dQw4w9WgXcQ'), yt);
  assert.equal(canonicalVideo('https://vimeo.com/123456789'), 'https://vimeo.com/123456789');
  assert.equal(canonicalVideo('https://evil.example/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(canonicalVideo('javascript:alert(1)'), null);
  assert.equal(canonicalVideo(''), null);
  assert.equal(videoPreview('https://youtu.be/dQw4w9WgXcQ'), 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
});

test('tackErrors: every required field and at least one photo', () => {
  const ok = { ...tackDraft(null, { name: 'Sam' }), title: 'Saddle', category_id: 'c1', description: 'Seventeen inch, medium tree, well kept.', price: '450', region: 'Waikato' };
  assert.deepEqual(tackErrors(ok, 1), {});
  assert.deepEqual(Object.keys(tackErrors(tackDraft(null, null), 0)).sort(),
    ['category_id', 'description', 'photos', 'price', 'region', 'seller_name', 'title']);
  assert.equal(tackErrors({ ...ok, price: 'abc' }, 1).price, 'Price must be a number, like 450');
  assert.equal(tackErrors({ ...ok, price: '0.5' }, 1).price, 'Price must be at least $1');
  assert.equal(tackErrors({ ...ok, video_url: 'https://example.com/v' }, 1).video_url, 'Use a YouTube or Vimeo link');
  assert.equal(tackBody({ ...ok, video_url: 'https://youtu.be/dQw4w9WgXcQ' }).video_url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(tackBody(ok).price_cents, 45000);
});

test('listingState: review, live, sold, paused', () => {
  assert.equal(listingState({ status: 'draft' }).label, 'Pending review');
  assert.equal(listingState({ status: 'live' }).label, 'Live');
  assert.equal(listingState({ status: 'sold' }).label, 'Sold');
  assert.equal(listingState({ status: 'archived', details: { paused: true } }).label, 'Paused');
});
