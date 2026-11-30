// The version entry's `manifest`: plugin.json projected onto what Fliks' `capabilities()`
// (server/crates/plugin-manifest/src/manifest.rs) reads. It must follow that function when it changes.
const isRecord = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const pickKeys = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
const list = (v, key) => (Array.isArray(v) ? v.map((x) => (isRecord(x) ? pickKeys(x, [key]) : x)) : v);
const nonEmpty = (o) => (Object.keys(o).length > 0 ? o : undefined);

const SCALARS = ['id', 'version', 'kind', 'pluginApi', 'fliks', 'scopes', 'ingestRoots'];

/** Keys are present only when the source has them; anything else is dropped. */
export function projectManifest(m) {
  const out = pickKeys(m, SCALARS);
  const nested = {
    network: isRecord(m.network) && pickKeys(m.network, ['internal']),
    events: list(m.events, 'event'),
    jobs: list(m.jobs, 'name'),
    database: isRecord(m.database) && nonEmpty(pickKeys(m.database, ['coreRefs'])),
    provider:
      isRecord(m.provider) &&
      nonEmpty({
        ...(m.provider.namespaces !== undefined && { namespaces: list(m.provider.namespaces, 'name') }),
        ...(isRecord(m.provider.kinds) && { kinds: Object.fromEntries(Object.keys(m.provider.kinds).map((k) => [k, {}])) }),
      }),
    ui:
      isRecord(m.ui) &&
      nonEmpty({
        ...(m.ui.contributions !== undefined && { contributions: list(m.ui.contributions, 'slot') }),
        ...(m.ui.configPages !== undefined && { configPages: list(m.ui.configPages, 'id') }),
      }),
  };
  for (const [k, v] of Object.entries(nested)) if (v) out[k] = v;
  return out;
}
