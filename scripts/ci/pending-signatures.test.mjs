import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pending } from './pending-signatures.mjs';

const url = (repo) => `https://github.com/fliks-app/${repo}/releases/download/t/a.fkplugin`;

test('only zeroed entries of the committed manifest released from fliks-app/plugins are pending', () => {
  const zeros = '0'.repeat(64);
  assert.deepEqual(
    pending([
      { id: 'fliks.a', version: '1.0.0', sha256: zeros, zipUrl: url('plugins') },
      { id: 'fliks.b', version: '1.0.0', sha256: 'a'.repeat(64), zipUrl: url('plugins') },
      { id: 'fliks.c', version: '1.0.0', sha256: zeros, zipUrl: url('fk-plugin-c') },
      { id: 'fliks.d', version: '0.6.0', sha256: zeros, zipUrl: url('plugins') },
    ], { 'fliks.a': '1.0.0', 'fliks.b': '1.0.0', 'fliks.c': '1.0.0', 'fliks.d': '1.0.2' }),
    [{ pluginId: 'fliks.a', version: '1.0.0' }],
  );
});
