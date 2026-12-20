import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameVariants, titlesUrl, searchUrl, imagesByTitle, pickSearchImage, pageImage, addDishImages, isFoodPage } from '../api/src/lib/wiki.js';

const page = (title, over = {}) => ({
  index: 1, title, fullurl: `https://en.wikipedia.org/wiki/${title}`, pageimage: `${title}.jpg`,
  thumbnail: { source: `https://upload.wikimedia.org/thumb/${encodeURIComponent(title)}.jpg`, width: 640, height: 480 },
  templates: [{ ns: 10, title: 'Template:Infobox food' }],
  ...over
});

test('nameVariants: English name, authentic name, Wikipedia-style case, alt spellings, plain forms', () => {
  const v = nameVariants({ title: 'Mapo-tofu', nativeName: 'Mapo Doufu', englishName: 'Mapo tofu', altNames: ['Ma po tofu'] }, 10);
  assert.deepEqual(v.slice(0, 4), ['Mapo tofu', 'Mapo Doufu', 'Mapo doufu', 'Ma po tofu']);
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
