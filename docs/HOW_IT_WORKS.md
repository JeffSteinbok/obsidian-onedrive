# How sync works

[Back to setup](../README.md) · [Configuration and commands](CONFIGURATION.md) · [Troubleshooting](TROUBLESHOOTING.md)

Each device works with its own local files. The plugin connects the top level of that vault to the OneDrive folder you select. For example, if you choose `Notebook`, the local note `Trips/Paris.md` syncs to `Notebook/Trips/Paris.md`, regardless of the local vault name.

## First sync

Signing in doesn't pick a folder. Once you confirm a folder, automatic triggers can run. Use **Sync Now** to start without waiting.

The first sync checks both sides. It uploads local-only files and downloads OneDrive-only files within your [sync rules](ADVANCED.md#excluded-folders). If files at the same path differ, the OneDrive copy can replace the local one. That's why [setup](../README.md) starts with an empty OneDrive folder for the original vault and a fresh local vault on each additional device.

## When sync runs

With the [default settings](CONFIGURATION.md#timing-and-notifications), the plugin waits 3 seconds after the last local change and checks OneDrive every 5 minutes. When you reopen a configured vault, it also schedules a sync 10 seconds after initialization. Keep Obsidian open and in the foreground on mobile until transfers finish.

The plugin tracks file changes since the last sync, including renames and deletions. Deleting a synced note can remove it from your other devices, so keep a separate backup.

## Conflict resolution

If you edit the same note on two devices before syncing, the plugin can detect competing changes. **Settings → OneDrive Sync → Conflict resolution** controls how it handles them.

- **Last write wins** (default) keeps the version with the later modification time. A tie favors OneDrive. An inaccurate device clock can cause lost edits.
- **Create duplicate** keeps the local file at its original path and saves the incoming version alongside it, for example `Paris (conflict 2026-05-25 12-30-45).md`. Compare the two files and combine the edits you want.
- **Manual (review conflicts with diff)** queues conflicts for review. Open **Show sync conflicts** in the command palette. **Accept Current Change** keeps the local version for upload. **Accept Incoming Change** replaces it with the OneDrive version. **Accept Both Changes** keeps the local file and saves the incoming version separately.

After resolving a conflict, run **Sync now** and check the result on your other device.
