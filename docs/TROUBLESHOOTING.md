# Troubleshooting

[Back to setup](../README.md) · [Configuration and commands](CONFIGURATION.md) · [Advanced usage](ADVANCED.md)

## Files not syncing

If a new device shows an empty vault or the wrong notes, pause editing and check the following before changing anything.

1. On the original device, open **Settings → OneDrive Sync**. Check **Connection status**, **OneDrive access mode** and the selected folder. Run **Sync Now** and verify that a recent note appears in that folder in OneDrive.
2. On the new device, check that **OneDrive Sync** is enabled in this vault under **Settings → Community plugins**. Compare the Microsoft account and access mode with the original device. If you use a [custom client ID](ADVANCED.md#custom-client-id), check that it matches too.
3. Compare the full path under **Vault subfolder** (App Folder) or **Remote folder** (Full Access). If **Sync Now** is disabled after sign-in, use **Browse...** to open the correct folder and confirm **Use this folder**. The picker lists folders, so **No subfolders** can still mean the current folder contains notes.
4. With the right account and folder selected, tap **Sync Now**. Stay online and keep Obsidian in the foreground. Reopen settings to check **Sync status** for the last sync time, errors or [conflicts](HOW_IT_WORKS.md#conflict-resolution).
5. If only some files are missing, check [folder exclusions](ADVANCED.md#excluded-folders), [`.syncIgnore`](ADVANCED.md#syncignore-file) and [optional settings sync](CONFIGURATION.md#what-to-sync) on both devices.

If you see an unexpected [large deletion warning](ADVANCED.md#large-deletions), cancel and check both copies. Avoid forcing an upload or reconciling to set up a new device. Those actions can delete files.

## Authentication fails

- Check **Account type** before connecting. If Obsidian reports that you're disconnected or authentication expired, reconnect using the same Microsoft account. Check your selected folder afterward.
- Keep the sign-in dialog open, choose **Open in Browser** and allow the browser to return to Obsidian on that device. Try **Copy URL** with another browser if needed.
- Work and school accounts may require administrator consent. Review [sign-in options](ADVANCED.md#account-types) and the [registered redirect URI](ADVANCED.md#register-an-application) if using a custom app.

## Connected (account name unavailable)

Sign-in succeeded, but Microsoft Graph didn't return the account details. The plugin can still sync and will try to fetch the name again when you open settings. If you're unsure which account you used, verify it before selecting a folder.

## Large files fail to upload

Check your available OneDrive storage and network connection. Uploads of 4 MiB or more use multiple chunks and can take longer. If you see repeated rate-limit errors (HTTP 429), reduce [Max concurrent operations](CONFIGURATION.md#experimental).

## Collect a log

1. In **Settings → OneDrive Sync → Advanced**, set **Log level** to **Debug**.
2. Reproduce the problem, then set **Log level** back to **Off**.
3. Look in your local vault's `_OneDriveSyncLogs/` folder for `YYYY-MM-DD.log`. The plugin keeps today's logs and the previous 13 days and excludes this folder from sync.

If you [report a problem](https://github.com/JeffSteinbok/obsidian-onedrive/issues/new/choose), include the plugin version, device, steps and error message. Remove private names, paths, account details and sign-in information from any excerpts.
