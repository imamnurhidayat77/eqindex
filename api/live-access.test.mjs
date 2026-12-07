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

test('both() mounts admin and organiser paths, both with the show guard', () => {
  const { app, routes } = fakeApp();
  const handler = () => {};
  A.both(app, 'post', '/classes/:id/scores', 'class', handler, 'score');
  assert.deepEqual(routes.map((r) => r.path), ['/admin/live/classes/:id/scores', '/organizer/live/classes/:id/scores']);
  assert.equal(routes[0].fns.length, 3, 'admin: gate + guard + handler');
  assert.equal(routes[1].fns.length, 3, 'organiser: gate + guard + handler');
  assert.equal(routes[1].fns[2], handler);
});

test('unscoped routes have no guard', () => {
  const { app, routes } = fakeApp();
  A.both(app, 'get', '/classes', null, () => {});
  assert.equal(routes[0].fns.length, 2);
  assert.equal(routes[1].fns.length, 2);
});

const res = () => { const r = { code: 0, body: null }; r.status = (c) => { r.code = c; return r; }; r.json = (b) => { r.body = b; return r; }; return r; };
const fakeDb = (org, team = []) => ({ query: async (sql) => ({ rows: sql.includes('FROM organizers') ? (org ? [{ id: org }] : []) : team }) });

test('gates refuse anonymous, people with no show, and non-admins on admin routes', async () => {
  let r = res(); await A.organizerGate(fakeDb(null))({ authUser: null }, r, () => assert.fail('passed'));
  assert.equal(r.code, 401);
  r = res(); await A.organizerGate(fakeDb(null))({ authUser: { id: 'u', role: 'PUBLIC' } }, r, () => assert.fail('passed'));
  assert.equal(r.code, 403);
  r = res(); await A.adminGate()({ authUser: { role: 'ORGANIZER' } }, r, () => assert.fail('passed'));
  assert.equal(r.code, 403);
  const req = { authUser: { role: 'ADMIN' } }; let ok = false;
  await A.organizerGate(fakeDb(null))(req, res(), () => { ok = true; });
  assert.ok(ok); assert.equal(req.liveOrg, null);
});

test('a team member with any role gets in, scoped to their shows only', async () => {
  const req = { authUser: { id: 'u', role: 'PUBLIC' } }; let ok = false;
  await A.organizerGate(fakeDb(null, [{ event_id: 'ev1', role: 'scorer' }]))(req, res(), () => { ok = true; });
  assert.ok(ok);
  assert.equal(req.liveOrg, A.NO_ORG, 'never null (null = every show)');
  assert.deepEqual(req.liveTeam, ['ev1']);
});

test('allowed: owner manages, results authority needs the role or combined roles', () => {
  const ev = { id: 'ev1', organizer_id: 'org1', combined_roles: false };
  const owner = { admin: false, org: 'org1', team: new Map() };
  assert.equal(A.allowed(owner, ev, 'manage'), true);
  assert.equal(A.allowed(owner, ev, 'entries'), true);
  assert.equal(A.allowed(owner, ev, 'score'), false);
  assert.equal(A.allowed(owner, ev, 'verify'), false);
  assert.equal(A.allowed(owner, { ...ev, combined_roles: true }, 'verify'), true);
  const scorer = { admin: false, org: null, team: new Map([['ev1', new Set(['scorer'])]]) };
  assert.equal(A.allowed(scorer, ev, 'view'), true);
  assert.equal(A.allowed(scorer, ev, 'score'), true);
  assert.equal(A.allowed(scorer, ev, 'verify'), false);
  assert.equal(A.allowed(scorer, ev, 'manage'), false);
  assert.equal(A.allowed(scorer, { ...ev, id: 'ev2' }, 'view'), false, 'other show');
  const other = { admin: false, org: 'org2', team: new Map() };
  assert.equal(A.allowed(other, ev, 'view'), false);
  assert.equal(A.allowed({ admin: true, team: new Map() }, ev, 'verify'), true);
  const secretary = { admin: false, org: null, team: new Map([['ev1', new Set(['entries'])]]) };
  assert.equal(A.allowed(secretary, ev, 'entries'), true);
  assert.equal(A.allowed(secretary, ev, 'score'), false);
});

test('isOrganizerRoute: anyone on /organizer/live', () => {
  assert.equal(A.isOrganizerRoute({ path: '/organizer/live/classes/1/sign-off' }), true);
  assert.equal(A.isOrganizerRoute({ path: '/admin/live/classes/1/sign-off' }), false);
});
