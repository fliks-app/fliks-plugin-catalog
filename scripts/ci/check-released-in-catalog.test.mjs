import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missing } from './check-released-in-catalog.mjs';

const cat = (id) => ({ 'fliks.tvdb': ['1.0.2'], 'fliks.tmdb': ['1.5.0'] })[id] ?? null;

test('flags a release newer than the catalog, ignores skipped intermediates and unknown folders', () => {
  const tags = ['tvdb-v1.1.0', 'tvdb-v1.3.0', 'tmdb-v1.2.0', 'tmdb-v1.5.0', 'xtask-v0.1.0', 'v1.0.0'];
  assert.deepEqual(missing(tags, cat), ['fliks.tvdb 1.3.0']);
});
