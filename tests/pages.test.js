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
  g.sessionStorage = dom.window.sessionStorage;
  // These tests read English text; Finnish (the default) is covered in i18n.test.js.
  dom.window.localStorage.setItem('dc:pref:lang', JSON.stringify('en'));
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
    assert.ok(calls.some((c) => c.url === '/api/session'), 'session checked on load');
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
    assert.equal(post.body.baseServings, 8, "new recipes default to 8 servings");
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

  await t.test('search box and category chips filter the list instantly', async () => {
    responses['GET /api/recipes'] = [200, { recipes: [
      { RecipeId: 1, Title: 'Salmon soup', Category: 'Soup', IngredientNames: 'salmon | cream' },
      { RecipeId: 2, Title: 'Pancakes', Category: 'Breakfast', IngredientNames: 'milk | flour | egg' },
      { RecipeId: 3, Title: 'Pea soup', Category: 'Soup', IngredientNames: 'peas' }
    ] }];
    await go(dom, '#/');
    const titles = () => $$('.recipe-card h3').map((h) => h.textContent);
    assert.deepEqual(titles(), ['Salmon soup', 'Pancakes', 'Pea soup']);
    assert.deepEqual($$('button.chip').map((b) => b.textContent), ['All', 'Soup', 'Breakfast']);
    assert.equal($('.chips-top').firstElementChild.getAttribute('href'), '#/recipes/new', '+ Add recipe on the row above the categories');

    const search = $('#recipe-search');
    search.focus();
    search.value = 'flour';
    search.dispatchEvent(new dom.window.Event('input'));
    assert.deepEqual(titles(), ['Pancakes'], 'ingredient search');
    assert.equal(dom.window.document.activeElement, search, 'typing keeps focus');
    assert.match($('.result-count').textContent, /1 of 3/);

    search.value = '';
    search.dispatchEvent(new dom.window.Event('input'));
    $$('.chip').find((b) => b.textContent === 'Soup').click();
    assert.deepEqual(titles(), ['Salmon soup', 'Pea soup']);
    assert.equal($$('.chip').find((b) => b.textContent === 'Soup').getAttribute('aria-pressed'), 'true');

    search.value = 'zzz';
    search.dispatchEvent(new dom.window.Event('input'));
    assert.match($('#app').textContent, /Nothing found/);
    $('.link-button').click();
    assert.deepEqual(titles(), ['Salmon soup', 'Pancakes', 'Pea soup'], 'clear the search resets both');

    // the search survives going to a recipe and back
    search.value = 'pea';
    search.dispatchEvent(new dom.window.Event('input'));
    await go(dom, '#/recipes/7');
    await go(dom, '#/');
    assert.equal($('#recipe-search').value, 'pea');
    assert.deepEqual(titles(), ['Pea soup']);
    $('#recipe-search').value = '';
    $('#recipe-search').dispatchEvent(new dom.window.Event('input'));
  });

  await t.test('what can we cook: matching on the phone, then optional AI ideas', async () => {
    const { setAiEnabled, setRole } = await import('../src/js/session.js');
    setRole('editor');
    responses['GET /api/recipes'] = [200, { recipes: [
      { RecipeId: 1, Title: 'Omelette', IngredientNames: 'eggs | milk | butter | salt' },
      { RecipeId: 2, Title: 'Pancakes', IngredientNames: 'eggs | milk | flour | butter' },
      { RecipeId: 3, Title: 'Salmon soup', IngredientNames: 'salmon | cream' }
    ] }];
    setAiEnabled(false);
    dom.window.localStorage.removeItem('dc:pref:pantry');
    await go(dom, '#/');
    assert.ok($$('a').some((a) => a.getAttribute('href') === '#/cook'), 'link from the list');

    await go(dom, '#/cook');
    await tick();
    assert.match($('.match-results').textContent, /Add what you have/);
    assert.equal($('.ai-section'), null, 'no AI button when AI is not set up');

    const { suggestionNames } = await import('../src/js/pages/cook.js');
    assert.deepEqual(
      suggestionNames([{ Name: 'Butter' }, { Name: 'milk' }], [{ IngredientNames: 'butter | Crème | eggs' }, { IngredientNames: 'creme | milk' }]),
      ['Butter', 'milk', 'Crème', 'eggs'], 'server names first, no case/accent duplicates');

    // autofill: names from the recipe list right away, server list when it arrives
    assert.equal($('#have-input').getAttribute('list'), 'have-suggestions');
    const opts = () => $$('#have-suggestions option').map((o) => o.value);
    assert.ok(opts().includes('flour') && opts().includes('salmon'), 'suggestions from recipes');

    const input = $('#have-input');
    input.value = 'Eggs, milk';
    input.dispatchEvent(new dom.window.Event('input')); // comma adds them
    assert.deepEqual($$('.have-chip span').map((s) => s.textContent), ['Eggs', 'milk']);
    assert.equal(opts().includes('eggs'), false, 'already-added ingredients are not suggested');
    assert.equal(opts().includes('milk'), false);
    // picking a suggestion adds it immediately
    input.value = 'butter';
    input.dispatchEvent(new dom.window.InputEvent('input', { inputType: 'insertReplacementText' }));
    assert.equal(input.value, '');
    const cards = $$('.match-card');
    assert.deepEqual(cards.map((c) => c.querySelector('h3').textContent), ['Omelette', 'Pancakes']);
    assert.equal(cards[0].querySelector('.match-count').textContent, '3/3', 'salt is a basic');
    assert.match(cards[0].textContent, /You have everything/);
    assert.match(cards[1].textContent, /Missing: flour/);
    assert.equal(cards[0].querySelector('a').getAttribute('href'), '#/recipes/1');
    // compact rows: name + count; tapping opens the details
    const details = cards[1].querySelector('.match-details');
    const toggleBtn = cards[1].querySelector('.match-toggle');
    assert.equal(details.hidden, true, 'details folded by default');
    assert.ok(toggleBtn.querySelector('.match-bar'), 'the bar shows on folded cards');
    assert.equal(details.querySelector('.match-bar'), null);
    assert.equal(toggleBtn.getAttribute('aria-expanded'), 'false');
    assert.match(toggleBtn.textContent, /Pancakes/);
    toggleBtn.click();
    assert.equal(details.hidden, false);
    assert.equal(toggleBtn.getAttribute('aria-expanded'), 'true');
    assert.match(details.textContent, /Missing: flour/);
    assert.match(details.querySelector('.match-open').textContent, /Open recipe/);
    assert.deepEqual(JSON.parse(dom.window.localStorage.getItem('dc:pref:pantry')), ['Eggs', 'milk', 'butter'], 'remembered');
    const basics = $('.cook-options input[type="checkbox"]');
    basics.click(); basics.click(); // redraws the match list twice
    const pancakes = $$('.match-card').find((card) => /Pancakes/.test(card.textContent));
    assert.notEqual(pancakes, cards[1], 'list was redrawn');
    assert.equal(pancakes.querySelector('.match-details').hidden, false, 'an opened card stays open when the list redraws');
    const bin = $('.have-chips .have-clear button');
    assert.ok(bin && bin.querySelector('svg'), 'clear-all is a bin icon after the last ingredient');
    assert.equal(bin.getAttribute('aria-label'), 'Clear all');
    assert.equal($('.have-chips').lastElementChild.className, 'have-clear');

    // shopping list: tick recipes, copy their missing ingredients one per line
    let copied = null;
    Object.defineProperty(dom.window.navigator, 'clipboard', {
      configurable: true, value: { writeText: async (t) => { copied = t; } }
    });
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
    assert.equal($('.copy-bar').hidden, true, 'hidden until a recipe is ticked');
    assert.equal($$('.match-card')[0].querySelector('.pick'), null, 'nothing to buy for a complete recipe');
    const pancakesBox = $$('.match-card')[1].querySelector('.pick input');
    pancakesBox.checked = true;
    pancakesBox.dispatchEvent(new dom.window.Event('change'));
    assert.equal($('.copy-bar').hidden, false);
    assert.match($('.copy-list').textContent, /Copy 1 missing ingredient \(1 recipe\)/);
    let selectionCopied = null;
    dom.window.document.execCommand = (cmd) => {
      if (cmd !== 'copy') return false;
      const sel = dom.window.getSelection();
      const ul = sel.rangeCount && sel.getRangeAt(0).commonAncestorContainer;
      selectionCopied = ul && ul.nodeName === 'UL' ? [...ul.children].map((li) => `${li.nodeName}:${li.textContent}`) : null;
      return true;
    };
    $('.copy-list').click();
    await tick();
    assert.deepEqual(selectionCopied, ['LI:flour'], 'copied as a selected <ul><li> list, like copying from a web page');
    assert.equal($('.copy-source'), null, 'the off-screen list is removed again');
    assert.match($('.toast').textContent, /long-press → Paste/);
    // the tick survives adding more ingredients
    input.value = 'eggs, milk,';
    input.dispatchEvent(new dom.window.Event('input'));
    assert.ok($$('.match-card')[1].classList.contains('picked'));

    $('#ignore-basics').checked = false;
    $('#ignore-basics').dispatchEvent(new dom.window.Event('change'));
    assert.equal($$('.match-card')[0].querySelector('.match-count').textContent, '3/4');

    $('[aria-label="Remove milk"]').click();
    assert.deepEqual($$('.have-chip span').map((s) => s.textContent), ['Eggs', 'butter']);

    // with AI configured
    setAiEnabled(true);
    responses['POST /api/suggest'] = [200, {
      familyMatches: [{ recipeId: 1, title: 'Omelette', reason: 'Quick with eggs' }],
      newIdeas: [{ title: 'Egg fried rice', nativeName: 'Dan Chao Fan', ingredients: ['eggs', 'rice', 'soy sauce'], description: 'Smoky wok-fried rice with egg.',
        image: { url: 'https://upload.wikimedia.org/x/640px-Rice.jpg', width: 640, height: 480, sourceUrl: 'https://commons.wikimedia.org/wiki/File:Rice.jpg' } }],
      remainingToday: 29
    }];
    await go(dom, '#/cook');
    await tick();
    const ask = $('.ai-section button');
    assert.match(ask.textContent, /Ask AI/);
    const wish = $('#ai-theme');
    assert.ok(wish && $('label[for="ai-theme"]'), 'optional wish field with a label');
    wish.value = ' Christmas ';
    ask.click();
    await tick(30);
    const sent = calls.filter((c) => c.url === '/api/suggest').pop();
    assert.deepEqual(sent.body.have, ['Eggs', 'butter']);
    assert.equal(sent.body.theme, 'Christmas', 'the wish goes with the question');
    assert.equal(JSON.parse(dom.window.localStorage.getItem('dc:pref:aiTheme')), 'Christmas', 'remembered');
    assert.equal($('#own-recipes').hidden, true, 'saved recipes fold away when AI is asked');
    const toggle = $('.own-toggle');
    assert.equal(toggle.hidden, false);
    assert.equal(toggle.textContent, 'Show saved recipes');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    toggle.click();
    assert.equal($('#own-recipes').hidden, false);
    assert.equal(toggle.textContent, 'Hide saved recipes');
    toggle.click();
    assert.equal($('#own-recipes').hidden, true);
    assert.ok(Array.isArray(sent.body.recipes) && sent.body.recipes.every((r) => r.id && r.title && Array.isArray(r.ingredients)),
      'the phone sends its recipe list so a sleeping database does not block Ask AI');
    assert.match($('.ai-results').textContent, /Quick with eggs/);
    assert.match($('.ai-results').textContent, /Egg fried rice/);
    assert.match($('.ai-results').textContent, /29 AI uses left today on this device/);
    assert.equal($('.idea-name').textContent, 'Dan Chao Fan');
    assert.match($('.idea-description').textContent, /Smoky wok-fried rice/);
    const search = $('.idea-search');
    assert.equal(search.getAttribute('href'), 'https://www.google.com/search?hl=en&q=authentic%20Dan%20Chao%20Fan%20recipe');
    assert.match(search.getAttribute('aria-label'), /Search Google for English recipes: Dan Chao Fan/);
    assert.ok(search.querySelector('svg'), 'icon, not a long text link');
    const photo = $('.idea-photo');
    assert.equal(photo.getAttribute('src'), 'https://upload.wikimedia.org/x/640px-Rice.jpg');
    assert.equal(photo.getAttribute('alt'), 'Dan Chao Fan');
    assert.equal(photo.getAttribute('referrerpolicy'), 'no-referrer');
    assert.match($('.idea-figure figcaption a').textContent, /Wikimedia Commons/);

    // "Load 20 more": appends new cards, tells the server what was already shown
    const more = [...$$('.ai-more button')].find((b) => /Load 20 more/.test(b.textContent));
    assert.ok(more, 'load-more button at the end');
    const firstCard = $('.idea');
    const batch = Array.from({ length: 20 }, (_, i) => ({ title: `Dish ${i}`, nativeName: `Dish ${i}`, ingredients: ['x'], description: 'd' }));
    responses['POST /api/suggest'] = [200, { familyMatches: [], newIdeas: batch, remainingToday: 27 }];
    more.click();
    await tick(30);
    const moreSent = calls.filter((c) => c.url === '/api/suggest').pop();
    assert.equal(moreSent.body.more, true);
    assert.deepEqual(moreSent.body.exclude, ['Dan Chao Fan']);
    assert.deepEqual(moreSent.body.have, ['Eggs', 'butter'], 'same question as the first time');
    assert.equal(moreSent.body.theme, 'Christmas', 'load more keeps the wish');
    assert.equal($$('.idea').length, 21);
    assert.equal($('.idea'), firstCard, 'earlier cards are kept, not redrawn');
    assert.match($('.ai-results').textContent, /27 AI uses left today on this device/);
    // keep loading until 100
    for (let round = 0; round < 5; round++) {
      const b = $('.ai-more button');
      if (!b) break;
      responses['POST /api/suggest'] = [200, { familyMatches: [], newIdeas: batch.map((d, i) => ({ ...d, nativeName: `R${round}-${i}`, title: `R${round}-${i}` })), remainingToday: 20 }];
      b.click();
      await tick(30);
    }
    assert.equal($$('.idea').length, 100, 'stops at 100');
    assert.equal($('.ai-more button'), null);
    assert.match($('.ai-more').textContent, /That's 100 ideas/);

    // save an idea as a new recipe draft
    [...$$('.idea button')].find((b) => /Save recipe/.test(b.textContent)).click();
    await tick();
    assert.equal(dom.window.location.hash, '#/recipes/new');
    assert.equal($('#f-title').value, 'Egg fried rice');
    assert.deepEqual($$('.ingredient-row .name').map((i) => i.value), ['eggs', 'rice', 'soy sauce']);
    assert.match($('#f-description').value, /^Smoky wok-fried rice with egg\./, 'the dish description goes into the description');
    assert.equal($$('input[name="tried"]').find((r) => r.value === 'no').checked, true, 'saved ideas start as "to try"');
    await go(dom, '#/recipes/new');
    assert.equal($('#f-title').value, '', 'the draft is used only once');

    // AI errors don't break the page
    responses['POST /api/suggest'] = [429, { error: 'The free AI limit is used up for now. Try again later.' }];
    await go(dom, '#/cook');
    await tick();
    $('.ai-section button').click();
    await tick(30);
    assert.match($('.ai-results').textContent, /limit is used up/);
    assert.ok($$('.match-card').length > 0, 'matches still shown');
    setAiEnabled(false);
  });

  await t.test('cooked / to try: badge, filter chip, one-tap "we cooked it", form choice', async () => {
    const { setRole } = await import('../src/js/session.js');
    setRole('editor');
    responses['GET /api/recipes'] = [200, { recipes: [
      { RecipeId: 7, Title: 'Salmon soup', Category: 'Soup', Tried: true },
      { RecipeId: 11, Title: 'Kimchi stew', Category: 'Soup', Tried: false }
    ] }];
    responses['GET /api/recipes/11'] = [200, { recipe: { ...sampleRecipe, RecipeId: 11, Title: 'Kimchi stew', Tried: false } }];
    responses['POST /api/recipes/11/tried'] = [200, { ok: true, tried: true }];
    responses['PUT /api/recipes/11'] = [200, { recipeId: 11 }];

    await go(dom, '#/');
    const cards = $$('.recipe-card');
    assert.equal(cards[0].querySelector('.to-try-badge'), null);
    assert.match(cards[1].querySelector('.to-try-badge').textContent, /To try/);
    const chip = $$('.chip').find((b) => /To try/.test(b.textContent));
    chip.click();
    assert.deepEqual($$('.recipe-card h3').map((h) => h.textContent), ['Kimchi stew']);
    $$('.chip').find((b) => /To try/.test(b.textContent)).click();

    await go(dom, '#/recipes/11');
    assert.match($('.to-try-line').textContent, /not cooked yet/);
    $('.mark-cooked').click();
    await tick();
    const sent = calls.filter((c) => c.url === '/api/recipes/11/tried').pop();
    assert.deepEqual(sent.body, { tried: true });
    assert.equal($('.to-try-line'), null, 'badge gone after marking as cooked');

    responses['GET /api/recipes/11'] = [200, { recipe: { ...sampleRecipe, RecipeId: 11, Title: 'Kimchi stew', Tried: false } }];
    await go(dom, '#/recipes/11/edit');
    await tick();
    const radios = $$('input[name="tried"]');
    assert.equal(radios.find((r) => r.value === 'no').checked, true);
    radios.find((r) => r.value === 'yes').checked = true;
    radios.find((r) => r.value === 'yes').dispatchEvent(new dom.window.Event('change'));
    $('form').dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
    await tick(30);
    assert.equal(calls.filter((c) => c.method === 'PUT' && c.url === '/api/recipes/11').pop().body.tried, true);

    // viewers see the badge but not the button
    setRole('viewer');
    await go(dom, '#/recipes/11');
    assert.ok($('.to-try-badge'));
    assert.equal($('.mark-cooked'), null);
    setRole('editor');
  });

  await t.test('no stray false/null text on any page', async () => {
    for (const hash of ['#/', '#/recipes/new', '#/recipes/7', '#/recipes/7/edit', '#/deleted', '#/cook', '#/ingredients']) {
      await go(dom, hash);
      await tick();
      assert.doesNotMatch($('#app').textContent, /\bfalse\b|\bnull\b|\bundefined\b/, hash);
    }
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

  await t.test('photos: cover on list, gallery + viewer on recipe page, cover/remove in the form', async () => {
    const withPhotos = {
      ...sampleRecipe, RecipeId: 9, Title: 'Photo stew', HasPhoto: true, PhotoUpdatedAt: '2026-12-18T20:00:00Z',
      photos: [
        { PhotoId: 21, IsCover: true, UploadedAt: '2026-12-18T20:00:00Z' },
        { PhotoId: 22, IsCover: false, UploadedAt: '2026-12-18T20:01:00Z' },
        { PhotoId: 23, IsCover: false, UploadedAt: '2026-12-18T20:02:00Z' }
      ]
    };
    responses['GET /api/recipes/9'] = [200, { recipe: withPhotos }];
    responses['PUT /api/recipes/9'] = [200, { recipeId: 9 }];
    responses['DELETE /api/recipe-photos/21'] = [200, { ok: true }];
    responses['POST /api/recipe-photos/23/cover'] = [200, { ok: true }];
    responses['GET /api/recipes'] = [200, { recipes: [
      { RecipeId: 9, Title: 'Photo stew', HasPhoto: true, PhotoUpdatedAt: '2026-12-18T20:00:00Z' },
      { RecipeId: 7, Title: 'Salmon soup', HasPhoto: false }
    ] }];

    await go(dom, '#/');
    const cardImgs = $$('.recipe-card img.card-photo');
    assert.equal(cardImgs.length, 1, 'cover on the card');
    assert.match(cardImgs[0].getAttribute('src'), /^\/api\/photos\/9\?v=\d+$/);
    assert.equal($$('.card-photo-empty').length, 1);

    await go(dom, '#/recipes/9');
    const imgs = $$('.gallery-photo');
    assert.deepEqual(imgs.map((i) => i.getAttribute('src')),
      ['/api/recipe-photos/21', '/api/recipe-photos/22', '/api/recipe-photos/23'], 'cover first');
    assert.equal(imgs[0].getAttribute('alt'), 'Photo stew, photo 1');
    const ingredients = $('.recipe .ingredients');
    assert.ok(ingredients.compareDocumentPosition($('.gallery')) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING, 'gallery after ingredients');

    // full-screen viewer
    $$('.gallery .photo-button')[1].click();
    assert.ok($('.lightbox'));
    assert.equal($('.lightbox-img').getAttribute('src'), '/api/recipe-photos/22');
    $('[aria-label="Next photo"]').click();
    assert.equal($('.lightbox-img').getAttribute('src'), '/api/recipe-photos/23');
    assert.equal($('.lightbox-counter').textContent, '3 / 3');
    dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape' }));
    assert.equal($('.lightbox'), null, 'Escape closes');

    // edit: make photo 23 the cover, remove photo 21 (the old cover)
    await go(dom, '#/recipes/9/edit');
    assert.equal($$('.photo-tile').length, 3);
    assert.doesNotMatch($('.photo-field').textContent, /false|null|undefined/, 'no stray false text');
    assert.ok($$('.photo-tile')[0].classList.contains('is-cover'));
    assert.match($('.photo-buttons').textContent, /3 \/ 10/);
    $('[aria-label="Make photo 3 the cover"]').click();
    assert.ok($$('.photo-tile')[2].classList.contains('is-cover'));
    $('[aria-label="Remove photo 1"]').click();
    assert.equal($$('.photo-tile').length, 2);
    assert.ok($$('.photo-tile')[1].classList.contains('is-cover'), 'chosen cover kept');

    $('form').dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
    await tick(40);
    const order = calls.slice(-4).map((c) => `${c.method} ${c.url}`);
    assert.ok(order.includes('PUT /api/recipes/9'), 'recipe saved');
    assert.ok(order.includes('DELETE /api/recipe-photos/21'), 'photo removed');
    assert.ok(order.includes('POST /api/recipe-photos/23/cover'), 'cover set');
    assert.ok(order.indexOf('DELETE /api/recipe-photos/21') < order.indexOf('POST /api/recipe-photos/23/cover'), 'cover set last');
    assert.equal(dom.window.location.hash, '#/recipes/9');
  });

  await t.test('removing the cover makes the next photo the cover, explicitly', async () => {
    responses['DELETE /api/recipe-photos/21'] = [200, { ok: true }];
    responses['POST /api/recipe-photos/22/cover'] = [200, { ok: true }];
    await go(dom, '#/recipes/9/edit');
    $('[aria-label="Remove photo 1"]').click();
    assert.ok($$('.photo-tile')[0].classList.contains('is-cover'));
    $('form').dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
    await tick(40);
    assert.ok(calls.some((c) => c.method === 'POST' && c.url === '/api/recipe-photos/22/cover'));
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

  await t.test('viewer (read-only) mode hides every way to change things', async () => {
    const { setRole } = await import('../src/js/session.js');
    responses['GET /api/recipes'] = [200, { recipes: [{ RecipeId: 7, Title: 'Salmon soup', HasPhoto: false }] }];
    responses['GET /api/recipes/7'] = [200, { recipe: sampleRecipe }];
    setRole('viewer');
    await go(dom, '#/');
    assert.equal($('#view-only').hidden, false, 'View only badge');
    assert.equal($$('a').some((a) => a.textContent === '+ Add recipe'), false);
    assert.equal($$('a').some((a) => a.getAttribute('href') === '#/deleted'), false);

    await go(dom, '#/recipes/7');
    assert.match($('#app').textContent, /Salmon soup/);
    assert.ok($('#servings'), 'scaling still works');
    assert.equal($$('#app a, #app button').some((b) => ['Edit', 'Delete'].includes(b.textContent)), false);

    await go(dom, '#/recipes/7/edit');
    await tick();
    assert.equal(dom.window.location.hash, '#/recipes/7', 'edit page redirects to the recipe');
    await go(dom, '#/recipes/new');
    await tick();
    assert.equal(dom.window.location.hash, '#/');

    setRole('editor');
    await go(dom, '#/');
    assert.equal($('#view-only').hidden, true);
    assert.ok($$('a').some((a) => a.textContent === '+ Add recipe'));
  });

  await t.test('ingredient suggestions are preloaded when the site opens', async () => {
    const { preloadIngredients } = await import('../src/js/cache.js');
    const { api } = await import('../src/js/api.js');
    responses['GET /api/ingredients'] = [200, { ingredients: [{ Name: 'saffron', Unit: 'pinch', Uses: 1 }] }];
    dom.window.localStorage.removeItem('dc:recipes:ingredients');
    await preloadIngredients(api);
    assert.deepEqual(JSON.parse(dom.window.localStorage.getItem('dc:recipes:ingredients')).map((i) => i.Name), ['saffron']);
    responses['GET /api/ingredients'] = [401, { error: 'Not logged in' }];
    const before = dom.window.location.hash;
    assert.equal(await preloadIngredients(api), null, 'fails quietly when logged out');
    assert.equal(dom.window.location.hash, before, 'no redirect from a background preload');
  });

  await t.test('ingredients page: catalog names, save, merge on conflict, link and AI', async () => {
    responses['GET /api/catalog'] = [200, { notLinked: 3, fixable: 2, ingredients: [
      { IngredientId: 1, NameFi: 'kerma', NameEn: 'cream', Uses: 2 },
      { IngredientId: 2, NameFi: 'sahrami', NameEn: null, Uses: 1 },
      { IngredientId: 3, NameFi: null, NameEn: 'saffron', Uses: 0 }
    ] }];
    await go(dom, '#/');
    assert.ok($$('a').some((a) => a.getAttribute('href') === '#/ingredients'), 'footer link for editors');
    await go(dom, '#/ingredients');
    assert.equal($$('.catalog-row').length, 3);
    assert.equal($$('.catalog-row.needs').length, 2);
    assert.match($('.catalog-tools').textContent, /Link existing recipes \(3 ingredients\)/);
    assert.match($('.catalog-tools').textContent, /Fix language guesses \(2\)/);
    assert.doesNotMatch($('#app').textContent, /\bfalse\b|\bnull\b|\bundefined\b/);

    // "Needs translation" filter
    $$('.chips button.chip')[1].click();
    assert.equal($$('.catalog-row').length, 2);
    $$('.chips button.chip')[0].click();

    // Typing an English name that another entry already has → 409 → toast offers Merge
    const row = $$('.catalog-row')[1];
    const en = row.querySelector('input[lang="en"]');
    en.value = 'saffron';
    en.dispatchEvent(new dom.window.Event('input'));
    const save = [...row.querySelectorAll('button')].find((b) => b.textContent === 'Save');
    assert.equal(save.disabled, false);
    responses['PUT /api/catalog/2'] = [409, { error: 'That name is already in the catalog', conflictId: 3, conflict: { IngredientId: 3, NameFi: null, NameEn: 'saffron' } }];
    save.click();
    await tick();
    assert.deepEqual(calls.at(-1).body, { nameFi: 'sahrami', nameEn: 'saffron' });
    assert.match($('.toast').textContent, /already used by saffron/);
    responses['POST /api/catalog/2/merge'] = [200, { ok: true }];
    [...$('.toast').querySelectorAll('button')].find((b) => b.textContent === 'Merge').click();
    await tick();
    assert.ok(calls.some((c) => c.url === '/api/catalog/2/merge' && c.body.intoId === 3));

    // Link existing recipes
    responses['POST /api/catalog/link-all'] = [200, { linked: 3 }];
    [...$('.catalog-tools').querySelectorAll('button')].find((b) => /Link existing/.test(b.textContent)).click();
    await tick();
    assert.deepEqual(calls.find((c) => c.url === '/api/catalog/link-all').body, { lang: 'en' });
    assert.match($('.toast').textContent, /3 ingredients linked/);

    // Viewers can't open it
    const { setRole } = await import('../src/js/session.js');
    setRole('viewer');
    await go(dom, '#/ingredients');
    await tick();
    assert.equal(dom.window.location.hash, '#/');
    setRole('editor');
  });

  await t.test('recipe page shows catalog names in the current language', async () => {
    responses['GET /api/recipes/12'] = [200, { recipe: { ...sampleRecipe, RecipeId: 12, Title: 'Lohikeitto', ingredients: [
      { Quantity: 2, Unit: 'dl', Name: 'kermaa', NameLang: 'fi', CatalogFi: 'kerma', CatalogEn: 'cream', Scales: true },
      { Quantity: 1, Unit: null, Name: 'leek', NameLang: 'en', CatalogFi: 'purjo', CatalogEn: 'leek', Scales: true },
      { Quantity: 1, Unit: null, Name: 'tilli', NameLang: 'fi', CatalogFi: 'tilli', CatalogEn: null, Scales: true }
    ] } }];
    await go(dom, '#/recipes/12');
    const text = $('ul.ingredients').textContent;
    assert.match(text, /cream/, 'Finnish-typed shown in English');
    assert.match(text, /leek/);
    assert.match(text, /tilli/, 'no English name yet: keep what was typed');
    assert.doesNotMatch(text, /kermaa/);
  });

  await t.test('the recipe form tells the server which language names are in', async () => {
    responses['GET /api/ingredients'] = [200, { ingredients: [{ IngredientId: 1, NameFi: 'kerma', NameEn: 'cream', Unit: 'dl', Uses: 2 }] }];
    dom.window.localStorage.removeItem('dc:recipes:ingredients');
    await go(dom, '#/recipes/new');
    await tick();
    const opt = $('#ingredient-names option');
    assert.equal(opt.value, 'cream');
    assert.equal(opt.label, 'kerma');
    const row = $$('.ingredient-row')[0];
    row.querySelector('.name').value = 'cream';
    row.querySelector('.name').dispatchEvent(new dom.window.Event('input'));
    $('#f-title').value = 'Test';
    $('#f-title').dispatchEvent(new dom.window.Event('input'));
    responses['POST /api/recipes'] = [201, { recipeId: 8 }];
    $('form').dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
    await tick(50);
    assert.equal(calls.filter((c) => c.url === '/api/recipes' && c.method === 'POST').at(-1).body.lang, 'en');
  });

  await t.test('the page buttons have no AI stamp (AI is marked inside the pages)', async () => {
    const { setAiEnabled } = await import('../src/js/session.js');
    setAiEnabled(true);
    await go(dom, '#/');
    for (const href of ['#/cook', '#/plan']) {
      assert.equal($$('a').find((a) => a.getAttribute('href') === href).querySelector('.ai-stamp'), null);
    }
  });

  await t.test('links: added in the form with the page title fetched, shown on the recipe page', async () => {
    responses['GET /api/recipes/31'] = [200, { recipe: { ...sampleRecipe, RecipeId: 31, Title: 'Shakshuka',
      links: [{ url: 'https://www.example.com/shakshuka', title: 'Best Shakshuka' }, { url: 'https://youtu.be/abc', title: null }, { url: 'javascript:alert(1)', title: 'bad' }] } }];
    await go(dom, '#/recipes/31');
    const shown = $$('.recipe-links a');
    assert.equal(shown.length, 2, 'only real web addresses are shown');
    assert.equal(shown[0].textContent, 'Best Shakshuka');
    assert.equal(shown[0].getAttribute('target'), '_blank');
    assert.match(shown[0].getAttribute('rel'), /noopener/);
    assert.equal(shown[1].textContent, 'youtu.be', 'no name: the site is shown');
    assert.match($('.recipe-links').textContent, /example\.com/);

    await go(dom, '#/recipes/31/edit');
    await tick();
    assert.equal($$('.link-row').length, 3);
    const add = [...$$('button')].find((b) => b.textContent === '+ Add link');
    add.click();
    const row = $$('.link-row').pop();
    const url = row.querySelector('.link-url');
    responses['GET /api/link-title?url=https%3A%2F%2Fwww.valio.fi%2Freseptit%2Flohikeitto'] = [200, { url: 'https://www.valio.fi/reseptit/lohikeitto', title: 'Lohikeitto | Valio' }];
    url.value = 'https://www.valio.fi/reseptit/lohikeitto';
    url.dispatchEvent(new dom.window.Event('input'));
    url.dispatchEvent(new dom.window.Event('change'));
    await tick(20);
    assert.equal(row.querySelector('.link-title').value, 'Lohikeitto | Valio', 'name filled in from the page');
    responses['PUT /api/recipes/31'] = [200, { ok: true }];
    $('form').dispatchEvent(new dom.window.Event('submit', { cancelable: true }));
    await tick(50);
    const saved = calls.filter((c) => c.url === '/api/recipes/31' && c.method === 'PUT').pop();
    assert.deepEqual(saved.body.links.at(-1), { url: 'https://www.valio.fi/reseptit/lohikeitto', title: 'Lohikeitto | Valio' });
    assert.equal(saved.body.links.length, 4);
  });

  await t.test('new recipe: Fill with AI fills the form from the dish name', async () => {
    const { setAiEnabled } = await import('../src/js/session.js');
    setAiEnabled(true);
    await go(dom, '#/recipes/new');
    await tick();
    const fill = $('.ai-fill');
    assert.ok(fill, 'button shown for new recipes when AI is on');
    assert.equal(fill.disabled, true, 'greyed out without a name');
    assert.equal($('#f-title').getAttribute('placeholder'), 'Start by typing the name');

    $('#f-title').value = 'Shakshuka';
    $('#f-title').dispatchEvent(new dom.window.Event('input'));
    assert.equal($('.ai-fill').disabled, false, 'usable once there is a name');
    $('#f-title').value = '   ';
    $('#f-title').dispatchEvent(new dom.window.Event('input'));
    assert.equal($('.ai-fill').disabled, true, 'spaces only: still greyed out');
    $('#f-title').value = 'Shakshuka';
    $('#f-title').dispatchEvent(new dom.window.Event('input'));
    responses['POST /api/ai-recipe'] = [200, { remainingToday: 28, recipe: {
      title: 'Shakshuka', description: 'Eggs poached in a spiced tomato sauce.', category: 'Breakfast', baseServings: 4,
      prepMinutes: 10, cookMinutes: 25,
      ingredients: [{ name: 'egg', quantity: 6, unit: 'pcs', note: '', scales: true }, { name: 'cumin', quantity: 1.5, unit: 'tsp', note: 'ground', scales: true }],
      steps: ['Fry the onion.', 'Add tomatoes.', 'Crack in the eggs.']
    } }];
    $('.ai-fill').click();
    await tick(50);
    const sent = calls.filter((c) => c.url === '/api/ai-recipe').pop();
    assert.deepEqual([sent.body.title, sent.body.servings, sent.body.lang], ['Shakshuka', 8, 'en'], 'default 8 servings');
    assert.equal($('#f-description').value, 'Eggs poached in a spiced tomato sauce.');
    const names = $$('.ingredient-row .name').map((i) => i.value);
    assert.deepEqual(names, ['egg', 'cumin']);
    assert.equal($$('.ingredient-row')[1].querySelector('.qty').value, '1.5');
    assert.equal($$('.step-row textarea').length, 3);
    const link = $$('.link-row').pop();
    assert.match(link.querySelector('.link-url').value, /google\.com\/search.*authentic%20Shakshuka%20recipe/);
    assert.match(link.querySelector('.link-title').value, /Compare with rated recipes: Shakshuka/);
    assert.ok($$('input[name="tried"]').find((r) => r.value === 'no').checked, 'marked to try');

    // editing an existing recipe has no AI fill button
    await go(dom, '#/recipes/7/edit');
    await tick();
    assert.equal($('.ai-fill'), null);
  });

  await t.test('meal plan: own recipes only; plan, lock, swap, accept; shared plan with shopping list', async () => {
    const { setAiEnabled } = await import('../src/js/session.js');
    setAiEnabled(true);
    dom.window.localStorage.removeItem('dc:pref:planDraft');
    const listBefore = responses['GET /api/recipes'];
    responses['GET /api/recipes'] = [200, { recipes: [
      { RecipeId: 7, Title: 'Salmon soup', Category: 'Soup', Tried: true, Ingredients: 'salmon|cream' },
      { RecipeId: 8, Title: 'Pancakes', Tried: false },
      { RecipeId: 10, Title: 'Meatballs', Tried: true }
    ] }];
    responses['GET /api/meal-plan'] = [200, { plan: null }];
    await go(dom, '#/');
    assert.ok($$('a').some((a) => a.getAttribute('href') === '#/plan' && /Meal plan/.test(a.textContent)), 'front-page button');
    await go(dom, '#/plan');
    await tick(50);
    assert.match($('.plan-current').textContent, /No meal plan yet/);
    assert.match($('.plan-planner').textContent, /from your own recipes/);

    responses['POST /api/plan-suggest'] = [200, { remainingToday: 29, dishes: [
      { recipeId: 7, shares: ['cream'] }, { recipeId: 8, shares: ['cream'] }, { idea: { title: 'Ignored' }, shares: [] }
    ] }];
    // at home: the same chips as the cook page
    $('#plan-have').value = 'Lentils';
    $('#plan-have').dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter' }));
    assert.ok($$('.plan-planner .have-chip').some((li) => /Lentils/.test(li.textContent)), 'typed ingredient becomes a chip');
    assert.ok(JSON.parse(dom.window.localStorage.getItem('dc:pref:pantry')).includes('Lentils'), 'shared with the cook page');
    $('#plan-count').value = '2';
    $('#plan-servings').value = '4';
    $('.plan-make').click();
    await tick(50);
    let sent = calls.filter((c) => c.url === '/api/plan-suggest').pop();
    assert.equal(sent.body.count, 2);
    assert.equal(sent.body.servings, 4);
    assert.ok(sent.body.have.includes('Lentils'));
    assert.deepEqual(sent.body.recipes.map((r) => [r.id, r.toTry]), [[7, false], [8, true], [10, false]], 'own recipes, with to try');
    let cards = $$('.plan-planner .dish-card');
    assert.equal(cards.length, 2, 'only own recipes are shown');
    assert.match(cards[0].textContent, /Salmon soup/);
    assert.doesNotMatch(cards[0].textContent, /To try/);
    assert.match(cards[1].textContent, /Pancakes.*To try.*Shares: cream/);

    // lock the first, swap the second
    cards[0].querySelector('.dish-actions button').click();
    assert.match($$('.plan-planner .dish-card')[0].textContent, /Locked/);
    assert.match($('.plan-accept').textContent, /Accept locked \(1\)/);
    responses['POST /api/plan-suggest'] = [200, { remainingToday: 28, dishes: [{ recipeId: 10, shares: [] }] }];
    $$('.plan-planner .dish-card')[1].querySelectorAll('.dish-actions button')[1].click();
    await tick(50);
    sent = calls.filter((c) => c.url === '/api/plan-suggest').pop();
    assert.deepEqual(sent.body.locked, [{ recipeId: 7, title: 'Salmon soup' }], 'the other dish is kept');
    assert.deepEqual(sent.body.avoid.map((a) => a.recipeId), [8], 'swapped dish not suggested again');
    assert.match($$('.plan-planner .dish-card')[1].textContent, /Meatballs/);
    $$('.plan-planner .dish-card')[1].querySelector('.dish-actions button').click(); // lock Meatballs too

    // accept (only locked dishes) → shared plan
    responses['POST /api/meal-plan'] = [201, { planId: 1 }];
    responses['GET /api/meal-plan'] = [200, { plan: { id: 1, servings: 4, wish: '', acceptedAt: '2026-12-22T10:00:00Z', items: [
      { id: 11, recipeId: 7, title: 'Salmon soup', idea: null, shares: ['cream'], cooked: false },
      { id: 12, recipeId: 8, title: 'Pancakes', idea: null, shares: [], cooked: false }
    ] } }];
    $('.plan-accept').click();
    await tick(80);
    const saved = calls.filter((c) => c.url === '/api/meal-plan' && c.method === 'POST').pop();
    assert.deepEqual(saved.body.items.map((i) => [i.recipeId, i.title]), [[7, 'Salmon soup'], [10, 'Meatballs']]);
    assert.equal($$('.plan-planner .dish-card').length, 0, 'draft gone after accepting');
    const current = $('.plan-current');
    assert.match(current.textContent, /2 dishes, 2 still to eat/);
    assert.ok(current.querySelector('.plan-titlebar .plan-new'), 'New next to the title');
    // shopping list: both are own recipes for 4 (the mock pancakes reuse the soup's 400 g salmon) → summed, with amounts
    assert.match(current.querySelector('.shopping').textContent, /salmon 800 g/);

    // tick a dish as eaten
    responses['PUT /api/meal-plan/items/11'] = [200, { ok: true }];
    current.querySelector('.dish-cooked input').click();
    await tick();
    assert.ok(calls.some((c) => c.url === '/api/meal-plan/items/11' && c.body.cooked === true));
    assert.match($('.plan-current').textContent, /1 still to eat/);
    // saved plans: a dropdown of all of them, newest first
    const older = { id: 1, servings: 8, wish: 'joulu', acceptedAt: '2026-12-01T10:00:00Z', items: [
      { id: 5, recipeId: 10, title: 'Meatballs', idea: null, shares: [], cooked: true }] };
    const plansList = [{ id: 2, acceptedAt: '2026-12-22T10:00:00Z', wish: '', dishes: 2 }, { id: 1, acceptedAt: '2026-12-01T10:00:00Z', wish: 'joulu', dishes: 1 }];
    responses['GET /api/meal-plan'][1].plans = plansList;
    responses['GET /api/meal-plan?id=1'] = [200, { plan: older, plans: plansList }];
    await go(dom, '#/plan');
    await tick(50);
    const select = $('#plan-history');
    assert.equal(select.options.length, 2);
    assert.match(select.options[0].textContent, /2 dishes.*newest/);
    assert.match(select.options[1].textContent, /1 dishes · joulu/);
    select.value = '1';
    select.dispatchEvent(new dom.window.Event('change'));
    await tick(50);
    assert.ok(calls.some((c) => c.url === '/api/meal-plan?id=1'));
    assert.match($('.plan-current').textContent, /Meatballs/);
    assert.ok($('.plan-titlebar .plan-new'), 'New sits next to the title');
    assert.equal($('#plan-history').value, '1');

    // "New" empties the page (shown plan + at-home chips); saved plans stay in the dropdown
    $('.plan-new').click();
    await tick(50);
    assert.match($('.plan-current').textContent, /Page cleared/);
    assert.equal($$('.plan-planner .have-chip').length, 0, 'at-home chips cleared');
    assert.equal($('.plan-new'), null, 'no New button when no plan is shown');
    assert.deepEqual(JSON.parse(dom.window.localStorage.getItem('dc:pref:pantry')), []);
    assert.equal($('#plan-history').options.length, 3, 'placeholder + two saved plans');
    assert.ok(!calls.some((c) => c.method === 'DELETE' && c.url.startsWith('/api/meal-plan')), 'nothing is deleted');
    // still empty after coming back, until a plan is picked or a new one accepted
    await go(dom, '#/plan');
    await tick(50);
    assert.match($('.plan-current').textContent, /Page cleared/);
    responses['GET /api/recipes'] = listBefore;
    setAiEnabled(false);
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
