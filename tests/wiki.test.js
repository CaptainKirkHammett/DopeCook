import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wikiUrl, pickImage, findDishImage, addDishImages } from '../api/src/lib/wiki.js';

const page = (over = {}) => ({
  index: 1, title: 'Mapo tofu', fullurl: 'https://en.wikipedia.org/wiki/Mapo_tofu', pageimage: 'Mapo_tofu (1).jpg',
  thumbnail: { source: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Mapo.jpg/640px-Mapo.jpg', width: 640, height: 480 },
  ...over
});

test('wikiUrl: exact title first, then a "dish" search; only free images by default', () => {
  const exact = new URL(wikiUrl('Mapo Doufu'));
  assert.equal(exact.hostname, 'en.wikipedia.org');
  assert.equal(exact.searchParams.get('titles'), 'Mapo Doufu');
  assert.equal(exact.searchParams.get('redirects'), '1');
  assert.equal(exact.searchParams.get('pilicense'), null, 'PageImages default = free licences only');
  const search = new URL(wikiUrl('Mapo Doufu', { search: true }));
  assert.equal(search.searchParams.get('gsrsearch'), 'Mapo Doufu dish');
});

test('pickImage skips missing, disambiguation and image-less pages; credits the Commons file', () => {
  assert.equal(pickImage(null), null);
  assert.equal(pickImage({ query: { pages: [{ missing: true, title: 'X' }] } }), null);
  assert.equal(pickImage({ query: { pages: [page({ pageprops: { disambiguation: '' } })] } }), null);
  assert.equal(pickImage({ query: { pages: [page({ thumbnail: undefined })] } }), null);
  assert.equal(pickImage({ query: { pages: [page({ thumbnail: { source: 'https://evil.example/x.jpg' } })] } }), null);
  const img = pickImage({ query: { pages: [page({ index: 2, title: 'Second' }), page()] } });
  assert.equal(img.article, 'Mapo tofu', 'best search hit first');
  assert.equal(img.sourceUrl, 'https://commons.wikimedia.org/wiki/File:Mapo_tofu%20(1).jpg');
  assert.equal(img.width, 640);
});

test('findDishImage falls back to search, sends a User-Agent, and never throws', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, ua: opts.headers['User-Agent'] });
    const search = new URL(url).searchParams.get('generator') === 'search';
    return { ok: true, json: async () => ({ query: { pages: search ? [page()] : [{ missing: true }] } }) };
  };
  const img = await findDishImage('Kaalikääryleet', { fetchImpl });
  assert.equal(img.article, 'Mapo tofu');
  assert.equal(calls.length, 2);
  assert.match(calls[0].ua, /DopeCook/);
  assert.equal(await findDishImage('x', { fetchImpl: async () => { throw new Error('offline'); } }), null);
  assert.equal(await findDishImage('', { fetchImpl }), null);
});

test('addDishImages adds images where found and leaves the rest alone', async () => {
  const fetchImpl = async (url) => {
    const name = new URL(url).searchParams.get('titles');
    return { ok: true, json: async () => ({ query: { pages: [name === 'Shakshuka' ? page({ title: 'Shakshuka' }) : { missing: true }] } }) };
  };
  const out = await addDishImages([{ title: 'Munat', nativeName: 'Shakshuka' }, { title: 'Something' }], { fetchImpl });
  assert.equal(out[0].image.article, 'Shakshuka');
  assert.equal('image' in out[1], false);
});
