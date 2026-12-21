import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildShoppingList, shoppingLines, sectionOf } from '../src/js/shopping.js';

const ing = (name, quantity, unit, extra = {}) => ({ name, quantity, unit, ...extra });

test('adds up the same ingredient across dishes, scaled to the servings, in kitchen units', () => {
  const dishes = [
    { servings: 4, ingredients: [ing('kerma', 2, 'dl', { key: 1, names: ['kerma', 'cream'] }), ing('tilli', 1, 'nippu', { key: 2 }), ing('lohi', 400, 'g', { key: 3 })] },
    { servings: 8, ingredients: [ing('cream', 1, 'dl', { key: 1, names: ['kerma', 'cream'] }), ing('tilli', 0.5, 'bunch', { key: 2 }), ing('suola', 1, 'tl'), ing('kerma', 2, 'rkl', { key: 1 })] }
  ];
  const rows = buildShoppingList(dishes, { servings: 8, unitLabel: (u) => u });
  const byName = Object.fromEntries(rows.map((r) => [r.name, r.amount]));
  // kerma: 2 dl ×2 = 4 dl, + 1 dl, + 2 rkl (30 ml) → 530 ml → 5.3 dl
  assert.equal(byName.kerma, '5.3 dl');
  assert.equal(byName.tilli, '2 ½ nippu', '1 nippu ×2 + ½ bunch');
  assert.equal(byName.lohi, '800 g');
  assert.equal(byName.suola, undefined, 'salt is never on the list');
  assert.equal(rows.filter((r) => r.name === 'cream').length, 0, 'cream counted under kerma');
});

test('mass and volume in bigger units; mixed kinds side by side; unknown amounts kept', () => {
  const rows = buildShoppingList([
    { servings: 2, ingredients: [ing('peruna', 600, 'g'), ing('maito', 6, 'dl'), ing('valkosipuli', 3, 'kynsi'), ing('valkosipuli', 100, 'g'), ing('persilja', null, '')] },
    { servings: 2, ingredients: [ing('peruna', 0.6, 'kg'), ing('maito', 0.5, 'l')] }
  ], { servings: 2 });
  const byName = Object.fromEntries(rows.map((r) => [r.name, r.amount]));
  assert.equal(byName.peruna, '1.2 kg');
  assert.equal(byName.maito, '1.1 l');
  assert.equal(byName.valkosipuli, '100 g + 3 kynsi');
  assert.equal(byName.persilja, '', 'no amount: just the name');
});

test('leaves out what you have; sorted through the store; Keep lines', () => {
  const rows = buildShoppingList([{ servings: 4, ingredients: [
    ing('kanankoipi', 1, 'kg'), ing('tomaattimurska', 1, 'tölkki'), ing('sipuli', 2, 'kpl'), ing('kerma', 2, 'dl'), ing('juustokumina', 1, 'tl')
  ] }], { servings: 4, have: ['Kerma'] });
  assert.deepEqual(rows.map((r) => r.section), ['produce', 'meat', 'cans', 'spices']);
  assert.deepEqual(shoppingLines(rows), ['sipuli 2 kpl', 'kanankoipi 1 kg', 'tomaattimurska 1 tölkki', 'juustokumina 1 tl']);
});

test('sectionOf avoids word traps', () => {
  assert.equal(sectionOf('eggplant'), 'produce');
  assert.equal(sectionOf('kananmuna'), 'dairy');
  assert.equal(sectionOf('porkkana'), 'produce');
  assert.equal(sectionOf('paprikajauhe'), 'spices');
  assert.equal(sectionOf('naudanjauheliha'), 'meat');
  assert.equal(sectionOf('jotain outoa'), 'other');
});

test('an AI dish without amounts joins the same row as our own recipe (no doubles)', () => {
  const rows = buildShoppingList([
    { servings: 4, ingredients: [ing('kerma', 2, 'dl', { key: 5, names: ['kerma', 'cream'] }), ing('sipuli', 1, 'kpl', { key: 6, names: ['sipuli', 'onion'] })] },
    { servings: 1, ingredients: [ing('cream', null), ing('Sipulit', null), ing('garam masala', null)] }
  ], { servings: 4 });
  assert.deepEqual(rows.map((r) => [r.name, r.amount]), [['sipuli', '1 kpl'], ['kerma', '2 dl'], ['garam masala', '']]);
});

test('a name-only row first, then an amount: the row shows the amount and our name', () => {
  const rows = buildShoppingList([
    { servings: 1, ingredients: [ing('cream', null)] },
    { servings: 2, ingredients: [ing('kerma', 2, 'dl', { key: 5, names: ['kerma', 'cream'] })] }
  ], { servings: 2 });
  assert.deepEqual(rows.map((r) => [r.name, r.amount]), [['kerma', '2 dl']]);
});
