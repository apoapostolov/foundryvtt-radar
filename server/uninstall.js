import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT } from './config.js';
import { getDb, getLocalModules, saveUserState } from './db.js';
import { dataPath, scanLocalInstall } from './local-foundry.js';

const SCRIPT = path.join(ROOT, 'scripts', 'recycle-directory.ps1');

export function uninstallPackage(key) {
  const local = getLocalModules().find((row) => row.package_key === key);
  if (!local) throw new Error('Module is not installed locally');
  if (local.source === 'remote') throw new Error('Remote installs must be removed in the Foundry UI');
  const root = path.resolve(dataPath()) + path.sep;
  const target = path.resolve(local.folder);
  if (!target.startsWith(root)) throw new Error('Installed folder is outside the configured Foundry data path');

  const result = spawnSync('powershell.exe', ['-NoProfile', '-File', SCRIPT, target], {
    encoding: 'utf8',
    timeout: 60000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr?.trim() || `PowerShell exited with ${result.status}`);
  const outcome = result.stdout?.trim() || '';

  const pkg = getDb().prepare('SELECT key FROM packages WHERE key = ?').get(key);
  if (pkg) saveUserState(key, { installed: 0 });
  scanLocalInstall();
  return { key, folder: target, recycleOutcome: outcome };
}
