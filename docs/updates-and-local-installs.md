# Install, update and scan a local Foundry install

Foundry VTT Radar compares the public catalog with the systems and modules in a Foundry installation. Settings accept a local data folder, a running Foundry server over HTTP, or both. The default folder is `C:/FoundryData.14/Data`. Set `RADAR_FOUNDRY_DATA` or change `localDataPath` in settings to use another path.

## Choose the install source

The **folder** mode reads `system.json` and `module.json` from disk. Multiple folders can be separated with a semicolon or comma. The **remote** mode reads the same manifests from `http://host:port/systems/<id>/system.json` and `http://host:port/modules/<id>/module.json`. Use the UI port of a constantly running Foundry server. Settings has a Test button that checks `/game` and one manifest path before you scan. The **both** mode merges the two sources.

## Scan and mark installed packages

**Scan install** reads the manifests, marks matching catalog entries as installed, and records the system IDs each module declares. Detected systems appear in the Installed systems view and in the sidebar. Modules that declare a system can be filtered with **Supports my systems** when that system is marked as a favorite.

## Install a package

Open a package and use **Install** in the detail panel. Radar reads the manifest URL from the Foundry catalog, downloads the release archive named by the manifest, verifies the package id, and copies the files into the configured data folder. An existing folder is copied to `.data/backups` before replacement. An install from a remote-only source is a link to the Foundry UI, since Radar does not write files over HTTP.

Protected premium packages have no public download URL. Radar labels them **PROTECTED** and adds a dim source chip for **Patreon** or **Foundry Store** when it can find the creator page. The chip opens that page in your browser.

## Review and apply updates

The **Updates available** view lists installed modules whose catalog version is newer. Version comparison parses numeric and string parts, so `1.10.0` sorts above `1.9.0`. Each row shows the installed version, the catalog version and the time of the catalog update. **Dry run** previews the plan without changing files. Update selected modules or all of them from the same view.

**Ignore** and **Uninstall** are glyph chips at the end of each row. The first click arms the chip and turns it red. The second click runs the action. Moving focus away from the chip cancels it. Ignore hides the module from this list until the flag is cleared in the package drawer. The module stays installed. Uninstall moves the installed folder to the Recycle Bin. A module may also be updated from its detail panel when an update is available.

Each applied update writes a backup under `.data/backups` and records the result in update history. A previous version can be restored from that history with rollback.

## Remove a package

**Uninstall** in the detail panel moves the installed folder to the Windows Recycle Bin through `scripts/recycle-directory.ps1`. The catalog entry stays in Radar and is marked as no longer installed. Remote installs must be removed in Foundry itself.
