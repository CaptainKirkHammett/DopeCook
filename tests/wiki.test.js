import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameVariants, titlesUrl, searchUrl, imagesByTitle, pickSearchImage, pageImage, addDishImages } from '../api/src/lib/wiki.js';

const page = (title, over = {}) => ({
  index: 1, title, fullurl: `https://en.wikipedia.org/wiki/${title}`, pageimage: `${title}.jpg`,
  thumbnail: { source: `https://upload.wikimedia.org/thumb/${encodeURIComponent(title)}.jpg`, width: 640, height: 480 },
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

test('URLs: many exact titles in one request; search without extra words; free images only', () => {
  const u = new URL(titlesUrl(['Mapo tofu', 'Mapo Doufu']));
  assert.equal(u.searchParams.get('titles'), 'Mapo tofu|Mapo Doufu');
  assert.equal(u.searchParams.get('redirects'), '1');
  assert.equal(u.searchParams.get('pilicense'), null, 'PageImages default = free licences');
  assert.equal(new URL(searchUrl('Mapo tofu')).searchParams.get('gsrsearch'), 'Mapo tofu');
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
    return { ok: true, json: async () => ({ query: { pages: p.get('gsrsearch') === 'Cabbage rolls' ? [page('Cabbage roll')] : [] } }) };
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
  assert.equal(calls.some((c) => c.search === 'Mapo Doufu'), false, 'no search once a photo is found');

  const failing = await addDishImages([{ nativeName: 'X' }], { fetchImpl: async () => { throw new Error('offline'); } });
  assert.deepEqual(failing, [{ nativeName: 'X' }]);
});
