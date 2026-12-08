# Update modules and scan a local install

Foundry VTT Radar compares the public catalog with the systems and modules installed in a local Foundry data folder. The default path is `C:/FoundryData.14/Data`. Set `RADAR_FOUNDRY_DATA` to point at another folder, or change `localDataPath` in the app's settings.

## Scan the local folder

**Scan local installation** reads `system.json` and `module.json` manifests under the Foundry data folder. Radar marks the matching catalog entries as installed and reads each system's compatibility from its local manifest. The scan also fills the sidebar's system shortcuts, where you can favorite a system.

## Review module updates

The **Updates available** view lists installed modules whose catalog version is newer. Version comparison parses numeric and string parts, so `1.10.0` sorts above `1.9.0`. Each row shows the installed version, the catalog version and when the catalog version was updated.

**Dry run** previews what an update would do before any file changes. You can then update selected modules or all of them.

## Backups and rollback

Each applied update writes a backup under `.data/backups`. The update history records what was applied, and a previous version can be restored from that history with rollback. Rollback restores the backed-up files inside the Foundry data folder.
