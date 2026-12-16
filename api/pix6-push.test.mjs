// Unit: PIX6 push rules (lib/pix6Push.js) and the subscription check at the
// trust boundary (lib/push.js cleanSubscription).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const PX = require('./src/lib/pix6Push.js');
const { cleanSubscription } = require('./src/lib/push.js');

const keys = { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' };

test('real browser push services are accepted', () => {
  for (const endpoint of ['https://fcm.googleapis.com/fcm/send/abc:def', 'https://web.push.apple.com/QGq', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-par02p.notify.windows.com/w/?token=x']) {
    assert.equal(cleanSubscription({ endpoint, keys }).endpoint, endpoint);
  }
});

test('anything else is refused, so the API never posts to a host a user picked', () => {
  const bad = ['http://fcm.googleapis.com/fcm/send/x', 'https://evil.example.com/push', 'https://fcm.googleapis.com.evil.com/x',
    'https://fcm.googleapis.com:8443/x', 'https://127.0.0.1/x', 'not a url', `https://fcm.googleapis.com/${'a'.repeat(1000)}`];
  for (const endpoint of bad) assert.throws(() => cleanSubscription({ endpoint, keys }), { status: 400 }, endpoint);
  assert.throws(() => cleanSubscription({ endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'has space', auth: 'a' } }), { status: 400 });
  assert.throws(() => cleanSubscription({ endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: keys.p256dh, auth: 'a'.repeat(101) } }), { status: 400 });
  assert.throws(() => cleanSubscription(null), { status: 400 });
});

test('first class of the day reaches every subscriber, later ones only the day\'s players', () => {
  const subscribers = ['a', 'b', 'c', 'a'];
  assert.deepEqual(PX.soonRecipients({ firstOfDay: true, subscribers, dayPlayers: ['a'] }), ['a', 'b', 'c']);
  assert.deepEqual(PX.soonRecipients({ firstOfDay: false, subscribers, dayPlayers: ['c', 'z'] }), ['c']);
});

test('messages name the class, link the game day and say whether the team is in', () => {
  const g = { id: 'c1', event_id: 'e 1', game_date: '2027-01-22', name: 'Grand Prix' };
  const withTeam = PX.soonMessage(g, true);
  assert.equal(withTeam.url, '/picks/e%201/2027-01-22');
  assert.match(withTeam.title, /Grand Prix locks in 15 min/);
  assert.match(withTeam.body, /Your team is in/);
  assert.match(PX.soonMessage(g, false).body, /Pick your five horses/);
  assert.notEqual(withTeam.tag, PX.resultsMessage(g, 3).tag);
  assert.match(PX.resultsMessage(g, 1).body, /You scored 1 point\./);
  assert.match(PX.resultsMessage(g, 0).body, /You scored 0 points\./);
});
