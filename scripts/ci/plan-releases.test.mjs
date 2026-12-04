import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planReleases } from './plan-releases.mjs';

const rel = (tag, extra = {}) => {
  const [, folder, v] = /^(.+)-v(.+)$/.exec(tag);
  return { tag_name: tag, draft: false, prerelease: false, assets: [`fliks.${folder}-${v}.fkplugin`], ...extra };
};
const catalog = (id) => ({ 'fliks.tmdb': ['1.5.0', '1.7.0'], 'fliks.tvdb': ['1.0.2'], 'fliks.notify': ['2.0.0'] })[id] ?? null;

test('keeps the newest importable release per plugin and splits major bumps', () => {
  const groups = planReleases(
    [
      rel('tmdb-v1.7.0'), // already catalogued
      rel('tmdb-v1.8.0'),
      rel('tmdb-v1.9.0', { assets: [] }), // asset not uploaded yet: 1.8.0 wins
      rel('tvdb-v1.1.0'),
      rel('tvdb-v1.1.1', { draft: true }),
      rel('notify-v3.0.0'),
      rel('xtask-v0.1.0'), // not catalogued
    ],
    catalog,
  );
  assert.deepEqual(groups.map((g) => [g.branch, g.title]), [
    ['auto/publish-major-fliks.notify', 'chore(catalog): publish fliks.notify 3.0.0'],
    ['auto/publish', 'chore(catalog): publish fliks.tmdb 1.8.0, fliks.tvdb 1.1.0'],
  ]);
  assert.equal(groups[1].items[0].asset, 'fliks.tmdb-1.8.0.fkplugin');
});

test('nothing pending gives no group', () => {
  assert.deepEqual(planReleases([rel('tmdb-v1.7.0')], catalog), []);
});
