<p align="center">
  <img src="assets/hero-icon.png" width="96" alt="Foundry Sonar mark: a sonar die with signal rings">
</p>

<h1 align="center">Foundry VTT Sonar</h1>

<p align="center">Find, track, and install Foundry VTT systems, modules, and worlds from a local catalog.</p>

<p align="center">
  <a href="https://github.com/apoapostolov/foundryvtt-sonar/releases/latest"><img src="https://img.shields.io/github/v/release/apoapostolov/foundryvtt-sonar?label=version&color=7EE787&labelColor=071017" alt="Latest release"></a>
  <a href="https://github.com/apoapostolov/foundryvtt-sonar/releases/latest"><img src="https://img.shields.io/github/release-date/apoapostolov/foundryvtt-sonar?label=released&color=22D3EE&labelColor=071017" alt="Release date"></a>
  <a href="https://github.com/apoapostolov/foundryvtt-sonar/actions/workflows/docker-build.yml"><img src="https://github.com/apoapostolov/foundryvtt-sonar/actions/workflows/docker-build.yml/badge.svg" alt="Docker build"></a>
  <a href="docker-compose.yml"><img src="https://img.shields.io/badge/Docker_Compose-file-14B8A6?logo=docker&logoColor=071017&labelColor=071017" alt="Docker Compose file"></a>
  <a href="https://github.com/apoapostolov/foundryvtt-sonar/pkgs/container/foundryvtt-sonar"><img src="https://img.shields.io/badge/GHCR-14.0.0-0E7490?logo=docker&logoColor=7EE787&labelColor=071017" alt="GHCR image"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-38BDF8?labelColor=071017" alt="MIT license"></a>
</p>

<img src="assets/hero.png" width="100%" alt="Foundry Sonar sonar die on a dark field">

Foundry Sonar keeps a dated copy of the public Foundry package directory on your machine. You can see what changed, read the details, and install or update packages without depending on a live catalog page while you browse.

## What's new in 14.0.0

Foundry Sonar 14.0.0 is the first public release. It brings package discovery, update tracking, store and Patreon feeds, AI summaries, and local install tools together in one app.

## Features

- Catalog snapshots. Sonar saves dated public directory snapshots in SQLite, refreshed every 180 minutes or with Sync now.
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
- Patreon posts. Page through all cached posts, read attachment names and discovered manifests, and install matched packages from post hover cards.- Product discovery. Find module and system manifests in posts or ZIP files and install matched packages from the post hover card.

| ![Patreon creators view](docs/screenshots/05-patreon-creators.png) | ![Patreon posts view](docs/screenshots/06-patreon-posts.png) |
| --- | --- |
| Patreon creators | Patreon posts |

- AI summaries. Configure providers, choose a description language, generate grounded summaries and turn on post automations.
- Local installs. Scan a Foundry data folder or server, mark installed systems and modules, and read compatibility from manifests.
- Data controls. Tune cache settings, prune aged cache data, create or import SQLite backups, review recent backups, set auto backup days, and connect agents through the 50-tool MCP server.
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

## Run with Docker Compose

Requires Docker with Compose. Create a `docker-compose.yml` file with the published image:

```yaml
services:
  sonar:
    image: ghcr.io/apoapostolov/foundryvtt-sonar:14.0.0
    container_name: foundryvtt-sonar
    restart: unless-stopped
    ports:
      - "4173:4173"
    environment:
      HOST: 0.0.0.0
      PORT: 4173
      RADAR_DATA: /data
      RADAR_FOUNDRY_DATA: /foundry-data
    volumes:
      - sonar-data:/data
      - ${FOUNDRY_DATA_PATH:-./foundry-data}:/foundry-data:ro

volumes:
  sonar-data:
```

Start it with:

```bash
docker compose up -d
```

The app opens at `http://127.0.0.1:4173`. Sonar data is stored in the `sonar-data` volume. To scan a local Foundry installation, set `FOUNDRY_DATA_PATH` before starting the stack:

```bash
FOUNDRY_DATA_PATH=/path/to/FoundryData docker compose up -d
```

## Connect Patreon

Create an OAuth client in the [Patreon developer portal](https://www.patreon.com/platform/documentation/oauth). Use a name you recognize, such as Foundry VTT Sonar, and register this redirect URI:

```text
http://127.0.0.1:4173/api/patreon/callback
```

Copy the client ID and client secret. In Sonar, open **Services**, find **Patreon**, and select **Configure**. Enter the client ID, client secret, and the same redirect URI, then save. Select **Connect Patreon** and approve the request on Patreon. When the browser returns to Sonar, select **Sync posts**. Creators, posts, attachments, and product mentions then appear in the Patreon pages.

If your Patreon client already uses `http://localhost:30002/callback`, keep that URI in both Patreon and Sonar. Run `node scripts/patreon-callback.mjs` before selecting **Connect Patreon** so the local relay can pass the callback back to Sonar.

Credentials and tokens stay in the local Sonar database. The saved secret is never shown again.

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

The server exposes 50 tools. Discovery tools cover catalog search, package facts, preview media, source links, store products, updates, local installs, events, gallery media and snapshots. Patreon tools cover account health, creators, posts, post sync, attachment and manifest discovery, identification, and product discovery. Maintenance tools cover cache stats, settings, and database backups. AI tools manage providers and cached summaries. Change tools install, update, uninstall, roll back, rescan, and mark packages. Agents should call `radar_install` or `radar_update` with `dryRun: true` before applying a change.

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

- [Release notes for 14.0.0](docs/release-notes/14.0.0.md)
- [Changelog](CHANGELOG.md)
- [How catalog data is collected](docs/catalog-data.md)
- [Updates and local installs](docs/updates-and-local-installs.md)
- [MCP server setup](mcp-server/README.md)
- [Sonar agent skill](skills/foundry-vtt-sonar/SKILL.md)
- [MIT license](LICENSE)

## Assets

The app icon, hero image and favicons ship with the repository. `assets/fvtt-d20.png` is the unmodified Foundry Community Content Kit file used in the dial.
