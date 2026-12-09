import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { DATA_DIR, USER_AGENT } from './config.js';
import { getDb, getDetail, getLocalModules, listUpdateHistory, recordUpdate } from './db.js';
import { dataPath, scanLocalInstall } from './local-foundry.js';
import { fetchManifest } from './manifest.js';

const UPDATE_DIR = path.join(DATA_DIR, 'updates');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');

function parts(version) {
  return String(version || '').replace(/^v/i, '').split(/[.\-_]/).map((piece) => (/^\d+$/.test(piece) ? Number(piece) : piece));
}

export function compareVersions(left, right) {
  const a = parts(left);
  const b = parts(right);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    if (a[index] === undefined) return -1;
    if (b[index] === undefined) return 1;
    if (a[index] === b[index]) continue;
    if (typeof a[index] === 'number' && typeof b[index] === 'number') return a[index] < b[index] ? -1 : 1;
    return String(a[index]) < String(b[index]) ? -1 : 1;
  }
  return 0;
}

function dedupeLocalModules(rows) {
  const byKey = new Map();
  for (const local of rows) {
    const current = byKey.get(local.package_key);
    if (!current) { byKey.set(local.package_key, local); continue; }
    const preferLocal = current.remote && local.source !== 'remote';
    const preferNewer = current.source === local.source && compareVersions(local.version, current.version) > 0;
    if (preferLocal || preferNewer) byKey.set(local.package_key, local);
  }
  return [...byKey.values()];
}

function normalizeTitle(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function availableUpdates() {
  const db = getDb();
  const updates = [];
  const storeRows = db.prepare('SELECT slug, title, url FROM store_products').all();
  const storeByTitle = new Map(storeRows.map((row) => [normalizeTitle(row.title), row.url]).filter(([key]) => key));
  for (const local of dedupeLocalModules(getLocalModules())) {
    const pkg = db.prepare('SELECT name, slug, version, updated_at, source_url FROM packages WHERE key = ?').get(local.package_key);
    const ignored = db.prepare('SELECT ignore_updates FROM user_state WHERE package_key = ?').get(local.package_key);
    if (!pkg || !local.version || !pkg.version || ignored?.ignore_updates) continue;
    const detail = getDetail(local.package_key);
    if (compareVersions(local.version, pkg.version) >= 0) continue;
    const post = db.prepare('SELECT url FROM patreon_posts WHERE package_key = ? ORDER BY published_at DESC LIMIT 1').get(local.package_key);
    const store = db.prepare('SELECT url FROM store_products WHERE key = ? OR slug = ? LIMIT 1').get(`store:${pkg.slug}`, pkg.slug)
      || storeByTitle.get(normalizeTitle(pkg.name));
    const purchaseUrl = detail?.purchaseUrl || null;
    let protectedSource = null;
    let sourceUrl = pkg.source_url;
    if (post?.url) { protectedSource = 'patreon'; sourceUrl = post.url; }
    else if (store?.url) { protectedSource = 'store'; sourceUrl = store.url; }
    else if (/patreon\.com/i.test(purchaseUrl || '')) { protectedSource = 'patreon'; sourceUrl = purchaseUrl; }
    else if (/foundryvtt\.store/i.test(purchaseUrl || '')) { protectedSource = 'store'; sourceUrl = purchaseUrl; }
    updates.push({
      key: local.package_key,
      name: pkg.name || local.title,
      localId: local.id,
      installedVersion: local.version,
      catalogVersion: pkg.version,
      catalogUpdatedAt: pkg.updated_at,
      sourceUrl,
      remote: local.source === 'remote',
      protected: detail?.capability?.protection === 'protected',
      protectedSource,
    });
  }
  return updates.sort((a, b) => Date.parse(b.catalogUpdatedAt || 0) - Date.parse(a.catalogUpdatedAt || 0));
}

function safeName(key) {
  return key.replace(/[^a-zA-Z0-9._-]/g, '_');
}

function insideData(folder) {
  const root = path.resolve(dataPath());
  const target = path.resolve(folder);
  return target === root || target.startsWith(root + path.sep);
}

function findModuleDir(root, expectedId) {
  if (fs.existsSync(path.join(root, 'module.json'))) return root;
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = path.join(root, entry.name);
    const manifestPath = path.join(candidate, 'module.json');
    if (!fs.existsSync(manifestPath)) continue;
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, ''));
      if (!expectedId || String(manifest.id).toLowerCase() === String(expectedId).toLowerCase()) return candidate;
    } catch { /* try the next folder */ }
  }
  throw new Error('No matching module.json found in the downloaded archive');
}

export async function applyUpdates(keys, { dryRun = false } = {}) {
  fs.mkdirSync(UPDATE_DIR, { recursive: true });
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const results = [];
  const localModules = dedupeLocalModules(getLocalModules());

  for (const key of keys) {
    const local = localModules.find((row) => row.package_key === key);
    if (!local) { results.push({ key, status: 'error', code: 'not_installed', error: 'Local module not found' }); continue; }
    if (local.source === 'remote') { results.push({ key, status: 'error', code: 'remote', error: 'Remote installs must be updated in the Foundry UI' }); continue; }
    if (!insideData(local.folder)) { results.push({ key, status: 'error', code: 'invalid_path', error: 'Local folder is outside the Foundry data path' }); continue; }

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    let manifest;
    try {
      manifest = await fetchManifest(key);
    } catch (error) {
      results.push({ key, status: 'error', code: 'manifest', error: error.message });
      continue;
    }

    const plan = {
      key,
      name: local.title,
      fromVersion: local.version,
      toVersion: manifest.version,
      manifestUrl: manifest.url,
      downloadUrl: manifest.download,
      systems: manifest.systems,
    };

    if (dryRun) { results.push({ ...plan, status: 'planned' }); continue; }
    if (manifest.protected || !manifest.download) {
      results.push({ ...plan, status: 'error', code: manifest.protected ? 'protected' : 'no_download', error: manifest.protected
        ? 'Protected content'
        : 'No public download' });
      continue;
    }

    const target = path.join(UPDATE_DIR, `${safeName(key)}-${stamp}`);
    try {
      const response = await fetch(manifest.download, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(120000),
      });
      if (!response.ok) throw new Error(`Download HTTP ${response.status}`);
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length > 150 * 1024 * 1024) throw new Error('Update archive is larger than 150 MB');
      const zipPath = `${target}.zip`;
      fs.writeFileSync(zipPath, buffer);
      const extraction = `${target}-extracted`;
      fs.mkdirSync(extraction, { recursive: true });
      new AdmZip(zipPath).extractAllTo(extraction, true);
      const newDir = findModuleDir(extraction, local.id);

      const backup = path.join(BACKUP_DIR, safeName(local.id), `${local.version || 'unknown'}-${stamp}`);
      fs.mkdirSync(path.dirname(backup), { recursive: true });
      fs.cpSync(local.folder, backup, { recursive: true });

      const stash = `${local.folder}.radar-stash-${stamp}`;
      fs.renameSync(local.folder, stash);
      try {
        fs.cpSync(newDir, local.folder, { recursive: true });
      } catch (error) {
        fs.renameSync(stash, local.folder);
        throw error;
      }
      fs.rmSync(stash, { recursive: true, force: true });
      fs.rmSync(zipPath, { force: true });
      fs.rmSync(extraction, { recursive: true, force: true });

      recordUpdate({
        packageKey: key,
        fromVersion: local.version,
        toVersion: manifest.version,
        manifestUrl: manifest.url,
        downloadUrl: manifest.download,
        backupPath: backup,
        status: 'done',
      });
      results.push({ ...plan, status: 'done', backupPath: backup });
    } catch (error) {
      recordUpdate({
        packageKey: key,
        fromVersion: local.version,
        toVersion: manifest.version,
        manifestUrl: manifest.url,
        downloadUrl: manifest.download,
        status: 'failed',
        error: error.message,
      });
      results.push({ ...plan, status: 'error', code: 'download_failed', error: error.message });
    }
  }

  if (keys.length && !dryRun) scanLocalInstall();
  return results;
}

export function rollbackUpdate(historyId) {
  const row = getDb().prepare('SELECT * FROM update_history WHERE id = ?').get(Number(historyId));
  if (!row) throw new Error('Update record not found');
  if (row.status !== 'done' || !row.backup_path || !fs.existsSync(row.backup_path)) throw new Error('No usable backup for this update');
  const local = getLocalModules().find((module) => module.package_key === row.package_key);
  if (!local || !insideData(local.folder)) throw new Error('Local module folder not found');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const stash = `${local.folder}.radar-stash-${stamp}`;
  fs.renameSync(local.folder, stash);
  try {
    fs.cpSync(row.backup_path, local.folder, { recursive: true });
  } catch (error) {
    fs.renameSync(stash, local.folder);
    throw error;
  }
  fs.rmSync(stash, { recursive: true, force: true });
  scanLocalInstall();
  return { ok: true, key: row.package_key, restoredFrom: row.backup_path };
}

export { listUpdateHistory };
