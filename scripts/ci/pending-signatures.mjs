#!/usr/bin/env node
// Prints the `Package plugin` matrix: every version entry still holding the zeroed sha256 whose archive
// is a fliks-app/plugins release asset and whose version is the committed plugin.json's (the only ones
// Package plugin can sign: it checks the archive's manifest against that file).
import { readdirSync, readFileSync } from 'node:fs';

const ZEROS = '0'.repeat(64);

export function pending(entries, current) {
  return entries
    .filter((e) => e.sha256 === ZEROS && e.zipUrl.startsWith('https://github.com/fliks-app/plugins/releases/download/'))
    .filter((e) => current[e.id] === e.version)
    .map((e) => ({ pluginId: e.id, version: e.version }));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const entries = readdirSync('plugins').flatMap((id) =>
    readdirSync(`plugins/${id}/versions`).map((f) => JSON.parse(readFileSync(`plugins/${id}/versions/${f}`, 'utf8'))),
  );
  const current = {};
  for (const id of readdirSync('plugins')) {
    try {
      current[id] = JSON.parse(readFileSync(`plugins/${id}/src/plugin.json`, 'utf8')).version;
    } catch {}
  }
  console.log(JSON.stringify(pending(entries, current)));
}
