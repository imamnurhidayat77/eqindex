// Community moments became "Raws": old /moments links (emails, shares)
// must land on the new pages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const config = createRequire(import.meta.url)('../next.config.js');

test('old moments URLs redirect permanently to raws', async () => {
  const rules = await config.redirects();
  const to = (source) => rules.find((r) => r.source === source);
  assert.deepEqual([to('/moments'), to('/moments/:id'), to('/studio/moments')].map((r) => [r.destination, r.permanent]),
    [['/raws', true], ['/raws/:id', true], ['/studio/raws', true]]);
});
