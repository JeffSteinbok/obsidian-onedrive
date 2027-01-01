# Obsidian OneDrive Sync

[![CI](https://github.com/jeffsteinbok/obsidian-onedrive/actions/workflows/ci.yml/badge.svg)](https://github.com/jeffsteinbok/obsidian-onedrive/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/JeffSteinbok/obsidian-onedrive?style=flat&logo=obsidian&label=Release&color=purple)](https://community.obsidian.md/plugins/onedrive-sync)

Keep your Obsidian notes and attachments in sync across computers, phones, and tablets with OneDrive. Each device has a local vault you can open offline. The plugin syncs changes in both directions, including deletions.

[Sync an existing vault](#sync-an-existing-vault) · [Load it on mobile](#load-your-vault-on-iphone-ipad-or-android) · [Troubleshooting](docs/TROUBLESHOOTING.md)

![Obsidian and OneDrive logos above the words Obsidian OneDrive Sync](socialPreview.png)

## Sync an existing vault

**Back up your vault first.** On the device with your notes, open your local vault in Obsidian. Keep it outside folders managed by OneDrive, iCloud Drive, or another sync service. Leave Obsidian Sync off for this vault.

1. **Enable community plugins.** Click the gear in the sidebar to open **Settings**. Select **Community plugins** and choose **Turn on community plugins** for this vault. If you already see **Browse**, go to step 2.
2. Select **Browse**, search for [OneDrive Sync](https://community.obsidian.md/plugins/onedrive-sync), then select **Install** and **Enable**.
3. Open **Settings → OneDrive Sync**. For **Account type**, keep **Personal (Microsoft account)** or choose **Work or school**. Leave **OneDrive access mode** on **App Folder (Recommended)**.
4. Select **Connect to OneDrive → Open in Browser**. Sign in, approve the requested permissions and let the browser return you to the same vault in Obsidian.
5. Select **Browse...** beside **Vault subfolder**. In **New folder**, enter a name like `Notebook` and select **Create**. Open that empty folder, then select **Use this folder**. Creating it alone doesn't select it.
6. Under **Sync status**, select **Sync Now**. Keep Obsidian open until the upload finishes. Reopen the plugin settings and check **Last sync** for a recent time. In OneDrive, look under **Apps** for the app's folder and check that `Notebook` contains a familiar note.

## Load your vault on iPhone, iPad, or Android

Wait for the first device to finish syncing. Making a folder available offline in the OneDrive app doesn't create an Obsidian vault.

Open Obsidian and choose **Create new vault** in the [vault switcher](https://help.obsidian.md/manage-vaults). Give this fresh local vault any name. The OneDrive folder you select later determines which notes you get.

- **iPhone or iPad** — Leave **Store in iCloud** off and tap **Create**.
- **Android** — Choose [device storage or app storage](https://help.obsidian.md/android), then create the vault outside any other synced folder. Uninstalling Obsidian deletes local vaults in app storage.

Leave Obsidian Sync off. The first sync can upload local files too, so start with an empty vault.

1. **Enable community plugins.** Tap the gear in the sidebar to open **Settings**. Select **Community plugins** and tap **Turn on community plugins** for this vault. If you already see **Browse**, go to step 2.
2. Tap **Browse**, search for **OneDrive Sync**, then tap **Install** and **Enable**.
3. Open **Settings → OneDrive Sync**. Match the first device's **Account type** and **OneDrive access mode**. Tap **Connect to OneDrive → Open in Browser**, sign in with the **same Microsoft account** and return to this vault.
4. Tap **Browse...** beside **Vault subfolder** (or **Remote folder** for Full Access). Open the **existing** folder from the first device, such as `Notebook`, and tap **Use this folder**. Don't create a second folder.
5. Tap **Sync Now** under **Sync status**. Keep Obsidian in the foreground while your notes download. **Before editing**, wait for sync to finish, open a few familiar notes and check your latest changes. If anything is missing, [check the connection and folder](docs/TROUBLESHOOTING.md#files-not-syncing).

## Switch devices day to day

The plugin syncs automatically after edits and checks OneDrive periodically while Obsidian is running. Before switching devices, run **Sync now** from the command palette and let it finish. Run it again on the next device before editing the same note.

To check both directions, create a small test note on your phone, sync there, then sync on your computer and open the note.

## More help

- [Configuration and commands](docs/CONFIGURATION.md) · [How sync and conflicts work](docs/HOW_IT_WORKS.md)
- [Advanced usage](docs/ADVANCED.md) · [Manual installation](docs/ADVANCED.md#manual-installation) · [Sharing](docs/ADVANCED.md#sharing-a-vault)
- <a name="custom-client-id"></a>[Custom client ID setup](docs/ADVANCED.md#custom-client-id) · [Beta testing with BRAT](docs/BETA.md) · [Development](docs/DEVELOPMENT.md)

[Jeff Steinbok](https://github.com/JeffSteinbok) works on the OneDrive team at Microsoft and built this community plugin independently. It isn't an official Microsoft product.
