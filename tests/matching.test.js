import { test } from 'node:test';
import assert from 'node:assert/strict';
import { words, covers, matchRecipes, splitTyped, ingredientList } from '../src/js/matching.js';

test('words: normalised, singular', () => {
  assert.deepEqual(words('Chicken Breasts'), ['chicken', 'breast']);
  assert.deepEqual(words('tomatoes'), ['tomato']);
  assert.deepEqual(words('Blueberries'), ['blueberry']);
  assert.deepEqual(words('eggs'), ['egg']);
  assert.deepEqual(words('Crème fraîche'), ['creme', 'fraiche']);
  assert.deepEqual(words('glass'), ['glass'], 'double s is not a plural');
});

test('covers: what you have vs. what the recipe needs', () => {
  assert.equal(covers('chicken', 'chicken breast'), true);
  assert.equal(covers('Eggs', 'egg'), true);
  assert.equal(covers('cream', 'double cream'), true);
  assert.equal(covers('double cream', 'cream'), true);
  assert.equal(covers('rice', 'rice'), true);
  assert.equal(covers('rice', 'rye flour'), false);
  assert.equal(covers('pepper', 'red bell pepper'), true);
  assert.equal(covers('milk', 'buttermilk'), false, 'whole words only');
  assert.equal(covers('', 'milk'), false);
});

const recipes = [
  { RecipeId: 1, Title: 'Salmon soup', IngredientNames: 'salmon | potatoes | cream | leek | dill | salt | water' },
  { RecipeId: 2, Title: 'Pancakes', IngredientNames: 'milk | flour | eggs | butter | sugar | salt' },
  { RecipeId: 3, Title: 'Omelette', IngredientNames: 'eggs | milk | butter | salt | black pepper' },
  { RecipeId: 4, Title: 'Toast', IngredientNames: 'bread | butter' },
  { RecipeId: 5, Title: 'Nothing listed', IngredientNames: '' }
];

test('matchRecipes ranks by fewest missing, ignoring basics', () => {
  const result = matchRecipes(recipes, ['eggs', 'milk', 'butter']);
  assert.deepEqual(result.map((r) => r.recipe.Title), ['Omelette', 'Pancakes', 'Toast']);
  const omelette = result[0];
  assert.equal(omelette.have, 3);
  assert.equal(omelette.total, 3, 'salt and pepper do not count');
  assert.deepEqual(omelette.missing, []);
  assert.deepEqual(result[1].missing, ['flour'], 'sugar is a basic');
  assert.deepEqual(result[2].missing, ['bread']);
});

test('basics can be counted too', () => {
  const omelette = matchRecipes(recipes, ['eggs', 'milk', 'butter'], { ignoreBasics: false })
    .find((r) => r.recipe.Title === 'Omelette');
  assert.equal(omelette.total, 5);
  assert.deepEqual(omelette.missing, ['salt', 'black pepper']);
});

test('recipes with no match, and empty input, give nothing', () => {
  assert.deepEqual(matchRecipes(recipes, ['chocolate']), []);
  assert.deepEqual(matchRecipes(recipes, []), []);
  assert.deepEqual(matchRecipes(recipes, ['  ']), []);
});

test('works with full recipe objects too', () => {
  const full = [{ Title: 'X', ingredients: [{ Name: 'salmon' }, { Name: 'lemon' }] }];
  assert.deepEqual(ingredientList(full[0]), ['salmon', 'lemon']);
  assert.equal(matchRecipes(full, ['salmon'])[0].missing[0], 'lemon');
});

test('splitTyped', () => {
  assert.deepEqual(splitTyped(' eggs, milk ;flour\nbutter,, '), ['eggs', 'milk', 'flour', 'butter']);
  assert.deepEqual(splitTyped(''), []);
});

test('shoppingList: missing ingredients of chosen recipes, each once, one per line', async () => {
  const { shoppingList } = await import('../src/js/matching.js');
  const matches = [
    { recipe: { RecipeId: 1 }, missing: ['flour', 'Blueberries'] },
    { recipe: { RecipeId: 2 }, missing: ['blueberry', 'cream', 'FLOUR'] },
    { recipe: { RecipeId: 3 }, missing: ['saffron'] }
  ];
  assert.deepEqual(shoppingList(matches, [1, 2]), ['flour', 'Blueberries', 'cream'], 'plural/case duplicates merged');
  assert.deepEqual(shoppingList(matches, [3]), ['saffron']);
  assert.deepEqual(shoppingList(matches, []), []);
  assert.equal(shoppingList(matches, [1, 2]).join('\n'), 'flour\nBlueberries\ncream');
});

test('copyLines falls back to a <ul><li> list on the clipboard', async () => {
  const { copyLines } = await import('../src/js/clipboard.js');
  const written = [];
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { write: async (items) => written.push(...items) } } });
  globalThis.ClipboardItem = class { constructor(parts) { this.parts = parts; } };
  // no document in this test, so the selection copy fails and the Clipboard API is used
  assert.equal(await copyLines(['flour', 'a & b']), true);
  assert.equal(await written[0].parts['text/plain'].text(), 'flour\na & b');
  assert.equal(await written[0].parts['text/html'].text(), '<ul><li>flour</li><li>a &amp; b</li></ul>');
  delete globalThis.ClipboardItem;
});

test('matching understands Finnish and English names of the same ingredient', () => {
  const recipes = [{ RecipeId: 1, Title: 'Lohikeitto', Ingredients: [
    { n: 'kermaa', l: 'fi', fi: 'kerma', en: 'cream' },
    { n: 'lohi', l: 'fi', fi: 'lohi', en: 'salmon' },
    { n: 'purjo', l: 'fi', fi: 'purjo', en: 'leek' },
    { n: 'suolaa', l: 'fi', fi: 'suola', en: 'salt' },
    { n: 'kerma', l: 'fi', fi: 'kerma', en: 'cream' }
  ] }];
  const label = (i) => i.en || i.n; // pretend English interface
  const [m] = matchRecipes(recipes, ['cream', 'salmon'], { label });
  assert.equal(m.total, 3, 'salt is a basic (by its catalog name), duplicate cream counted once');
  assert.deepEqual(m.missing, ['leek'], 'missing shown in the interface language');
  const [fiMatch] = matchRecipes(recipes, ['kerma', 'lohi']);
  assert.deepEqual(fiMatch.missing, ['purjo'], 'without a label function: as typed');
  assert.deepEqual(ingredientList(recipes[0], label), ['cream', 'salmon', 'leek', 'salt', 'cream']);
});
