/**
 * OneDrive Sync Plugin for Obsidian
 * Syncs vaults with personal, work, and school OneDrive accounts.
 */

import { Platform, Plugin, Notice, TFile } from 'obsidian';
import {
	AccountType,
	type ConfigSyncToggles,
	type SyncScope,
	PluginSettings,
	DEFAULT_SETTINGS,
	DEFAULT_EXPERIMENTAL_SETTINGS,
	ExperimentalSettings,
	OneDriveAccessMode,
	OneDriveItem,
} from './types';
import { DEFAULT_ONEDRIVE_CLIENT_ID, resolveOAuthEndpoints, resolveOAuthScopes } from './constants';
import { logger, LogLevel } from './utils/logger';
import {
	type DeviceSyncFilter,
	shouldSyncVaultPath,
	validateAdditionalSyncFolders,
	validateExcludedSyncFolders,
	type AdditionalSyncFolderValidation,
} from './utils/pathUtils';
import { VaultLogWriter } from './utils/logManager';
import {
	ensureSelfInCommunityPluginsList as guardCommunityPluginsList,
	type CommunityPluginsAdapter,
} from './utils/pluginListGuard';

// Auth
import { TokenStorage } from './auth/tokenStorage';
import { DeviceCodeFlowClient } from './auth/deviceCodeFlow';
import { PkceAuthClient } from './auth/pkceFlow';
import { OneDriveAuthProvider } from './auth/authProvider';

// API
import { OneDriveClient } from './api/oneDriveClient';
import { FileOperations } from './api/fileOperations';

// Sync
import { SyncEngine } from './sync/syncEngine';
import { SyncStateManager } from './sync/syncState';
import { ConflictResolver } from './sync/conflictResolver';
import { ConflictQueue } from './sync/conflictQueue';
import { EventManager } from './sync/eventManager';

// UI
import { OneDriveSettingTab } from './ui/settings';
import { StatusBarManager, SyncStatus } from './ui/statusBar';
import { BrowserAuthModal } from './ui/browserAuthModal';
import { DeviceCodeModal } from './ui/authModal';
import { FolderSelection } from './ui/folderBrowserModal';
import { ConflictView, CONFLICT_VIEW_TYPE } from './ui/conflictView';
import { LargeDeleteWarningModal } from './ui/modals';

import { LargeDeleteWarningInfo, LargeDeleteDecision } from './types';

import { t } from './i18n';
import { timerApi } from './utils/timerApi';

export interface SyncStatusInfo {
	status: SyncStatus;
	lastSyncTime?: number;
	progressMessage?: string;
	conflictCount: number;
}

function isCommunityPluginsAdapter(adapter: unknown): adapter is CommunityPluginsAdapter {
	if (!adapter || typeof adapter !== 'object') {
		return false;
	}

	const candidate = adapter as Record<string, unknown>;
	return ['exists', 'read', 'write'].every((key) => typeof candidate[key] === 'function');
}

declare const __DEV__: boolean;

/**
 * Main plugin class
 */
export default class OneDriveSyncPlugin extends Plugin {
	settings: PluginSettings;

	// Core components
	private tokenStorage: TokenStorage;
	private vaultLogWriter?: VaultLogWriter;
	// Undefined when the configured identity can't be resolved (e.g. tenant
	// account type with no usable tenant ID). We fail closed rather than fall
	// back to a different authority.
	private deviceCodeClient?: DeviceCodeFlowClient;
	private authenticationPromise?: Promise<void>;
	private pkceAuth?: PkceAuthClient;
	private browserAuthModal?: BrowserAuthModal;
	private deviceCodeModal?: DeviceCodeModal;
	private authProvider?: OneDriveAuthProvider;
	private oneDriveClient?: OneDriveClient;
	private fileOps?: FileOperations;
	private syncEngine?: SyncEngine;
	private syncStateManager: SyncStateManager;
	private conflictResolver: ConflictResolver;
	private conflictQueue?: ConflictQueue;
	private eventManager?: EventManager;
	private periodicSyncInterval?: number; // Undefined until periodic sync is configured for this manager.

	// Sync state
	private isSyncing = false;
	private isChangingFolder = false;
	private unloaded = false;
	private startupSyncTimeout?: number;

	// True while authenticated components are being initialized off the load
	// path (network calls, sync-engine construction). Used to give a friendlier
	// message when a manual sync is requested before initialization completes.
	private isInitializing = false;

	// UI components
	private statusBarManager?: StatusBarManager;
	private currentSyncStatus: SyncStatus = SyncStatus.DISCONNECTED;
	private currentProgressMessage?: string;
	private mobileProgressNotice?: Notice;
	private lastSavedSettings?: string;
	/** Set by loadSettings() when the App Folder upgrade migration needs the token check. */
	private appFolderConfirmMigrationPending = false;
	/** In-flight GET /me for the current client, shared by concurrent callers. */
	private connectedUserLoad?: { client: OneDriveClient; promise: Promise<boolean> };

	async onload() {
		logger.info('Loading OneDrive Sync plugin');
		this.registerObsidianProtocolHandler('onedrive-sync-auth', (params) => {
			void this.pkceAuth?.handleCallback(params);
		});

		// Load settings
		await this.loadSettings();

		// Self-heal our entry in community-plugins.json. If we're loading,
		// we're enabled on this device — so don't let a sync from another
		// device (which may not have had us installed yet) silently remove
		// us. Without this, the file ping-pongs and we drop off this device
		// the next time another device's list overwrites ours.
		await this.ensureSelfInCommunityPluginsList();
		if (this.unloaded) return;

		// Initialize core components
		this.tokenStorage = new TokenStorage();
		this.tokenStorage.setApp(this.app);
		this.syncStateManager = new SyncStateManager();
		this.conflictResolver = new ConflictResolver(this.settings.conflictResolution);

		// Configure logger early so migration logs are captured
		this.vaultLogWriter = new VaultLogWriter(this.app.vault.adapter, () =>
			this.buildVaultLogStamp()
		);
		this.applyLogLevel();
		this.applyVaultLogHook();

		// Load stored data — migrate legacy tokens from data.json to SecretStorage
		const migrated = await this.tokenStorage.loadTokens(this.settings.tokens);
		if (migrated) {
			// Clear legacy tokens from data.json now that they're in SecretStorage
			this.settings.tokens = undefined;
			await this.saveData(this.settings);
		}
		if (this.unloaded) return;
		this.syncStateManager.loadState(this.settings.syncState);

		if (this.appFolderConfirmMigrationPending && this.isConnected()) {
			this.settings.appFolderSubpathConfirmed = true;
		}
		this.appFolderConfirmMigrationPending = false;

		// A misconfigured identity must not stop the plugin from loading — it leaves
		// the client unset, and the error surfaces when the user connects or syncs.
		try {
			this.deviceCodeClient = this.buildDeviceCodeClient();
		} catch (error) {
			logger.error('Cannot build an auth client from the current account settings:', error);
			new Notice(
				t('notices.auth.connectFailed', {
					message: error instanceof Error ? error.message : t('notices.common.unknownError'),
				})
			);
		}

		// Kick off authenticated initialization (API clients, event listeners,
		// periodic/startup sync). This involves network calls (token refresh,
		// app-folder resolution) that should NOT compete with Obsidian's own
		// startup, so it waits until the workspace layout is ready (#175).
		// onLayoutReady runs the callback immediately if the layout is already
		// ready, e.g. when the plugin is enabled after startup.
		if (this.tokenStorage.hasTokens()) {
			this.isInitializing = true;
			this.app.workspace.onLayoutReady(() => {
				void this.initializeAfterLoad();
			});
		}

		// Add ribbon icon for manual sync
		this.addRibbonIcon('cloud', t('ribbon.syncNow'), async () => {
			await this.triggerManualSync();
		});

		// Add commands
		this.addCommand({
			id: 'sync-now',
			name: t('commands.syncNow'),
			icon: 'cloud',
			callback: async () => {
				await this.triggerManualSync();
			},
		});

		this.addCommand({
			id: 'connect-onedrive',
			name: t('commands.connect'),
			callback: async () => {
				await this.authenticate();
			},
		});

		this.addCommand({
			id: 'disconnect-onedrive',
			name: t('commands.disconnect'),
			callback: async () => {
				await this.disconnect();
			},
		});

		this.addCommand({
			id: 'force-full-sync',
			name: t('commands.forceFullSync'),
			callback: async () => {
				this.syncStateManager.clearState();
				await this.saveSettings();
				new Notice(t('notices.sync.stateCleared'));
				await this.triggerManualSync();
			},
		});

		this.addCommand({
			id: 'reconcile-from-cloud',
			name: t('commands.reconcileFromCloud'),
			callback: async () => {
				await this.reconcileFromCloud();
			},
		});

		this.addCommand({
			id: 'reconcile-to-cloud',
			name: t('commands.reconcileToCloud'),
			callback: async () => {
				await this.reconcileToCloud();
			},
		});

		this.addCommand({
			id: 'show-conflicts',
			name: t('commands.showConflicts'),
			callback: () => {
				void this.activateConflictView();
			},
		});

		if (typeof __DEV__ !== 'undefined' && __DEV__) {
			this.addCommand({
				id: 'dev-create-test-conflict',
				name: t('commands.devCreateTestConflict'),
				callback: async () => {
					await this.createTestConflict();
				},
			});
		}

		// Register conflict view
		this.registerView(CONFLICT_VIEW_TYPE, (leaf) => {
			if (!this.conflictQueue) {
				throw new Error('Conflict queue not initialized');
			}
			return new ConflictView(leaf, this.conflictQueue, async () => {
				await this.saveSettings();
				this.updateConflictCount();
			});
		});

		// Add status bar item
		const statusBarItem = this.addStatusBarItem();
		this.statusBarManager = new StatusBarManager(statusBarItem, () => {
			void this.triggerManualSync();
		});
		this.updateStatusBar();

		// Add settings tab
		this.addSettingTab(new OneDriveSettingTab(this.app, this));

		logger.info('OneDrive Sync plugin loaded successfully');
	}

	/**
	 * Finish authenticated initialization off the load path.
	 *
	 * `onload()` awaits only local work so Obsidian can finish starting up;
	 * everything that needs the network (app-folder resolution, user info) or
	 * depends on it (event listeners, periodic/startup sync) runs here, async,
	 * after the plugin is already usable.
	 */
	private async initializeAfterLoad(): Promise<void> {
		if (this.unloaded || !this.tokenStorage.hasTokens() || this.isChangingFolder) {
			this.isInitializing = false;
			return;
		}

		this.isInitializing = true;
		try {
			const eventManager = await this.initializeAuthenticatedComponents();
			if (!eventManager || this.eventManager !== eventManager) return;

			if (this.settings.startupSyncDelay > 0 && this.isSyncConfigured()) {
				logger.info(`Startup sync scheduled: will run in ${this.settings.startupSyncDelay}s`);
				this.startupSyncTimeout = timerApi.setTimeout(() => {
					this.startupSyncTimeout = undefined;
					logger.info('Startup sync delay elapsed — triggering sync');
					void this.triggerManualSync();
				}, this.settings.startupSyncDelay * 1000);
			}
		} finally {
			this.isInitializing = false;
		}
	}

	onunload() {
		this.unloaded = true;
		logger.info('Unloading OneDrive Sync plugin');
		this.hideMobileProgressNotice();
		this.cancelAuthentication();
		this.stopSyncScheduling();
		logger.info('OneDrive Sync plugin unloaded');
		logger.setVaultLogHook(null);
		void this.vaultLogWriter?.flush();
	}

	private stopSyncScheduling(): void {
		if (this.startupSyncTimeout !== undefined) {
			timerApi.clearTimeout(this.startupSyncTimeout);
			this.startupSyncTimeout = undefined;
		}
		this.eventManager?.stopListening();
		this.eventManager = undefined;
		this.periodicSyncInterval = undefined;
		this.syncEngine = undefined;
	}

	/**
	 * Initialize authenticated components (API clients, sync engine)
	 */
	private async initializeAuthenticatedComponents(): Promise<EventManager | undefined> {
		if (this.unloaded) return undefined;
		this.stopSyncScheduling();
		logger.info(`Initializing authenticated components (mode: ${this.settings.accessMode})`);

		if (!this.deviceCodeClient) {
			// No usable authority for the configured identity — refreshing a token
			// against the wrong one would fail with an opaque AADSTS error.
			logger.error(
				'Cannot initialize authenticated components: no auth client for the current settings'
			);
			new Notice(t('notices.auth.clientInitFailed'));
			return undefined;
		}

		try {
			// Initialize auth provider
			const deviceCodeClient = this.deviceCodeClient;
			const authProvider = new OneDriveAuthProvider(
				this.tokenStorage,
				deviceCodeClient,
				async () => {
					if (this.unloaded || this.authProvider !== authProvider || this.authenticationPromise)
						return;
					// Re-authentication callback
					new Notice(t('notices.auth.expired'));
					await this.authenticate();
				},
				() => !this.unloaded && this.deviceCodeClient === deviceCodeClient
			);

			this.authProvider = authProvider;

			// Initialize OneDrive client with access mode
			this.oneDriveClient = new OneDriveClient(this.authProvider, this.settings.accessMode);
			this.fileOps = new FileOperations(this.oneDriveClient, () =>
				this.getExperimentalSetting('skipFolderChecks')
			);

			// Configure shared drive if previously selected
			if (
				this.settings.accessMode === OneDriveAccessMode.FULL_ACCESS &&
				this.settings.remoteDriveId &&
				this.settings.remoteItemId &&
				this.settings.remoteRootName
			) {
				// Compute the relative path from the shared root to the vault.
				// Prefer the persisted value from folder selection; fall back to
				// deriving it from the saved shortcut path for older settings.
				const relativePathInShared = this.getRelativePathInShared();
				this.oneDriveClient.setRemoteDrive(
					this.settings.remoteDriveId,
					this.settings.remoteItemId,
					this.settings.remoteRootName,
					relativePathInShared
				);
			}

			// Start listening after the sync engine is ready.
			// Pass syncOnFileChange and the change delay via constructor so they are correct from
			// the moment the EventManager is constructed, before startListening().
			const eventManager = new EventManager(
				this.app,
				async () => {
					// Only the current manager can dispatch sync against the current engine.
					if (this.eventManager !== eventManager) {
						logger.debug('Ignoring sync request from a retired event manager');
						return;
					}
					await this.performSync();
				},
				this.syncStateManager,
				(path) => this.shouldSyncPath(path),
				this.settings.syncOnFileChange ?? true,
				this.getFileChangeSyncDelayMs()
			);
			this.eventManager = eventManager;
			// Wire up pull-only mode check
			eventManager.setPullOnlyModeCheck(() => this.getExperimentalSetting('pullOnlyMode'));

			// Initialize conflict queue
			this.conflictQueue = new ConflictQueue(
				this.app,
				this.syncStateManager,
				this.eventManager,
				this.app.vault.configDir
			);
			this.conflictQueue.load(this.settings.conflictQueue);

			// Initialize sync engine
			const isShared = this.oneDriveClient.isSharedDrive();
			const isAppFolder = this.settings.accessMode === OneDriveAccessMode.APP_FOLDER;
			// For shared drives, upload paths are relative to the root.
			// For app folder mode, use the optional subfolder path.
			// For full access, prepend remotePath.
			let remoteRoot: string;
			if (isShared) {
				remoteRoot = '';
			} else if (isAppFolder) {
				remoteRoot = this.settings.appFolderSubpath || '';
			} else {
				// A remotePath of "/" means the user chose the drive root itself,
				// which is equivalent to an empty base path (no prefix). Anything
				// else is a real subfolder path like "/Folder/Sub".
				const configuredPath = this.settings.remotePath || '';
				remoteRoot = configuredPath === '/' ? '' : configuredPath;
			}
			// For path stripping of delta responses, use the FULL path on the
			// remote drive down to the vault folder — not just the shared root.
			// e.g. "/Documents/ObsidianVaults/JeffBrain" not just "/Documents"
			let remoteRootOnDrive: string | undefined;
			if (isShared) {
				remoteRootOnDrive = this.getFullRemoteDrivePath();
			} else if (isAppFolder) {
				// Discover the actual app folder path for delta path stripping.
				const appFolderPath = await this.oneDriveClient.resolveAppFolderPath();
				remoteRootOnDrive = remoteRoot ? `${appFolderPath}/${remoteRoot}` : appFolderPath;
			}

			if (this.eventManager !== eventManager) return undefined;

			this.syncEngine = new SyncEngine(
				this.app,
				this.fileOps,
				this.oneDriveClient,
				this.syncStateManager,
				this.conflictResolver,
				this.eventManager,
				this.app.vault.configDir,
				{
					remoteRoot,
					remoteRootOnDrive,
					isAppFolder,
					conflictQueue: this.conflictQueue,
					shouldSyncPath: (path, scope) => this.shouldSyncPath(path, scope),
					getConfigSyncToggles: () => this.getConfigSyncToggles(),
					getDeviceSyncFilter: () => this.getDeviceSyncFilter(),
					getLargeDeleteThreshold: () => this.settings.largeDeleteThreshold ?? 0,
					getNotificationLevel: () => this.settings.notificationLevel ?? 'all',
					largeDeleteWarningHandler: (info) => this.handleLargeDeleteWarning(info),
					onProgress: (msg) => this.setSyncProgress(msg),
					pluginVersion: this.manifest.version,
					getMaxConcurrentOperations: () => this.getExperimentalSetting('maxConcurrentOperations'),
					useAtomicMoves: () => this.getExperimentalSetting('useAtomicMoves'),
					isPullOnlyMode: () => this.getExperimentalSetting('pullOnlyMode'),
				}
			);

			if (this.isSyncConfigured()) {
				eventManager.startListening();
				this.startPeriodicSync(eventManager);
			}

			// Get user info to display in settings. This is display-only and must
			// not block initialization (and thus event listeners / startup sync),
			// so fetch it in the background and persist when it arrives.
			if (!this.settings.connectedUser) {
				void this.loadConnectedUser();
			}

			logger.info('Authenticated components initialized');
			return eventManager;
		} catch (error) {
			logger.error('Failed to initialize authenticated components:', error);
			if (!this.unloaded) new Notice(t('notices.auth.clientInitFailed'));
			return undefined;
		}
	}

	/**
	 * Fetch and cache the connected user's display info for the settings UI.
	 * Fire-and-forget: never blocks initialization or sync.
	 * @returns true if the cached user info was updated.
	 */
	async loadConnectedUser(): Promise<boolean> {
		if (!this.oneDriveClient || this.settings.connectedUser) {
			return false;
		}

		// GET /me can take tens of seconds to fail (each 5xx attempt is retried
		// with backoff), so callers that ask while a fetch is already running —
		// e.g. the settings tab opening right after sign-in — share that fetch
		// instead of starting another.
		const client = this.oneDriveClient;
		if (this.connectedUserLoad?.client !== client) {
			const load = {
				client,
				promise: this.fetchConnectedUser(client).finally(() => {
					if (this.connectedUserLoad === load) {
						this.connectedUserLoad = undefined;
					}
				}),
			};
			this.connectedUserLoad = load;
		}
		return this.connectedUserLoad.promise;
	}

	private async fetchConnectedUser(client: OneDriveClient): Promise<boolean> {
		try {
			const userInfo = await client.getUserInfo();
			// Re-check: a disconnect/reconnect may have happened meanwhile.
			if (!this.unloaded && !this.settings.connectedUser && this.oneDriveClient === client) {
				this.settings.connectedUser = userInfo;
				await this.saveSettings();
				return true;
			}
		} catch (error) {
			// Display-only: the account is still connected and syncing works.
			// The next settings-tab open (or reconnect) tries again.
			logger.warn('Failed to load connected user info (sync is unaffected):', error);
		}
		return false;
	}

	/**
	 * Whether the plugin holds credentials for a OneDrive account.
	 *
	 * Connection state comes from the stored tokens, not from `connectedUser`:
	 * the latter is only the display identity from GET /me, which can fail
	 * (e.g. Graph returning 502) after a perfectly good sign-in. Gating the UI
	 * on it hid the sync folder picker and left sync unconfigurable (#208).
	 */
	isConnected(): boolean {
		return this.tokenStorage.hasTokens();
	}

	private getOAuthConfiguration() {
		// accountType is normalized in loadSettings(), so it is always one of the
		// three known values here.
		const accountType = this.settings.accountType;
		// Personal accounts opt in via the toggle; work accounts can provide an
		// optional organization-specific registration directly.
		const effectiveCustomClientId =
			accountType !== 'personal' || this.settings.useCustomClientId
				? this.settings.customClientId
				: undefined;
		const clientId = effectiveCustomClientId || DEFAULT_ONEDRIVE_CLIENT_ID;

		// Deliberately not caught: presenting an org identity (and its client ID)
		// to the consumer authority yields an opaque AADSTS failure and a forced
		// re-auth. Callers surface the real configuration error instead.
		const endpoints = resolveOAuthEndpoints(accountType, this.settings.tenantId);

		const scopes = resolveOAuthScopes(accountType, this.settings.accessMode);

		return { endpoints, scopes, clientId };
	}

	private buildDeviceCodeClient(): DeviceCodeFlowClient {
		const { endpoints, scopes, clientId } = this.getOAuthConfiguration();
		return new DeviceCodeFlowClient(endpoints, scopes, clientId);
	}

	/**
	 * Discard stored credentials because the configured identity (account type,
	 * tenant ID, or client ID) changed. Refresh tokens are bound to the
	 * authority and client that issued them, so a stale token must never be
	 * presented to a different one.
	 */
	async invalidateCredentialsForIdentityChange(): Promise<void> {
		this.cancelAuthentication();
		this.deviceCodeClient = undefined;
		if (!this.tokenStorage.hasTokens() && !this.settings.connectedUser) {
			return;
		}

		logger.info('Identity configuration changed — clearing stored credentials');

		this.stopSyncScheduling();

		this.tokenStorage.clearTokens();
		this.settings.tokens = undefined;
		this.settings.connectedUser = undefined;

		// Drive and item IDs are scoped to the previous identity's drive, and the
		// sync state holds a delta link plus remote item IDs from it. Reusing
		// either against the new account means 403/404 on every request, or files
		// skipped as already-uploaded. Clear them like disconnect() does.
		this.settings.remoteDriveId = undefined;
		this.settings.remoteItemId = undefined;
		this.settings.remoteRootName = undefined;
		this.settings.remoteRootPath = undefined;
		this.settings.remoteRelativePathInShared = undefined;
		this.syncStateManager.clearState();

		this.authProvider = undefined;
		this.oneDriveClient = undefined;
		this.fileOps = undefined;

		await this.saveSettings();
		this.updateStatusBar();

		new Notice(t('notices.auth.reconnectRequiredIdentityChanged'));
	}

	/**
	 * Access modes use different OAuth scopes and sync locations.
	 */
	async onAccessModeChanged(mode: OneDriveAccessMode): Promise<void> {
		if (mode === this.settings.accessMode || !this.beginFolderChange()) return;
		try {
			const conflictCount =
				this.conflictQueue?.count ?? this.settings.conflictQueue?.entries.length ?? 0;
			if (conflictCount > 0) {
				new Notice(t('notices.sync.resolveConflictsBeforeAccessModeChange'));
				return;
			}

			this.cancelAuthentication();
			this.deviceCodeClient = undefined;
			this.stopSyncScheduling();

			this.tokenStorage.clearTokens();
			this.settings.tokens = undefined;
			this.settings.connectedUser = undefined;
			this.authProvider = undefined;
			this.oneDriveClient = undefined;
			this.fileOps = undefined;

			this.settings.accessMode = mode;
			this.syncStateManager.clearState();
			this.resetDeviceSpecificSyncSettings();
			await this.saveSettings();
			this.updateStatusBar();
		} finally {
			this.isChangingFolder = false;
		}
	}

	/**
	 * Authenticate with OneDrive using Device Code Flow
	 */
	async authenticate(): Promise<void> {
		if (!this.authenticationPromise) {
			const flow = this.runAuthentication().finally(() => {
				if (this.authenticationPromise === flow) {
					this.authenticationPromise = undefined;
					this.browserAuthModal?.close();
					this.browserAuthModal = undefined;
					this.deviceCodeModal?.close();
					this.deviceCodeModal = undefined;
					this.pkceAuth = undefined;
				}
			});
			this.authenticationPromise = flow;
		}
		return this.authenticationPromise;
	}

	private cancelAuthentication(): void {
		this.deviceCodeClient?.cancelPolling();
		this.pkceAuth?.cancel();
		this.pkceAuth = undefined;
		this.authenticationPromise = undefined;
		this.browserAuthModal?.close();
		this.browserAuthModal = undefined;
		this.deviceCodeModal?.close();
		this.deviceCodeModal = undefined;
	}

	private async runAuthentication(): Promise<void> {
		if (this.unloaded || this.isChangingFolder) return;
		let client: DeviceCodeFlowClient | undefined;
		logger.info('Starting authentication flow');

		try {
			if (this.settings.accountType === 'tenant' && !this.settings.tenantId?.trim()) {
				throw new Error(t('notices.auth.tenantIdRequired'));
			}

			// Recreate the client so it picks up the current identity settings
			client = this.buildDeviceCodeClient();
			this.deviceCodeClient = client;
			logger.info(`Authenticating with access mode: ${this.settings.accessMode}`);

			let tokenPromise: ReturnType<DeviceCodeFlowClient['authenticate']>;
			if (this.settings.useDeviceCodeFallback) {
				let modalClosed = false;
				let userCompleted = false;
				tokenPromise = client.authenticate(
					(userCode, verificationUri) => {
						if (this.unloaded || client !== this.deviceCodeClient) return;
						this.deviceCodeModal = new DeviceCodeModal(
							this.app,
							userCode,
							verificationUri,
							() => {
								userCompleted = true;
							},
							() => {
								modalClosed = true;
							}
						);
						this.deviceCodeModal.open();
					},
					() => {
						if (modalClosed && !userCompleted) {
							throw new Error('Authentication cancelled by user');
						}
					}
				);
			} else {
				const { endpoints, scopes, clientId } = this.getOAuthConfiguration();
				const pkce = new PkceAuthClient(endpoints, scopes, clientId);
				this.pkceAuth = pkce;
				tokenPromise = pkce.authenticate((authorizationUrl) => {
					if (this.unloaded || client !== this.deviceCodeClient) return;
					this.browserAuthModal = new BrowserAuthModal(this.app, authorizationUrl, () =>
						pkce.cancel()
					);
					this.browserAuthModal.open();
				});
			}

			// Wait for authentication to complete
			const tokenResponse = await tokenPromise;
			if (this.unloaded || client !== this.deviceCodeClient) return;

			// Validate refresh_token is present (required for token refresh)
			if (!tokenResponse.refresh_token) {
				throw new Error('OAuth response missing refresh_token');
			}

			// Store tokens
			this.tokenStorage.setTokens(
				tokenResponse.access_token,
				tokenResponse.refresh_token,
				tokenResponse.expires_in
			);

			// The cached display identity belongs to whatever account was signed
			// in before (possibly another one, e.g. data.json synced from a device
			// with different tokens). Drop it so GET /me fetches the new one.
			this.settings.connectedUser = undefined;

			// Save settings
			await this.saveSettings();

			if (this.unloaded || client !== this.deviceCodeClient || !this.tokenStorage.hasTokens())
				return;
			await this.initializeAuthenticatedComponents();
			if (this.unloaded || client !== this.deviceCodeClient || !this.tokenStorage.hasTokens())
				return;

			if (!this.isSyncConfigured()) {
				// Whatever the access mode, nothing will ever sync until a target
				// is chosen — say so rather than reporting a bare success.
				new Notice(t('notices.sync.selectFolderFirst'));
			}

			// Update status bar
			this.updateStatusBar();

			logger.info('Authentication successful');
			new Notice(t('notices.auth.connectSuccess'));
		} catch (error) {
			if (this.unloaded || (client && client !== this.deviceCodeClient)) return;
			logger.error('Authentication failed:', error);
			new Notice(
				t('notices.auth.connectFailed', {
					message: error instanceof Error ? error.message : t('notices.common.unknownError'),
				})
			);
			throw error;
		}
	}

	/**
	 * Disconnect from OneDrive
	 */
	async disconnect(): Promise<void> {
		logger.info('Disconnecting from OneDrive');

		// Cancel any in-progress authentication.
		this.cancelAuthentication();
		this.deviceCodeClient = undefined;

		// Stop event manager
		this.stopSyncScheduling();

		// Clear tokens
		this.tokenStorage.clearTokens();

		// Clear any remaining legacy tokens from data.json
		this.settings.tokens = undefined;

		// Clear user info and shared drive settings
		this.settings.connectedUser = undefined;
		this.settings.remoteDriveId = undefined;
		this.settings.remoteItemId = undefined;
		this.settings.remoteRootName = undefined;
		this.settings.remoteRootPath = undefined;
		this.settings.remoteRelativePathInShared = undefined;

		// Clear components
		this.authProvider = undefined;
		this.oneDriveClient = undefined;
		this.fileOps = undefined;

		// Save settings
		await this.saveSettings();

		// Update status bar
		this.updateStatusBar();

		logger.info('Disconnected from OneDrive');
		new Notice(t('notices.auth.disconnectSuccess'));
	}

	/**
	 * Check if sync target is fully configured
	 */
	private isSyncConfigured(): boolean {
		if (this.settings.accessMode === OneDriveAccessMode.APP_FOLDER) {
			return this.settings.appFolderSubpathConfirmed === true;
		}
		return !!this.settings.remotePath; // Full access needs a folder selected
	}

	/**
	 * Trigger manual sync
	 */
	async triggerManualSync(): Promise<void> {
		if (this.unloaded) return;
		if (this.isChangingFolder) {
			new Notice(t('notices.sync.initializing'));
			return;
		}
		if (!this.tokenStorage.hasTokens()) {
			new Notice(t('notices.sync.notConnected'));
			return;
		}

		if (!this.isSyncConfigured()) {
			new Notice(t('notices.sync.selectFolderFirst'));
			return;
		}

		if (!this.syncEngine) {
			new Notice(
				t(this.isInitializing ? 'notices.sync.initializing' : 'notices.sync.engineNotInitialized')
			);
			return;
		}

		if (this.eventManager?.isSyncInProgress()) {
			new Notice(t('notices.sync.alreadyInProgress'));
			return;
		}

		// Route through EventManager so suppressEvents is active
		if (this.eventManager) {
			await this.eventManager.triggerManualSync();
		} else {
			await this.performSync();
		}
	}

	/**
	 * Perform sync operation
	 */
	private async performSync(): Promise<void> {
		if (this.unloaded || this.isChangingFolder) return;
		if (!this.syncEngine) {
			logger.warn('Sync engine not initialized');
			return;
		}

		if (this.isSyncing) {
			logger.debug('Sync already in progress, skipping');
			return;
		}

		this.isSyncing = true;
		try {
			// Update status bar
			this.setSyncStatus(SyncStatus.SYNCING);

			// Perform sync
			await this.syncEngine.performSync();

			// Update status bar
			const now = Date.now();
			this.statusBarManager?.setLastSyncTime(now);
			this.setSyncStatus(SyncStatus.IDLE);

			// Update conflict count and reveal view if there are new conflicts
			this.updateConflictCount();
			if (this.conflictQueue && this.conflictQueue.count > 0) {
				void this.activateConflictView();
			}

			// Save sync state
			await this.saveSettings();

			logger.info('Sync completed successfully');
		} catch (error) {
			logger.error('Sync failed:', error);
			this.setSyncStatus(SyncStatus.ERROR);
			const errorMsg = error instanceof Error ? error.message : t('notices.common.unknownError');
			if ((this.settings.notificationLevel ?? 'all') !== 'off') {
				new Notice(t('notices.sync.failed', { message: errorMsg }));
			}
			throw error;
		} finally {
			this.isSyncing = false;
		}
	}

	/**
	 * Update status bar based on current state
	 */
	private updateStatusBar(): void {
		if (!this.statusBarManager) return;

		if (this.tokenStorage.hasTokens()) {
			const lastSyncTime = this.syncStateManager.getLastSyncTime();
			if (lastSyncTime > 0) {
				this.statusBarManager.setLastSyncTime(lastSyncTime);
			}
			this.setSyncStatus(SyncStatus.IDLE);
		} else {
			this.setSyncStatus(SyncStatus.DISCONNECTED);
		}
	}

	getSyncStatusInfo(): SyncStatusInfo {
		const lastSyncTime = this.syncStateManager.getLastSyncTime();
		return {
			status: this.currentSyncStatus,
			lastSyncTime: lastSyncTime > 0 ? lastSyncTime : undefined,
			progressMessage: this.currentProgressMessage,
			conflictCount: this.conflictQueue?.count ?? 0,
		};
	}

	/**
	 * List folders at a path for the folder picker.
	 * Supports both the user's own drive and shared folder navigation.
	 */
	async listFoldersForPicker(
		path: string,
		sharedDriveId?: string,
		sharedItemId?: string,
		relativePathInShared?: string
	): Promise<OneDriveItem[]> {
		if (!this.oneDriveClient) {
			throw new Error('Not connected to OneDrive');
		}
		return this.oneDriveClient.listFoldersForPicker(
			path,
			sharedDriveId,
			sharedItemId,
			relativePathInShared
		);
	}

	/**
	 * Compute the relative path from the shared root to the vault folder.
	 * Prefer the value persisted from folder selection. For older settings
	 * that predate that field, fall back to deriving it from the saved
	 * shortcut path by locating the shared-root segment.
	 */
	private getRelativePathInShared(): string {
		if (this.settings.remoteRelativePathInShared !== undefined) {
			return this.settings.remoteRelativePathInShared.replace(/^\/+|\/+$/g, '');
		}

		const remotePath = this.settings.remotePath || '';
		const rootName = this.settings.remoteRootName || '';
		if (!remotePath || !rootName) return '';

		const segments = remotePath.split('/').filter((segment) => segment.length > 0);
		const sharedRootIndex = segments.lastIndexOf(rootName);
		if (sharedRootIndex === -1) {
			return remotePath.replace(/^\/+|\/+$/g, '');
		}

		return segments.slice(sharedRootIndex + 1).join('/');
	}

	/**
	 * Get the full path on the remote drive down to the vault folder.
	 * Used for delta path stripping — must include the path to the shared
	 * root (remoteRootPath) PLUS the relative path within it.
	 *
	 * e.g. remoteRootPath="/Documents", relative="ObsidianVaults/JeffBrain"
	 *      → "/Documents/ObsidianVaults/JeffBrain"
	 */
	private getFullRemoteDrivePath(): string {
		const basePath = this.settings.remoteRootPath || `/${this.settings.remoteRootName || ''}`;
		const relative = this.getRelativePathInShared();
		if (!relative) return basePath;
		const cleanBase = basePath.replace(/\/+$/g, '');
		return `${cleanBase}/${relative}`;
	}

	/**
	 * Called when the user selects a new remote folder from the picker.
	 * Stores settings, clears stale sync state, and reconfigures components.
	 */
	async onRemoteFolderChanged(selection: FolderSelection): Promise<void> {
		if (!this.beginFolderChange()) return;
		try {
			logger.info('Remote folder changed:', selection);

			const client = this.oneDriveClient;
			const { path, name, isShared, driveId, itemId, relativePathInShared } = selection;
			let rootPath: string | undefined;

			if (isShared && driveId && itemId && client) {
				try {
					rootPath = await client.resolveSharedFolderPath(driveId, itemId);
					logger.info(`Resolved shared folder path on remote drive: ${rootPath}`);
				} catch (error) {
					logger.warn('Could not resolve shared folder path, using name fallback:', error);
					rootPath = `/${name}`;
				}
			}

			if (this.unloaded || this.oneDriveClient !== client) return;
			this.stopSyncScheduling();

			const shared = isShared && !!driveId && !!itemId;
			const remoteDriveId = shared ? driveId : undefined;
			const remoteItemId = shared ? itemId : undefined;
			const remoteRelativePathInShared = shared
				? relativePathInShared?.replace(/^\/+|\/+$/g, '') || ''
				: undefined;
			const changed =
				this.settings.remotePath !== path ||
				this.settings.remoteDriveId !== remoteDriveId ||
				this.settings.remoteItemId !== remoteItemId ||
				(this.settings.remoteRelativePathInShared || '') !== (remoteRelativePathInShared || '');

			this.settings.remotePath = path;
			this.settings.remoteDriveId = remoteDriveId;
			this.settings.remoteItemId = remoteItemId;
			this.settings.remoteRootName = shared ? name : undefined;
			this.settings.remoteRootPath = rootPath;
			this.settings.remoteRelativePathInShared = remoteRelativePathInShared;

			// Clear stale sync state when the target folder changes
			if (changed) {
				this.syncStateManager.clearState();
				this.resetDeviceSpecificSyncSettings();
				logger.info('Cleared sync state due to remote folder change');
			}

			await this.saveSettings();

			if (this.tokenStorage.hasTokens()) {
				await this.initializeAuthenticatedComponents();
			}
			if (this.unloaded) return;

			new Notice(
				t(selection.isShared ? 'notices.sync.folderSetShared' : 'notices.sync.folderSet', {
					path: selection.path,
				})
			);
			new Notice(t('notices.sync.deviceTypeSyncHint'));
		} finally {
			this.isChangingFolder = false;
		}
	}

	/**
	 * List folders within the App Folder for the folder picker.
	 */
	async listAppFoldersForPicker(path: string): Promise<OneDriveItem[]> {
		if (!this.oneDriveClient) {
			throw new Error('Not connected to OneDrive');
		}
		return this.oneDriveClient.listAppFoldersForPicker(path);
	}

	async createAppFolderForPicker(path: string, name: string): Promise<void> {
		if (!this.oneDriveClient || this.settings.accessMode !== OneDriveAccessMode.APP_FOLDER) {
			throw new Error('Not connected in App Folder mode');
		}
		await this.oneDriveClient.createFolder(path, name, false);
	}

	/**
	 * Called when the user selects a new subfolder within App Folder mode.
	 * Stores settings, clears stale sync state, and reconfigures components.
	 */
	async onAppFolderSubpathChanged(subpath: string): Promise<void> {
		if (!this.beginFolderChange()) return;
		try {
			this.stopSyncScheduling();
			logger.info('App Folder subpath changed:', subpath);

			const oldSubpath = this.settings.appFolderSubpath;

			// Store the new subpath (strip leading/trailing slashes)
			this.settings.appFolderSubpath = subpath.replace(/^\/+|\/+$/g, '');
			this.settings.appFolderSubpathConfirmed = true;

			// Clear sync state when the target folder changes
			if (oldSubpath !== this.settings.appFolderSubpath) {
				this.syncStateManager.clearState();
				this.resetDeviceSpecificSyncSettings();
				logger.info('Cleared sync state due to App Folder subpath change');
			}

			await this.saveSettings();

			if (this.tokenStorage.hasTokens()) {
				await this.initializeAuthenticatedComponents();
			}
			if (this.unloaded) return;

			const displayPath = this.settings.appFolderSubpath || t('settings.syncFolder.appFolderRoot');
			new Notice(t('notices.sync.folderSet', { path: displayPath }));
			new Notice(t('notices.sync.deviceTypeSyncHint'));
		} finally {
			this.isChangingFolder = false;
		}
	}

	private beginFolderChange(): boolean {
		if (this.unloaded) return false;
		if (this.isSyncing || this.eventManager?.isSyncInProgress()) {
			new Notice(t('notices.sync.alreadyInProgress'));
			return false;
		}
		if (this.isChangingFolder) {
			new Notice(t('notices.sync.initializing'));
			return false;
		}

		this.isChangingFolder = true;
		return true;
	}

	private resetDeviceSpecificSyncSettings(): void {
		// Folder-change flows call saveSettings() after applying this reset.
		this.settings.syncAppSettings = false;
		this.settings.syncPluginManifests = false;
		this.settings.syncPluginData = false;
		this.settings.syncCssSnippets = false;
		this.settings.syncBookmarks = false;
	}

	/**
	 * Activate (or reveal) the conflict resolution view
	 */
	private async activateConflictView(): Promise<void> {
		const existing = this.app.workspace.getLeavesOfType(CONFLICT_VIEW_TYPE);
		if (existing.length > 0) {
			void this.app.workspace.revealLeaf(existing[0]);
			// Re-render in case queue changed
			const view = existing[0].view;
			if (view instanceof ConflictView) {
				await view.renderView();
			}
			return;
		}

		const leaf = this.app.workspace.getRightLeaf(false);
		if (leaf) {
			await leaf.setViewState({ type: CONFLICT_VIEW_TYPE, active: true });
			void this.app.workspace.revealLeaf(leaf);
		}
	}

	/**
	 * Update the conflict count in the status bar
	 */
	private updateConflictCount(): void {
		const count = this.conflictQueue?.count ?? 0;
		this.statusBarManager?.setConflictCount(count);
	}

	private setSyncStatus(status: SyncStatus): void {
		this.currentSyncStatus = status;
		if (status !== SyncStatus.SYNCING) {
			this.currentProgressMessage = undefined;
		}
		this.statusBarManager?.setStatus(status);
		this.updateMobileProgressNotice();
	}

	private setSyncProgress(message: string | undefined): void {
		this.currentProgressMessage = message;
		this.statusBarManager?.setProgress(message);
		this.updateMobileProgressNotice();
	}

	private updateMobileProgressNotice(): void {
		if (!this.isMobileClient()) return;
		if ((this.settings.notificationLevel ?? 'all') !== 'all') {
			this.hideMobileProgressNotice();
			return;
		}
		if (this.currentSyncStatus !== SyncStatus.SYNCING) {
			this.hideMobileProgressNotice();
			return;
		}

		const message = this.currentProgressMessage
			? t('mobileProgress.withProgress', { progress: this.currentProgressMessage })
			: t('mobileProgress.inProgress');

		if (!this.mobileProgressNotice) {
			this.mobileProgressNotice = new Notice(message, 0);
		} else {
			this.mobileProgressNotice.setMessage(message);
		}
	}

	private hideMobileProgressNotice(): void {
		if (this.mobileProgressNotice) {
			this.mobileProgressNotice.hide();
			this.mobileProgressNotice = undefined;
		}
	}

	private isMobileClient(): boolean {
		return (
			(Platform as { isMobile?: boolean } | undefined)?.isMobile === true ||
			(this.app as { isMobile?: boolean }).isMobile === true
		);
	}

	/**
	 * DEV: Create a fake conflict for testing the conflict resolution UI.
	 * Picks the active file (or first .md file) and fabricates a
	 * simulated "incoming" version with some changes.
	 */
	private async createTestConflict(): Promise<void> {
		if (!this.conflictQueue) {
			// Initialize a standalone queue if not authenticated
			if (!this.eventManager) {
				this.eventManager = new EventManager(
					this.app,
					async () => {},
					this.syncStateManager,
					(path) =>
						shouldSyncVaultPath(
							path,
							this.settings.syncPluginManifests,
							false,
							this.app.vault.configDir,
							false,
							false,
							this.settings.syncPluginData
						)
				);
				this.eventManager.setPullOnlyModeCheck(() => this.getExperimentalSetting('pullOnlyMode'));
			}
			this.conflictQueue = new ConflictQueue(
				this.app,
				this.syncStateManager,
				this.eventManager,
				this.app.vault.configDir
			);
			this.conflictQueue.load(this.settings.conflictQueue);
		}

		// Pick the active file, or fall back to the first .md file
		const activeFile = this.app.workspace.getActiveFile?.();
		const file =
			activeFile instanceof TFile
				? activeFile
				: this.app.vault.getFiles().find((f: TFile) => f.extension === 'md');

		if (!file) {
			new Notice(t('notices.dev.noFileFound'));
			return;
		}

		const localContent = await this.app.vault.readBinary(file);
		const decoder = new TextDecoder('utf-8');
		const localText = decoder.decode(localContent);

		// Fabricate a fake "incoming" version
		const fakeRemoteText =
			localText + '\n\n---\n_This line was added on another device (simulated incoming change)_\n';
		const fakeRemoteContent = new TextEncoder().encode(fakeRemoteText).buffer;

		await this.conflictQueue.add(
			file.path,
			localContent,
			fakeRemoteContent,
			file.stat.mtime,
			Date.now() - 60000, // pretend remote was modified 1 minute ago
			`dev-test-${Date.now()}`,
			'fake-hash'
		);

		await this.saveSettings();
		this.updateConflictCount();
		await this.activateConflictView();

		new Notice(t('notices.dev.createdTestConflict', { path: file.path }));
	}

	/**
	 * Load settings from disk
	 */
	async loadSettings() {
		const loaded = ((await this.loadData()) as Partial<PluginSettings>) ?? {};
		this.settings = Object.assign({}, DEFAULT_SETTINGS, loaded);

		this.normalizeIdentitySettings();

		// data.json is user-editable: keep only valid hidden-folder entries.
		const folderValidation = validateAdditionalSyncFolders(
			this.settings.additionalSyncFolders,
			this.app.vault.configDir
		);
		if (folderValidation.rejected.length > 0) {
			logger.info(
				`Ignoring invalid additional sync folder(s): ${folderValidation.rejected
					.map((r) => `${r.folder} (${r.reason})`)
					.join(', ')}`
			);
		}
		this.settings.additionalSyncFolders = folderValidation.folders;
		this.settings.excludedSyncFolders = validateExcludedSyncFolders(
			this.settings.excludedSyncFolders
		).folders;

		// Migrate legacy enableDebugLogging boolean → logLevel string
		const raw = this.settings as unknown as Record<string, unknown>;
		if ('enableDebugLogging' in raw) {
			if (raw['enableDebugLogging'] === true && this.settings.logLevel === 'off') {
				this.settings.logLevel = 'debug';
			}
			delete raw['enableDebugLogging'];
		}

		// Carry forward a saved legacy subpath. For the implicit root, finish
		// migration after credentials load. Cached GET /me data from pre-#75
		// settings may travel without credentials. Settings synced from post-#75
		// devices carry an explicit confirmation value, which takes precedence.
		this.appFolderConfirmMigrationPending = false;
		if (this.settings.accessMode === OneDriveAccessMode.APP_FOLDER) {
			if (typeof loaded.appFolderSubpathConfirmed === 'boolean') {
				this.settings.appFolderSubpathConfirmed = loaded.appFolderSubpathConfirmed;
			} else {
				this.settings.appFolderSubpathConfirmed = Boolean(this.settings.appFolderSubpath);
				this.appFolderConfirmMigrationPending = !this.settings.appFolderSubpathConfirmed;
			}
		}
	}

	/**
	 * Single owner of the identity-related settings invariants, applied once on
	 * load so the rest of the plugin can trust the values:
	 * - accountType is one of the three known values (`Object.assign` copies a
	 *   null or bogus value straight over the default)
	 * - tenantId and customClientId are trimmed, or undefined when blank
	 */
	normalizeIdentitySettings(): void {
		const validAccountTypes: AccountType[] = ['personal', 'work-school', 'tenant'];
		if (!validAccountTypes.includes(this.settings.accountType)) {
			this.settings.accountType = DEFAULT_SETTINGS.accountType;
		}

		this.settings.tenantId = this.settings.tenantId?.trim() || undefined;
		this.settings.customClientId = this.settings.customClientId?.trim() || undefined;
	}

	/**
	 * Get an experimental setting with fallback to defaults.
	 * Experimental settings are optional and may not exist in saved data.
	 */
	getExperimentalSetting<K extends keyof ExperimentalSettings>(key: K): ExperimentalSettings[K] {
		return this.settings.experimental?.[key] ?? DEFAULT_EXPERIMENTAL_SETTINGS[key];
	}

	/**
	 * Make sure this plugin's id is listed in `.obsidian/community-plugins.json`.
	 * That file is the list of *enabled* plugins; if a sync from another device
	 * overwrites it with a version that doesn't include us, we'd silently
	 * disappear on next Obsidian launch. Since we're running, we're enabled —
	 * re-add ourselves if missing.
	 */
	private async ensureSelfInCommunityPluginsList(): Promise<void> {
		const id = this.manifest?.id;
		if (!id) {
			return;
		}

		const { adapter } = this.app.vault;
		if (!isCommunityPluginsAdapter(adapter)) {
			logger.warn('Vault adapter does not support community plugin self-healing');
			return;
		}

		await guardCommunityPluginsList(adapter, id, this.app.vault.configDir);
	}

	async onPluginManifestSyncChanged(enabled: boolean): Promise<void> {
		if (this.settings.syncPluginManifests === enabled) {
			return;
		}

		this.settings.syncPluginManifests = enabled;
		if (!enabled) {
			this.settings.syncPluginData = false;
		}
		await this.saveSettings();
	}

	async onPluginDataSyncChanged(enabled: boolean): Promise<void> {
		if (this.settings.syncPluginData === enabled) {
			return;
		}

		this.settings.syncPluginData = enabled && this.settings.syncPluginManifests;
		await this.saveSettings();
	}

	async onAppSettingsSyncChanged(enabled: boolean): Promise<void> {
		if (this.settings.syncAppSettings === enabled) {
			return;
		}

		this.settings.syncAppSettings = enabled;
		await this.saveSettings();
	}

	async onCssSnippetSyncChanged(enabled: boolean): Promise<void> {
		if (this.settings.syncCssSnippets === enabled) {
			return;
		}

		this.settings.syncCssSnippets = enabled;
		await this.saveSettings();
	}

	async onBookmarkSyncChanged(enabled: boolean): Promise<void> {
		if (this.settings.syncBookmarks === enabled) {
			return;
		}

		this.settings.syncBookmarks = enabled;
		await this.saveSettings();
	}

	/**
	 * This device's include/exclude filter. It is built from settings in the
	 * plugin's own data.json, which never syncs, so it is per-device.
	 */
	getDeviceSyncFilter(): DeviceSyncFilter {
		return {
			includeHiddenFolders: this.settings.additionalSyncFolders,
			excludeFolders: this.settings.excludedSyncFolders,
		};
	}

	private getConfigSyncToggles(): ConfigSyncToggles {
		const { syncPluginManifests, syncAppSettings, syncCssSnippets, syncBookmarks, syncPluginData } =
			this.settings;
		return { syncPluginManifests, syncAppSettings, syncCssSnippets, syncBookmarks, syncPluginData };
	}

	/** The engine supplies its run snapshot. The event manager uses live settings. */
	shouldSyncPath(path: string, scope?: SyncScope): boolean {
		// The engine supplies config toggles. Missing keys in a snapshot are off.
		const config = scope ? (scope.config ?? {}) : this.settings;
		return shouldSyncVaultPath(
			path,
			config.syncPluginManifests,
			config.syncAppSettings,
			this.app.vault.configDir,
			config.syncCssSnippets,
			config.syncBookmarks,
			config.syncPluginData,
			scope ?? this.getDeviceSyncFilter()
		);
	}

	async onAdditionalSyncFoldersChanged(folders: string[]): Promise<AdditionalSyncFolderValidation> {
		const validation = validateAdditionalSyncFolders(folders, this.app.vault.configDir);
		const normalized = validation.folders;
		const current = this.settings.additionalSyncFolders;
		if (normalized.length === current.length && normalized.every((f, i) => f === current[i])) {
			return validation;
		}
		this.settings.additionalSyncFolders = normalized;
		await this.saveSettings();
		return validation;
	}

	async onExcludedSyncFoldersChanged(folders: string[]): Promise<AdditionalSyncFolderValidation> {
		const validation = validateExcludedSyncFolders(folders);
		const current = this.settings.excludedSyncFolders;
		if (
			validation.folders.length === current.length &&
			validation.folders.every((folder, index) => folder === current[index])
		) {
			return validation;
		}
		this.settings.excludedSyncFolders = validation.folders;
		await this.saveSettings();
		return validation;
	}

	async resetSyncToken(): Promise<void> {
		this.syncStateManager.clearState();
		await this.saveSettings();
		new Notice(t('notices.sync.reset'));
	}

	/**
	 * Reconcile the local vault from a full cloud listing. Treats cloud as
	 * authoritative — local-only files are deleted, remote-only files are
	 * downloaded. Destructive deletes are confirmed via the large-delete
	 * modal. See issue #26.
	 */
	async reconcileFromCloud(): Promise<void> {
		if (this.unloaded) return;
		if (this.isChangingFolder) {
			new Notice(t('notices.sync.initializing'));
			return;
		}
		if (!this.tokenStorage.hasTokens()) {
			new Notice(t('notices.reconcile.notConnected'));
			return;
		}
		if (!this.isSyncConfigured()) {
			new Notice(t('notices.reconcile.selectFolderFirst'));
			return;
		}
		if (!this.syncEngine) {
			new Notice(
				t(
					this.isInitializing
						? 'notices.sync.initializing'
						: 'notices.reconcile.engineNotInitialized'
				)
			);
			return;
		}
		if (this.isSyncing || this.eventManager?.isSyncInProgress()) {
			new Notice(t('notices.reconcile.alreadyInProgress'));
			return;
		}
		this.isSyncing = true;
		const previousRetries = this.syncStateManager.getPendingReconcileOperations();
		try {
			this.setSyncStatus(SyncStatus.SYNCING);
			const result = await this.syncEngine.reconcileFromCloud();
			if (result === 'completed') {
				await this.saveSettings();
			}
			this.setSyncStatus(SyncStatus.IDLE);
		} catch (error) {
			this.setSyncStatus(SyncStatus.ERROR);
			const retries = this.syncStateManager.getPendingReconcileOperations();
			if (retries.length > 0 && retries !== previousRetries) {
				try {
					await this.saveSettings();
				} catch (saveError) {
					logger.error('Failed to save reconcile retry state:', saveError);
				}
			}
			throw error;
		} finally {
			this.isSyncing = false;
		}
	}

	/**
	 * Reconcile OneDrive from the local vault. Treats the local vault as
	 * authoritative — remote-only files are deleted, local files that
	 * differ are uploaded. Destructive deletes are confirmed via the
	 * large-delete modal. See issue #165.
	 */
	async reconcileToCloud(): Promise<void> {
		if (this.unloaded) return;
		if (this.isChangingFolder) {
			new Notice(t('notices.sync.initializing'));
			return;
		}
		if (!this.tokenStorage.hasTokens()) {
			new Notice(t('notices.reconcileToCloud.notConnected'));
			return;
		}
		if (!this.isSyncConfigured()) {
			new Notice(t('notices.reconcileToCloud.selectFolderFirst'));
			return;
		}
		if (!this.syncEngine) {
			new Notice(
				t(
					this.isInitializing
						? 'notices.sync.initializing'
						: 'notices.reconcileToCloud.engineNotInitialized'
				)
			);
			return;
		}
		if (this.isSyncing || this.eventManager?.isSyncInProgress()) {
			new Notice(t('notices.reconcileToCloud.alreadyInProgress'));
			return;
		}
		this.isSyncing = true;
		const previousRetries = this.syncStateManager.getPendingReconcileOperations();
		try {
			this.setSyncStatus(SyncStatus.SYNCING);
			const result = await this.syncEngine.reconcileToCloud();
			if (result === 'completed') {
				await this.saveSettings();
			}
			this.setSyncStatus(SyncStatus.IDLE);
		} catch (error) {
			this.setSyncStatus(SyncStatus.ERROR);
			const retries = this.syncStateManager.getPendingReconcileOperations();
			if (retries.length > 0 && retries !== previousRetries) {
				try {
					await this.saveSettings();
				} catch (saveError) {
					logger.error('Failed to save reconcile retry state:', saveError);
				}
			}
			throw error;
		} finally {
			this.isSyncing = false;
		}
	}

	/**
	 * Save settings to disk
	 */
	async saveSettings() {
		// Tokens are now stored in SecretStorage, not in data.json

		// Prepare sync state for save
		this.settings.syncState = this.syncStateManager.prepareForSave();

		// Prepare conflict queue for save
		if (this.conflictQueue) {
			this.settings.conflictQueue = this.conflictQueue.prepareForSave();
		}

		// Update conflict resolver strategy if changed
		if (this.conflictResolver) {
			this.conflictResolver.setStrategy(this.settings.conflictResolution);
		}

		// Apply live scheduling settings, including changes to timers already queued.
		// startupSyncDelay is read separately when scheduling the one-shot startup sync.
		if (this.eventManager) {
			this.eventManager.setSyncOnFileChange(this.settings.syncOnFileChange ?? true);
			this.eventManager.setFileChangeSyncDelay(this.getFileChangeSyncDelayMs());
			if (
				this.periodicSyncInterval !== undefined &&
				this.periodicSyncInterval !== (this.settings.syncInterval || 0) &&
				this.tokenStorage.hasTokens() &&
				this.isSyncConfigured()
			) {
				this.startPeriodicSync(this.eventManager);
			}
		}

		// Update logger level if changed
		this.applyLogLevel();
		this.applyVaultLogHook();

		const serializedSettings = JSON.stringify(this.settings);
		if (serializedSettings === this.lastSavedSettings) {
			return;
		}

		await this.saveData(this.settings);
		this.lastSavedSettings = serializedSettings;
	}

	private startPeriodicSync(eventManager: EventManager): void {
		const interval = this.settings.syncInterval || 0;
		eventManager.startPeriodicSync(interval);
		this.periodicSyncInterval = interval;
	}

	private getFileChangeSyncDelayMs(): number {
		return (this.settings.fileChangeSyncDelay ?? DEFAULT_SETTINGS.fileChangeSyncDelay) * 1000;
	}

	private static readonly LOG_LEVEL_MAP: Record<string, LogLevel> = {
		off: LogLevel.OFF,
		error: LogLevel.ERROR,
		warn: LogLevel.WARN,
		info: LogLevel.INFO,
		debug: LogLevel.DEBUG,
	};

	private applyLogLevel(): void {
		const level = OneDriveSyncPlugin.LOG_LEVEL_MAP[this.settings.logLevel] ?? LogLevel.OFF;
		logger.setLogLevel(level);
	}

	private applyVaultLogHook(): void {
		const writer = this.vaultLogWriter;
		if (!writer || this.settings.logLevel === 'off') {
			logger.setVaultLogHook(null);
			void writer?.flush();
			return;
		}

		logger.setVaultLogHook((line) => writer.add(line));
	}

	private buildVaultLogStamp(): string {
		const syncRoot =
			this.settings.accessMode === OneDriveAccessMode.APP_FOLDER
				? this.settings.appFolderSubpath || '(app-folder root)'
				: this.settings.remoteRootPath || this.settings.remotePath || '/';
		const config = {
			accessMode: this.settings.accessMode,
			syncRoot,
			syncInterval: this.settings.syncInterval,
			syncOnFileChange: this.settings.syncOnFileChange ?? true,
			fileChangeSyncDelay: this.settings.fileChangeSyncDelay,
			startupSyncDelay: this.settings.startupSyncDelay,
			conflictResolution: this.settings.conflictResolution,
			syncAppSettings: this.settings.syncAppSettings,
			syncPluginManifests: this.settings.syncPluginManifests,
			syncPluginData: this.settings.syncPluginData,
			syncCssSnippets: this.settings.syncCssSnippets,
			syncBookmarks: this.settings.syncBookmarks,
			notificationLevel: this.settings.notificationLevel ?? 'all',
			logLevel: this.settings.logLevel,
			pullOnlyMode: this.getExperimentalSetting('pullOnlyMode'),
		};

		return [
			`**Plugin version:** \`${this.manifest.version}\``,
			`**Config:** \`${JSON.stringify(config)}\``,
		].join('\n');
	}

	/**
	 * Show the large-delete warning modal and act on the user's choice.
	 *
	 * When the user picks "Disable plugin", we actually disable the plugin
	 * after the modal closes (so the modal can finish unmounting first).
	 * Either 'cancel' or 'disable' is returned to the sync engine, which
	 * treats both as "abort this sync without advancing delta cursors".
	 */
	private handleLargeDeleteWarning(info: LargeDeleteWarningInfo): Promise<LargeDeleteDecision> {
		return new Promise((resolve) => {
			const modal = new LargeDeleteWarningModal(this.app, info, (decision) => {
				if (decision === 'disable') {
					// Defer so the modal closes cleanly before unloading the plugin.
					timerApi.setTimeout(() => {
						try {
							const plugins = (
								this.app as unknown as {
									plugins?: { disablePlugin?: (id: string) => Promise<void> | void };
								}
							).plugins;
							if (plugins?.disablePlugin) {
								void plugins.disablePlugin(this.manifest.id);
							}
						} catch (err) {
							logger.error(
								`Failed to disable plugin from large-delete modal: ${(err as Error)?.message || err}`
							);
						}
					}, 0);
				}
				resolve(decision);
			});
			modal.open();
		});
	}
}
