# Foundry Sonar MCP server

Stdio MCP server for the local Sonar API at `http://127.0.0.1:4173`. The root README has the install and client config steps: [MCP for AI agents](../README.md#mcp-for-ai-agents).

Run with:

```bash
node C:/git-public/foundryvtt-radar/mcp-server/server.js
```

Optional environment:

- `RADAR_API_URL` overrides the Sonar API base URL.

The server exposes 52 tools grouped by purpose:

- Discovery: `radar_status`, `radar_search`, `radar_get_package`, `radar_preview`, `radar_detail`, `radar_store`, `radar_updates`, `radar_local`, `radar_events`, `radar_gallery`, `radar_snapshots`
- Foundry connection: `radar_local_test`, `radar_foundry_status`, `radar_foundry_data`
- Sync: `radar_sync`, `radar_sync_status`, `radar_store_sync`, `radar_scan_local`
- Patreon: `radar_patreon_health`, `radar_patreon_status`, `radar_patreon_creators`, `radar_patreon_posts`, `radar_patreon_creator`, `radar_patreon_sync`, `radar_patreon_post_sync`, `radar_patreon_post_sync_status`, `radar_patreon_identify`, `radar_patreon_identify_status`, `radar_patreon_product_discovery`, `radar_patreon_product_discovery_status`, `radar_patreon_scan_artifacts`, `radar_patreon_artifact_scan_status`
- Maintenance: `radar_cache_stats`, `radar_backup_list`, `radar_backup_create`, `radar_backup_import`, `radar_settings_get`, `radar_settings_update`
- AI: `radar_llm_providers`, `radar_llm_presets`, `radar_llm_models`, `radar_package_summary`, `radar_summarize`, `radar_activity_review`, `radar_review_summarize`
- Package changes: `radar_install`, `radar_uninstall`, `radar_update`, `radar_rollback`, `radar_local_favorite`, `radar_mark`, `radar_manifest_systems`

Secrets are not exposed by `radar_settings_get`. `radar_settings_update` accepts only non-secret settings. Backup import takes base64 SQLite data and validates it before replacing the local database. Destructive tools should be used only with an explicit user request.

For the agent-facing CLI and API contract, see the [Sonar agent skill](../skills/foundry-vtt-sonar/SKILL.md).
