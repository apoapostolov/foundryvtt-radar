import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { DATA_DIR, DB_PATH, HOST, PORT, ROOT } from './config.js';
import { exportBackup, importBackup, finishImport, listBackups } from './backup.js';
import {
  addPreset,
  allPackages,
  deletePreset,
  filterPackages,
  closeDb,
  getDb,
  getEvents,
  getPackage,
  getSettings,
  getDetail,
  getLocalModules,
  getLocalSystemViews,
  getLocalSystems,
  getModuleSystems,
  listPresets,
  listSnapshots,
  openDb,
  saveUserState,
  setLocalSystemFavorite,
  setSettings,
} from './db.js';
import { configureSchedule, fetchDetail, runSync, subscribe, syncStatus } from './sync.js';
import { configurePatreonSchedule } from './patreon-schedule.js';
import { getThumbnail } from './images.js';
import { capabilityFromCatalog } from './parse.js';
import { getPreviewFor } from './preview.js';
import { assetPath, galleryItems } from './gallery.js';
import { dataPath, scanLocalInstall, testRemote } from './local-foundry.js';
import { fetchManifest } from './manifest.js';
import { installArtifact, installPackage } from './installer.js';
import { uninstallPackage } from './uninstall.js';
import * as patreon from './patreon.js';
import * as patreonArtifacts from './patreon-artifacts.js';
import { pruneCache } from './cache-maintenance.js';
import { products as storeProducts, syncStoreFeed } from './foundry-store-feed.js';
import { feedsSyncStatus, syncAllFeeds } from './feeds-sync.js';
import * as llm from './llm.js';
import * as review from './review.js';
import { applyUpdates, availableUpdates, listUpdateHistory, rollbackUpdate } from './updates.js';

const DIST = path.join(ROOT, 'dist');

function directorySize(folder) {
  if (!fs.existsSync(folder)) return { bytes: 0, files: 0 };
  let bytes = 0;
  let files = 0;
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      const nested = directorySize(full);
      bytes += nested.bytes;
      files += nested.files;
    } else if (entry.isFile()) {
      bytes += fs.statSync(full).size;
      files += 1;
    }
  }
  return { bytes, files };
}

function cacheStats() {
  const dbFiles = ['radar.sqlite', 'radar.sqlite-wal', 'radar.sqlite-shm'];
  const metadataBytes = dbFiles.reduce((total, name) => {
    const file = path.join(DATA_DIR, name);
    return total + (fs.existsSync(file) ? fs.statSync(file).size : 0);
  }, 0);
  const images = directorySize(path.join(DATA_DIR, 'images'));
  return { metadataBytes, imageBytes: images.bytes, imageFiles: images.files, totalBytes: metadataBytes + images.bytes };
}
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
};

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

async function readRaw(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function readBody(req) {
  const raw = (await readRaw(req)).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

const hours = (ms) => ms / 3600000;
const NEW_WINDOW_HOURS = { '3d': 72, '7d': 168, '14d': 336, '30d': 720 };

function newWindowCutoff(value, settings) {
  if (value === 'last') {
    const row = getDb().prepare("SELECT started_at FROM snapshots WHERE status IN ('done', 'partial') ORDER BY id DESC LIMIT 1").get();
    return row?.started_at || null;
  }
  const days = NEW_WINDOW_HOURS[value] ? NEW_WINDOW_HOURS[value] / 24 : Number(settings.newWindowHours) / 24;
  return new Date(Date.now() - days * 86400000).toISOString();
}

function withDerived(packageRow, settings, postAt = null) {
  const now = Date.now();
  const updatedHours = packageRow.updated_at ? hours(now - Date.parse(packageRow.updated_at)) : 24 * 365;
  const seenHours = hours(now - Date.parse(packageRow.first_seen_at));
  const changedHours = packageRow.changed_at ? hours(now - Date.parse(packageRow.changed_at)) : 24 * 365;
  const isNew = seenHours <= Number(settings.newWindowHours);
  const isChanged = changedHours <= Number(settings.changedWindowHours);
  const recentPost = postAt && now - Date.parse(postAt) <= 7 * 86400000;
  const recency = 100 * Math.exp(-Math.max(0, updatedHours) / 72);
  const score = Math.round(
    recency
    + (isNew ? 45 : 0)
    + (isChanged ? 22 : 0)
    + (packageRow.watch ? 30 : 0)
    + (packageRow.installed ? 12 : 0)
    + (recentPost ? 40 : 0),
  );
  return { ...packageRow, isNew, isChanged, postAt, recentPost: Boolean(recentPost), recency: Math.round(recency), score };
}

const normalizeStoreMatch = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

function storeCatalogMatch(row, bySlug, byTitle) {
  const byKey = bySlug.get(`module:${row.slug}`);
  if (byKey) return byKey;
  return (byTitle.get(normalizeStoreMatch(row.title)) || [])[0] || null;
}

function storePackage(row, settings, match = null) {
  const base = {
    key: row.key,
    type: 'module',
    slug: row.slug,
    name: row.title,
    author: row.creator,
    author_url: row.creator_url,
    source_url: row.url,
    manifest_url: null,
    version: row.verified_version || null,
    previous_version: null,
    generation: row.verified_version || null,
    labels: ['premium', 'store'],
    description: row.description_full || row.description,
    updated_at: row.updated_at || row.published_at || row.last_seen_at,
    first_seen_at: row.first_seen_at,
    last_seen_at: row.last_seen_at,
    changed_at: null,
    absent_since: null,
    watch: match?.watch || 0,
    muted: match?.muted || 0,
    installed: match?.installed || 0,
    favorite: match?.favorite || 0,
    ignoreUpdates: match?.ignoreUpdates || 0,
    userLabels: match?.userLabels || [],
    note: match?.note || '',
    source: 'store',
    price: row.price,
    currency: row.currency,
    store_url: row.url,
    image_url: row.image_url,
    screenshots: row.screenshots || [],
    description_full: row.description_full,
  };
  return withDerived(base, settings);
}

function stats(packages, settings) {
  const now = Date.now();
  const within = (value, windowHours) => value && now - Date.parse(value) <= windowHours * 3600000;
  const perType = { module: 0, system: 0, world: 0 };
  let newToday = 0;
  let changedToday = 0;
  let newWeek = 0;
  let changedWeek = 0;
  let watched = 0;
  let muted = 0;
  let ignored = 0;

  for (const pkg of packages) {
    perType[pkg.type] = (perType[pkg.type] || 0) + 1;
    if (within(pkg.first_seen_at, 24)) newToday += 1;
    if (within(pkg.changed_at, 24)) changedToday += 1;
    if (within(pkg.first_seen_at, 168)) newWeek += 1;
    if (within(pkg.changed_at, 168)) changedWeek += 1;
    if (pkg.watch) watched += 1;
    if (pkg.muted) muted += 1;
    if (pkg.ignoreUpdates) ignored += 1;
  }

  return {
    total: packages.length,
    perType,
    newToday,
    changedToday,
    newWeek,
    changedWeek,
    watched,
    muted,
    ignored,
    lastSync: syncStatus().last,
    newWindowHours: settings.newWindowHours,
    changedWindowHours: settings.changedWindowHours,
  };
}

function sortPackages(items, sort, order) {
  const direction = order === 'asc' ? 1 : -1;
  const value = (item) => {
    switch (sort) {
      case 'name': return item.name.toLowerCase();
      case 'seen': return Date.parse(item.first_seen_at) || 0;
      case 'changed': return Date.parse(item.changed_at) || 0;
      case 'score': return item.score;
      case 'post': return Date.parse(item.postAt) || 0;
      case 'author': return (item.author || '').toLowerCase();
      case 'updated':
      default: return Date.parse(item.updated_at) || 0;
    }
  };
  return items.sort((a, b) => {
    const av = value(a);
    const bv = value(b);
    if (av < bv) return -1 * direction;
    if (av > bv) return 1 * direction;
    return a.name.localeCompare(b.name);
  });
}

async function handleApi(req, res, url) {
  const { pathname, searchParams } = url;
  const method = req.method;

  if (pathname === '/api/gallery' && method === 'GET' && !url.pathname.startsWith('/media/')) {
    return sendJson(res, 200, { items: galleryItems() });
  }

  if (pathname === '/api/sync/status' && method === 'GET') {
    return sendJson(res, 200, feedsSyncStatus());
  }

  if (pathname === '/api/feeds/sync' && method === 'POST') {
    return sendJson(res, 200, syncAllFeeds());
  }

  if (pathname === '/api/store/products' && method === 'GET') {
    const sort = searchParams.get('sort') || 'updated';
    const limit = Math.min(5000, Number(searchParams.get('limit')) || 300);
    const offset = Math.max(0, Number(searchParams.get('offset')) || 0);
    return sendJson(res, 200, storeProducts(limit, sort, offset));
  }

  if (pathname === '/api/store/sync' && method === 'POST') {
    void syncStoreFeed().catch((error) => console.error('Store feed sync failed:', error.message));
    return sendJson(res, 200, { started: true });
  }

  if (pathname === '/api/patreon/config' && method === 'GET') {
    return sendJson(res, 200, patreon.config());
  }

  if (pathname === '/api/patreon/config' && method === 'POST') {
    try { return sendJson(res, 200, patreon.saveConfig(await readBody(req))); }
    catch (error) { return sendJson(res, 502, { error: error.message }); }
  }

  if (pathname === '/api/patreon/config' && method === 'DELETE') {
    return sendJson(res, 200, patreon.clearConfig());
  }

  if (pathname === '/api/patreon/status' && method === 'GET') {
    return sendJson(res, 200, patreon.status());
  }

  if (pathname === '/api/patreon/connect' && method === 'GET') {
    try { return sendJson(res, 200, { url: patreon.connectUrl() }); }
    catch (error) { return sendJson(res, 400, { error: error.message }); }
  }

  if (pathname === '/api/patreon/callback' && method === 'GET') {
    try {
      await patreon.exchangeCode(searchParams.get('code'), searchParams.get('state'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<!doctype html><title>Patreon connected</title><p>Patreon connected. You can close this tab and return to Foundry Sonar.</p>');
    } catch (error) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(`<!doctype html><title>Patreon connection failed</title><p>${error.message.replace(/</g, '&lt;')}</p>`);
    }
  }

  if (pathname === '/api/patreon/exchange' && method === 'POST') {
    const body = await readBody(req);
    try { return sendJson(res, 200, await patreon.exchangeCode(body.code, body.state)); }
    catch (error) { return sendJson(res, 502, { error: error.message }); }
  }

  if (pathname === '/api/patreon/sync' && method === 'POST') {
    try { return sendJson(res, 200, await patreon.syncPatreon()); }
    catch (error) { return sendJson(res, 502, { error: error.message }); }
  }

  if (pathname === '/api/patreon/creators' && method === 'GET') {
    return sendJson(res, 200, { items: patreon.creators(Math.min(500, Number(searchParams.get('limit')) || 200)) });
  }

  if (pathname === '/api/patreon/posts' && method === 'GET') {
    const limit = Math.min(500, Number(searchParams.get('limit')) || 200);
    const offset = Math.max(0, Number(searchParams.get('offset')) || 0);
    return sendJson(res, 200, patreon.posts(limit, offset));
  }
  if (pathname === '/api/patreon/sync-status' && method === 'GET') {
    return sendJson(res, 200, patreon.patreonSyncStatus());
  }

  if (pathname === '/api/patreon/artifacts/status' && method === 'GET') {
    return sendJson(res, 200, patreonArtifacts.artifactScanStatus());
  }
  if (pathname === '/api/patreon/artifacts/scan' && method === 'POST') {
    const body = await readBody(req);
    const started = patreonArtifacts.startArtifactScan(Math.min(500, Number(body.limit) || 100));
    return sendJson(res, 200, { started, ...patreonArtifacts.artifactScanStatus() });
  }

  if (pathname === '/api/patreon/post-sync' && method === 'GET') {
    return sendJson(res, 200, patreon.postSyncStatus());
  }
  if (pathname === '/api/patreon/post-sync' && method === 'POST') {
    const body = await readBody(req);
    const started = patreon.startPatreonPosts(body.campaignId || null);
    return sendJson(res, 200, { started, ...patreon.postSyncStatus() });
  }
  if (pathname === '/api/patreon/creator' && method === 'GET') {
    const id = searchParams.get('id');
    if (!id) return sendJson(res, 400, { error: 'id is required' });
    try {
      const creator = await patreon.creatorDetail(id);
      if (!creator) return sendJson(res, 404, { error: 'Creator not found' });
      return sendJson(res, 200, creator);
    } catch (error) {
      return sendJson(res, 502, { error: error.message });
    }
  }

  if (pathname === '/api/patreon/product-discovery' && method === 'GET') {
    return sendJson(res, 200, patreon.productDiscoveryStatus());
  }

  if (pathname === '/api/patreon/product-discovery' && method === 'POST') {
    const body = await readBody(req);
    try {
      const started = patreon.startProductDiscovery(Math.min(500, Number(body.limit) || 200));
      return sendJson(res, 200, { started, ...patreon.productDiscoveryStatus() });
    } catch (error) { return sendJson(res, 502, { error: error.message }); }
  }

  if (pathname === '/api/patreon/identify-status' && method === 'GET') {
    return sendJson(res, 200, patreon.identifyStatus());
  }

  if (pathname === '/api/patreon/identify' && method === 'POST') {
    const body = await readBody(req);
    try {
      const started = patreon.startIdentify(Math.min(500, Number(body.limit) || 50));
      return sendJson(res, 200, { started, ...patreon.identifyStatus() });
    }
    catch (error) { return sendJson(res, 502, { error: error.message }); }
  }

  if (pathname === '/api/patreon/disconnect' && method === 'POST') {
    return sendJson(res, 200, patreon.disconnect());
  }

  if (pathname === '/api/llm/providers' && method === 'GET') {
    return sendJson(res, 200, { items: llm.listProviders(), presets: llm.PROVIDER_PRESETS });
  }

  if (pathname === '/api/llm/providers' && method === 'POST') {
    try { return sendJson(res, 201, llm.saveProvider(await readBody(req))); }
    catch (error) { return sendJson(res, 400, { error: error.message }); }
  }

  if (pathname.startsWith('/api/llm/providers/')) {
    const id = pathname.split('/')[4];
    if (pathname.endsWith('/test') && method === 'POST') {
      try { return sendJson(res, 200, await llm.testProvider(id)); }
      catch (error) { return sendJson(res, 502, { error: error.message }); }
    }
    if (method === 'PUT') {
      try { return sendJson(res, 200, llm.saveProvider(await readBody(req), id)); }
      catch (error) { return sendJson(res, 400, { error: error.message }); }
    }
    if (method === 'DELETE') {
      try { return sendJson(res, 200, llm.deleteProvider(id)); }
      catch (error) { return sendJson(res, 400, { error: error.message }); }
    }
  }

  if (pathname === '/api/llm/oauth/start' && method === 'POST') {
    try { return sendJson(res, 200, await llm.startOAuth((await readBody(req)).providerId)); }
    catch (error) { return sendJson(res, 502, { error: error.message }); }
  }

  if (pathname === '/api/llm/oauth/poll' && method === 'POST') {
    try { return sendJson(res, 200, await llm.pollOAuth((await readBody(req)).providerId)); }
    catch (error) { return sendJson(res, 502, { error: error.message }); }
  }

  if (pathname === '/api/llm/oauth/complete' && method === 'POST') {
    const body = await readBody(req);
    try { return sendJson(res, 200, await llm.completeOAuth(body.providerId, body.code)); }
    catch (error) { return sendJson(res, 502, { error: error.message }); }
  }

  if (pathname === '/api/llm/models' && method === 'GET') {
    try { return sendJson(res, 200, await llm.listModels(Number(searchParams.get('providerId')), searchParams.get('force') === '1')); }
    catch (error) { return sendJson(res, 502, { error: error.message }); }
  }

  if (pathname === '/api/llm/summary' && method === 'GET') {
    const key = searchParams.get('key');
    if (!key) return sendJson(res, 400, { error: 'key is required' });
    return sendJson(res, 200, { summary: llm.summaryFor(key) });
  }

  if (pathname === '/api/llm/summarize' && method === 'POST') {
    const body = await readBody(req);
    if (!body.key) return sendJson(res, 400, { error: 'key is required' });
    try { return sendJson(res, 200, await llm.summarize(body.key, { force: Boolean(body.force), providerId: body.providerId })); }
    catch (error) { return sendJson(res, 502, { error: error.message }); }
  }

  if (pathname === '/api/package/review' && method === 'GET') {
    const key = searchParams.get('key');
    if (!key) return sendJson(res, 400, { error: 'key is required' });
    try { return sendJson(res, 200, await review.loadPackageReview(key)); }
    catch (error) { return sendJson(res, 502, { error: error.message }); }
  }

  if (pathname === '/api/activity/review' && method === 'GET') {
    const eventId = Number(searchParams.get('event'));
    if (!eventId) return sendJson(res, 400, { error: 'event is required' });
    try { return sendJson(res, 200, await review.reviewData(eventId)); }
    catch (error) { return sendJson(res, 502, { error: error.message }); }
  }

  if (pathname === '/api/activity/review/summarize' && method === 'POST') {
    const body = await readBody(req);
    if (!body.eventId) return sendJson(res, 400, { error: 'eventId is required' });
    const mode = body.mode === 'commits' ? 'commits' : 'notes';
    try { return sendJson(res, 200, await review.summarizeActivity(Number(body.eventId), mode, Boolean(body.force))); }
    catch (error) { return sendJson(res, 502, { error: error.message }); }
  }

  if (pathname === '/api/cache/stats' && method === 'GET') {
    return sendJson(res, 200, cacheStats());
  }
  if (pathname === '/api/cache/prune' && method === 'POST') {
    return sendJson(res, 200, pruneCache());
  }

  if (pathname === '/api/health' && method === 'GET') {
    return sendJson(res, 200, { ok: true, db: DB_PATH, uptime: process.uptime() });
  }

  if (pathname === '/api/bootstrap' && method === 'GET') {
    const settings = getSettings();
    const storeFeed = storeProducts(2000, 'updated');
    const packages = [
      ...allPackages(),
      ...storeFeed.items.map((row) => storePackage(row, settings)),
    ];
    return sendJson(res, 200, {
      settings,
      stats: { ...stats(packages, settings), storeTotal: storeFeed.stats.total },
      sync: syncStatus(),
    });
  }

  if (pathname === '/api/stats' && method === 'GET') {
    const settings = getSettings();
    return sendJson(res, 200, stats(allPackages(), settings));
  }

  if (pathname === '/api/packages' && method === 'GET') {
    const settings = getSettings();
    const types = searchParams.get('type')?.split(',').filter(Boolean) || [];
    const q = searchParams.get('q')?.trim() || '';
    const sort = searchParams.get('sort') || 'updated';
    const order = searchParams.get('order') || 'desc';
    const limit = Math.min(Number(searchParams.get('limit')) || 200, 500);
    const offset = Math.max(0, Number(searchParams.get('offset')) || 0);
    const source = searchParams.get('source') || 'all';

    const postRows = getDb().prepare('SELECT package_key, MAX(published_at) AS at FROM patreon_posts WHERE package_key IS NOT NULL GROUP BY package_key').all();
    const postMap = new Map(postRows.map((row) => [row.package_key, row.at]));
    const installedParam = searchParams.get('installed');
    const watch = searchParams.get('watch') === '1';
    const muted = searchParams.get('muted') === null ? false : searchParams.get('muted') === '1';
    const userLabel = searchParams.get('userLabel') || null;
    const favorite = searchParams.get('favorite') === '1';
    const compatible = searchParams.get('compatible') === '1';
    const ignoredUpdates = searchParams.get('ignoreUpdates') === '1';
    const system = searchParams.get('system') || null;
    const pending = searchParams.get('pending') === '1';
    const onlyNew = searchParams.get('new') === '1';
    const newWindow = searchParams.get('nw') || '7d';
    const newCutoff = onlyNew ? newWindowCutoff(newWindow, settings) : null;
    const derivedSettings = onlyNew && NEW_WINDOW_HOURS[newWindow]
      ? { ...settings, newWindowHours: NEW_WINDOW_HOURS[newWindow] }
      : settings;
    const onlyChanged = searchParams.get('changed') === '1';
    const pendingKeys = new Set(pending ? availableUpdates().map((item) => item.key) : []);

    let items = source === 'store' ? [] : filterPackages({
      types,
      q,
      generation: searchParams.get('generation') || null,
      label: searchParams.get('label') || null,
      userLabel,
      watch,
      muted,
      includeAbsent: searchParams.get('absent') === '1',
      favorite,
      compatible,
      ignoredUpdates,
      system,
      installed: installedParam === '1' ? true : installedParam === '0' ? false : null,
    }).map((pkg) => withDerived({ ...pkg, source: 'public' }, derivedSettings, postMap.get(pkg.key) || null));

    if (pending) items = items.filter((item) => pendingKeys.has(item.key));
    if (onlyNew) items = items.filter((item) => item.isNew && (!newCutoff || Date.parse(item.first_seen_at) >= Date.parse(newCutoff)));
    if (onlyChanged) items = items.filter((item) => item.isChanged);

    if (source !== 'public') {
      const needle = q.toLowerCase();
      const generation = searchParams.get('generation');
      const label = searchParams.get('label');
      const catalogRows = allPackages();
      const catalogBySlug = new Map(catalogRows.map((row) => [row.key, row]));
      const catalogByTitle = new Map();
      for (const row of catalogRows) {
        const key = normalizeStoreMatch(row.name);
        if (!catalogByTitle.has(key)) catalogByTitle.set(key, []);
        catalogByTitle.get(key).push(row);
      }
      const systemRows = getDb().prepare('SELECT package_key, system_id FROM module_systems').all();
      const favoriteSystems = new Set(getLocalSystems().filter((row) => row.favorite).map((row) => row.id));
      const compatibleKeys = new Set(systemRows.filter((row) => favoriteSystems.has(row.system_id)).map((row) => row.package_key));
      const systemKeys = new Set(system === null ? [] : systemRows.filter((row) => row.system_id === system).map((row) => row.package_key));
      let storeItems = storeProducts(2000, sort === 'updated' ? 'updated' : 'seen').items
        .map((row) => ({ row, match: storeCatalogMatch(row, catalogBySlug, catalogByTitle) }))
        .filter(({ row, match }) => !types.length || types.includes('module'))
        .filter(({ row }) => !generation || row.verified_version === generation)
        .filter(({ row }) => !label || ['premium', 'store'].includes(label))
        .filter(({ row }) => !needle || [row.title, row.creator, row.description_full, row.description, ...(row.tags || [])]
          .some((value) => String(value || '').toLowerCase().includes(needle)))
        .filter(({ match }) => installedParam !== '1' || Boolean(match?.installed))
        .filter(({ match }) => installedParam !== '0' || !match?.installed)
        .filter(({ match }) => !watch || Boolean(match?.watch))
        .filter(({ match }) => muted === Boolean(match?.muted))
        .filter(({ match }) => !favorite || Boolean(match?.favorite))
        .filter(({ match }) => !ignoredUpdates || Boolean(match?.ignoreUpdates))
        .filter(({ match }) => !userLabel || (match?.userLabels || []).includes(userLabel))
        .filter(({ match }) => !compatible || compatibleKeys.has(match?.key))
        .filter(({ match }) => !system || systemKeys.has(match?.key))
        .filter(({ match }) => !pending || pendingKeys.has(match?.key))
        .filter(() => searchParams.get('absent') !== '1')
        .map(({ row, match }) => storePackage(row, derivedSettings, match));
      if (onlyNew) storeItems = storeItems.filter((item) => item.isNew && (!newCutoff || Date.parse(item.first_seen_at) >= Date.parse(newCutoff)));
      if (onlyChanged) storeItems = storeItems.filter((item) => item.isChanged);
      items.push(...storeItems);
    }

    sortPackages(items, sort, order);
    const total = items.length;
    return sendJson(res, 200, { items: items.slice(offset, offset + limit), total, offset, limit });
  }

  if (pathname.startsWith('/api/preview/') && method === 'GET') {
    const key = decodeURIComponent(pathname.slice('/api/preview/'.length));
    try {
      const preview = await getPreviewFor(key);
      if (!preview) return sendJson(res, 404, { error: 'Package not found' });
      return sendJson(res, 200, preview);
    } catch (error) {
      return sendJson(res, 502, { error: error.message });
    }
  }

  if (pathname.startsWith('/api/thumbnail/') && method === 'GET') {
    const key = decodeURIComponent(pathname.slice('/api/thumbnail/'.length));
    try {
      const result = await getThumbnail(key);
      if (!result) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': result.contentType, 'Cache-Control': 'public, max-age=86400' });
      return fs.createReadStream(result.file).pipe(res);
    } catch (error) {
      res.writeHead(502, { 'Content-Type': 'text/plain' });
      return res.end(error.message);
    }
  }

  if (pathname.startsWith('/api/package/')) {
    const key = decodeURIComponent(pathname.slice('/api/package/'.length));
    const pkg = getPackage(key);
    if (!pkg) return sendJson(res, 404, { error: 'Package not found' });
    if (method === 'GET') {
      const settings = getSettings();
      const detail = getDetail(key);
      const history = getEvents({ key, limit: 100 });
      const post = getDb().prepare('SELECT published_at, url FROM patreon_posts WHERE package_key = ? ORDER BY published_at DESC LIMIT 1').get(key);
      const capability = detail ? { systems: [], requires: [], ...(detail.capability || capabilityFromCatalog({ ...detail, labels: pkg.labels })) } : null;
      return sendJson(res, 200, { package: withDerived(pkg, settings, post?.published_at || null), detail, history, systems: getModuleSystems(key), post, capability });
    }
    if (method === 'POST') {
      const patch = await readBody(req);
      return sendJson(res, 200, { package: saveUserState(key, patch) });
    }
  }

  if (pathname === '/api/local' && method === 'GET') {
    return sendJson(res, 200, { dataPath: dataPath(), systems: getLocalSystemViews(), modules: getLocalModules() });
  }

  if (pathname === '/api/local/test' && method === 'POST') {
    try { return sendJson(res, 200, await testRemote((await readBody(req)).url)); }
    catch (error) { return sendJson(res, 502, { error: error.message }); }
  }

  if (pathname === '/api/local/scan' && method === 'POST') {
    try { return sendJson(res, 200, await scanLocalInstall()); } catch (error) { return sendJson(res, 500, { error: error.message }); }
  }

  if (pathname === '/api/local/favorite' && method === 'POST') {
    const body = await readBody(req);
    return sendJson(res, 200, { systems: setLocalSystemFavorite(body.id, body.favorite) });
  }

  if (pathname === '/api/install' && method === 'POST') {
    const body = await readBody(req);
    if (!body.key) return sendJson(res, 400, { error: 'key is required' });
    try { return sendJson(res, 200, await installPackage(body.key, { dryRun: Boolean(body.dryRun) })); }
    catch (error) { return sendJson(res, 502, { error: error.message }); }
  }

  if (pathname === '/api/install/artifact' && method === 'POST') {
    const body = await readBody(req);
    if (!body.url) return sendJson(res, 400, { error: 'url is required' });
    try { return sendJson(res, 200, await installArtifact(body, { dryRun: Boolean(body.dryRun) })); }
    catch (error) { return sendJson(res, 502, { error: error.message }); }
  }

  if (pathname === '/api/uninstall' && method === 'POST') {
    const body = await readBody(req);
    if (!body.key) return sendJson(res, 400, { error: 'key is required' });
    try { return sendJson(res, 200, uninstallPackage(body.key)); }
    catch (error) { return sendJson(res, 500, { error: error.message }); }
  }

  if (pathname === '/api/updates' && method === 'GET') {
    return sendJson(res, 200, { items: availableUpdates(), history: listUpdateHistory(30) });
  }

  if (pathname === '/api/updates/apply' && method === 'POST') {
    const body = await readBody(req);
    const keys = Array.isArray(body.keys) ? body.keys : [];
    if (!keys.length) return sendJson(res, 400, { error: 'Select at least one module' });
    try { return sendJson(res, 200, { results: await applyUpdates(keys, { dryRun: Boolean(body.dryRun) }) }); }
    catch (error) { return sendJson(res, 200, { results: keys.map((key) => ({ key, status: 'error', code: 'server', error: error.message })) }); }
  }

  if (pathname === '/api/updates/rollback' && method === 'POST') {
    try { return sendJson(res, 200, rollbackUpdate((await readBody(req)).id)); }
    catch (error) { return sendJson(res, 500, { error: error.message }); }
  }

  if (pathname === '/api/manifest/systems' && method === 'POST') {
    try { return sendJson(res, 200, await fetchManifest((await readBody(req)).key)); }
    catch (error) { return sendJson(res, 502, { error: error.message }); }
  }

  if (pathname === '/api/events' && method === 'GET') {
    const limit = Math.min(Number(searchParams.get('limit')) || 60, 200);
    return sendJson(res, 200, { items: getEvents({ limit, since: searchParams.get('since') }) });
  }

  if (pathname === '/api/sync' && method === 'GET') {
    return sendJson(res, 200, syncStatus());
  }

  if (pathname === '/api/sync' && method === 'POST') {
    const result = await runSync();
    return sendJson(res, 200, result);
  }

  if (pathname === '/api/snapshots' && method === 'GET') {
    return sendJson(res, 200, { items: listSnapshots(20) });
  }

  if (pathname === '/api/backup/export' && method === 'GET') {
    const file = exportBackup();
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${path.basename(file)}"`,
      'Cache-Control': 'no-store',
    });
    const stream = fs.createReadStream(file);
    stream.on('close', () => fs.rmSync(file, { force: true }));
    return stream.pipe(res);
  }

  if (pathname === '/api/backup/create' && method === 'POST') {
    const file = exportBackup();
    return sendJson(res, 200, { path: file, name: path.basename(file), createdAt: new Date().toISOString() });
  }

  if (pathname === '/api/backup/list' && method === 'GET') {
    return sendJson(res, 200, { items: listBackups() });
  }

  if (pathname === '/api/backup/import' && method === 'POST') {
    try {
      const prepared = importBackup(await readRaw(req));
      closeDb();
      try {
        finishImport(prepared.temp);
        openDb();
      } catch (error) {
        openDb();
        throw error;
      }
      return sendJson(res, 200, { importedAt: new Date().toISOString(), backupPath: prepared.backup });
    }
    catch (error) { return sendJson(res, 502, { error: error.message }); }
  }

  if (pathname === '/api/settings' && method === 'GET') {
    return sendJson(res, 200, getSettings());
  }

  if (pathname === '/api/settings' && method === 'PUT') {
    const settings = setSettings(await readBody(req));
    configureSchedule();
    configurePatreonSchedule();
    return sendJson(res, 200, settings);
  }

  if (pathname === '/api/presets' && method === 'GET') {
    return sendJson(res, 200, { items: listPresets() });
  }

  if (pathname === '/api/presets' && method === 'POST') {
    const body = await readBody(req);
    if (!body.name || !body.query) return sendJson(res, 400, { error: 'name and query are required' });
    return sendJson(res, 201, addPreset(String(body.name), String(body.query)));
  }

  if (pathname.startsWith('/api/presets/') && method === 'DELETE') {
    deletePreset(Number(pathname.split('/').pop()));
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/detail' && method === 'POST') {
    const body = await readBody(req);
    if (!body.key) return sendJson(res, 400, { error: 'key is required' });
    try {
      return sendJson(res, 200, await fetchDetail(body.key, Boolean(body.force)));
    } catch (error) {
      return sendJson(res, 502, { error: error.message });
    }
  }

  return sendJson(res, 404, { error: 'Unknown API route' });
}

function serveStatic(res, pathname) {
  const safe = path.normalize(pathname).replace(/^([/\\])+/, '');
  const target = path.join(DIST, safe);
  if (!target.startsWith(DIST)) {
    res.writeHead(403); return res.end('Forbidden');
  }
  const file = fs.existsSync(target) && fs.statSync(target).isFile() ? target : path.join(DIST, 'index.html');
  if (!fs.existsSync(file)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('Build the frontend with npm run build, or run npm run dev.');
  }
  const cacheControl = file.endsWith('index.html') ? 'no-cache' : pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600';
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': cacheControl });
  fs.createReadStream(file).pipe(res);
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    try {
      if (url.pathname === '/api/stream') return streamEvents(req, res);
      if (url.pathname.startsWith('/media/patreon/')) {
        const name = path.basename(decodeURIComponent(url.pathname.slice('/media/patreon/'.length)));
        const file = path.join(DATA_DIR, 'patreon-images', name);
        const allowed = /^[0-9]+\.(png|jpe?g|webp|avif)$/i.test(name);
        if (!allowed || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('Not found'); }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'public, max-age=86400' });
        return fs.createReadStream(file).pipe(res);
      }
      if (url.pathname.startsWith('/media/')) {
        const name = decodeURIComponent(url.pathname.slice('/media/'.length));
        const file = assetPath(name);
        if (!file) { res.writeHead(404); return res.end('Not found'); }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'public, max-age=3600' });
        return fs.createReadStream(file).pipe(res);
      }
      if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
      return serveStatic(res, url.pathname === '/' ? '/index.html' : url.pathname);
    } catch (error) {
      if (!res.headersSent) sendJson(res, 500, { error: error.message });
      else res.end();
    }
  });
}

function streamEvents(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  });
  res.write('data: {"type":"connected"}\n\n');
  const unsubscribe = subscribe((message) => res.write(`data: ${JSON.stringify(message)}\n\n`));
  const heartbeat = setInterval(() => res.write(': keepalive\n\n'), 25000);
  req.on('close', () => { clearInterval(heartbeat); unsubscribe(); });
}

export function startServer() {
  const server = createServer();
  server.listen(PORT, HOST, () => {
    console.log(`Foundry Sonar API listening on http://${HOST}:${PORT}`);
  });
  return server;
}
