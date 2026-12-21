import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unitKind, toFraction, formatAmount, scaleQuantity, scaledAmountText } from '../src/js/scaling.js';

test('unitKind groups units, case-insensitively, including Finnish abbreviations', () => {
  assert.equal(unitKind('g'), 'small');
  assert.equal(unitKind('ML'), 'small');
  assert.equal(unitKind('dl'), 'decimal');
  assert.equal(unitKind('kg'), 'decimal');
  assert.equal(unitKind('tbsp'), 'spoon');
  assert.equal(unitKind('rkl'), 'spoon');
  assert.equal(unitKind('tl.'), 'spoon');
  assert.equal(unitKind('kpl'), 'count');
  assert.equal(unitKind(''), 'count');
  assert.equal(unitKind(null), 'count');
  assert.equal(unitKind('handful'), 'other');
});

test('toFraction', () => {
  assert.equal(toFraction(0.25), '¼');
  assert.equal(toFraction(0.5), '½');
  assert.equal(toFraction(1.5), '1 ½');
  assert.equal(toFraction(2.75), '2 ¾');
  assert.equal(toFraction(3), '3');
});

test('grams and millilitres: whole numbers, half steps below 10', () => {
  assert.equal(formatAmount(333.33, 'g'), '333');
  assert.equal(formatAmount(1250, 'ml'), '1250');
  assert.equal(formatAmount(2.4, 'g'), '2.5');
  assert.equal(formatAmount(0.1, 'g'), '0.5', 'never rounds to zero');
});

test('dl, l, kg: one decimal, no trailing .0', () => {
  assert.equal(formatAmount(2.25, 'dl'), '2.3');
  assert.equal(formatAmount(3.0001, 'dl'), '3');
  assert.equal(formatAmount(0.66, 'l'), '0.7');
  assert.equal(formatAmount(0.01, 'kg'), '0.1');
});

test('spoons and cups: nearest quarter as fractions', () => {
  assert.equal(formatAmount(1.4, 'tbsp'), '1 ½');
  assert.equal(formatAmount(0.33, 'tsp'), '¼');
  assert.equal(formatAmount(0.1, 'tsp'), '¼', 'never rounds to zero');
  assert.equal(formatAmount(2, 'cup'), '2');
});

test('countable things: nearest half, minimum half', () => {
  assert.equal(formatAmount(1.33, 'pcs'), '1 ½');
  assert.equal(formatAmount(2.2, ''), '2');
  assert.equal(formatAmount(0.2, 'clove'), '½');
  assert.equal(formatAmount(0.74, 'can'), '½');
  assert.equal(formatAmount(0.76, 'can'), '1');
});

test('unknown units keep up to two decimals', () => {
  assert.equal(formatAmount(1.3333, 'handful'), '1.33');
});

test('empty and zero amounts', () => {
  assert.equal(formatAmount(null, 'g'), '');
  assert.equal(formatAmount(undefined, 'g'), '');
  assert.equal(formatAmount(0, 'g'), '0');
});

test('scaleQuantity multiplies by wanted / base servings', () => {
  assert.equal(scaleQuantity(500, { baseServings: 4, servings: 6 }), 750);
  assert.equal(scaleQuantity(2, { baseServings: 4, servings: 2 }), 1);
  assert.equal(scaleQuantity(1, { baseServings: 4, servings: 8, scales: false }), 1, 'non-scaling stays');
  assert.equal(scaleQuantity(null, { baseServings: 4, servings: 8 }), null);
  assert.equal(scaleQuantity(3, { baseServings: 0, servings: 8 }), 3, 'bad base falls back to original');
  assert.equal(scaleQuantity(3, { baseServings: 4, servings: 0 }), 3);
});

test('scaledAmountText combines scaling, rounding and unit', () => {
  const ing = (Quantity, Unit, Scales = true) => ({ Quantity, Unit, Scales });
  assert.equal(scaledAmountText(ing(500, 'g'), 4, 6), '750 g');
  assert.equal(scaledAmountText(ing(1, 'tbsp'), 4, 6), '1 ½ tbsp');
  assert.equal(scaledAmountText(ing(3, ''), 4, 2), '1 ½');
  assert.equal(scaledAmountText(ing(1, 'tsp', false), 4, 12), '1 tsp');
  assert.equal(scaledAmountText(ing(null, null, false), 4, 2), '');
  assert.equal(scaledAmountText(ing(2, 'dl'), 4, 4), '2 dl');
});

test('bunch scales like a count (nearest half)', async () => {
  const { scaleQuantity, formatAmount } = await import('../src/js/scaling.js');
  assert.equal(formatAmount(scaleQuantity(1, 'bunch', 4, 6), 'bunch'), formatAmount(scaleQuantity(1, 'nippu', 4, 6), 'nippu'));
  assert.equal(formatAmount(scaleQuantity(1, 'nippu', 4, 6), 'nippu'), formatAmount(scaleQuantity(1, 'kpl', 4, 6), 'kpl'));
});
