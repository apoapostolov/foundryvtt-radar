# How catalog data is collected

Foundry VTT Radar reads the public package directory at `foundryvtt.com`. The site has no public JSON API, so the collector fetches the HTML listing and detail pages and parses them. A layout change on that site can break collection until the parser is repaired.

## Snapshots

A snapshot writes the parsed packages to SQLite at `.data/radar.sqlite`. The collector runs every 60 minutes by default, records each snapshot with its counts, and diffs the new snapshot against the previous one. New arrivals, version changes and packages that disappeared are derived from that diff.

The first real snapshot held 6,761 packages: 6,224 modules, 533 systems and 4 worlds.

`npm run sync` runs one snapshot in the foreground and prints the result as JSON. The API also accepts a snapshot request at `POST /api/sync`, which is what the UI's **Sync now** button uses. While a sync runs, the UI reads the last completed snapshot.

## Discovery score

Packages are ranked by a discovery score. It combines update recency with a boost for first appearance, a boost for a version change, a boost for packages you watch and a smaller boost for packages you have marked installed. New arrivals use a 72-hour window and version changes use a 168-hour window by default.

The score is a ranking aid for the local catalog. It is not a measure of package quality or compatibility.

## Images

Grid view uses hero images cached on disk. The collector discovers them from Foundry catalog pages, GitHub READMEs and Patreon pages. When no image is available, the card uses a designed fallback. No image is fetched from an external host while you browse the catalog.
