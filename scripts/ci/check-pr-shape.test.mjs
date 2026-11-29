// The gate exists so a checksum an installed plugin verified against cannot be swapped
// underneath it. Both directions are pinned: what it must refuse, and what publishing needs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { violationsIn } from './check-pr-shape.mjs';

test('a legitimate release adds a version and rewrites the source it is built from', () => {
  const diff = [
    'A\tplugins/fliks.download/versions/0.1.7.json',
    'M\tplugins/fliks.download/src/plugin.js',
    'M\tplugins/fliks.download/src/plugin.json',
    'M\tplugins/fliks.download/README.md',
  ].join('\n');
  assert.deepEqual(violationsIn(diff), []);
});

test('VERDICT: refuses touching a published descriptor or archive, however it is touched', () => {
  const cases = [
    'M\tplugins/fliks.download/versions/0.9.0.json',
    'D\tplugins/fliks.download/dist/fliks.download-0.1.4.fkplugin',
    'R071\tplugins/fliks.download/versions/0.1.5.json\tplugins/fliks.download/versions/0.1.6.json',
  ];
  for (const line of cases) assert.equal(violationsIn(line).length, 1, line);
});

test('a rename away from a published descriptor is caught on its old path', () => {
  const [only] = violationsIn('R071\tplugins/x/versions/1.0.0.json\tplugins/x/versions/1.1.0.json');
  assert.match(only, /versions\/1\.0\.0\.json/);
});

test('retiring a whole plugin deletes its published versions together', () => {
  const diff = [
    'D\tplugins/fliks.webhooks/dist/fliks.webhooks-1.1.2.fkplugin',
    'D\tplugins/fliks.webhooks/versions/1.1.2.json',
    'D\tplugins/fliks.webhooks/src/plugin.json',
  ].join('\n');
  assert.deepEqual(violationsIn(diff, new Set(['fliks.webhooks'])), []);
  assert.equal(violationsIn(diff).length, 2, 'a plugin still present keeps every version');
});

test('a new wasm-era version must leave sha256 at zeros', () => {
  const line = 'A\tplugins/x/versions/1.0.0.json';
  const read = (sha) => () => JSON.stringify({ pluginApi: 3, sha256: sha });
  assert.deepEqual(violationsIn(line, new Set(), read('0'.repeat(64))), []);
  assert.match(violationsIn(line, new Set(), read('a'.repeat(64)))[0], /leave sha256 at zeros/);
});

test('resetting only the sha256 of a published descriptor to zeros is allowed, any other edit is not', () => {
  const line = 'M\tplugins/x/versions/1.0.0.json';
  const old = { id: 'x', pluginApi: 3, sha256: 'a'.repeat(64) };
  const at = (o) => () => JSON.stringify(o);
  const z = '0'.repeat(64);
  assert.deepEqual(violationsIn(line, new Set(), at({ ...old, sha256: z }), at(old)), []);
  assert.equal(violationsIn(line, new Set(), at({ ...old, sha256: 'b'.repeat(64) }), at(old)).length, 1);
  assert.equal(violationsIn(line, new Set(), at({ ...old, sha256: z, id: 'y' }), at(old)).length, 1);
  assert.equal(violationsIn(line, new Set(), at({ ...old, sha256: 'a'.repeat(64) }), at({ ...old, sha256: z })).length, 1);
});
