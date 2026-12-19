import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateRecipe, parseId } from '../api/src/lib/recipe.js';

const valid = {
  title: '  Karelian stew ',
  baseServings: 4,
  prepMinutes: '15',
  cookMinutes: 180,
  category: 'Main',
  addedBy: 'kir',
  ingredients: [
    { quantity: 500, unit: 'g', name: 'beef' },
    { quantity: '', unit: '', name: 'salt', note: 'to taste' },
    { quantity: 2, unit: 'pcs', name: 'onion', scales: false },
    { name: '   ' }
  ],
  steps: ['Cut the meat', '', { instruction: 'Bake in the oven' }]
};

test('a valid recipe is normalised', () => {
  const { value, errors } = validateRecipe(valid);
  assert.equal(errors, undefined);
  assert.equal(value.title, 'Karelian stew');
  assert.equal(value.prepMinutes, 15);
  assert.equal(value.ingredients.length, 3, 'empty rows are dropped');
  assert.deepEqual(value.steps, ['Cut the meat', 'Bake in the oven']);
});

test('ingredients without an amount never scale; explicit no-scale is kept', () => {
  const { value } = validateRecipe(valid);
  assert.equal(value.ingredients[0].scales, true);
  assert.equal(value.ingredients[1].quantity, null);
  assert.equal(value.ingredients[1].scales, false);
  assert.equal(value.ingredients[2].scales, false);
});

test('missing title, bad servings and no ingredients are reported', () => {
  const { errors } = validateRecipe({ title: ' ', baseServings: 0, ingredients: [] });
  assert.deepEqual(errors, ['Title is required', 'Servings must be a number above 0', 'Add at least one ingredient']);
});

test('invalid amounts and times are rejected', () => {
  const { errors } = validateRecipe({
    ...valid, prepMinutes: 'soon', ingredients: [{ name: 'flour', quantity: 'lots' }]
  });
  assert.ok(errors.includes('Prep time must be minutes'));
  assert.ok(errors.some((e) => e.includes('flour')));
});

test('long text is trimmed to column sizes', () => {
  const { value } = validateRecipe({ ...valid, title: 'x'.repeat(500) });
  assert.equal(value.title.length, 200);
});

test('non-object bodies are rejected', () => {
  assert.deepEqual(validateRecipe(null).errors, ['Invalid request']);
});

test('parseId accepts only positive integers', () => {
  assert.equal(parseId('42'), 42);
  for (const bad of ['0x1', '-1', '1.5', '', 'abc', '1; DROP TABLE', undefined]) {
    assert.equal(parseId(bad), null, String(bad));
  }
});

test('tried: defaults to cooked, can be set to "to try"', () => {
  assert.equal(validateRecipe(valid).value.tried, true, 'missing = cooked');
  assert.equal(validateRecipe({ ...valid, tried: false }).value.tried, false);
  assert.equal(validateRecipe({ ...valid, tried: true }).value.tried, true);
});
