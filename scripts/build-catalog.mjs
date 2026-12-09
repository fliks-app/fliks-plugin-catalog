#!/usr/bin/env node
// Walks plugins/*/versions/*.json, validates each, and writes catalog.json in the
// shape backend/src/modules/plugins/catalog/catalog.ts's parseCatalogDocument
// accepts. Key order and sort order are fixed so an unchanged input tree and an unchanged
// SOURCE_DATE_EPOCH produce byte-identical output — see docs/key-rotation.md for the determinism proof.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCategories, validateEntry } from './lib/validate-entry.mjs';
import { compareSemver } from './lib/semver-lite.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PLUGINS_DIR = join(ROOT, 'plugins');
const OUT_FILE = join(ROOT, 'catalog.json');
/** Plugin id to the row of the client's installed-plugins page; optional per plugin. */
const CATEGORIES_FILE = join(ROOT, 'categories.json');

/**
 * What a descriptor carries between being committed and the packaging workflow signing its
 * archive. Publishing it anyway served an installable version whose checksum matched nothing,
 * and an installer that cached the catalog in that window kept failing the check until its next
 * refresh. It is a placeholder, not a checksum, so the version is held back until its archive
 * exists.
 */
const PLACEHOLDER_SHA256 = '0'.repeat(64);

/** Exported for `build-catalog.test.mjs`: the rule is the comparison, not the loop around it. */
export function isPlaceholderChecksum(sha256) {
  return sha256 === PLACEHOLDER_SHA256;
}

/** Exported for `build-catalog.test.mjs`: a rename shows from the newest published version on. */
export function newestEntry(entries) {
  return entries.reduce((a, b) => (compareSemver(a.version, b.version) >= 0 ? a : b));
}

/**
 * The signed generation time: a host refuses a catalog older than the one it cached, which is what
 * stops a replay of an earlier signed document. SOURCE_DATE_EPOCH pins it for reproducible builds.
 * Exported for `build-catalog.test.mjs`.
 */
export function generatedAt(env = process.env, now = new Date()) {
  const epoch = env.SOURCE_DATE_EPOCH;
  if (epoch === undefined || epoch === '') return now.toISOString();
  if (!/^\d+$/.test(epoch)) throw new Error(`SOURCE_DATE_EPOCH must be whole seconds, got ${JSON.stringify(epoch)}`);
  return new Date(Number(epoch) * 1000).toISOString();
}

/** @returns {{ path: string, pluginDir: string }[]} */
function listVersionFiles() {
  if (!existsSync(PLUGINS_DIR)) return [];
  const found = [];
  for (const pluginDir of readdirSync(PLUGINS_DIR, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (!pluginDir.isDirectory()) continue;
    const versionsDir = join(PLUGINS_DIR, pluginDir.name, 'versions');
    if (!existsSync(versionsDir)) continue;
    for (const file of readdirSync(versionsDir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (file.isFile() && file.name.endsWith('.json')) {
        found.push({ path: join(versionsDir, file.name), pluginDir: pluginDir.name });
      }
    }
  }
  return found;
}

function main() {
  const errors = [];
  /** @type {Map<string, any[]>} */
  const byId = new Map();
  // Held-back entries count too: a first version can declare its category before it is signed.
  const knownIds = new Set();

  for (const { path, pluginDir } of listVersionFiles()) {
    const relPath = `plugins/${pluginDir}/versions/${path.split('/').pop()}`;
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(path, 'utf8'));
    } catch (err) {
      errors.push(`${relPath}: invalid JSON (${err.message})`);
      continue;
    }
    const result = validateEntry(parsed);
    if (!result.ok) {
      for (const e of result.errors) errors.push(`${relPath}: ${e}`);
      continue;
    }
    if (parsed.id !== pluginDir) {
      errors.push(`${relPath}: "id" (${JSON.stringify(parsed.id)}) must match its directory name "${pluginDir}"`);
      continue;
    }
    const expectedFile = `${parsed.version}.json`;
    if (path.split('/').pop() !== expectedFile) {
      errors.push(`${relPath}: "version" (${JSON.stringify(parsed.version)}) must match the filename "${expectedFile}"`);
      continue;
    }
    knownIds.add(parsed.id);
    if (isPlaceholderChecksum(parsed.sha256)) {
      console.log(`${relPath}: held back — awaiting its signed archive`);
      continue;
    }
    const list = byId.get(parsed.id) ?? [];
    list.push(parsed);
    byId.set(parsed.id, list);
  }

  const pluginIds = [...byId.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const plugins = [];
  const categories = existsSync(CATEGORIES_FILE) ? JSON.parse(readFileSync(CATEGORIES_FILE, 'utf8')) : {};
  errors.push(...validateCategories(categories, [...knownIds]));

  for (const id of pluginIds) {
    const entries = byId.get(id);
    for (const field of ['author', 'kind', 'logo']) {
      // A version without a logo (wasm archives carry their own) does not contradict one that has it.
      const values = new Set(entries.map((e) => e[field]).filter((v) => field !== 'logo' || v !== undefined));
      if (values.size > 1) {
        errors.push(`plugin "${id}": "${field}" differs across versions (${[...values].map((v) => JSON.stringify(v)).join(' vs ')})`);
      }
    }
    const versionValues = new Set(entries.map((e) => e.version));
    if (versionValues.size !== entries.length) {
      errors.push(`plugin "${id}": duplicate "version" across submitted files`);
    }

    const sorted = [...entries].sort((a, b) => compareSemver(a.version, b.version));
    plugins.push({
      id,
      name: newestEntry(entries).name,
      description: newestEntry(entries).description,
      author: entries[0].author,
      kind: entries[0].kind,
      // Plugin-level, not per-version: the card shows one logo whichever version it offers.
      ...(entries.find((e) => e.logo) ? { logo: entries.find((e) => e.logo).logo } : {}),
      ...(categories[id] ? { category: categories[id] } : {}),
      versions: sorted.map((e) => ({
        version: e.version,
        pluginApi: e.pluginApi,
        fliks: e.fliks,
        zipUrl: e.zipUrl,
        sha256: e.sha256,
        ...(e.manifest ? { manifest: e.manifest } : {}),
      })),
    });
  }

  if (errors.length > 0) {
    console.error(`build-catalog: ${errors.length} error(s):\n${errors.map((e) => `  - ${e}`).join('\n')}`);
    process.exit(1);
  }

  const document = { generatedAt: generatedAt(), plugins };
  writeFileSync(OUT_FILE, JSON.stringify(document, null, 2) + '\n', 'utf8');
  const versionCount = plugins.reduce((n, p) => n + p.versions.length, 0);
  console.log(`wrote ${OUT_FILE} (${plugins.length} plugin${plugins.length === 1 ? '' : 's'}, ${versionCount} version(s))`);
}

// Guarded so importing this module — `build-catalog.test.mjs` does — cannot rewrite catalog.json
// as a side effect. Same shape as `check-pr-shape.mjs`.
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
