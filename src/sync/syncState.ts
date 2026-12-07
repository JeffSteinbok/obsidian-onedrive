/**
 * Sync state tracking and persistence
 */

import { SyncState, FileState, PendingRemoteItem, ReconcileOperation } from '../types';
import { isConflictCopyPath, isExternalFileUri, isVaultRelativePath } from '../utils/pathUtils';
import { logger } from '../utils/logger';

/**
 * Manages sync state (last sync time, file states, delta token)
 */
export class SyncStateManager {
	private state: SyncState;
	// Reverse indexes kept in sync with fileStates/folderStates so hot-path
	// lookups (delta delete resolution, folder discovery) stay O(1) instead
	// of scanning every tracked entry.
	private oneDriveIdToPath: Map<string, string> = new Map();
	private folderPathToId: Map<string, string> = new Map();

	constructor() {
		this.state = {
			lastSyncTime: 0,
			fileStates: new Map(),
			folderStates: new Map(),
		};
	}

	/**
	 * Rebuild both reverse indexes from the primary maps.
	 */
	private rebuildIndexes(): void {
		this.oneDriveIdToPath.clear();
		this.folderPathToId.clear();
		for (const [path, state] of this.state.fileStates) {
			if (state.oneDriveId) this.oneDriveIdToPath.set(state.oneDriveId, path);
		}
		for (const [id, path] of this.state.folderStates) {
			this.folderPathToId.set(path, id);
		}
	}

	/**
	 * Repair state where one OneDrive id is tracked under several vault paths.
	 *
	 * `oneDriveIdToPath` is one-to-one, so a shared id means the reverse lookup
	 * silently resolves to whichever path was written last. Every id-keyed
	 * inference then acts on the wrong file: deleting a conflict copy deletes
	 * the real remote item (#177), and a rename arriving from another device
	 * relocates the copy rather than the original.
	 *
	 * Older builds minted these by tracking a CREATE_DUPLICATE conflict copy
	 * under the base item's id. The fix stops new ones appearing; this heals
	 * vaults that already have them (#178).
	 *
	 * The original file keeps the id; conflict copies give it up. That choice
	 * cannot be left to the reverse index, whose winner is simply whichever
	 * path was written last — in practice the copy, since it is written after
	 * the file it was copied from. The paths that give up the id keep their
	 * content but are marked as never-uploaded, and
	 * `discoverUnuploadedTrackedFiles` then uploads each under an id of its own.
	 */
	private sanitizeDuplicateRemoteIds(): void {
		const pathsById = new Map<string, string[]>();
		for (const [path, state] of this.state.fileStates) {
			if (!state.oneDriveId) continue;
			const paths = pathsById.get(state.oneDriveId);
			if (paths) {
				paths.push(path);
			} else {
				pathsById.set(state.oneDriveId, [path]);
			}
		}

		let strippedCount = 0;
		for (const [oneDriveId, paths] of pathsById) {
			if (paths.length < 2) continue;

			// Prefer a path that isn't a conflict copy; a copy only ever
			// borrowed the id from the file it was made from. Sorted so the
			// outcome doesn't depend on map iteration order, and falling back
			// to the full set when every candidate looks like a copy.
			const originals = paths.filter((path) => !isConflictCopyPath(path));
			const candidates = (originals.length > 0 ? originals : paths).slice().sort();
			const indexWinner = this.oneDriveIdToPath.get(oneDriveId);
			const keeper =
				indexWinner && candidates.includes(indexWinner) ? indexWinner : candidates[0];
			for (const path of paths) {
				if (path === keeper) continue;
				const state = this.state.fileStates.get(path);
				if (!state) continue;
				// Clear the remote hash too: it describes the keeper's remote
				// item, and leaving it would let a later sync believe this path
				// is already in sync with something it no longer points at.
				this.state.fileStates.set(path, {
					...state,
					oneDriveId: undefined,
					remoteHash: '',
					remoteModifiedTime: 0,
				});
				strippedCount++;
				logger.warn(
					`Sync state repair: ${path} shared OneDrive id ${oneDriveId} with ${keeper}; ` +
						`cleared its remote id so it re-uploads as its own file`
				);
			}
		}

		if (strippedCount > 0) {
			logger.warn(
				`Sync state repair: cleared ${strippedCount} duplicate remote id reference(s) ` +
					`across ${pathsById.size} tracked item(s) (issue #178)`
			);
			this.rebuildIndexes();
		}
	}

	/**
	 * Load state from persisted data
	 */
	loadState(data?: {
		lastSyncTime: number;
		fileStates: Array<[string, FileState]>;
		folderStates?: Array<[string, string]>;
		deltaLink?: string;
		deltaLinkScoped?: boolean;
		obsidianDeltaLink?: string;
		pendingRemoteItems?: SyncState['pendingRemoteItems'];
		pendingReconcileOperations?: SyncState['pendingReconcileOperations'];
		deviceSyncScope?: SyncState['deviceSyncScope'];
		ignoreRulesFingerprint?: string;
	}): void {
		if (!data) {
			this.state = {
				lastSyncTime: 0,
				fileStates: new Map(),
				folderStates: new Map(),
			};
			this.rebuildIndexes();
			return;
		}

		// Discard external file URIs before they can claim a remote ID.
		// Legacy app-folder deltas can use leading-slash Drive paths as keys.
		const fileStates = data.fileStates.filter(([path]) => !isExternalFileUri(path));
		const discardedCount = data.fileStates.length - fileStates.length;
		if (discardedCount > 0) {
			logger.warn(`Sync state repair: discarded ${discardedCount} external file URI entries`);
		}
		this.state = {
			lastSyncTime: data.lastSyncTime,
			fileStates: new Map(fileStates),
			folderStates: new Map(data.folderStates || []),
			deltaLink: data.deltaLink,
			deltaLinkScoped: data.deltaLinkScoped,
			obsidianDeltaLink: data.obsidianDeltaLink,
			pendingRemoteItems: data.pendingRemoteItems?.filter((item) =>
				item.__resolvedVaultPath && isVaultRelativePath(item.__resolvedVaultPath)
			),
			pendingReconcileOperations: data.pendingReconcileOperations?.filter(({ path }) =>
				isVaultRelativePath(path)
			),
			deviceSyncScope: data.deviceSyncScope,
			ignoreRulesFingerprint: data.ignoreRulesFingerprint,
		};
		this.rebuildIndexes();
		this.sanitizeDuplicateRemoteIds();

		logger.debug('Sync state loaded', {
			lastSyncTime: new Date(data.lastSyncTime).toISOString(),
			fileCount: this.state.fileStates.size,
			folderCount: this.state.folderStates.size,
			hasDeltaLink: !!data.deltaLink,
			deltaLinkScoped: !!data.deltaLinkScoped,
			hasObsidianDeltaLink: !!data.obsidianDeltaLink,
		});
	}

	/**
	 * Prepare state for persistence
	 */
	prepareForSave(): {
		lastSyncTime: number;
		fileStates: Array<[string, FileState]>;
		folderStates: Array<[string, string]>;
		deltaLink?: string;
		deltaLinkScoped?: boolean;
		obsidianDeltaLink?: string;
		pendingRemoteItems?: SyncState['pendingRemoteItems'];
		pendingReconcileOperations?: SyncState['pendingReconcileOperations'];
		deviceSyncScope?: SyncState['deviceSyncScope'];
		ignoreRulesFingerprint?: string;
	} {
		return {
			lastSyncTime: this.state.lastSyncTime,
			fileStates: Array.from(this.state.fileStates.entries()),
			folderStates: Array.from(this.state.folderStates.entries()),
			deltaLink: this.state.deltaLink,
			deltaLinkScoped: this.state.deltaLinkScoped,
			obsidianDeltaLink: this.state.obsidianDeltaLink,
			pendingRemoteItems: this.state.pendingRemoteItems,
			pendingReconcileOperations: this.state.pendingReconcileOperations,
			deviceSyncScope: this.state.deviceSyncScope,
			ignoreRulesFingerprint: this.state.ignoreRulesFingerprint,
		};
	}

	getPendingRemoteItems(): readonly PendingRemoteItem[] {
		return this.state.pendingRemoteItems ?? [];
	}

	setPendingRemoteItems(items: PendingRemoteItem[]): void {
		this.state.pendingRemoteItems = items.length ? items : undefined;
	}

	getPendingReconcileOperations(): readonly ReconcileOperation[] {
		return this.state.pendingReconcileOperations ?? [];
	}

	setPendingReconcileOperations(operations: ReconcileOperation[]): void {
		this.state.pendingReconcileOperations = operations.length ? operations : undefined;
	}

	/** Previously applied sync scope (undefined if never recorded). */
	getDeviceSyncScope(): SyncState['deviceSyncScope'] {
		return this.state.deviceSyncScope;
	}

	setDeviceSyncScope(scope: SyncState['deviceSyncScope']): void {
		this.state.deviceSyncScope = scope;
	}

	getIgnoreRulesFingerprint(): string | undefined {
		return this.state.ignoreRulesFingerprint;
	}

	setIgnoreRulesFingerprint(fingerprint: string): void {
		this.state.ignoreRulesFingerprint = fingerprint;
	}

	/**
	 * Get last sync time
	 */
	getLastSyncTime(): number {
		return this.state.lastSyncTime;
	}

	/**
	 * Update last sync time
	 */
	setLastSyncTime(time: number): void {
		this.state.lastSyncTime = time;
		logger.debug('Last sync time updated:', new Date(time).toISOString());
	}

	/**
	 * Get delta link for incremental sync
	 */
	getDeltaLink(): string | undefined {
		return this.state.deltaLink;
	}

	/**
	 * Set delta link after sync.
	 *
	 * @param deltaLink The cursor returned by the delta API.
	 * @param scoped Whether this cursor was produced by the app-folder scoped
	 *   query. Post-fix callers pass true so legacy wide cursors (which lack the
	 *   flag) can be detected and reset once. See issue #97.
	 */
	setDeltaLink(deltaLink: string, scoped = false): void {
		this.state.deltaLink = deltaLink;
		this.state.deltaLinkScoped = scoped;
	}

	/**
	 * Whether the stored main delta cursor is known to be subfolder-scoped.
	 * False for legacy cursors minted before the issue #97 fix.
	 */
	isDeltaLinkScoped(): boolean {
		return this.state.deltaLinkScoped === true;
	}

	/**
	 * Drop the main delta cursor so the next sync starts a fresh (scoped)
	 * stream. Used to retire a legacy, unscoped app-folder cursor without
	 * wiping tracked file/folder state.
	 */
	resetDeltaLink(): void {
		this.state.deltaLink = undefined;
		this.state.deltaLinkScoped = false;
	}

	/**
	 * Get .obsidian delta link for incremental sync
	 */
	getObsidianDeltaLink(): string | undefined {
		return this.state.obsidianDeltaLink;
	}

	/**
	 * Set .obsidian delta link after sync
	 */
	setObsidianDeltaLink(deltaLink: string | undefined): void {
		this.state.obsidianDeltaLink = deltaLink;
	}

	/**
	 * Get file state
	 */
	getFileState(path: string): FileState | undefined {
		return this.state.fileStates.get(path);
	}

	/**
	 * Set file state
	 */
	setFileState(path: string, state: FileState): void {
		if (isExternalFileUri(path)) {
			logger.warn('Skipped tracking an external file URI');
			return;
		}
		const previous = this.state.fileStates.get(path);
		if (
			previous?.oneDriveId &&
			previous.oneDriveId !== state.oneDriveId &&
			this.oneDriveIdToPath.get(previous.oneDriveId) === path
		) {
			this.oneDriveIdToPath.delete(previous.oneDriveId);
		}
		this.state.fileStates.set(path, state);
		if (state.oneDriveId) {
			// Turn a silent invariant break into something a debug log shows.
			// Only a path that still claims this id counts: rename flows that
			// retire the old entry before writing the new one are legitimate.
			const incumbent = this.oneDriveIdToPath.get(state.oneDriveId);
			if (
				incumbent &&
				incumbent !== path &&
				this.state.fileStates.get(incumbent)?.oneDriveId === state.oneDriveId
			) {
				logger.warn(
					`Sync state: OneDrive id ${state.oneDriveId} is now tracked under two paths ` +
						`(${incumbent} and ${path}). The reverse index can only hold one, so ` +
						`id-keyed lookups may resolve to the wrong file (issues #177, #178).`
				);
			}
			this.oneDriveIdToPath.set(state.oneDriveId, path);
		}
	}

	/**
	 * Remove file state
	 */
	removeFileState(path: string): void {
		const previous = this.state.fileStates.get(path);
		if (previous?.oneDriveId && this.oneDriveIdToPath.get(previous.oneDriveId) === path) {
			this.oneDriveIdToPath.delete(previous.oneDriveId);
		}
		this.state.fileStates.delete(path);
	}

	/**
	 * Get all file paths tracked
	 */
	getTrackedPaths(): string[] {
		return Array.from(this.state.fileStates.keys());
	}

	/**
	 * Reverse-resolve a OneDrive item id to the vault path it is currently
	 * tracked under. Microsoft Graph delta returns deleted items with only
	 * an id — no name, no parentReference — so the only way to know which
	 * local file the deletion refers to is via the id we recorded when the
	 * file was last uploaded or downloaded.
	 */
	getPathByOneDriveId(oneDriveId: string): string | undefined {
		if (!oneDriveId) return undefined;
		return this.oneDriveIdToPath.get(oneDriveId);
	}

	/**
	 * Record (or update) a folder we know about by its OneDrive id. Tracking
	 * folders lets us reverse-resolve folder-delete delta entries — which
	 * arrive with only an id, just like file deletes — into a vault path so
	 * we can synthesize per-file deletes for everything beneath that folder.
	 */
	setFolderState(oneDriveId: string, vaultPath: string): void {
		if (!oneDriveId) return;
		const previousPath = this.state.folderStates.get(oneDriveId);
		if (
			previousPath &&
			previousPath !== vaultPath &&
			this.folderPathToId.get(previousPath) === oneDriveId
		) {
			this.folderPathToId.delete(previousPath);
		}
		this.state.folderStates.set(oneDriveId, vaultPath);
		this.folderPathToId.set(vaultPath, oneDriveId);
	}

	getFolderPathById(oneDriveId: string): string | undefined {
		if (!oneDriveId) return undefined;
		return this.state.folderStates.get(oneDriveId);
	}

	removeFolderState(oneDriveId: string): void {
		const path = this.state.folderStates.get(oneDriveId);
		if (path !== undefined && this.folderPathToId.get(path) === oneDriveId) {
			this.folderPathToId.delete(path);
		}
		this.state.folderStates.delete(oneDriveId);
	}

	/**
	 * Reverse-resolve a vault folder path to its OneDrive item id.
	 */
	getFolderIdByPath(vaultPath: string): string | undefined {
		return this.folderPathToId.get(vaultPath);
	}

	/**
	 * Remove a folder state entry by its vault path.
	 */
	removeFolderStateByPath(vaultPath: string): void {
		const id = this.folderPathToId.get(vaultPath);
		if (id === undefined) return;
		this.folderPathToId.delete(vaultPath);
		this.state.folderStates.delete(id);
	}

	/**
	 * Return all folder states as [id, path] entries.
	 * Used to update child folder paths after a parent folder rename.
	 */
	getAllFolderStates(): IterableIterator<[string, string]> {
		return this.state.folderStates.entries();
	}

	/**
	 * Return tracked file states whose path lives under the given folder path.
	 * Matches direct children and any deeper descendants. Used to expand a
	 * single folder-delete delta entry into per-file delete operations.
	 */
	getFileStatesUnderFolder(folderPath: string): Array<{ path: string; state: FileState }> {
		const prefix = folderPath.endsWith('/') ? folderPath : `${folderPath}/`;
		const results: Array<{ path: string; state: FileState }> = [];
		for (const [path, state] of this.state.fileStates) {
			if (path.startsWith(prefix)) results.push({ path, state });
		}
		return results;
	}

	/**
	 * Check if this is the first sync (no state yet)
	 */
	isFirstSync(): boolean {
		return this.state.lastSyncTime === 0;
	}

	/**
	 * Reset for a full re-scan. Clears delta cursors (main + .obsidian),
	 * fileStates and lastSyncTime so the next sync re-reads everything from
	 * server and recomputes local↔remote correspondences from scratch.
	 *
	 * Note: cleared state means etag/hash checks will not short-circuit, so
	 * size-match heuristics in the first-sync planner will be used to avoid
	 * unnecessary re-downloads.
	 */
	clearDeltaLink(): void {
		// Alias for clearState() - kept for backwards compatibility
		this.clearState();
	}

	/**
	 * Clear all state (delta links, file states, folder states, last sync time).
	 * Use when resetting sync or switching remote paths.
	 */
	clearState(): void {
		this.state = {
			lastSyncTime: 0,
			fileStates: new Map(),
			folderStates: new Map(),
		};
		this.rebuildIndexes();
		logger.debug('Sync state cleared');
	}

	/** Replace tracked files while keeping folder states and delta cursors. */
	replaceFileStates(fileStates: Map<string, FileState>): void {
		this.state.fileStates = fileStates;
		this.rebuildIndexes();
	}
}
