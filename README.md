# Obsidian OneDrive Sync

[![CI](https://github.com/jeffsteinbok/obsidian-onedrive/actions/workflows/ci.yml/badge.svg)](https://github.com/jeffsteinbok/obsidian-onedrive/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/JeffSteinbok/obsidian-onedrive?style=flat&logo=obsidian&label=Release&color=purple)](https://community.obsidian.md/plugins/onedrive-sync)

![Social Preview](socialPreview.png)

Sync your Obsidian vault with **OneDrive**. Personal Microsoft and work or school (Entra ID) accounts can use the bundled app registration; organizational policies may require consent or a custom registration. Mobile-friendly, battery-efficient.

📖 [How It Works](docs/HOW_IT_WORKS.md) · [Troubleshooting](docs/TROUBLESHOOTING.md) · [Advanced Usage](docs/ADVANCED.md) · [Development](docs/DEVELOPMENT.md)

> [!TIP]
> **🦞 OpenClaw Users** - This pairs well with the [🦞🐚📝 Carapace Obsidian](https://github.com/JeffSteinbok/carapace-obsidian) toolset when integrating these vaults with OpenClaw, so synced vault content can plug directly into your broader tool-driven workflow.

> [!IMPORTANT]
> While I do work for Microsoft and on the OneDrive team, this plugin is in no way an official Microsoft plugin. Just a thing I needed and wanted to share. If you like it, give me a ⭐. As a friend of mine says, "I'm only in it for the subs and likes.".

## ✨ Features

- **Zero-Configuration for Personal Accounts** — No Azure AD app registration needed. Just click connect and authenticate.
- **Work and School Accounts** — Entra ID (Microsoft 365 Business/Enterprise) accounts are supported, subject to your organization's consent and policies. See [Advanced Usage](docs/ADVANCED.md#account-types).
- **Browser Sign-in** — OAuth authorization code with PKCE; device-code sign-in is an optional fallback.
- **Automatic Sync** — Syncs on local file changes and checks for OneDrive changes every 5 minutes by default.
- **Bidirectional** — Automatic two-way sync with configurable conflict resolution.
- **Two Access Modes** — App Folder (secure, isolated) or Full Access (shareable, flexible location).
- **Pull-Only Mode** — (Experimental) One-way sync from OneDrive for read-only vaults or backup recovery.

## Why this over native OneDrive file sync?

- **Skips device-specific clutter** — workspace UI state files (`.obsidian/workspace*.json`) are intentionally excluded.
- **Faster content sync behavior** — local vault changes can trigger a sync before the next scheduled check.
- **Built-in merge/conflict handling** — choose overwrite, duplicate, or manual resolution instead of relying on last-writer-wins file sync behavior.

## 🚀 Installation

### Community Plugin Store (Recommended)

1. Open Obsidian → Settings → Community Plugins → **Browse**
2. Search for **"OneDrive Sync"**
3. Click **Install**, then **Enable**

> [!NOTE]
> **Upgrading from 1.0.x?** Version 1.1.0 uses a new Azure app registration. After updating, you'll need to **disconnect and reconnect** to OneDrive in the plugin settings. Your files in OneDrive are not affected — the plugin will re-sync on first connection.
>
> To clean up the old app authorization, visit [account.live.com/consent/Manage](https://account.live.com/consent/Manage), find the old entry (it may appear as "Obsidian OneDrive Sync by Jeff Steinbok"), and click **Remove**. You can also delete the old `/Apps/Obsidian OneDrive Sync by Jeff Steinbok` folder from your OneDrive if present.

### Via BRAT (Beta Testing)

1. Install [BRAT](https://github.com/TfTHacker/obsidian42-brat) from Community Plugins
2. BRAT settings → **Add Beta Plugin** → `JeffSteinbok/obsidian-onedrive`
3. To receive pre-release builds, enable **"Enable beta versions"** in the Add Beta Plugin dialog (BRAT installs only the latest full release otherwise). You can toggle this later per-plugin in BRAT's settings.

### Manual

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/JeffSteinbok/obsidian-onedrive/releases)
2. Place them in `.obsidian/plugins/onedrive-sync/`
3. Enable the plugin in Settings → Community Plugins

## 🔧 Setup

1. Settings → OneDrive Sync → **Connect to OneDrive**
2. Open the browser, sign in, and grant permissions. **Copy URL** lets you use another browser on the same device.
3. Return to the same Obsidian vault and select the sync folder

> [!NOTE]
> Signing in with a work or school (Entra ID) account? Set **Account type** in settings first. Your organization may require administrator consent; see [Account Types](docs/ADVANCED.md#account-types).

### Configuration

| Setting                          | Description                                                                                                                                                                                                           |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Automatic Sync Interval**      | Checks for changes every 5 minutes by default. Set to 0 to disable periodic sync.                                                                                                                                     |
| **Sync on File Change**          | Enabled by default. Local changes can trigger a sync even when the periodic interval is 0. For manual-only sync, also turn off this setting and set Startup Sync Delay to 0.                                          |
| **Delay Before Syncing Changes** | How long to wait after your last edit before auto-syncing (3s default, up to 60s). Longer delays batch continuous editing into fewer syncs                                                                            |
| **Startup Sync Delay**           | Delay before the first sync after the plugin finishes initializing (0 = disabled, 10s recommended)                                                                                                                    |
| **Conflict Resolution**          | Last write wins (default), create duplicate, or manual                                                                                                                                                                |
| **Sync App Settings**            | Optional — sync `.obsidian/app.json`, `.obsidian/appearance.json`, and `.obsidian/hotkeys.json` to keep appearance and hotkeys consistent across devices                                                              |
| **Sync Plugins**                 | Optional — sync plugin lists, manifests, and binaries (`main.js`, `styles.css`)                                                                                                                                       |
| **Sync Plugin Data**             | Optional — also sync each plugin's `data.json`. Requires Sync Plugins; OneDrive Sync's own data remains device-local                                                                                                  |
| **Sync CSS Snippets**            | Optional — sync CSS snippets from `.obsidian/snippets/` to keep custom styles consistent across devices                                                                                                               |
| **Sync Bookmarks**               | Optional — sync `.obsidian/bookmarks.json` to keep bookmarks consistent across devices                                                                                                                                |
| **Pull-Only Mode**               | (Experimental) Download changes from OneDrive but never upload local edits. Useful for read-only vaults or backup recovery. Enable under Settings → Experimental                                                      |
| **Debug Logging**                | Enable for troubleshooting. Writes a daily log under `_OneDriveSyncLogs/YYYY-MM-DD.log` (device-local, never synced), stamped with the plugin version and current config. Keeps today’s logs and the previous 13 days |

For advanced settings (reset sync token, reconcile from cloud, custom client ID, experimental performance options), see [Advanced Usage](docs/ADVANCED.md).

### Commands

Available via the command palette (`Ctrl/Cmd+P`):

- **Sync now** — trigger a manual sync immediately
- **Connect to OneDrive** / **Disconnect from OneDrive** — manage authentication
- **Force full sync (rebuild sync state)** — clear sync state and immediately run a normal first sync. Matching files are kept in place.
- **Reconcile from cloud (cloud-as-truth recovery)** — destructive recovery; see Reset vs. Reconcile below
- **Force upload local to cloud (overwrite everything on OneDrive)** — treat the local vault as authoritative for files in sync scope. Upload local changes and delete cloud-only files.
- **Show sync conflicts** — open the conflict resolution view
- **DEV: Create test conflict (for testing conflict UI)** — create a sample conflict to exercise the conflict resolution view

### Reset vs. Reconcile — which one?

| Symptom                                                              | Use                      |
| -------------------------------------------------------------------- | ------------------------ |
| "Plugin lost track of state, want a fresh re-read from cloud"        | **Reset sync token**     |
| "Files I deleted on another device are still here"                   | **Reconcile from cloud** |
| "I have files that pre-date the plugin and they need to be in cloud" | **Reset sync token**     |
| "Vault has cruft that doesn't exist in OneDrive — wipe it"           | **Reconcile from cloud** |

**Reset sync token** makes the next run an upload-biased first sync. Local-only files in scope are uploaded to OneDrive. **Reconcile from cloud** treats OneDrive as authoritative for files in scope. It deletes local-only files after you confirm the planned changes. Empty folders can remain after reconcile.

### Files always excluded from sync

The plugin hardcodes these exclusions for safety:

- `.obsidian/plugins/onedrive-sync/` — the plugin's own folder is **always excluded** to prevent syncing its `data.json` (which contains sync state and configuration) and to avoid self-downgrade scenarios where one device overwrites another's plugin binary. Authentication tokens are stored separately using Obsidian's [SecretStorage API](https://docs.obsidian.md/plugins/guides/secret-storage), not in `data.json`.
- `.obsidian/workspace*.json` — per-device UI state (Obsidian Sync excludes these too)
- `_OneDriveSyncLogs/` — device-local debug logs

### Optional: `.syncIgnore`

Create a `.syncIgnore` file at your vault root to exclude files/folders from sync. See [Advanced Usage](docs/ADVANCED.md#syncignore-file) for details.

## 🔒 Access Modes

|                 | App Folder (Default)                                       | Full Access                                          |
| --------------- | ---------------------------------------------------------- | ---------------------------------------------------- |
| **Permissions** | Minimal — isolated app folder                              | Full OneDrive access                                 |
| **Scopes**      | `User.Read`, `Files.ReadWrite.AppFolder`, `offline_access` | `User.Read`, `Files.ReadWrite.All`, `offline_access` |
| **Location**    | `/Apps/ObsidianOneDrive/`                                  | Anywhere you choose                                  |
| **Sharing**     | No                                                         | Yes — share via OneDrive                             |
| **Browseable**  | Not easily                                                 | Yes — visible in OneDrive web/app                    |
| **Best for**    | Personal vaults, privacy-focused                           | Shared/family vaults                                 |

To switch modes: Settings → OneDrive Sync → Access Mode, then disconnect and reconnect.

In App Folder mode, use **Browse** under the sync folder setting to create a new folder
at the current location. Select the folder separately to use it for sync.

## 👥 Sharing Your Vault (Full Access Mode)

1. Enable **Full Access** mode and set your sync folder path (e.g., `/Documents/MyVault`)
2. In OneDrive web/app, share that folder with others ("Can edit")
3. **They don't need the plugin!** They just use OneDrive's native sync:
   - **Desktop**: Accept the share → OneDrive syncs locally → open folder as vault in Obsidian
   - **Mobile**: Accept the share → "Make available offline" in OneDrive app → open as vault

**Tip**: Use "Create duplicate" conflict resolution to avoid overwriting each other's changes.

## 📱 Mobile Support

This plugin is designed with mobile as a **primary target**:

- **Browser sign-in** — returns to Obsidian through its URL scheme. Device-code sign-in is available under Advanced.
- **Automatic Sync** — local file changes and periodic checks can trigger sync. Both triggers are configurable.
- **iOS**: Use Safari to complete authentication
- **Android**: Use Chrome or your default browser

## Security & Privacy

- **Authentication tokens** (OAuth access and refresh tokens) are stored using Obsidian's [SecretStorage API](https://docs.obsidian.md/plugins/guides/secret-storage), which keeps them outside of `data.json` and in a platform-appropriate secure store. They are never written to files that could be accidentally synced or exposed.
- **The plugin's own folder** (`.obsidian/plugins/onedrive-sync/`) is always excluded from sync. Even though tokens are no longer in `data.json`, the exclusion remains to prevent self-downgrade (one device overwriting another's plugin binary) and to keep device-specific sync state separate.
- **No data leaves your OneDrive** — the plugin communicates directly with Microsoft Graph. There is no intermediary server.
- **Vault file enumeration** — the plugin reads your vault's file list to determine what to sync. This is inherent to any sync tool, but the information never leaves your device except as uploads to your own OneDrive.
