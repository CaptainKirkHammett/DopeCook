import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameVariants, titlesUrl, searchUrl, imagesByTitle, pickSearchImage, pageImage, addDishImages, isFoodPage, similarity } from '../api/src/lib/wiki.js';

const page = (title, over = {}) => ({
  index: 1, title, fullurl: `https://en.wikipedia.org/wiki/${title}`, pageimage: `${title}.jpg`,
  thumbnail: { source: `https://upload.wikimedia.org/thumb/${encodeURIComponent(title)}.jpg`, width: 640, height: 480 },
  templates: [{ ns: 10, title: 'Template:Infobox food' }],
  ...over
});

test('nameVariants: authentic name, English name, Wikipedia-style case, alt spellings, plain forms', () => {
  const v = nameVariants({ title: 'Mapo-tofu', nativeName: 'Mapo Doufu', englishName: 'Mapo tofu', altNames: ['Ma po tofu'] }, 10);
  assert.deepEqual(v.slice(0, 4), ['Mapo Doufu', 'Mapo doufu', 'Mapo tofu', 'Ma po tofu'], 'authentic name first');
  assert.ok(nameVariants({ nativeName: 'Crème brûlée' }, 10).includes('Creme brulee'), 'accents removed');
  assert.ok(nameVariants({ nativeName: 'Pad Kra-Pao' }, 10).includes('Pad Kra Pao'), 'hyphens to spaces');
  assert.deepEqual(nameVariants({ title: 'Munakas' }), ['Munakas'], 'falls back to the title');
  assert.ok(nameVariants({ nativeName: 'A', englishName: 'B', altNames: ['C', 'D', 'E'] }).length <= 5);
});

test('URLs: many exact titles in one request; search only among food articles; free images only', () => {
  const u = new URL(titlesUrl(['Mapo tofu', 'Mapo Doufu']));
  assert.equal(u.searchParams.get('titles'), 'Mapo tofu|Mapo Doufu');
  assert.equal(u.searchParams.get('redirects'), '1');
  assert.equal(u.searchParams.get('pilicense'), null, 'PageImages default = free licences');
  assert.equal(new URL(searchUrl('Mapo "tofu"')).searchParams.get('gsrsearch'), 'Mapo tofu hastemplate:"Infobox food"');
  assert.equal(u.searchParams.get('tltemplates'), 'Template:Infobox food');
  assert.match(u.searchParams.get('prop'), /description/);
});

test('imagesByTitle follows normalisation and redirects; skips disambiguation and missing pages', () => {
  const lookup = imagesByTitle({ query: {
    normalized: [{ from: 'mapo doufu', to: 'Mapo doufu' }],
    redirects: [{ from: 'Mapo doufu', to: 'Mapo tofu' }, { from: 'Dal', to: 'Dal (disambiguation)' }],
    pages: [page('Mapo tofu'), page('Dal (disambiguation)', { pageprops: { disambiguation: '' } }), { title: 'Nope', missing: true }]
  } });
  assert.equal(lookup('mapo doufu').article, 'Mapo tofu');
  assert.equal(lookup('Mapo tofu').article, 'Mapo tofu');
  assert.equal(lookup('Dal'), null);
  assert.equal(lookup('Nope'), null);
  assert.equal(imagesByTitle(null)('x'), null);
  assert.equal(pageImage(page('X', { thumbnail: { source: 'https://evil.example/x.jpg' } })), null);
  assert.equal(pageImage(page('Mapo tofu')).sourceUrl, 'https://commons.wikimedia.org/wiki/File:Mapo%20tofu.jpg');
});

test('pickSearchImage takes the best-ranked hit that has a photo', () => {
  const img = pickSearchImage({ query: { pages: [page('B', { index: 2 }), page('A', { index: 1, thumbnail: undefined }), page('C', { index: 3 })] } });
  assert.equal(img.article, 'B');
});

test('addDishImages: one batch for exact names, searches only for the misses, never throws', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    const p = new URL(url).searchParams;
    calls.push({ titles: p.get('titles'), search: p.get('gsrsearch'), ua: opts.headers['User-Agent'] });
    if (p.get('titles')) {
      return { ok: true, json: async () => ({ query: {
        redirects: [{ from: 'Mapo doufu', to: 'Mapo tofu' }],
        pages: [page('Mapo tofu'), { title: 'Kaalikääryleet', missing: true }, { title: 'Cabbage rolls', missing: true }]
      } }) };
    }
    return { ok: true, json: async () => ({ query: { pages: String(p.get('gsrsearch')).startsWith('Cabbage rolls ') ? [page('Cabbage roll')] : [] } }) };
  };
  const out = await addDishImages([
    { title: 'Mapo-tofu', nativeName: 'Mapo Doufu' },
    { title: 'Kaalikääryleet', nativeName: 'Kaalikääryleet', englishName: 'Cabbage rolls' },
    { title: 'Mystery', nativeName: 'Zzqx' }
  ], { fetchImpl });
  assert.equal(out[0].image.article, 'Mapo tofu', 'found through a capitalisation variant + redirect');
  assert.equal(out[1].image.article, 'Cabbage roll', 'found by searching the English name');
  assert.equal('image' in out[2], false);
  assert.equal(calls.filter((c) => c.titles).length, 1, 'one batch for all exact titles');
  assert.ok(calls.every((c) => /DopeCook/.test(c.ua)));
  assert.equal(calls.some((c) => String(c.search).startsWith('Mapo Doufu')), false, 'no search once a photo is found');

  const failing = await addDishImages([{ nativeName: 'X' }], { fetchImpl: async () => { throw new Error('offline'); } });
  assert.deepEqual(failing, [{ nativeName: 'X' }]);
});

test('only food articles count: infobox or a food short description; towns and people are skipped', () => {
  assert.equal(isFoodPage(page('Mapo tofu')), true, 'food infobox');
  assert.equal(isFoodPage(page('Laksa', { templates: undefined, description: 'Spicy noodle soup from Southeast Asia' })), true);
  assert.equal(isFoodPage(page('Naan', { templates: undefined, description: 'Leavened oven-baked flatbread' })), true);
  const town = page('Kebab', { templates: undefined, description: 'Village in Romania' });
  assert.equal(isFoodPage(town), false);
  assert.equal(pageImage(town), null, 'a same-named village gives no photo');
  assert.equal(pageImage(page('Someone', { templates: [], description: 'American actor' })), null);
  assert.equal(pickSearchImage({ query: { pages: [page('Film', { index: 1, templates: [], description: '2004 film' }), page('Shakshuka', { index: 2 })] } }).article, 'Shakshuka');
});

test('similarity: close spellings score high, different dishes low', () => {
  assert.ok(similarity('Mapo tofu', 'Ma po tofu') > 0.8);
  assert.ok(similarity('Phở', 'Pho') === 1);
  assert.ok(similarity('Pad thai', 'Phat Thai') >= 0.45);
  assert.ok(similarity('Fried rice', 'Egg fried rice') > 0.7);
  assert.ok(similarity('Zhajiangmian', 'Dan dan noodles') < 0.3);
  assert.ok(similarity('Biryani (food)', 'Biryani') === 1, 'disambiguation brackets ignored');
  assert.equal(similarity('', 'x'), 0);
});

test('search hits must resemble the dish name; the closest one wins', () => {
  const json = { query: { pages: [
    page('Zhajiangmian', { index: 1 }), page('Dan dan noodles', { index: 2 }), page('Noodle', { index: 3 })
  ] } };
  assert.equal(pickSearchImage(json, ['Dan Dan Mian', 'Dan dan noodles']).article, 'Dan dan noodles');
  assert.equal(pickSearchImage({ query: { pages: [page('Zhajiangmian')] } }, ['Dan dan noodles']), null, 'a different dish is skipped');
  assert.equal(new URL(searchUrl('Laksa', { foodOnly: false })).searchParams.get('gsrsearch'), 'Laksa', 'wide search');
});

test('wide search is tried when the food-only search finds nothing close', async () => {
  const fetchImpl = async (url) => {
    const p = new URL(url).searchParams;
    if (p.get('titles')) return { ok: true, json: async () => ({ query: { pages: [] } }) };
    const wide = !String(p.get('gsrsearch')).includes('hastemplate');
    return { ok: true, json: async () => ({ query: { pages: wide
      ? [page('Karjalanpiirakka', { templates: undefined, description: 'Traditional Finnish pastry' })]
      : [page('Pirog')] } }) };
  };
  const [out] = await addDishImages([{ title: 'Karjalanpiirakat', nativeName: 'Karjalanpiirakka', englishName: 'Karelian pasty' }], { fetchImpl });
  assert.equal(out.image.article, 'Karjalanpiirakka');
});

test('real Wikipedia response (Dec 2026): Fajitas and Shakshuka get their photos from thumb.wikimedia.org', async () => {
  // Trimmed copy of what en.wikipedia.org returned for these titles.
  const real = { batchcomplete: true, query: {
    redirects: [{ from: 'Fajitas', to: 'Fajita' }, { from: 'Chakchouka', to: 'Shakshouka' }, { from: 'Shakshuka', to: 'Shakshouka' }],
    pages: [
      { pageid: 291972, ns: 0, title: 'Fajita', thumbnail: { source: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e2/Chicken_fajita_platter.jpg/960px-Chicken_fajita_platter.jpg?utm_source=en.wikipedia.org&utm_campaign=api&utm_content=thumbnail', width: 640, height: 484 },
        pageimage: 'Chicken_fajita_platter.jpg', fullurl: 'https://en.wikipedia.org/wiki/Fajita', description: 'Tex-Mex dish', templates: [{ ns: 10, title: 'Template:Infobox food' }] },
      { pageid: 8564070, ns: 0, title: 'Shakshouka', thumbnail: { source: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/18/Shakshuka_by_Calliopejen1.jpg/960px-Shakshuka_by_Calliopejen1.jpg?utm_source=en.wikipedia.org&utm_campaign=api&utm_content=thumbnail', width: 640, height: 480 },
        pageimage: 'Shakshuka_by_Calliopejen1.jpg', fullurl: 'https://en.wikipedia.org/wiki/Shakshouka', description: 'Maghrebi dish of eggs poached in a sauce', templates: [{ ns: 10, title: 'Template:Infobox food' }] }
    ] } };
  const fetchImpl = async () => ({ ok: true, json: async () => real });
  const out = await addDishImages([
    { title: 'Shakshuka', nativeName: 'Shakshuka', altNames: ['Chakchouka'] },
    { title: 'Fajitat', nativeName: 'Fajitas' }
  ], { fetchImpl });
  assert.equal(out[0].image.article, 'Shakshouka');
  assert.match(out[0].image.url, /^https:\/\/thumb\.wikimedia\.org\//);
  assert.equal(out[1].image.article, 'Fajita');
});

test('the CSP allows both Wikimedia image hosts', async () => {
  const { readFile } = await import('node:fs/promises');
  const { IMAGE_HOSTS } = await import('../api/src/lib/wiki.js');
  const config = JSON.parse(await readFile(new URL('../src/staticwebapp.config.json', import.meta.url), 'utf8'));
  const csp = config.globalHeaders['Content-Security-Policy'];
  for (const host of IMAGE_HOSTS) assert.ok(csp.includes(host.replace(/\/$/, '')), host);
});

test('20 dishes: title lookups split into requests of at most 50 titles; searches limited to a few at a time', async () => {
  let titleRequests = 0;
  let running = 0;
  let peak = 0;
  const fetchImpl = async (url) => {
    const p = new URL(url).searchParams;
    if (p.get('titles')) {
      titleRequests += 1;
      assert.ok(p.get('titles').split('|').length <= 50);
      return { ok: true, json: async () => ({ query: { pages: [] } }) };
    }
    running += 1; peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, 5));
    running -= 1;
    return { ok: true, json: async () => ({ query: { pages: [] } }) };
  };
  const ideas = Array.from({ length: 20 }, (_, i) => ({ title: `Dish ${i}`, nativeName: `Dish-${i} Native`, englishName: `Dish ${i} English`, altNames: [`Alt ${i}`] }));
  const out = await addDishImages(ideas, { fetchImpl });
  assert.equal(out.length, 20);
  assert.ok(titleRequests >= 2, 'more than 50 titles → several requests');
  assert.ok(peak <= 12, `searches kept limited (peak ${peak})`);
});
