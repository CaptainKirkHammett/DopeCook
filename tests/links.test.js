import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isPublicAddress, extractTitle, fetchLinkTitle } from '../api/src/lib/linktitle.js';
import { cleanUrl, validateRecipe } from '../api/src/lib/recipe.js';

test('cleanUrl accepts web addresses only', () => {
  assert.equal(cleanUrl('https://www.valio.fi/reseptit/lohikeitto/'), 'https://www.valio.fi/reseptit/lohikeitto/');
  assert.equal(cleanUrl('kotikokki.net/reseptit/nayta/123'), 'https://kotikokki.net/reseptit/nayta/123', 'https:// added');
  for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'ftp://x.fi/a', 'https://user:pw@x.fi/', 'localhost', '', 'not a url'])
    assert.equal(cleanUrl(bad), null, bad);
});

test('recipe links: validated, optional, limited', () => {
  const base = { title: 'Keitto', baseServings: 4, ingredients: [{ name: 'lohi' }] };
  assert.equal(validateRecipe(base).value.links, null, 'not sent = keep saved links');
  const ok = validateRecipe({ ...base, links: [{ url: 'youtube.com/watch?v=x', title: ' Video ' }, { url: '  ' }] }).value.links;
  assert.deepEqual(ok, [{ url: 'https://youtube.com/watch?v=x', title: 'Video' }]);
  assert.match(validateRecipe({ ...base, links: [{ url: 'javascript:alert(1)' }] }).errors[0], /Not a valid web address/);
  assert.equal(validateRecipe({ ...base, links: Array.from({ length: 30 }, (_, i) => ({ url: `x${i}.fi` })) }).value.links.length, 10);
});

test('isPublicAddress blocks internal networks', () => {
  for (const ip of ['8.8.8.8', '151.101.1.140', '2a00:1450:4001:80b::200e']) assert.equal(isPublicAddress(ip), true, ip);
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.9.9', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0',
    '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '224.0.0.1', 'nonsense']) assert.equal(isPublicAddress(ip), false, ip);
});

test('extractTitle prefers og:title, decodes entities, tidies spaces', () => {
  assert.equal(extractTitle('<html><head><title>Fallback</title><meta property="og:title" content="Lohikeitto &amp; ruisleipä"></head>'), 'Lohikeitto & ruisleipä');
  assert.equal(extractTitle("<meta content='Pad Thai &#8211; recipe' name='twitter:title'>"), 'Pad Thai – recipe');
  assert.equal(extractTitle('<title>\n  Kanakeitto  |  Valio\n</title>'), 'Kanakeitto | Valio');
  assert.equal(extractTitle('<p>no title</p>'), null);
});

const html = (body, { status = 200, type = 'text/html; charset=utf-8', location } = {}) => ({
  status, ok: status >= 200 && status < 300,
  headers: { get: (h) => ({ 'content-type': type, location }[h.toLowerCase()] ?? null) },
  text: async () => body
});
const publicDns = async () => [{ address: '93.184.216.34' }];

test('fetchLinkTitle reads the title, follows public redirects, refuses internal ones', async () => {
  const pages = {
    'https://short.link/a': html('', { status: 301, location: 'https://www.example.com/recipe' }),
    'https://www.example.com/recipe': html('<title>Best Shakshuka</title>')
  };
  const fetchImpl = async (url, opts) => {
    assert.equal(opts.redirect, 'manual', 'every redirect is checked by us');
    return pages[url];
  };
  assert.deepEqual(await fetchLinkTitle('short.link/a', { fetchImpl, lookup: publicDns }), { url: 'https://short.link/a', title: 'Best Shakshuka' });

  // a redirect into the internal network gets no further
  let fetched = [];
  const sneaky = async (url) => { fetched.push(url); return html('', { status: 302, location: 'http://169.254.169.254/latest/meta-data' }); };
  assert.equal((await fetchLinkTitle('https://evil.example/x', { fetchImpl: sneaky, lookup: publicDns })).title, null);
  assert.deepEqual(fetched, ['https://evil.example/x']);

  // a name that resolves to a private address is never fetched
  fetched = [];
  const privateDns = async () => [{ address: '10.0.0.5' }];
  assert.equal((await fetchLinkTitle('https://intranet.example/', { fetchImpl: sneaky, lookup: privateDns })).title, null);
  assert.deepEqual(fetched, []);

  // not HTML (e.g. a PDF): no title, no error
  assert.equal((await fetchLinkTitle('https://x.example/a.pdf', { fetchImpl: async () => html('%PDF', { type: 'application/pdf' }), lookup: publicDns })).title, null);
  await assert.rejects(fetchLinkTitle('javascript:alert(1)'), /invalid url/);
});
