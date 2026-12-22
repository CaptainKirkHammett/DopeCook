import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planTargets, buildPlanMessages, parsePlan, cleanIdea, cleanImage } from '../api/src/lib/planner.js';

test('planTargets: the set size minus locked dishes, within 2–12', () => {
  assert.deepEqual(planTargets(6), { total: 6, free: 6 });
  assert.deepEqual(planTargets(6, [{ recipeId: 1 }, { recipeId: 2 }]), { total: 6, free: 4 });
  assert.deepEqual(planTargets(99), { total: 12, free: 12 });
  assert.deepEqual(planTargets(1), { total: 2, free: 2 });
  assert.deepEqual(planTargets(undefined), { total: 5, free: 5 });
  assert.deepEqual(planTargets(2, [{ recipeId: 1 }, { recipeId: 2 }]), { total: 2, free: 0 });
});

test('prompt: own recipes only, shared ingredients, to try, locked and swapped-out, wish', () => {
  const [sys, user] = buildPlanMessages({
    total: 5, free: 3, servings: 6, wish: 'joulu', have: ['kerma'],
    recipes: [{ id: 7, title: 'Lohikeitto', ingredients: ['lohi', 'kerma'] }, { id: 9, title: 'Pad thai', ingredients: ['nuudeli'], toTry: true }],
    locked: [{ recipeId: 3, title: 'Lihapullat' }], avoid: ['Kalakeitto']
  });
  assert.match(sys.content, /pick exactly 3 dishes from the family recipes/);
  assert.match(sys.content, /never invent dishes/);
  assert.match(sys.content, /share ingredients/);
  assert.match(sys.content, /at most one of them/);
  assert.match(sys.content, /Just swapped out/);
  assert.match(sys.content, /wish/);
  assert.doesNotMatch(sys.content, /nativeName|new dishes/);
  assert.match(user.content, /Servings per dish: 6/);
  assert.match(user.content, /We have at home: kerma/);
  assert.match(user.content, /Our wish: "joulu"/);
  assert.match(user.content, /- recipe 3: Lihapullat/);
  assert.match(user.content, /Just swapped out: Kalakeitto/);
  assert.match(user.content, /7 \| Lohikeitto \| lohi, kerma/);
  assert.match(user.content, /9 \| Pad thai \(to try\) \| nuudeli/);
});

test('parsePlan: real, unused own recipes only; no repeats; capped', () => {
  const answer = '```json\n' + JSON.stringify({ dishes: [
    { recipeId: 7, shares: ['kerma'] },
    { recipeId: 3 },               // locked
    { recipeId: 8 },               // just swapped out
    { recipeId: 99 },              // not ours
    { recipeId: 7 },               // repeat
    { title: 'Shakshuka', ingredients: ['muna'] }, // new dishes are no longer used
    { recipeId: '10', shares: 'x' },
    { recipeId: 11 }
  ] }) + '\n```';
  const opts = { recipeIds: [3, 7, 8, 10, 11], lockedIds: [3], avoidIds: [8], free: 2 };
  assert.deepEqual(parsePlan(answer, opts), [{ recipeId: 7, shares: ['kerma'] }, { recipeId: 10, shares: [] }]);
  assert.deepEqual(parsePlan('no json', opts), []);
  assert.deepEqual(parsePlan(null, opts), []);
});

test('cleanIdea keeps a Wikipedia photo only from Wikimedia hosts', () => {
  const image = { url: 'https://upload.wikimedia.org/a.jpg', width: 800, height: 600, article: 'Chana masala', sourceUrl: 'https://commons.wikimedia.org/wiki/File:A.jpg' };
  assert.deepEqual(cleanIdea({ title: 'Chana masala', image }).image, image);
  assert.equal(cleanIdea({ title: 'X', image: { url: 'https://evil.example/a.jpg' } }).image, undefined);
  assert.equal(cleanImage({ url: 'https://thumb.wikimedia.org/b.jpg', sourceUrl: 'javascript:alert(1)', width: -1 }).sourceUrl, '');
  assert.equal(cleanImage(null), null);
});
