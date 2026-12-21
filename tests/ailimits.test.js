import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aiLimits, decideUse, limitMessage, memoryCounter } from '../api/src/lib/ailimits.js';
import { newDeviceValue, readDeviceValue, deviceFor, DEVICE_COOKIE } from '../api/src/lib/auth.js';

const SECRET = 'x'.repeat(40);

test('defaults: 30 uses per device with the full password, 5 read-only, 200 calls a day in all', () => {
  assert.deepEqual(aiLimits({}), { editor: 30, viewer: 5, totalCalls: 200 });
  assert.deepEqual(aiLimits({ AI_LIMIT_EDITOR: '10', AI_LIMIT_VIEWER: '0', AI_DAILY_TOTAL: '50' }), { editor: 10, viewer: 0, totalCalls: 50 });
  assert.deepEqual(aiLimits({ AI_LIMIT_EDITOR: 'lots' }).editor, 30, 'bad values fall back');
});

test('decideUse: per-device limit by password type, then the family total', () => {
  const limits = { editor: 30, viewer: 5, totalCalls: 200 };
  assert.deepEqual(decideUse({ role: 'editor', deviceUses: 0, totalCalls: 0, limits }), { ok: true, calls: 2, remaining: 29 });
  assert.deepEqual(decideUse({ role: 'editor', deviceUses: 30, totalCalls: 0, limits }), { ok: false, reason: 'device', limit: 30 });
  assert.deepEqual(decideUse({ role: 'viewer', deviceUses: 4, totalCalls: 0, limits }), { ok: true, calls: 2, remaining: 0 });
  assert.deepEqual(decideUse({ role: 'viewer', deviceUses: 5, totalCalls: 0, limits }), { ok: false, reason: 'device', limit: 5 });
  assert.deepEqual(decideUse({ role: 'editor', deviceUses: 1, totalCalls: 199, limits }), { ok: true, calls: 1, remaining: 28 }, 'one call left in the family total');
  assert.deepEqual(decideUse({ role: 'editor', deviceUses: 1, totalCalls: 200, limits }), { ok: false, reason: 'total', limit: 200 });
  assert.match(limitMessage({ reason: 'device', limit: 5 }), /This device has used today's 5 AI uses/);
  assert.match(limitMessage({ reason: 'total' }), /family's AI limit/);
});

test('memoryCounter counts uses per device and calls in all', () => {
  const m = memoryCounter();
  m.record('a', 2); m.record('a', 2); m.record('b', 1);
  assert.deepEqual(m.counts('a'), { deviceUses: 2, totalCalls: 5 });
  assert.deepEqual(m.counts('c'), { deviceUses: 0, totalCalls: 5 });
});

test('device cookie: signed, tamper-proof, made only when missing', () => {
  const value = newDeviceValue(SECRET, Buffer.alloc(16, 7));
  const id = readDeviceValue(value, SECRET);
  assert.match(id, /^[A-Za-z0-9_-]{22}$/);
  assert.equal(readDeviceValue(`${id}.forged`, SECRET), null);
  assert.equal(readDeviceValue(value, 'y'.repeat(40)), null, 'other secret');
  assert.equal(readDeviceValue('', SECRET), null);

  const req = (cookie) => ({ headers: { get: (h) => (h === 'cookie' ? cookie : null) } });
  const known = deviceFor(req(`dc_session=abc; ${DEVICE_COOKIE}=${encodeURIComponent(value)}`), SECRET);
  assert.deepEqual(known, { id, cookie: null });
  const fresh = deviceFor(req('dc_session=abc'), SECRET);
  assert.ok(fresh.id && fresh.cookie);
  assert.equal(fresh.cookie.name, DEVICE_COOKIE);
  assert.equal(fresh.cookie.httpOnly, true);
  assert.equal(readDeviceValue(fresh.cookie.value, SECRET), fresh.id);
});
