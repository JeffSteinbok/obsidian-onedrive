# Beta testing with BRAT

[Back to setup](../README.md) · [Configuration](CONFIGURATION.md) · [Troubleshooting](TROUBLESHOOTING.md)

Use the [community plugin listing](https://community.obsidian.md/plugins/onedrive-sync) for the stable release. To try a beta, use a separate test vault and a dedicated OneDrive folder with sample notes. A beta can change or delete synced files.

## Install a beta

1. In the test vault, open **Settings → Community plugins** and turn on community plugins.
2. Select **Browse**, search for [BRAT](https://github.com/TfTHacker/obsidian42-brat), then select **Install** and **Enable**.
3. In BRAT settings, select **Add beta plugin** and enter `JeffSteinbok/obsidian-onedrive`.
4. Choose the version marked **Prerelease** that matches the [release](https://github.com/JeffSteinbok/obsidian-onedrive/releases) you want to test. Select **Add plugin**.
5. Check that **OneDrive Sync** is enabled in **Community plugins**. Follow the [setup steps](../README.md#sync-an-existing-vault) using only the test folder.

## Finish testing

Remove the plugin from BRAT's tracking list to stop BRAT managing it. To use the stable build in that vault, disable the beta and install the [stable release manually](ADVANCED.md#manual-installation). Verify the installed version before connecting.
