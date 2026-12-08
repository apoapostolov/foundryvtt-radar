import fs from 'node:fs';
import path from 'node:path';
import { FOUNDRY_DATA } from './config.js';
import {
  getDb,
  getLocalModules,
  getLocalSystems,
  getSettings,
  saveLocalModule,
  saveLocalSystem,
  saveUserState,
  setModuleSystems,
} from './db.js';

const normalize = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const REPLACEMENTS = { '2nd': '2', second: '2', '3rd': '3', third: '3', '1st': '1', first: '1', edition: '', ed: '', rpg: '', system: '' };

function variants(value) {
  const raw = String(value || '').toLowerCase().trim();
  const words = raw.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  const replaced = words.map((word) => REPLACEMENTS[word] ?? word).filter(Boolean);
  const result = new Set();
  const add = (entry) => { const key = normalize(entry); if (key) result.add(key); };
  add(raw);
  add(words.join(''));
  add(replaced.join(''));
  add(replaced.slice(0, 2).join(''));
  add(words.map((word) => word[0]).join(''));
  return [...result];
}

const ALIAS_GROUPS = [
  ['pf2e', 'pf2', 'pathfinder2e', 'pathfinder2', 'pathfinder2nd', 'pathfinder second edition'],
  ['dnd5e', '5e', 'dungeons dragons 5th edition', 'dungeons and dragons 5e'],
  ['ose', 'old school essentials', 'old-school essentials'],
  ['coc7', 'call of cthulhu 7th edition', 'call of cthulhu 7e'],
];

const ALIAS_LOOKUP = new Map();
for (const group of ALIAS_GROUPS) {
  for (const member of group) {
    for (const alias of variants(member)) ALIAS_LOOKUP.set(alias, normalize(group[0]));
  }
}

function aliasKeys(value) {
  const keys = variants(value);
  const group = keys.map((key) => ALIAS_LOOKUP.get(key)).find(Boolean);
  return group ? [...keys, group] : keys;
}

function readManifests(dir, file) {
  if (!fs.existsSync(dir)) return [];
  const rows = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const target = path.join(dir, entry.name, file);
    if (!fs.existsSync(target)) continue;
    try {
      const raw = fs.readFileSync(target, 'utf8').replace(/^\uFEFF/, '');
      rows.push({ ...JSON.parse(raw), folder: path.join(dir, entry.name), folderName: entry.name });
    } catch { /* a broken manifest is skipped, not fatal */ }
  }
  return rows;
}

function systemIds(manifest) {
  const ids = [];
  const add = (value) => {
    const id = typeof value === 'string' ? value : value?.id;
    if (id && !ids.includes(id)) ids.push(id);
  };
  if (Array.isArray(manifest.systems)) manifest.systems.forEach(add);
  if (Array.isArray(manifest.relationships?.systems)) manifest.relationships.systems.forEach(add);
  if (typeof manifest.system === 'string') add(manifest.system);
  return ids;
}

function catalogIndex(type) {
  const rows = getDb().prepare('SELECT key, slug, name FROM packages WHERE type = ?').all(type);
  const byId = new Map();
  const byTitle = new Map();
  const byAlias = new Map();
  for (const row of rows) {
    byId.set(normalize(row.slug), row.key);
    byTitle.set(normalize(row.name), row.key);
    for (const value of [row.slug, row.name]) {
      for (const alias of aliasKeys(value)) if (!byAlias.has(alias)) byAlias.set(alias, row.key);
    }
  }
  return { byId, byTitle, byAlias };
}

function matchKey(index, manifest) {
  for (const candidate of [manifest.id, manifest.folderName, manifest.title]) {
    const direct = index.byId.get(normalize(candidate)) || index.byTitle.get(normalize(candidate));
    if (direct) return direct;
  }
  for (const candidate of [manifest.id, manifest.folderName, manifest.title]) {
    for (const alias of aliasKeys(candidate)) {
      const hit = index.byAlias.get(alias);
      if (hit) return hit;
    }
  }
  return null;
}

export function dataPath() {
  return getSettings().localDataPath || FOUNDRY_DATA;
}

export function scanLocalInstall() {
  const root = dataPath();
  const scannedAt = new Date().toISOString();
  const systems = readManifests(path.join(root, 'systems'), 'system.json');
  const modules = readManifests(path.join(root, 'modules'), 'module.json');
  const systemIndex = catalogIndex('system');
  const moduleIndex = catalogIndex('module');

  let matchedSystems = 0;
  let matchedModules = 0;
  let relations = 0;

  for (const manifest of systems) {
    const key = matchKey(systemIndex, manifest);
    if (key) {
      matchedSystems += 1;
      saveUserState(key, { installed: 1, favorite: 1 });
    }
    saveLocalSystem({
      id: manifest.id || manifest.folderName,
      title: manifest.title || manifest.name || manifest.folderName,
      version: manifest.version || null,
      packageKey: key,
      favorite: 1,
      scannedAt,
    });
  }

  for (const manifest of modules) {
    const id = manifest.id || manifest.folderName;
    const key = matchKey(moduleIndex, manifest) || `module:${id}`;
    if (matchKey(moduleIndex, manifest)) {
      matchedModules += 1;
      saveUserState(key, { installed: 1 });
    }
    saveLocalModule({
      id,
      title: manifest.title || manifest.name || manifest.folderName,
      version: manifest.version || null,
      folder: manifest.folder,
      packageKey: key,
      scannedAt,
    });
    const ids = systemIds(manifest);
    if (ids.length) {
      setModuleSystems(key, ids, 'local-install');
      relations += ids.length;
    }
  }

  return {
    dataPath: root,
    scannedAt,
    systems: systems.length,
    modules: modules.length,
    matchedSystems,
    matchedModules,
    relations,
    localSystems: getLocalSystems(),
    localModules: getLocalModules(),
  };
}
