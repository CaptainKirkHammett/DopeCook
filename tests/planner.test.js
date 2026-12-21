import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planTargets, buildPlanMessages, parsePlan, cleanIdea, cleanImage } from '../api/src/lib/planner.js';

test('planTargets: about 2/3 own recipes across the whole set, counting locked dishes', () => {
  assert.deepEqual(planTargets(6), { total: 6, fillOwn: 4, fillNew: 2 });
  assert.deepEqual(planTargets(5), { total: 5, fillOwn: 3, fillNew: 2 });
  // swap one dish of six: 5 locked (4 own + 1 new) → the free place should be new
  const locked = [{ recipeId: 1 }, { recipeId: 2 }, { recipeId: 3 }, { recipeId: 4 }, { title: 'Dal' }];
  assert.deepEqual(planTargets(6, locked), { total: 6, fillOwn: 0, fillNew: 1 });
  // swap an own dish: 3 own + 2 new locked → the free place should be own
  assert.deepEqual(planTargets(6, [{ recipeId: 1 }, { recipeId: 2 }, { recipeId: 3 }, { title: 'A' }, { title: 'B' }]), { total: 6, fillOwn: 1, fillNew: 0 });
  assert.equal(planTargets(99).total, 12);
  assert.equal(planTargets('x').total, 5);
});

test('prompt: counts, shared ingredients, honesty, locked and swapped-out dishes, wish', () => {
  const [sys, user] = buildPlanMessages({
    total: 6, fillOwn: 1, fillNew: 1, lang: 'fi', servings: 8, wish: 'arkiruokaa',
    recipes: [{ id: 7, title: 'Lohikeitto', ingredients: ['lohi', 'kerma', 'tilli'] }],
    locked: [{ recipeId: 3, title: 'Makaronilaatikko' }, { title: 'Dal', ingredients: ['linssi', 'kookosmaito'] }],
    avoid: ['Kaalilaatikko'], have: ['kerma']
  });
  assert.match(sys.content, /pick exactly 1 dishes from the family recipes/);
  assert.match(sys.content, /suggest exactly 1 new dishes/);
  assert.match(sys.content, /share ingredients with the other dishes/);
  assert.match(sys.content, /real, established dishes/);
  assert.match(sys.content, /never made-up/);
  assert.match(sys.content, /NEVER add an ingredient/);
  assert.match(sys.content, /no breakfasts/);
  assert.match(sys.content, /Write "title", descriptions and ingredients in Finnish/);
  assert.match(user.content, /family recipe 3: Makaronilaatikko/);
  assert.match(user.content, /new: Dal \(linssi, kookosmaito\)/);
  assert.match(user.content, /Just swapped out: Kaalilaatikko/);
  assert.match(user.content, /7 \| Lohikeitto \| lohi, kerma, tilli/);
  assert.match(user.content, /Our wish: "arkiruokaa"/);
  assert.match(user.content, /We have at home: kerma/);
});

test('parsePlan: real, unused own recipes; cleaned new dishes; no repeats; capped', () => {
  const answer = 'ok ' + JSON.stringify({ dishes: [
    { recipeId: 7, shares: ['tilli', 'kerma'] },
    { recipeId: 7 },                 // repeat
    { recipeId: 3 },                 // locked
    { recipeId: 9 },                 // just swapped out
    { recipeId: 999 },               // not a family recipe
    { title: 'Tillilihakastike', nativeName: 'Dillkött', description: 'Mietoa.', ingredients: ['naudanliha', 'tilli', 5], shares: ['tilli'] },
    { title: 'Kaalilaatikko' },      // swapped-out new dish
    { title: '' },
    { title: 'Extra', ingredients: [] }
  ] });
  const out = parsePlan(answer, { recipeIds: [3, 7, 9], lockedIds: [3], avoidIds: [9], avoidTitles: ['Kaalilaatikko'], free: 2 });
  assert.deepEqual(out, [
    { recipeId: 7, shares: ['tilli', 'kerma'] },
    { idea: { title: 'Tillilihakastike', nativeName: 'Dillkött', englishName: '', altNames: [], cuisine: '', description: 'Mietoa.', ingredients: ['naudanliha', 'tilli'] }, shares: ['tilli'] }
  ]);
  assert.deepEqual(parsePlan('nope', {}), []);
  assert.equal(cleanIdea({ title: ' ' }), null);
});

test('cleanIdea keeps a Wikipedia photo only from Wikimedia hosts', () => {
  const image = { url: 'https://upload.wikimedia.org/a.jpg', width: 800, height: 600, article: 'Chana masala', sourceUrl: 'https://commons.wikimedia.org/wiki/File:A.jpg' };
  assert.deepEqual(cleanIdea({ title: 'Chana masala', image }).image, image);
  assert.equal(cleanIdea({ title: 'X', image: { url: 'https://evil.example/a.jpg' } }).image, undefined);
  assert.equal(cleanImage({ url: 'https://thumb.wikimedia.org/b.jpg', sourceUrl: 'javascript:alert(1)', width: -1 }).sourceUrl, '');
  assert.equal(cleanImage(null), null);
});
