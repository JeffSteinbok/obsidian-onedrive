# Configuration and commands

[Back to setup](../README.md) · [Advanced usage](ADVANCED.md) · [Troubleshooting](TROUBLESHOOTING.md)

Open **Settings → OneDrive Sync** in the vault you're using. Each device keeps its own connection and settings. The defaults below apply to a new setup.

[Authentication](#authentication) · [Sync folder](#sync-folder) · [Timing](#timing-and-notifications) · [What to sync](#what-to-sync) · [Advanced](#advanced) · [Experimental](#experimental) · [Commands](#commands)

## Authentication

- **Account type** defaults to **Personal (Microsoft account)**. Choose **Work or school** for an organization account. Both can use the bundled app registration. For work or school, **Custom client ID** is optional. Entering it makes **Tenant ID** available if your organization requires it.
- **OneDrive access mode** defaults to **App Folder (Recommended)**. **Full Access (Advanced)** requests broader file permissions and lets you browse outside the app folder. Review [access and permissions](ADVANCED.md#access-modes) before changing it.
- **Connection status** shows whether you're signed in. Select **Connect to OneDrive** to sign in or **Disconnect** to clear the connection on this device.

## Sync Folder

After connecting, select **Browse...** and open the folder that should contain the top level of your vault. **Use this folder** confirms the current location. The plugin doesn't append the local vault name.

- **Vault subfolder** appears in App Folder mode. **New folder → Create** adds a folder at the current location. Open it to select it. Even if the app folder root is displayed, you must confirm a location on first setup.
- **Remote folder** appears in Full Access mode. Create the folder in OneDrive first if necessary. Selecting the drive root puts the entire drive in scope.
- **Sync status** shows the last sync time, progress and pending conflicts. **Sync Now** starts a normal sync.

Changing access mode clears the connection. Changing mode or switching to a different target folder clears sync history and turns off the five [optional Obsidian settings](#what-to-sync). Check the destination carefully before syncing.

## Sync Configuration

### Timing and notifications

- **Automatic sync interval** checks for changes every **5 minutes**. Choose 0 to 60 minutes in steps of 5. Zero disables periodic checks only.
- **Sync on file change** is **on**. Local file changes can start a sync.
- **Delay before syncing changes** defaults to **3 seconds**. Each edit restarts the wait. You can also choose 5, 10, 30 or 60 seconds.
- **Startup sync delay** defaults to **10 seconds** after the plugin initializes with a connection and folder. Other choices are 1 second, 30 seconds or **Disabled**.
- **Notifications** defaults to **All (progress and errors)**. Choose **Errors only** to hide routine progress or **Off** to silence routine progress and error notices.
- **Conflict resolution** defaults to **Last write wins**. Choose **Create duplicate** or **Manual (review conflicts with diff)** to review competing edits. See [conflict resolution](HOW_IT_WORKS.md#conflict-resolution).

For **manual sync only**, set **Automatic sync interval** to 0, turn off **Sync on file change** and set **Startup sync delay** to **Disabled**. The startup setting takes effect the next time the plugin loads.

### What to sync

Notes and attachments sync by default. These five switches are **off** by default. Use them on devices with compatible settings and plugins. Paths below are relative to your vault's configuration folder, usually `.obsidian/`.

- **Sync app settings** includes `app.json`, `appearance.json` and `hotkeys.json`.
- **Sync plugins** includes `community-plugins.json`, `core-plugins.json`, plugin manifests, `main.js` and `styles.css`. Only sync plugin code from sources you trust.
- **Sync plugin data** requires **Sync plugins** and adds other plugins' `data.json` files. These may contain private or device-specific information.
- **Sync CSS snippets** includes `.css` files directly inside `snippets/`.
- **Sync bookmarks** includes `bookmarks.json`.

[Additional folders to sync](ADVANCED.md#additional-sync-folders) and [Excluded folders](ADVANCED.md#excluded-folders) both start empty. Enter one vault-relative folder per line. Use [`.syncIgnore`](ADVANCED.md#syncignore-file) to exclude files by pattern.

## Advanced

- **Log level** defaults to **Off**. Choose **Error**, **Warn**, **Info** or **Debug** for increasingly detailed [local logs](TROUBLESHOOTING.md#collect-a-log).
- **Large delete warning threshold** defaults to **25**. Set it to 0 to disable the [large delete warning](ADVANCED.md#large-deletions).
- **Remote path** describes the app folder location in App Folder mode. Choose the actual folder under **Sync Folder**.
- **Use device-code sign-in** is **off**. Browser sign-in is the default. See [sign-in options](ADVANCED.md#account-types).
- **Use custom client ID** is **off** for personal accounts. Turn it on to enter a [custom client ID](ADVANCED.md#custom-client-id).
- **Reset sync token**, **Reconcile from cloud** and **Force upload local to cloud** are [recovery tools](ADVANCED.md#recovery). Review the risks before using them.

In version 2.3.3, the following two options appear under **Experimental**.

- **Skip folder existence checks** is **on**. Turn it off to check parent folders before uploading new files.
- **Use atomic moves** is **on**. The plugin can use OneDrive's move operation for renames and moves.

## Experimental

Test these options on a separate vault first.

- **Max concurrent operations** defaults to **4** and accepts 1–16. Reduce it if OneDrive limits requests.
- **Pull-only mode (read-only sync)** is **off**. It skips normal local change detection. The first sync can still upload local-only files. Don't rely on it to prevent writes to OneDrive.

## Commands

Open the command palette and search for **OneDrive Sync**.

- **Sync now** runs a normal sync. The cloud ribbon icon does the same thing.
- **Connect to OneDrive** and **Disconnect from OneDrive** manage the connection.
- **Show sync conflicts** opens pending conflicts for [review](HOW_IT_WORKS.md#conflict-resolution).

The remaining commands can replace or delete files. Read the [recovery guide](ADVANCED.md#recovery) first.

- **Force full sync (rebuild sync state)** clears sync history and immediately requests a normal sync.
- **Reconcile from cloud (cloud-as-truth recovery)** makes the local copy match OneDrive.
- **Force upload local to cloud (overwrite everything on OneDrive)** makes the selected OneDrive folder match the local vault for files in scope.
