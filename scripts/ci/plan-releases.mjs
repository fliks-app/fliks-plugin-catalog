#!/usr/bin/env node
// Reads fliks-app/plugins releases (one JSON object per line: tag_name, draft, prerelease, assets[] names)
// on stdin and prints the PR groups to open: `auto/publish` for every non-major bump, one
// `auto/publish-major-<id>` per plugin whose major changes. Folder `x` is plugin `fliks.x`; a plugin
// with no versions in the catalog is never imported.
import { existsSync, readdirSync } from 'node:fs';
import { compareSemver } from '../lib/semver-lite.mjs';

const major = (v) => v.split('.')[0];

/** `catalogVersions(id)`: the catalog's versions of a plugin, or null when it is not catalogued. */
export function planReleases(releases, catalogVersions) {
  const newest = new Map();
  for (const r of releases) {
    const m = /^([a-z0-9-]+)-v(\d+\.\d+\.\d+)$/.exec(r.tag_name);
    if (!m || r.draft || r.prerelease) continue;
    const [, folder, version] = m;
    const id = `fliks.${folder}`;
    if (!r.assets.includes(`${id}-${version}.fkplugin`)) continue;
    const have = catalogVersions(id);
    if (!have?.length) continue;
    const top = have.reduce((a, b) => (compareSemver(a, b) >= 0 ? a : b));
    if (compareSemver(version, top) <= 0) continue;
    if (!newest.has(id) || compareSemver(version, newest.get(id).version) > 0) {
      newest.set(id, { id, version, tag: r.tag_name, asset: `${id}-${version}.fkplugin`, major: major(version) !== major(top) });
    }
  }
  const groups = new Map();
  for (const item of [...newest.values()].sort((a, b) => a.id.localeCompare(b.id))) {
    const branch = item.major ? `auto/publish-major-${item.id}` : 'auto/publish';
    groups.set(branch, [...(groups.get(branch) ?? []), item]);
  }
  return [...groups].map(([branch, items]) => ({
    branch,
    title: `chore(catalog): publish ${items.map((i) => `${i.id} ${i.version}`).join(', ')}`,
    items,
  }));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const releases = input.split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const versions = (id) => (existsSync(`plugins/${id}/versions`) ? readdirSync(`plugins/${id}/versions`).map((f) => f.slice(0, -5)) : null);
  console.log(JSON.stringify(planReleases(releases, versions)));
}
