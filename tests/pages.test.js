// Renders the real frontend in a simulated browser (jsdom) with a fake API,
// so the pages can be checked without a phone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8')
  .replace(/<script[^>]*><\/script>/, ''); // we import app.js ourselves

const sampleRecipe = {
  RecipeId: 7, Title: 'Salmon soup', Description: 'Lohikeitto', BaseServings: 4, PrepMinutes: 15, CookMinutes: 25,
  Category: 'Soup', Tags: 'fish', AddedBy: 'kir', IsHidden: false, HasPhoto: false,
  ingredients: [
    { Quantity: 400, Unit: 'g', Name: 'salmon', Note: null, Scales: true },
    { Quantity: null, Unit: null, Name: 'dill', Note: 'to taste', Scales: false }
  ],
  steps: ['Boil potatoes', 'Add salmon']
};

function setup({ responses }) {
  const dom = new JSDOM(html, { url: 'https://example.test/', pretendToBeVisual: true });
  const calls = [];
  const g = globalThis;
  g.window = dom.window;
  g.document = dom.window.document;
  g.location = dom.window.location;
  g.localStorage = dom.window.localStorage;
  g.Node = dom.window.Node;
  g.confirm = () => true;
  dom.window.scrollTo = () => {};
  g.fetch = async (url, opts = {}) => {
    const method = opts.method || 'GET';
    calls.push({ url, method, body: opts.body ? JSON.parse(opts.body) : undefined });
    const key = `${method} ${url}`;
    const [status, body] = responses[key] || [404, { error: 'not mocked: ' + key }];
    return { ok: status < 400, status, json: async () => body };
  };
  return { dom, calls };
}

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
let appLoaded = false;
async function go(dom, hash) {
  if (!appLoaded) {
    dom.window.location.hash = hash;
    await import('../src/js/app.js');
    appLoaded = true;
  } else {
    dom.window.location.hash = hash;
    dom.window.dispatchEvent(new dom.window.HashChangeEvent('hashchange'));
  }
  await tick();
}

test('frontend pages render and talk to the API correctly', async (t) => {
  const responses = {
    'GET /api/recipes': [200, { recipes: [{ RecipeId: 7, Title: 'Salmon soup', PrepMinutes: 15, CookMinutes: 25, Category: 'Soup' }] }],
    'GET /api/recipes/7': [200, { recipe: sampleRecipe }],
    'POST /api/recipes': [201, { recipeId: 8 }],
    'GET /api/recipes/8': [200, { recipe: { ...sampleRecipe, RecipeId: 8, Title: 'Pancakes' } }]
  };
  const { dom, calls } = setup({ responses });
  const $ = (s) => dom.window.document.querySelector(s);
  const $$ = (s) => [...dom.window.document.querySelectorAll(s)];

  await t.test('list shows recipes and caches them', async () => {
    await go(dom, '#/');
    assert.match($('.recipe-grid').textContent, /Salmon soup/);
    assert.match($('.recipe-grid').textContent, /40 min · Soup/);
    assert.ok(dom.window.localStorage.getItem('dc:recipes:list'));
  });

  await t.test('recipe view shows ingredients and steps', async () => {
    await go(dom, '#/recipes/7');
    const text = $('#app').textContent;
    assert.match(text, /400 g salmon/);
    assert.equal($('#servings').value, '4');
    assert.match(text, /dill, to taste/);
    assert.equal($$('.steps li').length, 2);
    assert.doesNotMatch($('.recipe').textContent, /false|null|undefined/, 'no stray false/null text');
  });

  await t.test('servings scaler rescales amounts and keeps non-scaling ones', async () => {
    await go(dom, '#/recipes/7');
    const amounts = () => $$('.ingredients .amount').map((a) => a.textContent);
    assert.deepEqual(amounts(), ['400 g'], 'dill has no amount');
    const plus = $('[aria-label="More servings"]');
    plus.click(); plus.click(); // 4 → 6
    assert.equal($('#servings').value, '6');
    assert.deepEqual(amounts(), ['600 g']);
    $('[aria-label="Fewer servings"]').click(); // 5
    assert.deepEqual(amounts(), ['500 g']);
    const input = $('#servings');
    input.value = '1,5';
    input.dispatchEvent(new dom.window.Event('change'));
    assert.equal(input.value, '1.5');
    assert.deepEqual(amounts(), ['150 g']);
    const reset = [...$$('.servings button')].find((b) => b.textContent === 'Reset');
    assert.equal(reset.hidden, false);
    reset.click();
    assert.deepEqual(amounts(), ['400 g']);
  });

  await t.test('cooking mode: tick off items, requests screen-on, hides edit buttons', async () => {
    let requested = 0;
    Object.defineProperty(dom.window.navigator, 'wakeLock', {
      configurable: true,
      value: { request: async () => { requested += 1; return { release: async () => {}, addEventListener() {} }; } }
    });
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
    await go(dom, '#/recipes/7');
    const cookBtn = [...$$('button')].find((b) => b.textContent === 'Cooking mode');
    cookBtn.click();
    await tick(5);
    assert.ok($('.recipe.cooking'));
    assert.equal(requested, 1);
    assert.doesNotMatch($('.recipe').textContent, /false|null|undefined/);
    assert.equal([...$$('a.btn')].some((a) => a.textContent === 'Edit'), false);
    const firstStep = $('.steps li');
    assert.equal(firstStep.getAttribute('role'), 'checkbox');
    firstStep.click();
    assert.equal(firstStep.getAttribute('aria-checked'), 'true');
    assert.ok(firstStep.classList.contains('done'));
    firstStep.click();
    assert.equal(firstStep.getAttribute('aria-checked'), 'false');
    // servings change keeps cooking mode
    $('[aria-label="More servings"]').click();
    assert.ok($('.recipe.cooking'));
    [...$$('button')].find((b) => b.textContent === 'Stop cooking').click();
    assert.equal($('.recipe.cooking'), null);
    assert.equal($('.steps li').getAttribute('role'), null, 'not tickable outside cooking mode');
  });

  await t.test('second visit renders instantly from the saved copy', async () => {
    let release;
    const gate = new Promise((r) => { release = r; });
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (...args) => { await gate; return realFetch(...args); };
    dom.window.location.hash = '#/recipes/7';
    dom.window.dispatchEvent(new dom.window.HashChangeEvent('hashchange'));
    await tick(5);
    assert.match($('#app').textContent, /Salmon soup/, 'shown before the API answers');
    assert.match($('#app').textContent, /Updating/);
    assert.equal($('#waking').hidden, true, 'no waking banner for background refresh');
    release();
    await tick();
    globalThis.fetch = realFetch;
  });

  await t.test('new recipe form submits parsed amounts', async () => {
    dom.window.localStorage.setItem('dc:pref:addedBy', JSON.stringify('kir'));
    await go(dom, '#/recipes/new');
    assert.equal($('#f-addedBy').value, 'kir', 'remembers who is adding');

    const type = (input, value) => {
      input.value = value;
      input.dispatchEvent(new dom.window.Event('input'));
    };
    type($('#f-title'), 'Pancakes');
    const rows = $$('.ingredient-row');
    type(rows[0].querySelector('.qty'), '1,5');
    type(rows[0].querySelector('.unit'), 'dl');
    type(rows[0].querySelector('.name'), 'flour');
    type(rows[1].querySelector('.name'), 'salt');
    type($('.step-row textarea'), 'Mix everything');

    $('form').dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
    await tick();

    const post = calls.find((c) => c.method === 'POST' && c.url === '/api/recipes');
    assert.ok(post, 'POST sent');
    assert.equal(post.body.title, 'Pancakes');
    assert.equal(post.body.baseServings, 4);
    assert.deepEqual(post.body.ingredients.map((i) => [i.quantity, i.unit, i.name]), [[1.5, 'dl', 'flour'], [null, '', 'salt']]);
    assert.equal(dom.window.location.hash, '#/recipes/8');
  });

  await t.test('ingredient autofill: suggestions from earlier recipes and their usual unit', async () => {
    responses['GET /api/ingredients'] = [200, { ingredients: [
      { Name: 'salmon', Unit: 'g', Uses: 3 }, { Name: 'cream', Unit: 'dl', Uses: 2 }, { Name: 'dill', Unit: null, Uses: 1 }
    ] }];
    await go(dom, '#/recipes/new');
    await tick();
    const options = $$('#ingredient-names option').map((o) => o.value);
    assert.deepEqual(options, ['salmon', 'cream', 'dill']);
    const row = $$('.ingredient-row')[0];
    const name = row.querySelector('.name');
    assert.equal(name.getAttribute('list'), 'ingredient-names');
    name.value = 'Cream';
    name.dispatchEvent(new dom.window.Event('input'));
    name.dispatchEvent(new dom.window.Event('change'));
    assert.equal(row.querySelector('.unit').value, 'dl', 'usual unit filled in (case-insensitive)');

    const row2 = $$('.ingredient-row')[1];
    row2.querySelector('.unit').value = 'tbsp';
    row2.querySelector('.unit').dispatchEvent(new dom.window.Event('input'));
    row2.querySelector('.name').value = 'salmon';
    row2.querySelector('.name').dispatchEvent(new dom.window.Event('input'));
    row2.querySelector('.name').dispatchEvent(new dom.window.Event('change'));
    assert.equal(row2.querySelector('.unit').value, 'tbsp', 'a unit you typed is never overwritten');
    assert.ok(dom.window.localStorage.getItem('dc:recipes:ingredients'), 'kept on the phone for next time');
  });

  await t.test('a bad amount is caught before sending', async () => {
    await go(dom, '#/recipes/new');
    const before = calls.length;
    const input = $$('.ingredient-row')[0];
    for (const [sel, v] of [['.qty', 'lots'], ['.name', 'sugar']]) {
      input.querySelector(sel).value = v;
      input.querySelector(sel).dispatchEvent(new dom.window.Event('input'));
    }
    $('form').dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
    await tick();
    assert.equal(calls.length, before, 'nothing sent');
    assert.match($('form .status.error').textContent, /lots/);
  });

  await t.test('photos: shown on recipe page and list, removable in the form', async () => {
    const withPhoto = { ...sampleRecipe, RecipeId: 9, Title: 'Photo stew', HasPhoto: true, PhotoUpdatedAt: '2026-12-18T20:00:00Z' };
    responses['GET /api/recipes/9'] = [200, { recipe: withPhoto }];
    responses['PUT /api/recipes/9'] = [200, { recipeId: 9 }];
    responses['DELETE /api/recipes/9/photo'] = [200, { ok: true }];
    responses['GET /api/recipes'] = [200, { recipes: [
      { RecipeId: 9, Title: 'Photo stew', HasPhoto: true, PhotoUpdatedAt: '2026-12-18T20:00:00Z' },
      { RecipeId: 7, Title: 'Salmon soup', HasPhoto: false }
    ] }];

    await go(dom, '#/');
    const cardImgs = $$('.recipe-card img.card-photo');
    assert.equal(cardImgs.length, 1);
    assert.match(cardImgs[0].getAttribute('src'), /^\/api\/photos\/9\?v=\d+$/);
    assert.equal(cardImgs[0].getAttribute('loading'), 'lazy');
    assert.equal($$('.card-photo-empty').length, 1);

    await go(dom, '#/recipes/9');
    const img = $('.recipe-photo');
    assert.ok(img);
    assert.equal(img.getAttribute('alt'), 'Photo stew', 'alt text is the recipe title');
    const ingredients = $('.recipe .ingredients');
    assert.ok(ingredients.compareDocumentPosition(img) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING, 'photo comes after the ingredients');
    const stepsHeading = [...$$('.recipe h3')].find((h) => h.textContent === 'Steps');
    assert.ok(img.compareDocumentPosition(stepsHeading) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING, 'photo comes before the steps');

    await go(dom, '#/recipes/9/edit');
    assert.ok($('.photo-preview'), 'current photo previewed');
    const removeBtn = $$('.photo-buttons button').find((b) => b.textContent === 'Remove photo');
    removeBtn.click();
    assert.ok($('.photo-placeholder'));
    $('form').dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
    await tick(40);
    assert.ok(calls.some((c) => c.method === 'PUT' && c.url === '/api/recipes/9'), 'recipe saved');
    assert.ok(calls.some((c) => c.method === 'DELETE' && c.url === '/api/recipes/9/photo'), 'photo removed');
    assert.equal(dom.window.location.hash, '#/recipes/9');
  });

  await t.test('delete moves a recipe to Recently deleted, where it can be restored', async () => {
    responses['POST /api/recipes/7/hide'] = [200, { ok: true }];
    responses['POST /api/recipes/7/unhide'] = [200, { ok: true }];
    responses['GET /api/deleted-recipes'] = [200, { recipes: [
      { RecipeId: 7, Title: 'Salmon soup', Category: 'Soup', AddedBy: 'kir', DeletedAt: '2026-12-18T21:00:00Z' }
    ] }];

    await go(dom, '#/recipes/7');
    const del = $$('.recipe button').find((b) => b.textContent === 'Delete');
    assert.ok(del, 'Delete button (was Hide)');
    del.click();
    await tick();
    assert.ok(calls.some((c) => c.method === 'POST' && c.url === '/api/recipes/7/hide'));
    assert.equal(dom.window.location.hash, '#/');
    assert.match($('.toast').textContent, /Recipe deleted/);

    await go(dom, '#/');
    assert.ok($$('a').some((a) => a.getAttribute('href') === '#/deleted'), 'link to Recently deleted');

    await go(dom, '#/deleted');
    assert.match($('.deleted-list').textContent, /Salmon soup/);
    assert.match($('.deleted-list').textContent, /deleted 18 Dec 2026/);
    $('.deleted-item button').click();
    await tick();
    assert.ok(calls.some((c) => c.method === 'POST' && c.url === '/api/recipes/7/unhide'));
    assert.match($('.deleted-list').textContent, /Nothing here/);
    assert.match($('.toast').textContent, /restored/);
  });

  await t.test('401 sends you to login and clears the saved recipes', async () => {
    responses['GET /api/recipes'] = [401, { error: 'Not logged in' }];
    dom.window.localStorage.removeItem('dc:recipes:list');
    await go(dom, '#/');
    await tick();
    assert.equal(dom.window.location.hash, '#/login');
    assert.equal(dom.window.localStorage.getItem('dc:recipe:7'), null);
    assert.ok($('#password'));
  });
});

test('api() sends a Blob as raw bytes with its type', async () => {
  const sent = [];
  globalThis.fetch = async (url, opts) => { sent.push(opts); return { ok: true, status: 200, json: async () => ({ ok: true }) }; };
  const { api } = await import('../src/js/api.js');
  const blob = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/webp' });
  await api('recipes/1/photo', { method: 'PUT', body: blob, quiet: true });
  assert.equal(sent[0].headers['Content-Type'], 'image/webp');
  assert.equal(sent[0].body, blob);
  await api('recipes', { method: 'POST', body: { a: 1 }, quiet: true });
  assert.equal(sent[1].headers['Content-Type'], 'application/json');
  assert.equal(sent[1].body, '{"a":1}');
});
