# Foundry VTT Radar MCP server

Stdio MCP server for the local Radar API at `http://127.0.0.1:4173`. The root README has the install and client config steps: [MCP for AI agents](../README.md#mcp-for-ai-agents).

Run with:

```bash
node C:/git-public/foundryvtt-radar/mcp-server/server.js
```

Optional environment:

- `RADAR_API_URL` overrides the Radar API base URL.

Tools:

- Discovery: `radar_status`, `radar_search`, `radar_get_package`, `radar_preview`, `radar_store`, `radar_updates`, `radar_local`
- Sync: `radar_sync`, `radar_sync_status`
- Changes: `radar_install`, `radar_uninstall`, `radar_update`, `radar_rollback`, `radar_scan_local`, `radar_mark`

`radar_get_package` adds Foundry, source, manifest, Patreon, purchase, and author links. `radar_store` returns product prices and product-page links. Destructive tools should be used only with an explicit user request.

For the agent-facing CLI and API contract, see the [Radar agent skill](../skills/foundry-vtt-radar/SKILL.md).
