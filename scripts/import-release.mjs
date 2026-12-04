#!/usr/bin/env node
// Imports one fliks-app/plugins release into the catalog: commits the archive's plugin.json as
// plugins/<id>/src/plugin.json and writes plugins/<id>/versions/<version>.json with a zeroed sha256
// (publish.yml signs it). Prints the PR-body section: the manifest projection diff against the
// plugin's previous newest version.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPluginZip } from './package-plugin.mjs';
import { projectManifest } from './lib/entry-manifest.mjs';
import { compareSemver } from './lib/semver-lite.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ZEROS = '0'.repeat(64);
// Changes a reviewer must look at: they widen what the plugin may do or where it runs.
const FLAGGED = ['scopes', 'network', 'ingestRoots', 'database', 'pluginApi', 'fliks'];
const SHOWN = [...FLAGGED, 'events', 'jobs', 'provider', 'ui'];

const json = (v) => JSON.stringify(v) ?? 'none';
const minimum = (range) => /^>=\s*(\d+\.\d+\.\d+)/.exec(range ?? '')?.[1];

/** Markdown section for one release; `prev` is the previous newest entry, or undefined for a first one. */
export function describeChange(entry, prev) {
  const head = `### ${entry.id} ${prev ? `${prev.version} -> ` : ''}${entry.version}`;
  if (!prev) return `${head}\n\nNo previous version in the catalog.\n`;
  const before = prev.manifest ?? projectManifest(prev);
  const lines = [];
  for (const key of SHOWN) {
    if (JSON.stringify(before[key]) === JSON.stringify(entry.manifest[key])) continue;
    let note = '';
    const [lo, hi] = [minimum(before.fliks), minimum(entry.manifest.fliks)];
    if (key === 'fliks' && lo && hi && compareSemver(hi, lo) > 0) note = ` (minimum raised from ${lo} to ${hi})`;
    lines.push(`- ${FLAGGED.includes(key) ? '⚠ ' : ''}\`${key}\`: ${json(before[key])} -> ${json(entry.manifest[key])}${note}`);
  }
  return `${head}\n\n${lines.length ? lines.join('\n') : 'No change in the manifest projection.'}\n`;
}

/** Writes src/plugin.json and the new version entry under `root`; returns the PR-body section. */
export function importRelease(root, id, version, archive) {
  const manifestBytes = readPluginZip(archive).get('plugin.json');
  if (!manifestBytes) throw new Error('the archive has no plugin.json');
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  if (manifest.id !== id || manifest.version !== version) {
    throw new Error(`plugin.json is ${manifest.id} ${manifest.version}, expected ${id} ${version}`);
  }

  const versionsDir = join(root, 'plugins', id, 'versions');
  const known = existsSync(versionsDir) ? readdirSync(versionsDir).map((f) => f.slice(0, -5)) : [];
  if (known.includes(version)) throw new Error(`${id} ${version} is already in the catalog`);
  const prevVersion = known.sort(compareSemver).at(-1);
  if (!prevVersion) throw new Error(`${id} has no version to copy; add its first entry by hand`);
  const prev = JSON.parse(readFileSync(join(versionsDir, `${prevVersion}.json`), 'utf8'));

  const folder = id.replace(/^fliks\./, '');
  const entry = {
    ...prev,
    id: manifest.id,
    name: manifest.name,
    description: manifest.description,
    kind: manifest.kind,
    version,
    pluginApi: manifest.pluginApi,
    fliks: manifest.fliks,
    zipUrl: `https://github.com/fliks-app/plugins/releases/download/${folder}-v${version}/${id}-${version}.fkplugin`,
    sha256: ZEROS,
    manifest: projectManifest(manifest),
  };
  mkdirSync(join(root, 'plugins', id, 'src'), { recursive: true });
  writeFileSync(join(root, 'plugins', id, 'src', 'plugin.json'), manifestBytes);
  writeFileSync(join(versionsDir, `${version}.json`), JSON.stringify(entry, null, 2) + '\n');
  return describeChange(entry, prev);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [id, version, path] = process.argv.slice(2);
  if (!path) {
    console.error('usage: node scripts/import-release.mjs <pluginId> <version> <archive.fkplugin>');
    process.exit(2);
  }
  try {
    console.log(importRelease(ROOT, id, version, readFileSync(path)));
  } catch (err) {
    console.error(`import-release: ${err.message}`);
    process.exit(1);
  }
}
