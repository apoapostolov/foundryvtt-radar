import fs from 'node:fs';
import path from 'node:path';
import { FOUNDRY_DATA, USER_AGENT } from './config.js';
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

function ingest(systems, modules, source, scannedAt) {
  const systemIndex = catalogIndex('system');
  const moduleIndex = catalogIndex('module');
  let matchedSystems = 0;
  let matchedModules = 0;
  let relations = 0;

  for (const manifest of systems) {
    const key = matchKey(systemIndex, manifest);
    if (key) { matchedSystems += 1; saveUserState(key, { installed: 1, favorite: 1 }); }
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
    const existing = getDb().prepare('SELECT source FROM local_modules WHERE id = ?').get(id);
    if (source === 'remote' && existing?.source === 'folder') {
      const folderKey = matchKey(moduleIndex, manifest);
      if (folderKey) saveUserState(folderKey, { installed: 1 });
      continue;
    }
    const key = matchKey(moduleIndex, manifest) || `module:${id}`;
    if (matchKey(moduleIndex, manifest)) { matchedModules += 1; saveUserState(key, { installed: 1 }); }
    saveLocalModule({
      id,
      title: manifest.title || manifest.name || manifest.folderName,
      version: manifest.version || null,
      folder: manifest.folder,
      packageKey: key,
      source,
      scannedAt,
    });
    const ids = systemIds(manifest);
    if (ids.length) { setModuleSystems(key, ids, source === 'remote' ? 'remote-install' : 'local-install'); relations += ids.length; }
  }

  return { systems: systems.length, modules: modules.length, matchedSystems, matchedModules, relations };
}

export function dataPaths() {
  const settings = getSettings();
  const configured = settings.localDataPath || FOUNDRY_DATA;
  return String(configured).split(/[;,]/).map((entry) => entry.trim()).filter(Boolean);
}

export function dataPath() {
  return dataPaths()[0] || FOUNDRY_DATA;
}

export function remoteUrl() {
  return String(getSettings().remoteUrl || '').trim().replace(/\/+$/, '');
}

export function sourceMode() {
  return String(getSettings().sourceMode || 'folder');
}

function scanFolders(scannedAt) {
  const combined = { systems: [], modules: [] };
  for (const root of dataPaths()) {
    combined.systems.push(...readManifests(path.join(root, 'systems'), 'system.json'));
    combined.modules.push(...readManifests(path.join(root, 'modules'), 'module.json'));
  }
  const unique = (rows) => [...new Map(rows.map((row) => [row.id || row.folderName, row])).values()];
  const result = ingest(unique(combined.systems), unique(combined.modules), 'folder', scannedAt);
  return { ...result, dataPath: dataPaths().join(', ') };
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index]);
    }
  }));
  return results;
}

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(3500),
  });
  if (!response.ok) return null;
  try { return await response.json(); } catch { return null; }
}

async function probeRemote(base, scannedAt) {
  const limit = Math.max(100, Number(getSettings().remoteProbeLimit) || 8000);
  const systemSlugs = getDb().prepare('SELECT slug FROM packages WHERE type = ? ORDER BY updated_at DESC LIMIT ?').all('system', limit).map((row) => row.slug);
  const moduleSlugs = getDb().prepare('SELECT slug FROM packages WHERE type = ? ORDER BY updated_at DESC LIMIT ?').all('module', limit).map((row) => row.slug);
  const systems = [];
  const modules = [];

  const systemResults = await mapLimit(systemSlugs, 16, async (slug) => {
    const manifest = await fetchJson(`${base}/systems/${slug}/system.json`);
    if (!manifest) return null;
    return { ...manifest, folder: `${base}/systems/${slug}`, folderName: slug };
  });
  systems.push(...systemResults.filter(Boolean));

  const moduleResults = await mapLimit(moduleSlugs, 16, async (slug) => {
    const manifest = await fetchJson(`${base}/modules/${slug}/module.json`);
    if (!manifest) return null;
    return { ...manifest, folder: `${base}/modules/${slug}`, folderName: slug };
  });
  modules.push(...moduleResults.filter(Boolean));

  const result = ingest(systems, modules, 'remote', scannedAt);
  return { ...result, remoteUrl: base };
}

export async function testRemote(base) {
  const url = String(base || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'Enter a full URL with http:// or https://' };
  try {
    const response = await fetch(`${url}/game`, {
      headers: { 'User-Agent': USER_AGENT },
      redirect: 'manual',
      signal: AbortSignal.timeout(6000),
    });
    if (![200, 302, 303, 307, 308, 401, 403].includes(response.status)) {
      return { ok: false, error: `Foundry did not answer on /game (HTTP ${response.status})` };
    }
    const probe = await fetchJson(`${url}/systems/ose/system.json`);
    return { ok: true, status: response.status, manifestsReadable: Boolean(probe), url };
  } catch (error) {
    return { ok: false, error: error.message, url };
  }
}

export async function scanLocalInstall() {
  const scannedAt = new Date().toISOString();
  const mode = sourceMode();
  const summary = {
    scannedAt,
    mode,
    dataPath: dataPaths().join(', '),
    remoteUrl: remoteUrl(),
    systems: 0, modules: 0, matchedSystems: 0, matchedModules: 0, relations: 0,
  };

  if (mode === 'folder' || mode === 'both') {
    const result = scanFolders(scannedAt);
    for (const key of ['systems', 'modules', 'matchedSystems', 'matchedModules', 'relations']) summary[key] += result[key];
  }
  if ((mode === 'remote' || mode === 'both') && remoteUrl()) {
    const result = await probeRemote(remoteUrl(), scannedAt);
    for (const key of ['systems', 'modules', 'matchedSystems', 'matchedModules', 'relations']) summary[key] += result[key];
  }
  summary.localSystems = getLocalSystems();
  summary.localModules = getLocalModules();
  return summary;
}
