import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  signToken, verifyToken, safeEqual, parseCookies, hashIp, sessionCookie, requireAuth, COOKIE_NAME, configProblems,
  resolveRole
} from '../api/src/lib/auth.js';

const secret = 'x'.repeat(40);
const password = 'correct horse battery staple';
const now = Date.UTC(2026, 11, 18);

test('a fresh token verifies and carries its role', () => {
  const token = signToken({ secret, password, now });
  assert.equal(verifyToken(token, { secret, password, now }), 'editor');
});

test('an expired token is rejected', () => {
  const token = signToken({ secret, password, now, days: 1 });
  assert.equal(verifyToken(token, { secret, password, now: now + 2 * 86400000 }), false);
});

test('a tampered token is rejected', () => {
  const token = signToken({ secret, password, now });
  const [payload, sig] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ exp: now + 10 ** 12, pv: 'x' })).toString('base64url');
  assert.equal(verifyToken(`${forged}.${sig}`, { secret, password, now }), false);
  assert.equal(verifyToken(`${payload}.${sig}x`, { secret, password, now }), false);
});

test('changing the family password logs everyone out', () => {
  const token = signToken({ secret, password, now });
  assert.equal(verifyToken(token, { secret, password: 'new password', now }), false);
});

test('changing the session secret logs everyone out', () => {
  const token = signToken({ secret, password, now });
  assert.equal(verifyToken(token, { secret: 'y'.repeat(40), password, now }), false);
});

test('junk tokens are rejected without throwing', () => {
  for (const junk of [undefined, null, '', 'abc', '.', 'a.b', '%%%.###']) {
    assert.equal(verifyToken(junk, { secret, password, now }), false);
  }
});

test('safeEqual compares correctly, including different lengths', () => {
  assert.equal(safeEqual('abc', 'abc'), true);
  assert.equal(safeEqual('abc', 'abd'), false);
  assert.equal(safeEqual('abc', 'abcd'), false);
});

test('parseCookies reads multiple cookies', () => {
  assert.deepEqual(parseCookies('a=1; dc_session=xyz%3D; b=2'), { a: '1', dc_session: 'xyz=', b: '2' });
  assert.deepEqual(parseCookies(null), {});
});

test('hashIp ignores IPv4 port and never returns the raw IP', () => {
  const a = hashIp('203.0.113.5:4321, 10.0.0.1', secret);
  const b = hashIp('203.0.113.5', secret);
  assert.equal(a, b);
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.notEqual(hashIp('203.0.113.6', secret), a);
});

test('session cookie is HttpOnly, Secure and SameSite=Strict', () => {
  const c = sessionCookie('t');
  assert.equal(c.name, COOKIE_NAME);
  assert.equal(c.httpOnly, true);
  assert.equal(c.secure, true);
  assert.equal(c.sameSite, 'Strict');
});

test('requireAuth blocks requests without a valid cookie and allows valid ones', async () => {
  process.env.SESSION_SECRET = secret;
  process.env.FAMILY_PASSWORD = password;
  const handler = requireAuth(async () => ({ status: 200 }));
  const ctx = { error() {} };
  const req = (cookie) => ({ headers: new Map(cookie ? [['cookie', cookie]] : []) });

  assert.equal((await handler(req(null), ctx)).status, 401);
  assert.equal((await handler(req(`${COOKIE_NAME}=bogus.token`), ctx)).status, 401);
  const token = signToken({ secret, password });
  assert.equal((await handler(req(`${COOKIE_NAME}=${token}`), ctx)).status, 200);
});

const viewerPassword = 'look but do not touch';

test('resolveRole: family password = editor, viewer password = viewer, else nothing', () => {
  const cfg = { password, viewerPassword };
  assert.equal(resolveRole(password, cfg), 'editor');
  assert.equal(resolveRole(viewerPassword, cfg), 'viewer');
  assert.equal(resolveRole('nope', cfg), null);
  assert.equal(resolveRole('', cfg), null);
  assert.equal(resolveRole(undefined, cfg), null);
  assert.equal(resolveRole(viewerPassword, { password, viewerPassword: null }), null, 'no viewer password set');
  assert.equal(resolveRole(password, { password, viewerPassword: password }), 'editor', 'same password: editor wins');
});

test('viewer tokens verify as viewer; changing one password only logs out that role', () => {
  const v = signToken({ secret, password: viewerPassword, role: 'viewer', now });
  const e = signToken({ secret, password, now });
  const cfg = { secret, password, viewerPassword, now };
  assert.equal(verifyToken(v, cfg), 'viewer');
  assert.equal(verifyToken(e, cfg), 'editor');
  assert.equal(verifyToken(v, { ...cfg, viewerPassword: 'changed' }), false);
  assert.equal(verifyToken(e, { ...cfg, viewerPassword: 'changed' }), 'editor');
  assert.equal(verifyToken(v, { ...cfg, password: 'changed' }), 'viewer');
  assert.equal(verifyToken(v, { ...cfg, viewerPassword: null }), false, 'removing VIEWER_PASSWORD ends viewer logins');
});

test('a viewer token cannot be turned into an editor token', () => {
  const v = signToken({ secret, password: viewerPassword, role: 'viewer', now });
  const [payload, sig] = v.split('.');
  const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
  delete data.r;
  const forged = Buffer.from(JSON.stringify(data)).toString('base64url');
  assert.equal(verifyToken(`${forged}.${sig}`, { secret, password, viewerPassword, now }), false);
});

test('requireAuth: viewers can read but get 403 on writes', async () => {
  process.env.SESSION_SECRET = secret;
  process.env.FAMILY_PASSWORD = password;
  process.env.VIEWER_PASSWORD = viewerPassword;
  const ctx = { error() {} };
  const req = (token) => ({ headers: new Map([['cookie', `${COOKIE_NAME}=${token}`]]) });
  const viewer = signToken({ secret, password: viewerPassword, role: 'viewer' });
  const editor = signToken({ secret, password });
  let seenRole;
  const read = requireAuth(async (r, c, { role }) => { seenRole = role; return { status: 200 }; });
  const write = requireAuth(async () => ({ status: 200 }), { write: true });

  assert.equal((await read(req(viewer), ctx)).status, 200);
  assert.equal(seenRole, 'viewer');
  const denied = await write(req(viewer), ctx);
  assert.equal(denied.status, 403);
  assert.match(denied.jsonBody.error, /Read-only/);
  assert.equal((await write(req(editor), ctx)).status, 200);
  delete process.env.VIEWER_PASSWORD;
});

test('requireAuth fails closed when secrets are missing', async () => {
  delete process.env.SESSION_SECRET;
  const handler = requireAuth(async () => ({ status: 200 }));
  const res = await handler({ headers: new Map() }, { error() {} });
  assert.equal(res.status, 500);
  assert.match(res.jsonBody.error, /SESSION_SECRET is missing/);
  assert.doesNotMatch(res.jsonBody.error, new RegExp(password));
});

test('configProblems names the problem without revealing values', () => {
  assert.deepEqual(configProblems({ FAMILY_PASSWORD: 'p', SESSION_SECRET: 'x'.repeat(40) }), []);
  assert.deepEqual(configProblems({ SESSION_SECRET: 'short' }), [
    'FAMILY_PASSWORD is missing', 'SESSION_SECRET is shorter than 32 characters'
  ]);
  assert.deepEqual(configProblems({ FAMILY_PASSWORD: 'p' }), ['SESSION_SECRET is missing']);
});

test('every endpoint that changes data is editor-only', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const dir = new URL('../api/src/functions/', import.meta.url);
  for (const file of readdirSync(dir)) {
    const src = readFileSync(new URL(file, dir), 'utf8');
    const blocks = src.split(/app\.http\(/).slice(1);
    for (const block of blocks) {
      const name = block.match(/^['`]([^'`]+)/)[1];
      const methods = block.match(/methods: \[([^\]]+)\]/)[1];
      const writes = /'(POST|PUT|DELETE|PATCH)'/.test(methods);
      // login/logout need no auth; endpoints marked ai-usage-only change no recipe data.
      const exempt = ['login', 'logout'].includes(name) || block.includes('ai-usage-only');
      if (writes && !exempt) assert.match(block, /\{ write: true \}/, `${file}: ${name} must use requireAuth(..., { write: true })`);
    }
  }
});
