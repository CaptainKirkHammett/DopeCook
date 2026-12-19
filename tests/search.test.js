import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, matchesQuery, filterRecipes, categoriesOf, isToTry } from '../src/js/search.js';

const recipes = [
  { RecipeId: 1, Title: 'Salmon soup', Category: 'Soup', Tags: 'fish, winter', IngredientNames: 'salmon | potatoes | cream | dill' },
  { RecipeId: 2, Title: 'Karelian pies', Category: 'Baking', Tags: null, IngredientNames: 'rye flour | rice | milk | butter' },
  { RecipeId: 3, Title: 'Crème brûlée', Category: 'Dessert', Tags: 'french', IngredientNames: 'cream | egg yolks | sugar' },
  { RecipeId: 4, Title: 'Pea soup', Category: 'Soup', Tags: 'thursday', IngredientNames: 'dried peas | pork' },
  { RecipeId: 5, Title: 'Toast', Category: null }
];
const ids = (list) => list.map((r) => r.RecipeId);

test('normalize lowercases and strips accents', () => {
  assert.equal(normalize('  Crème BRÛLÉE '), 'creme brulee');
  assert.equal(normalize('Lohikeitto ÄÖ'), 'lohikeitto ao');
  assert.equal(normalize(null), '');
});

test('search matches title, category and ingredients (not tags); every word must match', () => {
  assert.deepEqual(ids(filterRecipes(recipes, { query: 'soup' })), [1, 4]);
  assert.deepEqual(ids(filterRecipes(recipes, { query: 'cream' })), [1, 3], 'ingredient match');
  assert.deepEqual(ids(filterRecipes(recipes, { query: 'creme' })), [3], 'accent-insensitive');
  assert.deepEqual(ids(filterRecipes(recipes, { query: 'winter' })), [], 'tags are no longer searched');
  assert.deepEqual(ids(filterRecipes(recipes, { query: 'cream dill' })), [1], 'all words');
  assert.deepEqual(ids(filterRecipes(recipes, { query: '   ' })), [1, 2, 3, 4, 5]);
  assert.equal(matchesQuery(recipes[4], 'anything'), false, 'missing fields are fine');
});

test('category filter, alone and with search', () => {
  assert.deepEqual(ids(filterRecipes(recipes, { category: 'Soup' })), [1, 4]);
  assert.deepEqual(ids(filterRecipes(recipes, { category: 'soup', query: 'pork' })), [4]);
  assert.deepEqual(ids(filterRecipes(recipes, { category: 'Baking', query: 'cream' })), []);
});

test('categoriesOf lists categories present, most common first', () => {
  assert.deepEqual(categoriesOf(recipes), ['Soup', 'Baking', 'Dessert']);
  assert.deepEqual(categoriesOf([]), []);
});

test('to-try filter; recipes without the flag count as cooked', () => {
  const list = [{ RecipeId: 1, Title: 'A', Tried: false }, { RecipeId: 2, Title: 'B', Tried: true }, { RecipeId: 3, Title: 'C' }];
  assert.deepEqual(list.map(isToTry), [true, false, false]);
  assert.deepEqual(filterRecipes(list, { toTryOnly: true }).map((r) => r.RecipeId), [1]);
  assert.deepEqual(filterRecipes(list, {}).map((r) => r.RecipeId), [1, 2, 3]);
});
