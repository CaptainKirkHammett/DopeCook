import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { healthResponse } from '../api/src/lib/health.js';

test('health endpoint returns ok with no data', () => {
  const res = healthResponse();
  assert.equal(res.status, 200);
  assert.deepEqual(res.jsonBody, { ok: true });
});

test('staticwebapp.config.json is valid and keeps /api out of the SPA fallback', () => {
  const config = JSON.parse(readFileSync(new URL('../src/staticwebapp.config.json', import.meta.url)));
  assert.equal(config.navigationFallback.rewrite, '/index.html');
  assert.ok(config.navigationFallback.exclude.includes('/api/*'));
  assert.equal(config.platform.apiRuntime, 'node:20');
});

test('migration 001 creates all six tables', () => {
  const sql = readFileSync(new URL('../db/migrations/001_init.sql', import.meta.url), 'utf8');
  for (const table of ['Recipes', 'RecipeIngredients', 'RecipeSteps', 'RecipePhotos', 'LoginAttempts', 'AiUsage']) {
    assert.match(sql, new RegExp(`CREATE TABLE dbo\\.${table} \\(`));
  }
});
