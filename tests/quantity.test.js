import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuantity, formatQuantity } from '../src/js/quantity.js';

test('parseQuantity handles the ways people type amounts', () => {
  const cases = {
    '2': 2, '1,5': 1.5, '1.5': 1.5, '1/2': 0.5, '1 1/2': 1.5, '½': 0.5, '1½': 1.5, '2 ¼': 2.25, ' 3 ': 3, '0,25': 0.25
  };
  for (const [input, expected] of Object.entries(cases)) {
    assert.equal(parseQuantity(input), expected, input);
  }
});

test('parseQuantity returns null for empty and NaN for text', () => {
  assert.equal(parseQuantity(''), null);
  assert.equal(parseQuantity('   '), null);
  assert.equal(parseQuantity(null), null);
  for (const bad of ['some', '1/0', '1..5', '-2', 'a½']) {
    assert.ok(Number.isNaN(parseQuantity(bad)), bad);
  }
});

test('formatQuantity trims stored decimals', () => {
  assert.equal(formatQuantity(2), '2');
  assert.equal(formatQuantity('1.500'), '1.5');
  assert.equal(formatQuantity(0.333333), '0.333');
  assert.equal(formatQuantity(null), '');
});
