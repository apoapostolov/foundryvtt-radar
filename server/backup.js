import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR, DB_PATH } from './config.js';
import { getDb, getSettings } from './db.js';

const BACKUP_DIR = path.join(DATA_DIR, 'backups');

function ensureBackupDir() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function quoted(file) {
  return `'${String(file).replaceAll("'", "''")}'`;
}

export function exportBackup() {
  ensureBackupDir();
  const file = path.join(BACKUP_DIR, `radar-${stamp()}.sqlite`);
  getDb().exec(`VACUUM INTO ${quoted(file)}`);
  return file;
}

export function listBackups() {
  ensureBackupDir();
  return fs.readdirSync(BACKUP_DIR)
    .filter((name) => name.endsWith('.sqlite'))
    .map((name) => {
      const file = path.join(BACKUP_DIR, name);
      return { name, path: file, size: fs.statSync(file).size, modifiedAt: fs.statSync(file).mtime.toISOString() };
    })
    .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
}

export function importBackup(buffer) {
  ensureBackupDir();
  if (!Buffer.isBuffer(buffer) || buffer.length < 100) throw new Error('A SQLite backup file is required');
  const temp = path.join(DATA_DIR, `import-${stamp()}.sqlite`);
  fs.writeFileSync(temp, buffer);
  let probe;
  try {
    probe = new DatabaseSync(temp);
    const check = probe.prepare('PRAGMA integrity_check').get();
    if (!check || check.integrity_check !== 'ok') throw new Error('The uploaded database failed its integrity check');
  } finally {
    if (probe) probe.close();
  }

  const backup = path.join(BACKUP_DIR, `pre-import-${stamp()}.sqlite`);
  fs.copyFileSync(DB_PATH, backup);
  return { temp, backup };
}

export function finishImport(temp) {
  const wal = `${DB_PATH}-wal`;
  const shm = `${DB_PATH}-shm`;
  fs.copyFileSync(temp, DB_PATH);
  fs.rmSync(wal, { force: true });
  fs.rmSync(shm, { force: true });
  fs.rmSync(temp, { force: true });
}

export function startBackupScheduler() {
  const due = () => {
    const days = Number(getSettings().autoBackupDays);
    if (!Number.isFinite(days) || days <= 0) return false;
    const latest = listBackups().find((item) => !item.name.startsWith('pre-import-'));
    return !latest || Date.now() - Date.parse(latest.modifiedAt) >= days * 86400000;
  };
  const run = () => {
    try { if (due()) exportBackup(); }
    catch (error) { console.error('Auto backup failed:', error.message); }
  };
  run();
  setInterval(run, 3600000).unref();
}
