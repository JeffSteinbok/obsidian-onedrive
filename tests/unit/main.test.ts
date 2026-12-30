import type { SyncEngine } from '../../src/sync/syncEngine';
import type {
	LargeDeleteDecision,
	LargeDeleteWarningInfo,
	ReconcileOperation,
} from '../../src/types';

const mocks = vi.hoisted(() => {
	const logger = {
		debug: vi.fn(),
		info: vi.fn(),
		warn: vi.fn(),
		error: vi.fn(),
		setLogLevel: vi.fn(),
		enableFileLogging: vi.fn(),
		setVaultLogHook: vi.fn(),
	};

	const tokenStorage = {
		setApp: vi.fn(),
		loadTokens: vi.fn().mockResolvedValue(false),
		hasTokens: vi.fn().mockReturnValue(false),
		setTokens: vi.fn(),
		clearTokens: vi.fn(),
	};

	const deviceCodeClient = {
		authenticate: vi.fn(),
		cancelPolling: vi.fn(),
	};
	const pkceClient = {
		authenticate: vi.fn(),
		cancel: vi.fn(),
		handleCallback: vi.fn(),
	};

	const oneDriveClient = {
		setRemoteDrive: vi.fn(),
		isSharedDrive: vi.fn().mockReturnValue(false),
		getUserInfo: vi.fn().mockResolvedValue({
			id: '1',
			displayName: 'Test User',
			userPrincipalName: 'test@test.com',
		}),
		resolveSharedFolderPath: vi.fn(),
		resolveAppFolderPath: vi.fn().mockResolvedValue('/Apps/ObsidianOneDrive'),
		listFoldersForPicker: vi.fn(),
	};

	const syncEngine = {
		reconcileFromCloud: vi.fn(),
		reconcileToCloud: vi.fn(),
		performSync: vi.fn().mockResolvedValue(undefined),
	};

	const syncStateManager = {
		loadState: vi.fn(),
		prepareForSave: vi.fn().mockReturnValue({ lastSyncTime: 0, fileStates: [] }),
		getLastSyncTime: vi.fn().mockReturnValue(0),
		clearState: vi.fn(),
		getDeltaLink: vi.fn(),
		getPendingReconcileOperations: vi.fn<() => readonly ReconcileOperation[]>().mockReturnValue([]),
		isFirstSync: vi.fn().mockReturnValue(true),
	};

	const conflictResolver = {
		setStrategy: vi.fn(),
	};

	const conflictQueue = {
		load: vi.fn(),
		prepareForSave: vi.fn().mockReturnValue(undefined),
		add: vi.fn().mockResolvedValue(undefined),
		count: 0,
	};

	const eventManager = {
		startListening: vi.fn(),
		stopListening: vi.fn(),
		startPeriodicSync: vi.fn(),
		stopPeriodicSync: vi.fn(),
		triggerManualSync: vi.fn().mockResolvedValue(undefined),
		isSyncInProgress: vi.fn().mockReturnValue(false),
		getDirtyFiles: vi.fn().mockReturnValue([]),
		clearDirtyFiles: vi.fn(),
		setPullOnlyModeCheck: vi.fn(),
		setSyncOnFileChange: vi.fn(),
		setFileChangeSyncDelay: vi.fn(),
	};

	const statusBarManager = {
		setStatus: vi.fn(),
		setLastSyncTime: vi.fn(),
		setProgress: vi.fn(),
		setConflictCount: vi.fn(),
	};

	const largeDeleteModal = { open: vi.fn() };

	const deviceCodeModal = {
		close: vi.fn(),
		open: vi.fn(),
	};

	return {
		logger,
		tokenStorage,
		deviceCodeClient,
		pkceClient,
		oneDriveClient,
		syncEngine,
		syncStateManager,
		conflictResolver,
		conflictQueue,
		eventManager,
		statusBarManager,
		deviceCodeModal,
		TokenStorage: vi.fn().mockImplementation(function () {
			return tokenStorage;
		}),
		DeviceCodeFlowClient: vi.fn().mockImplementation(function () {
			return deviceCodeClient;
		}),
		OneDriveAuthProvider: vi.fn().mockImplementation(function () {
			return {};
		}),
		OneDriveClient: vi.fn().mockImplementation(function () {
			return oneDriveClient;
		}),
		FileOperations: vi.fn().mockImplementation(function () {
			return {};
		}),
		SyncEngine: vi.fn(function (..._args: ConstructorParameters<typeof SyncEngine>) {
			return syncEngine;
		}),
		SyncStateManager: vi.fn().mockImplementation(function () {
			return syncStateManager;
		}),
		ConflictResolver: vi.fn().mockImplementation(function () {
			return conflictResolver;
		}),
		ConflictQueue: vi.fn().mockImplementation(function () {
			return conflictQueue;
		}),
		EventManager: vi.fn().mockImplementation(function () {
			return eventManager;
		}),
		OneDriveSettingTab: vi.fn().mockImplementation(function () {
			return {};
		}),
		StatusBarManager: vi.fn().mockImplementation(function () {
			return statusBarManager;
		}),
		largeDeleteModal,
		LargeDeleteWarningModal: vi.fn(function (
			_app: unknown,
			_info: LargeDeleteWarningInfo,
			_decide: (decision: LargeDeleteDecision) => void
		) {
			return largeDeleteModal;
		}),
		DeviceCodeModal: vi.fn().mockImplementation(function () {
			return deviceCodeModal;
		}),
	};
});

vi.mock('../../src/utils/logger', () => ({
	logger: mocks.logger,
	LogLevel: {
		DEBUG: 0,
		INFO: 1,
		WARN: 2,
		ERROR: 3,
		OFF: 4,
	},
}));

vi.mock('../../src/auth/tokenStorage', () => ({
	TokenStorage: mocks.TokenStorage,
}));

vi.mock('../../src/auth/deviceCodeFlow', () => ({
	DeviceCodeFlowClient: mocks.DeviceCodeFlowClient,
}));

vi.mock('../../src/auth/pkceFlow', () => ({
	PkceAuthClient: vi.fn().mockImplementation(function () {
		return mocks.pkceClient;
	}),
}));

vi.mock('../../src/auth/authProvider', () => ({
	OneDriveAuthProvider: mocks.OneDriveAuthProvider,
}));

vi.mock('../../src/api/oneDriveClient', () => ({
	OneDriveClient: mocks.OneDriveClient,
}));

vi.mock('../../src/api/fileOperations', () => ({
	FileOperations: mocks.FileOperations,
}));

vi.mock('../../src/sync/syncEngine', () => ({
	SyncEngine: mocks.SyncEngine,
}));

vi.mock('../../src/sync/syncState', () => ({
	SyncStateManager: mocks.SyncStateManager,
}));

vi.mock('../../src/sync/conflictResolver', () => ({
	ConflictResolver: mocks.ConflictResolver,
}));

vi.mock('../../src/sync/eventManager', () => ({
	EventManager: mocks.EventManager,
}));

vi.mock('../../src/sync/conflictQueue', () => ({
	ConflictQueue: mocks.ConflictQueue,
}));

vi.mock('../../src/ui/settings', () => ({
	OneDriveSettingTab: mocks.OneDriveSettingTab,
}));

vi.mock('../../src/ui/statusBar', () => ({
	StatusBarManager: mocks.StatusBarManager,
	SyncStatus: { IDLE: 'idle', SYNCING: 'syncing', ERROR: 'error', DISCONNECTED: 'disconnected' },
}));

vi.mock('../../src/ui/browserAuthModal', () => ({
	BrowserAuthModal: mocks.DeviceCodeModal,
}));

vi.mock('../../src/ui/authModal', () => ({
	DeviceCodeModal: mocks.DeviceCodeModal,
}));

vi.mock('../../src/ui/modals', () => ({
	LargeDeleteWarningModal: mocks.LargeDeleteWarningModal,
}));

import { describe, it, expect, vi, beforeEach } from 'vitest';
import OneDriveSyncPlugin from '../../src/main';
import { DEFAULT_SETTINGS, OneDriveAccessMode, SyncDirection } from '../../src/types';

const createApp = () => ({
	vault: {
		configDir: '.obsidian',
		adapter: {
			getBasePath: vi.fn().mockReturnValue('/mock/vault'),
			exists: vi.fn().mockResolvedValue(true),
			mkdir: vi.fn().mockResolvedValue(undefined),
		},
		on: vi.fn().mockReturnValue({}),
		offref: vi.fn(),
		getAbstractFileByPath: vi.fn().mockReturnValue(null),
		create: vi.fn(),
		modify: vi.fn(),
	},
	workspace: {
		on: vi.fn(),
		// Obsidian runs the callback immediately once the layout is ready.
		onLayoutReady: vi.fn((callback: () => void) => callback()),
		getLeaf: vi.fn().mockReturnValue({ openFile: vi.fn() }),
	},
});

const createStatusBarItem = () => ({
	setText: vi.fn(),
	empty: vi.fn(),
	createEl: vi.fn().mockReturnValue({}),
});

describe('OneDriveSyncPlugin', () => {
	let plugin: OneDriveSyncPlugin;

	beforeEach(() => {
		vi.clearAllMocks();

		mocks.tokenStorage.hasTokens.mockReturnValue(false);
		mocks.oneDriveClient.isSharedDrive.mockReturnValue(false);
		mocks.oneDriveClient.getUserInfo.mockResolvedValue({
			id: '1',
			displayName: 'Test User',
			userPrincipalName: 'test@test.com',
		});
		mocks.syncEngine.performSync.mockResolvedValue(undefined);
		mocks.syncStateManager.prepareForSave.mockReturnValue({ lastSyncTime: 0, fileStates: [] });
		mocks.syncStateManager.getLastSyncTime.mockReturnValue(0);
		mocks.conflictQueue.load.mockReset();
		mocks.conflictQueue.prepareForSave.mockReturnValue(undefined);
		mocks.conflictQueue.add.mockResolvedValue(undefined);
		mocks.conflictQueue.count = 0;
		mocks.eventManager.triggerManualSync.mockResolvedValue(undefined);
		mocks.eventManager.isSyncInProgress.mockReturnValue(false);
		mocks.eventManager.getDirtyFiles.mockReturnValue([]);

		plugin = new OneDriveSyncPlugin(
			{} as any,
			{
				id: 'onedrive-sync',
				name: 'OneDrive Sync',
				version: '0.1.0',
			} as any
		);
		(plugin as any).loadData = vi.fn().mockResolvedValue({});
		(plugin as any).saveData = vi.fn().mockResolvedValue(undefined);
		(plugin as any).addRibbonIcon = vi.fn();
		(plugin as any).addCommand = vi.fn();
		(plugin as any).addStatusBarItem = vi.fn().mockReturnValue(createStatusBarItem());
		(plugin as any).addSettingTab = vi.fn();
		(plugin as any).app = createApp();
	});

	it('loadSettings loads defaults when no saved data exists', async () => {
		await plugin.loadSettings();

		expect(plugin.settings).toEqual(DEFAULT_SETTINGS);
	});

	it('loadSettings merges saved data with defaults', async () => {
		(plugin as any).loadData = vi.fn().mockResolvedValue({ syncInterval: 10 });

		await plugin.loadSettings();

		expect(plugin.settings.syncInterval).toBe(10);
		expect(plugin.settings.accessMode).toBe(DEFAULT_SETTINGS.accessMode);
		expect(plugin.settings.conflictResolution).toBe(DEFAULT_SETTINGS.conflictResolution);
	});

	it('normalizes stored exclusions and uses them for this device’s sync scope', async () => {
		vi.mocked(plugin.loadData).mockResolvedValue({
			excludedSyncFolders: [
				' PDFs/ ',
				'PDFs',
				'',
				'Attachments\\Books',
				'Attachments//Books/',
				'.',
				'./PDFs',
				'PDFs/../Notes',
				'PDFs/./Notes',
				'/absolute',
				'C:\\absolute',
				'\\\\server\\share',
				42,
			],
		});
		await plugin.loadSettings();

		expect(plugin.getDeviceSyncFilter().excludeFolders).toEqual(['PDFs', 'Attachments/Books']);
		expect(plugin.shouldSyncPath('PDFs/2026/a.pdf')).toBe(false);
		expect(plugin.shouldSyncPath('PDFs-old/a.pdf')).toBe(true);
	});

	it('defaults malformed stored exclusions to an empty list', async () => {
		vi.mocked(plugin.loadData).mockResolvedValue({ excludedSyncFolders: 'PDFs' });
		await plugin.loadSettings();
		expect(plugin.getDeviceSyncFilter().excludeFolders).toEqual([]);
	});

	it('saves normalized exclusions and returns rejected paths to the settings UI', async () => {
		await plugin.onload();
		vi.mocked(plugin.saveData).mockClear();
		const validation = await plugin.onExcludedSyncFoldersChanged([' PDFs/ ', '/absolute', 'PDFs']);

		expect(validation).toEqual({
			folders: ['PDFs'],
			rejected: [{ folder: '/absolute', reason: 'invalid' }],
		});
		expect(plugin.saveData).toHaveBeenCalledWith(
			expect.objectContaining({ excludedSyncFolders: ['PDFs'] })
		);
		await plugin.onExcludedSyncFoldersChanged(['PDFs']);
		expect(plugin.saveData).toHaveBeenCalledTimes(1);
	});

	it('loadSettings preserves a saved App Folder subpath through the confirmation migration', async () => {
		vi.mocked(plugin.loadData).mockResolvedValue({
			accessMode: OneDriveAccessMode.APP_FOLDER,
			appFolderSubpath: 'Vault',
		});

		await plugin.loadSettings();

		expect(plugin.settings.appFolderSubpathConfirmed).toBe(true);
	});

	it('loadSettings resolves a missing accountType to personal without touching stored tokens', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			connectedUser: { id: '1', displayName: 'Test User', userPrincipalName: 'test@test.com' },
		});

		await plugin.loadSettings();

		expect(plugin.settings.accountType).toBe('personal');
		expect(plugin.settings.connectedUser).toBeDefined();
		expect(mocks.tokenStorage.clearTokens).not.toHaveBeenCalled();
	});

	it('loadSettings normalizes a bogus accountType to personal', async () => {
		(plugin as any).loadData = vi.fn().mockResolvedValue({ accountType: null });

		await plugin.loadSettings();

		expect(plugin.settings.accountType).toBe('personal');
	});

	it.each(['work-school', 'tenant'] as const)(
		'loadSettings preserves App Folder mode for %s',
		async (accountType) => {
			(plugin as any).loadData = vi.fn().mockResolvedValue({
				accountType,
				accessMode: OneDriveAccessMode.APP_FOLDER,
			});

			await plugin.loadSettings();

			expect(plugin.settings.accessMode).toBe(OneDriveAccessMode.APP_FOLDER);
		}
	);

	it('loadSettings trims identity fields and drops blank ones', async () => {
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			accountType: 'tenant',
			tenantId: '  my-tenant\n',
			customClientId: '   ',
		});

		await plugin.loadSettings();

		expect(plugin.settings.tenantId).toBe('my-tenant');
		expect(plugin.settings.customClientId).toBeUndefined();
	});

	it('registers force-full-sync as a state rebuild and starts a manual sync', async () => {
		const triggerManualSync = vi.spyOn(plugin, 'triggerManualSync').mockResolvedValue(undefined);
		await plugin.onload();

		const command = vi
			.mocked(plugin.addCommand)
			.mock.calls.map(([entry]) => entry)
			.find((entry) => entry.id === 'force-full-sync');
		expect(command?.name).toBe('Force full sync (rebuild sync state)');

		await command?.callback?.();

		expect(mocks.syncStateManager.clearState).toHaveBeenCalledExactlyOnceWith();
		expect(triggerManualSync).toHaveBeenCalledExactlyOnceWith();
		expect(mocks.syncStateManager.clearState).toHaveBeenCalledBefore(triggerManualSync);
	});

	it('onload defers authenticated initialization until the workspace layout is ready', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		let layoutReady: (() => void) | undefined;
		(plugin as any).app.workspace.onLayoutReady = vi.fn((callback: () => void) => {
			layoutReady = callback;
		});

		await plugin.onload();

		expect(mocks.OneDriveClient).not.toHaveBeenCalled();
		expect((plugin as any).isInitializing).toBe(true);

		layoutReady?.();
		await vi.waitFor(() => expect((plugin as any).isInitializing).toBe(false));

		expect(mocks.OneDriveClient).toHaveBeenCalled();
	});

	it('onload fails closed when the tenant authority cannot be resolved', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			accountType: 'tenant',
			customClientId: 'a-client-id',
			tenantId: 'not a valid tenant',
		});

		await plugin.onload();

		// No auth provider built against a fallback authority
		expect(mocks.OneDriveAuthProvider).not.toHaveBeenCalled();
	});

	it.each(['reconcileFromCloud', 'reconcileToCloud'] as const)(
		'%s saves completed and partially failed reconciles, and skips persistence on cancel',
		async (reconcile) => {
			mocks.tokenStorage.hasTokens.mockReturnValue(true);
			(plugin as any).loadData.mockResolvedValue({
				accessMode: OneDriveAccessMode.FULL_ACCESS,
				remotePath: '/Vault',
			});
			await plugin.onload();
			const saveSettings = vi.spyOn(plugin, 'saveSettings');
			const before = structuredClone(plugin.settings);

			mocks.syncEngine[reconcile].mockResolvedValueOnce('cancelled');
			await plugin[reconcile]();

			expect(mocks.syncEngine[reconcile]).toHaveBeenCalledTimes(1);
			expect(saveSettings).not.toHaveBeenCalled();
			expect(plugin.settings).toEqual(before);

			mocks.syncEngine[reconcile].mockResolvedValueOnce('completed');
			await plugin[reconcile]();

			expect(saveSettings).toHaveBeenCalledTimes(1);

			const failure = new Error('Reconcile failed for 1 operation');
			mocks.syncEngine[reconcile].mockRejectedValueOnce(failure);
			mocks.syncStateManager.getPendingReconcileOperations
				.mockReturnValueOnce([])
				.mockReturnValueOnce([{ path: 'failed.md', direction: 'download' }]);
			await expect(plugin[reconcile]()).rejects.toBe(failure);
			expect(saveSettings).toHaveBeenCalledTimes(2);
		}
	);

	it('saveSettings persists sync state data (tokens stored in SecretStorage)', async () => {
		const savedState = { lastSyncTime: 123, fileStates: [['note.md', { path: 'note.md' }]] };
		mocks.syncStateManager.prepareForSave.mockReturnValue(savedState as any);

		await plugin.onload();
		await plugin.saveSettings();

		expect(mocks.syncStateManager.prepareForSave).toHaveBeenCalled();
		expect((plugin as any).saveData).toHaveBeenCalledWith(plugin.settings);
		// Tokens should NOT be in settings — they're in SecretStorage now
		expect(plugin.settings.tokens).toBeUndefined();
		expect(plugin.settings.syncState).toEqual(savedState);
	});

	it('does not rewrite settings when their serialized content is unchanged', async () => {
		await plugin.onload();
		(plugin as any).saveData.mockClear();

		await plugin.saveSettings();
		await plugin.saveSettings();

		expect((plugin as any).saveData).toHaveBeenCalledTimes(1);
	});

	it('onPluginManifestSyncChanged skips save when unchanged and saves when changed', async () => {
		await plugin.onload();
		expect(plugin.settings.syncPluginManifests).toBe(false);

		await plugin.onPluginManifestSyncChanged(false);
		expect(plugin.settings.syncPluginManifests).toBe(false);
		expect((plugin as any).saveData).not.toHaveBeenCalled();

		await plugin.onPluginManifestSyncChanged(true);

		expect(plugin.settings.syncPluginManifests).toBe(true);
		expect(mocks.syncStateManager.clearState).not.toHaveBeenCalled();
		expect((plugin as any).saveData).toHaveBeenCalledWith(plugin.settings);
	});

	describe('sync lifecycle', () => {
		const loadConnected = async (settings = {}) => {
			mocks.tokenStorage.hasTokens.mockReturnValue(true);
			vi.mocked(plugin.loadData).mockResolvedValue({
				accessMode: OneDriveAccessMode.APP_FOLDER,
				appFolderSubpath: 'OldVault',
				appFolderSubpathConfirmed: true,
				remotePath: '/OldVault',
				startupSyncDelay: 0,
				...settings,
			});
			await plugin.onload();
		};

		it.each(['sign-in', 'remote folder', 'App Folder'])(
			'stops the previous manager before replacing it after %s',
			async (change) => {
				const createManager = function () {
					return { ...mocks.eventManager };
				};
				mocks.EventManager.mockImplementationOnce(createManager).mockImplementationOnce(
					createManager
				);
				await loadConnected();
				expect(mocks.eventManager.startListening).toHaveBeenCalledTimes(1);

				if (change === 'sign-in') {
					mocks.pkceClient.authenticate.mockResolvedValueOnce({
						access_token: 'at',
						refresh_token: 'rt',
						expires_in: 3600,
					});
					await plugin.authenticate();
				} else if (change === 'remote folder') {
					await plugin.onRemoteFolderChanged({
						path: '/NewVault',
						name: 'NewVault',
						isShared: false,
					});
				} else {
					await plugin.onAppFolderSubpathChanged('NewVault');
				}

				expect(mocks.eventManager.stopListening).toHaveBeenCalledTimes(1);
				expect(mocks.EventManager).toHaveBeenCalledTimes(2);
				expect(mocks.eventManager.startListening).toHaveBeenCalledTimes(2);
				expect(mocks.eventManager.stopListening.mock.invocationCallOrder[0]).toBeLessThan(
					mocks.EventManager.mock.invocationCallOrder[1]
				);

				const [, retiredSync] = mocks.EventManager.mock.calls[0];
				const [, currentSync] = mocks.EventManager.mock.calls[1];
				await retiredSync();
				expect(mocks.syncEngine.performSync).not.toHaveBeenCalled();
				await currentSync();
				expect(mocks.syncEngine.performSync).toHaveBeenCalledOnce();
			}
		);

		it('refuses both folder changes while manual or automatic sync is running', async () => {
			await loadConnected();
			mocks.eventManager.isSyncInProgress.mockReturnValue(true);

			await plugin.onRemoteFolderChanged({ path: '/NewVault', name: 'NewVault', isShared: false });
			await plugin.onAppFolderSubpathChanged('NewVault');

			expect(plugin.settings.remotePath).toBe('/OldVault');
			expect(plugin.settings.appFolderSubpath).toBe('OldVault');
			expect(mocks.syncStateManager.clearState).not.toHaveBeenCalled();
			expect(mocks.eventManager.stopListening).not.toHaveBeenCalled();
		});

		it('blocks sync while a shared folder change awaits its remote path', async () => {
			await loadConnected({ accessMode: OneDriveAccessMode.FULL_ACCESS });
			let finish!: (path: string) => void;
			mocks.oneDriveClient.resolveSharedFolderPath.mockReturnValueOnce(
				new Promise((resolve) => {
					finish = resolve;
				})
			);

			const change = plugin.onRemoteFolderChanged({
				path: '/NewVault',
				name: 'NewVault',
				isShared: true,
				driveId: 'drive-id',
				itemId: 'item-id',
			});
			await plugin.triggerManualSync();
			await plugin.reconcileToCloud();
			expect(mocks.eventManager.triggerManualSync).not.toHaveBeenCalled();
			expect(mocks.syncEngine.reconcileToCloud).not.toHaveBeenCalled();
			expect(plugin.settings.remotePath).toBe('/OldVault');

			finish('/NewVault');
			await change;
			expect(plugin.settings.remotePath).toBe('/NewVault');
			expect(mocks.syncStateManager.clearState).toHaveBeenCalledOnce();
		});

		it('refuses a folder change during reconcile and accepts it after reconcile finishes', async () => {
			await loadConnected();
			let finish!: () => void;
			mocks.syncEngine.reconcileFromCloud.mockReturnValueOnce(
				new Promise<void>((resolve) => {
					finish = resolve;
				})
			);
			const reconcile = plugin.reconcileFromCloud();
			await plugin.onAppFolderSubpathChanged('NewVault');
			expect(mocks.syncStateManager.clearState).not.toHaveBeenCalled();

			finish();
			await reconcile;
			await plugin.onAppFolderSubpathChanged('NewVault');
			expect(mocks.syncStateManager.clearState).toHaveBeenCalledOnce();
			expect(plugin.settings.appFolderSubpath).toBe('NewVault');
		});

		it.each(['reconcileFromCloud', 'reconcileToCloud'] as const)(
			'%s persists completed state and skips writes on cancellation',
			async (reconcile) => {
				await loadConnected();
				const save = vi.spyOn(plugin, 'saveSettings');
				mocks.syncEngine[reconcile]
					.mockResolvedValueOnce('cancelled')
					.mockResolvedValueOnce('completed');

				await plugin[reconcile]();
				expect(save).not.toHaveBeenCalled();
				expect(plugin.getSyncStatusInfo().status).toBe('idle');

				await plugin[reconcile]();
				expect(save).toHaveBeenCalledOnce();
				expect(plugin.getSyncStatusInfo().status).toBe('idle');
			}
		);

		it.each([
			['reconcileFromCloud', SyncDirection.DOWNLOAD],
			['reconcileToCloud', SyncDirection.UPLOAD],
		] as const)(
			'%s saves newly queued retries before propagating a failure',
			async (reconcile, direction) => {
				await loadConnected();
				const save = vi.spyOn(plugin, 'saveSettings');
				const failure = new Error('one reconcile operation failed');
				mocks.syncStateManager.getPendingReconcileOperations
					.mockReturnValueOnce([])
					.mockReturnValueOnce([{ path: 'pending.md', direction }]);
				mocks.syncEngine[reconcile].mockRejectedValueOnce(failure);

				await expect(plugin[reconcile]()).rejects.toBe(failure);
				expect(save).toHaveBeenCalledOnce();
				expect(plugin.getSyncStatusInfo().status).toBe('error');

				await plugin.triggerManualSync();
				expect(mocks.eventManager.triggerManualSync).toHaveBeenCalledOnce();
			}
		);

		it.each(['proceed', 'cancel', 'disable'] as const)(
			'returns the large-delete decision %s to the sync engine',
			async (decision) => {
				await loadConnected();
				const disablePlugin = vi.fn();
				Object.assign(plugin.app, { plugins: { disablePlugin } });
				const schedule = vi.spyOn(window, 'setTimeout').mockReturnValue(42);
				try {
					const handler = mocks.SyncEngine.mock.calls[0][7]?.largeDeleteWarningHandler;
					const info = {
						localDeleteCount: 25,
						remoteDeleteCount: 0,
						threshold: 10,
						sampleLocalDeletes: ['note.md'],
						sampleRemoteDeletes: [],
					};
					if (!handler) throw new Error('Expected a large-delete warning handler');
					const result = handler(info);
					expect(mocks.largeDeleteModal.open).toHaveBeenCalledOnce();
					expect(mocks.LargeDeleteWarningModal).toHaveBeenCalledWith(
						plugin.app,
						info,
						expect.any(Function)
					);

					const decide = mocks.LargeDeleteWarningModal.mock.calls[0][2];
					decide(decision);
					await expect(result).resolves.toBe(decision);
					expect(disablePlugin).not.toHaveBeenCalled();
					if (decision === 'disable') {
						expect(schedule).toHaveBeenCalledExactlyOnceWith(expect.any(Function), 0);
						const [disable] = schedule.mock.calls[0];
						if (typeof disable !== 'function') throw new Error('Expected a scheduled function');
						disable();
						expect(disablePlugin).toHaveBeenCalledExactlyOnceWith(plugin.manifest.id);
					} else {
						expect(schedule).not.toHaveBeenCalled();
					}
				} finally {
					schedule.mockRestore();
				}
			}
		);

		it('clears startup sync and detaches the vault log hook on unload', async () => {
			const setTimeout = vi.spyOn(window, 'setTimeout').mockReturnValue(42);
			const clearTimeout = vi.spyOn(window, 'clearTimeout');
			try {
				await loadConnected({ startupSyncDelay: 10 });
				await vi.waitFor(() =>
					expect(setTimeout).toHaveBeenCalledWith(expect.any(Function), 10_000)
				);

				plugin.onunload();
				await plugin.saveSettings();

				expect(clearTimeout).toHaveBeenCalledWith(42);
				expect(mocks.deviceCodeClient.cancelPolling).toHaveBeenCalledOnce();
				expect(mocks.eventManager.stopListening).toHaveBeenCalledOnce();
				expect(mocks.logger.setVaultLogHook).toHaveBeenLastCalledWith(null);
			} finally {
				setTimeout.mockRestore();
				clearTimeout.mockRestore();
			}
		});

		it('does not start listeners or a startup timer when initialization finishes after unload', async () => {
			let finish!: (path: string) => void;
			mocks.oneDriveClient.resolveAppFolderPath.mockReturnValueOnce(
				new Promise<string>((resolve) => {
					finish = resolve;
				})
			);
			const setTimeout = vi.spyOn(window, 'setTimeout');
			try {
				await loadConnected({ startupSyncDelay: 10 });
				plugin.onunload();
				finish('/Apps/Obsidian');
				await Promise.resolve();
				await Promise.resolve();

				expect(mocks.eventManager.startListening).not.toHaveBeenCalled();
				expect(mocks.eventManager.startPeriodicSync).not.toHaveBeenCalled();
				expect(setTimeout).not.toHaveBeenCalledWith(expect.any(Function), 10_000);
			} finally {
				setTimeout.mockRestore();
			}
		});

		it('ignores a sign-in result that arrives after unload', async () => {
			await plugin.onload();
			let finish!: (tokens: {
				access_token: string;
				refresh_token: string;
				expires_in: number;
			}) => void;
			mocks.pkceClient.authenticate.mockReturnValueOnce(
				new Promise((resolve) => {
					finish = resolve;
				})
			);
			const authentication = plugin.authenticate();
			plugin.onunload();
			finish({ access_token: 'at', refresh_token: 'rt', expires_in: 3600 });
			await authentication;

			expect(mocks.tokenStorage.setTokens).not.toHaveBeenCalled();
			expect(mocks.EventManager).not.toHaveBeenCalled();
		});
	});

	it('onRemoteFolderChanged resets app settings and plugin sync options for a new folder', async () => {
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			syncAppSettings: true,
			syncPluginManifests: true,
			remotePath: '/OldVault',
		});
		await plugin.onload();

		await plugin.onRemoteFolderChanged({
			path: '/NewVault',
			name: 'NewVault',
			isShared: false,
		});

		expect(plugin.settings.syncAppSettings).toBe(false);
		expect(plugin.settings.syncPluginManifests).toBe(false);
		expect(mocks.syncStateManager.clearState).toHaveBeenCalled();
	});

	it('onRemoteFolderChanged persists the relative path inside a shared folder separately from the shortcut path', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		mocks.oneDriveClient.resolveSharedFolderPath.mockResolvedValue('/SharedVault');
		await plugin.onload();

		await plugin.onRemoteFolderChanged({
			path: '/Desktop/Links/SharedVault/Obsidian',
			name: 'SharedVault',
			isShared: true,
			driveId: 'drive-id',
			itemId: 'item-id',
			relativePathInShared: 'Obsidian',
		});

		expect(plugin.settings.remotePath).toBe('/Desktop/Links/SharedVault/Obsidian');
		expect(plugin.settings.remoteRootName).toBe('SharedVault');
		expect(plugin.settings.remoteRelativePathInShared).toBe('Obsidian');
		expect(plugin.settings.remoteRootPath).toBe('/SharedVault');
	});

	it('creates picker folders only when connected in App Folder mode', async () => {
		await plugin.onload();
		const createFolder = vi.fn().mockResolvedValue({});
		(plugin as any).oneDriveClient = { createFolder };
		plugin.settings.accessMode = OneDriveAccessMode.APP_FOLDER;
		plugin.settings.appFolderSubpath = 'Existing';

		await plugin.createAppFolderForPicker('Parent', 'New');
		expect(createFolder).toHaveBeenCalledExactlyOnceWith('Parent', 'New', false);
		expect(plugin.settings.appFolderSubpath).toBe('Existing');

		plugin.settings.accessMode = OneDriveAccessMode.FULL_ACCESS;
		await expect(plugin.createAppFolderForPicker('', 'New')).rejects.toThrow(
			'Not connected in App Folder mode'
		);
		(plugin as any).oneDriveClient = undefined;
		plugin.settings.accessMode = OneDriveAccessMode.APP_FOLDER;
		await expect(plugin.createAppFolderForPicker('', 'New')).rejects.toThrow(
			'Not connected in App Folder mode'
		);
		expect(createFolder).toHaveBeenCalledOnce();
	});

	it('onAppFolderSubpathChanged resets app settings and plugin sync options for a new subpath', async () => {
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			accessMode: OneDriveAccessMode.APP_FOLDER,
			syncAppSettings: true,
			syncPluginManifests: true,
			appFolderSubpath: 'OldVault',
		});
		await plugin.onload();

		await plugin.onAppFolderSubpathChanged('NewVault');

		expect(plugin.settings.syncAppSettings).toBe(false);
		expect(plugin.settings.syncPluginManifests).toBe(false);
		expect(mocks.syncStateManager.clearState).toHaveBeenCalled();
	});

	it('triggerManualSync returns early when no tokens are available', async () => {
		await plugin.onload();
		const performSyncSpy = vi.spyOn(plugin as any, 'performSync');

		await plugin.triggerManualSync();

		expect(mocks.eventManager.triggerManualSync).not.toHaveBeenCalled();
		expect(performSyncSpy).not.toHaveBeenCalled();
	});

	it('triggerManualSync blocks full-access sync until a remote path is set', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		(plugin as any).loadData = vi
			.fn()
			.mockResolvedValue({ accessMode: OneDriveAccessMode.FULL_ACCESS });
		await plugin.onload();
		const performSyncSpy = vi.spyOn(plugin as any, 'performSync');

		await plugin.triggerManualSync();

		expect(mocks.eventManager.triggerManualSync).not.toHaveBeenCalled();
		expect(performSyncSpy).not.toHaveBeenCalled();

		plugin.settings.remotePath = '/Vault';
		await plugin.triggerManualSync();

		expect(mocks.eventManager.triggerManualSync).toHaveBeenCalledTimes(1);
	});

	it('triggerManualSync blocks app-folder sync until subfolder/root selection is confirmed', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			accessMode: OneDriveAccessMode.APP_FOLDER,
			remotePath: undefined,
			appFolderSubpathConfirmed: false,
		});

		await plugin.onload();
		await plugin.triggerManualSync();

		expect(mocks.eventManager.triggerManualSync).not.toHaveBeenCalled();
	});

	it('triggerManualSync works in app-folder mode after subfolder/root selection is confirmed', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			accessMode: OneDriveAccessMode.APP_FOLDER,
			remotePath: undefined,
			appFolderSubpathConfirmed: true,
		});

		await plugin.onload();
		await plugin.triggerManualSync();

		expect(mocks.eventManager.triggerManualSync).toHaveBeenCalledTimes(1);
	});

	it('triggerManualSync returns early when sync engine is missing', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		await plugin.onload();
		const performSyncSpy = vi.spyOn(plugin as any, 'performSync');
		(plugin as any).syncEngine = undefined;

		await plugin.triggerManualSync();

		expect(mocks.eventManager.triggerManualSync).not.toHaveBeenCalled();
		expect(performSyncSpy).not.toHaveBeenCalled();
	});

	it('triggerManualSync returns early when a sync is already in progress', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		mocks.eventManager.isSyncInProgress.mockReturnValue(true);
		await plugin.onload();
		const performSyncSpy = vi.spyOn(plugin as any, 'performSync');

		await plugin.triggerManualSync();

		expect(mocks.eventManager.triggerManualSync).not.toHaveBeenCalled();
		expect(performSyncSpy).not.toHaveBeenCalled();
	});

	it('disconnect clears tokens, connection state, and shared-drive settings', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			remoteDriveId: 'drive-id',
			remoteItemId: 'item-id',
			remoteRootName: 'Shared Root',
			remoteRootPath: '/Shared Root',
			remoteRelativePathInShared: 'Vaults/MyVault',
			connectedUser: {
				id: '2',
				displayName: 'Connected User',
				userPrincipalName: 'connected@test.com',
			},
		});
		await plugin.onload();

		await plugin.disconnect();

		expect(mocks.deviceCodeClient.cancelPolling).toHaveBeenCalled();
		expect(mocks.tokenStorage.clearTokens).toHaveBeenCalled();
		expect(mocks.eventManager.stopListening).toHaveBeenCalled();
		expect(plugin.settings.connectedUser).toBeUndefined();
		expect(plugin.settings.remoteDriveId).toBeUndefined();
		expect(plugin.settings.remoteItemId).toBeUndefined();
		expect(plugin.settings.remoteRootName).toBeUndefined();
		expect(plugin.settings.remoteRootPath).toBeUndefined();
		expect(plugin.settings.remoteRelativePathInShared).toBeUndefined();
		expect((plugin as any).syncEngine).toBeUndefined();
		expect((plugin as any).eventManager).toBeUndefined();
	});

	it.each([
		[OneDriveAccessMode.FULL_ACCESS, OneDriveAccessMode.APP_FOLDER],
		[OneDriveAccessMode.APP_FOLDER, OneDriveAccessMode.FULL_ACCESS],
	])(
		'clears and saves sync state when switching from %s to %s while disconnected',
		async (from, to) => {
			const { SyncStateManager } = await vi.importActual<typeof import('../../src/sync/syncState')>(
				'../../src/sync/syncState'
			);
			await plugin.onload();
			const state = new SyncStateManager();
			state.loadState({
				lastSyncTime: 1,
				deltaLink: 'https://old-scope.example/delta',
				fileStates: [],
				folderStates: [],
			});
			state.setFileState('Note.md', {
				path: 'Note.md',
				localMtime: 1,
				size: 1,
				remoteHash: 'old-hash',
				remoteModifiedTime: 1,
				oneDriveId: 'old-file',
			});
			state.setFolderState('old-folder', 'Folder');
			(plugin as any).syncStateManager = state;
			const targets = {
				remotePath: '/Vault',
				appFolderSubpath: 'Notes',
				appFolderSubpathConfirmed: true,
			};
			const toggles = {
				syncAppSettings: false,
				syncPluginManifests: false,
				syncPluginData: false,
				syncCssSnippets: false,
				syncBookmarks: false,
			};
			Object.assign(plugin.settings, targets, {
				accessMode: from,
				syncAppSettings: true,
				syncPluginManifests: true,
				syncPluginData: true,
				syncCssSnippets: true,
				syncBookmarks: true,
			});

			await plugin.onAccessModeChanged(to);

			expect(plugin.saveData).toHaveBeenCalledWith(
				expect.objectContaining({
					accessMode: to,
					...targets,
					...toggles,
					syncState: expect.objectContaining({ lastSyncTime: 0, fileStates: [] }),
				})
			);
			expect(plugin.settings.syncState?.deltaLink).toBeUndefined();
			expect(plugin.settings.syncState?.folderStates ?? []).toEqual([]);
		}
	);

	it('retires the old connection on a mode switch and uses only the selected mode target', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		vi.mocked(plugin.loadData).mockResolvedValue({
			accessMode: OneDriveAccessMode.FULL_ACCESS,
			remotePath: '/SharedVault',
			remoteDriveId: 'shared-drive',
			remoteItemId: 'shared-item',
			remoteRootName: 'SharedVault',
			appFolderSubpathConfirmed: true,
		});
		await plugin.onload();
		expect(mocks.oneDriveClient.setRemoteDrive).toHaveBeenCalled();
		mocks.oneDriveClient.setRemoteDrive.mockClear();

		await plugin.onAccessModeChanged(OneDriveAccessMode.APP_FOLDER);

		expect(mocks.deviceCodeClient.cancelPolling).toHaveBeenCalled();
		expect(mocks.eventManager.stopListening).toHaveBeenCalled();
		expect(mocks.tokenStorage.clearTokens).toHaveBeenCalled();
		expect((plugin as any).syncEngine).toBeUndefined();
		expect((plugin as any).oneDriveClient).toBeUndefined();
		expect(plugin.settings.remoteDriveId).toBe('shared-drive');

		mocks.pkceClient.authenticate.mockResolvedValue({
			access_token: 'new-access-token',
			refresh_token: 'new-refresh-token',
			expires_in: 3600,
		});
		await plugin.authenticate();

		expect(mocks.OneDriveClient).toHaveBeenLastCalledWith(
			expect.anything(),
			OneDriveAccessMode.APP_FOLDER
		);
		expect(mocks.oneDriveClient.setRemoteDrive).not.toHaveBeenCalled();
	});

	it('keeps the previous location while sync is active or pending conflicts need resolution', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		await plugin.onload();
		const mode = plugin.settings.accessMode;
		const newMode =
			mode === OneDriveAccessMode.APP_FOLDER
				? OneDriveAccessMode.FULL_ACCESS
				: OneDriveAccessMode.APP_FOLDER;

		mocks.eventManager.isSyncInProgress.mockReturnValue(true);
		await plugin.onAccessModeChanged(newMode);
		mocks.eventManager.isSyncInProgress.mockReturnValue(false);
		mocks.conflictQueue.count = 1;
		await plugin.onAccessModeChanged(newMode);

		expect(plugin.settings.accessMode).toBe(mode);
		expect(mocks.syncStateManager.clearState).not.toHaveBeenCalled();
		expect(mocks.tokenStorage.clearTokens).not.toHaveBeenCalled();
	});

	it('keeps sync state when the access mode stays the same', async () => {
		await plugin.onload();

		await plugin.onAccessModeChanged(plugin.settings.accessMode);

		expect(mocks.syncStateManager.clearState).not.toHaveBeenCalled();
		expect(mocks.tokenStorage.clearTokens).not.toHaveBeenCalled();
	});

	it('invalidateCredentialsForIdentityChange clears tokens and connection state when identity changes', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			connectedUser: {
				id: '1',
				displayName: 'Test User',
				userPrincipalName: 'test@test.com',
			},
		});
		await plugin.onload();

		await plugin.invalidateCredentialsForIdentityChange();

		expect(mocks.deviceCodeClient.cancelPolling).toHaveBeenCalled();
		expect(mocks.tokenStorage.clearTokens).toHaveBeenCalled();
		expect(mocks.eventManager.stopListening).toHaveBeenCalled();
		expect(plugin.settings.connectedUser).toBeUndefined();
		expect((plugin as any).authProvider).toBeUndefined();
		expect((plugin as any).oneDriveClient).toBeUndefined();
		expect((plugin as any).syncEngine).toBeUndefined();
		expect((plugin as any).eventManager).toBeUndefined();
	});

	it('invalidateCredentialsForIdentityChange clears the previous drive pointers and sync state', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			remoteDriveId: 'old-drive',
			remoteItemId: 'old-item',
			remoteRootName: 'Old Root',
			remoteRootPath: '/Old Root',
			remoteRelativePathInShared: 'Vaults/MyVault',
			connectedUser: { id: '1', displayName: 'Test User', userPrincipalName: 'test@test.com' },
		});
		await plugin.onload();

		await plugin.invalidateCredentialsForIdentityChange();

		expect(plugin.settings.remoteDriveId).toBeUndefined();
		expect(plugin.settings.remoteItemId).toBeUndefined();
		expect(plugin.settings.remoteRootName).toBeUndefined();
		expect(plugin.settings.remoteRootPath).toBeUndefined();
		expect(plugin.settings.remoteRelativePathInShared).toBeUndefined();
		expect(mocks.syncStateManager.clearState).toHaveBeenCalled();
	});

	it('invalidateCredentialsForIdentityChange is a no-op when nothing is connected', async () => {
		await plugin.onload();

		await plugin.invalidateCredentialsForIdentityChange();

		expect(mocks.tokenStorage.clearTokens).not.toHaveBeenCalled();
	});

	it('shares one browser authentication modal until authentication settles and permits retry', async () => {
		await plugin.onload();
		let rejectFlow!: (error: Error) => void;
		mocks.pkceClient.authenticate.mockImplementationOnce((showCode) => {
			showCode('https://example.com');
			return new Promise((_, reject) => {
				rejectFlow = reject;
			});
		});

		const first = plugin.authenticate();
		const second = plugin.authenticate();
		expect(mocks.pkceClient.authenticate).toHaveBeenCalledOnce();
		expect(mocks.deviceCodeModal.open).toHaveBeenCalledOnce();

		rejectFlow(new Error('expired'));
		await Promise.all([
			expect(first).rejects.toThrow('expired'),
			expect(second).rejects.toThrow('expired'),
		]);
		expect(mocks.deviceCodeModal.close).toHaveBeenCalledOnce();

		mocks.pkceClient.authenticate.mockRejectedValueOnce(new Error('retry'));
		await expect(plugin.authenticate()).rejects.toThrow('retry');
		expect(mocks.pkceClient.authenticate).toHaveBeenCalledTimes(2);
	});

	it('authenticate uses the default client ID and app folder scope for work accounts', async () => {
		(plugin as any).loadData = vi.fn().mockResolvedValue({ accountType: 'work-school' });
		await plugin.onload();
		mocks.DeviceCodeFlowClient.mockClear();
		mocks.pkceClient.authenticate.mockRejectedValueOnce(new Error('test stop'));

		await expect(plugin.authenticate()).rejects.toThrow('test stop');
		expect(mocks.DeviceCodeFlowClient).toHaveBeenCalledWith(
			expect.objectContaining({
				DEVICE_CODE: 'https://login.microsoftonline.com/organizations/oauth2/v2.0/devicecode',
			}),
			['User.Read', 'Files.ReadWrite.AppFolder', 'offline_access'],
			'49ec1ec3-7237-4b7b-89e0-aeb6565fc70b'
		);
		expect(mocks.deviceCodeClient.authenticate).not.toHaveBeenCalled();
	});

	it('uses device-code authentication only when the fallback is enabled', async () => {
		(plugin as any).loadData = vi.fn().mockResolvedValue({ useDeviceCodeFallback: true });
		await plugin.onload();
		mocks.deviceCodeClient.authenticate.mockRejectedValueOnce(new Error('test stop'));

		await expect(plugin.authenticate()).rejects.toThrow('test stop');
		expect(mocks.deviceCodeClient.authenticate).toHaveBeenCalledOnce();
		expect(mocks.pkceClient.authenticate).not.toHaveBeenCalled();
	});

	it('authenticate refuses to start for a tenant account with no tenant ID', async () => {
		(plugin as any).loadData = vi
			.fn()
			.mockResolvedValue({ accountType: 'tenant', customClientId: 'a-client-id' });
		await plugin.onload();

		await expect(plugin.authenticate()).rejects.toThrow(/tenant id/i);
		expect(mocks.pkceClient.authenticate).not.toHaveBeenCalled();
	});

	it('authenticate proceeds for a tenant account once client ID and tenant ID are configured', async () => {
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			accountType: 'tenant',
			customClientId: 'a-client-id',
			tenantId: 'my-tenant',
		});
		await plugin.onload();
		mocks.pkceClient.authenticate.mockResolvedValue({
			access_token: 'at',
			refresh_token: 'rt',
			expires_in: 3600,
			token_type: 'Bearer',
			scope: 'x',
		});

		await plugin.authenticate();

		expect(mocks.pkceClient.authenticate).toHaveBeenCalled();
	});

	describe('when GET /me fails after sign-in (#208)', () => {
		const graph502 = () =>
			Object.assign(new Error('Failed to get user info: '), {
				statusCode: 502,
				code: 'UnknownError',
			});

		const signIn = async () => {
			(plugin as any).loadData = vi.fn().mockResolvedValue({
				accessMode: OneDriveAccessMode.APP_FOLDER,
			});
			await plugin.onload();
			mocks.pkceClient.authenticate.mockResolvedValue({
				access_token: 'at',
				refresh_token: 'rt',
				expires_in: 3600,
				token_type: 'Bearer',
				scope: 'x',
			});
			// Tokens are stored by authenticate(); from then on the plugin has them.
			mocks.tokenStorage.setTokens.mockImplementationOnce(() => {
				mocks.tokenStorage.hasTokens.mockReturnValue(true);
			});
			await plugin.authenticate();
		};

		it('still reports the account as connected so the sync folder can be chosen', async () => {
			mocks.oneDriveClient.getUserInfo.mockRejectedValue(graph502());

			await signIn();
			await plugin.loadConnectedUser();

			expect(plugin.settings.connectedUser).toBeUndefined();
			expect(plugin.isConnected()).toBe(true);
			expect(mocks.SyncEngine).toHaveBeenCalled();
		});

		it('lets app-folder sync run once the folder is confirmed, without user info', async () => {
			mocks.oneDriveClient.getUserInfo.mockRejectedValue(graph502());
			await signIn();

			await plugin.onAppFolderSubpathChanged('');
			mocks.eventManager.triggerManualSync.mockClear();
			await plugin.triggerManualSync();

			expect(plugin.settings.connectedUser).toBeUndefined();
			expect(mocks.eventManager.triggerManualSync).toHaveBeenCalled();
		});

		it('fetches user info again on a later request and caches it', async () => {
			mocks.oneDriveClient.getUserInfo.mockRejectedValue(graph502());
			await signIn();
			await plugin.loadConnectedUser();
			expect(plugin.settings.connectedUser).toBeUndefined();

			mocks.oneDriveClient.getUserInfo.mockResolvedValue({
				id: '1',
				displayName: 'Test User',
				userPrincipalName: 'test@test.com',
			});
			await expect(plugin.loadConnectedUser()).resolves.toBe(true);

			expect(plugin.settings.connectedUser?.displayName).toBe('Test User');
		});

		it('replaces a stale cached user with the newly signed-in account', async () => {
			(plugin as any).loadData = vi.fn().mockResolvedValue({
				connectedUser: { id: 'old', displayName: 'Old User', userPrincipalName: 'old@test.com' },
			});
			await plugin.onload();
			mocks.pkceClient.authenticate.mockResolvedValue({
				access_token: 'at',
				refresh_token: 'rt',
				expires_in: 3600,
				token_type: 'Bearer',
				scope: 'x',
			});
			mocks.tokenStorage.setTokens.mockImplementationOnce(() => {
				mocks.tokenStorage.hasTokens.mockReturnValue(true);
			});

			await plugin.authenticate();
			await plugin.loadConnectedUser();

			expect(plugin.settings.connectedUser?.displayName).toBe('Test User');
		});

		it('shares one in-flight GET /me between concurrent callers', async () => {
			mocks.tokenStorage.hasTokens.mockReturnValue(true);
			let resolveUser!: (user: unknown) => void;
			mocks.oneDriveClient.getUserInfo.mockReturnValue(
				new Promise((resolve) => {
					resolveUser = resolve;
				})
			);
			await plugin.onload();
			mocks.oneDriveClient.getUserInfo.mockClear();

			const first = plugin.loadConnectedUser();
			const second = plugin.loadConnectedUser();
			resolveUser({ id: '1', displayName: 'Test User', userPrincipalName: 'test@test.com' });

			await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
			// onload's own background request is the one both callers joined.
			expect(mocks.oneDriveClient.getUserInfo).not.toHaveBeenCalled();
		});
	});

	it('isConnected is false without tokens or a cached user', async () => {
		await plugin.onload();

		expect(plugin.isConnected()).toBe(false);
	});

	it('isConnected follows the stored tokens, not a stale cached user', async () => {
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			connectedUser: { id: '1', displayName: 'Test User', userPrincipalName: 'test@test.com' },
		});
		await plugin.onload();

		expect(plugin.isConnected()).toBe(false);
	});

	it('onload keeps the legacy App Folder root confirmed for users with tokens and a cached profile', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		vi.mocked(plugin.loadData).mockResolvedValue({
			accessMode: OneDriveAccessMode.APP_FOLDER,
			connectedUser: { id: '1', displayName: 'Test User', userPrincipalName: 'test@test.com' },
		});

		await plugin.onload();

		expect(plugin.settings.appFolderSubpathConfirmed).toBe(true);
	});

	it('onload confirms the App Folder target for upgraded users who have tokens but no cached user', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		mocks.oneDriveClient.getUserInfo.mockRejectedValue(new Error('502'));
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			accessMode: OneDriveAccessMode.APP_FOLDER,
		});

		await plugin.onload();

		expect(plugin.settings.appFolderSubpathConfirmed).toBe(true);
	});

	it('onload leaves the App Folder target unconfirmed for upgraded users with no tokens', async () => {
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			accessMode: OneDriveAccessMode.APP_FOLDER,
		});

		await plugin.onload();

		expect(plugin.settings.appFolderSubpathConfirmed).toBe(false);
	});

	it('keeps the legacy App Folder target unconfirmed after sign-in when only a cached profile existed', async () => {
		vi.mocked(plugin.loadData).mockResolvedValue({
			accessMode: OneDriveAccessMode.APP_FOLDER,
			connectedUser: { id: 'old', displayName: 'Old User', userPrincipalName: 'old@test.com' },
		});
		await plugin.onload();

		mocks.pkceClient.authenticate.mockResolvedValue({
			access_token: 'at',
			refresh_token: 'rt',
			expires_in: 3600,
		});
		await plugin.authenticate();

		expect(plugin.settings.appFolderSubpathConfirmed).toBe(false);
		expect(mocks.eventManager.startListening).not.toHaveBeenCalled();
	});

	it('onload keeps an explicit unconfirmed App Folder target even with tokens', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			accessMode: OneDriveAccessMode.APP_FOLDER,
			appFolderSubpathConfirmed: false,
		});

		await plugin.onload();

		expect(plugin.settings.appFolderSubpathConfirmed).toBe(false);
	});

	it('onload prefers the persisted relative path for shared folders', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			accessMode: OneDriveAccessMode.FULL_ACCESS,
			remoteDriveId: 'drive-id',
			remoteItemId: 'item-id',
			remoteRootName: 'SharedVault',
			remotePath: '/Desktop/Links/SharedVault/Obsidian',
			remoteRelativePathInShared: 'Obsidian',
		});

		await plugin.onload();

		expect(mocks.oneDriveClient.setRemoteDrive).toHaveBeenCalledWith(
			'drive-id',
			'item-id',
			'SharedVault',
			'Obsidian'
		);
	});

	it('onload derives the shared relative path from the selected shortcut path for legacy settings', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			accessMode: OneDriveAccessMode.FULL_ACCESS,
			remoteDriveId: 'drive-id',
			remoteItemId: 'item-id',
			remoteRootName: 'SharedVault',
			remotePath: '/Desktop/Links/SharedVault/Obsidian',
		});

		await plugin.onload();

		expect(mocks.oneDriveClient.setRemoteDrive).toHaveBeenCalledWith(
			'drive-id',
			'item-id',
			'SharedVault',
			'Obsidian'
		);
	});

	it('getRelativePathInShared returns an empty path for a moved shared-root shortcut', () => {
		plugin.settings = { ...DEFAULT_SETTINGS };
		plugin.settings.remotePath = '/Desktop/Links/SharedVault';
		plugin.settings.remoteRootName = 'SharedVault';

		expect((plugin as any).getRelativePathInShared()).toBe('');
	});

	it('getSyncStatusInfo reports disconnected and unsynced state by default', async () => {
		await plugin.onload();

		expect(plugin.getSyncStatusInfo()).toEqual({
			status: 'disconnected',
			lastSyncTime: undefined,
			progressMessage: undefined,
			conflictCount: 0,
		});
	});

	it('getSyncStatusInfo reports idle status and last sync time when connected', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		mocks.syncStateManager.getLastSyncTime.mockReturnValue(123456);
		await plugin.onload();

		expect(plugin.getSyncStatusInfo()).toEqual({
			status: 'idle',
			lastSyncTime: 123456,
			progressMessage: undefined,
			conflictCount: 0,
		});
	});

	it('getSyncStatusInfo reports in-progress sync details', async () => {
		await plugin.onload();
		(plugin as any).setSyncStatus('syncing');
		(plugin as any).setSyncProgress('3/10 files');

		expect(plugin.getSyncStatusInfo()).toEqual({
			status: 'syncing',
			lastSyncTime: undefined,
			progressMessage: '3/10 files',
			conflictCount: 0,
		});
	});

	it('clears progress message when sync status leaves syncing', async () => {
		await plugin.onload();
		(plugin as any).setSyncStatus('syncing');
		(plugin as any).setSyncProgress('2/5 files');
		(plugin as any).setSyncStatus('idle');

		expect(plugin.getSyncStatusInfo().progressMessage).toBeUndefined();
	});

	it('SyncEngine receives remoteRootOnDrive that includes appFolderSubpath', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		mocks.oneDriveClient.resolveAppFolderPath.mockResolvedValue('/Apps/ObsidianOneDrive');
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			accessMode: OneDriveAccessMode.APP_FOLDER,
			appFolderSubpath: 'Test1',
			appFolderSubpathConfirmed: true,
		});

		await plugin.onload();
		await plugin.triggerManualSync();

		// SyncEngine constructor: arg 7 is the options object containing remoteRoot and remoteRootOnDrive
		const syncEngineCall = mocks.SyncEngine.mock.calls[0];
		const options = syncEngineCall[7];
		expect(options.remoteRoot).toBe('Test1'); // remoteRoot (the subpath)
		expect(options.remoteRootOnDrive).toBe('/Apps/ObsidianOneDrive/Test1'); // remoteRootOnDrive (app folder + subpath)
	});

	it('SyncEngine receives correct remoteRootOnDrive for app folder without subpath', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		mocks.oneDriveClient.resolveAppFolderPath.mockResolvedValue('/Apps/ObsidianOneDrive');
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			accessMode: OneDriveAccessMode.APP_FOLDER,
			appFolderSubpath: undefined,
			appFolderSubpathConfirmed: true,
		});

		await plugin.onload();
		await plugin.triggerManualSync();

		const syncEngineCall = mocks.SyncEngine.mock.calls[0];
		const options = syncEngineCall[7];
		expect(options.remoteRoot).toBe(''); // remoteRoot (empty = app folder root)
		expect(options.remoteRootOnDrive).toBe('/Apps/ObsidianOneDrive'); // remoteRootOnDrive (just app folder)
	});

	it('SyncEngine receives correct paths for full access mode', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			accessMode: OneDriveAccessMode.FULL_ACCESS,
			remotePath: '/Documents/MyVault',
		});

		await plugin.onload();
		await plugin.triggerManualSync();

		const syncEngineCall = mocks.SyncEngine.mock.calls[0];
		const options = syncEngineCall[7];
		expect(options.remoteRoot).toBe('/Documents/MyVault'); // remoteRoot
		expect(options.remoteRootOnDrive).toBeUndefined(); // remoteRootOnDrive (undefined for full access)
	});

	it('applies syncOnFileChange setting from stored data during initialization', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			accessMode: OneDriveAccessMode.APP_FOLDER,
			appFolderSubpathConfirmed: true,
			syncOnFileChange: false,
		});

		await plugin.onload();

		// syncOnFileChange must be passed to the EventManager constructor so the
		// setting is baked in before startListening() is ever called — not applied
		// as a post-construction setter that is easy to forget.
		// The 5th constructor argument (index 4) is syncOnFileChange.
		expect(mocks.EventManager).toHaveBeenCalledWith(
			expect.anything(), // app
			expect.any(Function), // onSyncTriggered
			expect.anything(), // stateManager
			expect.any(Function), // shouldSyncPath
			false, // syncOnFileChange — persisted value
			3000 // fileChangeSyncDelayMs — default
		);
	});

	it('applies syncOnFileChange=true when the setting is enabled', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			accessMode: OneDriveAccessMode.APP_FOLDER,
			appFolderSubpathConfirmed: true,
			syncOnFileChange: true,
		});

		await plugin.onload();

		expect(mocks.EventManager).toHaveBeenCalledWith(
			expect.anything(),
			expect.any(Function),
			expect.anything(),
			expect.any(Function),
			true,
			3000
		);
	});

	it('passes the persisted fileChangeSyncDelay to the EventManager in milliseconds', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			accessMode: OneDriveAccessMode.APP_FOLDER,
			appFolderSubpathConfirmed: true,
			fileChangeSyncDelay: 30,
		});

		await plugin.onload();

		expect(mocks.EventManager).toHaveBeenCalledWith(
			expect.anything(),
			expect.any(Function),
			expect.anything(),
			expect.any(Function),
			true,
			30000
		);
	});

	it('applies both file-change scheduling settings to the running EventManager on save', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			accessMode: OneDriveAccessMode.APP_FOLDER,
			appFolderSubpathConfirmed: true,
		});

		await plugin.onload();
		await vi.waitFor(() => expect((plugin as any).isInitializing).toBe(false));
		plugin.settings.syncOnFileChange = false;
		plugin.settings.fileChangeSyncDelay = 10;
		await plugin.saveSettings();

		expect(mocks.eventManager.setSyncOnFileChange).toHaveBeenLastCalledWith(false);
		expect(mocks.eventManager.setFileChangeSyncDelay).toHaveBeenLastCalledWith(10000);
	});

	it('reschedules periodic sync only when its interval changes', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			accessMode: OneDriveAccessMode.APP_FOLDER,
			appFolderSubpathConfirmed: true,
		});

		await plugin.onload();
		await vi.waitFor(() => expect((plugin as any).isInitializing).toBe(false));
		expect(mocks.eventManager.startPeriodicSync).toHaveBeenCalledExactlyOnceWith(
			DEFAULT_SETTINGS.syncInterval
		);

		plugin.settings.fileChangeSyncDelay = 10;
		await plugin.saveSettings();
		expect(mocks.eventManager.startPeriodicSync).toHaveBeenCalledTimes(1);

		for (const interval of [10, 0, 15]) {
			plugin.settings.syncInterval = interval;
			await plugin.saveSettings();
		}

		expect(mocks.eventManager.startPeriodicSync.mock.calls).toEqual([
			[DEFAULT_SETTINGS.syncInterval],
			[10],
			[0],
			[15],
		]);
	});

	it('does not start periodic sync when the sync folder is unconfigured', async () => {
		mocks.tokenStorage.hasTokens.mockReturnValue(true);
		(plugin as any).loadData = vi.fn().mockResolvedValue({
			accessMode: OneDriveAccessMode.APP_FOLDER,
			appFolderSubpathConfirmed: false,
		});

		await plugin.onload();
		await vi.waitFor(() => expect((plugin as any).isInitializing).toBe(false));
		plugin.settings.syncInterval = 10;
		await plugin.saveSettings();

		expect(mocks.eventManager.startPeriodicSync).not.toHaveBeenCalled();
	});
});
