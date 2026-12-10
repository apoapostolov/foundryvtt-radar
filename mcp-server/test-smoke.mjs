import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(here, 'server.js')],
  env: { ...process.env, RADAR_API_URL: process.env.RADAR_API_URL || 'http://127.0.0.1:4173' },
});
const client = new Client({ name: 'sonar-mcp-smoke', version: '14.0.0' });
await client.connect(transport);

const listed = await client.listTools();
console.log(`tools=${listed.tools.length}`);

const checks = [
  ['radar_status', {}],
  ['radar_search', { query: 'package', limit: 2 }],
  ['radar_store', { limit: 2 }],
  ['radar_updates', {}],
  ['radar_local', {}],
  ['radar_foundry_status', {}],
  ['radar_foundry_data', {}],
  ['radar_sync_status', {}],
  ['radar_patreon_health', {}],
  ['radar_patreon_status', {}],
  ['radar_patreon_creators', { limit: 2 }],
  ['radar_patreon_posts', { limit: 2 }],
  ['radar_patreon_post_sync_status', {}],
  ['radar_patreon_identify_status', {}],
  ['radar_patreon_product_discovery_status', {}],
  ['radar_patreon_artifact_scan_status', {}],
  ['radar_cache_stats', {}],
  ['radar_backup_list', {}],
  ['radar_settings_get', {}],
  ['radar_llm_providers', {}],
  ['radar_llm_presets', {}],
  ['radar_events', { limit: 2 }],
  ['radar_gallery', {}],
  ['radar_snapshots', {}],
];

let failures = 0;
for (const [name, args] of checks) {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) {
    failures += 1;
    console.log(`${name}: FAIL ${result.content[0]?.text}`);
  } else {
    console.log(`${name}: OK`);
  }
}

await client.close();
console.log(`failures=${failures}`);
if (failures) process.exit(1);
