import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';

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

process.on('message', (data) => {
  try {
    const { zipPath, extraction, expectedId, target, backupPath: requestedBackup, stamp } = data;
    fs.mkdirSync(extraction, { recursive: true });
    new AdmZip(zipPath).extractAllTo(extraction, true);
    const source = findPackageDir(extraction, expectedId);
    let backup = null;
    if (requestedBackup && fs.existsSync(target)) {
      fs.mkdirSync(path.dirname(requestedBackup), { recursive: true });
      fs.cpSync(target, requestedBackup, { recursive: true });
      backup = requestedBackup;
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const stash = fs.existsSync(target) ? `${target}.radar-stash-${stamp}` : null;
    if (stash) fs.renameSync(target, stash);
    try {
      fs.cpSync(source, target, { recursive: true });
    } catch (error) {
      if (stash) fs.renameSync(stash, target);
      throw error;
    }
    if (stash) fs.rmSync(stash, { recursive: true, force: true });
    fs.rmSync(zipPath, { force: true });
    fs.rmSync(extraction, { recursive: true, force: true });
    process.send({ ok: true, backupPath: backup });
  } catch (error) {
    process.send({ ok: false, error: error.message });
  } finally {
    process.exit(0);
  }
});
