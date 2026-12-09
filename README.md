<p align="center">
  <img src="assets/hero-icon.png" width="96" alt="Foundry Sonar mark: a sonar die with signal rings">
</p>

<h1 align="center">Foundry Sonar</h1>

<p align="center">Find, track, and install Foundry VTT systems, modules, and worlds from a local catalog.</p>

<p align="center">
  <img src="https://img.shields.io/badge/Type-local%20app-555" alt="Type: Local app">
  <img src="https://img.shields.io/badge/Data-SQLite-555" alt="Data: SQLite">
  <img src="https://img.shields.io/badge/Agents-MCP-555" alt="Agents: MCP">
</p>

<img src="assets/hero.png" width="100%" alt="Foundry Sonar sonar die on a dark field">

Foundry Sonar keeps a dated copy of the public Foundry package directory on your machine. You can see what changed, read the details, and install or update packages without depending on a live catalog page while you browse.

## What's new in 14.0.0

- Patreon creators and posts. Sonar reads the creators you support, their tiers and posts, post age, access state, and a hover card with post details. A sort control orders the creator list.
- Products found in posts. Cached Patreon posts are checked for module or system manifests and archive links. Linked packages appear in the catalog with a Patreon label and post time.
- Post attachments. Each post lists its attachments by name. Files you can access get a download link; locked files show a locked state.
- Foundry Store feed and installs. Public Store products carry price, description, update date, rating, Foundry versions and screenshots. The feed can merge with the public catalog, and public packages can be installed from the app. Protected products link to their store page.
- AI providers, language and automations. Provider presets cover OpenAI-compatible endpoints, OAuth bearer providers, Codex, Claude, Grok and OpenCode. AI descriptions can use the source language or a chosen language. At the end of post sync, Sonar can identify new posts and discover products from them.
- Cache settings. Module metadata and images, Patreon metadata and images, and the cache period are controlled in settings. The settings panel shows the current cache size.
- Import, export and automatic backup. Export downloads a SQLite file. Import accepts a SQLite file and saves a backup of the previous database. The auto backup interval is set in days.
- Unified tables and headers. Table rows use one line with ellipsis normalization. Headers follow the same style across views, and a long detail in an item list wraps while keeping the item name readable.
- Per-view sorting. Each catalog view keeps its own sort order.
- Visual refresh. The icon and hero use a sonar-die mark with signal rings.

## Features

- Catalog snapshots. Sonar saves dated public directory snapshots in SQLite, refreshed every 60 minutes or with Sync now.
- Browse and filter. Search by name, filter by type, Foundry version and compatibility, and sort each view its own way.
- Package details. Read descriptions, release notes, changelogs, product updates and Patreon posts with cached artwork and hover previews.

| ![All packages view](docs/screenshots/01-all-packages.png) | ![Package drawer](docs/screenshots/02-package-drawer.png) |
| --- | --- |
| All packages | Package drawer |

- Activity feed. See new arrivals and version changes. Watch or star packages, add labels and notes, and mark items muted.
- Updates. Compare installed versions with the catalog, preview a change with a dry run, apply it and roll back from a backup.
- Foundry Store. Follow public products with prices, descriptions, screenshots and versions. Install public packages or open protected product pages.

| ![Updates view](docs/screenshots/03-updates.png) | ![Store feed](docs/screenshots/04-store-feed.png) |
| --- | --- |
| Updates | Store feed |

- Patreon creators. Follow the creators you support, their tiers, post times, age tags and access state in one list.
- Patreon posts. Read cached posts with attachment names and download links for files you can access.
- Product discovery. Find module and system manifests or archives in posts and open the linked packages.

| ![Patreon creators view](docs/screenshots/05-patreon-creators.png) | ![Patreon posts view](docs/screenshots/06-patreon-posts.png) |
| --- | --- |
| Patreon creators | Patreon posts |

- AI summaries. Configure providers, choose a description language, generate grounded summaries and turn on post automations.
- Local installs. Scan a Foundry data folder or server, mark installed systems and modules, and read compatibility from manifests.
- Data controls. Tune cache settings, import or export SQLite data, set auto backup days, and connect agents through the 15-tool MCP server.

| ![AI settings view](docs/screenshots/07-ai-settings.png) | ![Local installs view](docs/screenshots/08-local-installs.png) |
| --- | --- |
| AI settings | Local installs |

## Get started

Requires Node.js. From a checkout of this repository:

```bash
npm install
npm run dev
```

The UI opens at `http://127.0.0.1:5173` and the API listens at `http://127.0.0.1:4173`. To run the built app, use `npm run build` followed by `npm start`. A one-off catalog snapshot is available with `npm run sync`. For a persistent Windows service, run `scripts/install-service.ps1` from an elevated PowerShell. It installs NSSM service `FoundrySonar` with automatic start.

## MCP for AI agents

The repository includes a stdio MCP server in `mcp-server/`. It uses the same local API as the web UI, so agents can search the catalog, inspect metadata and source links, sync feeds, and manage installed packages. Start Sonar before connecting an agent.

Install the MCP dependencies from the repository root:

```bash
cd mcp-server
npm install
```

Add this server to an MCP client that starts local processes. Replace the path when the checkout lives elsewhere. The `RADAR_API_URL` value may be omitted when the API uses `http://127.0.0.1:4173`.

```json
{
  "mcpServers": {
    "foundryvtt-sonar": {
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

An agent can install the app from a shell. Skip `git clone` when the checkout already exists.

```bash
git clone https://github.com/apoapostolov/foundryvtt-sonar.git
cd foundryvtt-sonar
npm install
cd mcp-server && npm install && cd ..
npm run dev
```

The agent then writes the MCP JSON above into the client config and restarts the client. Verify the connection by calling `radar_status`. See [MCP server setup](mcp-server/README.md) and the [Sonar agent skill](skills/foundry-vtt-sonar/SKILL.md) for the full tool and API contract.

## Data source and limits

There is no public JSON API for the Foundry package directory. The collector fetches the public catalog pages at `foundryvtt.com` and parses their HTML. A change to that site's layout can break collection until the parser is repaired. Sonar stores what it parses in `.data/radar.sqlite` and serves the UI from that store, so browsing does not depend on the live site. The first real snapshot held 6,761 packages: 6,224 modules, 533 systems and 4 worlds. See [How catalog data is collected](docs/catalog-data.md).

## Documentation

- [Release notes for 0.1.0](docs/release-notes/0.1.0.md)
- [Changelog](CHANGELOG.md)
- [How catalog data is collected](docs/catalog-data.md)
- [Updates and local installs](docs/updates-and-local-installs.md)
- [MCP server setup](mcp-server/README.md)
- [Sonar agent skill](skills/foundry-vtt-sonar/SKILL.md)
- [MIT license](LICENSE)

## Assets

The app icon, hero image and favicons ship with the repository. `assets/fvtt-d20.png` is the unmodified Foundry Community Content Kit file used in the dial.
