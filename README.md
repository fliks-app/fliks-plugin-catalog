# fliks-plugin-catalog

This is a plugin repository (called a **source** in Fliks). It is the official,
PR-reviewed index of plugins a Fliks server can discover and install. It does not
contain plugin code — a plugin's code lives in its own repository (`fk-plugin-<name>`)
and is distributed as a signed ZIP; this repository only publishes a signed pointer
to it (a download URL and its checksum) plus the compatibility metadata Fliks needs
to decide whether that version is installable.

## Three nouns, on purpose

Fliks's plugin docs are careful to keep three words apart, because they name three
different things:

| Noun | Is | Lives |
|---|---|---|
| **source** | a URL an admin adds to their server; there can be several, this repo's published catalog is just the seeded first one | the `plugin_sources` table, and the word the admin UI uses |
| **catalog** | the signed JSON document served at a source's URL | `catalog.json` in this repo |
| **plugin repo** | the git repository holding one plugin's source code | `fk-plugin-<name>`, e.g. `fk-plugin-download` |

This repository *is* a plugin repo in the generic sense — hence the name above — but
inside Fliks itself it is only ever referred to as a **source**, and it holds a
**catalog**. Using "repository" for all three would make "the plugin repository
repository" a sentence someone eventually has to say out loud.

**One exception to "no plugin code lives here":** `plugins/<id>/src/` holds what this
org signs here. A `kind: "data"` plugin has no code, so that is its whole source: a
manifest and a logo, built and signed by `.github/workflows/package-plugin.yml` and
`scripts/package-plugin.mjs`. A wasm `process` plugin develops and releases in its own
`fk-plugin-<name>` repository; only its manifest and logo are committed here, and the
signed archive is the release's (see "WASM plugins" below).

## What's in here

```
catalog.json            generated — the signed index Fliks fetches
catalog.json.sig        generated — Ed25519 signature over catalog.json's exact bytes
schema/                 JSON Schema for a submitted plugins/*/versions/*.json file
COMPATIBILITY.md         pluginApi <-> Fliks core version table
categories.json         plugin id -> row of Fliks' plugins page (metadata, download,
                        notifications, other); a plugin left out is placed by its capabilities
keys/                   published Ed25519 public keys, one file per key id, never deleted
scripts/                the build/sign/verify pipeline (plain Node, no dependencies)
plugins/<id>/versions/<version>.json   one file per published plugin version
plugins/<id>/src/       source for a data-tier plugin owned by this org (see above)
plugins/<id>/dist/      generated — that source's signed .fkplugin, committed so
                        GitHub Pages serves it at a stable URL
```

`catalog.json` and `catalog.json.sig` are build artifacts produced by CI
(`.github/workflows/publish.yml`) on every push to `main`. They are not hand-edited,
and this repository does not ship a pre-signed one — a real signature needs the real
signing key, which lives only in this repo's `CATALOG_SIGNING_KEY` secret. See
`docs/key-rotation.md` for a full dry run of the signing pipeline against disposable
test keys.

## How a plugin gets in

1. Fork, and add exactly one new file: `plugins/<pluginId>/versions/<version>.json`.
   Never edit a version file that already exists — a published version's metadata is
   immutable; if something about it changes, publish a new version.
2. The file must validate against `schema/plugin.schema.v0.json`. Minimal example:

   ```json
   {
     "id": "fliks.download",
     "name": "Download & indexers",
     "description": "Torznab indexers, download clients and the acquisition queue.",
     "author": "Fliks",
     "kind": "process",
     "version": "1.0.0",
     "pluginApi": 2,
     "fliks": ">=5.0.0 <6.0.0",
     "zipUrl": "https://github.com/fliks-app/fk-plugin-download/releases/download/v1.0.0/fliks.download-1.0.0.fkplugin",
     "sha256": "<sha256 of that exact zip, lowercase hex>"
   }
   ```

   Do not write `manifest` by hand: `Package plugin` adds it (see below). It is `plugin.json`
   projected onto what Fliks' `capabilities()` reads (`scripts/lib/entry-manifest.mjs`: `id`,
   `version`, `kind`, `pluginApi`, `fliks`, `scopes`, `ingestRoots`, `network`, `events[].event`,
   `jobs[].name`, `database.coreRefs`, `provider.namespaces[].name` and `provider.kinds` keys,
   `ui.contributions[].slot`, `ui.configPages[].id`), so the admin shows a plugin's permissions
   before it is installed. The projection mirrors `capabilities()` in
   `server/crates/plugin-manifest/src/manifest.rs` and must follow it when that changes. No other
   key is accepted; `id`, `version`, `kind`, `pluginApi` and `fliks` must equal the entry's.

   For `pluginApi` 2 and above, PR shape refuses a new version whose `sha256` is not all zeros:
   leave it at zeros, `Package plugin` signs the archive and records the real checksum.

   `author` and `kind` must be identical across every version of the same plugin `id`.
   The catalog carries one `name` and `description` per plugin, taken from its newest
   published version, so a rename shows once that version is signed.
3. Open a PR. `.github/workflows/validate-pr.yml` runs the cheapest checks first —
   PR shape, schema, `pluginApi` present in `COMPATIBILITY.md`, a mandatory `fliks`
   upper bound, deterministic regeneration — and refuses long before it would need to
   download your archive.
4. A maintainer reviews and merges. `.github/workflows/publish.yml` regenerates
   `catalog.json`, signs it, and republishes to GitHub Pages. No separate release
   step.

`pluginApi` is currently **2** (WASM components) — see `COMPATIBILITY.md` for what that
maps to on the core side.

## WASM plugins (`pluginApi` 2)

A `kind: "process"` plugin with `runtime: "wasm"` ships `plugin.wasm` (a component),
`plugin.json`, `plugin.json.sig` and a logo, within the host's caps (32 MiB per entry, 48 MiB
uncompressed, 33 MiB archive). Its code stays in the `fliks-app/plugins` monorepo (or a
`fk-plugin-<name>` repo), whose `<folder>-v<version>` (or `v<version>`) release publishes one
asset, the unsigned `<id>-<version>.fkplugin` built and verified by `cargo xtask package`.

A release is published by a PR that adds two files, both reviewed:

- `plugins/<id>/src/plugin.json`, the manifest inside that archive. Its `files` map holds
  the sha256 of `plugin.wasm` and of the logo, so it pins every byte the catalog key signs.
- `plugins/<id>/versions/<version>.json`, with `zipUrl` set to
  `https://github.com/fliks-app/<repo>/releases/download/<tag>/<id>-<version>.fkplugin` (`<tag>` is
  `v<version>`, or `<folder>-v<version>` for the `fliks-app/plugins` monorepo) and a
  zeroed `sha256` (held back from the catalog). Its `id`, `version`, `kind`, `pluginApi` and
  `fliks` must equal the manifest's.

### Automatic PRs

For the `fliks-app/plugins` monorepo (folder `x` is plugin `fliks.x`) nobody writes those files:
`.github/workflows/sync-releases.yml` does, daily, on demand and when the monorepo's release workflow
sends a `plugin-released` dispatch. Per plugin it takes the newest release that is newer than the
catalog's newest version and already carries its `.fkplugin`, and runs
`node scripts/import-release.mjs <id> <version> <archive>`: it writes the archive's `plugin.json`
byte for byte, copies the previous entry with the manifest's metadata and a zeroed `sha256`, and
prints the PR-body section, the projection diff against the previous version with a warning marker on
a change of `scopes`, `network`, `ingestRoots`, `database`, `pluginApi` or `fliks`.

Two kinds of PR, each on a fixed branch rebuilt from `main` and force-pushed on every run:
`auto/publish` (every non-major bump in one PR) and `auto/publish-major-<id>` (one per plugin whose
major changes). A PR with nothing left to publish is closed and its branch deleted. The workflow never
merges: a maintainer reads the diff and merges, then `publish.yml` signs every entry still at a zeroed
`sha256` (it calls `Package plugin` for each) before it regenerates and signs `catalog.json`.

Doing it by hand stays possible: add the two files in a PR as above, and once merged `publish.yml`
signs it, or run `Package plugin` with `pluginId` and `version` yourself.

`Package plugin` downloads the archive from the release and refuses it unless it is a store-only zip
of `plugin.json`, `plugin.wasm` and a logo whose `plugin.json` is byte-identical to the committed one.
It then checks the manifest, `files` and logo as the host does at install, signs, replaces the asset
on the same release with the signed `.fkplugin` and records its sha256 and the entry's `manifest` (the
projection above; packaging refuses an entry whose `manifest` differs from the archive's). A re-run
can only reproduce the recorded archive. Nothing is stored under `dist/` (older archives stay). A
`pluginApi` 2 data plugin keeps the in-repo `src/` and Pages path. The sha256 and the signature remain
the install gate.

### Secrets

- `PLUGIN_REPO_TOKEN`: a fine-grained token with `Contents: read and write` on `fliks-app/plugins` and
  the `fk-plugin-*` repos (it replaces the signed asset on a release), plus `Contents: read and write`
  and `Pull requests: read and write` on this repository (`sync-releases` pushes the `auto/*` branches
  and manages their PRs; a PR opened with `GITHUB_TOKEN` would not trigger `validate-pr`). Archive
  downloads in `Package plugin` use `GITHUB_TOKEN`.
- `CATALOG_SIGNING_KEY`, as before.
- In `fliks-app/plugins`: `CATALOG_DISPATCH_TOKEN`, `Contents: read and write` on this repository, to
  send the `plugin-released` dispatch. Without it the daily run still catches every release.

## Why "no dependencies"

Every script here is plain Node (`node:crypto`, `node:fs`, `node:path` — nothing
else). There is no `package.json` and nothing to `npm install`. A registry that
gatekeeps supply-chain risk for every other plugin should not import its own.
