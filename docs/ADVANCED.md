# Advanced Usage

This document covers advanced configuration options for power users.

## `.syncIgnore` File

Create a `.syncIgnore` file at your vault root to exclude files and folders from sync. The matcher now follows `.gitignore` glob and anchoring rules for exclusions. Review existing patterns when upgrading because the same rule can now match different paths.

- One pattern per line
- `#` starts a comment
- `!` negation patterns are not supported
- A bare name such as `private` matches files and folders at any depth, including the contents of matching folders.
- A trailing slash restricts a pattern to folders. `private/` matches both `private/` and `notes/private/`.
- A leading slash or a slash between path components anchors the pattern to the vault root. `/private/` matches only the top-level folder, and `attachments/videos/` matches that exact folder path.
- `*` matches zero or more characters within a path component, `?` matches one character, and `[ab]` matches either `a` or `b`. For example, `draft?.md` matches `draft1.md`, and `draft[ab].md` matches `drafta.md` and `draftb.md`.
- Backslashes are treated as path separators. `notes\private\` works like `notes/private/`.
- Use `**` to match across folder levels, as in `attachments/**/scratch.md`.

**Example `.syncIgnore`:**

```
# Don't sync my private notes
private/

# Skip temporary files
*.tmp
*.bak

# Skip large media folder
attachments/videos/
```

## Account Types

Settings → OneDrive Sync → Authentication → **Account type** controls which Microsoft identity authority the plugin signs in against:

| Account type           | Use for                                                          | Custom client ID |
| ---------------------- | ---------------------------------------------------------------- | ---------------- |
| **Personal** (default) | Consumer Microsoft accounts (outlook.com, hotmail.com, live.com) | Optional         |
| **Work or school**     | Entra ID (Azure AD) work or school accounts                      | Optional         |

The plugin uses its bundled app registration by default. Work or school sign-in may require administrator consent or an organization-specific app registration, depending on tenant policy. Existing tenant-specific settings are preserved.

## Custom Client ID

### Personal Microsoft accounts

By default the plugin uses a shared Azure AD app registration. For privacy or rate-limit reasons you can bring your own:

1. Go to [Azure Portal](https://portal.azure.com) → Microsoft Entra ID → App registrations
2. Click **New registration**
3. Name: `Obsidian OneDrive Sync` (or anything you like)
4. Supported account types: **Personal Microsoft accounts only**
5. Under **Authentication** → **Mobile and desktop applications**, add the redirect URI `obsidian://onedrive-sync-auth`
6. After registration, copy the **Application (client) ID**
7. Under **Authentication** → enable **Allow public client flows**
8. Add delegated Microsoft Graph permissions `User.Read`, `offline_access`, and `Files.ReadWrite.AppFolder` (or `Files.ReadWrite.All` for Full Access)

Then enable **Use custom client ID** under Settings → OneDrive Sync → Advanced and paste the client ID.

### Work or school (Entra ID) accounts

The bundled registration is used unless a custom application ID is provided. If your organization requires its own registration, ask your administrator for its application ID and, if needed, tenant ID, or register an application:

1. Go to [Azure Portal](https://portal.azure.com) → Microsoft Entra ID → App registrations
2. Click **New registration**
3. Name: `Obsidian OneDrive Sync` (or anything you like)
4. Supported account types: **Accounts in this organizational directory only** or **Accounts in any organizational directory**
5. Under **Authentication** → **Mobile and desktop applications**, add the redirect URI `obsidian://onedrive-sync-auth`
6. After registration, copy the **Application (client) ID**, and the **Directory (tenant) ID** if using an organization-specific registration
7. Under **Authentication** → enable **Allow public client flows**
8. Under **API permissions** → add delegated Microsoft Graph permissions: `User.Read`, `offline_access`, and `Files.ReadWrite.AppFolder` for App Folder mode. For Full Access mode instead, use `Files.ReadWrite.All`, which also permits browsing and syncing shared folders
9. If your organization's policy requires administrator consent, ask an administrator to grant it. Organization-wide consent approves the requested permissions for the organization; do not grant it unless intended.

Then in Settings → OneDrive Sync:

1. Set **Account type** to **Work or school**
2. Optionally paste the **Application (client) ID** into **Custom client ID** under Authentication
3. If the registration requires a tenant-specific authority, enter its **Tenant ID**
4. Choose **App Folder** under **Access mode** for limited access, then connect through the browser

Changing an existing connection from Full Access to App Folder requires reconnecting and selecting the app folder. Existing Full Access grants may still be present on the app registration or consent record; ask your administrator to remove unneeded broader permissions if least-privilege access is required. The app folder is named after the Entra app registration, so a custom registration can use a different folder from the default app.

## Work and School Account Limitations

**Vault placement.** If this is a work machine, the OneDrive desktop client is likely already running and signed in, mirroring your OneDrive for Business drive to disk. The plugin syncs independently through Obsidian's vault API and Microsoft Graph — it never reads that local mirror — so the two do not interfere, **unless the vault itself is placed inside the OneDrive client's synced folder**. In that case two independent syncers would act on the same files. Keep the vault outside the OneDrive client's local sync folder so the plugin is the only writer.

**Conditional Access can block sign-in.** Browser sign-in uses the authorization code flow with PKCE. Your organization may require a compliant device, an approved application, or administrator consent; follow its policies and contact your administrator if sign-in is blocked. The optional device-code fallback under Advanced may also be prohibited by tenant policy.

**Continuous Access Evaluation (CAE).** Business tenants can revoke a token mid-session in response to a risk signal (e.g. a password reset, or the user being disabled), via a mechanism this plugin does not implement support for. If you see an unexpected "please reconnect" prompt with no obvious cause, CAE is a likely explanation — simply reconnect.

## Advanced Settings

These settings are available under Settings → OneDrive Sync → Advanced unless otherwise noted:

| Setting                            | Description                                                                                                                                              |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Log Level**                      | Controls how much detail is written to the console and vault log file. Set to Debug for troubleshooting.                                                 |
| **Large Delete Warning Threshold** | Pause and ask before a sync that would delete this many files. Helps catch unintended remote deletions. Set to 0 to disable.                             |
| **Reset Sync Token**               | Force a full re-read from OneDrive on the next sync. Use if files appear missing or out of date. Upload-biased: local-only files will be re-uploaded.    |
| **Reconcile from Cloud**           | Treat cloud as authoritative. Deletes local files that no longer exist in OneDrive and downloads anything missing. Planned changes require confirmation. |
| **Account Type**                   | Under Authentication: personal or work/school. See [Account Types](#account-types) above.                                                                |
| **Tenant ID**                      | Under Authentication: optional tenant-specific authority for a work/school app registration.                                                             |
| **Custom Client ID**               | Optional app registration override under Authentication for work/school or Advanced for personal accounts (see above).                                   |
| **Use device-code sign-in**        | Optional fallback instead of browser sign-in. Some organizations block device-code authentication.                                                       |

## Experimental Settings

These settings may improve performance but are not fully tested. Use at your own risk.

| Setting                          | Default | Description                                                                                                                                                                  |
| -------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Skip folder existence checks** | ON      | Skip API calls to verify folders exist before uploading. OneDrive auto-creates parent folders on PUT, so this is safe and reduces API calls during large syncs.              |
| **Max concurrent operations**    | 4       | Maximum number of parallel upload/download operations. Higher values (8-12) may speed up large initial syncs but could hit rate limits. Values above 16 are not recommended. |
| **Use atomic moves**             | ON      | Use OneDrive's native PATCH API to move/rename files instead of delete + re-upload. More efficient (no re-upload needed) and avoids duplicate files if sync state is lost.   |

### When to adjust experimental settings

**Large vault initial sync (3000+ files):**

- Try increasing **Max concurrent operations** to 8 or 12
- Keep **Skip folder existence checks** ON (default)

**Rate limit errors (429 responses):**

- Decrease **Max concurrent operations** to 2-3
- The plugin has built-in retry with backoff, but reducing concurrency helps avoid hitting limits

**Upload failures with "folder not found" errors:**

- Try disabling **Skip folder existence checks** (rare edge case)

**Duplicate files appearing after moves/renames:**

- Ensure **Use atomic moves** is ON (default)
- If you see duplicates, check logs for "no tracked state for old path" warnings — this indicates the old location couldn't be found in sync state

## Additional sync folders

Obsidian does not index hidden folders (such as `.claude`), so they are not synced by default. Under **Settings → Sync → Additional folders to sync** you can list hidden top-level folders, one per line (for example `.claude`). Every file inside them is synced recursively, subject to `.syncIgnore`.

- **Per device.** The list is stored in this plugin's own settings, which never sync. A device that does not list a folder neither uploads nor downloads it, so its own copy of that folder is left alone.
- **Hidden folders only.** Entries must start with `.`. Normal folders already sync, and the config folder (`.obsidian`) has its own settings above, so both are rejected.
- **Conflicts** in these folders follow your conflict strategy, just like notes. When a device adds a folder, its next sync re-checks the whole OneDrive copy once. If another device already synced that folder, differing files become conflicts instead of overwriting either side, and files that exist only on OneDrive are downloaded.
- **Removing a folder** from the list only stops syncing it on this device. Nothing is deleted locally or on OneDrive, and adding it back later counts as a fresh opt-in.
- **Keep them small.** Each file is checked on every sync, which is slow on mobile for big folders such as `.git`. Use `.syncIgnore` to skip parts of a folder.

## Excluded folders

Use **Settings → Sync → Excluded folders** to skip folders on this device. Enter one vault-relative folder per line, such as `Attachments/PDFs`. Each entry matches that folder and all its descendants. For example, `Attachments/PDFs` leaves `Attachments/PDFs-old` in scope. Exclusions take precedence over **Additional folders to sync** and apply to regular sync and both reconcile directions.

The list is stored on this device. To keep PDFs off your phone, set the exclusion on the phone and leave the folder in scope on your other devices. Starting with the next sync, the plugin stops tracking excluded files. Existing copies stay on this device and in OneDrive. When you remove an exclusion, the next regular sync checks the folder again, downloads missing files, and checks existing copies for conflicts.

Sync skips whole-folder moves and deletes when they would affect an excluded subfolder.
