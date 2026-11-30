// Reads fliks-app/plugins release tags (`<folder>-v<version>`, one per line) on stdin and fails when a
// plugin's newest release is newer than its newest catalog version. Folder `x` is plugin `fliks.x`.
import { readdirSync, existsSync } from 'node:fs';
import { compareSemver } from '../lib/semver-lite.mjs';

export function missing(tags, catalogVersions) {
  const newest = new Map();
  for (const tag of tags) {
    const m = /^([a-z0-9-]+)-v(\d+\.\d+\.\d+)$/.exec(tag);
    if (m && (!newest.has(m[1]) || compareSemver(m[2], newest.get(m[1])) > 0)) newest.set(m[1], m[2]);
  }
  return [...newest].filter(([folder, v]) => {
    const have = catalogVersions(`fliks.${folder}`);
    return have !== null && !have.some((x) => compareSemver(x, v) >= 0);
  }).map(([folder, v]) => `fliks.${folder} ${v}`);
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const tags = (await new Promise((r) => { let s = ''; process.stdin.on('data', (d) => (s += d)).on('end', () => r(s)); })).split('\n').filter(Boolean);
  const out = missing(tags, (id) => (existsSync(`plugins/${id}/versions`) ? readdirSync(`plugins/${id}/versions`).map((f) => f.slice(0, -5)) : null));
  for (const o of out) console.error(`::error::released but not in the catalog: ${o}`);
  process.exit(out.length ? 1 : 0);
}
