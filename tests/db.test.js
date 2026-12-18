import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withRetry, isTransient } from '../api/src/lib/db.js';

const noSleep = async () => {};

test('isTransient recognises a paused serverless database', () => {
  assert.equal(isTransient({ number: 40613 }), true);
  assert.equal(isTransient({ originalError: { info: { number: 40613 } } }), true);
  assert.equal(isTransient({ code: 'ETIMEOUT' }), true);
  assert.equal(isTransient({ number: 208 }), false); // invalid object name: a real bug, don't retry
  assert.equal(isTransient(null), false);
});

test('withRetry retries transient errors until success', async () => {
  let calls = 0;
  const result = await withRetry(async () => {
    calls += 1;
    if (calls < 3) throw Object.assign(new Error('paused'), { number: 40613 });
    return 'ok';
  }, { sleep: noSleep });
  assert.equal(result, 'ok');
  assert.equal(calls, 3);
});

test('withRetry does not retry real errors', async () => {
  let calls = 0;
  await assert.rejects(withRetry(async () => {
    calls += 1;
    throw Object.assign(new Error('bad sql'), { number: 102 });
  }, { sleep: noSleep }));
  assert.equal(calls, 1);
});

test('withRetry gives up after the wait budget', async () => {
  let waited = 0;
  await assert.rejects(withRetry(async () => {
    throw Object.assign(new Error('paused'), { number: 40613 });
  }, { maxWaitMs: 10000, sleep: async (ms) => { waited += ms; } }));
  assert.equal(waited, 10000);
});
