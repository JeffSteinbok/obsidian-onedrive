# Advanced usage

[Back to setup](../README.md) · [Configuration and commands](CONFIGURATION.md) · [Troubleshooting](TROUBLESHOOTING.md) · [Beta testing](BETA.md)

[Manual installation](#manual-installation) · [Accounts](#account-types) · [Permissions](#access-modes) · [Sharing](#sharing-a-vault) · [Exclusions](#excluded-folders) · [Recovery](#recovery)

## Manual installation

1. Download `main.js`, `manifest.json` and `styles.css` from the same [stable release](https://github.com/JeffSteinbok/obsidian-onedrive/releases/latest).
2. In the vault's configuration folder, create `plugins/onedrive-sync/` and place the three files directly inside it. The default path is `.obsidian/plugins/onedrive-sync/`.
3. Reopen the vault. Under **Settings → Community plugins**, turn on community plugins and enable **OneDrive Sync**. Follow the [connection and folder steps](../README.md#sync-an-existing-vault).

## Account types

In **Settings → OneDrive Sync → Authentication**, choose **Personal (Microsoft account)** or **Work or school** before connecting. Both support the bundled registration and either access mode.

Browser sign-in uses OAuth authorization code flow with PKCE. If the default browser doesn't work, choose **Copy URL** and open the link in another browser on the same device. Let it open Obsidian and return to the vault where you started.

For device-code sign-in, turn on **Advanced → Use device-code sign-in** before connecting. Follow the link shown by the plugin, enter the code from your own sign-in and return to Obsidian to select **I've completed authentication**. Never share the code or sign-in link.

### Work and school account limitations

Your organization may require an approved device, administrator consent or its own app registration. Some organizations block device codes. If sign-in is blocked, ask your administrator which options are allowed.

## Access modes

**App Folder (Recommended)** requests file access to the [app folder](https://learn.microsoft.com/en-us/graph/onedrive-sharepoint-appfolder) in OneDrive. Look under `Apps` for the app registration's name, which can vary. **Vault subfolder** selects a location inside it. Use a separate subfolder for each vault.

**Full Access (Advanced)** requests read and write access to all files the signed-in user can access. The plugin syncs the location you choose under **Remote folder**. Use this mode for an existing folder outside the app folder or a shared folder. Avoid selecting the entire drive.

Changing mode requires reconnecting. Resolve pending conflicts first, then verify the account and folder before syncing. Changing the setting doesn't revoke permissions already granted to the app in Microsoft.

### Security and privacy

The plugin signs in through Microsoft and uses Microsoft Graph to transfer files directly to and from OneDrive. Both modes request `User.Read` for profile information and `offline_access` to refresh the connection. App Folder requests `Files.ReadWrite.AppFolder`. Full Access requests `Files.ReadWrite.All`.

Access and refresh tokens go into Obsidian's [SecretStorage](https://docs.obsidian.md/plugins/guides/secret-storage). The plugin keeps settings, sync history and account display information in its own folder. Only install plugins you trust, especially if you enable syncing plugin code or data.

## Custom client ID

If your administrator provides an application ID, skip registration and [enter the ID in Obsidian](#enter-the-id-in-obsidian). Use the same registration on every device to reach the same app folder.

### Register an application

1. Follow [Microsoft's registration guide](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app) to open **Entra ID → App registrations → New registration** in the Microsoft Entra admin center. Give the application a name.
2. For personal accounts choose **Personal accounts only**. For work or school, choose a single organization or multiple organizational directories according to your administrator's requirements. Register the app.
3. In **Authentication**, [add a redirect URI](https://learn.microsoft.com/en-us/entra/identity-platform/how-to-add-redirect-uri) for **Mobile and desktop applications**. Use exactly `obsidian://onedrive-sync-auth`. Enable **Allow public client flows** if using device-code sign-in.
4. Under **API permissions**, add the delegated Microsoft Graph permissions for your [access mode](#security-and-privacy). Ask an administrator for approval if required.
5. Copy the **Application (client) ID**. For a single organization, also copy the **Directory (tenant) ID**.

### Enter the ID in Obsidian

- **Personal** — Under **Advanced**, turn on **Use custom client ID** and paste the application ID into **Custom client ID**.
- **Work or school** — Under **Authentication**, set **Account type** to **Work or school** and paste the application ID into **Custom client ID**. Enter **Tenant ID** if you need to sign in to a specific directory.

Select **Connect to OneDrive**, sign in and verify your folder. Changing identity settings can clear the connection and sync history.

## Sharing a vault

1. The owner creates a dedicated folder in OneDrive and connects the original vault using **Full Access (Advanced) → Remote folder**. Confirm the first sync has finished.
2. In OneDrive, share only that folder with trusted people who need **Can edit** access. Their changes and deletions can reach every copy.
3. Recipients sign in to OneDrive with their own accounts and [add a shortcut to My files](https://support.microsoft.com/en-us/onedrive/add-shortcuts-to-shared-folders-in-onedrive) if available. Organization policies can restrict shortcuts.
4. Each recipient starts with a fresh local vault, enables OneDrive Sync, chooses **Full Access (Advanced)** and connects their own account. In **Remote folder → Browse...**, open the shared shortcut and confirm the exact vault folder with **Use this folder**. If it isn't listed, check sharing permissions before continuing.
5. Run **Sync Now** and check the notes before editing. Consider [Create duplicate](HOW_IT_WORKS.md#conflict-resolution) and take turns editing the same note.

## Excluded folders

Under **Settings → OneDrive Sync → Sync Configuration → Excluded folders**, enter one vault-relative folder per line. For example, `Attachments/PDFs` skips that folder and its contents on this device while leaving `Attachments/PDFs-old` in scope.

Exclusions take precedence over additional folders and apply in both directions, including recovery. Existing copies stay in place. Removing an exclusion brings that folder back into scope on the next regular sync. The plugin skips whole-folder moves and deletes that would affect an excluded subfolder.

### Built-in exclusions

- The plugin skips its own folder (`.obsidian/plugins/onedrive-sync/` by default), workspace files such as `workspace.json` and `workspace-mobile.json`, and local logs under `_OneDriveSyncLogs/`.
- It also skips temporary and system files matching `~$*`, `*.tmp`, `.~lock.*#`, `.DS_Store`, `Thumbs.db` and `desktop.ini`.
- The rest of the configuration folder stays local unless you [enable specific files](CONFIGURATION.md#what-to-sync).

## Additional sync folders

To include a hidden folder, enter a path such as `.notes` under **Sync Configuration → Additional folders to sync**. Use one path per line, starting with a hidden top-level folder. The configuration folder has its own switches. Review hidden files for sensitive data before including them.

Set this separately on each device. Files are checked recursively on each sync, so keep these folders small. Adding a folder brings existing remote files into scope. Removing it stops sync for that folder on this device and leaves existing files in place.

## `.syncIgnore` file

For finer control, create a file named `.syncIgnore` at the vault root. Use one case-sensitive exclusion per line. Lines beginning with `#` are comments. Negation with `!` is unsupported.

```text
# Skip private folders at any depth
private/

# Skip backup files
*.bak

# Skip this specific folder
attachments/videos/
```

- A bare name like `private` matches files and folders at any depth. A trailing slash matches folders only.
- A leading slash or a slash between path components anchors the pattern at the vault root. Use `/private/` for just the top-level folder. Backslashes count as path separators.
- Within one path component, `*` matches zero or more characters, `?` matches one and `[ab]` matches either letter. For example, `draft?.md` matches `draft1.md`.
- Use `**` across folder levels, as in `attachments/**/scratch.md`.

## Large deletions

During normal sync, the [large delete warning threshold](CONFIGURATION.md#advanced) controls when the plugin asks about a batch of deletions. Review which files would be removed locally and which would be removed from OneDrive. If the changes are unexpected, choose **Cancel sync** or **Disable plugin** and check both copies. The next sync can propose the deletions again.

## Recovery

Use [normal setup](../README.md) to add a device. Before recovery, stop editing on all devices, back up both copies outside synced folders and check your account, selected folder and exclusions.

**Reset sync token** clears sync history. The next regular sync reads OneDrive again and can upload local-only files or replace local files with OneDrive copies. **Force full sync (rebuild sync state)** requests that sync immediately. Neither action is a download-only refresh.

Use the following actions only when you know which copy is correct. Both affect files within the sync rules and can discard changes.

- **Reconcile from cloud** downloads missing or differing files from OneDrive and **deletes local-only files**.
- **Force upload local to cloud** uploads missing or differing files from the vault and **deletes OneDrive-only files** in the selected location.

Both actions ask for confirmation when changes are planned, even below the large delete threshold. Review the counts and sample paths for additions, replacements and deletions before choosing **Apply changes**. Choose **Cancel** if anything looks wrong. Empty folders may remain.

## Related tools

[Carapace Obsidian](https://github.com/JeffSteinbok/carapace-obsidian) provides additional tools for working with local vaults.
