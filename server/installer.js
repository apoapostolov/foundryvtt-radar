import fs from 'node:fs';
import path from 'node:path';
import { fork } from 'node:child_process';
import AdmZip from 'adm-zip';
import { DATA_DIR, USER_AGENT } from './config.js';
import { dataPath } from './local-foundry.js';
import { getDb, getPackage, recordUpdate } from './db.js';
import { fetchManifest } from './manifest.js';
import { scanLocalInstall } from './local-foundry.js';

const INSTALL_DIR = path.join(DATA_DIR, 'installs');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');

function installFiles(data) {
  return new Promise((resolve, reject) => {
    const child = fork(new URL('./install-worker.js', import.meta.url), { stdio: 'ignore' });
    child.once('message', (message) => {
      if (message?.ok) resolve(message);
      else reject(new Error(message?.error || 'Install worker failed'));
    });
    child.once('error', reject);
    child.once('exit', (code) => {
      if (code !== 0 && code !== null) reject(new Error(`Install worker exited with ${code}`));
    });
    child.send(data);
  });
}

function insideData(folder) {
  const root = path.resolve(dataPath());
  const target = path.resolve(folder);
  return target === root || target.startsWith(root + path.sep);
}

function findPackageDir(root, expectedId) {
  const names = ['module.json', 'system.json'];
  const hasManifest = (dir) => names.some((name) => fs.existsSync(path.join(dir, name)));
  if (hasManifest(root)) return root;
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = path.join(root, entry.name);
    if (!hasManifest(candidate)) continue;
    const manifestPath = names.map((name) => path.join(candidate, name)).find((file) => fs.existsSync(file));
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, ''));
      if (!expectedId || String(manifest.id).toLowerCase() === String(expectedId).toLowerCase()) return candidate;
    } catch { /* try the next folder */ }
  }
  throw new Error('No matching module.json or system.json found in the downloaded archive');
}

function resolveInstallPackage(key) {
  const direct = getPackage(key);
  if (direct) return { key, pkg: direct };
  if (!String(key).startsWith('store:')) return { key, pkg: null };
  const slug = String(key).slice(6);
  const store = getDb().prepare('SELECT key, slug, title FROM store_products WHERE key = ? OR slug = ? LIMIT 1').get(key, slug);
  if (!store) return { key, pkg: null };
  const bySlug = getPackage(`module:${store.slug}`) || getPackage(`system:${store.slug}`);
  if (bySlug) return { key: bySlug.key, pkg: bySlug };
  const normalized = String(store.title || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const match = getDb().prepare('SELECT key, name FROM packages').all()
    .find((row) => String(row.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '') === normalized);
  const catalog = match ? getPackage(match.key) : null;
  return { key: catalog?.key || key, pkg: catalog };
}

async function manifestFromArtifact(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: '*/*' },
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw new Error(`Artifact HTTP ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > 200 * 1024 * 1024) throw new Error('Artifact is larger than 200 MB');
  if (/\.json(?:\?|$)/i.test(url)) {
    const manifest = JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/, ''));
    const type = /\/system\.json(?:\?|$)/i.test(url) || manifest.type === 'system' ? 'system' : 'module';
    return { manifest: { id: manifest.id, name: manifest.name || manifest.title, version: manifest.version, download: manifest.download }, type, archive: null };
  }
  const zip = new AdmZip(buffer);
  const entry = zip.getEntries().find((item) => /(?:^|\/)(module|system)\.json$/i.test(item.entryName));
  if (!entry) throw new Error('Archive has no module.json or system.json');
  const manifest = JSON.parse(entry.getData().toString('utf8').replace(/^\uFEFF/, ''));
  const type = /(?:^|\/)system\.json$/i.test(entry.entryName) ? 'system' : 'module';
  return { manifest: { id: manifest.id, name: manifest.name || manifest.title, version: manifest.version }, type, archive: buffer };
}

export async function installArtifact(input, { dryRun = false } = {}) {
  const url = typeof input === 'string' ? input : input?.url;
  const label = typeof input === 'string' ? null : input?.name;
  if (!url) throw new Error('Artifact URL is required');
  if (!insideData(dataPath())) throw new Error('Configured Foundry data path is not usable for local installs');
  const resolved = await manifestFromArtifact(url);
  const type = resolved.type;
  const folderName = resolved.manifest.id || String(label || 'artifact').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const key = `${type}:${folderName}`;
  const target = path.join(dataPath(), type === 'system' ? 'systems' : 'modules', folderName);
  const plan = {
    key, name: resolved.manifest.name || label || folderName, type,
    version: resolved.manifest.version || null, downloadUrl: resolved.manifest.download || url,
    manifestUrl: url, target,
    existing: fs.existsSync(path.join(target, type === 'system' ? 'system.json' : 'module.json')),
  };
  if (dryRun || (!resolved.archive && !resolved.manifest.download)) return { ...plan, status: dryRun ? 'planned' : 'error', error: dryRun ? null : 'The manifest has no download URL' };

  fs.mkdirSync(INSTALL_DIR, { recursive: true });
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safe = key.replace(/[^a-zA-Z0-9._-]/g, '_');
  const zipPath = path.join(INSTALL_DIR, `artifact-${safe}-${stamp}.zip`);
  const extraction = path.join(INSTALL_DIR, `artifact-${safe}-${stamp}-extracted`);
  try {
    if (resolved.archive) await fs.promises.writeFile(zipPath, resolved.archive);
    else {
      const response = await fetch(resolved.manifest.download, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(120000) });
      if (!response.ok) throw new Error(`Download HTTP ${response.status}`);
      await fs.promises.writeFile(zipPath, Buffer.from(await response.arrayBuffer()));
    }
    const requestedBackup = plan.existing ? path.join(BACKUP_DIR, safe, `${stamp}-preinstall`) : null;
    const installed = await installFiles({ zipPath, extraction, expectedId: resolved.manifest.id, target, backupPath: requestedBackup, stamp });
    recordUpdate({
      packageKey: key, fromVersion: plan.existing ? null : null, toVersion: resolved.manifest.version || null,
      manifestUrl: url, downloadUrl: plan.downloadUrl, backupPath: installed.backupPath, status: 'installed',
    });
    scanLocalInstall();
    return { ...plan, status: 'installed', backupPath: installed.backupPath };
  } catch (error) {
    recordUpdate({ packageKey: key, toVersion: resolved.manifest.version || null, manifestUrl: url, downloadUrl: plan.downloadUrl, status: 'failed-install', error: error.message });
    return { ...plan, status: 'error', error: error.message };
  }
}

export async function installPackage(key, { dryRun = false } = {}) {
  const resolved = resolveInstallPackage(key);
  const pkg = resolved.pkg;
  key = resolved.key;
  if (!pkg) throw new Error('This store product has no public Foundry package to install. Open its product page for protected downloads.');
  if (!insideData(dataPath())) throw new Error('Configured Foundry data path is not usable for local installs');

  const manifest = await fetchManifest(key);
  const folderName = manifest.id || pkg.slug;
  const target = path.join(dataPath(), pkg.type === 'system' ? 'systems' : 'modules', folderName);
  const plan = {
    key,
    name: pkg.name,
    type: pkg.type,
    version: manifest.version,
    downloadUrl: manifest.download,
    target,
    existing: fs.existsSync(path.join(target, pkg.type === 'system' ? 'system.json' : 'module.json')),
  };
  if (dryRun || !manifest.download) return { ...plan, status: dryRun ? 'planned' : 'error' };

  fs.mkdirSync(INSTALL_DIR, { recursive: true });
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safe = key.replace(/[^a-zA-Z0-9._-]/g, '_');
  const zipPath = path.join(INSTALL_DIR, `${safe}-${stamp}.zip`);
  const extraction = path.join(INSTALL_DIR, `${safe}-${stamp}-extracted`);

  try {
    const response = await fetch(manifest.download, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(120000),
    });
    if (!response.ok) throw new Error(`Download HTTP ${response.status}`);
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > 200 * 1024 * 1024) throw new Error('Install archive is larger than 200 MB');
    await fs.promises.writeFile(zipPath, buffer);
    const requestedBackup = plan.existing ? path.join(BACKUP_DIR, safe, `${stamp}-preinstall`) : null;
    const installed = await installFiles({ zipPath, extraction, expectedId: manifest.id, target, backupPath: requestedBackup, stamp });

    recordUpdate({
      packageKey: key,
      fromVersion: plan.existing ? pkg.version : null,
      toVersion: manifest.version,
      manifestUrl: manifest.url,
      downloadUrl: manifest.download,
      backupPath: installed.backupPath,
      status: 'installed',
    });
    scanLocalInstall();
    return { ...plan, status: 'installed', backupPath: installed.backupPath };
  } catch (error) {
    recordUpdate({
      packageKey: key,
      toVersion: manifest.version,
      manifestUrl: manifest.url,
      downloadUrl: manifest.download,
      status: 'failed-install',
      error: error.message,
    });
    return { ...plan, status: 'error', error: error.message };
  }
}
