import { test } from 'node:test';
import assert from 'node:assert/strict';
import { termLabel, termKey, tagsLabel } from '../src/js/terms.js';
import { filterRecipes, categoriesOf } from '../src/js/search.js';

test('known categories and tags switch language; others stay as typed', () => {
  assert.equal(termLabel('Keitto', 'en'), 'Soup');
  assert.equal(termLabel('Soup', 'fi'), 'Keitto');
  assert.equal(termLabel('Keitot', 'fi'), 'Keitot', 'already Finnish: keep the typed form');
  assert.equal(termLabel('Jälkiruoat', 'en'), 'Dessert');
  assert.equal(termLabel('Mummon herkut', 'en'), 'Mummon herkut');
  assert.equal(tagsLabel('kala, Talvi; nopea, oma juttu', 'en'), 'fish, Winter, quick, oma juttu');
  assert.equal(tagsLabel('fish, winter', 'fi'), 'kala, talvi');
  assert.equal(tagsLabel(null, 'fi'), '');
  assert.equal(termKey('Soup'), termKey('keitto'));
});

test('category filter and search work across languages', () => {
  const recipes = [
    { RecipeId: 1, Title: 'Lohikeitto', Category: 'Keitto', Tags: 'kala, talvi' },
    { RecipeId: 2, Title: 'Pea soup', Category: 'Soup', Tags: 'thursday' },
    { RecipeId: 3, Title: 'Pulla', Category: 'Leivonta' }
  ];
  assert.deepEqual(categoriesOf(recipes), ['Keitto', 'Leivonta'], 'Soup and Keitto are one category');
  assert.deepEqual(filterRecipes(recipes, { category: 'Keitto' }).map((r) => r.RecipeId), [1, 2]);
  assert.deepEqual(filterRecipes(recipes, { query: 'fish' }).map((r) => r.RecipeId), [1], 'English tag finds Finnish one');
  assert.deepEqual(filterRecipes(recipes, { query: 'baking' }).map((r) => r.RecipeId), [3]);
});
