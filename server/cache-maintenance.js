import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';
import { getDb, getSettings } from './db.js';

const IMAGE_DIR = path.join(DATA_DIR, 'images');
const PATREON_IMAGE_DIR = path.join(DATA_DIR, 'patreon-images');

function safeInside(file, root) {
  const target = path.resolve(file);
  return target.startsWith(path.resolve(root) + path.sep);
}

function removeFiles(folder, cutoff) {
  if (!fs.existsSync(folder)) return 0;
  let removed = 0;
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(folder, entry.name);
    if (!safeInside(file, folder)) continue;
    if (fs.statSync(file).mtimeMs >= cutoff) continue;
    fs.rmSync(file, { force: true });
    removed += 1;
  }
  return removed;
}

export function pruneCache() {
  const days = Number(getSettings().cachePeriodDays);
  if (!Number.isFinite(days) || days <= 0) return { enabled: false, rows: 0, files: 0 };
  const cutoff = Date.now() - days * 86400000;
  const cutoffIso = new Date(cutoff).toISOString();
  const db = getDb();
  let rows = 0;
  for (const table of ['detail_cache', 'preview_cache', 'image_cache']) {
    const files = table === 'image_cache'
      ? db.prepare(`SELECT file FROM ${table} WHERE fetched_at < ? AND file IS NOT NULL`).all(cutoffIso)
      : [];
    for (const item of files) {
      if (item.file && safeInside(item.file, IMAGE_DIR)) fs.rmSync(item.file, { force: true });
    }
    rows += db.prepare(`DELETE FROM ${table} WHERE fetched_at < ?`).run(cutoffIso).changes;
  }
  const files = removeFiles(IMAGE_DIR, cutoff) + removeFiles(PATREON_IMAGE_DIR, cutoff);
  return { enabled: true, rows, files, cutoff: cutoffIso };
}

export function startCacheMaintenance() {
  const run = () => {
    try { pruneCache(); }
    catch (error) { console.error('Cache maintenance failed:', error.message); }
  };
  run();
  setInterval(run, 6 * 3600000).unref();
}
