import type { DeviceSyncFilter } from './utils/pathUtils';
/**
 * TypeScript interfaces and types for the OneDrive sync plugin
 */

// ============================================================================
// Authentication Types
// ============================================================================

export interface DeviceCodeResponse {
	device_code: string;
	user_code: string;
	verification_uri: string;
	expires_in: number;
	interval: number;
	message?: string;
}

export interface TokenResponse {
	access_token: string;
	token_type: string;
	expires_in: number;
	scope: string;
	refresh_token?: string;
}

export interface StoredTokens {
	accessToken: string;
	refreshToken: string;
	expiresAt: number; // Unix timestamp in milliseconds
	expiresIn: number; // Duration in seconds
}

// ============================================================================
// OneDrive API Types
// ============================================================================

export interface OneDriveItem {
	id: string;
	name: string;
	eTag?: string;
	size?: number;
	folder?: {
		childCount: number;
	};
	file?: {
		mimeType: string;
		hashes?: {
			sha1Hash?: string;
			quickXorHash?: string;
		};
	};
	deleted?: {
		state: string;
	};
	lastModifiedDateTime: string;
	createdDateTime: string;
	'@microsoft.graph.downloadUrl'?: string;
	parentReference?: {
		id: string;
		path: string;
		driveId?: string;
	};
	remoteItem?: {
		id: string;
		name: string;
		folder?: { childCount: number };
		parentReference: {
			driveId: string;
			id?: string;
			path?: string;
		};
	};
	__resolvedVaultPath?: string;
}

export interface PendingRemoteItem extends OneDriveItem {
	__resolvedVaultPath: string;
	retryScopeComparison?: boolean;
	localStat?: { mtime: number; size: number };
}

export interface OneDriveUploadSession {
	uploadUrl: string;
	expirationDateTime: string;
	nextExpectedRanges?: string[];
}

export interface OneDriveUser {
	displayName: string;
	mail?: string;
	userPrincipalName: string;
	id: string;
}

// ============================================================================
// Sync Types
// ============================================================================

export type ConfigSyncToggles = Pick<
	PluginSettings,
	'syncPluginManifests' | 'syncAppSettings' | 'syncCssSnippets' | 'syncBookmarks' | 'syncPluginData'
>;

export interface SyncScope extends DeviceSyncFilter {
	config?: Partial<ConfigSyncToggles>;
}

export interface SyncState {
	lastSyncTime: number; // Unix timestamp in milliseconds
	fileStates: Map<string, FileState>;
	folderStates: Map<string, string>; // OneDrive folder id → vault path. Needed
	// so that folder-delete delta entries (which arrive with id only — no name,
	// no parentReference) can be reverse-resolved to a path and expanded into
	// per-file deletes for everything we know was beneath that folder.
	deltaLink?: string; // OneDrive delta API cursor
	deltaLinkScoped?: boolean; // true when deltaLink was produced by the scoped
	// app-folder query (issue #97). Legacy tokens minted before the fix lack this
	// and are tossed once so a fresh, subfolder-scoped cursor replaces them.
	pendingRemoteItems?: PendingRemoteItem[]; // Delta items whose remote work failed
	pendingReconcileOperations?: ReconcileOperation[];
	obsidianDeltaLink?: string; // Separate delta cursor for .obsidian scope
	// Scope used to detect paths entering sync on this device.
	deviceSyncScope?: SyncScope;
	ignoreRulesFingerprint?: string;
}

export interface FileState {
	path: string;
	localMtime: number; // from Obsidian file.stat.mtime
	remoteHash: string; // quickXorHash from OneDrive
	size: number;
	remoteModifiedTime: number;
	oneDriveId?: string;
	localContentHash?: string; // hex hash of local content, used to confirm mtime-only changes
	/** OneDrive version associated with the tracked remote state. */
	remoteETag?: string;
	/** A delete needs fresh delta evidence before it can use a new precondition. */
	deleteAwaitingDelta?: { rejectedETag?: string };
}

export enum LocalChangeType {
	MODIFY = 'modify',
	CREATE = 'create',
	DELETE = 'delete',
	RENAME = 'rename',
	FOLDER_CREATE = 'folder-create',
	FOLDER_DELETE = 'folder-delete',
	FOLDER_RENAME = 'folder-rename',
}

export interface LocalChange {
	path: string;
	type: LocalChangeType;
	oldPath?: string; // for renames
}

export interface DeltaResponse {
	resynced?: boolean; // An expired cursor was replaced with a full listing
	items: OneDriveItem[];
	deltaLink: string;
}

export enum SyncDirection {
	UPLOAD = 'upload',
	DELETE_REMOTE = 'delete_remote',
	DOWNLOAD = 'download',
	SKIP = 'skip',
	CONFLICT = 'conflict',
	MOVE = 'move', // Atomic move/rename using OneDrive PATCH API
}

type LocalFileSnapshot = { mtime: number; size: number };

export type ReconcileOperation = { path: string } & (
	| {
			direction: SyncDirection.DOWNLOAD;
			remoteState?: FileState;
			expectedLocalStat?: LocalFileSnapshot | null;
	  }
	| { direction: SyncDirection.UPLOAD; remoteState?: FileState }
	| { direction: SyncDirection.DELETE_REMOTE; deleteRemoteId: string }
);

export type SyncOperation = {
	path: string;
} & (
	| { direction: SyncDirection.DELETE_REMOTE; deleteRemoteId: string; deleteRemoteETag?: string }
	| { direction: Exclude<SyncDirection, SyncDirection.DELETE_REMOTE>; deleteRemoteId?: never }
) & {
		localState?: FileState;
		remoteState?: FileState;
		// For MOVE operations: the OneDrive ID of the item to move
		moveFromId?: string;
		moveWithRemoteChange?: boolean;
		/**
		 * True when this DOWNLOAD writes a CREATE_DUPLICATE conflict copy to a new
		 * dated path. Such a copy has no remote counterpart of its own yet, so it
		 * must NOT inherit the base item's oneDriveId — two paths sharing one id
		 * corrupts every id-keyed inference we make (issues #177, #178).
		 */
		isConflictCopy?: boolean;
		/** Restore a deleted file only while its local path is still absent. */
		restoreDeletedFile?: boolean;
		/** Local version authorized for download replacement. Null requires an absent path. */
		expectedLocalStat?: LocalFileSnapshot | null;
		/** Conflict copy that must be written before uploading an untracked local file. */
		preserveRemoteCopyAt?: string;
	};

interface ReconcilePreview {
	direction: 'from-cloud' | 'to-cloud';
	addCount: number;
	replaceCount: number;
	sampleAdds: string[];
	sampleReplacements: string[];
}

export type LargeDeleteWarningInfo = {
	localDeleteCount: number; // files about to be deleted from the local vault (driven by remote)
	remoteDeleteCount: number; // files about to be deleted from OneDrive (driven by local)
	sampleLocalDeletes: string[]; // up to 10 example paths
	sampleRemoteDeletes: string[]; // up to 10 example paths
} & ({ threshold: number; reconcile?: never } | { reconcile: ReconcilePreview });

export type LargeDeleteDecision = 'proceed' | 'cancel' | 'disable';

export type LargeDeleteWarningHandler = (
	info: LargeDeleteWarningInfo
) => Promise<LargeDeleteDecision>;

/**
 * Minimal interface for ConflictQueue used by SyncEngine.
 * Avoids circular import with the full ConflictQueue class.
 */
export interface SyncEngineConflictQueue {
	setSyncInProgress(inProgress: boolean): void;
	refreshIncoming(
		item: PendingRemoteItem,
		download: (id: string) => Promise<ArrayBuffer>
	): Promise<void>;
	/** Check if a conflict exists for the given path */
	hasConflict(path: string): boolean;
	/** Add a new conflict to the queue */
	add(
		path: string,
		localContent: ArrayBuffer,
		remoteContent: ArrayBuffer,
		localMtime: number,
		remoteMtime: number,
		remoteId: string,
		remoteHash: string,
		remoteETag?: string
	): Promise<ConflictEntry>;
}

/**
 * On-screen notification verbosity.
 *  - 'all'    — show all notices, including happy-path progress/completion
 *  - 'errors' — only show errors, conflicts, and safety warnings
 *  - 'off'    — suppress all sync notices
 */
export type NotificationLevel = 'all' | 'errors' | 'off';

/**
 * Optional configuration for SyncEngine.
 * Core dependencies (app, fileOps, client, etc.) are required positionally;
 * these options control behavior and callbacks.
 */
export interface SyncEngineOptions {
	/** Remote folder path for uploads (empty for root) */
	remoteRoot?: string;
	/** Full path on the remote drive for delta path stripping (shared drives) */
	remoteRootOnDrive?: string;
	/**
	 * Queue for manual conflict resolution.
	 * Accepts the ConflictQueue class from sync/conflictQueue.ts.
	 * Uses a minimal interface to avoid circular imports.
	 */
	conflictQueue?: SyncEngineConflictQueue;
	/** Decide scope from the engine's supplied snapshot instead of live settings. */
	shouldSyncPath?: (path: string, scope?: SyncScope) => boolean;
	/** Returns the threshold for large delete warnings (0 = disabled) */
	getLargeDeleteThreshold?: () => number;
	/** Handler called when large delete threshold is exceeded */
	largeDeleteWarningHandler?: LargeDeleteWarningHandler;
	/** Callback for sync progress updates */
	onProgress?: (message: string | undefined) => void;
	/** Returns the on-screen notification verbosity level (defaults to 'all') */
	getNotificationLevel?: () => NotificationLevel;
	/** Plugin version for User-Agent headers */
	pluginVersion?: string;
	/** Reads the max concurrent upload/download operations before each batch. */
	getMaxConcurrentOperations?: () => number;
	/**
	 * Returns true if atomic PATCH moves should be used instead of
	 * delete+upload. A getter, not a snapshot: the user can toggle this in
	 * settings while the engine is alive, and reading it per-sync means the
	 * change takes effect on the next sync rather than after a reload.
	 */
	useAtomicMoves?: () => boolean;
	/** Returns true if pull-only mode is enabled */
	isPullOnlyMode?: () => boolean;
	/**
	 * Extra hidden vault-relative folders to sync, e.g. `.claude`. Ignored
	 * when `getDeviceSyncFilter` is given (its includeHiddenFolders wins).
	 */
	getAdditionalSyncFolders?: () => string[];
	/** This device's include/exclude filter (lives in never-synced data.json). */
	getDeviceSyncFilter?: () => DeviceSyncFilter;
	/** Reads the config-file opt-ins at the start of each run. */
	getConfigSyncToggles?: () => ConfigSyncToggles;
	/**
	 * True when running in app-folder mode. Used to detect and retire a legacy,
	 * unscoped app-folder delta cursor that could return sibling vaults' files
	 * (issue #97). Full-access/shared cursors were always scoped.
	 */
	isAppFolder?: boolean;
}

export enum ConflictResolutionStrategy {
	LAST_WRITE_WINS = 'last-write-wins',
	CREATE_DUPLICATE = 'create-duplicate',
	MANUAL = 'manual',
}

export interface ConflictInfo {
	path: string;
	localModifiedTime: number;
	remoteModifiedTime: number;
	localSize: number;
	remoteSize: number;
}

// ============================================================================
// Conflict Queue Types
// ============================================================================

export enum ConflictResolution {
	ACCEPT_CURRENT = 'accept-current',
	ACCEPT_INCOMING = 'accept-incoming',
	ACCEPT_BOTH = 'accept-both',
}

export interface ConflictEntry {
	id: string;
	path: string;
	localModifiedTime: number;
	remoteModifiedTime: number;
	localSize: number;
	remoteSize: number;
	remoteOneDriveId: string;
	remoteHash: string;
	remoteETag?: string;
	incomingFile?: 'incoming' | 'incoming-next';
	createdAt: number;
	isTextFile: boolean;
}

export interface PersistedConflictQueue {
	entries: ConflictEntry[];
}

// ============================================================================
// Plugin Settings Types
// ============================================================================

export enum OneDriveAccessMode {
	APP_FOLDER = 'app-folder', // Secure, isolated folder
	FULL_ACCESS = 'full-access', // Access to all OneDrive files
}

/**
 * Which Microsoft identity authority to sign in against.
 * - `personal`: consumer Microsoft account (`/consumers/`)
 * - `work-school`: any Entra ID work or school account (`/organizations/`)
 * - `tenant`: one named Entra ID tenant (`/{tenantId}/`)
 */
export type AccountType = 'personal' | 'work-school' | 'tenant';

/** Experimental settings — performance tuning and unstable features */
export interface ExperimentalSettings {
	skipFolderChecks: boolean; // Skip folder existence checks before uploads (OneDrive auto-creates)
	maxConcurrentOperations: number; // Max parallel sync operations (uploads/downloads)
	useAtomicMoves: boolean; // Use OneDrive's PATCH API for moves instead of delete+upload
	pullOnlyMode: boolean; // Pull-only sync: download remote changes but never upload local changes
}

export const DEFAULT_EXPERIMENTAL_SETTINGS: ExperimentalSettings = {
	skipFolderChecks: true, // Default ON — relies on OneDrive auto-creating folders
	maxConcurrentOperations: 4, // Conservative default
	useAtomicMoves: true, // Default ON — atomic moves are more efficient and avoid duplicates
	pullOnlyMode: false, // Default OFF — bidirectional sync is the normal behavior
};

export interface PluginSettings {
	// Authentication
	accountType: AccountType;
	tenantId?: string; // Required when accountType is 'tenant'
	useCustomClientId: boolean;
	customClientId?: string;
	tokens?: StoredTokens;
	connectedUser?: OneDriveUser;

	// Access mode
	accessMode: OneDriveAccessMode; // App Folder (default) or Full Access

	// Sync configuration
	syncInterval: number; // Minutes (0 = periodic sync disabled)
	syncOnFileChange: boolean; // Trigger sync automatically when files are modified
	fileChangeSyncDelay: number; // Seconds of quiet after the last change before an auto-sync fires
	conflictResolution: ConflictResolutionStrategy;
	startupSyncDelay: number; // Seconds (0 = disabled, 1, 10, 30)
	syncAppSettings: boolean; // Opt-in sync for Obsidian app settings (app.json, appearance.json, hotkeys.json)
	syncPluginManifests: boolean; // Opt-in sync for selected Obsidian plugin manifest files and binaries
	syncPluginData: boolean; // Opt-in sync for plugin data.json files (except this plugin's own data)
	syncCssSnippets: boolean; // Opt-in sync for CSS snippets in .obsidian/snippets/
	syncBookmarks: boolean; // Opt-in sync for Obsidian bookmarks (.obsidian/bookmarks.json)
	excludedSyncFolders: string[]; // Vault-relative folders excluded on this device
	additionalSyncFolders: string[]; // Extra hidden vault-relative folders to sync (e.g. .claude)
	syncState?: {
		lastSyncTime: number;
		fileStates: Array<[string, FileState]>;
		deltaLink?: string;
		obsidianDeltaLink?: string;
		pendingRemoteItems?: SyncState['pendingRemoteItems'];
		pendingReconcileOperations?: SyncState['pendingReconcileOperations'];
		deviceSyncScope?: SyncState['deviceSyncScope'];
		ignoreRulesFingerprint?: string;
	};
	conflictQueue?: PersistedConflictQueue;

	// Advanced
	remotePath?: string; // Custom path (only used with Full Access mode)
	appFolderSubpath?: string; // Subfolder within App Folder for multi-vault isolation
	appFolderSubpathConfirmed?: boolean; // Require explicit subfolder/root confirmation before first App Folder sync
	remoteDriveId?: string; // Drive ID for shared/mounted folders
	remoteItemId?: string; // Item ID of the root folder on the remote drive
	remoteRootName?: string; // Display name of the root folder on the remote drive
	remoteRootPath?: string; // Full path of the folder on the remote drive (e.g. /Documents/ObsidianVaults/JeffBrain)
	remoteRelativePathInShared?: string; // Path from the shared root to the selected vault folder
	logLevel: 'off' | 'error' | 'warn' | 'info' | 'debug';
	notificationLevel: NotificationLevel; // On-screen notice verbosity: all, errors only, or off
	largeDeleteThreshold: number; // Warn if a sync would delete more than this many files (0 = disabled)

	// Experimental
	experimental?: ExperimentalSettings;
}

export const DEFAULT_SETTINGS: PluginSettings = {
	// Authentication
	accountType: 'personal',
	tenantId: undefined,
	useCustomClientId: false,
	customClientId: undefined,
	tokens: undefined,
	connectedUser: undefined,

	// Access mode
	accessMode: OneDriveAccessMode.APP_FOLDER, // Default to secure mode

	// Sync configuration
	syncInterval: 5, // Poll every 5 minutes
	syncOnFileChange: true,
	fileChangeSyncDelay: 3,
	conflictResolution: ConflictResolutionStrategy.LAST_WRITE_WINS,
	startupSyncDelay: 10, // 10 seconds default
	syncAppSettings: false,
	syncPluginManifests: false,
	syncPluginData: false,
	syncCssSnippets: false,
	syncBookmarks: false,
	additionalSyncFolders: [],
	excludedSyncFolders: [],
	syncState: undefined,
	conflictQueue: undefined,

	// Advanced
	remotePath: undefined, // Only used with Full Access mode
	appFolderSubpath: undefined, // Subfolder within App Folder (empty = root)
	appFolderSubpathConfirmed: false, // Must be explicitly confirmed on first App Folder setup
	logLevel: 'off',
	notificationLevel: 'all',
	largeDeleteThreshold: 25,

	// Experimental — defaults applied via DEFAULT_EXPERIMENTAL_SETTINGS in main.ts
	experimental: undefined,
};

// ============================================================================
// Error Types
// ============================================================================

export class OneDriveError extends Error {
	constructor(
		message: string,
		public code?: string,
		public statusCode?: number,
		public retryAfter?: number
	) {
		super(message);
		this.name = 'OneDriveError';
	}
}

export class AuthenticationError extends OneDriveError {
	constructor(message: string, code?: string) {
		super(message, code, 401);
		this.name = 'AuthenticationError';
	}
}

export class RateLimitError extends OneDriveError {
	constructor(message: string, retryAfter?: number) {
		super(message, 'rate_limit', 429, retryAfter);
		this.name = 'RateLimitError';
	}
}

export class SyncError extends Error {
	constructor(
		message: string,
		public path?: string,
		public operation?: string
	) {
		super(message);
		this.name = 'SyncError';
	}
}
