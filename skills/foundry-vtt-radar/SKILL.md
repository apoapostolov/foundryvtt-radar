---
name: foundry-vtt-radar
description: Use for Foundry Radar discovery via MCP, CLI, and API.
version: 1.0.0
author: Foundry VTT Radar
license: UNLICENSED
metadata:
  hermes:
    tags: ["family:agent-interop", "product:foundry-vtt", "role:operator"]
    related_skills: []
---

## When to Use

Use this skill before any Radar tool call, API request, or CLI snapshot when the task touches Foundry package discovery or local package management.

Use Radar through its MCP server when the server is connected. Use the HTTP API only for endpoints the MCP does not expose or for troubleshooting. Use the CLI for snapshot and service tasks.

Load your client's applicable MCP setup guidance before editing its config.

## Start and connect

Radar must be running before any tool call. The UI uses `http://127.0.0.1:5173` and the API uses `http://127.0.0.1:4173`.

```bash
git clone https://github.com/apoapostolov/foundryvtt-radar.git
cd foundryvtt-radar
npm install
cd mcp-server && npm install && cd ..
npm run dev
```

Skip `git clone` when the checkout exists. For a built app, use `npm run build` then `npm start`. For a persistent Windows service, run `scripts/install-service.ps1` from elevated PowerShell.

MCP client config:

```json
{
  "mcpServers": {
    "foundryvtt-radar": {
      "command": "node",
      "args": ["C:/git-public/foundryvtt-radar/mcp-server/server.js"],
      "env": {
        "RADAR_API_URL": "http://127.0.0.1:4173"
      }
    }
  }
}
```

Restart the client after config changes, then call `radar_status`. The server caps each result at 20,000 characters. Narrow a search when the result is truncated.

## Discover packages

Call `radar_status` first when you need catalog totals, recent activity, or sync state.

Use `radar_search` for catalog discovery. Pass `query`, `type`, `generation`, `installState`, `sort`, `limit`, and `source`. The `source` values are `all`, `public`, and `store`. The default `all` merges both feeds. The `installState` values are `pending`, `installed`, and `uninstalled`. Use `sort: "updated"` for the Radar discovery view.

Use `radar_get_package` for one package. It returns package facts, capability data, and a `links` array. The links include Foundry catalog, source or Patreon creator page, manifest, Patreon post, purchase page, and author page. Use `radar_preview` for the source description and ordered media.

Use `radar_store` for public Foundry Store products with prices and product-page links. Use `radar_updates` for installed modules with newer versions and update history. Use `radar_local` for detected local systems and modules.

## Sync

Call `radar_sync` to force the catalog, store, and Patreon feeds to refresh. Call `radar_sync_status` until `running` is false. Sync first after changing settings or scraping rules.

## Change local packages

Install, update, uninstall, and rollback tools change files in the configured Foundry data folder. Call them only when the user asked for the change.

1. Call `radar_install` with `dryRun: true`. Read `downloadUrl`, `target`, `existing`, and `status`.
2. Treat `status: "planned"` as a preview. Do not call without `dryRun` until the user approves the real install.
3. Call `radar_install` again without `dryRun` after approval.
4. Call `radar_scan_local` after install, update, or uninstall so Radar refreshes its detected packages.
5. Use `radar_update` with `keys` and `dryRun: true` before applying updates. Use `radar_rollback` with an update history `id` to restore a backup.
6. Use `radar_uninstall` only on explicit request. It moves the installed folder to the Recycle Bin.

Protected packages return `status: "error"` and `code: "protected"`. Stop and report the purchase link instead of trying another download route. Radar has no arbitrary reboot tool. Use `radar_scan_local` to refresh the installed list.

Use `radar_mark` for `watch`, `muted`, `installed`, `favorite`, `ignoreUpdates`, `labels`, and `note` on a package. Marking is safer than installing and does not need separate approval.

## HTTP API fallback

All routes are on `http://127.0.0.1:4173`. URL-encode package keys such as `module:scale-handles` as `module%3Ascale-handles`.

```bash
curl http://127.0.0.1:4173/api/health
curl -G --data-urlencode 'q=Scale Handles' 'http://127.0.0.1:4173/api/packages'
curl 'http://127.0.0.1:4173/api/package/module%3Ascale-handles'
curl 'http://127.0.0.1:4173/api/preview/module%3Ascale-handles'
curl 'http://127.0.0.1:4173/api/updates'
curl 'http://127.0.0.1:4173/api/local'
curl 'http://127.0.0.1:4173/api/store/products?limit=100'
```

Write routes use JSON bodies:

```bash
curl -X POST 'http://127.0.0.1:4173/api/feeds/sync' -H 'Content-Type: application/json' -d '{}'
curl -X POST 'http://127.0.0.1:4173/api/install' -H 'Content-Type: application/json' -d '{"key":"module:scale-handles","dryRun":true}'
curl -X POST 'http://127.0.0.1:4173/api/updates/apply' -H 'Content-Type: application/json' -d '{"keys":["module:scale-handles"],"dryRun":true}'
curl -X POST 'http://127.0.0.1:4173/api/local/scan' -H 'Content-Type: application/json' -d '{}'
```

Use `npm run sync` from the repository root for a one-off public catalog snapshot. Use `RADAR_API_URL` when the MCP server and Radar API run on different hosts.
