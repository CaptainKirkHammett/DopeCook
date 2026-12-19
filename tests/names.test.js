import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ingredientLabel, ingredientAliases, catalogName, catalogOtherName } from '../src/js/names.js';

test('ingredientLabel shows the catalog name only when typed in the other language', () => {
  const kermaa = { Name: 'kermaa', NameLang: 'fi', CatalogFi: 'kerma', CatalogEn: 'cream' };
  assert.equal(ingredientLabel(kermaa, 'fi'), 'kermaa', 'typed in this language: keep "kermaa"');
  assert.equal(ingredientLabel(kermaa, 'en'), 'cream');
  assert.equal(ingredientLabel({ n: 'tilli', l: 'fi', fi: 'tilli', en: null }, 'en'), 'tilli', 'no translation yet');
  assert.equal(ingredientLabel({ Name: 'old', NameLang: null }, 'en'), 'old', 'not linked');
  assert.deepEqual(ingredientAliases(kermaa), ['kermaa', 'kerma', 'cream']);
});

test('catalogName / catalogOtherName', () => {
  const row = { NameFi: 'kerma', NameEn: 'cream' };
  assert.equal(catalogName(row, 'en'), 'cream');
  assert.equal(catalogOtherName(row, 'en'), 'kerma');
  assert.equal(catalogName({ NameFi: 'sahrami', NameEn: null }, 'en'), 'sahrami');
  assert.equal(catalogOtherName({ NameFi: 'sahrami', NameEn: null }, 'en'), '');
  assert.equal(catalogName({ Name: 'saffron' }, 'fi'), 'saffron', 'old cached shape');
});
