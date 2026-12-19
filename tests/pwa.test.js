import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const src = (p) => new URL(`../src/${p}`, import.meta.url);

test('manifest is valid and its icons exist', () => {
  const m = JSON.parse(readFileSync(src('manifest.webmanifest'), 'utf8'));
  assert.equal(m.display, 'standalone');
  assert.equal(m.start_url, '/');
  const sizes = m.icons.map((i) => i.sizes);
  assert.ok(sizes.includes('192x192') && sizes.includes('512x512'), 'Android needs 192 and 512');
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
  for (const icon of m.icons) assert.ok(existsSync(src(icon.src.slice(1))), icon.src);
});

test('service worker never caches live API data, only photos', () => {
  const sw = readFileSync(src('sw.js'), 'utf8');
  assert.match(sw, /if \(url\.pathname\.startsWith\('\/api\/'\)\) return;/);
  assert.match(sw, /\/\^\\\/api\\\/\(photos\|recipe-photos\)\\\/\//);
  for (const f of sw.match(/'\/[^']*'/g).filter((s) => /\.(css|woff2|png|webmanifest|html)'$/.test(s))) {
    assert.ok(existsSync(src(f.slice(2, -1))), `precached file exists: ${f}`);
  }
});

test('hosting config serves sw.js and the manifest correctly', () => {
  const cfg = JSON.parse(readFileSync(src('staticwebapp.config.json'), 'utf8'));
  for (const p of ['/sw.js', '/manifest.webmanifest', '/icons/*']) assert.ok(cfg.navigationFallback.exclude.includes(p), p);
  assert.equal(cfg.mimeTypes['.webmanifest'], 'application/manifest+json');
  assert.ok(cfg.routes.some((r) => r.route === '/sw.js' && r.headers['Cache-Control'] === 'no-cache'));
});
