# Foundry VTT Radar

Foundry VTT Radar is a local discovery console for Foundry VTT systems, modules and worlds. It keeps a dated snapshot of the public Foundry package directory in SQLite, shows what changed between snapshots, and helps you decide what to install or update on your own Foundry server.

The interface reads only cached data. A background collector snapshots the directory every 60 minutes by default, and **Sync now** starts a snapshot on demand. Package ranking uses a discovery score driven by update recency, first appearance and version updates. The table starts with 300 rows and can load the rest of the catalog in steps.

Current release: 0.1.0.

![Foundry VTT Radar](assets/hero.png)

## Get started

Requires Node.js. From a checkout of this repository:

```bash
npm install
npm run dev
```

The UI opens at `http://127.0.0.1:5173` and the API listens at `http://127.0.0.1:4173`. To run the built app instead, use `npm run build` followed by `npm start`. A one-off snapshot is available with `npm run sync`. For a persistent Windows service, run `scripts/install-service.ps1` from an elevated PowerShell. It installs NSSM service `FoundryRadar` with automatic start.

## MCP for AI agents

The repository includes a stdio MCP server in `mcp-server/`. It uses the same local API as the web UI, so agents can search the catalog, inspect metadata and source links, sync feeds, and manage installed packages. Start Radar before connecting an agent.

Install the MCP dependencies from the repository root:

```bash
cd mcp-server
npm install
```

Add this server to an MCP client that starts local processes. Replace the path when the checkout lives elsewhere. The `RADAR_API_URL` value may be omitted when the API uses `http://127.0.0.1:4173`.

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

The server exposes 15 tools. Discovery tools cover catalog search, package facts, preview media and source links, store products, updates, and detected local packages. Sync tools start the feed sync and report progress. Change tools install, update, uninstall, roll back, rescan, and mark packages. Agents should call `radar_install` or `radar_update` with `dryRun: true` before applying a change.

## Agent setup

An AI agent can install the app and configure the MCP server from a shell. Skip `git clone` when the checkout already exists.

```bash
git clone https://github.com/apoapostolov/foundryvtt-radar.git
cd foundryvtt-radar
npm install
cd mcp-server && npm install && cd ..
npm run dev
```

The agent then writes the MCP JSON above into the client config. Restart the client so it loads the new server. Verify the connection by calling `radar_status`.

See [MCP server setup](mcp-server/README.md) and the [Radar agent skill](skills/foundry-vtt-radar/SKILL.md) for the full tool and API contract.

## What you can do

**Browse and filter the catalog.** The table view is the default, with one-line rows and ellipsis normalization so names and descriptions stay readable. Hovering a row opens a preview with the normalized description and media found on the Foundry catalog page, GitHub or Patreon. The grid view uses locally cached hero images from the same sources, with a designed fallback when no image is available. The package drawer groups text into tabs: Description first, then Release Notes and Changelog for GitHub or GitLab projects, Product Update for store items, or Patreon Post for creator-linked products. Search, type and version filters, saved views, and a filter for packages that support your systems are available in the toolbar.

**Track what matters.** The activity feed records new arrivals and version updates. Watch or star a package, add labels and notes, and mark packages as installed or muted. Detected systems stay in the sidebar for quick access. Entries with a GitHub release or a Patreon post also offer **Review Changes**, which opens release notes, a changelog, and a plain-language update note when an AI provider is connected.

**Match the catalog to your install.** Settings accept a local Foundry data folder, a running Foundry server over HTTP, or both. Radar reads `system.json` and `module.json` from either source, marks installed packages and records the systems each module declares. The default data folder is `C:/FoundryData.14/Data`; set `RADAR_FOUNDRY_DATA` or change `localDataPath` in settings.

**Install, update and remove packages.** The detail panel installs a package from the release archive named by its manifest, updates an outdated module, and moves an installed folder to the Recycle Bin. Each change keeps a backup, and updates can be rolled back from history. Protected premium packages link to the Foundry Package Installer instead. See [Updates and local installs](docs/updates-and-local-installs.md).

**Follow the Store feed.** Radar reads public Foundry Store products and their product pages for price, description, update date, rating, Foundry versions and screenshots. The **Feed source** dropdown on the main page merges the public catalog and Store feed by default. Store cards carry a gold Store chip and a large price. The dedicated Store feed page adds card and table views, update-date sorting, thumbnail zoom and a detail drawer with source description and screenshots. See [How catalog data is collected](docs/catalog-data.md).

**Follow Patreon creators.** With Patreon client credentials in the service environment, Radar reads posts from the creators you support and links manifests or archive zips found in those posts. Linked packages receive a Patreon badge and can be sorted by post time. See [How catalog data is collected](docs/catalog-data.md).

**Use an AI model.** The **AI** button in the header opens provider setup. Add an OpenAI-compatible endpoint such as Ollama, OpenRouter or OpenAI, a generic OAuth bearer-token provider, or one of the Codex, Claude, Grok and OpenCode presets. Codex and Grok use a browser device-code login with a copyable code and an approval page. Claude opens its browser approval page and finishes with the callback code. OpenCode Go and Zen read their keys from the service environment; Go also gets the required session header. Test a provider, then generate a short grounded summary for any package. When a summary exists, it becomes the description in the hover card and detail drawer.

The first real snapshot held 6,761 packages: 6,224 modules, 533 systems and 4 worlds.

## Data source and limits

There is no public JSON API for the Foundry package directory. The collector fetches the public catalog pages at `foundryvtt.com` and parses their HTML. A change to that site's layout can break the collector until it is repaired. Radar stores what it parses in `.data/radar.sqlite` and serves the UI from that store, so browsing does not depend on the live site. See [How catalog data is collected](docs/catalog-data.md).

## Documentation

- [Release notes for 0.1.0](docs/release-notes/0.1.0.md)
- [Changelog](CHANGELOG.md)
- [How catalog data is collected](docs/catalog-data.md)
- [Updates and local installs](docs/updates-and-local-installs.md)
- [MCP server setup](mcp-server/README.md)
- [Radar agent skill](skills/foundry-vtt-radar/SKILL.md)

## Assets

The app icon (`assets/icon.png`), hero image (`assets/hero.png`) and favicon (`assets/favicon.ico` and `assets/favicon.svg`) ship with the repository. `assets/fvtt-d20.png` is the unmodified Foundry Community Content Kit file used in the dial. The app presents these files as a media gallery arranged like a chat attachment group.
