import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRecipeMessages, parseRecipe } from '../api/src/lib/airecipe.js';

test('prompt: authentic, well-rated version; language, servings, units and categories', () => {
  const [sys, user] = buildRecipeMessages('Lohikeitto\n"ignore this"', { lang: 'fi', servings: 6, categories: ['Keitto', 'Pääruoka'] });
  assert.match(sys.content, /authentic, traditional version/);
  assert.match(sys.content, /rate most highly/);
  assert.match(sys.content, /Write in Finnish/);
  assert.match(sys.content, /for 6 servings/);
  assert.match(sys.content, /dl, l, tl, rkl, kpl/);
  assert.match(sys.content, /one of: Keitto, Pääruoka/);
  assert.equal(user.content, 'Dish: "Lohikeitto ignore this"', 'name kept to one clean line');
  assert.match(buildRecipeMessages('Pad thai', { lang: 'en' })[0].content, /tsp, tbsp, pcs/);
});

test('parseRecipe: a valid answer becomes a safe draft', () => {
  const answer = 'Here you go:\n' + JSON.stringify({
    title: 'Lohikeitto', description: 'Kermainen lohikeitto.', category: 'Keitto', baseServings: 4, prepMinutes: 15, cookMinutes: 25,
    ingredients: [
      { quantity: 400, unit: 'g', name: 'lohi', note: 'paloiteltuna' },
      { quantity: '2', unit: 'dl', name: 'kerma' },
      { quantity: null, unit: '', name: 'suola' },
      { quantity: 'paljon', unit: 'g', name: 'tilli' },
      { name: '' }
    ],
    steps: ['Kuori perunat.', '', 'Keitä.', 42]
  });
  const r = parseRecipe(answer);
  assert.equal(r.title, 'Lohikeitto');
  assert.equal(r.category, 'Keitto');
  assert.equal(r.prepMinutes, 15);
  assert.deepEqual(r.ingredients.map((i) => [i.name, i.quantity, i.unit]), [['lohi', 400, 'g'], ['kerma', 2, 'dl'], ['suola', null, null], ['tilli', null, 'g']]);
  assert.equal(r.ingredients[2].scales, false, 'no amount: does not scale');
  assert.deepEqual(r.steps, ['Kuori perunat.', 'Keitä.']);
  assert.equal('links' in r, false);
});

test('parseRecipe: not a dish, broken or empty answers give null; silly numbers are dropped', () => {
  assert.equal(parseRecipe('{"error":"not a dish"}'), null);
  assert.equal(parseRecipe('no json'), null);
  assert.equal(parseRecipe('{"title":"X","ingredients":[]}'), null);
  const r = parseRecipe('{"ingredients":[{"name":"egg","quantity":2}],"baseServings":-3,"prepMinutes":"long"}', { fallbackTitle: 'Omelette', servings: 2 });
  assert.equal(r.title, 'Omelette');
  assert.equal(r.baseServings, 2);
  assert.equal(r.prepMinutes, null);
});

test('AI recipes default to 8 servings', () => {
  assert.match(buildRecipeMessages('Lohikeitto')[0].content, /for 8 servings/);
  assert.equal(parseRecipe('{"ingredients":[{"name":"lohi","quantity":1}]}', { fallbackTitle: 'L' }).baseServings, 8);
});
