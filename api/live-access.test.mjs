// Unit: live scoring routes exist on both consoles, with the right guards. No DB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const A = require('./src/lib/liveAccess.js');

function fakeApp() {
  const routes = [];
  const app = {};
  for (const m of ['get', 'post', 'put', 'patch', 'delete']) app[m] = (path, ...fns) => routes.push({ m, path, fns });
  return { app, routes };
}

test('both() mounts admin and organiser paths, organiser one with the ownership check', () => {
  const { app, routes } = fakeApp();
  const handler = () => {};
  A.both(app, 'post', '/classes/:id/scores', 'class', handler);
  assert.deepEqual(routes.map((r) => r.path), ['/admin/live/classes/:id/scores', '/organizer/live/classes/:id/scores']);
  assert.equal(routes[0].fns.length, 2, 'admin: gate + handler');
  assert.equal(routes[1].fns.length, 3, 'organiser: gate + ownClass + handler');
  assert.equal(routes[1].fns[1], A.ownClass);
  assert.equal(routes[1].fns[2], handler);
});

test('event-scoped and unscoped routes', () => {
  const { app, routes } = fakeApp();
  A.both(app, 'get', '/events/:id/entries', 'event', () => {});
  A.both(app, 'get', '/classes', null, () => {});
  assert.equal(routes[1].fns[1], A.ownEvent);
  assert.equal(routes[3].fns.length, 2);
});

test('gates refuse anonymous and the wrong role', async () => {
  const res = () => { const r = { code: 0, body: null }; r.status = (c) => { r.code = c; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };
  let r = res(); await A.organizerGate()({ authUser: null }, r, () => assert.fail('passed'));
  assert.equal(r.code, 401);
  r = res(); await A.organizerGate()({ authUser: { role: 'PUBLIC' } }, r, () => assert.fail('passed'));
  assert.equal(r.code, 403);
  r = res(); await A.adminGate()({ authUser: { role: 'ORGANIZER' } }, r, () => assert.fail('passed'));
  assert.equal(r.code, 403);
  const req = { authUser: { role: 'ADMIN' } }; let ok = false;
  await A.organizerGate()(req, res(), () => { ok = true; });
  assert.ok(ok); assert.equal(req.liveOrg, null);
});

test('ownClass / ownEvent let unscoped (admin) requests through without a lookup', async () => {
  let n = 0;
  await A.ownClass({ liveOrg: null, params: { id: 'x' } }, {}, () => { n += 1; });
  await A.ownEvent({ liveOrg: null, params: { id: 'x' } }, {}, () => { n += 1; });
  assert.equal(n, 2);
});

test('isOrganizerRoute: anyone on /organizer/live', () => {
  assert.equal(A.isOrganizerRoute({ path: '/organizer/live/classes/1/sign-off', authUser: { role: 'ORGANIZER' } }), true);
  assert.equal(A.isOrganizerRoute({ path: '/organizer/live/classes/1/sign-off', authUser: { role: 'ADMIN' } }), true);
  assert.equal(A.isOrganizerRoute({ path: '/admin/live/classes/1/sign-off', authUser: { role: 'ADMIN' } }), false);
});
