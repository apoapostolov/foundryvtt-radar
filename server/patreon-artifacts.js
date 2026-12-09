import path from 'node:path';
import AdmZip from 'adm-zip';
import { USER_AGENT } from './config.js';
import {
  getDb,
  getPatreonPostsForArtifactBackfill,
  getPendingPatreonArtifacts,
  savePatreonPostArtifacts,
  updatePatreonPostArtifact,
} from './db.js';

const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;
const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;

const artifactJob = {
  running: false,
  startedAt: null,
  finishedAt: null,
  processed: 0,
  installable: 0,
  errors: 0,
  backfilled: 0,
};

export function artifactScanStatus() {
  return { ...artifactJob, errors: artifactJob.errors };
}

function decode(value) {
  return String(value || '')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function isJsonUrl(value) {
  return /\/(?:module|system)\.json(?:\?|$)/i.test(value) || /\.json(?:\?|$)/i.test(value);
}

function isArchiveUrl(value) {
  return /\.zip(?:\?|$)/i.test(value);
}

export function collectArtifactCandidates(post, included = []) {
  const attributes = post.attributes || {};
  const body = attributes.content ?? attributes.body;
  const attachmentIds = new Set([
    ...(post.relationships?.attachments?.data || []).map((entry) => entry.id),
    ...(post.relationships?.attachments_media?.data || []).map((entry) => entry.id),
  ]);
  const attachments = included.filter((entry) => attachmentIds.has(entry.id));
  const sources = [
    decode(attributes.title || ''),
    decode(typeof body === 'string' ? body : JSON.stringify(body || '')),
    ...attachments.map((entry) => decode(entry.attributes?.file_name || entry.attributes?.name || '')),
    ...attachments.map((entry) => decode(entry.attributes?.download_url || entry.attributes?.url || '')),
  ].join(' ');
  const urls = [...new Set(sources.match(/https?:\/\/[^\s<>"')]+/g) || [])];
  return urls
    .filter((url) => isJsonUrl(url) || isArchiveUrl(url))
    .map((url) => ({
      url,
      name: attachments.find((entry) => decode(entry.attributes?.download_url || entry.attributes?.url || '') === url)?.attributes?.file_name || null,
      kind: isJsonUrl(url) ? 'manifest' : 'archive',
    }));
}

async function fetchLimited(url, maxBytes) {
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: '*/*' },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const length = Number(response.headers.get('content-length') || 0);
  if (length && length > maxBytes) throw new Error('File is too large to inspect');
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > maxBytes) throw new Error('File is too large to inspect');
  return buffer;
}

function manifestFromZip(buffer) {
  const zip = new AdmZip(buffer);
  const entry = zip.getEntries().find((item) => /(?:^|\/)(module|system)\.json$/i.test(item.entryName));
  if (!entry) return null;
  const manifest = JSON.parse(entry.getData().toString('utf8').replace(/^\uFEFF/, ''));
  return {
    id: manifest.id || null,
    name: manifest.name || manifest.title || null,
    version: manifest.version || null,
    type: /(?:^|\/)system\.json$/i.test(entry.entryName) ? 'system' : 'module',
  };
}

function packageKeyFor(manifest, url) {
  if (!manifest) return null;
  const rows = getDb().prepare('SELECT key, slug, name FROM packages').all();
  const normalized = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const idKey = manifest.id ? `${manifest.type === 'system' ? 'system' : 'module'}:${manifest.id}` : null;
  return rows.find((row) => row.key === idKey)?.key
    || rows.find((row) => normalized(row.slug) === normalized(manifest.id) || normalized(row.name) === normalized(manifest.name))?.key
    || rows.find((row) => url.toLowerCase().includes(String(row.slug || '').toLowerCase()))?.key
    || null;
}

async function inspectArtifact(artifact) {
  if (artifact.kind === 'archive') {
    const buffer = await fetchLimited(artifact.url, MAX_ARCHIVE_BYTES);
    const manifest = manifestFromZip(buffer);
    const packageKey = packageKeyFor(manifest, artifact.url);
    return {
      name: manifest?.name || artifact.name || path.basename(new URL(artifact.url).pathname),
      packageKey,
      packageName: manifest?.name || null,
      version: manifest?.version || null,
      status: packageKey ? 'installable' : 'download',
    };
  }
  const buffer = await fetchLimited(artifact.url, MAX_MANIFEST_BYTES);
  const manifest = JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/, ''));
  const type = /\/system\.json(?:\?|$)/i.test(artifact.url) ? 'system' : 'module';
  const normalized = { id: manifest.id, name: manifest.name || manifest.title, version: manifest.version, type };
  const packageKey = packageKeyFor(normalized, artifact.url);
  return {
    name: normalized.name || artifact.name || path.basename(new URL(artifact.url).pathname),
    packageKey,
    packageName: normalized.name || null,
    version: normalized.version || null,
    status: packageKey ? 'installable' : 'download',
  };
}

export function backfillArtifactCandidates(limit = 500) {
  const rows = getPatreonPostsForArtifactBackfill(limit);
  let added = 0;
  for (const row of rows) {
    const attachments = [];
    try { attachments.push(...(JSON.parse(row.attachments || '[]'))); }
    catch { /* ignore malformed cached attachments */ }
    const candidates = collectArtifactCandidates({
      id: row.id,
      attributes: { title: row.title, content: row.content },
      relationships: { attachments_media: { data: attachments.map((item) => ({ id: item.id })) } },
    }, attachments.map((item) => ({ id: item.id, attributes: { file_name: item.name, download_url: item.url } })));
    if (!candidates.length) continue;
    savePatreonPostArtifacts(row.id, candidates);
    added += 1;
  }
  return added;
}

export async function scanPatreonArtifacts(limit = 100) {
  const backfilled = backfillArtifactCandidates(500);
  const rows = getPendingPatreonArtifacts(limit);
  const result = { processed: 0, installable: 0, errors: 0, total: rows.length, backfilled };
  for (const artifact of rows) {
    try {
      const info = await inspectArtifact(artifact);
      updatePatreonPostArtifact(artifact.id, {
        name: info.name,
        package_key: info.packageKey,
        package_name: info.packageName,
        version: info.version,
        status: info.status,
        error: null,
        discovered_at: new Date().toISOString(),
      });
      result.processed += 1;
      if (info.packageKey) result.installable += 1;
    } catch (error) {
      updatePatreonPostArtifact(artifact.id, { status: 'error', error: error.message, discovered_at: new Date().toISOString() });
      result.processed += 1;
      result.errors += 1;
    }
  }
  return result;
}

export function startArtifactScan(limit = 100) {
  if (artifactJob.running) return false;
  Object.assign(artifactJob, {
    running: true,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    processed: 0,
    installable: 0,
    errors: 0,
    backfilled: 0,
  });
  void scanPatreonArtifacts(limit).then((result) => {
    Object.assign(artifactJob, result, { running: false, finishedAt: new Date().toISOString() });
  }).catch((error) => {
    artifactJob.errors += 1;
    artifactJob.running = false;
    artifactJob.finishedAt = new Date().toISOString();
    console.error('Patreon artifact scan failed:', error.message);
  });
  return true;
}
