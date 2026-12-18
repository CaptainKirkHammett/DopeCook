import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectImageType, validatePhoto, photoEtag, MAX_PHOTO_BYTES } from '../api/src/lib/photo.js';
import { fitWithin, planPhotoChanges } from '../src/js/photo.js';

const pad = (head) => Buffer.concat([Buffer.from(head), Buffer.alloc(32)]);
const jpeg = pad([0xff, 0xd8, 0xff, 0xe0]);
const png = pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(32)]);

test('detectImageType reads the file signature', () => {
  assert.equal(detectImageType(jpeg), 'image/jpeg');
  assert.equal(detectImageType(png), 'image/png');
  assert.equal(detectImageType(webp), 'image/webp');
  assert.equal(detectImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null, 'SVG is not accepted');
  assert.equal(detectImageType(Buffer.from('GIF89a......')), null);
  assert.equal(detectImageType(Buffer.alloc(3)), null);
});

test('validatePhoto enforces presence, size and type', () => {
  assert.deepEqual(validatePhoto(jpeg), { contentType: 'image/jpeg' });
  assert.equal(validatePhoto(Buffer.alloc(0)).status, 400);
  assert.equal(validatePhoto(Buffer.concat([jpeg, Buffer.alloc(MAX_PHOTO_BYTES)])).status, 413);
  assert.equal(validatePhoto(Buffer.from('hello world, not an image')).status, 415);
});

test('photoEtag changes with the photo and its upload time', () => {
  const a = photoEtag('2026-12-18T20:00:00Z', 5);
  assert.match(a, /^"p5-\d+"$/);
  assert.notEqual(a, photoEtag('2026-12-18T20:00:01Z', 5));
  assert.notEqual(a, photoEtag('2026-12-18T20:00:00Z', 6), 'a different cover photo gets a different tag');
});

test('fitWithin keeps aspect ratio and never upscales', () => {
  assert.deepEqual(fitWithin(4032, 3024, 1280), { width: 1280, height: 960 });
  assert.deepEqual(fitWithin(3024, 4032, 1280), { width: 960, height: 1280 });
  assert.deepEqual(fitWithin(800, 600, 1280), { width: 800, height: 600 });
  assert.deepEqual(fitWithin(1281, 1, 1280), { width: 1280, height: 1 });
});

test('planPhotoChanges: deletes, uploads in order, explicit cover only when needed', () => {
  const blobA = { size: 1 }, blobB = { size: 2 };
  const items = [{ key: 'p5', photoId: 5 }, { key: 'n1', blob: blobA }, { key: 'n2', blob: blobB }];

  const untouched = planPhotoChanges({ items, removed: [4], coverKey: 'p5', coverTouched: false });
  assert.deepEqual(untouched.deletes, [4]);
  assert.deepEqual(untouched.uploads.map((u) => u.key), ['n1', 'n2']);
  assert.equal(untouched.cover, null, 'server keeps/sets the cover on its own');

  const pickedNew = planPhotoChanges({ items, removed: [], coverKey: 'n2', coverTouched: true });
  assert.equal(pickedNew.cover.key, 'n2', 'a new photo can be the cover (id known after upload)');

  const pickedGone = planPhotoChanges({ items, removed: [], coverKey: 'zzz', coverTouched: true });
  assert.equal(pickedGone.cover, null);
});
