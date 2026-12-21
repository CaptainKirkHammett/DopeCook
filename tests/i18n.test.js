// Finnish is the default language. Runs in its own process, so nothing is preset to English here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8').replace(/<script[^>]*><\/script>/, '');
const dom = new JSDOM(html, { url: 'https://example.test/', pretendToBeVisual: true });
Object.assign(globalThis, {
  window: dom.window, document: dom.window.document, location: dom.window.location,
  localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage, Node: dom.window.Node
});
dom.window.scrollTo = () => {};

const recipe = {
  RecipeId: 5, Title: 'Lohikeitto', BaseServings: 4, PrepMinutes: 10, CookMinutes: 20, Category: 'Keitto', AddedBy: 'kir',
  IsHidden: false, Tried: true, HasPhoto: false, photos: [], steps: ['Keitä perunat.'],
  ingredients: [
    { Quantity: 1.5, Unit: 'dl', Name: 'kermaa', Note: null, Scales: true },
    { Quantity: 1, Unit: 'tsp', Name: 'suolaa', Note: null, Scales: true },
    { Quantity: 2, Unit: 'rkl', Name: 'voita', Note: null, Scales: true }
  ]
};
globalThis.fetch = async (url) => {
  const body = url === '/api/recipes' ? { recipes: [{ RecipeId: 5, Title: 'Lohikeitto', Category: 'Keitto', PrepMinutes: 10, CookMinutes: 20 }] }
    : url === '/api/recipes/5' ? { recipe }
      : url === '/api/session' ? { ok: true, role: 'editor', aiEnabled: false } : { ingredients: [] };
  return { ok: true, status: 200, json: async () => body };
};
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const $ = (s) => dom.window.document.querySelector(s);
const $$ = (s) => [...dom.window.document.querySelectorAll(s)];

test('every text exists in both Finnish and English', async () => {
  const { _strings } = await import('../src/js/i18n.js');
  const fi = Object.keys(_strings.fi).sort();
  const en = Object.keys(_strings.en).sort();
  assert.deepEqual(fi.filter((k) => !en.includes(k)), [], 'missing in English');
  assert.deepEqual(en.filter((k) => !fi.includes(k)), [], 'missing in Finnish');
});

test('units and numbers follow the language', async () => {
  const i18n = await import('../src/js/i18n.js');
  assert.equal(i18n.currentLang(), 'fi', 'Finnish by default');
  assert.equal(i18n.displayUnit('tsp'), 'tl');
  assert.equal(i18n.displayUnit('tbsp'), 'rkl');
  assert.equal(i18n.displayUnit('pcs'), 'kpl');
  assert.equal(i18n.displayUnit('dl'), 'dl');
  assert.equal(i18n.displayUnit('handful'), 'handful', 'unknown units unchanged');
  assert.equal(i18n.localNumber('1.5'), '1,5');
  assert.equal(i18n.localNumber('1 ½'), '1 ½');
  assert.ok(i18n.unitChoices().includes('rkl'));
  i18n.setLang('en');
  assert.equal(i18n.displayUnit('rkl'), 'tbsp');
  assert.equal(i18n.localNumber('1.5'), '1.5');
  assert.ok(i18n.unitChoices().includes('tbsp'));
  i18n.setLang('fi');
});

test('the site opens in Finnish and switches to English live', async () => {
  dom.window.location.hash = '#/';
  await import('../src/js/app.js');
  await tick();
  assert.equal(dom.window.document.documentElement.lang, 'fi');
  assert.equal($('.tagline').textContent, 'Reseptilabra');
  assert.ok($$('a').some((a) => a.textContent === '+ Lisää resepti'));
  assert.ok($$('a').some((a) => a.textContent === 'Mitä voisi kokata?'));
  assert.equal($('#lang-switch').textContent, 'EN');

  dom.window.location.hash = '#/recipes/5';
  dom.window.dispatchEvent(new dom.window.HashChangeEvent('hashchange'));
  await tick();
  const amounts = () => $$('.ingredients .amount').map((a) => a.textContent);
  assert.deepEqual(amounts(), ['1,5 dl', '1 tl', '2 rkl'], 'decimal comma and Finnish units');
  assert.ok($$('h3').some((h) => h.textContent === 'Raaka-aineet'));
  assert.match($('#app').textContent, /Lisännyt kir/);
  assert.doesNotMatch($('#app').textContent, /\bfalse\b|\bnull\b|\bundefined\b/);

  $('#lang-switch').click();
  await tick();
  assert.equal(dom.window.document.documentElement.lang, 'en');
  assert.deepEqual(amounts(), ['1.5 dl', '1 tsp', '2 tbsp'], 'same recipe, English units');
  assert.ok($$('h3').some((h) => h.textContent === 'Ingredients'));
  assert.equal($('#lang-switch').textContent, 'FI');
  assert.equal(JSON.parse(dom.window.localStorage.getItem('dc:pref:lang')), 'en', 'remembered on the phone');
  $('#lang-switch').click();
  await tick();
  assert.equal($('.tagline').textContent, 'Reseptilabra');
});

test('Finnish basics are not counted as missing', async () => {
  const { matchRecipes } = await import('../src/js/matching.js');
  const [m] = matchRecipes([{ Title: 'Munakas', IngredientNames: 'kananmunat | maito | suola | mustapippuri' }], ['kananmunat', 'maito']);
  assert.equal(m.total, 2);
  assert.deepEqual(m.missing, []);
});

test('Finnish units round like their English twins', async () => {
  const { formatAmount } = await import('../src/js/scaling.js');
  assert.equal(formatAmount(1.4, 'rkl'), '1 ½');
  assert.equal(formatAmount(1.33, 'kpl'), '1 ½');
  assert.equal(formatAmount(0.66, 'kuppi'), '¾');
  assert.equal(formatAmount(0.3, 'kynsi'), '½');
});

test('AI is told to answer in Finnish when the site is in Finnish', async () => {
  const { buildMessages } = await import('../api/src/lib/ai.js');
  const [fi] = buildMessages(['maito'], [], { lang: 'fi' });
  const [en] = buildMessages(['milk'], [], { lang: 'en' });
  assert.match(fi.content, /Finnish \(suomeksi\)/);
  assert.match(en.content, /in English/);
});

test('AI idea search link is always an English search by the authentic name', async () => {
  const { recipeSearchUrl } = await import('../src/js/pages/cook.js');
  assert.equal(recipeSearchUrl('Shakshuka'), 'https://www.google.com/search?hl=en&q=authentic%20Shakshuka%20recipe');
  assert.equal(recipeSearchUrl('Pad Kra Pao & rice'), 'https://www.google.com/search?hl=en&q=authentic%20Pad%20Kra%20Pao%20%26%20rice%20recipe');
});

test('photo credit names the Wikipedia article', async () => {
  const { t, setLang } = await import('../src/js/i18n.js');
  setLang('fi');
  assert.equal(t('cook.photoCredit', { article: 'Mapo tofu' }), 'Kuva: Wikipedia · Mapo tofu');
  assert.equal(t('cook.photoCredit', { article: '' }), 'Kuva: Wikimedia Commons');
});

test('bunch / nippu: offered in both languages and shown in the chosen one', async () => {
  const { setLang, displayUnit, unitChoices } = await import('../src/js/i18n.js');
  setLang('fi');
  assert.ok(unitChoices().includes('nippu'));
  assert.equal(displayUnit('bunch'), 'nippu');
  assert.equal(displayUnit('tbsp'), 'rkl', 'a unit saved in English is suggested in Finnish');
  setLang('en');
  assert.ok(unitChoices().includes('bunch'));
  assert.equal(displayUnit('nippu'), 'bunch');
  setLang('fi');
});
