import { CATALOG, USER_AGENT } from './config.js';
import { capabilityFromCatalog, parseDetail, parseLastPage, parseListing } from './parse.js';
import {
  createSnapshot,
  finishSnapshot,
  getDb,
  getPackage,
  getSettings,
  markAbsent,
  saveDetail,
  upsertPackage,
} from './db.js';

let running = false;
let scheduleTimer;
const listeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emit(payload) {
  const message = { type: 'sync', ...payload, at: new Date().toISOString() };
  for (const fn of listeners) {
    try { fn(message); } catch { /* a dead listener never blocks a sync */ }
  }
}

export function configureSchedule() {
  if (scheduleTimer) clearInterval(scheduleTimer);
  const minutes = Number(getSettings().syncIntervalMinutes);
  if (!Number.isFinite(minutes) || minutes <= 0) return 0;
  const interval = Math.max(1, minutes);
  scheduleTimer = setInterval(() => {
    runSync().catch((error) => console.error('Scheduled sync failed:', error.message));
  }, interval * 60000);
  scheduleTimer.unref();
  return interval;
}

export function syncStatus() {
  const row = getDb().prepare('SELECT id, started_at, finished_at, status, counts FROM snapshots ORDER BY id DESC LIMIT 1').get();
  return { running, last: row ? { ...row, counts: JSON.parse(row.counts || '{}') } : null };
}

async function fetchText(url, attempts = 3) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml' },
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.text();
    } catch (error) {
      lastError = error;
      if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
    }
  }
  throw lastError;
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

export async function runSync() {
  if (running) return { started: false, reason: 'already-running' };
  running = true;
  const settings = getSettings();
  const snapshotId = createSnapshot();
  const isBaseline = snapshotId === 1;
  const counts = { module: 0, system: 0, world: 0, total: 0, new: 0, changed: 0 };
  const errors = [];
  const seen = new Set();

  emit({ phase: 'start', snapshotId });

  try {
    for (const [type, source] of Object.entries(CATALOG)) {
      let firstPage;
      try {
        firstPage = await fetchText(source.url);
      } catch (error) {
        errors.push(`${type}: ${error.message}`);
        continue;
      }

      const lastPage = Math.min(parseLastPage(firstPage), Number(settings.maxPagesPerType) || 200);
      const pages = [firstPage];
      const urls = [];
      for (let page = 2; page <= lastPage; page += 1) urls.push(`${source.url}?page=${page}`);

      const rest = await mapLimit(urls, Number(settings.requestConcurrency) || 6, async (url) => {
        try { return await fetchText(url); } catch (error) { errors.push(`${url}: ${error.message}`); return null; }
      });
      pages.push(...rest.filter(Boolean));

      const nowMs = Date.now();
      const items = [];
      for (const html of pages) items.push(...parseListing(html, type, nowMs));
      const unique = [...new Map(items.map((item) => [item.key, item])).values()];
      counts[type] = unique.length;

      emit({ phase: 'fetched', type, count: unique.length, pages: pages.length });

      for (const item of unique) {
        const result = upsertPackage(item, new Date().toISOString(), isBaseline);
        if (result.isNew) counts.new += 1;
        if (result.versionChanged) counts.changed += 1;
        seen.add(item.key);
      }
    }

    counts.total = counts.module + counts.system + counts.world;
    if (errors.length === 0 && seen.size > 0) {
      const existing = getDb().prepare('SELECT key FROM packages WHERE absent_since IS NULL').all();
      markAbsent(existing.map((row) => row.key).filter((key) => !seen.has(key)), new Date().toISOString());
    }

    finishSnapshot(snapshotId, counts, errors, errors.length ? 'partial' : 'done');
    emit({ phase: 'done', snapshotId, counts, errors });
    return { started: true, snapshotId, counts, errors };
  } catch (error) {
    finishSnapshot(snapshotId, counts, [error.message], 'failed');
    emit({ phase: 'error', snapshotId, message: error.message });
    return { started: true, snapshotId, counts, errors: [error.message] };
  } finally {
    running = false;
  }
}

export async function fetchDetail(key, force = false) {
  const cached = getDb().prepare('SELECT payload, fetched_at FROM detail_cache WHERE package_key = ?').get(key);
  const pkg = getPackage(key);
  const normalize = (detail) => {
    if (!detail) return detail;
    const capability = detail.capability || (detail.description ? capabilityFromCatalog({ ...detail, labels: pkg?.labels }) : null);
    if (capability) { capability.systems ||= []; capability.requires ||= []; }
    return { ...detail, capability };
  };
  if (cached && !force) return { ...normalize(JSON.parse(cached.payload)), fetchedAt: cached.fetched_at, cached: true };
  if (!pkg) return null;
  const html = await fetchText(`https://foundryvtt.com/packages/${pkg.slug}`);
  const detail = parseDetail(html);
  if (getSettings().cacheModsMetadata !== false) saveDetail(key, detail);
  return { ...normalize(detail), fetchedAt: new Date().toISOString(), cached: false };
}
