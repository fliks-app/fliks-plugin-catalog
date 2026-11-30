// Hand-rolled structural validation of a submitted plugins/<id>/versions/<v>.json
// file, mirroring schema/plugin.schema.v0.json. Deliberately not ajv (or any
// dependency) — this repo ships zero, and the check set is small enough that a
// schema-validator library would cost more than it saves.
import { isDeepStrictEqual } from 'node:util';
import { projectManifest } from './entry-manifest.mjs';
import { isValidSemver, hasMandatoryUpperBound } from './semver-lite.mjs';

const ID_PATTERN = /^[a-z][a-z0-9]*(\.[a-z0-9]+)*$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
// pluginApi 2 process archives are assets of a plugin repo's v<version> or <folder>-v<version> release.
const RELEASE_ASSET_URL = /^https:\/\/github\.com\/fliks-app\/[^/]+\/releases\/download\/([^/]+)\/([^/]+)$/;
const isReleaseTag = (tag, version) => {
  const suffix = `-v${version}`;
  return tag === `v${version}` || (tag?.endsWith(suffix) && /^[a-z0-9][a-z0-9-]*$/.test(tag.slice(0, -suffix.length)));
};
export const REQUIRED_FIELDS = [
  'id',
  'name',
  'description',
  'author',
  'kind',
  'version',
  'pluginApi',
  'fliks',
  'zipUrl',
  'sha256',
];

/** Accepted but not required: no logo renders none; `manifest` is written by Package plugin once the archive is signed. */
export const OPTIONAL_FIELDS = ['logo', 'manifest'];

const isRecord = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The rows of the client's installed-plugins page (`categories.json`). */
export const CATEGORIES = ['metadata', 'download', 'notifications', 'other'];

/** `categories.json` against the plugin ids the catalog builds: every value known, no stray id. */
export function validateCategories(categories, pluginIds) {
  const errors = [];
  for (const [id, category] of Object.entries(categories)) {
    if (!pluginIds.includes(id)) errors.push(`categories.json: "${id}" is no plugin of this catalog`);
    if (!CATEGORIES.includes(category)) {
      errors.push(`categories.json: "${id}" must be one of ${CATEGORIES.join(', ')} (got ${JSON.stringify(category)})`);
    }
  }
  return errors;
}

/** @returns {{ ok: true } | { ok: false, errors: string[] }} */
export function validateEntry(entry) {
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    return { ok: false, errors: ['entry must be a JSON object'] };
  }

  const errors = [];
  for (const key of Object.keys(entry)) {
    if (!REQUIRED_FIELDS.includes(key) && !OPTIONAL_FIELDS.includes(key)) errors.push(`unknown field "${key}"`);
  }
  for (const field of REQUIRED_FIELDS) {
    if (!(field in entry)) errors.push(`missing required field "${field}"`);
  }
  if (errors.length > 0) return { ok: false, errors };

  if (typeof entry.id !== 'string' || !ID_PATTERN.test(entry.id)) {
    errors.push(`"id" must match ${ID_PATTERN} (got ${JSON.stringify(entry.id)})`);
  }
  if (typeof entry.name !== 'string' || entry.name.length === 0) {
    errors.push('"name" must be a non-empty string');
  }
  if (typeof entry.description !== 'string' || entry.description.length === 0) {
    errors.push('"description" must be a non-empty string');
  }
  if (typeof entry.author !== 'string' || entry.author.length === 0) {
    errors.push('"author" must be a non-empty string');
  }
  if (entry.kind !== 'data' && entry.kind !== 'process') {
    errors.push(`"kind" must be "data" or "process" (got ${JSON.stringify(entry.kind)})`);
  }
  if (!isValidSemver(entry.version)) {
    errors.push(`"version" must be a valid semver, e.g. "1.2.3" (got ${JSON.stringify(entry.version)})`);
  }
  if (!Number.isInteger(entry.pluginApi) || entry.pluginApi < 0) {
    errors.push(`"pluginApi" must be a non-negative integer (got ${JSON.stringify(entry.pluginApi)})`);
  }
  if (!hasMandatoryUpperBound(entry.fliks)) {
    errors.push(
      `"fliks" must be a semver range with a mandatory upper bound, e.g. ">=2.1.0 <3.0.0" (got ${JSON.stringify(entry.fliks)})`,
    );
  }
  if (typeof entry.zipUrl !== 'string' || !/^https:\/\//.test(entry.zipUrl)) {
    errors.push('"zipUrl" must be an https URL');
  }
  if (entry.pluginApi >= 2 && entry.kind === 'process' && typeof entry.zipUrl === 'string' && /^https:\/\//.test(entry.zipUrl)) {
    const [, tag, asset] = RELEASE_ASSET_URL.exec(entry.zipUrl) ?? [];
    if (!isReleaseTag(tag, entry.version) || asset !== `${entry.id}-${entry.version}.fkplugin`) {
      errors.push(
        `"zipUrl" for a pluginApi ${entry.pluginApi} process plugin must be the GitHub Release asset ` +
          `https://github.com/fliks-app/<repo>/releases/download/[<folder>-]v${entry.version}/${entry.id}-${entry.version}.fkplugin`,
      );
    }
  }
  if ('logo' in entry && (typeof entry.logo !== 'string' || !/^https:\/\//.test(entry.logo))) {
    errors.push('"logo" must be an https URL');
  }
  if ('manifest' in entry) {
    if (!isRecord(entry.manifest)) {
      errors.push('"manifest" must be an object (the capabilities() projection of plugin.json)');
    } else {
      for (const k of ['id', 'version', 'kind', 'pluginApi', 'fliks']) {
        if (entry.manifest[k] !== entry[k]) {
          errors.push(`"manifest.${k}" ${JSON.stringify(entry.manifest[k])} must equal "${k}" ${JSON.stringify(entry[k])}`);
        }
      }
      if (!isDeepStrictEqual(projectManifest(entry.manifest), entry.manifest)) {
        errors.push('"manifest" must be exactly the capabilities() projection of plugin.json (see lib/entry-manifest.mjs): no unknown keys');
      }
    }
  }
  if (typeof entry.sha256 !== 'string' || !SHA256_PATTERN.test(entry.sha256)) {
    errors.push('"sha256" must be 64 lowercase hex characters');
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true };
}
