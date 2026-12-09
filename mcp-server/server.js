import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const API = process.env.RADAR_API_URL || 'http://127.0.0.1:4173';
const MAX_CHARS = 20000;

async function request(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    signal: AbortSignal.timeout(options.timeout || 60000),
  });
  const text = await response.text();
  let body;
  try { body = text ? JSON.parse(text) : {}; } catch { body = { text }; }
  if (!response.ok) throw new Error(body.error || `Sonar HTTP ${response.status}`);
  return body;
}

const text = (value) => JSON.stringify(value, null, 2).slice(0, MAX_CHARS);
const post = (path, body = {}) => request(path, { method: 'POST', body: JSON.stringify(body) });
const withQuery = (path, params) => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params || {})) {
    if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
  }
  const suffix = query.toString();
  return suffix ? `${path}?${suffix}` : path;
};

function linksFor(key, data) {
  const pkg = data.package || {};
  const links = [];
  const add = (label, url) => {
    if (url && !links.some((item) => item.url === url)) links.push({ label, url });
  };
  add('Foundry catalog', `https://foundryvtt.com/packages/${pkg.slug}`);
  if (/patreon\.com/i.test(pkg.source_url || '')) add('Patreon creator', pkg.source_url);
  else add('Source page', pkg.source_url);
  add('Manifest', pkg.manifest_url || data.detail?.manifestUrl);
  add('Patreon post', data.post?.url);
  add('Purchase page', data.capability?.purchaseUrl);
  add('Author page', pkg.author_url);
  return { key, name: pkg.name, links };
}

function redactSettings(settings) {
  return Object.fromEntries(Object.entries(settings || {}).map(([key, value]) => (
    /secret|token|key|password/i.test(key) && value ? [key, '[redacted]'] : [key, value]
  )));
}

const tools = [
  { name: 'radar_status', description: 'Sonar health, catalog totals, and sync state', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_search', description: 'Find packages in the local Foundry catalog', inputSchema: { type: 'object', properties: {
    query: { type: 'string', description: 'Name, author, or description text' }, type: { type: 'string', enum: ['module', 'system', 'world'] },
    source: { type: 'string', enum: ['all', 'public', 'store'] }, generation: { type: 'string' }, installState: { type: 'string', enum: ['pending', 'installed', 'uninstalled'] },
    sort: { type: 'string', enum: ['updated', 'score', 'seen', 'changed', 'name', 'author'] }, limit: { type: 'number', minimum: 1, maximum: 500 },
  } } },
  { name: 'radar_get_package', description: 'Package facts, capability data, and source links', inputSchema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] } },
  { name: 'radar_preview', description: 'Source description, media, and facts for a package', inputSchema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] } },
  { name: 'radar_detail', description: 'Fetch or refresh detail data for one package', inputSchema: { type: 'object', properties: { key: { type: 'string' }, force: { type: 'boolean' } }, required: ['key'] } },
  { name: 'radar_store', description: 'Public Foundry Store products with prices and product links', inputSchema: { type: 'object', properties: { limit: { type: 'number', minimum: 1, maximum: 2000 } } } },
  { name: 'radar_store_sync', description: 'Start a public Foundry Store feed sync', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_updates', description: 'Installed modules with newer catalog versions and update history', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_local', description: 'Detected local Foundry systems and modules', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_local_test', description: 'Test a remote Foundry UI address', inputSchema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] } },
  { name: 'radar_local_favorite', description: 'Set a detected local system as favorite', inputSchema: { type: 'object', properties: { id: { type: 'string' }, favorite: { type: 'boolean' } }, required: ['id'] } },
  { name: 'radar_foundry_status', description: 'Foundry Store connection status', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_foundry_data', description: 'Captured Foundry Store response statistics', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_sync', description: 'Start catalog, store, and Patreon feed sync', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_sync_status', description: 'Current progress of the unified feed sync', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_install', description: 'Install a package into the configured Foundry data folder', inputSchema: { type: 'object', properties: { key: { type: 'string' }, dryRun: { type: 'boolean' } }, required: ['key'] } },
  { name: 'radar_uninstall', description: 'Move an installed module to the Recycle Bin', inputSchema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] } },
  { name: 'radar_update', description: 'Update one or more installed modules', inputSchema: { type: 'object', properties: { keys: { type: 'array', items: { type: 'string' }, minItems: 1 }, dryRun: { type: 'boolean' } }, required: ['keys'] } },
  { name: 'radar_rollback', description: 'Restore an updated module from its backup', inputSchema: { type: 'object', properties: { id: { type: 'number', minimum: 1 } }, required: ['id'] } },
  { name: 'radar_scan_local', description: 'Rescan the configured Foundry install and refresh detected packages', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_mark', description: 'Set watch, mute, installed, favorite, ignore, labels, or note on a package', inputSchema: { type: 'object', properties: {
    key: { type: 'string' }, watch: { type: 'boolean' }, muted: { type: 'boolean' }, installed: { type: 'boolean' },
    favorite: { type: 'boolean' }, ignoreUpdates: { type: 'boolean' }, labels: { type: 'array', items: { type: 'string' } }, note: { type: 'string' },
  }, required: ['key'] } },

  { name: 'radar_patreon_health', description: 'Combined Patreon connection, sync, identify, product discovery, and cache health', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_patreon_status', description: 'Patreon account connection status and stored counts', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_patreon_creators', description: 'List cached Patreon creators', inputSchema: { type: 'object', properties: { limit: { type: 'number', minimum: 1, maximum: 500 } } } },
  { name: 'radar_patreon_posts', description: 'List cached Patreon posts', inputSchema: { type: 'object', properties: { limit: { type: 'number', minimum: 1, maximum: 500 } } } },
  { name: 'radar_patreon_creator', description: 'One creator with tiers, posts, and discovered products', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  { name: 'radar_patreon_sync', description: 'Sync Patreon creator metadata and start cached post indexing', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_patreon_post_sync', description: 'Start background Patreon post indexing, optionally for one campaign', inputSchema: { type: 'object', properties: { campaignId: { type: 'string' } } } },
  { name: 'radar_patreon_post_sync_status', description: 'Progress and errors for background Patreon post indexing', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_patreon_identify', description: 'Classify cached Patreon posts in the background', inputSchema: { type: 'object', properties: { limit: { type: 'number', minimum: 1, maximum: 500 } } } },
  { name: 'radar_patreon_identify_status', description: 'Progress and errors for Patreon post identification', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_patreon_product_discovery', description: 'Discover products from cached Patreon posts', inputSchema: { type: 'object', properties: { limit: { type: 'number', minimum: 1, maximum: 500 } } } },
  { name: 'radar_patreon_product_discovery_status', description: 'Progress and errors for cached product discovery', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_patreon_scan_artifacts', description: 'Inspect cached post attachment and body links for manifests and installable archives', inputSchema: { type: 'object', properties: { limit: { type: 'number', minimum: 1, maximum: 500 } } } },
  { name: 'radar_patreon_artifact_scan_status', description: 'Progress and results for cached post artifact scanning', inputSchema: { type: 'object', properties: {} } },

  { name: 'radar_cache_stats', description: 'Cache size and file counts', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_backup_list', description: 'List stored database backups', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_backup_create', description: 'Create a consistent database backup', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_backup_import', description: 'Validate and import a SQLite backup encoded as base64', inputSchema: { type: 'object', properties: { data: { type: 'string' } }, required: ['data'] } },
  { name: 'radar_settings_get', description: 'Read settings with secrets redacted', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_settings_update', description: 'Update non-secret Sonar settings', inputSchema: { type: 'object', properties: {
    remoteUrl: { type: 'string' }, localDataPath: { type: 'string' }, sourceMode: { type: 'string' }, syncIntervalMinutes: { type: 'number' },
    newWindowHours: { type: 'number' }, changedWindowHours: { type: 'number' }, remoteProbeLimit: { type: 'number' },
    patreonSyncIntervalDays: { type: 'number' }, patreonAutoIdentify: { type: 'boolean' }, patreonAutoDiscover: { type: 'boolean' },
    patreonMaxAgeDays: { type: 'number' }, patreonPostPages: { type: 'number' }, cacheModsMetadata: { type: 'boolean' },
    cacheModsImages: { type: 'boolean' }, cachePatreonMetadata: { type: 'boolean' }, cachePatreonImages: { type: 'boolean' },
    cachePeriodDays: { type: 'number' }, autoBackupDays: { type: 'number' }, aiLanguage: { type: 'string' },
  } } },

  { name: 'radar_llm_providers', description: 'List configured AI providers', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_llm_presets', description: 'List AI provider presets', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_llm_models', description: 'List models for an AI provider', inputSchema: { type: 'object', properties: { providerId: { type: 'number' }, force: { type: 'boolean' } } } },
  { name: 'radar_package_summary', description: 'Read a cached AI package summary', inputSchema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] } },
  { name: 'radar_summarize', description: 'Generate an AI package summary from cached facts', inputSchema: { type: 'object', properties: { key: { type: 'string' }, force: { type: 'boolean' }, providerId: { type: 'number' } }, required: ['key'] } },
  { name: 'radar_activity_review', description: 'Read review data for an activity event', inputSchema: { type: 'object', properties: { event: { type: 'number' } }, required: ['event'] } },
  { name: 'radar_review_summarize', description: 'Generate an AI summary for an activity event', inputSchema: { type: 'object', properties: { eventId: { type: 'number' }, mode: { type: 'string', enum: ['notes', 'commits'] }, force: { type: 'boolean' } }, required: ['eventId'] } },

  { name: 'radar_events', description: 'Recent catalog activity events', inputSchema: { type: 'object', properties: { limit: { type: 'number', minimum: 1, maximum: 200 }, since: { type: 'string' } } } },
  { name: 'radar_gallery', description: 'Product media shipped with Sonar', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_snapshots', description: 'Recent catalog snapshots', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_manifest_systems', description: 'Fetch systems declared by one package manifest', inputSchema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] } },
];

async function dispatch(name, args = {}) {
  const p = new URLSearchParams();
  if (name === 'radar_status') {
    const [health, bootstrap, sync] = await Promise.all([request('/api/health'), request('/api/bootstrap'), request('/api/sync/status')]);
    return { health, stats: bootstrap.stats, sync };
  }
  if (name === 'radar_search') {
    if (args.query) p.set('q', args.query);
    if (args.type) p.set('type', args.type);
    if (args.source && args.source !== 'all') p.set('source', args.source);
    if (args.generation) p.set('generation', args.generation);
    if (args.installState === 'pending') p.set('pending', '1');
    if (args.installState === 'installed') p.set('installed', '1');
    if (args.installState === 'uninstalled') p.set('installed', '0');
    p.set('sort', args.sort || 'updated');
    p.set('limit', String(Math.min(args.limit || 100, 500)));
    return request(`/api/packages?${p}`);
  }
  if (name === 'radar_get_package') {
    const data = await request(`/api/package/${encodeURIComponent(args.key)}`);
    return { package: data.package, capability: data.capability || null, post: data.post || null, ...linksFor(args.key, data) };
  }
  if (name === 'radar_preview') return request(`/api/preview/${encodeURIComponent(args.key)}`);
  if (name === 'radar_detail') return post('/api/detail', { key: args.key, force: Boolean(args.force) });
  if (name === 'radar_store') return request(`/api/store/products?limit=${Math.min(args.limit || 200, 2000)}`);
  if (name === 'radar_store_sync') return post('/api/store/sync');
  if (name === 'radar_updates') return request('/api/updates');
  if (name === 'radar_local') return request('/api/local');
  if (name === 'radar_local_test') return post('/api/local/test', { url: args.url });
  if (name === 'radar_local_favorite') return post('/api/local/favorite', { id: args.id, favorite: args.favorite !== false });
  if (name === 'radar_foundry_status') return request('/api/foundry/status');
  if (name === 'radar_foundry_data') return request('/api/foundry/data');
  if (name === 'radar_sync') return post('/api/feeds/sync');
  if (name === 'radar_sync_status') return request('/api/sync/status');
  if (name === 'radar_install') return post('/api/install', { key: args.key, dryRun: Boolean(args.dryRun) });
  if (name === 'radar_uninstall') return post('/api/uninstall', { key: args.key });
  if (name === 'radar_update') return post('/api/updates/apply', { keys: args.keys, dryRun: Boolean(args.dryRun) });
  if (name === 'radar_rollback') return post('/api/updates/rollback', { id: args.id });
  if (name === 'radar_scan_local') return post('/api/local/scan');
  if (name === 'radar_mark') {
    const patch = {};
    for (const key of ['watch', 'muted', 'installed', 'favorite', 'ignoreUpdates', 'labels', 'note']) {
      if (args[key] !== undefined) patch[key] = args[key];
    }
    return post(`/api/package/${encodeURIComponent(args.key)}`, patch);
  }

  if (name === 'radar_patreon_health') {
    const [status, postSync, artifacts, identify, products, cache] = await Promise.all([
      request('/api/patreon/status'), request('/api/patreon/post-sync'), request('/api/patreon/artifacts/status'), request('/api/patreon/identify-status'),
      request('/api/patreon/product-discovery'), request('/api/cache/stats'),
    ]);
    return { status, postSync, artifacts, identify, products, cache };
  }
  if (name === 'radar_patreon_status') return request('/api/patreon/status');
  if (name === 'radar_patreon_creators') return request(withQuery('/api/patreon/creators', { limit: args.limit }));
  if (name === 'radar_patreon_posts') return request(withQuery('/api/patreon/posts', { limit: args.limit }));
  if (name === 'radar_patreon_creator') return request(withQuery('/api/patreon/creator', { id: args.id }));
  if (name === 'radar_patreon_sync') return post('/api/patreon/sync');
  if (name === 'radar_patreon_post_sync') return post('/api/patreon/post-sync', { campaignId: args.campaignId });
  if (name === 'radar_patreon_post_sync_status') return request('/api/patreon/post-sync');
  if (name === 'radar_patreon_identify') return post('/api/patreon/identify', { limit: args.limit || 50 });
  if (name === 'radar_patreon_identify_status') return request('/api/patreon/identify-status');
  if (name === 'radar_patreon_product_discovery') return post('/api/patreon/product-discovery', { limit: args.limit || 200 });
  if (name === 'radar_patreon_product_discovery_status') return request('/api/patreon/product-discovery');
  if (name === 'radar_patreon_scan_artifacts') return post('/api/patreon/artifacts/scan', { limit: args.limit || 100 });
  if (name === 'radar_patreon_artifact_scan_status') return request('/api/patreon/artifacts/status');

  if (name === 'radar_cache_stats') return request('/api/cache/stats');
  if (name === 'radar_backup_list') return request('/api/backup/list');
  if (name === 'radar_backup_create') return post('/api/backup/create');
  if (name === 'radar_backup_import') {
    return request('/api/backup/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: Buffer.from(args.data, 'base64'),
      timeout: 120000,
    });
  }
  if (name === 'radar_settings_get') return { settings: redactSettings(await request('/api/settings')) };
  if (name === 'radar_settings_update') {
    const allowed = [
      'remoteUrl', 'localDataPath', 'sourceMode', 'syncIntervalMinutes', 'newWindowHours', 'changedWindowHours',
      'remoteProbeLimit', 'patreonSyncIntervalDays', 'patreonAutoIdentify', 'patreonAutoDiscover', 'patreonMaxAgeDays',
      'patreonPostPages', 'cacheModsMetadata', 'cacheModsImages', 'cachePatreonMetadata', 'cachePatreonImages',
      'cachePeriodDays', 'autoBackupDays', 'aiLanguage',
    ];
    const patch = {};
    for (const key of allowed) if (args[key] !== undefined) patch[key] = args[key];
    return { settings: redactSettings(await request('/api/settings', { method: 'PUT', body: JSON.stringify(patch) })) };
  }

  if (name === 'radar_llm_providers') return request('/api/llm/providers');
  if (name === 'radar_llm_presets') return request('/api/presets');
  if (name === 'radar_llm_models') return request(withQuery('/api/llm/models', { providerId: args.providerId, force: args.force ? '1' : '' }));
  if (name === 'radar_package_summary') return request(withQuery('/api/llm/summary', { key: args.key }));
  if (name === 'radar_summarize') return post('/api/llm/summarize', { key: args.key, force: Boolean(args.force), providerId: args.providerId });
  if (name === 'radar_activity_review') return request(withQuery('/api/activity/review', { event: args.event }));
  if (name === 'radar_review_summarize') return post('/api/activity/review/summarize', { eventId: args.eventId, mode: args.mode || 'notes', force: Boolean(args.force) });

  if (name === 'radar_events') return request(withQuery('/api/events', { limit: args.limit, since: args.since }));
  if (name === 'radar_gallery') return request('/api/gallery');
  if (name === 'radar_snapshots') return request('/api/snapshots');
  if (name === 'radar_manifest_systems') return post('/api/manifest/systems', { key: args.key });

  throw new Error(`Unknown tool: ${name}`);
}

const server = new Server({ name: 'foundryvtt-sonar', version: '14.0.0' }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
server.setRequestHandler(CallToolRequestSchema, async (req) => {
  try {
    const result = await dispatch(req.params.name, req.params.arguments || {});
    return { content: [{ type: 'text', text: text(result) }] };
  } catch (error) {
    return { content: [{ type: 'text', text: JSON.stringify({ error: error.message }) }], isError: true };
  }
});
await server.connect(new StdioServerTransport());
