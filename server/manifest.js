import { USER_AGENT } from './config.js';
import { getDetail, getPackage, saveDetail, setModuleSystems } from './db.js';
import { fetchDetail } from './sync.js';

function addSystems(target, value) {
  const id = typeof value === 'string' ? value : value?.id;
  if (id && !target.includes(id)) target.push(id);
}

export function manifestSystems(manifest) {
  const ids = [];
  if (Array.isArray(manifest.systems)) manifest.systems.forEach((entry) => addSystems(ids, entry));
  if (Array.isArray(manifest.relationships?.systems)) manifest.relationships.systems.forEach((entry) => addSystems(ids, entry));
  if (typeof manifest.system === 'string') addSystems(ids, manifest.system);
  return ids;
}

export function capabilityFromManifest(manifest) {
  const compatibility = manifest.compatibility || {};
  const requires = (manifest.relationships?.requires || []).map((entry) => ({
    id: entry.id || null,
    type: entry.type || null,
    manifest: entry.manifest || null,
  }));
  return {
    core: {
      minimum: compatibility.minimum ?? null,
      verified: compatibility.verified ?? null,
      maximum: compatibility.maximum ?? null,
      source: 'manifest',
    },
    systems: manifestSystems(manifest).map((id) => ({ id, source: 'manifest' })),
    requires,
    protection: manifest.protected ? 'protected' : 'free',
    directInstall: Boolean(manifest.download) && !manifest.protected,
    purchaseUrl: null,
  };
}

export function downloadUrl(manifest, base) {
  const raw = typeof manifest.download === 'string' ? manifest.download : manifest.download?.url;
  if (!raw) return null;
  try { return new URL(raw, base).toString(); } catch { return null; }
}

export async function manifestUrlFor(key) {
  const pkg = getPackage(key);
  if (!pkg) throw new Error('Unknown package');
  let detail = getDetail(key);
  if (!detail?.manifestUrl) {
    try { detail = await fetchDetail(key, true); } catch { /* keep the cached value */ }
  }
  if (!detail?.manifestUrl) throw new Error(`No manifest URL found for ${pkg.name}`);
  return detail.manifestUrl;
}

export async function fetchManifest(key) {
  const url = await manifestUrlFor(key);
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Manifest HTTP ${response.status}`);
  const manifest = await response.json();
  const systems = manifestSystems(manifest);
  if (systems.length) setModuleSystems(key, systems, 'manifest');
  const capability = capabilityFromManifest(manifest);
  saveDetail(key, { capability, manifestFetchedAt: new Date().toISOString() });
  return {
    key,
    url,
    version: manifest.version || null,
    title: manifest.title || manifest.name || null,
    id: manifest.id || null,
    download: downloadUrl(manifest, url),
    protected: Boolean(manifest.protected),
    capability,
    systems,
  };
}
