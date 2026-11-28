// Unit: volunteer email and bell wording (no DB).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { volunteerCopy } = require('./src/lib/volunteerNotify.js');

test('added and grant messages name the organizer, event and amount', () => {
  const added = volunteerCopy('added', { organizer: 'Brookby Equestrian', event: 'Summer Show' });
  assert.equal(added.title, 'You’re on the crew at Summer Show');
  assert.match(added.body, /^Brookby Equestrian added you/);
  const grant = volunteerCopy('grant', { organizer: 'Brookby Equestrian', event: 'Summer Show', amountCents: 2500, note: 'Gate crew' });
  assert.equal(grant.title, 'NZ$25.00 from Brookby Equestrian');
  assert.match(grant.body, /can’t be cashed out\. Note: Gate crew$/);
});

test('missing facts still read as sentences, unknown kinds send nothing', () => {
  const c = volunteerCopy('grant', { amountCents: 100 });
  assert.ok(!/undefined|null|NaN/.test(c.title + c.body));
  assert.match(c.title, /from An event organizer$/);
  assert.equal(volunteerCopy('other', {}), null);
});
