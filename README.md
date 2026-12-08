# Foundry VTT Radar

Foundry VTT Radar is a local discovery console for Foundry VTT systems, modules and worlds. It keeps a dated snapshot of the public Foundry package directory in SQLite, shows what changed between snapshots, and helps you decide what to install or update on your own Foundry server.

The interface reads only cached data. A background collector snapshots the directory every 60 minutes by default, and **Sync now** starts a snapshot on demand. Package ranking uses a discovery score driven by update recency, first appearance and version bumps.

![Foundry VTT Radar](assets/hero.png)

## Get started

Requires Node.js. From a checkout of this repository:

```bash
npm install
npm run dev
```

The UI opens at `http://127.0.0.1:5173` and the API listens at `http://127.0.0.1:4173`. To run the built app instead, use `npm run build` followed by `npm start`. A one-off snapshot is available with `npm run sync`.

## What you can do

**Browse and filter the catalog.** The table view is the default, with one-line rows and ellipsis normalization so names and descriptions stay readable. The grid view uses locally cached hero images discovered from Foundry catalog pages, GitHub READMEs and Patreon pages, with a designed fallback when no image is available. You can search by name, filter by type and Foundry version, and filter for packages compatible with your systems.

**Track what matters.** The activity feed records new arrivals and version changes. Watch or star a package, add labels and notes, and mark packages as installed or muted. Favorite systems stay in the sidebar for quick access.

**Match the catalog to your install.** Radar scans the local Foundry data folder, marks installed systems and modules, and reads system compatibility from local manifests. The default data folder is `C:/FoundryData.14/Data`; set `RADAR_FOUNDRY_DATA` to use another path.

**Review and apply updates.** The updates list compares installed module versions with catalog versions. A dry run previews an update before any change. You can update selected packages or all of them, and each update gets a backup you can roll back. See [Updates and local installs](docs/updates-and-local-installs.md).

The first real snapshot held 6,761 packages: 6,224 modules, 533 systems and 4 worlds.

## Data source and limits

There is no public JSON API for the Foundry package directory. The collector fetches the public catalog pages at `foundryvtt.com` and parses their HTML. A change to that site's layout can break the collector until it is repaired. Radar stores what it parses in `.data/radar.sqlite` and serves the UI from that store, so browsing does not depend on the live site. See [How catalog data is collected](docs/catalog-data.md).

## Documentation

- [How catalog data is collected](docs/catalog-data.md)
- [Updates and local installs](docs/updates-and-local-installs.md)

## Assets

The app icon (`assets/icon.png`), hero image (`assets/hero.png`) and favicon (`assets/favicon.ico` and `assets/favicon.svg`) ship with the repository. `assets/fvtt-d20.png` is the unmodified Foundry Community Content Kit file used in the dial. The app presents these files as a media gallery arranged like a chat attachment group.
