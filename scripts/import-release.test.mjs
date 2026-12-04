import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildPluginZip } from './package-plugin.mjs';
import { describeChange, importRelease } from './import-release.mjs';

const manifest = (over = {}) => ({
  id: 'fliks.x', version: '1.1.0', kind: 'process', pluginApi: 3, fliks: '>=7.4.0 <8.0.0',
  name: 'X2', description: 'new', scopes: ['library.read'], files: {}, ...over,
});
const prevEntry = {
  id: 'fliks.x', name: 'X', description: 'old', author: 'Fliks', kind: 'process', version: '1.0.0', pluginApi: 3,
  fliks: '>=7.0.0 <8.0.0', zipUrl: 'u', sha256: 'a'.repeat(64),
  manifest: { id: 'fliks.x', version: '1.0.0', kind: 'process', pluginApi: 3, fliks: '>=7.0.0 <8.0.0', scopes: [] },
};

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'import-'));
  mkdirSync(join(root, 'plugins/fliks.x/versions'), { recursive: true });
  writeFileSync(join(root, 'plugins/fliks.x/versions/1.0.0.json'), JSON.stringify(prevEntry));
  return root;
}
const archive = (bytes) =>
  buildPluginZip([{ name: 'plugin.json', content: bytes }, { name: 'plugin.wasm', content: Buffer.from('w') }, { name: 'logo.svg', content: Buffer.from('<svg/>') }]);

test('writes plugin.json byte for byte and an entry copied from the previous one', () => {
  const root = setup();
  const bytes = Buffer.from(JSON.stringify(manifest(), null, 4)); // unusual formatting must survive
  importRelease(root, 'fliks.x', '1.1.0', archive(bytes));
  assert.ok(readFileSync(join(root, 'plugins/fliks.x/src/plugin.json')).equals(bytes));
  const entry = JSON.parse(readFileSync(join(root, 'plugins/fliks.x/versions/1.1.0.json'), 'utf8'));
  assert.equal(entry.sha256, '0'.repeat(64));
  assert.equal(entry.author, 'Fliks');
  assert.equal(entry.name, 'X2');
  assert.equal(entry.zipUrl, 'https://github.com/fliks-app/plugins/releases/download/x-v1.1.0/fliks.x-1.1.0.fkplugin');
  assert.deepEqual(entry.manifest.scopes, ['library.read']);
  assert.equal(entry.manifest.files, undefined);
});

test('refuses a manifest that is not the requested release', () => {
  assert.throws(() => importRelease(setup(), 'fliks.x', '1.2.0', archive(Buffer.from(JSON.stringify(manifest())))), /expected fliks.x 1.2.0/);
});

test('flags permission and compatibility changes, notes a raised minimum', () => {
  const entry = { ...prevEntry, version: '1.1.0', manifest: { ...prevEntry.manifest, version: '1.1.0', fliks: '>=7.4.0 <8.0.0', scopes: ['a'], jobs: [{ name: 'j' }] } };
  const md = describeChange(entry, prevEntry);
  assert.match(md, /### fliks.x 1.0.0 -> 1.1.0/);
  assert.match(md, /⚠ `scopes`: \[\] -> \["a"\]/);
  assert.match(md, /⚠ `fliks`: .*minimum raised from 7.0.0 to 7.4.0/);
  assert.match(md, /^- `jobs`/m);
  assert.doesNotMatch(md, /⚠ `jobs`/);
  assert.match(describeChange(prevEntry, prevEntry), /No change/);
});
