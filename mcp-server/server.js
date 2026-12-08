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
  if (!response.ok) throw new Error(body.error || `Radar HTTP ${response.status}`);
  return body;
}

const text = (value) => JSON.stringify(value, null, 2).slice(0, MAX_CHARS);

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

const tools = [
  { name: 'radar_status', description: 'Radar health, catalog totals, and sync state', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_search', description: 'Find packages in the local Foundry catalog', inputSchema: { type: 'object', properties: {
    query: { type: 'string', description: 'Name, author, or description text' }, type: { type: 'string', enum: ['module', 'system', 'world'] },
    source: { type: 'string', enum: ['all', 'public', 'store'] }, generation: { type: 'string' }, installState: { type: 'string', enum: ['pending', 'installed', 'uninstalled'] },
    sort: { type: 'string', enum: ['updated', 'score', 'seen', 'changed', 'name', 'author'] }, limit: { type: 'number', minimum: 1, maximum: 500 },
  } } },
  { name: 'radar_get_package', description: 'Package facts, capability data, and source links', inputSchema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] } },
  { name: 'radar_preview', description: 'Source description, media, and facts for a package', inputSchema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] } },
  { name: 'radar_store', description: 'Public Foundry Store products with prices and product links', inputSchema: { type: 'object', properties: { limit: { type: 'number', minimum: 1, maximum: 2000 } } } },
  { name: 'radar_updates', description: 'Installed modules with newer catalog versions and update history', inputSchema: { type: 'object', properties: {} } },
  { name: 'radar_local', description: 'Detected local Foundry systems and modules', inputSchema: { type: 'object', properties: {} } },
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
  if (name === 'radar_store') return request(`/api/store/products?limit=${Math.min(args.limit || 200, 2000)}`);
  if (name === 'radar_updates') return request('/api/updates');
  if (name === 'radar_local') return request('/api/local');
  if (name === 'radar_sync') return request('/api/feeds/sync', { method: 'POST', body: '{}' });
  if (name === 'radar_sync_status') return request('/api/sync/status');
  if (name === 'radar_install') return request('/api/install', { method: 'POST', body: JSON.stringify({ key: args.key, dryRun: Boolean(args.dryRun) }) });
  if (name === 'radar_uninstall') return request('/api/uninstall', { method: 'POST', body: JSON.stringify({ key: args.key }) });
  if (name === 'radar_update') return request('/api/updates/apply', { method: 'POST', body: JSON.stringify({ keys: args.keys, dryRun: Boolean(args.dryRun) }) });
  if (name === 'radar_rollback') return request('/api/updates/rollback', { method: 'POST', body: JSON.stringify({ id: args.id }) });
  if (name === 'radar_scan_local') return request('/api/local/scan', { method: 'POST', body: '{}' });
  if (name === 'radar_mark') {
    const patch = {};
    for (const key of ['watch', 'muted', 'installed', 'favorite', 'ignoreUpdates', 'labels', 'note']) {
      if (args[key] !== undefined) patch[key] = args[key];
    }
    return request(`/api/package/${encodeURIComponent(args.key)}`, { method: 'POST', body: JSON.stringify(patch) });
  }
  throw new Error(`Unknown tool: ${name}`);
}

const server = new Server({ name: 'foundryvtt-radar', version: '0.1.0' }, { capabilities: { tools: {} } });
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
