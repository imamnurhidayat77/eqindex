import { test } from 'node:test';
import assert from 'node:assert/strict';
import { logoSrc, orderSponsors } from '../sponsors.mjs';

test('sponsor helpers', () => {
  assert.equal(logoSrc('/show-sponsors/a/logo?v=1'), '/api/show-sponsors/a/logo?v=1');
  assert.equal(logoSrc(null), null);
  assert.deepEqual(orderSponsors([{ id: 1, tier: 'supporter' }, { id: 2, tier: 'naming' }, { id: 3, tier: 'major' }, { id: 4, tier: 'supporter' }]).map((x) => x.id), [2, 3, 1, 4]);
});
