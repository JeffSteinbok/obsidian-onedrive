/**
 * Sync Engine - Core synchronization logic for OneDrive ↔ Obsidian vault
 *
 * This is the heart of the plugin, orchestrating bidirectional sync between
 * the local Obsidian vault and OneDrive cloud storage.
 *
 * ## Sync Flow Overview
 *
 * ```
 * ┌─────────────────────────────────────────────────────────────────────────┐
 * │                         performSync() Entry Point                       │
 * ├─────────────────────────────────────────────────────────────────────────┤
 * │                                                                         │
 * │  1. gatherLocalChanges()     ──→  Collect dirty files from EventManager │
 * │                                   + detect .obsidian config changes     │
 * │                                                                         │
 * │  2. fetchAndFilterRemoteChanges() ──→  OneDrive Delta API               │
 * │                                        (incremental change tracking)    │
 * │                                                                         │
 * │  3. planOperations()         ──→  Diff local vs remote, decide:         │
 * │                                   • UPLOAD (local → cloud)              │
 * │                                   • DOWNLOAD (cloud → local)            │
 * │                                   • CONFLICT (needs resolution)         │
 * │                                                                         │
 * │  4. executeSyncOperations()  ──→  Parallel upload/download with         │
 * │                                   concurrency limit                     │
 * │                                                                         │
 * │  5. Finalize                 ──→  Store delta cursors, clear dirty      │
 * │                                   queue, update sync state              │
 * │                                                                         │
 * └─────────────────────────────────────────────────────────────────────────┘
 * ```
 *
 * ## Key Concepts
 *
 * - **Delta API**: OneDrive provides incremental change tracking via delta tokens.
 *   We store the cursor after each sync to only fetch changes since last sync.
 *
 * - **Dirty Files**: Local changes are tracked by EventManager via vault events.
 *   Config files (.obsidian/) are detected by mtime/hash comparison since they
 *   don't fire standard vault events.
 *
 * - **Conflict Resolution**: When both local and remote changed, we use the
 *   configured strategy (last-write-wins, create-duplicate, or manual queue).
 *
 * - **Large Delete Protection**: If delta shows many deletes, we prompt user
 *   to confirm before applying (prevents accidental data loss).
 *
 * - **Pull-Only Mode**: Experimental mode that skips local change detection,
 *   only downloading remote changes (for read-only vaults).
 *
 * @see EventManager for local change tracking
 * @see OneDriveClient for Graph API operations
 * @see ConflictResolver for conflict handling strategies
 */

import ignore, { type Ignore } from 'ignore';
import { App, Notice, TAbstractFile, TFile, TFolder } from 'obsidian';
import { FileOperations } from '../api/fileOperations';
import { OneDriveClient } from '../api/oneDriveClient';
import { SyncStateManager } from './syncState';
import { ConflictResolver } from './conflictResolver';
import { EventManager } from './eventManager';
import {
	SyncOperation,
	SyncDirection,
	FileState,
	OneDriveItem,
	PendingRemoteItem,
	type ReconcileOperation,
	ConflictInfo,
	LocalChange,
	LocalChangeType,
	LargeDeleteWarningHandler,
	LargeDeleteDecision,
	DeltaResponse,
	SyncEngineOptions,
	SyncEngineConflictQueue,
	NotificationLevel,
	type ConfigSyncToggles,
	type SyncScope,
} from '../types';
import { logger } from '../utils/logger';
import { extractStatusCode, isDeferrableError } from '../utils/errors';
import { sha1HexUpper } from '../utils/contentHash';
import {
	normalizePath,
	toOneDrivePath,
	toVaultPath,
	getParentPath,
	stripGraphPrefix,
	isPathWithinRoot,
	isVaultRelativePath,
	shouldSyncVaultPath,
	getAllSyncableConfigPaths,
	isConflictCopyPath,
	isInAdditionalSyncFolder,
	isOutOfDeviceScope,
	getFoldersEnteringScope,
	type DeviceSyncFilter,
} from '../utils/pathUtils';
import { ProgressNotice } from '../ui/progressNotice';
import { t } from '../i18n';

/**
 * FNV-1a 32-bit hash of binary content, returned as hex string.
 * Used to detect whether config file content actually changed
 * vs Obsidian just touching the file on startup.
 */
function hashContent(data: Uint8Array): string {
	let hash = 0x811c9dc5;
	for (let i = 0; i < data.length; i++) {
		hash ^= data[i];
		hash = Math.imul(hash, 0x01000193);
	}
	return (hash >>> 0).toString(16).padStart(8, '0');
}

/** Progress callback — pass undefined to clear the status bar message. */
type ProgressFn = (message: string | undefined) => void;
type OperationFailureProgressFn = () => void;

/** Returned by gatherLocalChanges: filtered dirty files, folder changes, and the count of ignored paths. */
interface LocalChangesResult {
	localChanges: LocalChange[];
	folderChanges: LocalChange[];
	ignoredCount: number;
}

/**
 * A folder that was moved/renamed on the remote (another device or the web
 * UI) and needs its local counterpart relocated to match.
 */
interface RemoteFolderMove {
	oldPath: string;
	newPath: string;
}

/**
 * A file that was moved/renamed on the remote. Detected by the delta
 * reporting a OneDrive item id we already track under a different vault
 * path — the signature of an atomic PATCH move performed by another device
 * (the id survives the move, so no delete/create pair is emitted).
 */
interface RemoteFileMove {
	oldPath: string;
	newPath: string;
	item: OneDriveItem;
}

/**
 * Returned by expandFolderDeletes: synthetic per-file delete items derived
 * from Graph folder-delete entries, plus the folder paths that were deleted,
 * plus any folder moves/renames detected on the remote.
 */
interface ExpandedFolderDeletesResult {
	synthesizedDeletes: OneDriveItem[];
	deletedFolderPaths: string[];
	folderMoves: RemoteFolderMove[];
}

/**
 * Returned by fetchAndFilterRemoteChanges: the fully filtered set of remote
 * changes ready for planning, plus the raw delta responses (needed to store
 * delta links after sync), any deleted folder paths for later pruning, and
 * any folder moves/renames that need to be applied locally.
 */
interface RemoteChangesResult {
	remoteChanges: OneDriveItem[];
	deltaResponse: DeltaResponse;
	obsidianDeltaResponse?: DeltaResponse;
	deletedFolderPaths: string[];
	folderMoves: RemoteFolderMove[];
}

type FileStateWriter = Pick<SyncStateManager, 'setFileState' | 'removeFileState'>;

/**
 * Returned by executeSyncOperations: counts of completed operations and
 * the paths that were downloaded or ended in conflict (needed for post-sync
 * dirty-file cleanup).
 */
interface SyncExecutionResult {
	completed: number;
	downloadedPaths: string[];
	conflictedPaths: string[];
	failedPaths: string[];
	staleDeletePaths: string[];
	fullDeltaNeeded: boolean;
	repeatedUploadRejections: string[];
	staleTransferPaths: Set<string>;
	deferredPaths: string[];
	missingUploadPaths: Set<string>;
	remoteRetryPaths: Set<string>;
	uploadRetryPaths: Set<string>;
}

class UploadSourceMissingError extends Error {}

class RemoteDeleteVersionChangedError extends Error {}
class TransferVersionChangedError extends Error {
	constructor(
		message: string,
		readonly needsFullDelta = false
	) {
		super(message);
	}
}

class PreserveRemoteCopyError extends Error {
	constructor(readonly originalError: unknown) {
		super(originalError instanceof Error ? originalError.message : String(originalError));
	}
}

interface SyncOperationFailure {
	operation: SyncOperation;
	error: Error;
	deferrable: boolean;
}

const ALL_CONFIG_SYNC_TOGGLES: ConfigSyncToggles = {
	syncPluginManifests: true,
	syncAppSettings: true,
	syncCssSnippets: true,
	syncBookmarks: true,
	syncPluginData: true,
};
const CONFIG_SYNC_TOGGLES = Object.keys(ALL_CONFIG_SYNC_TOGGLES) as (keyof ConfigSyncToggles)[];

/** Copy the arrays and config settings so later edits cannot change the run. */
function copySyncScope(scope: SyncScope) {
	return {
		includeHiddenFolders: [...(scope.includeHiddenFolders ?? [])],
		excludeFolders: [...(scope.excludeFolders ?? [])],
		...(scope.config && { config: { ...scope.config } }),
	};
}

type ReconcileResult = 'completed' | 'cancelled';

interface IgnoreMatchers {
	defaults: Ignore;
	custom: Ignore;
	fingerprint: string;
}

/**
 * Main sync engine
 *
 * Device scope: every entry point that touches the remote (performSync,
 * reconcileFromCloud, reconcileToCloud) snapshots the device sync filter
 * when it starts, and that snapshot alone decides scope for the whole run.
 * A folder added or removed while a run is in progress takes effect in the
 * next run. Regular sync applies scope transitions and records the completed
 * scope. Reconcile remembers exclusions when it rebuilds tracked state.
 */
export class SyncEngine {
	// Concurrent operations limit — overridable via experimental settings.
	// Four concurrent operations is a conservative default for typical vaults.
	private readonly getMaxConcurrentOperations: () => number;
	// Use atomic PATCH moves instead of delete+upload — more efficient and avoids duplicates.
	private readonly useAtomicMoves: () => boolean;
	private isSharedDrive: boolean;
	private remoteRootOnDrive: string;
	private static readonly DEFAULT_IGNORE_PATTERNS: string[] = [
		'~$*',
		'*.tmp',
		'.~lock.*#',
		'.DS_Store',
		'Thumbs.db',
		'desktop.ini',
	];
	// A rejected create can refresh the listing once per path until the transfer succeeds.
	private readonly uploadRejections = new Map<
		string,
		{ count: number; requestedFullDelta: boolean }
	>();
	private pendingVaultFolderCreates = new Map<string, Promise<void>>();

	// Options stored as instance properties
	private readonly remoteRoot: string;
	private readonly conflictQueue?: SyncEngineConflictQueue;
	private readonly shouldSyncPath: (path: string) => boolean;
	private readonly getLargeDeleteThreshold: () => number;
	private readonly largeDeleteWarningHandler?: LargeDeleteWarningHandler;
	private readonly onProgress?: (message: string | undefined) => void;
	private readonly getNotificationLevel: () => NotificationLevel;
	private readonly pluginVersion: string;
	private readonly isPullOnlyMode: () => boolean;
	private readonly isAppFolder: boolean;
	private readonly readSyncScope: () => SyncScope;
	private readonly baseShouldSyncPath: NonNullable<SyncEngineOptions['shouldSyncPath']>;
	private scopeSnapshot?: SyncScope;

	constructor(
		private app: App,
		private fileOps: FileOperations,
		private oneDriveClient: OneDriveClient,
		private stateManager: SyncStateManager,
		private conflictResolver: ConflictResolver,
		private eventManager: EventManager,
		private configDir: string,
		options: SyncEngineOptions = {}
	) {
		// Apply options with defaults
		this.remoteRoot = options.remoteRoot ?? '';
		const getAdditionalSyncFolders = options.getAdditionalSyncFolders ?? (() => []);
		const getDeviceSyncFilter =
			options.getDeviceSyncFilter ?? (() => ({ includeHiddenFolders: getAdditionalSyncFolders() }));
		this.readSyncScope = () => ({
			...getDeviceSyncFilter(),
			config: options.getConfigSyncToggles?.(),
		});
		this.conflictQueue = options.conflictQueue;
		this.baseShouldSyncPath =
			options.shouldSyncPath ??
			((path, scope) =>
				shouldSyncVaultPath(
					path,
					scope?.config?.syncPluginManifests,
					scope?.config?.syncAppSettings,
					configDir,
					scope?.config?.syncCssSnippets,
					scope?.config?.syncBookmarks,
					scope?.config?.syncPluginData,
					scope
				));
		this.shouldSyncPath = (path) => this.baseShouldSyncPath(path, this.currentSyncScope());
		this.getLargeDeleteThreshold = options.getLargeDeleteThreshold ?? (() => 0);
		this.largeDeleteWarningHandler = options.largeDeleteWarningHandler;
		this.onProgress = options.onProgress;
		this.getNotificationLevel = options.getNotificationLevel ?? (() => 'all');
		this.pluginVersion = options.pluginVersion ?? 'unknown';
		this.getMaxConcurrentOperations = options.getMaxConcurrentOperations ?? (() => 4);
		this.useAtomicMoves = options.useAtomicMoves ?? (() => true);
		this.isPullOnlyMode = options.isPullOnlyMode ?? (() => false);
		this.isAppFolder = options.isAppFolder ?? false;

		this.isSharedDrive = oneDriveClient.isSharedDrive();
		// For shared drives, delta items have paths relative to the remote drive root,
		// so we need the folder name on that drive for path stripping
		this.remoteRootOnDrive = options.remoteRootOnDrive ?? this.remoteRoot;
	}

	private currentSyncScope(): SyncScope {
		return this.scopeSnapshot ?? this.readSyncScope();
	}

	private getAdditionalSyncFolders(): string[] {
		return [...(this.currentSyncScope().includeHiddenFolders ?? [])];
	}

	/** Bulk folder mutations must preserve excluded descendants too. */
	private folderContainsExclusion(path: string): boolean {
		const folder = normalizePath(path).replace(/\/+$/, '');
		return (
			this.currentSyncScope().excludeFolders?.some(
				(excluded) => excluded === folder || excluded.startsWith(`${folder}/`)
			) ?? false
		);
	}

	/**
	 * Apply changes to the sync scope since the last
	 * sync. Runs once at the start of every sync, so it also covers settings
	 * changed while no sync was running, or edited directly in data.json.
	 *
	 * - Leaving scope: drop the local tracking for every path the filter now
	 *   rejects, with no remote operation. A folder that is later re-listed is
	 *   then a fresh opt-in, so files deleted locally in the meantime are not
	 *   turned into remote deletes.
	 * - Entering scope: reset the delta cursor (tracked state is kept) so
	 *   this sync enumerates the remote. Files another device uploaded while
	 *   this device was out of scope then meet this device's local copies in
	 *   the conflict path (or download), instead of being blindly replaced by
	 *   an upload of the untracked local file.
	 */
	private applyDeviceScopeChanges() {
		const filter = this.currentSyncScope();
		const previous = this.stateManager.getDeviceSyncScope();
		const allConfigScope = { ...filter, config: ALL_CONFIG_SYNC_TOGGLES };

		let pruned = 0;
		for (const path of this.stateManager.getTrackedPaths()) {
			if (
				isOutOfDeviceScope(path, this.configDir, filter) ||
				(this.isOutsideConfigScope(path) && this.baseShouldSyncPath(path, allConfigScope))
			) {
				this.stateManager.removeFileState(path);
				pruned++;
			}
		}
		pruned += this.pruneOutOfScopeFolderStates(filter);
		if (pruned > 0) {
			logger.info(
				`Stopped tracking ${pruned} path(s) now outside this device's sync scope (no remote changes)`
			);
		}

		const entering = getFoldersEnteringScope(previous, filter);
		const nextExclusions = new Set(filter.excludeFolders);
		if (entering.length > 0) {
			logger.info(`Sync scope gained ${entering.join(', ')} — re-enumerating the remote this sync`);
			this.stateManager.resetDeltaLink();
			if (entering.some((folder) => this.isObsidianPath(`${folder}/_`))) {
				this.stateManager.setObsidianDeltaLink(undefined);
			}
		}
		// Older state has no recorded toggles. Refresh the enabled config stream
		// once so untracked paths are compared with cloud content before upload.
		const previousConfigScope = { ...filter, config: previous?.config ?? {} };
		const configEntering = CONFIG_SYNC_TOGGLES.some(
			(key) => filter.config?.[key] && !previousConfigScope.config[key]
		);
		if (configEntering) {
			this.stateManager.setObsidianDeltaLink(undefined);
		}
		this.rememberDisabledConfigToggles();

		return {
			reenteredFolders: (previous?.excludeFolders ?? []).filter(
				(folder) => !nextExclusions.has(folder)
			),
			configPathEntering: configEntering
				? (path: string) =>
						this.isObsidianPath(path) && !this.baseShouldSyncPath(path, previousConfigScope)
				: undefined,
		};
	}

	private isOutsideConfigScope(path: string): boolean {
		return (
			!!this.currentSyncScope().config && this.isObsidianPath(path) && !this.shouldSyncPath(path)
		);
	}

	/** Preserve disabled categories even if the run drops tracking and then aborts. */
	private rememberDisabledConfigToggles(): void {
		const { config } = this.currentSyncScope();
		const previous = this.stateManager.getDeviceSyncScope();
		if (!config || !previous?.config) return;
		const pending = { ...previous.config };
		for (const key of CONFIG_SYNC_TOGGLES) {
			if (!config[key]) pending[key] = false;
		}
		this.stateManager.setDeviceSyncScope({ ...previous, config: pending });
	}

	private pruneOutOfScopeFolderStates(filter: DeviceSyncFilter): number {
		let pruned = 0;
		for (const [, path] of this.stateManager.getAllFolderStates()) {
			if (isOutOfDeviceScope(path, this.configDir, filter, true)) {
				this.stateManager.removeFolderStateByPath(path);
				pruned++;
			}
		}
		return pruned;
	}

	/** Keep exclusions pending for regular sync after reconcile drops their state. */
	private rememberReconcileExclusions(): void {
		const filter = this.currentSyncScope();
		this.pruneOutOfScopeFolderStates(filter);
		this.rememberDisabledConfigToggles();
		if (!filter.excludeFolders?.length) return;
		const previous = copySyncScope(this.stateManager.getDeviceSyncScope() ?? {});
		previous.excludeFolders = [...new Set([...previous.excludeFolders, ...filter.excludeFolders])];
		this.stateManager.setDeviceSyncScope(previous);
	}

	/**
	 * Pin the sync scope for a reconcile run, so its remote listing and
	 * its local scan use the same settings throughout the run. Rebuilding file state also records the
	 * active exclusions so regular sync can re-enumerate them on re-entry.
	 */
	private async withReconcileScopeSnapshot<T>(run: () => Promise<T>): Promise<T> {
		this.scopeSnapshot = copySyncScope(this.readSyncScope());
		try {
			return await run();
		} finally {
			this.scopeSnapshot = undefined;
		}
	}

	private hasConfigScope(): boolean {
		return ['community-plugins.json', 'app.json', 'bookmarks.json', 'snippets'].some((path) =>
			this.shouldSyncPath(`${this.configDir}/${path}`)
		);
	}

	private isObsidianPath(path: string): boolean {
		return normalizePath(path).startsWith(`${normalizePath(this.configDir).replace(/\/+$/g, '')}/`);
	}

	/**
	 * Whether happy-path notices (progress bars, "up to date", "no files to
	 * sync") should be shown. Only surfaced at the most verbose level so
	 * frequent auto-syncs don't spam the user (see issue #95).
	 */
	private shouldNotifyInfo(): boolean {
		return this.getNotificationLevel() === 'all';
	}

	/**
	 * Whether error/conflict/safety notices should be shown. Suppressed only
	 * when notifications are turned off entirely.
	 */
	private shouldNotifyError(): boolean {
		return this.getNotificationLevel() !== 'off';
	}

	/**
	 * Perform a sync using delta API + local dirty files.
	 *
	 * Orchestrates five phases:
	 *   1. Gather local dirty files (gatherLocalChanges)
	 *   2. Fetch + filter remote delta changes (fetchAndFilterRemoteChanges)
	 *   3. Plan operations by diffing local vs remote (planOperations)
	 *   4. Execute uploads / downloads / deletes (executeSyncOperations)
	 *   5. Finalize — store delta cursors, clear dirty queue, notify user
	 */
	async performSync(): Promise<void> {
		logger.info(`OneDrive Sync v${this.pluginVersion} — starting sync`);
		const progress: ProgressFn = (msg) => {
			try {
				this.onProgress?.(msg);
			} catch {
				// progress reporting must never break sync
			}
		};

		this.conflictQueue?.setSyncInProgress(true);
		try {
			this.scopeSnapshot = copySyncScope(this.readSyncScope());
			progress(t('progress.starting'));

			// Phase 0: Apply per-device scope changes, then log inventory drift
			// (tracked state vs actual vault files)
			const { reenteredFolders, configPathEntering } = this.applyDeviceScopeChanges();
			this.logInventoryDrift();

			// Phase 1: Collect local dirty files, filtering out .syncIgnore matches
			const ignoreMatchers = await this.loadIgnoreMatchers();
			const isFirstSync = this.stateManager.isFirstSync();
			const ignoreRulesChanged =
				!isFirstSync &&
				this.stateManager.getIgnoreRulesFingerprint() !== ignoreMatchers.fingerprint;
			if (ignoreRulesChanged) {
				logger.info('.syncIgnore rules changed — re-enumerating OneDrive before syncing');
			}
			const localScan = await this.gatherLocalChanges(ignoreMatchers);

			// Phase 2: Fetch remote delta changes from OneDrive, expand folder
			// deletes into per-file deletes, and filter by sync scope
			const {
				remoteChanges,
				deltaResponse,
				obsidianDeltaResponse,
				deletedFolderPaths,
				folderMoves,
			} = await this.fetchAndFilterRemoteChanges(ignoreMatchers, progress, ignoreRulesChanged);

			const { retries, attemptedPaths } = await this.planReconcileRetries(ignoreMatchers);
			const retryPaths = new Set(retries.map(({ path }) => path));
			const localChanges = localScan.localChanges.filter(
				({ path, oldPath }) => !retryPaths.has(path) && !(oldPath && retryPaths.has(oldPath))
			);
			const folderChanges = localScan.folderChanges.filter(
				({ path, oldPath, type }) =>
					type === LocalChangeType.FOLDER_CREATE ||
					!retries.some(
						(retry) =>
							retry.path.startsWith(`${path}/`) || (oldPath && retry.path.startsWith(`${oldPath}/`))
					)
			);
			const regularRemoteChanges = remoteChanges.filter(
				(item) => !retryPaths.has(this.remotePathToVaultPath(item))
			);

			// Apply any folder moves/renames detected on the remote (e.g. a
			// folder reorganized on another device) before planning, so
			// descendant files are already relocated and won't be treated as
			// new downloads or left stranded in stale folders (issue #163).
			if (folderMoves.length > 0) {
				await this.applyRemoteFolderMoves(folderMoves);
			}

			// Apply any file moves/renames detected on the remote (a file
			// renamed on another device via an atomic PATCH move keeps its
			// OneDrive id, so the delta reports it only at its new path —
			// with no delete for the old one). Runs after folder moves so
			// descendants relocated above are already tracked at their new
			// paths and aren't mistaken for individual file moves (issue #50).
			const fileMoves = this.detectRemoteFileMoves(regularRemoteChanges, localChanges).filter(
				({ oldPath }) => !retryPaths.has(oldPath)
			);
			let plannableRemoteChanges = regularRemoteChanges;
			if (fileMoves.length > 0) {
				const consumedDeleteIds = await this.applyRemoteFileMoves(fileMoves, regularRemoteChanges);
				if (consumedDeleteIds.size > 0) {
					// These deletes were already applied to clear a move
					// destination; leaving them in would delete the file we
					// just moved into that path.
					plannableRemoteChanges = regularRemoteChanges.filter(
						(item) => !(item.deleted && item.id && consumedDeleteIds.has(item.id))
					);
				}
			}

			// Record already-waiting conflicts independently of the plan. The plan
			// can defer their delta items, but the checkpoint must retain them.
			const waitingConflictPaths = new Set<string>();
			if (this.conflictQueue) {
				for (const item of plannableRemoteChanges) {
					const path = this.remotePathToVaultPath(item);
					if (this.conflictQueue.hasConflict(path)) waitingConflictPaths.add(path);
				}
			}

			// Phase 3: Diff local vs remote to produce upload/download/conflict ops
			const {
				operations,
				comparisonFailures,
				scopeComparisonPaths,
				queuedRemotePaths,
				awaitingDeleteDelta,
			} = await this.planOperations(
				localChanges,
				plannableRemoteChanges,
				isFirstSync,
				reenteredFolders,
				configPathEntering,
				ignoreRulesChanged
			);
			operations.push(...retries);

			// On first sync the dirty queue is empty, so walk the vault and add
			// uploads for any local-only files not already covered by the delta
			if (isFirstSync) {
				await this.addFirstSyncUploads(operations, ignoreMatchers, comparisonFailures);
			}

			logger.info(`Sync plan: ${operations.length} operations`);
			for (const op of operations) {
				logger.debug(`  Op: ${op.direction} ${op.path}`);
			}

			const configFoldersToPrune = await this.planRemoteConfigFolderPruning(
				operations,
				comparisonFailures
			);
			const foldersToDelete = folderChanges
				.filter(
					(change) =>
						change.type === LocalChangeType.FOLDER_DELETE &&
						!this.folderContainsExclusion(change.path)
				)
				.map((change) => change.path);
			const remoteFolderDeletes = foldersToDelete
				.filter((path) => !foldersToDelete.some((folder) => path.startsWith(`${folder}/`)))
				.flatMap((path) => {
					const files = this.stateManager
						.getFileStatesUnderFolder(path)
						.filter(({ state }) => state.oneDriveId)
						.map((entry) => entry.path);
					return files.length ? files : [path];
				});
			const decision = await this.maybeWarnLargeDeletes(
				operations,
				remoteFolderDeletes,
				isFirstSync,
				retryPaths
			);
			if (decision === 'cancel' || decision === 'disable') {
				logger.warn(
					`Sync aborted by user (${decision}) due to large delete count. ` +
						`Delta cursors not advanced; the same plan will be re-evaluated next sync.`
				);
				if (this.shouldNotifyError()) {
					new Notice(
						decision === 'disable'
							? t('notices.sync.disabledAfterLargeDelete')
							: t('notices.sync.cancelledAfterLargeDelete')
					);
				}
				return;
			}

			const completedScope = copySyncScope(this.currentSyncScope());
			const checkpointDelta = (pendingItems: ReadonlyMap<string, PendingRemoteItem>) => {
				for (const path of waitingConflictPaths) {
					if (!pendingItems.has(path)) {
						throw new Error(`Missing pending remote change for conflict at ${path}`);
					}
				}
				this.stateManager.setDeviceSyncScope(completedScope);
				this.stateManager.setIgnoreRulesFingerprint(ignoreMatchers.fingerprint);
				this.stateManager.setPendingRemoteItems([...pendingItems.values()]);
				this.stateManager.setDeltaLink(deltaResponse.deltaLink, true);
				if (obsidianDeltaResponse) {
					this.stateManager.setObsidianDeltaLink(obsidianDeltaResponse.deltaLink);
				} else if (ignoreRulesChanged) {
					this.stateManager.setObsidianDeltaLink(undefined);
				}
				this.stateManager.setLastSyncTime(Date.now());
			};

			if (
				operations.length === 0 &&
				comparisonFailures.size === 0 &&
				queuedRemotePaths.size === 0
			) {
				if (isFirstSync && localChanges.length === 0 && remoteChanges.length === 0) {
					logger.info(
						'First sync with no local dirty files and empty remote — nothing to do. Edit or create files, then sync again.'
					);
					if (this.shouldNotifyInfo()) {
						new Notice(t('notices.sync.noFilesToSync'));
					}
				} else if (folderChanges.length === 0 && deletedFolderPaths.length === 0) {
					logger.info('Everything up to date — no operations needed');
				}
				if (folderChanges.length === 0 && deletedFolderPaths.length === 0) {
					checkpointDelta(new Map());
					this.finishReconcileRetries(attemptedPaths, []);
					this.eventManager.markInitialSyncDone();
					return;
				}
			}

			// Phase 4: Execute all planned sync operations with progress tracking
			const {
				completed,
				downloadedPaths,
				conflictedPaths,
				failedPaths,
				deferredPaths,
				missingUploadPaths,
				remoteRetryPaths,
				uploadRetryPaths,
				staleDeletePaths,
				fullDeltaNeeded,
				staleTransferPaths,
				repeatedUploadRejections,
			} = await this.executeSyncOperations(operations, progress);
			this.finishReconcileRetries(
				attemptedPaths,
				failedPaths.filter((path) => !staleTransferPaths.has(path))
			);

			// Clean up empty folders left behind by folder-delete expansion
			if (deletedFolderPaths.length > 0) {
				await this.deleteCloudDeletedFolders(deletedFolderPaths);
			}

			// Process explicit folder creates/deletes from vault events
			const failedFolderChanges = await this.processFolderChanges(folderChanges);
			const failedFolderPaths = failedFolderChanges.map((change) => change.path);

			// The warning already counted the file deletes that authorized this cleanup.
			// Prune remote config folders (.obsidian/plugins/*) left empty
			// after local-driven file deletes. Config folders don't fire
			// TFolder vault events, so processFolderChanges won't catch them.
			await this.pruneEmptyRemoteConfigFolders(configFoldersToPrune, remoteRetryPaths);

			// Phase 5: Finalize — store delta cursors so next sync starts where
			// this one left off, clear the dirty queue, re-mark conflicts
			if (downloadedPaths.length > 0) {
				this.eventManager.removeDirtyPaths(downloadedPaths);
			}

			// Store remote retries alongside the cursors, so failed transfers
			// can be retried after a restart without replaying either stream.
			const previousPending = new Map(
				this.stateManager.getPendingRemoteItems().map((item) => [item.__resolvedVaultPath, item])
			);
			const failedPathSet = new Set([
				...failedPaths,
				...staleDeletePaths,
				...awaitingDeleteDelta,
				...comparisonFailures,
			]);
			const movedRemoteChanges = new Map<string, string>();
			for (const operation of operations) {
				if (
					operation.moveWithRemoteChange &&
					operation.remoteState &&
					!failedPathSet.has(operation.path)
				) {
					movedRemoteChanges.set(operation.remoteState.path, operation.path);
				}
			}
			const downloadSnapshots = new Map(
				operations
					.filter(
						({ direction, remoteState, isConflictCopy }) =>
							direction === SyncDirection.DOWNLOAD && remoteState && !isConflictCopy
					)
					.map(({ path, expectedLocalStat }) => [path, expectedLocalStat])
			);
			const pendingItems = new Map<string, PendingRemoteItem>();
			for (const item of plannableRemoteChanges) {
				const sourcePath = this.remotePathToVaultPath(item);
				const movedTo = movedRemoteChanges.get(sourcePath);
				const path = movedTo ?? sourcePath;
				if (
					movedTo ||
					remoteRetryPaths.has(sourcePath) ||
					comparisonFailures.has(sourcePath) ||
					queuedRemotePaths.has(sourcePath)
				) {
					const previous = previousPending.get(sourcePath);
					const local = this.app.vault.getAbstractFileByPath(path);
					const localStat = previous
						? previous.localStat
						: downloadSnapshots.has(path)
							? (downloadSnapshots.get(path) ?? undefined)
							: local instanceof TFile
								? { mtime: local.stat.mtime, size: local.stat.size }
								: undefined;
					const pendingItem = {
						...item,
						__resolvedVaultPath: path,
						retryScopeComparison: scopeComparisonPaths.has(path),
						localStat,
					};
					delete pendingItem['@microsoft.graph.downloadUrl'];
					pendingItems.set(path, pendingItem);
				}
			}
			checkpointDelta(pendingItems);
			if (fullDeltaNeeded || [...staleTransferPaths].some((path) => retryPaths.has(path))) {
				this.resetTransferDelta();
			}

			if (failedPathSet.size === 0 && conflictedPaths.length === 0) {
				this.eventManager.clearDirtyFiles();
			} else {
				const conflictPathSet = new Set(conflictedPaths);
				const successfulOperationPaths = operations
					.filter(
						(operation) =>
							!failedPathSet.has(operation.path) && !conflictPathSet.has(operation.path)
					)
					.map((operation) => operation.path);
				const completedFolderPaths = folderChanges.map((change) => change.path);
				const startupCreates = isFirstSync
					? localChanges
							.filter(({ path, type }) => type === LocalChangeType.CREATE && pendingItems.has(path))
							.map(({ path }) => path)
					: [];
				const cleanPaths = Array.from(
					new Set([
						...successfulOperationPaths,
						...completedFolderPaths,
						...missingUploadPaths,
						...startupCreates,
					])
				);
				if (cleanPaths.length > 0) {
					this.eventManager.removeDirtyPaths(cleanPaths);
				}
				// Only a content upload can be retried as a local edit. Failed
				// deletes and moves keep their original queued event.
				for (const path of uploadRetryPaths) {
					if (!retryPaths.has(path)) this.eventManager.addDirtyFile(path, 'modify');
				}
				for (const path of conflictedPaths) {
					this.eventManager.addDirtyFile(path, 'modify');
				}
			}

			// The finalize step above clears every folder change from the dirty
			// queue, so requeue the deletes and renames that failed or they are
			// lost. Failed creates need no requeue: untracked local folders are
			// rediscovered on every sync.
			const retryableFolderChanges = failedFolderChanges.filter(
				(change) =>
					change.type === LocalChangeType.FOLDER_DELETE ||
					change.type === LocalChangeType.FOLDER_RENAME
			);
			if (retryableFolderChanges.length > 0) {
				this.eventManager.requeueChanges(retryableFolderChanges);
			}

			// Retain these changes until the user resolves the refreshed snapshot.
			// If fetching or writing the snapshot fails, the next delta run retries it.
			let conflictRefreshFailures = 0;
			for (const path of queuedRemotePaths) {
				const item = pendingItems.get(path);
				if (!item?.file || item.deleted) continue;
				try {
					await this.conflictQueue?.refreshIncoming(item, (id) => this.fileOps.downloadFile(id));
				} catch (error) {
					conflictRefreshFailures++;
					logger.warn(
						`Could not refresh incoming conflict for ${path}; will retry next sync`,
						error
					);
				}
			}

			logger.debug('Sync operations finished');
			this.eventManager.markInitialSyncDone();

			const syncedCount = completed - conflictedPaths.length;
			if (repeatedUploadRejections.length && this.shouldNotifyError()) {
				new Notice(
					t('notices.sync.engineFailed', {
						message: `OneDrive repeatedly rejected the upload for ${repeatedUploadRejections.join(', ')}. The local file was kept and will be retried.`,
					})
				);
			}
			const retryCount = failedPaths.length + comparisonFailures.size + conflictRefreshFailures;
			if (retryCount > 0 && this.shouldNotifyError()) {
				const lockedCount = deferredPaths.length;
				new Notice(
					t('notices.sync.completedWithDeferred', {
						syncedCount,
						fileLabel: t(syncedCount === 1 ? 'notices.sync.file' : 'notices.sync.files'),
						retryCount,
						retryLabel: t(retryCount === 1 ? 'notices.sync.file' : 'notices.sync.files'),
						lockedCount,
					})
				);
			}
			// Folder failures used to be log-only warnings, so a folder that
			// could never be created looked like a successful sync (#191).
			if (failedFolderPaths.length > 0) {
				logger.warn(
					`${failedFolderPaths.length} folder change(s) failed: ${failedFolderPaths.join(', ')}`
				);
				if (this.shouldNotifyError()) {
					new Notice(t('notices.sync.folderChangesFailed', { count: failedFolderPaths.length }));
				}
			}
			if (conflictedPaths.length > 0 && this.shouldNotifyError()) {
				new Notice(
					t('notices.sync.conflictsNeedResolution', {
						syncedCount,
						fileLabel: t(syncedCount === 1 ? 'notices.sync.file' : 'notices.sync.files'),
						conflictCount: conflictedPaths.length,
						conflictLabel: t(
							conflictedPaths.length === 1 ? 'notices.sync.conflict' : 'notices.sync.conflicts'
						),
					})
				);
			}
		} catch (error) {
			const errorMsg = error instanceof Error ? error.message : t('notices.common.unknownError');
			logger.error(`Sync failed: ${errorMsg}`, error);
			if (this.shouldNotifyError()) {
				new Notice(t('notices.sync.engineFailed', { message: errorMsg }));
			}
			throw error;
		} finally {
			this.scopeSnapshot = undefined;
			this.conflictQueue?.setSyncInProgress(false);
		}
	}

	/**
	 * Log inventory drift between tracked state and actual vault files.
	 * A large gap hints at silent delete drops — e.g. Graph delta collapse
	 * hiding deletes that happened on another device.
	 */
	private logInventoryDrift(): void {
		// Inventory snapshot — surfaces drift between what the plugin thinks
		// is synced (tracked state) and what's actually in the vault. A large
		// gap is the fingerprint of silent delete drops (e.g. Graph delta
		// collapse hiding deletes that happened on another device).
		const trackedCount = this.stateManager.getTrackedPaths().length;
		const vaultCount = this.app.vault
			.getFiles()
			.filter((file) => isVaultRelativePath(file.path)).length;
		const drift = vaultCount - trackedCount;
		logger.info(
			`Inventory: vaultFiles=${vaultCount} trackedStates=${trackedCount} drift=${drift >= 0 ? '+' : ''}${drift}`
		);
		if (Math.abs(drift) > 10 && trackedCount > 0) {
			logger.warn(
				`Inventory drift detected: vault has ${vaultCount} files but plugin tracks ${trackedCount} (${drift >= 0 ? '+' : ''}${drift}). ` +
					`If the local total is much higher, this device may hold files that were deleted on another device but the delta API never reported the deletion.`
			);
		}
	}

	/**
	 * Collect local dirty files from the event manager, filtering out any
	 * that match .syncIgnore patterns. Ignored paths are removed from the
	 * dirty queue so they don't reappear on the next sync cycle.
	 *
	 * In pull-only mode, returns empty changes (local edits are not uploaded).
	 */
	private async gatherLocalChanges(ignoreMatchers: IgnoreMatchers): Promise<LocalChangesResult> {
		const externalPaths: string[] = [];
		const allLocalChanges = this.eventManager.getDirtyFiles().filter((change) => {
			if (
				isVaultRelativePath(change.path) &&
				(change.oldPath === undefined || isVaultRelativePath(change.oldPath))
			)
				return true;
			externalPaths.push(change.path);
			return false;
		});
		if (externalPaths.length > 0) {
			this.eventManager.removeDirtyPaths(externalPaths);
		}

		// In pull-only mode, skip all local change detection — we only download
		if (this.isPullOnlyMode()) {
			logger.info('Pull-only mode: skipping local change detection');
			// Clear any dirty files that accumulated (they won't be uploaded)
			// but don't delete them — they'll be picked up if mode changes to bidirectional
			return {
				localChanges: [],
				folderChanges: [],
				ignoredCount: 0,
			};
		}

		const ignoredLocalPaths: string[] = [];
		const folderChanges: LocalChange[] = [];
		const localChanges = allLocalChanges.filter((change) => {
			// Live vault/raw events can queue paths enabled after Phase 0.
			// The next sync rediscovers them after refreshing the remote listing.
			if (
				this.scopeSnapshot &&
				(isOutOfDeviceScope(change.path, this.configDir, this.scopeSnapshot) ||
					this.isOutsideConfigScope(change.path) ||
					(change.oldPath !== undefined &&
						(isOutOfDeviceScope(change.oldPath, this.configDir, this.scopeSnapshot) ||
							this.isOutsideConfigScope(change.oldPath))))
			) {
				logger.debug(`Skipping ${change.path}: outside this run's sync scope`);
				return false;
			}
			const isFolder =
				change.type === LocalChangeType.FOLDER_CREATE ||
				change.type === LocalChangeType.FOLDER_DELETE ||
				change.type === LocalChangeType.FOLDER_RENAME;
			if (this.shouldIgnorePath(change.path, ignoreMatchers, isFolder)) {
				ignoredLocalPaths.push(change.path);
				return false;
			}
			if (isFolder) {
				folderChanges.push(change);
				return false;
			}
			return true;
		});
		if (ignoredLocalPaths.length > 0) {
			this.eventManager.removeDirtyPaths(ignoredLocalPaths);
		}

		// Config files inside .obsidian/ don't fire vault events (they
		// aren't TFile instances). Detect changes by comparing their
		// current mtime/size against tracked sync state. Pass the dirty
		// snapshot we already took so both phases see the same queue.
		// Include rename sources: the old path of a queued rename must not be
		// re-detected as a delete by the config / additional-folder scan.
		const dirtyPaths = new Set<string>();
		for (const change of allLocalChanges) {
			dirtyPaths.add(change.path);
			if (change.oldPath) dirtyPaths.add(change.oldPath);
		}
		const configChanges = await this.detectConfigFileChanges(ignoreMatchers, dirtyPaths);
		localChanges.push(...configChanges);

		// Files we hold but have never put on OneDrive (conflict copies, and
		// paths healed by the duplicate-id sanitizer) are invisible to both the
		// dirty queue and the config scan, so pick them up from tracked state.
		const unuploadedChanges = await this.discoverUnuploadedTrackedFiles(
			ignoreMatchers,
			new Set(localChanges.map((change) => change.path))
		);
		if (unuploadedChanges.length > 0) {
			localChanges.push(...unuploadedChanges);
			logger.info(`Queued ${unuploadedChanges.length} tracked file(s) that have no remote id yet`);
		}

		// Files changed while nothing was listening — by another app on the
		// device, or while Obsidian was closed — never reach the dirty queue,
		// so compare the vault against tracked state. The first sync walks the
		// vault itself (addFirstSyncUploads), so it doesn't need this.
		if (!this.stateManager.isFirstSync()) {
			const externalChanges = await this.detectExternalVaultChanges(
				ignoreMatchers,
				new Set(localChanges.map((change) => change.path))
			);
			if (externalChanges.length > 0) {
				localChanges.push(...externalChanges);
				logger.info(
					`Queued ${externalChanges.length} file(s) changed outside Obsidian's file events`
				);
			}
		}

		logger.info(
			`Local changes: ${localChanges.length} dirty files (${configChanges.length} config), ${folderChanges.length} folder operations`
		);
		for (const change of localChanges) {
			logger.debug(
				`  Local: ${change.type} ${change.path}${change.oldPath ? ` (from ${change.oldPath})` : ''}`
			);
		}
		for (const change of folderChanges) {
			logger.debug(`  Local folder: ${change.type} ${change.path}`);
		}

		const discoveredFolderCreates = this.discoverUntrackedLocalFolders(
			ignoreMatchers,
			folderChanges
		);
		if (discoveredFolderCreates.length > 0) {
			folderChanges.push(...discoveredFolderCreates);
			logger.info(
				`Local folder discovery: queued ${discoveredFolderCreates.length} existing untracked folder creates`
			);
			for (const change of discoveredFolderCreates) {
				logger.debug(`  Local folder discovered: ${change.type} ${change.path}`);
			}
		}

		return {
			localChanges,
			folderChanges,
			ignoredCount: ignoredLocalPaths.length,
		};
	}

	/**
	 * Queue uploads for tracked files that have no remote id yet.
	 *
	 * A tracked path with no `oneDriveId` is a file this device holds but has
	 * never successfully put on OneDrive. Two things produce that shape:
	 *
	 * - a CREATE_DUPLICATE conflict copy, which is written locally from the
	 *   remote bytes but deliberately not given the base item's id (#177/#178);
	 * - a vault healed by `sanitizeDuplicateRemoteIds`, which strips the id
	 *   from every path but one when several claimed the same remote item.
	 *
	 * Neither raises a vault event — the plugin wrote the file itself — so the
	 * dirty queue never sees them, and the finalize phase clears that queue in
	 * any case. Rediscovering them from tracked state each sync is what makes
	 * the upload survive to the next cycle, and makes it retry on failure.
	 */
	private async discoverUnuploadedTrackedFiles(
		ignoreMatchers: IgnoreMatchers,
		dirtyPaths: Set<string>
	): Promise<LocalChange[]> {
		const adapter = this.app.vault.adapter;
		const discovered: LocalChange[] = [];
		for (const path of this.stateManager.getTrackedPaths()) {
			if (dirtyPaths.has(path)) continue;
			if (this.stateManager.getFileState(path)?.oneDriveId) continue;
			if (!isVaultRelativePath(path)) {
				this.stateManager.removeFileState(path);
				continue;
			}
			if (!this.shouldSyncPath(path)) continue;
			if (this.shouldIgnorePath(path, ignoreMatchers)) continue;

			// `.obsidian/` files aren't TFile instances, so fall back to the
			// adapter for anything the file cache doesn't know.
			let exists = this.app.vault.getAbstractFileByPath(path) instanceof TFile;
			if (!exists) {
				try {
					exists = await adapter.exists(path);
				} catch {
					exists = false;
				}
			}

			// A tracked, id-less path whose file is gone locally is dead state,
			// not an upload: there is nothing remote to delete, so just drop it.
			if (!exists) {
				logger.debug(`Dropping tracked state for missing, never-uploaded file: ${path}`);
				this.stateManager.removeFileState(path);
				continue;
			}

			discovered.push({ path, type: LocalChangeType.CREATE });
		}
		return discovered;
	}

	/**
	 * Find vault files created or modified without a vault event reaching the
	 * dirty queue: written by another app (e.g. a task app on Android editing
	 * the vault folder directly), or changed while Obsidian was closed. Obsidian
	 * indexes such files, but its startup indexing is suppressed and mobile
	 * raises no event for another app's writes, so only the vault itself
	 * shows the change (#191).
	 *
	 * Untracked files are queued as creates. For tracked files a size change is
	 * definitive; a same-size mtime change is confirmed against the content
	 * hash, because downloads record the mtime from Obsidian's cache, which can
	 * lag the write. A tracked file with no stored hash (synced before hashes
	 * were recorded for vault files) is backfilled rather than uploaded, as
	 * `detectConfigFileChanges` does.
	 *
	 * Deliberately detects no deletes: a file missing from the vault index is
	 * too weak a signal to delete it from OneDrive and every other device.
	 */
	private async detectExternalVaultChanges(
		ignoreMatchers: IgnoreMatchers,
		queuedPaths: Set<string>
	): Promise<LocalChange[]> {
		const changes: LocalChange[] = [];
		const pendingItems = new Map(
			this.stateManager.getPendingRemoteItems().map((item) => [item.__resolvedVaultPath, item])
		);
		for (const file of this.app.vault.getFiles()) {
			const path = file.path;
			if (!isVaultRelativePath(path)) continue;
			if (queuedPaths.has(path)) continue;
			if (!this.shouldSyncPath(path)) continue;
			if (this.shouldIgnorePath(path, ignoreMatchers)) continue;
			if (this.conflictQueue?.hasConflict(path)) continue;
			if (this.eventManager.isOwnWrite(path)) continue;

			const trackedState = this.stateManager.getFileState(path);
			if (!trackedState) {
				const stat = pendingItems.get(path)?.localStat;
				if (stat && file.stat.mtime === stat.mtime && file.stat.size === stat.size) continue;
				logger.debug(`External change: untracked file ${path}`);
				changes.push({ path, type: LocalChangeType.CREATE });
				continue;
			}
			// Id-less tracked paths belong to discoverUnuploadedTrackedFiles
			if (!trackedState.oneDriveId) continue;

			if (file.stat.size !== trackedState.size) {
				logger.debug(
					`External change: size of ${path} changed (${trackedState.size} → ${file.stat.size})`
				);
				changes.push({ path, type: LocalChangeType.MODIFY });
				continue;
			}
			if (file.stat.mtime === trackedState.localMtime) continue;

			let hash: string;
			try {
				hash = hashContent(new Uint8Array(await this.app.vault.readBinary(file)));
			} catch (error) {
				logger.warn(`Could not read ${path} to check for external changes:`, error);
				continue;
			}

			if (
				trackedState.localContentHash
					? hash !== trackedState.localContentHash
					: pendingItems.has(path)
			) {
				logger.debug(`External change: content of ${path} changed`);
				changes.push({ path, type: LocalChangeType.MODIFY });
				continue;
			}

			// Unchanged, or no stored hash to compare against: record the
			// current mtime and hash so the next sync skips the read.
			this.stateManager.setFileState(path, {
				...trackedState,
				localMtime: file.stat.mtime,
				localContentHash: hash,
			});
		}
		return changes;
	}

	private discoverUntrackedLocalFolders(
		ignoreMatchers: IgnoreMatchers,
		existingFolderChanges: LocalChange[]
	): LocalChange[] {
		const pendingFolderPaths = new Set(existingFolderChanges.map((change) => change.path));
		const configDir = normalizePath(this.configDir).replace(/\/+$/, '');
		const discovered: LocalChange[] = [];
		const root = this.app.vault.getRoot();

		const traverseFolderTree = (folder: TFolder): void => {
			for (const child of folder.children) {
				if (!(child instanceof TFolder)) continue;

				const path = normalizePath(child.path);

				if (path === configDir || path.startsWith(`${configDir}/`)) {
					continue;
				}

				if (
					!pendingFolderPaths.has(path) &&
					!this.stateManager.getFolderIdByPath(path) &&
					this.shouldSyncPath(path) &&
					!this.shouldIgnorePath(path, ignoreMatchers, true)
				) {
					discovered.push({ path, type: LocalChangeType.FOLDER_CREATE });
					pendingFolderPaths.add(path);
				}

				traverseFolderTree(child);
			}
		};

		traverseFolderTree(root);

		return discovered;
	}

	/**
	 * Detect local changes to .obsidian/ config files by comparing their
	 * current mtime/size against the last-synced state. Returns synthetic
	 * LocalChange entries for any files that changed or were deleted.
	 *
	 * @param dirtyPaths Paths already queued by vault events (snapshot taken
	 *   by the caller) — checked as a Set so large config sets stay O(1) per path.
	 */
	private async detectConfigFileChanges(
		ignoreMatchers: IgnoreMatchers,
		dirtyPaths: Set<string>
	): Promise<LocalChange[]> {
		const adapter = this.app.vault.adapter;
		const changes: LocalChange[] = [];
		const pendingItems = new Map(
			this.stateManager.getPendingRemoteItems().map((item) => [item.__resolvedVaultPath, item])
		);

		// Gather all syncable config paths (fixed + installed plugins)
		const allConfigPaths = await getAllSyncableConfigPaths(
			this.configDir,
			adapter,
			(path) => this.shouldSyncPath(path),
			this.getAdditionalSyncFolders()
		);

		const checkedPaths = new Set<string>();

		for (const path of allConfigPaths) {
			checkedPaths.add(path);
			if (!this.shouldSyncPath(path)) continue;
			if (this.shouldIgnorePath(path, ignoreMatchers)) continue;
			// Skip paths already queued by vault events
			if (dirtyPaths.has(path)) continue;
			// Skip paths we just wrote during a previous download
			if (this.eventManager.isOwnWrite(path)) continue;

			const trackedState = this.stateManager.getFileState(path);

			try {
				const stat = await adapter.stat(path);
				if (stat && stat.type === 'file') {
					// File exists locally
					if (!trackedState) {
						const pending = pendingItems.get(path);
						if (!pending) {
							changes.push({ path, type: LocalChangeType.CREATE });
						} else if (
							pending.localStat?.mtime !== stat.mtime ||
							pending.localStat.size !== stat.size
						) {
							changes.push({ path, type: LocalChangeType.MODIFY });
						}
					} else if (stat.mtime !== trackedState.localMtime || stat.size !== trackedState.size) {
						// Mtime or size changed — read content and compare hash
						// to avoid false positives from Obsidian touching files on startup
						const content = await adapter.readBinary(path);
						const hash = hashContent(new Uint8Array(content));
						if (hash !== trackedState.localContentHash) {
							if (!trackedState.localContentHash && !pendingItems.has(path)) {
								// Hash was never stored (e.g. after reconcile) —
								// backfill it without treating as a change
								logger.debug(`Config file hash backfilled: ${path} (${hash})`);
								this.stateManager.setFileState(path, {
									...trackedState,
									localMtime: stat.mtime,
									size: stat.size,
									localContentHash: hash,
								});
							} else {
								logger.debug(
									`Config file content changed: ${path} (hash ${trackedState.localContentHash} → ${hash})`
								);
								changes.push({ path, type: LocalChangeType.MODIFY });
							}
						} else {
							// Content unchanged — just update tracked mtime
							logger.debug(`Config file mtime changed but content unchanged: ${path}`);
							this.stateManager.setFileState(path, {
								...trackedState,
								localMtime: stat.mtime,
								size: stat.size,
							});
						}
					}
				} else if (trackedState) {
					// File was tracked but no longer exists → local delete
					changes.push({ path, type: LocalChangeType.DELETE });
				}
			} catch (error) {
				// stat or read threw (EPERM on a Windows hidden file, #209, or
				// EBUSY while another program writes it). That says nothing
				// about whether the file exists — Obsidian's stat returns null
				// for a missing file — so never turn it into a remote delete.
				logger.warn(`Could not read ${path}; skipping it this sync`, error);
			}
		}

		// Directory listings omit deleted plugin folders and conflict copies,
		// so check their tracked paths directly.
		const configPrefix = `${this.configDir}/`;
		const pluginPrefix = `${configPrefix}plugins/`;
		for (const path of this.stateManager.getTrackedPaths()) {
			if (!path.startsWith(configPrefix)) continue;
			if (!path.startsWith(pluginPrefix) && !isConflictCopyPath(path)) continue;
			if (checkedPaths.has(path)) continue;
			if (!this.shouldSyncPath(path)) continue;
			if (this.shouldIgnorePath(path, ignoreMatchers)) continue;
			if (dirtyPaths.has(path)) continue;

			try {
				const stat = await adapter.stat(path);
				if (!stat || stat.type !== 'file') {
					logger.info(`Tracked config file no longer exists: ${path}`);
					changes.push({ path, type: LocalChangeType.DELETE });
				}
			} catch (error) {
				// A stat exception is not proof the file is gone (see R1).
				logger.warn(`Could not stat ${path}; skipping delete detection this sync`, error);
			}
		}

		// Tracked files inside additional (hidden) sync folders that no longer
		// exist locally won't appear in allConfigPaths — detect the deletes.
		const additionalFolders = this.getAdditionalSyncFolders();
		if (additionalFolders.length > 0) {
			for (const path of this.stateManager.getTrackedPaths()) {
				if (!isInAdditionalSyncFolder(path, additionalFolders)) continue;
				if (checkedPaths.has(path)) continue;
				if (dirtyPaths.has(path)) continue;
				if (!this.shouldSyncPath(path)) continue;
				if (this.shouldIgnorePath(path, ignoreMatchers)) continue;
				// Indexed vault files are handled by vault events, never here.
				if (this.app.vault.getAbstractFileByPath(path) instanceof TFile) continue;
				let stat: Awaited<ReturnType<typeof adapter.stat>>;
				try {
					stat = await adapter.stat(path);
				} catch (error) {
					// Obsidian returns null for a missing file. An exception
					// (e.g. EPERM on a Windows hidden file, #209) says nothing
					// about existence, so never turn it into a remote delete.
					logger.warn(`Could not stat ${path}; skipping delete detection this sync`, error);
					continue;
				}
				if (!stat || stat.type !== 'file') {
					changes.push({ path, type: LocalChangeType.DELETE });
				}
			}
		}

		return changes;
	}

	/**
	 * Retire a legacy app-folder delta cursor that predates the issue #97 fix.
	 *
	 * Before the fix the app-folder delta query ignored the vault subfolder and
	 * streamed the entire app folder, so a stored cursor could keep returning
	 * sibling vaults' files (which then got nested into this vault). Such cursors
	 * lack the `deltaLinkScoped` flag. When we detect one in app-folder mode with
	 * a subfolder configured, drop it so the next fetch builds a fresh, properly
	 * scoped cursor. Tracked file/folder state is left intact.
	 */
	private retireLegacyUnscopedDeltaLink(): void {
		if (!this.isAppFolder) return;
		if (!this.remoteRoot) return; // no subfolder → wide query was already correct
		if (!this.stateManager.getDeltaLink()) return;
		if (this.stateManager.isDeltaLinkScoped()) return;
		logger.warn(
			'Retiring legacy unscoped app-folder delta cursor (issue #97); ' +
				'next sync will rebuild a subfolder-scoped cursor.'
		);
		this.stateManager.resetDeltaLink();
	}

	/**
	 * Fetch remote changes via the OneDrive delta API (two streams: general
	 * files and .obsidian-scope files), expand folder deletes into per-file
	 * synthetic deletes, and filter by sync scope + .syncIgnore patterns.
	 *
	 * Returns the filtered remote changes plus the raw delta responses
	 * (needed later to store delta cursors) and deleted folder paths
	 * (needed later to prune empty local folders).
	 */
	private async fetchAndFilterRemoteChanges(
		ignoreMatchers: IgnoreMatchers,
		progress: ProgressFn,
		ignoreRulesChanged: boolean
	): Promise<RemoteChangesResult> {
		progress(t('progress.fetchingRemoteChanges'));
		this.retireLegacyUnscopedDeltaLink();
		const deltaLink = ignoreRulesChanged ? undefined : this.stateManager.getDeltaLink();
		const shouldSyncObsidianScope = this.hasConfigScope();
		const isFirstSync = this.stateManager.isFirstSync();
		logger.info(`Delta query: isFirstSync=${isFirstSync}, hasDeltaLink=${!!deltaLink}`);
		const obsidianDeltaLink = ignoreRulesChanged
			? undefined
			: this.stateManager.getObsidianDeltaLink();
		// The two delta streams are independent — fetch them in parallel
		const [deltaResponse, obsidianDeltaResponse] = await Promise.all([
			this.oneDriveClient.getDelta(deltaLink, this.remoteRoot),
			shouldSyncObsidianScope
				? this.oneDriveClient.getDelta(obsidianDeltaLink, this.remoteRoot, this.configDir)
				: Promise.resolve(undefined),
		]);

		progress(t('progress.planning'));

		for (const item of deltaResponse.items) {
			const vaultPath = this.remotePathToVaultPath(item);
			logger.debug(
				`  Raw delta item: name=${item.name} path=${vaultPath} isFolder=${!!item.folder} isFile=${!!item.file} deleted=${!!item.deleted} parentPath=${item.parentReference?.path || 'none'}`
			);
		}

		const { synthesizedDeletes, deletedFolderPaths, folderMoves } = this.expandFolderDeletes([
			...deltaResponse.items,
			...(obsidianDeltaResponse?.items || []),
		]);
		const pendingItems = this.stateManager.getPendingRemoteItems();
		const pendingById = new Map(pendingItems.map((item) => [item.id, item]));
		const resolvePendingTombstone = (item: OneDriveItem): OneDriveItem => {
			if (!item.deleted || this.remotePathToVaultPath(item)) return item;
			const pending = pendingById.get(item.id);
			return pending ? { ...item, __resolvedVaultPath: pending.__resolvedVaultPath } : item;
		};
		const mainItems = deltaResponse.items.map(resolvePendingTombstone);
		const configItems = (obsidianDeltaResponse?.items ?? []).map(resolvePendingTombstone);
		const remoteChanges = this.filterDeltaItems(
			mainItems,
			configItems,
			synthesizedDeletes,
			ignoreMatchers
		).map((item) => ({ ...item, __resolvedVaultPath: this.remotePathToVaultPath(item) }));

		const freshIds = new Set(remoteChanges.map((item) => item.id));
		const freshPaths = new Set(remoteChanges.map((item) => item.__resolvedVaultPath));
		const mainIds = new Set(mainItems.map((item) => item.id));
		const configIds = new Set(configItems.map((item) => item.id));
		for (const item of pendingItems) {
			let path = this.remotePathToVaultPath(item);
			for (const { oldPath, newPath } of folderMoves) {
				if (path.startsWith(`${oldPath}/`)) path = newPath + path.slice(oldPath.length);
			}
			if (freshIds.has(item.id) || freshPaths.has(path)) continue;
			if (deletedFolderPaths.some((folder) => path.startsWith(`${folder}/`))) continue;
			const isConfig = this.isObsidianPath(path);
			if (isConfig && !obsidianDeltaResponse) continue;
			if ((isConfig ? configIds : mainIds).has(item.id)) continue;
			const fullListing = isConfig
				? !obsidianDeltaLink || obsidianDeltaResponse?.resynced
				: !deltaLink || deltaResponse.resynced;
			// A live item absent from a fresh listing no longer belongs to this stream.
			if (fullListing && !item.deleted) continue;
			if (!this.shouldSyncPath(path) || this.shouldIgnorePath(path, ignoreMatchers)) continue;
			remoteChanges.push({ ...item, __resolvedVaultPath: path });
		}

		const obsidianRawCount = obsidianDeltaResponse?.items.length || 0;
		const mainDeletes = deltaResponse.items.filter((i) => i.deleted).length;
		const mainFolders = deltaResponse.items.filter((i) => !!i.folder).length;
		const obsidianDeletes = obsidianDeltaResponse?.items.filter((i) => i.deleted).length || 0;
		const remoteDeletes = remoteChanges.filter((i) => i.deleted).length;
		logger.info(
			`Delta returned ${deltaResponse.items.length + obsidianRawCount} raw items ` +
				`(main: total=${deltaResponse.items.length} deletes=${mainDeletes} folders=${mainFolders}; ` +
				`obsidian: total=${obsidianRawCount} deletes=${obsidianDeletes}); ` +
				`${synthesizedDeletes.length} synthesized from folder deletes; ` +
				`${remoteChanges.length} kept after filter (${remoteDeletes} deletes)`
		);
		for (const item of remoteChanges) {
			const vaultPath = this.remotePathToVaultPath(item);
			logger.debug(`  Remote: ${item.deleted ? 'DELETE' : 'CHANGED'} ${vaultPath} (id=${item.id})`);
		}

		return {
			remoteChanges,
			deltaResponse,
			obsidianDeltaResponse,
			deletedFolderPaths,
			folderMoves,
		};
	}

	/**
	 * Expand folder-delete delta entries into per-file synthetic deletes.
	 *
	 * Microsoft Graph sends folder deletes the same way it sends file
	 * deletes — only an id, no name or parent — so without this pass we
	 * have no way to know which descendants are gone. Tracked folder state
	 * lets us reverse-resolve the id back to a path and enumerate children.
	 */
	private expandFolderDeletes(allDeltaItems: OneDriveItem[]): ExpandedFolderDeletesResult {
		const synthesizedDeletes: OneDriveItem[] = [];
		const deletedFolderPaths: string[] = [];
		const folderMoves: RemoteFolderMove[] = [];

		for (const item of allDeltaItems) {
			if (!item.folder) continue;
			if (item.deleted) {
				const folderPath = item.id ? this.stateManager.getFolderPathById(item.id) : undefined;
				if (!folderPath) {
					logger.warn(
						`Folder delete delta entry could not be resolved to a tracked path (id=${item.id}). ` +
							`Any descendants we knew about will remain until the next reconcile.`
					);
					continue;
				}
				const descendants = this.stateManager.getFileStatesUnderFolder(folderPath);
				logger.info(
					`Folder delete: ${folderPath} (id=${item.id}) → expanding into ${descendants.length} file deletes`
				);
				deletedFolderPaths.push(folderPath);
				for (const { path, state } of descendants) {
					synthesizedDeletes.push({
						id: state.oneDriveId || `synthesized:${path}`,
						name: '',
						deleted: { state: 'deleted' },
						file: { mimeType: '' },
						parentReference: { id: '', path: '' },
						lastModifiedDateTime: '',
						createdDateTime: '',
						__resolvedVaultPath: path,
					});
				}
				this.stateManager.removeFolderState(item.id);
			} else {
				const folderPath = this.remotePathToVaultPath(item);
				if (
					item.id &&
					folderPath &&
					!isOutOfDeviceScope(folderPath, this.configDir, this.currentSyncScope(), true)
				) {
					const previousPath = this.stateManager.getFolderPathById(item.id);
					if (previousPath && previousPath !== folderPath) {
						logger.info(`Folder move detected: ${previousPath} → ${folderPath} (id=${item.id})`);
						folderMoves.push({ oldPath: previousPath, newPath: folderPath });
					}
					this.stateManager.setFolderState(item.id, folderPath);
				}
			}
		}

		return { synthesizedDeletes, deletedFolderPaths, folderMoves };
	}

	/**
	 * Filter raw delta items into the final set of remote changes.
	 *
	 * Splits general files and .obsidian-scope files by their independent
	 * delta streams, applying both the built-in shouldSyncPath check and
	 * user-defined .syncIgnore patterns. Explicit folder items are handled
	 * separately, including the synthetic file deletes they may produce.
	 */
	private filterDeltaItems(
		items: OneDriveItem[],
		obsidianItems: OneDriveItem[],
		synthesizedDeletes: OneDriveItem[],
		ignoreMatchers: IgnoreMatchers
	): OneDriveItem[] {
		return [
			...items.filter((item) => {
				if (item.folder) return false;
				const vaultPath = this.remotePathToVaultPath(item);
				return (
					!this.isObsidianPath(vaultPath) &&
					this.shouldSyncPath(vaultPath) &&
					!this.shouldIgnorePath(vaultPath, ignoreMatchers)
				);
			}),
			...obsidianItems.filter((item) => {
				if (item.folder) return false;
				const vaultPath = this.remotePathToVaultPath(item);
				return (
					this.isObsidianPath(vaultPath) &&
					this.shouldSyncPath(vaultPath) &&
					!this.shouldIgnorePath(vaultPath, ignoreMatchers)
				);
			}),
			...synthesizedDeletes.filter((item) => {
				const vaultPath = this.remotePathToVaultPath(item);
				return this.shouldSyncPath(vaultPath) && !this.shouldIgnorePath(vaultPath, ignoreMatchers);
			}),
		];
	}

	/**
	 * On first sync (or post-reset), the dirty-file queue is empty so the
	 * planner only sees files via the remote delta. Local files that don't
	 * exist remotely would silently be skipped. Walk the vault and add
	 * UPLOAD ops for any syncable local-only files not already covered by
	 * the delta or tracked state.
	 *
	 * @returns The number of local-only uploads added.
	 */
	private async addFirstSyncUploads(
		operations: SyncOperation[],
		ignoreMatchers: IgnoreMatchers,
		comparisonFailures: ReadonlySet<string>
	): Promise<number> {
		const remoteCoveredPaths = new Set(comparisonFailures);
		for (const operation of operations) {
			remoteCoveredPaths.add(operation.path);
		}
		for (const path of this.stateManager.getTrackedPaths()) {
			remoteCoveredPaths.add(path);
		}
		let localOnlyCount = 0;
		for (const file of this.app.vault.getFiles()) {
			const path = file.path;
			if (!isVaultRelativePath(path)) continue;
			if (remoteCoveredPaths.has(path)) continue;
			if (!this.shouldSyncPath(path)) continue;
			if (this.shouldIgnorePath(path, ignoreMatchers)) continue;
			if (this.conflictQueue?.hasConflict(path)) continue;
			operations.push({ path, direction: SyncDirection.UPLOAD });
			localOnlyCount++;
		}

		// Also enumerate config files that vault.getFiles() misses
		const adapter = this.app.vault.adapter;
		const configPaths = await getAllSyncableConfigPaths(
			this.configDir,
			adapter,
			(path) => this.shouldSyncPath(path),
			this.getAdditionalSyncFolders()
		);
		for (const path of configPaths) {
			if (remoteCoveredPaths.has(path)) continue;
			if (!this.shouldSyncPath(path)) continue;
			if (this.shouldIgnorePath(path, ignoreMatchers)) continue;
			try {
				const stat = await adapter.stat(path);
				if (stat && stat.type === 'file') {
					operations.push({ path, direction: SyncDirection.UPLOAD });
					localOnlyCount++;
				}
			} catch {
				// file doesn't exist, skip
			}
		}

		if (localOnlyCount > 0) {
			logger.info(`First-sync local enumeration: queued ${localOnlyCount} local-only file uploads`);
		}
		return localOnlyCount;
	}

	/**
	 * Execute all planned sync operations (uploads, downloads, deletes)
	 * with progress tracking. Shows a progress-bar Notice for batches of
	 * 5+ operations that updates in-place as each operation completes.
	 */
	private async executeSyncOperations(
		operations: SyncOperation[],
		progress: ProgressFn
	): Promise<SyncExecutionResult> {
		let completed = 0;
		let finished = 0;
		const downloadedPaths: string[] = [];
		const conflictedPaths: string[] = [];
		progress(t('progress.files', { completed: 0, total: operations.length }));
		const progressNotice =
			operations.length >= 5 && this.shouldNotifyInfo()
				? new ProgressNotice(t('progress.syncing'), operations.length)
				: null;
		const updateProgress = () => {
			const progressLabel = t('progress.files', { completed: finished, total: operations.length });
			progress(progressLabel);
			if (progressNotice) {
				progressNotice.update(finished, t('progress.syncing'));
			}
		};
		const failures = await this.executeOperations(
			operations,
			this.stateManager,
			(operation) => {
				completed++;
				finished++;

				if (operation.direction === SyncDirection.DOWNLOAD) {
					downloadedPaths.push(operation.path);
				}
				if (operation.direction === SyncDirection.CONFLICT) {
					conflictedPaths.push(operation.path);
				}

				updateProgress();
			},
			() => {
				finished++;
				updateProgress();
			}
		);
		progressNotice?.hide();
		progress(undefined);
		let fullDeltaNeeded = false;
		const repeatedUploadRejections: string[] = [];
		for (const { operation, error } of failures) {
			if (
				operation.direction !== SyncDirection.UPLOAD ||
				!(error instanceof TransferVersionChangedError)
			)
				continue;
			const { path } = operation;
			const previous = this.uploadRejections.get(path);
			const count = (previous?.count ?? 0) + 1;
			const requestFullDelta = error.needsFullDelta && !previous?.requestedFullDelta;
			fullDeltaNeeded ||= requestFullDelta;
			this.uploadRejections.set(path, {
				count,
				requestedFullDelta: requestFullDelta || !!previous?.requestedFullDelta,
			});
			if (count >= 3 || (error.needsFullDelta && !requestFullDelta)) {
				repeatedUploadRejections.push(path);
				logger.error(`OneDrive repeatedly rejected the upload precondition for ${path}`, error);
			}
		}
		const remoteFailures = failures.filter(
			({ operation, error }) =>
				operation.direction === SyncDirection.DOWNLOAD ||
				operation.direction === SyncDirection.CONFLICT ||
				error instanceof PreserveRemoteCopyError ||
				(operation.direction === SyncDirection.UPLOAD &&
					error instanceof TransferVersionChangedError) ||
				operation.moveWithRemoteChange
		);
		return {
			completed,
			downloadedPaths,
			conflictedPaths,
			failedPaths: failures
				.filter(({ error }) => !(error instanceof RemoteDeleteVersionChangedError))
				.map(({ operation }) => operation.path),
			staleDeletePaths: failures
				.filter(({ error }) => error instanceof RemoteDeleteVersionChangedError)
				.map(({ operation }) => operation.path),
			missingUploadPaths: new Set(
				failures
					.filter((failure) => failure.error instanceof UploadSourceMissingError)
					.map((failure) => failure.operation.path)
			),
			fullDeltaNeeded,
			repeatedUploadRejections,
			staleTransferPaths: new Set(
				failures
					.filter(({ error }) => error instanceof TransferVersionChangedError)
					.map(({ operation }) => operation.path)
			),
			remoteRetryPaths: new Set(
				remoteFailures.map(({ operation }) => operation.remoteState?.path ?? operation.path)
			),
			uploadRetryPaths: new Set(
				failures
					.filter(
						({ operation, error }) =>
							operation.direction === SyncDirection.UPLOAD &&
							!(error instanceof PreserveRemoteCopyError) &&
							!(error instanceof UploadSourceMissingError)
					)
					.map(({ operation }) => operation.path)
			),
			deferredPaths: failures
				.filter((failure) => failure.deferrable)
				.map((failure) => failure.operation.path),
		};
	}

	private resetTransferDelta(): void {
		this.stateManager.resetDeltaLink();
		this.stateManager.setObsidianDeltaLink(undefined);
	}

	/**
	 * Classify operations and, if the planned deletes exceed the configured
	 * threshold, ask the user (via the injected handler) whether to proceed.
	 *
	 * Returns:
	 *   - 'proceed': run the sync as planned (default when no handler, no
	 *                threshold, or counts under the threshold).
	 *   - 'cancel':  abort this sync, do not advance delta cursors so the same
	 *                pending operations are re-planned next sync.
	 *   - 'disable': same as cancel; caller has also been asked to disable the
	 *                plugin via the handler.
	 */
	private async maybeWarnLargeDeletes(
		operations: SyncOperation[],
		remoteFolderDeletes: string[],
		isFirstSync: boolean,
		reconcileRetryPaths: ReadonlySet<string>
	): Promise<LargeDeleteDecision> {
		const threshold = Math.max(0, Math.floor(this.getLargeDeleteThreshold() || 0));
		if (threshold <= 0 || !this.largeDeleteWarningHandler) return 'proceed';

		const localDeletes: string[] = []; // remote-driven local deletes (data-loss risk)
		const remoteDeletes = new Set(remoteFolderDeletes);
		for (const op of operations) {
			if (
				op.direction === SyncDirection.DOWNLOAD &&
				op.remoteState === undefined &&
				(!isFirstSync || reconcileRetryPaths.has(op.path))
			) {
				localDeletes.push(op.path);
			} else if (op.direction === SyncDirection.DELETE_REMOTE) {
				remoteDeletes.add(op.path);
			}
		}

		const total = localDeletes.length + remoteDeletes.size;
		if (total < threshold) return 'proceed';

		logger.warn(
			`Large delete detected: ${localDeletes.length} local + ${remoteDeletes.size} remote ` +
				`(threshold ${threshold}). Asking user before proceeding.`
		);

		try {
			return await this.largeDeleteWarningHandler({
				localDeleteCount: localDeletes.length,
				remoteDeleteCount: remoteDeletes.size,
				threshold,
				sampleLocalDeletes: localDeletes.slice(0, 10),
				sampleRemoteDeletes: [...remoteDeletes].slice(0, 10),
			});
		} catch (err) {
			logger.error(
				`Large-delete warning handler threw; cancelling sync as a safety default: ${(err as Error)?.message || err}`
			);
			return 'cancel';
		}
	}

	/**
	 * Plan sync operations from local changes and remote delta
	 */
	private async planOperations(
		localChanges: LocalChange[],
		remoteChanges: OneDriveItem[],
		isFirstSync: boolean,
		reenteredFolders: readonly string[],
		configPathEntering: ((path: string) => boolean) | undefined,
		ignoreRulesChanged: boolean
	) {
		const operations: SyncOperation[] = [];
		const comparisonFailures = new Set<string>();
		const awaitingDeleteDelta = new Set<string>();
		const queuedRemotePaths = new Set<string>();
		const scopeComparisonPaths = new Set<string>();
		const pendingItems = this.stateManager.getPendingRemoteItems();
		const pendingPaths = new Set(pendingItems.map((item) => item.__resolvedVaultPath));
		const pendingComparisons = pendingItems.filter((item) => item.retryScopeComparison);
		const pendingComparisonPaths = new Set(
			pendingComparisons.map((item) => item.__resolvedVaultPath)
		);
		const pendingComparisonIds = new Set(pendingComparisons.map((item) => item.id));

		// Build a map of remote changes by vault path
		const remoteByPath = new Map<string, OneDriveItem>();
		for (const item of remoteChanges) {
			const vaultPath = this.remotePathToVaultPath(item);
			if (this.conflictQueue?.hasConflict(vaultPath)) {
				queuedRemotePaths.add(vaultPath);
			} else {
				remoteByPath.set(vaultPath, item);
			}
		}

		// Paths returning to scope have no shared base. An ignore-rule change can
		// admit any untracked path, so compare overlaps before processing dirty events.
		const comparedPaths = new Set<string>();
		for (const [path, item] of remoteByPath) {
			if (!item.file || item.deleted) continue;
			const knownState = this.stateManager.getFileState(path);
			const pendingComparison =
				pendingComparisonPaths.has(path) || pendingComparisonIds.has(item.id);
			if (knownState && (knownState.oneDriveId || (!ignoreRulesChanged && !pendingComparison)))
				continue;
			const configEntering =
				configPathEntering?.(path) || (pendingComparison && this.isObsidianPath(path));
			if (
				!ignoreRulesChanged &&
				!configEntering &&
				!pendingComparison &&
				!reenteredFolders.some((folder) => path === folder || path.startsWith(`${folder}/`))
			)
				continue;
			scopeComparisonPaths.add(path);
			let localStat: Awaited<ReturnType<typeof this.getLocalFileStat>>;
			let localContent: ArrayBuffer | undefined;
			let matches: boolean | undefined;
			try {
				localStat = await this.getLocalFileStat(path, this.app.vault.getAbstractFileByPath(path));
				if (!localStat) {
					// Stale events from before the opt-in must not suppress a fresh download.
					if (ignoreRulesChanged || configEntering || pendingComparison) comparedPaths.add(path);
					continue;
				}
				localContent =
					configEntering && (item.size === undefined || item.size === localStat.size)
						? await this.app.vault.adapter.readBinary(path)
						: undefined;
				matches =
					configEntering && !localContent
						? false
						: await this.localContentMatchesRemote(path, item, localContent);
				if (localContent && matches === undefined) {
					// Some OneDrive accounts omit SHA-1. Compare the actual bytes before
					// treating an untracked config file as a conflict.
					const remoteBytes = new Uint8Array(await this.fileOps.downloadFile(item.id));
					const localBytes = new Uint8Array(localContent);
					matches =
						localBytes.length === remoteBytes.length &&
						localBytes.every((byte, index) => byte === remoteBytes[index]);
				}
			} catch (error) {
				logger.warn(
					`Could not compare file entering sync scope ${path}; will retry next sync`,
					error
				);
				comparisonFailures.add(path);
				remoteByPath.delete(path);
				comparedPaths.add(path);
				continue;
			}
			if (matches === true) {
				this.stateManager.setFileState(path, {
					...this.itemToFileState(item),
					localMtime: localStat.mtime,
					...(localContent && { localContentHash: hashContent(new Uint8Array(localContent)) }),
				});
				this.eventManager.removeDirtyPaths([path]);
			} else {
				this.pushConflictResolution(operations, path, localStat, item, undefined);
			}
			remoteByPath.delete(path);
			comparedPaths.add(path);
		}

		if (comparedPaths.size > 0) {
			localChanges = localChanges.filter(
				(change) =>
					!comparedPaths.has(change.path) &&
					!(change.oldPath && comparisonFailures.has(change.oldPath))
			);
		}

		// Build a set of locally changed paths. On first sync, ignore CREATE
		// events for paths that already exist remotely; startup indexing can
		// queue these as "local creates", but treating them as local-wins would
		// overwrite cloud mtimes by re-uploading unchanged files.
		const localChangedPaths = new Set(
			localChanges
				.filter((change) => {
					if (!isFirstSync || change.type !== LocalChangeType.CREATE) return true;
					const remoteItem = remoteByPath.get(change.path);
					return !remoteItem || !!remoteItem.deleted;
				})
				.map((c) => c.path)
		);

		// Process local changes
		for (const change of localChanges) {
			// Skip paths with pending conflicts — don't re-process until user resolves
			if (this.conflictQueue?.hasConflict(change.path)) {
				logger.debug(`Skipping ${change.path} — pending conflict`);
				continue;
			}

			let remoteItem = remoteByPath.get(change.path);
			const tracked = this.stateManager.getFileState(change.path);
			if (
				!remoteItem &&
				tracked?.oneDriveId &&
				!tracked.remoteETag &&
				(change.type === LocalChangeType.MODIFY || change.type === LocalChangeType.CREATE)
			) {
				try {
					const item = await this.oneDriveClient.getItemById(tracked.oneDriveId);
					const fold = (path: string) => normalizePath(path).normalize('NFC').toLowerCase();
					const remotePath = this.remotePathToVaultPath(item);
					const parent = item.parentReference?.path;
					const equivalentPath =
						fold(remotePath) === fold(change.path) ||
						(parent &&
							fold(stripGraphPrefix(`${parent}/${item.name}`)) ===
								fold(toOneDrivePath(change.path, this.remoteRootOnDrive)));
					if (
						item.id !== tracked.oneDriveId ||
						!item.file ||
						item.deleted ||
						!item.eTag ||
						!equivalentPath
					) {
						throw new Error('Could not verify the tracked OneDrive version at this path');
					}
					remoteItem = { ...item, __resolvedVaultPath: change.path };
					// Retain this evidence for retry and avoid planning the same item under both spellings.
					const observedIndex = remoteChanges.findIndex(({ id }) => id === item.id);
					if (observedIndex === -1) {
						remoteChanges.push(remoteItem);
					} else {
						remoteByPath.delete(this.remotePathToVaultPath(remoteChanges[observedIndex]));
						remoteChanges[observedIndex] = remoteItem;
					}
					remoteByPath.set(change.path, remoteItem);
				} catch (error) {
					logger.error(`Could not verify the tracked OneDrive version for ${change.path}`, error);
					comparisonFailures.add(change.path);
					continue;
				}
			}
			if (
				isFirstSync &&
				change.type === LocalChangeType.CREATE &&
				remoteItem &&
				!remoteItem.deleted
			) {
				// Ignore startup CREATE noise and let the remote-pass first-sync
				// logic decide via size match / download.
				continue;
			}

			if (change.type === LocalChangeType.DELETE) {
				const knownState = this.stateManager.getFileState(change.path);
				const remoteHash = remoteItem?.file?.hashes?.quickXorHash;
				if (
					remoteItem?.file &&
					!remoteItem.deleted &&
					(!remoteHash ||
						remoteHash !== knownState?.remoteHash ||
						remoteItem.id !== knownState?.oneDriveId)
				) {
					// A changed or unverified cloud version takes precedence over the local delete.
					operations.push({
						path: change.path,
						direction: SyncDirection.DOWNLOAD,
						remoteState: this.itemToFileState(remoteItem),
						restoreDeletedFile: true,
					});
				} else if (knownState?.oneDriveId) {
					const verifiedETag =
						remoteItem?.file && !remoteItem.deleted ? remoteItem.eTag : undefined;
					const rejectedETag = knownState.deleteAwaitingDelta?.rejectedETag;
					// A fresh tombstone can confirm a 404, with the old tag still
					// protecting a live item if the tombstone is stale or synthetic.
					const tombstoneETag = remoteItem?.deleted ? rejectedETag : undefined;
					if (
						knownState.deleteAwaitingDelta &&
						!tombstoneETag &&
						(!verifiedETag || verifiedETag === rejectedETag)
					) {
						awaitingDeleteDelta.add(change.path);
						continue;
					}
					const deleteRemoteETag = verifiedETag || knownState.remoteETag || tombstoneETag;
					if (verifiedETag && verifiedETag !== knownState.remoteETag) {
						this.stateManager.setFileState(change.path, {
							...knownState,
							remoteETag: verifiedETag,
							deleteAwaitingDelta: undefined,
						});
					}
					operations.push({
						path: change.path,
						direction: SyncDirection.DELETE_REMOTE,
						deleteRemoteId: knownState.oneDriveId,
						deleteRemoteETag,
					});
				}
				continue;
			}

			if (change.type === LocalChangeType.RENAME && change.oldPath) {
				// Rename/move operation
				logger.info(`Processing rename: ${change.oldPath} → ${change.path}`);
				const oldState = this.stateManager.getFileState(change.oldPath);

				// The delta may still report the pre-rename item at the OLD path —
				// an echo of our own earlier upload that carries the SAME OneDrive
				// ID we're about to move/re-upload. It isn't matched by any local
				// change (the local change is keyed to the NEW path), so the remote
				// pass below would plan a download and recreate a phantom file
				// linked to the same remote item. Deleting that phantom then deletes
				// the renamed file from OneDrive too (issue #138). If the content
				// changed, carry it to the destination instead of treating it as synced.
				const staleOldRemote = remoteByPath.get(change.oldPath);
				let moveWithRemoteChange = false;
				if (
					staleOldRemote &&
					!staleOldRemote.deleted &&
					oldState?.oneDriveId &&
					staleOldRemote.id === oldState.oneDriveId
				) {
					const hash = staleOldRemote.file?.hashes?.quickXorHash ?? '';
					moveWithRemoteChange = hash !== oldState.remoteHash;
					remoteByPath.delete(change.oldPath);
				}

				if ((moveWithRemoteChange || this.useAtomicMoves()) && oldState?.oneDriveId) {
					// A content-preserving move is required if the cloud version
					// changed. The legacy delete-and-upload would discard it.
					logger.debug(
						`Rename: using atomic move for ${change.oldPath} (OneDrive ID: ${oldState.oneDriveId})`
					);
					operations.push({
						path: change.path,
						direction: SyncDirection.MOVE,
						moveFromId: oldState.oneDriveId,
						remoteState: oldState,
						moveWithRemoteChange,
					});
					// The old path's state is retired by the MOVE branch of
					// executeOperation, once the move actually succeeds.
					// Dropping it here would untrack the file whenever the
					// move failed, and the retry would then take the "no
					// tracked state for old path" branch and strand a copy on
					// OneDrive under the old name.
					remoteByPath.delete(change.path);
					continue;
				}

				// Fallback: delete old + upload new (legacy behavior)
				if (oldState?.oneDriveId) {
					logger.debug(
						`Rename: scheduling delete of old path ${change.oldPath} (OneDrive ID: ${oldState.oneDriveId})`
					);
					operations.push({
						path: change.oldPath,
						direction: SyncDirection.DELETE_REMOTE,
						deleteRemoteId: oldState.oneDriveId,
					});
				} else {
					// No tracked state for old path — we can't delete it from OneDrive.
					// This can happen if the file was never synced, or if sync state was lost.
					// Log a warning so users can investigate if duplicates appear.
					logger.warn(
						`Rename: no tracked state for old path ${change.oldPath} — cannot delete from OneDrive. ` +
							`This may result in a duplicate file on OneDrive if the old path exists there.`
					);
				}
				// Upload the file at its new path
				logger.debug(`Rename: scheduling upload to new path ${change.path}`);
				operations.push({
					path: change.path,
					direction: SyncDirection.UPLOAD,
					remoteState:
						remoteItem?.file && !remoteItem.deleted ? this.itemToFileState(remoteItem) : undefined,
				});
				this.stateManager.removeFileState(change.oldPath);
				remoteByPath.delete(change.path);
				continue;
			}

			if (remoteItem && remoteItem.deleted) {
				// Local change + remote delete = conflict, re-upload local
				operations.push({
					path: change.path,
					direction: SyncDirection.UPLOAD,
				});
				continue;
			}

			if (remoteItem && !remoteItem.deleted) {
				// Both local and remote show changes — but check if remote actually changed content
				const knownState = this.stateManager.getFileState(change.path);
				const file = this.app.vault.getAbstractFileByPath(change.path);

				// Check if the remote content actually changed by comparing hashes.
				// The delta API reports our own upload as a "change" (new mtime), but if
				// the hash matches what we stored, the content is the same — just upload.
				const remoteHash = remoteItem.file?.hashes?.quickXorHash || '';
				if (knownState && remoteHash && knownState.remoteHash === remoteHash) {
					logger.debug(
						`Remote hash unchanged for ${change.path} — uploading local (no real conflict)`
					);
					operations.push({
						path: change.path,
						direction: SyncDirection.UPLOAD,
						localState: knownState,
						remoteState: this.itemToFileState(remoteItem),
					});
				} else {
					// Files Obsidian does not index (config files, opted-in
					// hidden folders) have no TFile; read their stat through
					// the adapter so they get the same conflict handling.
					const localStat = await this.getLocalFileStat(change.path, file);
					if (!localStat) {
						// A stale local event cannot override a changed remote file
						// when the local file is already gone.
						if (remoteItem.file) {
							operations.push({
								path: change.path,
								direction: SyncDirection.DOWNLOAD,
								expectedLocalStat: null,
								remoteState: this.itemToFileState(remoteItem),
							});
						}
						remoteByPath.delete(change.path);
						continue;
					}
					let isConflict = !!knownState;
					if (!knownState && (!(file instanceof TFile) || pendingPaths.has(change.path))) {
						// No shared base (e.g. two devices that both had the
						// folder before opting in). Identical content needs no
						// work; anything else must not blindly overwrite remote.
						const matches = await this.localContentMatchesRemote(change.path, remoteItem);
						if (matches === true) {
							logger.debug(
								`Local ${change.path} already matches remote — tracking without transfer`
							);
							this.stateManager.setFileState(change.path, {
								...this.itemToFileState(remoteItem),
								localMtime: localStat.mtime,
							});
							remoteByPath.delete(change.path);
							continue;
						}
						isConflict = true;
					}
					if (isConflict) {
						this.pushConflictResolution(operations, change.path, localStat, remoteItem, knownState);
					} else {
						// No known state, upload local over the version observed by the planner.
						operations.push({
							path: change.path,
							direction: SyncDirection.UPLOAD,
							remoteState: this.itemToFileState(remoteItem),
						});
					}
				}
				// Remove from remote map so we don't process it again
				remoteByPath.delete(change.path);
				continue;
			}

			// Local change, no remote delta — use the last tracked cloud version.
			operations.push({
				path: change.path,
				direction: SyncDirection.UPLOAD,
				remoteState: this.stateManager.getFileState(change.path),
			});
		}

		// Process remaining remote changes (not conflicting with local)
		for (const [vaultPath, item] of remoteByPath) {
			if (localChangedPaths.has(vaultPath)) continue; // Already handled

			if (item.deleted) {
				// Remote delete — delete locally (vault files or config files via adapter)
				const file = this.app.vault.getAbstractFileByPath(vaultPath);
				const isTracked = this.stateManager.getFileState(vaultPath);
				if (file || isTracked) {
					operations.push({
						path: vaultPath,
						direction: SyncDirection.DOWNLOAD, // "download" the deletion
						remoteState: undefined,
					});
				}
				// Retire the tracked state only after the local delete succeeds.
				continue;
			}

			if (!item.file) continue; // Skip non-file items

			// On first sync, check if file already exists locally
			if (isFirstSync) {
				const file = this.app.vault.getAbstractFileByPath(vaultPath);
				if (file instanceof TFile) {
					const { mtime, size } = file.stat;
					if (size === (item.size || 0)) {
						// Same size — verify content via hash when the remote item
						// carries one (same-size-different-content would otherwise
						// silently never sync). Falls back to trusting the size
						// match when no hash is available.
						const matches = await this.localContentMatchesRemote(vaultPath, item);
						if (matches !== false) {
							this.stateManager.setFileState(vaultPath, this.itemToFileState(item));
							continue;
						}
					}
					// File exists but content differs — download remote version
					operations.push({
						path: vaultPath,
						direction: SyncDirection.DOWNLOAD,
						expectedLocalStat: { mtime, size },
						remoteState: this.itemToFileState(item),
					});
					continue;
				}
			}

			// Check if remote actually changed vs our stored state
			const knownState = this.stateManager.getFileState(vaultPath);
			if (knownState) {
				const remoteHash = item.file?.hashes?.quickXorHash || '';
				if (remoteHash && knownState.remoteHash === remoteHash) {
					// A metadata-only change can still refresh the transfer and delete preconditions.
					if (
						knownState.oneDriveId === item.id &&
						item.eTag &&
						item.eTag !== knownState.remoteETag &&
						item.eTag !== knownState.deleteAwaitingDelta?.rejectedETag
					) {
						this.stateManager.setFileState(vaultPath, {
							...knownState,
							remoteETag: item.eTag,
							deleteAwaitingDelta: undefined,
						});
					}
					continue;
				}
			}

			// Remote change — download over the local version used for planning.
			const local = await this.getLocalFileStat(
				vaultPath,
				this.app.vault.getAbstractFileByPath(vaultPath)
			);
			operations.push({
				path: vaultPath,
				direction: SyncDirection.DOWNLOAD,
				expectedLocalStat:
					local && knownState ? { mtime: knownState.localMtime, size: knownState.size } : local,
				remoteState: this.itemToFileState(item),
			});
		}

		return {
			operations,
			comparisonFailures,
			scopeComparisonPaths,
			queuedRemotePaths,
			awaitingDeleteDelta,
		};
	}

	/**
	 * Run the configured conflict strategy for a path changed on both sides
	 * and queue the resulting operations. Shared by indexed vault files and
	 * adapter-only files (config files, opted-in hidden folders).
	 */
	private pushConflictResolution(
		operations: SyncOperation[],
		path: string,
		localStat: { mtime: number; size: number },
		remoteItem: OneDriveItem,
		knownState: FileState | undefined
	): void {
		const conflictInfo: ConflictInfo = {
			path,
			localModifiedTime: localStat.mtime,
			remoteModifiedTime: new Date(remoteItem.lastModifiedDateTime).getTime(),
			localSize: localStat.size,
			remoteSize: remoteItem.size || 0,
		};
		const resolution = this.conflictResolver.resolveConflict(conflictInfo);
		const remoteState = this.itemToFileState(remoteItem);
		const localState = knownState ?? {
			path,
			localMtime: localStat.mtime,
			size: localStat.size,
			remoteHash: '',
			remoteModifiedTime: 0,
		};
		switch (resolution.kind) {
			case 'duplicate':
				if (this.isPullOnlyMode()) {
					operations.push({
						path: resolution.duplicatePath,
						direction: SyncDirection.DOWNLOAD,
						remoteState,
						isConflictCopy: true,
					});
				} else {
					// Save the cloud version before allowing the upload to replace it.
					operations.push({
						path,
						direction: SyncDirection.UPLOAD,
						localState,
						remoteState,
						preserveRemoteCopyAt: resolution.duplicatePath,
					});
				}
				break;
			case 'converge':
				if (this.isPullOnlyMode() && resolution.direction === SyncDirection.UPLOAD) break;
				operations.push({
					path,
					direction: resolution.direction,
					expectedLocalStat: { mtime: localStat.mtime, size: localStat.size },
					localState,
					remoteState,
				});
				break;
			case 'manual':
				operations.push({
					path,
					direction: SyncDirection.CONFLICT,
					localState: knownState,
					remoteState,
				});
				break;
		}
	}

	/**
	 * Local mtime/size for a file, whether or not Obsidian indexes it.
	 */
	private async getLocalFileStat(
		path: string,
		file: TAbstractFile | null
	): Promise<{ mtime: number; size: number } | null> {
		if (file instanceof TFile) return { mtime: file.stat.mtime, size: file.stat.size };
		if (file) return null; // a folder
		// Callers use null as evidence of absence when making conflict
		// decisions. Let stat errors abort planning and retain the delta cursor.
		try {
			const stat = await this.app.vault.adapter.stat(path);
			return stat?.type === 'file' ? { mtime: stat.mtime, size: stat.size } : null;
		} catch (error) {
			throw new Error(`Could not stat ${path}: ${String(error)}`);
		}
	}

	/**
	 * Verify a local file's content against the remote item's sha1Hash.
	 * Returns true/false when a comparison was possible, or undefined when
	 * it wasn't (no remote hash, unreadable file, or no WebCrypto) so the
	 * caller can fall back to the size heuristic.
	 */
	private async localContentMatchesRemote(
		path: string,
		item: OneDriveItem,
		localContent?: ArrayBuffer
	): Promise<boolean | undefined> {
		const remoteSha1 = item.file?.hashes?.sha1Hash;
		if (!remoteSha1) return undefined;
		try {
			const content = localContent ?? (await this.app.vault.adapter.readBinary(path));
			const localSha1 = await sha1HexUpper(content);
			if (!localSha1) return undefined;
			const matches = localSha1 === remoteSha1.toUpperCase();
			if (!matches) {
				logger.info(`Same-size content mismatch detected via sha1 for ${path}`);
			}
			return matches;
		} catch {
			return undefined;
		}
	}

	/**
	 * Convert OneDriveItem to FileState
	 */
	private itemToFileState(item: OneDriveItem): FileState {
		return {
			path: this.remotePathToVaultPath(item),
			localMtime: 0,
			remoteHash: item.file?.hashes?.quickXorHash || '',
			size: item.size || 0,
			remoteModifiedTime: new Date(item.lastModifiedDateTime).getTime(),
			oneDriveId: item.id,
			remoteETag: item.eTag,
		};
	}

	/**
	 * Execute a sync operation
	 */
	private async executeOperation(
		operation: SyncOperation,
		fileStates: FileStateWriter
	): Promise<void> {
		logger.debug(`Executing ${operation.direction} for ${operation.path}`);

		try {
			if (operation.direction === SyncDirection.DELETE_REMOTE) {
				if (operation.deleteRemoteETag) {
					try {
						await this.fileOps.deleteFile(operation.deleteRemoteId, operation.deleteRemoteETag);
					} catch (error) {
						if (extractStatusCode(error) !== 412) throw error;
						const knownState = this.stateManager.getFileState(operation.path);
						if (knownState?.oneDriveId === operation.deleteRemoteId) {
							fileStates.setFileState(operation.path, {
								...knownState,
								remoteETag: undefined,
								deleteAwaitingDelta: { rejectedETag: operation.deleteRemoteETag },
							});
						}
						throw new RemoteDeleteVersionChangedError(
							`Remote changed for ${operation.path}, will restore from a fresh delta if content changed`
						);
					}
				} else {
					await this.fileOps.deleteFile(operation.deleteRemoteId);
				}
				fileStates.removeFileState(operation.path);
				logger.debug(`Deleted remote ${operation.path}`);
			} else if (operation.direction === SyncDirection.UPLOAD) {
				if (operation.preserveRemoteCopyAt) {
					try {
						await this.downloadFile(
							{
								path: operation.preserveRemoteCopyAt,
								direction: SyncDirection.DOWNLOAD,
								remoteState: operation.remoteState,
								isConflictCopy: true,
							},
							fileStates
						);
					} catch (error) {
						throw new PreserveRemoteCopyError(error);
					}
					// The remote version is now safe locally. Record that version
					// while keeping the local edit pending if the upload fails.
					if (operation.localState && operation.remoteState) {
						const { oneDriveId, remoteHash, remoteModifiedTime, remoteETag } =
							operation.remoteState;
						fileStates.setFileState(operation.path, {
							...operation.localState,
							oneDriveId,
							remoteHash,
							remoteModifiedTime,
							remoteETag,
							deleteAwaitingDelta: undefined,
						});
					}
				}
				await this.uploadFile(operation, fileStates);
			} else if (operation.direction === SyncDirection.DOWNLOAD) {
				if (operation.remoteState === undefined) {
					// This is a remote delete — delete locally
					await this.deleteLocalFile(operation.path, fileStates);
				} else {
					await this.downloadFile(operation, fileStates);
				}
			} else if (operation.direction === SyncDirection.MOVE) {
				// Atomic move/rename using OneDrive's PATCH API
				if (!operation.moveFromId) {
					throw new Error('MOVE operation requires moveFromId');
				}
				const remotePath = this.vaultPathToRemotePath(operation.path);
				logger.info(`Moving item to ${remotePath}`);
				const movedItem = await this.fileOps.moveFile(operation.moveFromId, remotePath);

				// The move landed — only now is it safe to retire the old
				// path's tracked state.
				const movedFromPath = operation.remoteState?.path;
				if (movedFromPath && movedFromPath !== operation.path) {
					fileStates.removeFileState(movedFromPath);
				}

				if (operation.moveWithRemoteChange && operation.remoteState) {
					// Moving the cloud item did not update the bytes in the vault.
					fileStates.setFileState(operation.path, {
						...operation.remoteState,
						path: operation.path,
						// The moved bytes have yet to be reconciled with the tracked base.
						deleteAwaitingDelta: {},
					});
					return;
				}

				// Update state with new path and item metadata
				const localFile = this.app.vault.getAbstractFileByPath(operation.path);
				const localMtime = localFile instanceof TFile ? localFile.stat.mtime : 0;
				fileStates.setFileState(operation.path, {
					path: operation.path,
					localMtime,
					remoteHash: movedItem.file?.hashes?.quickXorHash || '',
					size: movedItem.size || 0,
					remoteModifiedTime: new Date(movedItem.lastModifiedDateTime).getTime(),
					oneDriveId: movedItem.id,
					remoteETag: movedItem.eTag,
				});
				logger.debug(`Moved remote file to ${operation.path}`);
			} else if (operation.direction === SyncDirection.CONFLICT) {
				await this.queueConflict(operation);
			}
		} catch (error) {
			if (
				!(
					error instanceof RemoteDeleteVersionChangedError ||
					error instanceof TransferVersionChangedError
				)
			) {
				logger.error(`Failed to execute operation for ${operation.path}:`, error);
			}
			throw error;
		}
	}

	/**
	 * Execute sync operations with limited parallelism.
	 * Calls onComplete after each operation finishes successfully.
	 * Reconcile supplies a staging writer so partial results stay out of live state.
	 */
	private async executeOperations(
		operations: SyncOperation[],
		fileStates: FileStateWriter,
		onComplete: (operation: SyncOperation) => void,
		onFailure?: OperationFailureProgressFn
	): Promise<SyncOperationFailure[]> {
		const parallelCount = Math.min(this.getMaxConcurrentOperations(), operations.length);
		let nextIndex = 0;
		const failures: SyncOperationFailure[] = [];

		await Promise.all(
			Array.from({ length: parallelCount }, async () => {
				while (nextIndex < operations.length) {
					const operation = operations[nextIndex++];
					try {
						await this.executeOperation(operation, fileStates);
						onComplete(operation);
					} catch (error) {
						const normalizedError = error instanceof Error ? error : new Error(String(error));
						const failure: SyncOperationFailure = {
							operation,
							error: normalizedError,
							deferrable: isDeferrableError(
								normalizedError instanceof PreserveRemoteCopyError &&
									normalizedError.originalError instanceof Error
									? normalizedError.originalError
									: normalizedError
							),
						};
						failures.push(failure);
						if (
							normalizedError instanceof RemoteDeleteVersionChangedError ||
							normalizedError instanceof TransferVersionChangedError
						) {
							logger.info(normalizedError.message);
						} else if (failure.deferrable) {
							logger.warn(
								`Deferred ${operation.direction} for ${operation.path}; will retry next sync:`,
								normalizedError
							);
						} else {
							logger.error(
								`Failed ${operation.direction} for ${operation.path}; continuing sync:`,
								normalizedError
							);
						}
						// Failure details are returned to the caller; the callback is
						// only for per-operation progress bookkeeping.
						onFailure?.();
					}
				}
			})
		);

		return failures;
	}

	/**
	 * Queue a conflict for manual resolution.
	 * Snapshots both local and remote content.
	 */
	private async queueConflict(operation: SyncOperation): Promise<void> {
		if (!this.conflictQueue) {
			logger.warn(`No conflict queue available, skipping conflict for ${operation.path}`);
			return;
		}

		if (!operation.remoteState?.oneDriveId) {
			logger.warn(`No remote ID for conflict: ${operation.path}`);
			return;
		}

		// Read local content — TFile for vault files, adapter for config files
		let localContent: ArrayBuffer;
		let localMtime: number;
		const file = this.app.vault.getAbstractFileByPath(operation.path);
		if (file instanceof TFile) {
			localContent = await this.app.vault.readBinary(file);
			localMtime = file.stat.mtime;
		} else {
			const adapter = this.app.vault.adapter;
			if (!(await adapter.exists(operation.path))) {
				logger.warn(`Local file not found for conflict: ${operation.path}`);
				return;
			}
			localContent = await adapter.readBinary(operation.path);
			const stat = await adapter.stat(operation.path);
			localMtime = stat?.mtime ?? Date.now();
		}

		// Snapshot both versions
		const remoteContent = await this.fileOps.downloadFile(operation.remoteState.oneDriveId);

		await this.conflictQueue.add(
			operation.path,
			localContent,
			remoteContent,
			localMtime,
			operation.remoteState.remoteModifiedTime,
			operation.remoteState.oneDriveId,
			operation.remoteState.remoteHash,
			operation.remoteState.remoteETag
		);
	}

	/**
	 * Upload a file to OneDrive
	 */
	private async uploadFile(operation: SyncOperation, fileStates: FileStateWriter): Promise<void> {
		const file = this.app.vault.getAbstractFileByPath(operation.path);
		let content: ArrayBuffer;
		let localMtime: number;

		if (file instanceof TFile) {
			localMtime = file.stat.mtime;
			content = await this.app.vault.readBinary(file);
		} else {
			// Config files aren't TFile — read via adapter
			const adapter = this.app.vault.adapter;
			if (!(await adapter.exists(operation.path))) {
				// Only the planner may turn confirmed absence into a delete.
				// Leave the tracked base intact and let the next scan re-observe it.
				throw new UploadSourceMissingError(`File vanished before upload: ${operation.path}`);
			}
			const stat = await adapter.stat(operation.path);
			localMtime = stat?.mtime ?? Date.now();
			content = await adapter.readBinary(operation.path);
		}

		const remotePath = this.vaultPathToRemotePath(operation.path);
		const etag = operation.remoteState?.remoteETag ?? null;
		let item: OneDriveItem;
		try {
			item =
				etag && operation.remoteState?.oneDriveId
					? await this.fileOps.uploadFile(
							remotePath,
							content,
							undefined,
							etag,
							operation.remoteState.oneDriveId
						)
					: await this.fileOps.uploadFile(remotePath, content, undefined, etag);
		} catch (error) {
			const status = extractStatusCode(error);
			if (status !== 412 && !(etag === null && status === 409)) throw error;
			throw new TransferVersionChangedError(
				`Remote version of ${operation.path} changed before upload; will re-plan next sync`,
				etag === null
			);
		}

		fileStates.setFileState(operation.path, {
			path: operation.path,
			localMtime,
			remoteHash: item.file?.hashes?.quickXorHash || '',
			size: content.byteLength,
			remoteModifiedTime: new Date(item.lastModifiedDateTime).getTime(),
			oneDriveId: item.id,
			remoteETag: item.eTag,
			localContentHash: hashContent(new Uint8Array(content)),
		});

		this.uploadRejections.delete(operation.path);
		logger.debug(`Uploaded ${operation.path} successfully`);
	}

	/**
	 * Ensure parent folders exist in the vault for a given file path
	 */
	private async ensureVaultFolders(filePath: string): Promise<void> {
		const parentPath = getParentPath(filePath);
		if (!parentPath) return;

		const pendingCreate = this.pendingVaultFolderCreates.get(parentPath);
		if (pendingCreate) {
			await pendingCreate;
			return;
		}

		const adapter = this.app.vault.adapter;
		const createPromise = (async () => {
			if (await adapter.exists(parentPath)) return;

			try {
				await adapter.mkdir(parentPath);
			} catch (error) {
				if (!(await adapter.exists(parentPath))) {
					throw error;
				}
			}
		})();

		this.pendingVaultFolderCreates.set(parentPath, createPromise);
		try {
			await createPromise;
		} finally {
			this.pendingVaultFolderCreates.delete(parentPath);
		}
	}

	private async verifyDownloadDestination(operation: SyncOperation): Promise<void> {
		const { path, restoreDeletedFile, isConflictCopy, expectedLocalStat } = operation;
		if (expectedLocalStat === undefined && !restoreDeletedFile && !isConflictCopy) return;

		const file = this.app.vault.getAbstractFileByPath(path);
		const adapter = this.app.vault.adapter;
		// Check disk even for indexed files: Obsidian may not have seen an external write yet.
		const current = await adapter.stat(path);
		const observed = current?.type === 'file' ? current : null;
		const matches = expectedLocalStat
			? !!observed &&
				observed.mtime === expectedLocalStat.mtime &&
				observed.size === expectedLocalStat.size
			: !current && !file && (!restoreDeletedFile || !(await adapter.exists(path)));
		if (!matches) {
			throw new TransferVersionChangedError(
				`Local version of ${path} changed before download; will re-plan next sync`
			);
		}
	}

	/**
	 * Download a file from OneDrive
	 */
	private async downloadFile(operation: SyncOperation, fileStates: FileStateWriter): Promise<void> {
		const { remoteState } = operation;
		if (!remoteState?.oneDriveId) {
			// A skipped transfer must stay pending through retry finalization.
			throw new Error(`Cannot download ${operation.path}: missing OneDrive item ID`);
		}

		const content = await this.fileOps.downloadFile(remoteState.oneDriveId);

		await this.ensureVaultFolders(operation.path);

		// Use adapter API — works for all files including .obsidian/
		const adapter = this.app.vault.adapter;
		await this.verifyDownloadDestination(operation);
		try {
			// Mark as our own write so event manager ignores the resulting vault events
			this.eventManager.markOwnWrites([operation.path]);
			await adapter.writeBinary(operation.path, content);
		} catch {
			try {
				await this.ensureVaultFolders(operation.path);
				await this.verifyDownloadDestination(operation);
				await adapter.writeBinary(operation.path, content);
			} catch (retryError) {
				// Write failed — remove from ownWritePaths so future edits aren't suppressed
				this.eventManager.removeOwnWrite(operation.path);
				throw retryError;
			}
		}

		// Get the mtime Obsidian assigned to the file
		const file = this.app.vault.getAbstractFileByPath(operation.path);
		let localMtime: number;
		if (file instanceof TFile) {
			localMtime = file.stat.mtime;
		} else {
			try {
				const stat = await adapter.stat(operation.path);
				localMtime = stat?.mtime ?? Date.now();
			} catch (error) {
				// The write succeeded. A metadata read failure must not repeat it.
				logger.warn(`Could not read mtime after writing ${operation.path}`, error);
				localMtime = Date.now();
			}
		}

		if (operation.isConflictCopy) {
			// A CREATE_DUPLICATE copy is a NEW file that happens to hold the
			// remote version's bytes. It has no remote item of its own, so it
			// gets no oneDriveId: recording the base item's id here would make
			// one id resolve to two paths, and every id-keyed inference then
			// picks the wrong file — deleting the copy deletes the real remote
			// file (#177), and a rename arriving from another device relocates
			// the copy instead of the original (#50 follow-up).
			//
			// Leaving oneDriveId unset also marks it as not-yet-uploaded, which
			// discoverUnuploadedTrackedFiles turns into an upload on the next
			// sync. It cannot be queued dirty here: the write above is marked as
			// our own so it raises no vault event, and the finalize phase clears
			// the dirty queue anyway.
			fileStates.setFileState(operation.path, {
				path: operation.path,
				localMtime,
				remoteHash: '',
				size: content.byteLength,
				remoteModifiedTime: 0,
				localContentHash: hashContent(new Uint8Array(content)),
			});
			logger.info(
				`Downloaded conflict copy ${operation.path} with no tracked remote id; ` +
					`it will be uploaded under its own id on the next sync`
			);
			return;
		}

		fileStates.setFileState(operation.path, {
			path: operation.path,
			localMtime,
			remoteHash: remoteState.remoteHash,
			size: content.byteLength,
			remoteModifiedTime: remoteState.remoteModifiedTime,
			oneDriveId: remoteState.oneDriveId,
			remoteETag: remoteState.remoteETag,
			localContentHash: hashContent(new Uint8Array(content)),
		});

		logger.debug(`Downloaded ${operation.path} successfully`);
	}

	/**
	 * Delete a local file
	 */
	private async deleteLocalFile(
		filePath: string,
		fileStates: FileStateWriter = this.stateManager
	): Promise<void> {
		const file = this.app.vault.getAbstractFileByPath(filePath);
		if (file) {
			this.eventManager.markOwnWrites([filePath]);
			try {
				await this.app.fileManager.trashFile(file);
			} catch (error) {
				this.eventManager.removeOwnWrite(filePath);
				throw error;
			}
			logger.debug(`Deleted local file ${filePath}`);
		} else {
			// Config files aren't in the vault index — delete via adapter
			const adapter = this.app.vault.adapter;
			if (await adapter.exists(filePath)) {
				this.eventManager.markOwnWrites([filePath]);
				try {
					await adapter.remove(filePath);
				} catch (error) {
					this.eventManager.removeOwnWrite(filePath);
					throw error;
				}
				logger.debug(`Deleted local config file ${filePath}`);
			}
		}
		fileStates.removeFileState(filePath);
	}

	/**
	 * Delete local folders that the cloud explicitly told us were deleted,
	 * but only if they are empty after processing file deletions.
	 * Does NOT walk up to ancestor folders.
	 */
	private async deleteCloudDeletedFolders(folderPaths: string[]): Promise<void> {
		// Dedupe and sort deepest-first so children are removed before parents.
		const candidates = new Set<string>(folderPaths);
		const sorted = Array.from(candidates).sort((a, b) => b.split('/').length - a.split('/').length);

		for (const path of sorted) {
			if (this.folderContainsExclusion(path)) continue;
			const folder = this.app.vault.getAbstractFileByPath(path);
			if (folder && folder instanceof TFolder) {
				if (folder.children.length > 0) {
					logger.debug(
						`Skipping cloud-deleted folder ${path} — still has ${folder.children.length} local children`
					);
					continue;
				}
				try {
					await this.app.fileManager.trashFile(folder);
					logger.debug(`Deleted local folder (cloud-deleted): ${path}`);
				} catch (error) {
					logger.warn(`Failed to delete local folder ${path}:`, error);
				}
			} else {
				// Config folders aren't in the vault index — delete via adapter
				const adapter = this.app.vault.adapter;
				try {
					if (await adapter.exists(path)) {
						const listing = await adapter.list(path);
						if (listing.files.length > 0 || listing.folders.length > 0) {
							logger.debug(
								`Skipping cloud-deleted config folder ${path} — still has local children`
							);
							continue;
						}
						await adapter.rmdir(path, false);
						logger.debug(`Deleted local config folder (cloud-deleted): ${path}`);
					}
				} catch (error) {
					logger.warn(`Failed to delete local config folder ${path}:`, error);
				}
			}
		}
	}

	/**
	 * Prune remote config folders (.obsidian/) left empty after local-driven
	 * file deletes. Config folders don't fire TFolder vault events, so
	 * processFolderChanges won't catch them. Only applies to .obsidian/ paths.
	 */
	private async planRemoteConfigFolderPruning(
		operations: SyncOperation[],
		comparisonFailures: ReadonlySet<string>
	): Promise<Map<string, string>> {
		const configPrefix = `${normalizePath(this.configDir).replace(/\/+$/g, '')}/`;
		const candidateFolders = new Set<string>();
		for (const op of operations) {
			if (op.direction === SyncDirection.DELETE_REMOTE) {
				const parent = getParentPath(op.path);
				if (parent && parent.startsWith(configPrefix)) {
					candidateFolders.add(parent);
				}
			}
		}

		const planned = new Map<string, string>();
		if (candidateFolders.size === 0) return planned;

		const sorted = Array.from(candidateFolders).sort(
			(a, b) => b.split('/').length - a.split('/').length
		);

		const adapter = this.app.vault.adapter;
		const pendingPaths = [...comparisonFailures];
		for (const folderPath of sorted) {
			if (this.folderContainsExclusion(folderPath)) continue;
			if (pendingPaths.some((path) => path.startsWith(`${folderPath}/`))) continue;
			// The cloud folder may still contain plugin data this device opted out of.
			if (
				this.shouldSyncPath(`${folderPath}/manifest.json`) &&
				this.isOutsideConfigScope(`${folderPath}/data.json`)
			)
				continue;
			try {
				const stat = await adapter.stat(folderPath);
				if (stat) continue;
			} catch (error) {
				logger.warn(`Could not stat ${folderPath}; skipping remote folder pruning`, error);
				continue;
			}

			const folderId = this.stateManager.getFolderIdByPath(folderPath);
			if (folderId) planned.set(folderPath, folderId);
		}
		return planned;
	}

	private async pruneEmptyRemoteConfigFolders(
		planned: ReadonlyMap<string, string>,
		remoteRetryPaths: ReadonlySet<string>
	): Promise<void> {
		if (planned.size === 0) return;
		const remainingPaths = [...this.stateManager.getTrackedPaths(), ...remoteRetryPaths];
		for (const [folderPath, folderId] of planned) {
			if (remainingPaths.some((path) => path.startsWith(`${folderPath}/`))) continue;
			if (this.stateManager.getFolderIdByPath(folderPath) !== folderId) continue;
			try {
				if (await this.app.vault.adapter.stat(folderPath)) continue;
				await this.fileOps.deleteFile(folderId);
				this.stateManager.removeFolderStateByPath(folderPath);
				logger.info(`Deleted remote config folder (local folder gone): ${folderPath}`);
			} catch (error) {
				logger.warn(`Failed to delete remote config folder ${folderPath}:`, error);
			}
		}
	}

	/**
	 * Process explicit folder create/delete/rename events from the vault.
	 * Creates, deletes, or renames remote folders to match user intent.
	 */
	/**
	 * Apply local folder creates, renames and deletes to OneDrive.
	 *
	 * Failures don't stop the sync, but they are returned so the caller can
	 * surface them: a failure kept to the log is invisible to the user.
	 * A create whose ancestor failed to create is skipped and counted as failed
	 * rather than attempted, since it cannot succeed and would only repeat the
	 * ancestor's failing requests.
	 *
	 * @returns The folder changes that failed or were skipped.
	 */
	private async processFolderChanges(folderChanges: LocalChange[]): Promise<LocalChange[]> {
		const failed: LocalChange[] = [];
		if (folderChanges.length === 0) return failed;

		// Sort creates shallowest-first, deletes deepest-first
		const creates = folderChanges
			.filter((c) => c.type === LocalChangeType.FOLDER_CREATE)
			.sort((a, b) => a.path.split('/').length - b.path.split('/').length);
		const deletes = folderChanges
			.filter((c) => c.type === LocalChangeType.FOLDER_DELETE)
			.sort((a, b) => b.path.split('/').length - a.path.split('/').length);
		const renames = folderChanges.filter(
			(c) => c.type === LocalChangeType.FOLDER_RENAME && c.oldPath
		);

		// Process folder renames first — they might affect child file paths
		for (const change of renames) {
			const oldPath = change.oldPath!;
			if (this.folderContainsExclusion(oldPath) || this.folderContainsExclusion(change.path))
				continue;
			const folderId = this.stateManager.getFolderIdByPath(oldPath);
			if (folderId) {
				try {
					const remotePath = this.vaultPathToRemotePath(change.path);
					logger.info(`Renaming remote folder: ${oldPath} → ${change.path}`);
					const movedItem = await this.fileOps.moveFile(folderId, remotePath);
					// Update folder state with new path
					this.stateManager.removeFolderStateByPath(oldPath);
					this.stateManager.setFolderState(movedItem.id, change.path);
					// Update file states for all children under the old path
					this.updateChildPathsAfterFolderRename(oldPath, change.path);
					logger.info(`Renamed remote folder: ${oldPath} → ${change.path}`);
				} catch (error) {
					logger.error(`Failed to rename remote folder ${oldPath} → ${change.path}:`, error);
					failed.push(change);
				}
			} else {
				// Folder not tracked — may need to create it at the new path
				logger.warn(
					`Folder rename: no tracked state for ${oldPath} — ` +
						`creating folder at new path ${change.path} instead`
				);
				try {
					const remotePath = this.vaultPathToRemotePath(change.path);
					const item = await this.fileOps.createFolder(remotePath);
					this.stateManager.setFolderState(item.id, change.path);
					logger.info(`Created remote folder (from rename): ${change.path}`);
				} catch (error) {
					logger.error(`Failed to create remote folder ${change.path}:`, error);
					failed.push(change);
				}
			}
		}

		const failedCreates: string[] = [];
		for (const change of creates) {
			// Creates run shallowest-first, so a failed ancestor is already known
			const failedAncestor = failedCreates.find((path) => change.path.startsWith(`${path}/`));
			if (failedAncestor) {
				logger.debug(
					`Skipping remote folder ${change.path}: ancestor ${failedAncestor} failed to create`
				);
				failed.push(change);
				continue;
			}
			try {
				const remotePath = this.vaultPathToRemotePath(change.path);
				const item = await this.fileOps.createFolder(remotePath);
				this.stateManager.setFolderState(item.id, change.path);
				logger.info(`Created remote folder: ${change.path}`);
			} catch (error) {
				logger.error(`Failed to create remote folder ${change.path}:`, error);
				failedCreates.push(change.path);
				failed.push(change);
			}
		}

		for (const change of deletes) {
			if (this.folderContainsExclusion(change.path)) continue;
			const folderId = this.stateManager.getFolderIdByPath(change.path);
			if (folderId) {
				try {
					await this.fileOps.deleteFile(folderId);
					this.stateManager.removeFolderStateByPath(change.path);
					logger.info(`Deleted remote folder: ${change.path}`);
				} catch (error) {
					logger.error(`Failed to delete remote folder ${change.path}:`, error);
					failed.push(change);
				}
			} else {
				// Folder not tracked (created before folder tracking existed) — look up by path
				try {
					const remotePath = this.vaultPathToRemotePath(change.path);
					await this.fileOps.deleteFileByPath(remotePath);
					logger.info(`Deleted remote folder (by path): ${change.path}`);
				} catch (error) {
					// 404 is fine — folder may not exist remotely
					logger.debug(
						`Could not delete remote folder by path ${change.path}: ${error instanceof Error ? error.message : error}`
					);
				}
			}
		}

		return failed;
	}

	/**
	 * Apply folder moves/renames detected on the remote (delta reported a
	 * folder at a new path we already had tracked under an old one) to the
	 * local vault, so other devices' local folder structure stays in sync
	 * without waiting for a full reconcile (issue #163).
	 *
	 * Processed shallowest-first so a parent move happens before any nested
	 * child move that landed in the same delta batch.
	 */
	private async applyRemoteFolderMoves(folderMoves: RemoteFolderMove[]): Promise<void> {
		const sorted = [...folderMoves].sort(
			(a, b) => a.oldPath.split('/').length - b.oldPath.split('/').length
		);

		for (const { oldPath, newPath } of sorted) {
			if (!oldPath || !newPath || oldPath === newPath) continue;
			const filter = this.currentSyncScope();
			if (
				isOutOfDeviceScope(oldPath, this.configDir, filter, true) ||
				isOutOfDeviceScope(newPath, this.configDir, filter, true) ||
				this.folderContainsExclusion(oldPath) ||
				this.folderContainsExclusion(newPath)
			) {
				logger.debug(
					`Remote folder move ${oldPath} → ${newPath}: outside this device's sync scope`
				);
				continue;
			}

			const folder = this.app.vault.getAbstractFileByPath(oldPath);
			if (!(folder instanceof TFolder)) {
				// Nothing locally to move (e.g. this device never synced the
				// old folder) — the descendant files will simply be
				// downloaded to their new locations as normal remote changes.
				logger.debug(`Remote folder move ${oldPath} → ${newPath}: no local folder to move`);
				continue;
			}

			// Suppress the vault events this rename fires — both for the
			// folder itself (old and new path) and every tracked descendant
			// file (Obsidian's vault.rename recursively renames folder
			// contents) — so this doesn't get queued as a conflicting local
			// change.
			const oldPrefix = oldPath.endsWith('/') ? oldPath : `${oldPath}/`;
			const newPrefix = newPath.endsWith('/') ? newPath : `${newPath}/`;
			const descendants = this.stateManager.getFileStatesUnderFolder(oldPath);
			const ownWritePaths = [oldPath, newPath];
			for (const { path } of descendants) {
				ownWritePaths.push(path, newPrefix + path.slice(oldPrefix.length));
			}
			this.eventManager.markOwnWrites(ownWritePaths);

			try {
				await this.app.vault.rename(folder, newPath);
				this.updateChildPathsAfterFolderRename(oldPath, newPath);
				logger.info(`Applied remote folder move locally: ${oldPath} → ${newPath}`);
			} catch (error) {
				for (const path of ownWritePaths) {
					this.eventManager.removeOwnWrite(path);
				}
				logger.warn(
					`Failed to apply remote folder move ${oldPath} → ${newPath}: ${error instanceof Error ? error.message : error}`
				);
			}
		}
	}

	/**
	 * Detect files that were renamed/moved on the remote.
	 *
	 * When another device performs an atomic move (OneDrive PATCH), the item
	 * keeps its id and Graph delta reports it once, at its NEW path — there
	 * is no delete entry for the old path. Without this pass the planner sees
	 * only "a file we don't track at this path" and downloads it, leaving the
	 * old local copy behind forever: the duplicate reported in issue #50.
	 *
	 * A tracked id resolving to a different vault path than the one the delta
	 * reports is the fingerprint of that move.
	 */
	private detectRemoteFileMoves(
		remoteChanges: OneDriveItem[],
		localChanges: LocalChange[]
	): RemoteFileMove[] {
		// Paths the local pass owns this cycle. Relocating underneath it would
		// race with an upload/conflict decision, so leave those alone.
		const locallyTouched = new Set<string>();
		for (const change of localChanges) {
			locallyTouched.add(change.path);
			if (change.oldPath) locallyTouched.add(change.oldPath);
		}

		const moves: RemoteFileMove[] = [];
		for (const item of remoteChanges) {
			if (item.deleted || !item.file || !item.id) continue;
			const newPath = this.remotePathToVaultPath(item);
			if (!newPath) continue;
			const oldPath = this.stateManager.getPathByOneDriveId(item.id);
			if (!oldPath || oldPath === newPath) continue;
			// The id is already tracked at the path the delta reports, so the
			// item has not moved — the other path is a stale alias sharing the
			// id (CREATE_DUPLICATE conflict copies are downloaded with the base
			// file's id). Treating that as a move would trash the copy.
			if (this.stateManager.getFileState(newPath)?.oneDriveId === item.id) {
				logger.debug(
					`Remote file move ${oldPath} → ${newPath}: skipped, ${newPath} already tracks this id`
				);
				continue;
			}
			// Guard against a delta batch captured before a move we already
			// applied: an item reported strictly older than the state we hold
			// would rename the file backwards.
			const trackedState = this.stateManager.getFileState(oldPath);
			const itemModified = new Date(item.lastModifiedDateTime).getTime();
			if (
				trackedState &&
				Number.isFinite(itemModified) &&
				itemModified < trackedState.remoteModifiedTime
			) {
				logger.debug(
					`Remote file move ${oldPath} → ${newPath}: skipped, delta item is older than tracked state`
				);
				continue;
			}
			if (locallyTouched.has(oldPath) || locallyTouched.has(newPath)) {
				logger.debug(
					`Remote file move ${oldPath} → ${newPath}: skipped, path has a pending local change`
				);
				continue;
			}
			if (this.conflictQueue?.hasConflict(oldPath) || this.conflictQueue?.hasConflict(newPath)) {
				logger.debug(`Remote file move ${oldPath} → ${newPath}: skipped, pending conflict`);
				continue;
			}
			logger.info(`Remote file move detected: ${oldPath} → ${newPath} (id=${item.id})`);
			moves.push({ oldPath, newPath, item });
		}
		return moves;
	}

	/**
	 * Apply remote file moves to the local vault so the old path doesn't
	 * survive as a duplicate alongside the newly downloaded copy.
	 *
	 * Renaming in place (rather than deleting + re-downloading) keeps the
	 * local content and lets the remote pass skip the download entirely when
	 * the move was a pure rename — the tracked hash moves with the state and
	 * still matches the delta item.
	 */
	private async applyRemoteFileMoves(
		fileMoves: RemoteFileMove[],
		remoteChanges: OneDriveItem[]
	): Promise<Set<string>> {
		const adapter = this.app.vault.adapter;

		// Ids this batch deletes. Obsidian refuses to rename onto an existing
		// name, so "delete B, then rename A → B" is a common shape; when the
		// file sitting at our destination is one this same batch removes, we
		// must delete it first and then move in — not mistake it for a
		// pre-existing duplicate and trash the source instead.
		const deletedIdsInBatch = new Set<string>();
		for (const item of remoteChanges) {
			if (item.deleted && item.id) deletedIdsInBatch.add(item.id);
		}
		// Delete entries we handle here, so the planner doesn't delete the
		// file again after we've moved the survivor into its place.
		const consumedDeleteIds = new Set<string>();

		for (const { oldPath, newPath, item } of fileMoves) {
			const trackedState = this.stateManager.getFileState(oldPath);
			const oldFile = this.app.vault.getAbstractFileByPath(oldPath);
			const oldExists = oldFile instanceof TFile || (await adapter.exists(oldPath));

			if (!oldExists) {
				// Nothing local to relocate (never downloaded here, or already
				// removed). Drop the stale tracking so the remote pass treats
				// the new path as a fresh download instead of a no-op.
				logger.debug(`Remote file move ${oldPath} → ${newPath}: no local file to move`);
				this.stateManager.removeFileState(oldPath);
				continue;
			}

			// A case-only rename ("Test.md" → "test.md") is a real move, but
			// adapter.exists is case-insensitive by default and would report
			// the destination as occupied. Obsidian handles these renames, so
			// skip the occupancy check entirely.
			const caseOnlyRename = oldPath.toLowerCase() === newPath.toLowerCase();
			// `sensitive: true` so a differently-cased sibling isn't mistaken
			// for the destination.
			const destOccupied =
				!caseOnlyRename &&
				(this.app.vault.getAbstractFileByPath(newPath) !== null ||
					(await adapter.exists(newPath, true)));

			// The occupant is scheduled for deletion in this very batch —
			// remove it now so the move can land, and drop the delete entry so
			// the planner doesn't then delete what we moved in.
			const occupantState = destOccupied ? this.stateManager.getFileState(newPath) : undefined;
			const occupantId = occupantState?.oneDriveId;
			if (destOccupied && occupantId && deletedIdsInBatch.has(occupantId)) {
				logger.info(
					`Remote file move ${oldPath} → ${newPath}: destination is deleted in this batch, ` +
						`removing it first so the move can land`
				);
				try {
					await this.deleteLocalFile(newPath);
					consumedDeleteIds.add(occupantId);
				} catch (error) {
					logger.warn(
						`Failed to clear move destination ${newPath}: ${error instanceof Error ? error.message : error}`
					);
					continue;
				}
			} else if (destOccupied) {
				logger.info(
					`Remote file move ${oldPath} → ${newPath}: destination already exists locally, ` +
						`removing the stale copy at the old path`
				);
				try {
					await this.deleteLocalFile(oldPath);
				} catch (error) {
					logger.warn(
						`Failed to remove stale local copy ${oldPath}: ${error instanceof Error ? error.message : error}`
					);
					this.stateManager.removeFileState(oldPath);
				}
				continue;
			}

			const isVaultFile = oldFile instanceof TFile;
			this.eventManager.markOwnWrites([oldPath, newPath]);
			try {
				await this.ensureVaultFolders(newPath);
				if (isVaultFile) {
					await this.app.vault.rename(oldFile, newPath);
					// The rename event fires against the new path and consumes
					// that marker; the old-path one has nothing left to
					// suppress, so drop it rather than letting it swallow a
					// future event for a file the user recreates there.
					this.eventManager.removeOwnWrite(oldPath);
				} else {
					// Config files aren't in the vault index — move via adapter.
					// No vault events fire for these, so neither marker would
					// ever be consumed; the tracked state we write below is
					// what keeps the mtime scan from seeing a phantom change.
					await adapter.rename(oldPath, newPath);
					this.eventManager.removeOwnWrite(oldPath);
					this.eventManager.removeOwnWrite(newPath);
				}
			} catch (error) {
				// vault.rename can fail when the destination folder was just
				// created through the adapter and isn't in the vault index yet.
				// Fall back to an adapter-level move before giving up, so we
				// don't silently regress to leaving a duplicate behind.
				let recovered = false;
				if (isVaultFile) {
					try {
						await adapter.rename(oldPath, newPath);
						recovered = true;
						logger.info(`Remote file move ${oldPath} → ${newPath}: used adapter fallback`);
					} catch {
						// fall through to the warning below
					}
				}
				if (!recovered) {
					this.eventManager.removeOwnWrite(oldPath);
					this.eventManager.removeOwnWrite(newPath);
					logger.warn(
						`Failed to apply remote file move ${oldPath} → ${newPath}: ${error instanceof Error ? error.message : error}`
					);
					continue;
				}
				this.eventManager.removeOwnWrite(oldPath);
			}

			// Carry the tracked state across so the remote pass can compare
			// hashes at the new path (pure rename → no re-download).
			this.stateManager.removeFileState(oldPath);
			if (trackedState) {
				let localMtime = trackedState.localMtime;
				const movedFile = this.app.vault.getAbstractFileByPath(newPath);
				if (movedFile instanceof TFile) {
					localMtime = movedFile.stat.mtime;
				} else {
					try {
						const stat = await adapter.stat(newPath);
						if (stat?.mtime) localMtime = stat.mtime;
					} catch {
						// keep the previous mtime — a mismatch only costs a re-hash
					}
				}
				const itemModified = new Date(item.lastModifiedDateTime).getTime();
				const remoteHash = item.file?.hashes?.quickXorHash;
				const verifiedETag =
					remoteHash &&
					remoteHash === trackedState.remoteHash &&
					item.eTag !== trackedState.deleteAwaitingDelta?.rejectedETag
						? item.eTag
						: undefined;
				this.stateManager.setFileState(newPath, {
					...trackedState,
					path: newPath,
					localMtime,
					remoteETag: verifiedETag,
					deleteAwaitingDelta: verifiedETag
						? undefined
						: (trackedState.deleteAwaitingDelta ?? (trackedState.remoteETag ? {} : undefined)),
					// Refresh the remote timestamp, but NOT the hash — the hash
					// is what tells the planner whether this move also carried
					// a content change that still needs downloading.
					remoteModifiedTime: Number.isFinite(itemModified)
						? itemModified
						: trackedState.remoteModifiedTime,
				});
			}
			logger.info(`Applied remote file move locally: ${oldPath} → ${newPath}`);
		}

		return consumedDeleteIds;
	}

	/**
	 * After renaming a folder on OneDrive, update all tracked file states
	 * that were under the old folder path to use the new folder path.
	 * This keeps local state in sync so subsequent syncs don't create duplicates.
	 */
	private updateChildPathsAfterFolderRename(oldFolderPath: string, newFolderPath: string): void {
		const oldPrefix = oldFolderPath.endsWith('/') ? oldFolderPath : `${oldFolderPath}/`;
		const newPrefix = newFolderPath.endsWith('/') ? newFolderPath : `${newFolderPath}/`;

		// Update file states
		const childFiles = this.stateManager.getFileStatesUnderFolder(oldFolderPath);
		for (const { path, state } of childFiles) {
			const newPath = newPrefix + path.slice(oldPrefix.length);
			this.stateManager.removeFileState(path);
			this.stateManager.setFileState(newPath, {
				...state,
				path: newPath,
			});
			logger.debug(`Updated file state path: ${path} → ${newPath}`);
		}

		// Update child folder states - collect first to avoid mutating while iterating
		const folderUpdates: Array<{ id: string; oldPath: string; newPath: string }> = [];
		for (const [id, folderPath] of this.stateManager.getAllFolderStates()) {
			if (folderPath.startsWith(oldPrefix)) {
				const newPath = newPrefix + folderPath.slice(oldPrefix.length);
				folderUpdates.push({ id, oldPath: folderPath, newPath });
			}
		}
		for (const { id, oldPath, newPath } of folderUpdates) {
			this.stateManager.removeFolderState(id);
			this.stateManager.setFolderState(id, newPath);
			logger.debug(`Updated folder state path: ${oldPath} → ${newPath}`);
		}
	}

	/**
	 * Convert vault path to remote OneDrive path.
	 * For shared drives, paths are relative to the shared folder (no prefix).
	 * For non-shared full-access, paths include the remote root.
	 */
	private vaultPathToRemotePath(vaultPath: string): string {
		if (this.isSharedDrive) {
			// Paths are relative to the shared folder — buildEndpoint handles the base
			return normalizePath(vaultPath);
		}
		return toOneDrivePath(vaultPath, this.remoteRoot);
	}

	/**
	 * Convert remote OneDrive path to vault path
	 */
	private remotePathToVaultPath(item: OneDriveItem): string {
		// Short-circuit for synthesized items where we already know the path
		// (used by folder-delete expansion to avoid an unnecessary state lookup
		// per child).
		const stashed = item.__resolvedVaultPath;
		if (stashed) return stashed;

		let fullPath: string;
		if (item.parentReference?.path && item.name) {
			fullPath = `${item.parentReference.path}/${item.name}`;
		} else if (item.name) {
			fullPath = item.name;
		} else {
			// Microsoft Graph delta emits deleted items with only `id` set —
			// no name, no parentReference. Reverse-resolve via tracked state
			// so deletes from other devices actually land on this one. If the
			// id isn't in state (e.g. file was never synced through this
			// device), we have to give up: returning '' keeps existing
			// callers safe.
			if (item.id) {
				const trackedPath = this.stateManager.getPathByOneDriveId(item.id);
				if (trackedPath) return trackedPath;
			}
			return '';
		}

		// Strip OneDrive API prefixes
		fullPath = stripGraphPrefix(fullPath);
		fullPath = this.realignRemoteRoot(fullPath);

		return toVaultPath(fullPath, this.remoteRootOnDrive);
	}

	private realignRemoteRoot(fullPath: string): string {
		const normalizedPath = normalizePath(fullPath);
		const normalizedRoot = normalizePath(this.remoteRootOnDrive).replace(/\/+$/, '');
		if (isPathWithinRoot(normalizedPath, normalizedRoot)) {
			return normalizedPath;
		}

		// A sibling sharing the configured prefix is outside the root and
		// cannot supply a replacement root, even if it contains a matching segment.
		if (normalizedPath.startsWith(normalizedRoot)) {
			return normalizedPath;
		}

		const rootSegments = normalizedRoot.split('/').filter((segment) => segment.length > 0);
		const rootName = rootSegments[rootSegments.length - 1];
		if (!rootName) {
			return normalizedPath;
		}

		const pathSegments = normalizedPath.split('/');
		const rootIndex = pathSegments.indexOf(rootName, 1);
		if (rootIndex < 0) {
			return normalizedPath;
		}

		const candidateRoot = pathSegments.slice(0, rootIndex + 1).join('/');
		if (!candidateRoot || candidateRoot === normalizedRoot) {
			return normalizedPath;
		}

		logger.warn(
			`Adjusting remote root path from '${this.remoteRootOnDrive}' to '${candidateRoot}' based on delta item path`
		);
		this.remoteRootOnDrive = candidateRoot;
		return normalizedPath;
	}

	private async loadIgnoreMatchers(): Promise<IgnoreMatchers> {
		const defaults = ignore({ ignorecase: false }).add(SyncEngine.DEFAULT_IGNORE_PATTERNS);
		let patterns: string[] = [];

		try {
			const content = await this.app.vault.adapter.read('.syncIgnore');
			if (typeof content === 'string') {
				patterns = content
					.split(/\r?\n/)
					.map((line) => line.trim())
					.filter((line) => line.length > 0 && !line.startsWith('#') && !line.startsWith('!'))
					.map((line) =>
						normalizePath(line)
							.replace(/^\.\//, '')
							.replace(/^([#!])/, '\\$1')
					);
			}
		} catch {
			// Ignore missing or unreadable .syncIgnore files
		}

		const custom = ignore({ ignorecase: false }).add(patterns);
		// Exclusion order and duplicate rules cannot affect matching without negation.
		const rules = [...new Set(patterns)].sort();
		const fingerprint = hashContent(
			new TextEncoder().encode(
				JSON.stringify([
					1, // Bump when the matcher semantics change.
					SyncEngine.DEFAULT_IGNORE_PATTERNS,
					rules,
				])
			)
		);
		return { defaults, custom, fingerprint };
	}

	private shouldIgnorePath(
		path: string,
		ignoreMatchers: IgnoreMatchers,
		isFolder = false
	): boolean {
		const normalizedPath = normalizePath(path).replace(/^\/+|\/+$/g, '');
		if (!ignore.isPathValid(normalizedPath)) return false;
		// The built-in temporary patterns match only the final path component.
		const name = normalizedPath.slice(normalizedPath.lastIndexOf('/') + 1);
		const matchPath = isFolder ? normalizedPath + '/' : normalizedPath;
		return ignoreMatchers.defaults.ignores(name) || ignoreMatchers.custom.ignores(matchPath);
	}

	/**
	 * Reconcile can overwrite or delete either side. Verify paths omitted from
	 * the local inventory before treating them as absent, and abort planning
	 * if the adapter cannot distinguish an unreadable path from a missing one.
	 */
	private async gatherReconcileLocalFiles(
		remoteFiles: ReadonlyMap<string, OneDriveItem>,
		ignoreMatchers: IgnoreMatchers
	): Promise<Map<string, { mtime: number; size: number }>> {
		const inScope = (path: string) =>
			this.shouldSyncPath(path) && !this.shouldIgnorePath(path, ignoreMatchers);
		const localByPath = new Map<string, { mtime: number; size: number }>(
			this.app.vault
				.getFiles()
				.filter((file) => isVaultRelativePath(file.path) && inScope(file.path))
				.map((file) => [file.path, { mtime: file.stat.mtime, size: file.stat.size }])
		);
		const adapter = this.app.vault.adapter;
		const configPaths = await getAllSyncableConfigPaths(
			this.configDir,
			adapter,
			(path) => this.shouldSyncPath(path),
			this.getAdditionalSyncFolders()
		);
		for (const path of new Set([...configPaths.filter(inScope), ...remoteFiles.keys()])) {
			if (localByPath.has(path)) continue;
			const stat = await adapter.stat(path);
			if (stat?.type !== 'file') continue;
			// A case-insensitive stat can report the same file under two names.
			// Stop before planning a delete and transfer for that physical file.
			if (remoteFiles.has(path) && !(await adapter.exists(path, true))) {
				throw new Error(
					`Cannot reconcile because the local path does not exactly match the cloud path: ${path}`
				);
			}
			localByPath.set(path, { mtime: stat.mtime, size: stat.size });
		}
		return localByPath;
	}

	/** Use current OneDrive paths and metadata when retrying an authoritative transfer. */
	private async planReconcileRetries(ignoreMatchers: IgnoreMatchers): Promise<{
		retries: ReconcileOperation[];
		attemptedPaths: Set<string>;
	}> {
		// A waiting manual conflict owns this path until resolution. Leave its
		// reconcile retry pending and let the normal planner retain newer deltas.
		const pending = this.stateManager
			.getPendingReconcileOperations()
			.filter(
				({ path, direction }) =>
					!this.conflictQueue?.hasConflict(path) &&
					this.shouldSyncPath(path) &&
					!this.shouldIgnorePath(path, ignoreMatchers) &&
					(!this.isPullOnlyMode() || direction === SyncDirection.DOWNLOAD)
			);
		const attemptedPaths = new Set(pending.map(({ path }) => path));
		const retries: ReconcileOperation[] = [];
		if (pending.length === 0) return { retries, attemptedPaths };

		const remoteByPath = new Map<string, OneDriveItem>();
		if (pending.some(({ direction }) => direction !== SyncDirection.UPLOAD)) {
			for (const item of await this.oneDriveClient.listAllItems(this.remoteRoot)) {
				const path = this.remotePathToVaultPath(item);
				if (attemptedPaths.has(path)) remoteByPath.set(path, item);
			}
		}
		for (const operation of pending) {
			const { path, direction } = operation;
			const remote = remoteByPath.get(path);
			const local = this.app.vault.getAbstractFileByPath(path);
			const stat = local ? undefined : await this.app.vault.adapter.stat(path);
			const localFile = local instanceof TFile || stat?.type === 'file';
			if (direction === SyncDirection.DOWNLOAD) {
				// A folder at this path must never be trashed as a file retry.
				if (local instanceof TFolder || stat?.type === 'folder' || remote?.folder) continue;
				retries.push({
					path,
					direction,
					remoteState: remote && this.itemToFileState(remote),
					expectedLocalStat:
						operation.expectedLocalStat === undefined
							? await this.getLocalFileStat(path, local)
							: operation.expectedLocalStat,
				});
			} else if (direction === SyncDirection.UPLOAD) {
				if (localFile) retries.push(operation);
			} else if (!localFile && remote?.id === operation.deleteRemoteId && !remote.folder) {
				// Delete only the item the reconcile planned to delete at this path.
				retries.push(operation);
			}
		}
		return { retries, attemptedPaths };
	}

	private finishReconcileRetries(attemptedPaths: ReadonlySet<string>, failedPaths: string[]): void {
		if (attemptedPaths.size === 0) return;
		const failed = new Set(failedPaths);
		this.stateManager.setPendingReconcileOperations(
			this.stateManager
				.getPendingReconcileOperations()
				.filter(({ path }) => !attemptedPaths.has(path) || failed.has(path))
		);
	}

	private async executeReconcileOperations(
		operations: ReconcileOperation[],
		fileStates: Map<string, FileState>,
		remoteFiles: ReadonlyMap<string, OneDriveItem>,
		progress: ProgressFn
	): Promise<number> {
		let failures: SyncOperationFailure[] = [];
		if (operations.length > 0) {
			let completed = 0;
			progress(t('progress.files', { completed, total: operations.length }));
			const progressNotice = new ProgressNotice(t('progress.reconciling'), operations.length);
			const updateProgress = () => {
				completed++;
				progress(t('progress.files', { completed, total: operations.length }));
				progressNotice.update(completed, t('progress.reconciling'));
			};
			try {
				failures = await this.executeOperations(
					operations,
					{
						setFileState: (path, state) => {
							fileStates.set(path, state);
						},
						removeFileState: (path) => {
							fileStates.delete(path);
						},
					},
					updateProgress,
					updateProgress
				);
			} finally {
				progressNotice.hide();
				progress(undefined);
			}
		}

		const failedPaths = new Set(failures.map(({ operation }) => operation.path));
		const trackedIds = new Set(Array.from(fileStates.values(), ({ oneDriveId }) => oneDriveId));
		for (const path of failedPaths) {
			const previous = this.stateManager.getFileState(path);
			if (!previous) continue;
			// A successful operation may already have tracked this ID at its new path.
			fileStates.set(
				path,
				trackedIds.has(previous.oneDriveId) ? { ...previous, oneDriveId: undefined } : previous
			);
		}
		this.stateManager.replaceFileStates(fileStates);
		this.rememberReconcileExclusions();
		const stalePaths = new Set(
			failures
				.filter(({ error }) => error instanceof TransferVersionChangedError)
				.map(({ operation }) => operation.path)
		);
		const pendingItems: PendingRemoteItem[] = [];
		for (const path of stalePaths) {
			const item = remoteFiles.get(path);
			if (!item) continue;
			const pending = { ...item, __resolvedVaultPath: path, retryScopeComparison: true };
			delete pending['@microsoft.graph.downloadUrl'];
			pendingItems.push(pending);
		}
		this.stateManager.setPendingRemoteItems(pendingItems);
		this.stateManager.setPendingReconcileOperations(
			operations.filter(({ path }) => failedPaths.has(path) && !stalePaths.has(path))
		);
		if (stalePaths.size) this.resetTransferDelta();
		if (failures.length > 0) {
			// Events queued before reconcile describe the old local state.
			this.eventManager.removeDirtyPaths([
				...fileStates.keys(),
				...operations.map(({ path }) => path),
			]);
		}
		return failures.length;
	}

	/**
	 * Reconcile the local vault from a full cloud listing. Treats cloud as
	 * authoritative: any local file not present in cloud is deleted; any
	 * cloud file not present locally is downloaded; size mismatches are
	 * downloaded too. Use this to recover from delta collapse, files that
	 * predate plugin installation, or any drift that Reset Sync Token
	 * can't fix (Reset is upload-biased — it re-uploads local-only files).
	 *
	 * Destructive deletes are gated by the same large-delete confirmation
	 * modal used by normal sync.
	 */
	async reconcileFromCloud(): Promise<ReconcileResult> {
		return this.withReconcileScopeSnapshot(() => this.runReconcileFromCloud());
	}

	private async runReconcileFromCloud(): Promise<ReconcileResult> {
		logger.info('Starting reconcile-from-cloud operation');
		const progress = (msg: string | undefined) => {
			try {
				this.onProgress?.(msg);
			} catch {
				// progress reporting must never break sync
			}
		};

		try {
			progress(t('progress.listingCloud'));
			new Notice(t('notices.reconcile.listing'), 6000);
			const ignoreMatchers = await this.loadIgnoreMatchers();

			// 1. Enumerate the entire remote vault. listAllItems recurses
			// /children — it returns files AND folders. We only want files
			// for diffing.
			const allRemoteItems = await this.oneDriveClient.listAllItems(this.remoteRoot);
			logger.info(`Reconcile: enumerated ${allRemoteItems.length} remote items`);

			// 2. Build vaultPath -> OneDriveItem map for everything we'd sync.
			const remoteFiles = new Map<string, OneDriveItem>();
			for (const item of allRemoteItems) {
				const vaultPath = this.remotePathToVaultPath(item);
				if (!vaultPath) continue;
				if (item.folder) continue;
				if (!this.shouldSyncPath(vaultPath)) continue;
				if (this.shouldIgnorePath(vaultPath, ignoreMatchers)) continue;
				remoteFiles.set(vaultPath, item);
			}

			const localByPath = await this.gatherReconcileLocalFiles(remoteFiles, ignoreMatchers);

			// 4. Plan operations and tracked-state updates.
			const matchingFileStates = new Map<string, FileState>();
			const operations: ReconcileOperation[] = [];
			const localOnly: string[] = [];
			const remoteOnly: string[] = [];
			const sizeMismatch: string[] = [];

			for (const [path] of localByPath) {
				if (!remoteFiles.has(path)) {
					localOnly.push(path);
					// Encoded as a remote→local delete (download direction, no remoteState).
					operations.push({
						path,
						direction: SyncDirection.DOWNLOAD,
						remoteState: undefined,
					});
				}
			}

			for (const [path, item] of remoteFiles) {
				const local = localByPath.get(path);
				if (!local) {
					remoteOnly.push(path);
					operations.push({
						path,
						direction: SyncDirection.DOWNLOAD,
						expectedLocalStat: null,
						remoteState: this.itemToFileState(item),
					});
				} else {
					const remoteSize = item.size || 0;
					// Same-size files are verified via sha1 when the remote item
					// carries a hash; without one we assume same content.
					const contentMatches =
						local.size === remoteSize ? await this.localContentMatchesRemote(path, item) : false;
					if (contentMatches === false) {
						sizeMismatch.push(path);
						operations.push({
							path,
							direction: SyncDirection.DOWNLOAD,
							expectedLocalStat: local,
							remoteState: this.itemToFileState(item),
						});
					} else {
						// Stage the state refresh for files that match or lack a comparable hash.
						matchingFileStates.set(path, this.itemToFileState(item));
					}
				}
			}

			logger.info(
				`Reconcile plan: ${operations.length} operations ` +
					`(localOnly=${localOnly.length} deletes, remoteOnly=${remoteOnly.length} downloads, sizeMismatch=${sizeMismatch.length} re-downloads)`
			);

			// Confirm the complete plan before applying file or tracked-state changes.
			if (operations.length > 0 && this.largeDeleteWarningHandler) {
				const decision = await this.largeDeleteWarningHandler({
					localDeleteCount: localOnly.length,
					remoteDeleteCount: 0,
					sampleLocalDeletes: localOnly.slice(0, 10),
					sampleRemoteDeletes: [],
					reconcile: {
						direction: 'from-cloud',
						addCount: remoteOnly.length,
						replaceCount: sizeMismatch.length,
						sampleAdds: remoteOnly.slice(0, 10),
						sampleReplacements: sizeMismatch.slice(0, 10),
					},
				});
				if (decision !== 'proceed') {
					logger.info(`Reconcile cancelled by user (${operations.length} ops aborted)`);
					new Notice(t('notices.reconcile.cancelled'));
					return 'cancelled';
				}
			}

			const failed = await this.executeReconcileOperations(
				operations,
				matchingFileStates,
				remoteFiles,
				progress
			);
			if (failed > 0) {
				throw new Error(`Reconcile failed for ${failed} operation(s)`);
			}
			if (operations.length === 0) {
				logger.info('Reconcile: nothing to do');
				new Notice(t('notices.reconcile.alreadyInSync'));
				return 'completed';
			}

			// 7. Local file event listeners may have queued dirty entries while
			// we were downloading. Clear them — we just authoritatively synced
			// from cloud, anything pending is stale.
			this.eventManager.clearDirtyFiles();

			// 8. Advance delta cursors so the next normal sync starts clean.
			progress(t('progress.advancingDeltaCursor'));
			try {
				const shouldSyncObsidianScope = this.hasConfigScope();
				// The two delta streams are independent — fetch them in parallel
				const [newDelta, newObs] = await Promise.all([
					this.oneDriveClient.getDelta(undefined, this.remoteRoot),
					shouldSyncObsidianScope
						? this.oneDriveClient.getDelta(undefined, this.remoteRoot, this.configDir)
						: Promise.resolve(undefined),
				]);
				this.stateManager.setDeltaLink(newDelta.deltaLink, true);
				if (newObs) {
					this.stateManager.setObsidianDeltaLink(newObs.deltaLink);
				}
			} catch (error) {
				logger.warn(
					'Reconcile: failed to advance delta cursor; next sync will re-enumerate via delta:',
					error
				);
			}

			this.stateManager.setLastSyncTime(Date.now());
			logger.info(`Reconcile from cloud complete: ${operations.length} operations executed`);
			new Notice(
				t('notices.reconcile.complete', {
					downloaded: remoteOnly.length,
					deleted: localOnly.length,
					refreshed: sizeMismatch.length,
				})
			);
			return 'completed';
		} catch (error) {
			logger.error('Reconcile from cloud failed:', error);
			new Notice(t('notices.reconcile.failed', { message: String(error) }));
			throw error;
		}
	}

	/**
	 * Reconcile OneDrive from the local vault. Treats the local vault as
	 * authoritative: any cloud file not present locally is deleted; any
	 * local file not present in the cloud is uploaded; size mismatches are
	 * re-uploaded (local wins). This is the inverse of reconcileFromCloud —
	 * use it to recover from cloud-side corruption/drift, a bad sync, or
	 * after restoring a local backup that should overwrite what's on
	 * OneDrive. See issue #165.
	 *
	 * Destructive deletes (on the cloud side) are gated by the same
	 * large-delete confirmation modal used by normal sync.
	 */
	async reconcileToCloud(): Promise<ReconcileResult> {
		return this.withReconcileScopeSnapshot(() => this.runReconcileToCloud());
	}

	private async runReconcileToCloud(): Promise<ReconcileResult> {
		logger.info('Starting reconcile-to-cloud operation');
		const progress = (msg: string | undefined) => {
			try {
				this.onProgress?.(msg);
			} catch {
				// progress reporting must never break sync
			}
		};

		try {
			progress(t('progress.listingCloud'));
			new Notice(t('notices.reconcileToCloud.listing'), 6000);
			const ignoreMatchers = await this.loadIgnoreMatchers();

			// 1. Enumerate the entire remote vault. listAllItems recurses
			// /children — it returns files AND folders. We only want files
			// for diffing.
			const allRemoteItems = await this.oneDriveClient.listAllItems(this.remoteRoot);
			logger.info(`Reconcile-to-cloud: enumerated ${allRemoteItems.length} remote items`);

			// 2. Build vaultPath -> OneDriveItem map for everything we'd sync.
			const remoteFiles = new Map<string, OneDriveItem>();
			for (const item of allRemoteItems) {
				const vaultPath = this.remotePathToVaultPath(item);
				if (!vaultPath) continue;
				if (item.folder) continue;
				if (!this.shouldSyncPath(vaultPath)) continue;
				if (this.shouldIgnorePath(vaultPath, ignoreMatchers)) continue;
				remoteFiles.set(vaultPath, item);
			}

			const localByPath = await this.gatherReconcileLocalFiles(remoteFiles, ignoreMatchers);

			// 4. Plan operations and tracked-state updates.
			const matchingFileStates = new Map<string, FileState>();
			const operations: ReconcileOperation[] = [];
			const localOnly: string[] = [];
			const remoteOnly: string[] = [];
			const sizeMismatch: string[] = [];

			for (const [path] of localByPath) {
				if (!remoteFiles.has(path)) {
					localOnly.push(path);
					// Local-only file — upload it.
					operations.push({
						path,
						direction: SyncDirection.UPLOAD,
					});
				}
			}

			for (const [path, item] of remoteFiles) {
				const local = localByPath.get(path);
				if (!local) {
					remoteOnly.push(path);
					// Remote-only file — delete it from the cloud.
					operations.push({
						path,
						direction: SyncDirection.DELETE_REMOTE,
						deleteRemoteId: item.id,
					});
				} else {
					const remoteSize = item.size || 0;
					// Same-size files are verified via sha1 when the remote item
					// carries a hash; without one we assume same content.
					const contentMatches =
						local.size === remoteSize ? await this.localContentMatchesRemote(path, item) : false;
					if (contentMatches === false) {
						sizeMismatch.push(path);
						operations.push({
							path,
							direction: SyncDirection.UPLOAD,
							remoteState: this.itemToFileState(item),
						});
					} else {
						// Stage the state refresh for files that match or lack a comparable hash.
						matchingFileStates.set(path, this.itemToFileState(item));
					}
				}
			}

			logger.info(
				`Reconcile-to-cloud plan: ${operations.length} operations ` +
					`(localOnly=${localOnly.length} uploads, remoteOnly=${remoteOnly.length} deletes, sizeMismatch=${sizeMismatch.length} re-uploads)`
			);

			// Confirm the complete plan before applying file or tracked-state changes.
			if (operations.length > 0 && this.largeDeleteWarningHandler) {
				const decision = await this.largeDeleteWarningHandler({
					localDeleteCount: 0,
					remoteDeleteCount: remoteOnly.length,
					sampleLocalDeletes: [],
					sampleRemoteDeletes: remoteOnly.slice(0, 10),
					reconcile: {
						direction: 'to-cloud',
						addCount: localOnly.length,
						replaceCount: sizeMismatch.length,
						sampleAdds: localOnly.slice(0, 10),
						sampleReplacements: sizeMismatch.slice(0, 10),
					},
				});
				if (decision !== 'proceed') {
					logger.info(`Reconcile-to-cloud cancelled by user (${operations.length} ops aborted)`);
					new Notice(t('notices.reconcileToCloud.cancelled'));
					return 'cancelled';
				}
			}

			const failed = await this.executeReconcileOperations(
				operations,
				matchingFileStates,
				remoteFiles,
				progress
			);
			if (failed > 0) {
				throw new Error(`Reconcile-to-cloud failed for ${failed} operation(s)`);
			}
			if (operations.length === 0) {
				logger.info('Reconcile-to-cloud: nothing to do');
				new Notice(t('notices.reconcileToCloud.alreadyInSync'));
				return 'completed';
			}

			// 7. Local file event listeners may have queued dirty entries while
			// we were uploading. Clear them — we just authoritatively synced
			// to cloud, anything pending is stale.
			this.eventManager.clearDirtyFiles();

			// 8. Advance delta cursors so the next normal sync starts clean.
			progress(t('progress.advancingDeltaCursor'));
			try {
				const shouldSyncObsidianScope = this.hasConfigScope();
				// The two delta streams are independent — fetch them in parallel
				const [newDelta, newObs] = await Promise.all([
					this.oneDriveClient.getDelta(undefined, this.remoteRoot),
					shouldSyncObsidianScope
						? this.oneDriveClient.getDelta(undefined, this.remoteRoot, this.configDir)
						: Promise.resolve(undefined),
				]);
				this.stateManager.setDeltaLink(newDelta.deltaLink, true);
				if (newObs) {
					this.stateManager.setObsidianDeltaLink(newObs.deltaLink);
				}
			} catch (error) {
				logger.warn(
					'Reconcile-to-cloud: failed to advance delta cursor; next sync will re-enumerate via delta:',
					error
				);
			}

			this.stateManager.setLastSyncTime(Date.now());
			logger.info(`Reconcile to cloud complete: ${operations.length} operations executed`);
			new Notice(
				t('notices.reconcileToCloud.complete', {
					uploaded: localOnly.length,
					deleted: remoteOnly.length,
					refreshed: sizeMismatch.length,
				})
			);
			return 'completed';
		} catch (error) {
			logger.error('Reconcile to cloud failed:', error);
			new Notice(t('notices.reconcileToCloud.failed', { message: String(error) }));
			throw error;
		}
	}
}
