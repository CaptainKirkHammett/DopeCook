import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baseForms, guessLang, validateCatalogEdit, parseTranslations, resolveIngredient, linkNames, planSideFixes } from '../api/src/lib/catalog.js';

test('baseForms finds the dictionary form of common Finnish and English forms', () => {
  const has = (typed, base) => assert.ok(baseForms(typed).includes(base), `${typed} → ${base}: ${baseForms(typed)}`);
  has('kermaa', 'kerma');
  has('Voita', 'voi');
  has('maitoa', 'maito');
  has('suolaa', 'suola');
  has('kananmunia', 'kananmuna');
  has('perunoita', 'peruna');
  has('porkkanoita', 'porkkana');
  has('tomaatteja', 'tomaatti');
  has('vehnäjauhoja', 'vehnäjauho');
  has('herneitä', 'herne');
  has('sipulia', 'sipuli');
  has('öljyä', 'öljy');
  has('vettä', 'vesi');
  has('eggs', 'egg');
  has('tomatoes', 'tomato');
  has('blueberries', 'blueberry');
  assert.equal(baseForms('  Kerma ')[0], 'kerma', 'the typed form itself comes first');
  assert.deepEqual(baseForms('glass'), ['glass'], 'no false English plural');
  assert.deepEqual(baseForms(''), []);
});

test('guessLang', () => {
  assert.equal(guessLang('vehnäjauho', 'en'), 'fi', 'ä means Finnish');
  assert.equal(guessLang('kermaa', 'en'), 'fi', 'partitive ending');
  assert.equal(guessLang('cream', 'en'), 'en');
  assert.equal(guessLang('cream', 'fi'), 'en', 'clearly English even when the interface is Finnish');
  for (const w of ['chicken breast', 'smoked paprika', 'ground beef', 'coconut milk', 'heavy whipping cream', 'thyme', 'zucchini'])
    assert.equal(guessLang(w, 'fi'), 'en', w);
  for (const w of ['jauheliha', 'ruokakerma', 'kevätsipuli', 'porkkana', 'kurkku', 'kookosmaito', 'kanankoipi'])
    assert.equal(guessLang(w, 'en'), 'fi', w);
  assert.equal(guessLang('tofu', 'en'), 'en', "can't tell: the fallback decides");
  assert.equal(guessLang('tofu', 'fi'), 'fi');
});

test('validateCatalogEdit needs at least one name', () => {
  assert.deepEqual(validateCatalogEdit({ nameFi: ' kerma ', nameEn: '' }).value, { nameFi: 'kerma', nameEn: null });
  assert.ok(validateCatalogEdit({ nameFi: ' ', nameEn: null }).error);
});

test('parseTranslations only fills blanks for rows we asked about', () => {
  const rows = [{ IngredientId: 1, NameFi: 'kerma', NameEn: null }, { IngredientId: 2, NameFi: null, NameEn: 'egg' }];
  const answer = 'Here: [{"id":1,"fi":"KERMA!","en":"cream"},{"id":2,"fi":"kananmuna","en":"x"},{"id":99,"fi":"a","en":"b"}]';
  assert.deepEqual(parseTranslations(answer, rows), [{ id: 1, fi: null, en: 'cream' }, { id: 2, fi: 'kananmuna', en: null }]);
  assert.deepEqual(parseTranslations('no json', rows), []);
});

// A tiny fake of the database request object, to test linking logic without SQL Server.
function fakeDb(rows) {
  const inserted = [];
  const newRequest = () => {
    const inputs = {};
    const req = {
      input(name, _type, value) { inputs[name] = value; return req; },
      async query(text) {
        if (text.startsWith('SELECT TOP 1 IngredientId,')) {
          const forms = Object.keys(inputs).filter((k) => /^f\d+$/.test(k)).map((k) => inputs[k]);
          const hit = rows.find((r) => forms.includes(r.NameFi) || forms.includes(r.NameEn));
          return { recordset: hit ? [{ IngredientId: hit.IngredientId, Side: forms.includes(hit.NameFi) ? 'fi' : 'en' }] : [] };
        }
        if (text.startsWith('INSERT INTO dbo.Ingredients')) {
          const row = { IngredientId: 100 + inserted.length, NameFi: text.includes('(NameFi)') ? inputs.name : null, NameEn: text.includes('(NameEn)') ? inputs.name : null };
          inserted.push(row); rows.push(row);
          return { recordset: [{ IngredientId: row.IngredientId }] };
        }
        throw new Error(`unexpected query: ${text.slice(0, 40)}`);
      }
    };
    return req;
  };
  return { newRequest, inserted };
}

test('resolveIngredient links typed names to the catalog, in either language, or creates one', async () => {
  const { newRequest, inserted } = fakeDb([{ IngredientId: 1, NameFi: 'kerma', NameEn: 'cream' }]);
  assert.deepEqual(await resolveIngredient(newRequest, 'kermaa', 'fi'), { catalogId: 1, nameLang: 'fi' });
  assert.deepEqual(await resolveIngredient(newRequest, 'Cream', 'fi'), { catalogId: 1, nameLang: 'en' }, 'English name in Finnish mode');
  assert.deepEqual(await resolveIngredient(newRequest, 'saffron', 'en'), { catalogId: 100, nameLang: 'en' });
  assert.deepEqual(await resolveIngredient(newRequest, 'sahrami', 'fi'), { catalogId: 101, nameLang: 'fi' });
  assert.equal(inserted.length, 2);
  assert.deepEqual(await resolveIngredient(newRequest, 'saffron', 'fi'), { catalogId: 100, nameLang: 'en' }, 'found, not created twice');
  assert.deepEqual(await resolveIngredient(newRequest, '  ', 'fi'), { catalogId: null, nameLang: null });
});

test('linkNames gives unknown names the language of the rest of the recipe', async () => {
  const { newRequest, inserted } = fakeDb([
    { IngredientId: 1, NameFi: 'kerma', NameEn: 'cream' },
    { IngredientId: 2, NameFi: 'lohi', NameEn: 'salmon' },
    { IngredientId: 3, NameFi: 'tilli', NameEn: 'dill' }
  ]);
  // An English recipe saved while the interface was in Finnish: "tofu" can't be told apart by spelling.
  const out = await linkNames(newRequest, ['cream', 'salmon', 'dill', 'tofu', ''], 'fi');
  assert.deepEqual(out.map((o) => o.nameLang), ['en', 'en', 'en', 'en', null]);
  assert.equal(inserted[0].NameEn, 'tofu');
  const fiRecipe = await linkNames(newRequest, ['kermaa', 'lohta', 'nori'], 'en');
  assert.deepEqual(fiRecipe.map((o) => o.nameLang), ['fi', 'fi', 'fi']);
  assert.equal(inserted[1].NameFi, 'nori');
});

test('planSideFixes moves English names that were saved as Finnish', () => {
  const rows = [
    { RecipeId: 1, CatalogId: 1, Name: 'cream', NameFi: 'kerma', NameEn: 'cream' },
    { RecipeId: 1, CatalogId: 2, Name: 'salmon', NameFi: 'lohi', NameEn: 'salmon' },
    { RecipeId: 1, CatalogId: 50, Name: 'tofu', NameFi: 'tofu', NameEn: null },              // English recipe → move
    { RecipeId: 1, CatalogId: 51, Name: 'chicken breast', NameFi: 'chicken breast', NameEn: null }, // clear spelling
    { RecipeId: 2, CatalogId: 1, Name: 'kermaa', NameFi: 'kerma', NameEn: 'cream' },
    { RecipeId: 2, CatalogId: 52, Name: 'nori', NameFi: 'nori', NameEn: null },              // Finnish recipe → stays
    { RecipeId: 2, CatalogId: 53, Name: 'jauheliha', NameFi: null, NameEn: 'jauheliha' }     // clearly Finnish → move
  ];
  assert.deepEqual(planSideFixes(rows).sort((a, b) => a.id - b.id), [
    { id: 50, name: 'tofu', from: 'fi', to: 'en' },
    { id: 51, name: 'chicken breast', from: 'fi', to: 'en' },
    { id: 53, name: 'jauheliha', from: 'en', to: 'fi' }
  ]);
  assert.deepEqual(planSideFixes([]), []);
});
