import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

vi.mock('../../../src/utils/logger', () => ({
	logger: {
		debug: vi.fn(),
		info: vi.fn(),
		warn: vi.fn(),
		error: vi.fn(),
		enableFileLogging: vi.fn(),
		setVaultLogHook: vi.fn(),
	},
}));

vi.mock('obsidian', async () => {
	const actual = await vi.importActual<typeof import('obsidian')>('obsidian');

	class TrackingNotice extends actual.Notice {
		static calls: Array<[string, number | undefined]> = [];
		declare timeout?: number;

		constructor(message: string, timeout?: number) {
			super(message, timeout);
			this.timeout = timeout;
			TrackingNotice.calls.push([message, timeout]);
		}

		setMessage(message: string | DocumentFragment): this {
			super.setMessage(message);
			TrackingNotice.calls.push([String(message), this.timeout]);
			return this;
		}

		hide() {
			TrackingNotice.calls.push(['__hide__', this.timeout]);
			super.hide();
		}
	}

	return {
		...actual,
		Notice: TrackingNotice,
	};
});

import { Notice, TFile } from 'obsidian';
import '../../setup';
import { mockApp, makeTFile, makeTFolder } from '../../setup';
import { SyncEngine } from '../../../src/sync/syncEngine';
import { SyncStateManager } from '../../../src/sync/syncState';
import { ConflictQueue } from '../../../src/sync/conflictQueue';
import { ConflictResolver } from '../../../src/sync/conflictResolver';
import { shouldSyncVaultPath } from '../../../src/utils/pathUtils';
import {
	ConflictResolution,
	ConflictResolutionStrategy,
	LocalChangeType,
	OneDriveError,
	OneDriveItem,
	SyncDirection,
} from '../../../src/types';

function makeRemoteItem(
	overrides: Partial<OneDriveItem> & { id: string; name: string }
): OneDriveItem {
	return {
		lastModifiedDateTime: new Date().toISOString(),
		createdDateTime: new Date().toISOString(),
		...overrides,
	};
}

function makeRemoteFile(
	vaultPath: string,
	overrides: Partial<OneDriveItem> & { id?: string; name?: string } = {}
): OneDriveItem {
	const parts = vaultPath.split('/');
	const name = overrides.name ?? parts.pop() ?? vaultPath;
	const parent = parts.join('/');

	return makeRemoteItem({
		id: overrides.id ?? `${vaultPath}-id`,
		name,
		size: overrides.size ?? 100,
		file: overrides.file ?? {
			mimeType: 'text/plain',
			hashes: { quickXorHash: `${vaultPath}-hash` },
		},
		parentReference: overrides.parentReference ?? {
			id: 'parent-id',
			path: parent ? `/drive/root:/remote/root/${parent}` : '/drive/root:/remote/root',
		},
		...overrides,
	});
}

function makeRemoteDelete(vaultPath: string, overrides: Partial<OneDriveItem> = {}): OneDriveItem {
	const parts = vaultPath.split('/');
	const name = parts.pop() ?? vaultPath;
	const parent = parts.join('/');

	return makeRemoteItem({
		id: overrides.id ?? `${vaultPath}-id`,
		name,
		deleted: { state: 'deleted' },
		parentReference: overrides.parentReference ?? {
			id: 'parent-id',
			path: parent ? `/drive/root:/remote/root/${parent}` : '/drive/root:/remote/root',
		},
		...overrides,
	});
}

function hashContent(data: Uint8Array): string {
	let hash = 0x811c9dc5;
	for (const byte of data) {
		hash ^= byte;
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	return hash.toString(16).padStart(8, '0');
}

async function seedCurrentIgnoreRules(engine: SyncEngine, state: SyncStateManager): Promise<void> {
	const { fingerprint } = await engine['loadIgnoreMatchers']();
	state.setIgnoreRulesFingerprint(fingerprint);
}

// Tests stub the vault listing with mockReturnValue, and every non-first sync
// scans it for external changes, so a stale listing would leak extra uploads
// into whichever test runs next.
beforeEach(() => {
	(mockApp.vault.getFiles as Mock).mockReset().mockReturnValue([]);
});

describe('SyncEngine', () => {
	let syncEngine: SyncEngine;
	let mockFileOps: {
		uploadFile: Mock;
		downloadFile: Mock;
		deleteFile: Mock;
		moveFile: Mock;
		createFolder: Mock;
	};
	let mockClient: { getDelta: Mock; getItemById: Mock; isSharedDrive: Mock };
	let stateManager: SyncStateManager;
	let conflictResolver: ConflictResolver;
	let mockEventManager: {
		getDirtyFiles: Mock;
		clearDirtyFiles: Mock;
		removeDirtyPaths: Mock;
		addDirtyFile: Mock;
		markOwnWrites: Mock;
		removeOwnWrite: Mock;
		isOwnWrite: Mock;
		markInitialSyncDone: Mock;
		requeueChanges: Mock;
	};
	type TrackingNoticeClass = typeof Notice & { calls: Array<[string, number | undefined]> };
	const trackingNotice = Notice as TrackingNoticeClass;

	beforeEach(() => {
		trackingNotice.calls.length = 0;

		mockApp.vault.getAbstractFileByPath.mockReset();
		mockApp.vault.readBinary.mockReset().mockResolvedValue(new ArrayBuffer(10));
		mockApp.fileManager.trashFile.mockReset().mockResolvedValue(undefined);
		mockApp.vault.adapter.exists.mockReset().mockResolvedValue(true);
		mockApp.vault.adapter.read.mockReset().mockRejectedValue(new Error('missing .syncIgnore'));
		mockApp.vault.adapter.mkdir.mockReset().mockResolvedValue(undefined);
		mockApp.vault.adapter.writeBinary.mockReset().mockResolvedValue(undefined);
		mockApp.vault.adapter.stat.mockReset().mockImplementation(async (path: string) => {
			const file = mockApp.vault.getAbstractFileByPath(path);
			return file instanceof TFile ? { type: 'file', ...file.stat } : null;
		});
		mockApp.vault.adapter.list.mockReset().mockResolvedValue({ files: [], folders: [] });
		mockApp.vault.getRoot.mockReset().mockReturnValue({ path: '', children: [] });

		mockFileOps = {
			uploadFile: vi.fn().mockResolvedValue(
				makeRemoteItem({
					id: 'uploaded-id',
					name: 'test.md',
					file: { mimeType: 'text/plain', hashes: { quickXorHash: 'hash123' } },
				})
			),
			downloadFile: vi.fn().mockResolvedValue(new ArrayBuffer(10)),
			deleteFile: vi.fn().mockResolvedValue(undefined),
			moveFile: vi.fn().mockResolvedValue(
				makeRemoteItem({
					id: 'moved-id',
					name: 'moved.md',
					file: { mimeType: 'text/plain', hashes: { quickXorHash: 'hash123' } },
				})
			),
			createFolder: vi.fn().mockResolvedValue(
				makeRemoteItem({
					id: 'folder-id',
					name: 'folder',
					folder: {},
				})
			),
		};

		stateManager = new SyncStateManager();
		conflictResolver = new ConflictResolver(ConflictResolutionStrategy.LAST_WRITE_WINS);

		mockEventManager = {
			getDirtyFiles: vi.fn().mockReturnValue([]),
			clearDirtyFiles: vi.fn(),
			removeDirtyPaths: vi.fn(),
			addDirtyFile: vi.fn(),
			markOwnWrites: vi.fn(),
			removeOwnWrite: vi.fn(),
			isOwnWrite: vi.fn().mockReturnValue(false),
			markInitialSyncDone: vi.fn(),
			requeueChanges: vi.fn(),
		};

		mockClient = {
			getDelta: vi.fn().mockResolvedValue({ items: [], deltaLink: 'delta-link-1' }),
			getItemById: vi.fn(),
			isSharedDrive: vi.fn().mockReturnValue(false),
		};

		syncEngine = new SyncEngine(
			mockApp as any,
			mockFileOps as any,
			mockClient as any,
			stateManager,
			conflictResolver,
			mockEventManager as any,
			'.obsidian',
			{ remoteRoot: '/remote/root' }
		);
	});

	it.each([
		{
			localChange: true,
			fails: false,
			reconcileRetry: false,
			resolution: ConflictResolution.ACCEPT_INCOMING,
		},
		{
			localChange: false,
			fails: false,
			reconcileRetry: false,
			resolution: ConflictResolution.ACCEPT_CURRENT,
		},
		{
			localChange: true,
			fails: true,
			reconcileRetry: false,
			resolution: ConflictResolution.ACCEPT_INCOMING,
		},
		{
			localChange: false,
			fails: false,
			reconcileRetry: true,
			resolution: ConflictResolution.ACCEPT_INCOMING,
		},
	])(
		'refreshes a waiting manual conflict ($localChange dirty, $fails download failure, $reconcileRetry reconcile retry, $resolution)',
		async ({ localChange, fails, reconcileRetry, resolution }) => {
			const path = 'notes/test.md';
			const file = makeTFile(path, 10, 2_000);
			mockApp.vault.getAbstractFileByPath.mockReturnValue(file);
			stateManager.setDeltaLink('base-cursor', true);
			stateManager.setLastSyncTime(1_000);
			stateManager.setFileState(path, {
				path,
				localMtime: 1_000,
				size: 10,
				remoteModifiedTime: 1_000,
				remoteHash: 'base-hash',
				oneDriveId: `${path}-id`,
			});
			const queue = new ConflictQueue(
				mockApp as any,
				stateManager,
				mockEventManager as any,
				'.obsidian'
			);
			conflictResolver.setStrategy(ConflictResolutionStrategy.MANUAL);
			syncEngine = new SyncEngine(
				mockApp as any,
				mockFileOps as any,
				mockClient as any,
				stateManager,
				conflictResolver,
				mockEventManager as any,
				'.obsidian',
				{ remoteRoot: '/remote/root', conflictQueue: queue }
			);

			const sidecars = new Map<string, ArrayBuffer>();
			mockApp.vault.adapter.writeBinary.mockImplementation(async (name, bytes) => {
				sidecars.set(name, bytes);
			});
			mockApp.vault.adapter.readBinary.mockImplementation(async (name) => sidecars.get(name));
			const dirty = [{ path, type: LocalChangeType.MODIFY }];
			mockEventManager.getDirtyFiles.mockReturnValue(dirty);
			const oldContent = new Uint8Array([1]).buffer;
			const newContent = new Uint8Array([2, 3]).buffer;
			const remoteVersion = (hash: string, bytes: ArrayBuffer, mtime: number) =>
				makeRemoteFile(path, {
					size: bytes.byteLength,
					lastModifiedDateTime: new Date(mtime).toISOString(),
					file: { mimeType: 'text/plain', hashes: { quickXorHash: hash } },
				});
			mockClient.getDelta.mockResolvedValueOnce({
				items: [remoteVersion('old-hash', oldContent, 3_000)],
				deltaLink: 'old-cursor',
			});
			mockFileOps.downloadFile.mockResolvedValueOnce(oldContent);
			await syncEngine.performSync();

			const [initial] = queue.getAll();
			expect(initial).toMatchObject({ remoteHash: 'old-hash' });
			const current = await queue.readCurrentContent(initial.id);
			const retry = { path, direction: SyncDirection.UPLOAD } as const;
			if (reconcileRetry) stateManager.setPendingReconcileOperations([retry]);
			mockEventManager.getDirtyFiles.mockReturnValue(localChange ? dirty : []);
			mockClient.getDelta.mockResolvedValueOnce({
				items: [remoteVersion('new-hash', newContent, 4_000)],
				deltaLink: 'new-cursor',
			});
			mockFileOps.downloadFile.mockResolvedValue(newContent);
			if (fails) mockFileOps.downloadFile.mockRejectedValueOnce(new Error('download unavailable'));
			await syncEngine.performSync();

			expect(stateManager.getDeltaLink()).toBe('new-cursor');
			expect(stateManager.getPendingRemoteItems()).toEqual([
				expect.objectContaining({ __resolvedVaultPath: path }),
			]);
			if (reconcileRetry) {
				expect(stateManager.getPendingReconcileOperations()).toEqual([retry]);
			}
			if (fails) {
				expect(await queue.readIncomingContent(initial.id)).toEqual(oldContent);
				await queue.resolve(initial.id, ConflictResolution.ACCEPT_CURRENT);
				expect(queue.count).toBe(1);

				// Simulate a restart followed by an empty delta after the cursor advanced.
				stateManager.loadState(stateManager.prepareForSave());
				queue.load(queue.prepareForSave());
				await syncEngine.performSync();
			}

			expect(queue.getAll()).toEqual([
				expect.objectContaining({ id: initial.id, remoteHash: 'new-hash', remoteSize: 2 }),
			]);
			expect(await queue.readCurrentContent(initial.id)).toEqual(current);
			mockEventManager.addDirtyFile.mockClear();
			await queue.resolve(initial.id, resolution, initial);
			expect(queue.count).toBe(1);
			expect(mockEventManager.addDirtyFile).not.toHaveBeenCalled();
			expect(sidecars.has(path)).toBe(false);

			await queue.resolve(initial.id, resolution, queue.getAll()[0]);
			expect(queue.count).toBe(0);
			expect(stateManager.getPendingRemoteItems()).toEqual([]);
			if (resolution === ConflictResolution.ACCEPT_INCOMING) {
				expect(sidecars.get(path)).toEqual(newContent);
				expect(stateManager.getFileState(path)?.remoteHash).toBe('new-hash');
			} else {
				expect(mockEventManager.addDirtyFile).toHaveBeenCalledWith(path, 'modify');
				expect(sidecars.has(path)).toBe(false);
			}
			expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
			if (reconcileRetry) {
				mockApp.vault.readBinary.mockResolvedValue(newContent);
				await syncEngine.performSync();
				expect(mockFileOps.uploadFile).toHaveBeenCalledWith(
					expect.stringContaining(path),
					newContent,
					undefined,
					null
				);
				expect(stateManager.getPendingReconcileOperations()).toEqual([]);
			}
		}
	);

	it.each([false, true])(
		'keeps the old cursor when the plan drops a waiting conflict (other work: %s)',
		async (otherWork) => {
			const path = 'notes/waiting.md';
			const queue = new ConflictQueue(
				mockApp as any,
				stateManager,
				mockEventManager as any,
				'.obsidian'
			);
			vi.spyOn(queue, 'hasConflict').mockImplementation((candidate) => candidate === path);
			syncEngine = new SyncEngine(
				mockApp as any,
				mockFileOps as any,
				mockClient as any,
				stateManager,
				conflictResolver,
				mockEventManager as any,
				'.obsidian',
				{ remoteRoot: '/remote/root', conflictQueue: queue }
			);
			stateManager.setDeltaLink('old-cursor', true);
			stateManager.setLastSyncTime(1_000);
			const items = [makeRemoteFile(path)];
			if (otherWork) items.push(makeRemoteFile('notes/unrelated.md'));
			mockClient.getDelta.mockResolvedValueOnce({ items, deltaLink: 'new-cursor' });

			// Simulate a planner that skips the conflict but forgets to retain its delta.
			const planOperations = syncEngine['planOperations'].bind(syncEngine);
			const planner = syncEngine as unknown as { planOperations: typeof planOperations };
			vi.spyOn(planner, 'planOperations').mockImplementationOnce(async (...args) => {
				const plan = await planOperations(...args);
				plan.queuedRemotePaths.clear();
				return plan;
			});

			await expect(syncEngine.performSync()).rejects.toThrow(
				`Missing pending remote change for conflict at ${path}`
			);
			expect(stateManager.getDeltaLink()).toBe('old-cursor');
			expect(stateManager.getLastSyncTime()).toBe(1_000);
			expect(mockFileOps.downloadFile).toHaveBeenCalledTimes(otherWork ? 1 : 0);
		}
	);

	it.each([true, false])(
		'ignores external files in vault listings and stale retries (first sync: %s)',
		async (firstSync) => {
			const openPath = 'file:/Users/example/open.md';
			const closedPath = 'file:/Users/example/closed.md';
			stateManager.loadState({
				lastSyncTime: firstSync ? 0 : Date.now(),
				deltaLink: firstSync ? undefined : 'previous-delta',
				deltaLinkScoped: !firstSync,
				fileStates: [
					[
						closedPath,
						{
							path: closedPath,
							size: 100,
							localMtime: 0,
							remoteModifiedTime: 0,
							remoteHash: '',
						},
					],
				],
			});
			const openFile = makeTFile(openPath, 100);
			mockApp.vault.getFiles.mockReturnValue([openFile]);
			mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
				path === openPath ? openFile : null
			);
			mockEventManager.getDirtyFiles.mockReturnValue([
				{ path: closedPath, type: LocalChangeType.MODIFY },
				{ path: 'renamed.md', oldPath: openPath, type: LocalChangeType.RENAME },
			]);

			await syncEngine.performSync();

			expect(mockEventManager.removeDirtyPaths).toHaveBeenCalledWith([closedPath, 'renamed.md']);
			expect(stateManager.getFileState(closedPath)).toBeUndefined();
			expect(mockApp.vault.readBinary).not.toHaveBeenCalled();
			expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
			expect(mockFileOps.moveFile).not.toHaveBeenCalled();
			expect(mockFileOps.deleteFile).not.toHaveBeenCalled();
			expect(mockEventManager.addDirtyFile).not.toHaveBeenCalled();
			expect(stateManager.getDeltaLink()).toBe('delta-link-1');
		}
	);

	it('does not perform any operations when there are no changes', async () => {
		stateManager.setLastSyncTime(Date.now());

		await syncEngine.performSync();

		expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
		expect(mockFileOps.downloadFile).not.toHaveBeenCalled();
		expect(mockFileOps.deleteFile).not.toHaveBeenCalled();
		expect(stateManager.getDeltaLink()).toBe('delta-link-1');
	});

	it('uploads locally modified files', async () => {
		stateManager.setLastSyncTime(Date.now());
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/test.md', type: LocalChangeType.MODIFY },
		]);
		const localFile = makeTFile('notes/test.md', 100, Date.now());
		expect(localFile).toBeInstanceOf(TFile);
		mockApp.vault.getAbstractFileByPath.mockReturnValue(localFile);

		await syncEngine.performSync();

		expect(mockFileOps.uploadFile).toHaveBeenCalledWith(
			'/remote/root/notes/test.md',
			expect.any(ArrayBuffer),
			undefined,
			null
		);
		expect(stateManager.getFileState('notes/test.md')).toMatchObject({
			path: 'notes/test.md',
			localMtime: localFile.stat.mtime,
			remoteHash: 'hash123',
			oneDriveId: 'uploaded-id',
		});
	});

	it('deletes remote files for local deletes', async () => {
		stateManager.setLastSyncTime(Date.now());
		stateManager.setFileState('old.md', {
			path: 'old.md',
			localMtime: 1,
			remoteHash: 'old-hash',
			size: 12,
			remoteModifiedTime: 2,
			oneDriveId: 'remote-old-id',
		});
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'old.md', type: LocalChangeType.DELETE },
		]);

		await syncEngine.performSync();

		expect(mockFileOps.deleteFile).toHaveBeenCalledWith('remote-old-id');
		expect(stateManager.getFileState('old.md')).toBeUndefined();
	});

	it.each([LocalChangeType.DELETE, LocalChangeType.RENAME])(
		'retries failed %s with its original intent',
		async (type) => {
			const isDelete = type === LocalChangeType.DELETE;
			const path = isDelete ? 'old.md' : 'new.md';
			let dirty = [isDelete ? { path, type } : { path, type, oldPath: 'old.md' }];
			mockEventManager.getDirtyFiles.mockImplementation(() => dirty);
			mockEventManager.addDirtyFile.mockImplementation((retryPath) => {
				dirty = [{ path: retryPath, type: LocalChangeType.MODIFY }];
			});
			stateManager.setLastSyncTime(Date.now());
			stateManager.setFileState('old.md', {
				path: 'old.md',
				localMtime: 1,
				remoteHash: 'old-hash',
				size: 12,
				remoteModifiedTime: 2,
				oneDriveId: 'remote-old-id',
			});
			mockApp.vault.getAbstractFileByPath.mockReturnValue(isDelete ? null : makeTFile(path, 12, 1));
			const mutate = isDelete ? mockFileOps.deleteFile : mockFileOps.moveFile;
			mutate.mockRejectedValueOnce(new Error('Temporary failure'));
			const warn = vi.fn().mockResolvedValue('proceed');
			syncEngine = new SyncEngine(
				mockApp as any,
				mockFileOps as any,
				mockClient as any,
				stateManager,
				conflictResolver,
				mockEventManager as any,
				'.obsidian',
				{
					remoteRoot: '/remote/root',
					getLargeDeleteThreshold: () => 1,
					largeDeleteWarningHandler: warn,
				}
			);

			await syncEngine.performSync();
			await syncEngine.performSync();

			expect(mutate).toHaveBeenCalledTimes(2);
			expect(mutate.mock.calls[1][0]).toBe('remote-old-id');
			expect(warn).toHaveBeenCalledTimes(isDelete ? 2 : 0);
			expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
		}
	);

	it('creates remote folders for existing untracked empty folders', async () => {
		stateManager.setLastSyncTime(Date.now());
		stateManager.setDeltaLink('prev-delta');
		const root = makeTFolder('');
		const notesFolder = makeTFolder('notes');
		const childFolder = makeTFolder('notes/empty-child');
		notesFolder.children = [childFolder];
		root.children = [notesFolder];
		mockApp.vault.getRoot.mockReturnValue(root);

		mockFileOps.createFolder = vi.fn().mockImplementation(async (remotePath: string) =>
			makeRemoteItem({
				id: `${remotePath}-id`,
				name: remotePath.split('/').pop() ?? remotePath,
				folder: { childCount: 0 },
			})
		);

		await syncEngine.performSync();

		expect(mockFileOps.createFolder).toHaveBeenCalledTimes(2);
		expect(mockFileOps.createFolder).toHaveBeenNthCalledWith(1, '/remote/root/notes');
		expect(mockFileOps.createFolder).toHaveBeenNthCalledWith(2, '/remote/root/notes/empty-child');
		expect(stateManager.getFolderIdByPath('notes')).toBe('/remote/root/notes-id');
		expect(stateManager.getFolderIdByPath('notes/empty-child')).toBe(
			'/remote/root/notes/empty-child-id'
		);
	});

	it('handles local renames by using atomic move API', async () => {
		stateManager.setLastSyncTime(Date.now());
		stateManager.setFileState('old.md', {
			path: 'old.md',
			localMtime: 1,
			remoteHash: 'old-hash',
			size: 10,
			remoteModifiedTime: 2,
			oneDriveId: 'old-remote-id',
		});
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'new.md', type: LocalChangeType.RENAME, oldPath: 'old.md' },
		]);
		mockApp.vault.getAbstractFileByPath.mockReturnValue(makeTFile('new.md', 10, Date.now()));

		await syncEngine.performSync();

		// With atomic moves enabled (default), should use moveFile instead of delete+upload
		expect(mockFileOps.moveFile).toHaveBeenCalledWith('old-remote-id', '/remote/root/new.md');
		expect(mockFileOps.deleteFile).not.toHaveBeenCalled();
		expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
		expect(stateManager.getFileState('old.md')).toBeUndefined();
		expect(stateManager.getFileState('new.md')).toBeDefined();
	});

	it('does not re-download the old path when the delta echoes the pre-rename item (issue #138)', async () => {
		// Repro: a freshly-created "Untitled.md" was uploaded on a prior sync.
		// The user renames it before the next sync. That sync sees both a local
		// RENAME (old.md → new.md) AND a delta that still reports the OLD path as
		// changed — an echo of our own upload carrying the SAME OneDrive ID.
		// The old path must NOT be pulled back down as a phantom file linked to
		// the same remote item.
		stateManager.setLastSyncTime(Date.now());
		stateManager.setFileState('old.md', {
			path: 'old.md',
			localMtime: 1,
			remoteHash: 'old-hash',
			size: 10,
			remoteModifiedTime: 2,
			oneDriveId: 'shared-remote-id',
		});
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'new.md', type: LocalChangeType.RENAME, oldPath: 'old.md' },
		]);
		// Delta still reports old.md as a live change, sharing the moved item's ID.
		mockClient.getDelta.mockResolvedValue({
			items: [
				makeRemoteFile('old.md', {
					id: 'shared-remote-id',
					file: { mimeType: 'text/plain', hashes: { quickXorHash: 'old-hash' } },
				}),
			],
			deltaLink: 'delta-link-echo',
		});
		mockApp.vault.getAbstractFileByPath.mockReturnValue(makeTFile('new.md', 10, Date.now()));

		await syncEngine.performSync();

		// Atomic move should still happen for the rename...
		expect(mockFileOps.moveFile).toHaveBeenCalledWith('shared-remote-id', '/remote/root/new.md');
		// ...but the stale echo of the old path must NOT be downloaded.
		expect(mockFileOps.downloadFile).not.toHaveBeenCalled();
		expect(mockApp.vault.adapter.writeBinary).not.toHaveBeenCalled();
		expect(stateManager.getFileState('old.md')).toBeUndefined();
	});

	it.each([true, false])(
		'keeps a failed download pending across a rename (atomic moves enabled: %s)',
		async (atomicMoves) => {
			const oldPath = 'old.md';
			const newPath = 'new.md';
			const id = 'remote-id';
			const engine = new SyncEngine(
				mockApp as any,
				mockFileOps as any,
				mockClient as any,
				stateManager,
				conflictResolver,
				mockEventManager as any,
				'.obsidian',
				{ remoteRoot: '/remote/root', useAtomicMoves: () => atomicMoves }
			);
			stateManager.setLastSyncTime(1);
			stateManager.setDeltaLink('before', true);
			stateManager.setFileState(oldPath, {
				path: oldPath,
				localMtime: 1,
				remoteHash: 'old-hash',
				size: 10,
				remoteModifiedTime: 2,
				oneDriveId: id,
			});
			const remote = makeRemoteFile(oldPath, { id });
			mockClient.getDelta.mockResolvedValueOnce({ items: [remote], deltaLink: 'next' });
			mockFileOps.downloadFile.mockRejectedValueOnce(new Error('download unavailable'));
			mockFileOps.moveFile.mockResolvedValue({ ...remote, name: newPath });

			await engine.performSync();
			mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
				path === newPath ? makeTFile(newPath, 10, 1) : null
			);
			mockEventManager.getDirtyFiles.mockReturnValueOnce([
				{ path: newPath, oldPath, type: LocalChangeType.RENAME },
			]);
			await engine.performSync();

			expect(mockFileOps.moveFile).toHaveBeenCalledWith(id, '/remote/root/new.md');
			expect(stateManager.getFileState(oldPath)).toBeUndefined();
			expect(stateManager.getFileState(newPath)).toMatchObject({
				remoteHash: 'old-hash',
				remoteModifiedTime: 2,
			});
			expect(stateManager.getPendingRemoteItems()).toMatchObject([
				{ id, __resolvedVaultPath: newPath },
			]);

			// Graph returns no move echo. The carried retry must still download the current content.
			await engine.performSync();

			expect(mockFileOps.downloadFile.mock.calls).toEqual([[id], [id]]);
			expect(mockApp.vault.adapter.writeBinary).toHaveBeenCalledExactlyOnceWith(
				newPath,
				expect.any(ArrayBuffer)
			);
			expect(stateManager.getFileState(newPath)?.remoteHash).toBe(
				remote.file?.hashes?.quickXorHash
			);
			expect(stateManager.getPendingRemoteItems()).toEqual([]);
			expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
			expect(mockFileOps.deleteFile).not.toHaveBeenCalled();
		}
	);

	it('downloads remote changes', async () => {
		stateManager.setLastSyncTime(Date.now());
		const downloadedFile = makeTFile('notes/remote.md', 10, Date.now());
		mockClient.getDelta.mockResolvedValue({
			items: [
				makeRemoteFile('notes/remote.md', {
					id: 'remote-file-id',
					parentReference: { id: 'parent-id', path: '/drive/root:/remote/root/notes' },
					name: 'remote.md',
					file: { mimeType: 'text/plain', hashes: { quickXorHash: 'remote-hash' } },
				}),
			],
			deltaLink: 'delta-link-2',
		});
		mockApp.vault.getAbstractFileByPath.mockReturnValue(downloadedFile);

		await syncEngine.performSync();

		expect(mockFileOps.downloadFile).toHaveBeenCalledWith('remote-file-id');
		expect(mockApp.vault.adapter.writeBinary).toHaveBeenCalledWith(
			'notes/remote.md',
			expect.any(ArrayBuffer)
		);
		expect(mockEventManager.markOwnWrites).toHaveBeenCalledWith(['notes/remote.md']);
		expect(stateManager.getFileState('notes/remote.md')).toMatchObject({
			path: 'notes/remote.md',
			remoteHash: 'remote-hash',
			oneDriveId: 'remote-file-id',
		});
	});

	it.each([
		['/Aplikacje/ObsidianOneDrive', ''],
		['/ObsidianOneDrive-backup/ObsidianOneDrive', ''],
		['/Apps/ObsidianOneDrive-old/ObsidianOneDrive', '/Apps/ObsidianOneDrive-old/ObsidianOneDrive/'],
	])('resolves app-folder delta paths under %s', async (driveRoot, expectedPrefix) => {
		stateManager.setLastSyncTime(Date.now());
		syncEngine = new SyncEngine(
			mockApp as any,
			mockFileOps as any,
			mockClient as any,
			stateManager,
			conflictResolver,
			mockEventManager as any,
			'.obsidian',
			{ remoteRoot: '', remoteRootOnDrive: '/Apps/ObsidianOneDrive' }
		);
		mockApp.vault.adapter.exists.mockResolvedValue(false);
		mockClient.getDelta.mockResolvedValue({
			items: [
				makeRemoteFile('Development/Remotething/Remotething ideas.md', {
					id: 'remote-idea-id',
					parentReference: {
						id: 'parent-id',
						path: `/drive/root:${driveRoot}/Development/Remotething`,
					},
				}),
			],
			deltaLink: 'delta-link-localized',
		});

		await syncEngine.performSync();

		expect(mockApp.vault.adapter.mkdir).toHaveBeenCalledWith(
			`${expectedPrefix}Development/Remotething`
		);
		expect(mockApp.vault.adapter.writeBinary).toHaveBeenCalledWith(
			`${expectedPrefix}Development/Remotething/Remotething ideas.md`,
			expect.any(ArrayBuffer)
		);
		expect(
			stateManager.getFileState(`${expectedPrefix}Development/Remotething/Remotething ideas.md`)
		).toMatchObject({
			path: `${expectedPrefix}Development/Remotething/Remotething ideas.md`,
			oneDriveId: 'remote-idea-id',
		});
	});

	// Issue #97: a legacy (unscoped) app-folder cursor is retired once so the
	// next fetch rebuilds a subfolder-scoped one.
	it('retires a legacy unscoped app-folder delta cursor', async () => {
		stateManager.setLastSyncTime(Date.now());
		stateManager.setDeltaLink('legacy-wide-cursor'); // no scoped flag
		syncEngine = new SyncEngine(
			mockApp as any,
			mockFileOps as any,
			mockClient as any,
			stateManager,
			conflictResolver,
			mockEventManager as any,
			'.obsidian',
			{
				remoteRoot: 'vault_a',
				remoteRootOnDrive: '/Applications/ObsidianOneDrive/vault_a',
				isAppFolder: true,
			}
		);
		mockClient.getDelta.mockResolvedValue({ items: [], deltaLink: 'fresh-scoped-cursor' });

		await seedCurrentIgnoreRules(syncEngine, stateManager);
		await syncEngine.performSync();

		// Fetch was made WITHOUT the legacy cursor (forcing a fresh scoped query)...
		expect(mockClient.getDelta).toHaveBeenCalledWith(undefined, 'vault_a');
		// ...and the newly stored cursor is flagged scoped.
		expect(stateManager.getDeltaLink()).toBe('fresh-scoped-cursor');
		expect(stateManager.isDeltaLinkScoped()).toBe(true);
	});

	// A scoped cursor is used as-is, not reset.
	it('keeps a scoped app-folder delta cursor', async () => {
		stateManager.setLastSyncTime(Date.now());
		stateManager.setDeltaLink('already-scoped', true);
		syncEngine = new SyncEngine(
			mockApp as any,
			mockFileOps as any,
			mockClient as any,
			stateManager,
			conflictResolver,
			mockEventManager as any,
			'.obsidian',
			{
				remoteRoot: 'vault_a',
				remoteRootOnDrive: '/Applications/ObsidianOneDrive/vault_a',
				isAppFolder: true,
			}
		);
		mockClient.getDelta.mockResolvedValue({ items: [], deltaLink: 'next-scoped' });

		await seedCurrentIgnoreRules(syncEngine, stateManager);
		await syncEngine.performSync();

		expect(mockClient.getDelta).toHaveBeenCalledWith('already-scoped', 'vault_a');
	});

	it('ignores remote .obsidian plugin files by default', async () => {
		stateManager.setLastSyncTime(Date.now());
		mockClient.getDelta.mockResolvedValue({
			items: [
				makeRemoteFile('.obsidian/community-plugins.json', {
					id: 'community-id',
					parentReference: { id: 'parent-id', path: '/drive/root:/remote/root/.obsidian' },
					name: 'community-plugins.json',
				}),
			],
			deltaLink: 'delta-link-2',
		});

		await syncEngine.performSync();

		expect(mockFileOps.downloadFile).not.toHaveBeenCalled();
		expect(stateManager.getFileState('.obsidian/community-plugins.json')).toBeUndefined();
	});

	it('downloads installed plugin manifest files when opted in', async () => {
		stateManager.setLastSyncTime(Date.now());
		syncEngine = new SyncEngine(
			mockApp as any,
			mockFileOps as any,
			mockClient as any,
			stateManager,
			conflictResolver,
			mockEventManager as any,
			'.obsidian',
			{
				remoteRoot: '/remote/root',
				shouldSyncPath: (path) => shouldSyncVaultPath(path, true, false, '.obsidian'),
			}
		);
		const downloadedFile = makeTFile('.obsidian/plugins/calendar/manifest.json', 10, Date.now());
		mockClient.getDelta.mockResolvedValue({
			items: [
				makeRemoteFile('.obsidian/plugins/calendar/manifest.json', {
					id: 'plugin-manifest-id',
					parentReference: {
						id: 'parent-id',
						path: '/drive/root:/remote/root/.obsidian/plugins/calendar',
					},
					name: 'manifest.json',
					file: { mimeType: 'application/json', hashes: { quickXorHash: 'plugin-manifest-hash' } },
				}),
			],
			deltaLink: 'delta-link-2',
		});
		mockApp.vault.getAbstractFileByPath.mockReturnValue(downloadedFile);

		await syncEngine.performSync();

		expect(mockFileOps.downloadFile).toHaveBeenCalledWith('plugin-manifest-id');
		expect(stateManager.getFileState('.obsidian/plugins/calendar/manifest.json')).toMatchObject({
			path: '.obsidian/plugins/calendar/manifest.json',
			remoteHash: 'plugin-manifest-hash',
			oneDriveId: 'plugin-manifest-id',
		});
	});

	it('deletes local files for remote deletes', async () => {
		stateManager.setLastSyncTime(Date.now());
		stateManager.setFileState('old.md', {
			path: 'old.md',
			localMtime: 1,
			remoteHash: 'old-hash',
			size: 10,
			remoteModifiedTime: 2,
			oneDriveId: 'remote-delete-id',
		});
		const localFile = makeTFile('old.md', 10, Date.now());
		mockClient.getDelta.mockResolvedValue({
			items: [makeRemoteDelete('old.md', { id: 'remote-delete-id' })],
			deltaLink: 'delta-link-2',
		});
		mockApp.vault.getAbstractFileByPath.mockReturnValue(localFile);

		await syncEngine.performSync();

		expect(mockApp.fileManager.trashFile).toHaveBeenCalledWith(localFile);
		expect(mockEventManager.markOwnWrites).toHaveBeenCalledWith(['old.md']);
		expect(stateManager.getFileState('old.md')).toBeUndefined();
	});

	it('uploads when both sides changed and the local file is newer', async () => {
		stateManager.setLastSyncTime(Date.now());
		stateManager.setFileState('notes/test.md', {
			path: 'notes/test.md',
			localMtime: 50,
			remoteHash: 'known-hash',
			size: 50,
			remoteModifiedTime: 100,
			oneDriveId: 'remote-id',
		});
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/test.md', type: LocalChangeType.MODIFY },
		]);
		const localMtime = Date.now();
		mockApp.vault.getAbstractFileByPath.mockReturnValue(
			makeTFile('notes/test.md', 100, localMtime)
		);
		mockClient.getDelta.mockResolvedValue({
			items: [
				makeRemoteFile('notes/test.md', {
					id: 'remote-id',
					lastModifiedDateTime: new Date(localMtime - 60_000).toISOString(),
				}),
			],
			deltaLink: 'delta-link-2',
		});

		await syncEngine.performSync();

		expect(mockFileOps.uploadFile).toHaveBeenCalledWith(
			'/remote/root/notes/test.md',
			expect.any(ArrayBuffer),
			undefined,
			null
		);
		expect(mockFileOps.downloadFile).not.toHaveBeenCalled();
	});

	it('downloads when both sides changed and the remote file is newer', async () => {
		stateManager.setLastSyncTime(Date.now());
		stateManager.setFileState('notes/test.md', {
			path: 'notes/test.md',
			localMtime: 50,
			remoteHash: 'known-hash',
			size: 50,
			remoteModifiedTime: 100,
			oneDriveId: 'remote-id',
		});
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/test.md', type: LocalChangeType.MODIFY },
		]);
		const localFile = makeTFile('notes/test.md', 100, Date.now() - 60_000);
		mockApp.vault.getAbstractFileByPath.mockReturnValue(localFile);
		mockClient.getDelta.mockResolvedValue({
			items: [
				makeRemoteFile('notes/test.md', {
					id: 'remote-id',
					lastModifiedDateTime: new Date(Date.now()).toISOString(),
				}),
			],
			deltaLink: 'delta-link-2',
		});

		await syncEngine.performSync();

		expect(mockFileOps.downloadFile).toHaveBeenCalledWith('remote-id');
		expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
	});

	it('uploads (not downloads) when both sides changed but remote hash matches stored hash', async () => {
		stateManager.setLastSyncTime(Date.now());
		stateManager.setFileState('notes/test.md', {
			path: 'notes/test.md',
			localMtime: 50,
			remoteHash: 'same-hash', // Stored hash
			size: 50,
			remoteModifiedTime: 100,
			oneDriveId: 'remote-id',
		});
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/test.md', type: LocalChangeType.MODIFY },
		]);
		const localFile = makeTFile('notes/test.md', 100, Date.now() - 60_000);
		mockApp.vault.getAbstractFileByPath.mockReturnValue(localFile);
		// Remote returns same hash — this is our own upload echoing back
		mockClient.getDelta.mockResolvedValue({
			items: [
				makeRemoteFile('notes/test.md', {
					id: 'remote-id',
					lastModifiedDateTime: new Date(Date.now()).toISOString(), // Remote is "newer"
					file: { hashes: { quickXorHash: 'same-hash' } }, // Same hash
				}),
			],
			deltaLink: 'delta-link-2',
		});

		await syncEngine.performSync();

		// Should upload local (no real conflict) even though remote mtime is newer
		expect(mockFileOps.uploadFile).toHaveBeenCalledWith(
			'/remote/root/notes/test.md',
			expect.any(ArrayBuffer),
			undefined,
			null
		);
		expect(mockFileOps.downloadFile).not.toHaveBeenCalled();
	});

	it('creates a duplicate conflict file when configured to do so', async () => {
		stateManager.setLastSyncTime(Date.now());
		stateManager.setFileState('notes/test.md', {
			path: 'notes/test.md',
			localMtime: 50,
			remoteHash: 'known-hash',
			size: 50,
			remoteModifiedTime: 100,
			oneDriveId: 'remote-id',
		});
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/test.md', type: LocalChangeType.MODIFY },
		]);
		mockClient.getDelta.mockResolvedValue({
			items: [makeRemoteFile('notes/test.md', { id: 'remote-id' })],
			deltaLink: 'delta-link-2',
		});
		mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
			path === 'notes/test.md' ? makeTFile('notes/test.md', 100, Date.now()) : null
		);

		const duplicateEngine = new SyncEngine(
			mockApp as any,
			mockFileOps as any,
			mockClient as any,
			stateManager,
			new ConflictResolver(ConflictResolutionStrategy.CREATE_DUPLICATE),
			mockEventManager as any,
			'.obsidian',
			{ remoteRoot: '/remote/root' }
		);

		mockFileOps.downloadFile.mockRejectedValueOnce(new Error('Could not preserve remote copy'));
		await duplicateEngine.performSync();
		expect(mockFileOps.uploadFile).not.toHaveBeenCalled();

		await duplicateEngine.performSync();

		expect(mockFileOps.downloadFile).toHaveBeenCalledWith('remote-id');
		expect(mockApp.vault.adapter.writeBinary).toHaveBeenCalledWith(
			expect.stringContaining(' (conflict '),
			expect.any(ArrayBuffer)
		);
		// The base file must be converged (local uploaded) so the conflict
		// clears — otherwise it re-fires every sync and spawns a new copy
		// each cycle (issue #128).
		expect(mockFileOps.uploadFile).toHaveBeenCalledWith(
			expect.stringContaining('test.md'),
			expect.anything(),
			undefined,
			null
		);
	});

	it('keeps one saved conflict copy while uploading the local version fails (#211)', async () => {
		const path = 'notes/test.md';
		const engine = new SyncEngine(
			mockApp as any,
			mockFileOps as any,
			mockClient as any,
			stateManager,
			new ConflictResolver(ConflictResolutionStrategy.CREATE_DUPLICATE),
			mockEventManager as any,
			'.obsidian',
			{ remoteRoot: '/remote/root' }
		);
		stateManager.setLastSyncTime(1);
		stateManager.setDeltaLink('before', true);
		stateManager.setFileState(path, {
			path,
			localMtime: 1,
			remoteHash: 'old',
			size: 10,
			remoteModifiedTime: 1,
			oneDriveId: 'remote-id',
		});
		mockApp.vault.getAbstractFileByPath.mockImplementation((candidate: string) =>
			candidate === path ? makeTFile(path, 10, 2) : null
		);
		mockEventManager.getDirtyFiles.mockReturnValue([{ path, type: LocalChangeType.MODIFY }]);
		const remote = makeRemoteFile(path, { id: 'remote-id', eTag: '"cloud-copy"' });
		mockClient.getDelta.mockImplementation(async (cursor?: string) => ({
			items: cursor === 'before' ? [remote] : [],
			deltaLink: 'after',
		}));
		mockFileOps.uploadFile.mockRejectedValue(new Error('quota exceeded'));

		await seedCurrentIgnoreRules(engine, stateManager);
		await engine.performSync();
		await engine.performSync();

		expect(mockApp.vault.adapter.writeBinary).toHaveBeenCalledTimes(1);
		expect(
			mockFileOps.uploadFile.mock.calls.filter(([remotePath]) => remotePath.endsWith(path))
		).toHaveLength(2);
	});

	it('detects external edits after a partial first sync (#211)', async () => {
		const path = 'local.md';
		const local = makeTFile(path, 10, 1);
		mockApp.vault.getFiles.mockReturnValue([local]);
		mockApp.vault.getAbstractFileByPath.mockImplementation((candidate: string) =>
			candidate === path ? local : null
		);
		mockClient.getDelta.mockImplementation(async (cursor?: string) => ({
			items: cursor
				? []
				: [makeRemoteFile('A.md'), makeRemoteFile(path, { size: 10, eTag: '"local-copy"' })],
			deltaLink: 'initial',
		}));
		mockFileOps.downloadFile.mockRejectedValue(new Error('download unavailable'));

		await syncEngine.performSync();
		expect(stateManager.isFirstSync()).toBe(false);
		expect(mockEventManager.addDirtyFile).not.toHaveBeenCalled();

		local.stat.size = 20;
		await syncEngine.performSync();
		expect(mockFileOps.uploadFile).toHaveBeenCalledWith(
			'/remote/root/local.md',
			expect.any(ArrayBuffer),
			undefined,
			'"local-copy"',
			`${path}-id`
		);
		expect(mockFileOps.downloadFile.mock.calls).toEqual([['A.md-id'], ['A.md-id']]);
	});

	it('treats an external edit to an untracked pending file as a conflict (#211)', async () => {
		const path = 'A.md';
		const local = makeTFile(path, 10, 1);
		mockApp.vault.getFiles.mockReturnValue([local]);
		mockApp.vault.getAbstractFileByPath.mockImplementation((candidate: string) =>
			candidate === path ? local : null
		);
		mockClient.getDelta.mockResolvedValueOnce({ items: [makeRemoteFile(path)], deltaLink: 'next' });
		mockFileOps.downloadFile.mockRejectedValueOnce(new Error('download unavailable'));

		await syncEngine.performSync();
		local.stat.mtime = Date.now() + 60_000;
		local.stat.size = 20;
		await syncEngine.performSync();

		expect(mockFileOps.uploadFile).toHaveBeenCalledWith(
			'/remote/root/A.md',
			expect.any(ArrayBuffer),
			undefined,
			null
		);
		expect(mockFileOps.downloadFile).toHaveBeenCalledTimes(1);
	});

	it('advances the cursor and persists pending downloads across a restart (#211)', async () => {
		const path = 'A.md';
		stateManager.setLastSyncTime(1);
		stateManager.setDeltaLink('before', true);
		mockClient.getDelta.mockImplementation(async (cursor?: string) => {
			if (cursor === 'before') return { items: [makeRemoteFile(path)], deltaLink: 'next' };
			if (cursor === 'next') return { items: [makeRemoteFile('B.md')], deltaLink: 'later' };
			return { items: [], deltaLink: 'latest' };
		});
		mockFileOps.downloadFile.mockImplementation(async (id: string) => {
			if (id === 'A.md-id') throw new Error('download unavailable');
			return new ArrayBuffer(10);
		});

		await seedCurrentIgnoreRules(syncEngine, stateManager);
		await syncEngine.performSync();
		stateManager.loadState(JSON.parse(JSON.stringify(stateManager.prepareForSave())));
		await syncEngine.performSync();

		expect(mockClient.getDelta).toHaveBeenCalledWith('next', '/remote/root');
		expect(stateManager.getDeltaLink()).toBe('later');
		expect(mockFileOps.downloadFile.mock.calls).toEqual([['A.md-id'], ['B.md-id'], ['A.md-id']]);
		expect(mockApp.vault.adapter.writeBinary).toHaveBeenCalledWith('B.md', expect.any(ArrayBuffer));
		expect(
			trackingNotice.calls.some(([message]) => message.includes('will retry automatically'))
		).toBe(true);

		mockFileOps.downloadFile.mockResolvedValue(new ArrayBuffer(10));
		await syncEngine.performSync();
		await syncEngine.performSync();

		expect(mockApp.vault.adapter.writeBinary).toHaveBeenCalledWith(path, expect.any(ArrayBuffer));
		expect(mockFileOps.downloadFile).toHaveBeenCalledTimes(4);
		expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
		expect(mockFileOps.deleteFile).not.toHaveBeenCalled();
	});

	it.each(['new version', 'tombstone', 'full listing'])(
		'supersedes a pending download on a fresh %s (#211)',
		async (change) => {
			const path = 'A.md';
			const old = makeRemoteFile(path);
			stateManager.setLastSyncTime(1);
			stateManager.setDeltaLink('before', true);
			mockClient.getDelta.mockResolvedValueOnce({ items: [old], deltaLink: 'next' });
			mockFileOps.downloadFile.mockRejectedValueOnce(new Error('download unavailable'));
			await syncEngine.performSync();

			const items =
				change === 'new version'
					? [makeRemoteFile(path, { id: 'new-id' })]
					: change === 'tombstone'
						? [{ id: old.id, deleted: { state: 'deleted' } }]
						: [];
			mockClient.getDelta.mockResolvedValue({
				items,
				deltaLink: 'latest',
				resynced: change === 'full listing',
			});
			await syncEngine.performSync();

			expect(mockFileOps.downloadFile.mock.calls).toEqual(
				change === 'new version' ? [[old.id], ['new-id']] : [[old.id]]
			);
			expect(stateManager.getPendingRemoteItems()).toEqual([]);
			expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
			expect(mockFileOps.deleteFile).not.toHaveBeenCalled();
		}
	);

	it('does not spawn a new duplicate on the next sync after a create-duplicate conflict (issue #128)', async () => {
		stateManager.setLastSyncTime(Date.now());
		stateManager.setFileState('notes/test.md', {
			path: 'notes/test.md',
			localMtime: 50,
			remoteHash: 'known-hash',
			size: 50,
			remoteModifiedTime: 100,
			oneDriveId: 'remote-id',
		});
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/test.md', type: LocalChangeType.MODIFY },
		]);
		mockClient.getDelta.mockResolvedValue({
			items: [makeRemoteFile('notes/test.md', { id: 'remote-id' })],
			deltaLink: 'delta-link-2',
		});
		mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
			path === 'notes/test.md' ? makeTFile('notes/test.md', 100, Date.now()) : null
		);

		const duplicateEngine = new SyncEngine(
			mockApp as any,
			mockFileOps as any,
			mockClient as any,
			stateManager,
			new ConflictResolver(ConflictResolutionStrategy.CREATE_DUPLICATE),
			mockEventManager as any,
			'.obsidian',
			{ remoteRoot: '/remote/root' }
		);

		await duplicateEngine.performSync();
		const copiesAfterFirst = mockApp.vault.adapter.writeBinary.mock.calls.filter(
			(call: unknown[]) => typeof call[0] === 'string' && call[0].includes(' (conflict ')
		).length;
		expect(copiesAfterFirst).toBe(1);

		// Second sync: the converging upload set the base file's tracked hash to
		// the uploaded value ('hash123'); the next delta reports that same hash,
		// so it is not a real conflict and no new copy is made.
		mockApp.vault.adapter.writeBinary.mockClear();
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/test.md', type: LocalChangeType.MODIFY },
		]);
		mockClient.getDelta.mockResolvedValue({
			items: [
				makeRemoteFile('notes/test.md', {
					id: 'remote-id',
					file: { mimeType: 'text/plain', hashes: { quickXorHash: 'hash123' } },
				}),
			],
			deltaLink: 'delta-link-3',
		});

		await duplicateEngine.performSync();
		const newCopies = mockApp.vault.adapter.writeBinary.mock.calls.filter(
			(call: unknown[]) => typeof call[0] === 'string' && call[0].includes(' (conflict ')
		).length;
		expect(newCopies).toBe(0);
	});

	it("does not track a conflict copy under the base file's OneDrive id (#177, #178)", async () => {
		// The copy holds the remote version's bytes but has no remote item of
		// its own. Recording the base id against it makes one id resolve to two
		// paths, and every id-keyed inference then picks the wrong file.
		stateManager.setLastSyncTime(Date.now());
		stateManager.setFileState('notes/test.md', {
			path: 'notes/test.md',
			localMtime: 50,
			remoteHash: 'known-hash',
			size: 50,
			remoteModifiedTime: 100,
			oneDriveId: 'remote-id',
		});
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/test.md', type: LocalChangeType.MODIFY },
		]);
		mockClient.getDelta.mockResolvedValue({
			items: [makeRemoteFile('notes/test.md', { id: 'remote-id' })],
			deltaLink: 'delta-link-2',
		});
		mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
			path === 'notes/test.md' ? makeTFile('notes/test.md', 100, Date.now()) : null
		);

		const duplicateEngine = new SyncEngine(
			mockApp as any,
			mockFileOps as any,
			mockClient as any,
			stateManager,
			new ConflictResolver(ConflictResolutionStrategy.CREATE_DUPLICATE),
			mockEventManager as any,
			'.obsidian',
			{ remoteRoot: '/remote/root' }
		);

		await duplicateEngine.performSync();

		const copyPath = stateManager.getTrackedPaths().find((path) => path.includes(' (conflict '));
		expect(copyPath).toBeDefined();
		// The copy carries no remote id...
		expect(stateManager.getFileState(copyPath!)?.oneDriveId).toBeUndefined();
		// ...so no remote id reverse-resolves to it. The base file owns its own
		// id (reassigned by the converging upload) and still resolves to itself.
		const baseId = stateManager.getFileState('notes/test.md')?.oneDriveId;
		expect(baseId).toBeDefined();
		expect(stateManager.getPathByOneDriveId(baseId!)).toBe('notes/test.md');
	});

	it('uploads a conflict copy under its own id on the next sync', async () => {
		stateManager.setLastSyncTime(Date.now());
		stateManager.setFileState('notes/test.md', {
			path: 'notes/test.md',
			localMtime: 50,
			remoteHash: 'known-hash',
			size: 50,
			remoteModifiedTime: 100,
			oneDriveId: 'remote-id',
		});
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/test.md', type: LocalChangeType.MODIFY },
		]);
		mockClient.getDelta.mockResolvedValue({
			items: [makeRemoteFile('notes/test.md', { id: 'remote-id' })],
			deltaLink: 'delta-link-2',
		});
		mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
			path === 'notes/test.md' ? makeTFile(path, 10, Date.now()) : null
		);

		const duplicateEngine = new SyncEngine(
			mockApp as any,
			mockFileOps as any,
			mockClient as any,
			stateManager,
			new ConflictResolver(ConflictResolutionStrategy.CREATE_DUPLICATE),
			mockEventManager as any,
			'.obsidian',
			{ remoteRoot: '/remote/root' }
		);

		await duplicateEngine.performSync();
		const copyPath = stateManager.getTrackedPaths().find((path) => path.includes(' (conflict '))!;

		mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
			path === copyPath ? makeTFile(path, 10, Date.now()) : null
		);

		// Second sync: no vault event for the copy (the plugin wrote it), and
		// the dirty queue was cleared at finalize — it must still be picked up
		// from tracked state and uploaded.
		mockEventManager.getDirtyFiles.mockReturnValue([]);
		mockClient.getDelta.mockResolvedValue({ items: [], deltaLink: 'delta-link-3' });
		mockFileOps.uploadFile.mockClear();
		mockFileOps.uploadFile.mockResolvedValue({ id: 'copy-own-id', size: 10 });

		await duplicateEngine.performSync();

		expect(mockFileOps.uploadFile).toHaveBeenCalledWith(
			expect.stringContaining(' (conflict '),
			expect.any(ArrayBuffer),
			undefined,
			null
		);
		expect(stateManager.getFileState(copyPath)?.oneDriveId).toBe('copy-own-id');
	});

	it('applies a remote rename to the original, not to a conflict copy sharing its id (#50)', async () => {
		// Pre-fix, the conflict copy was tracked under the base id and won the
		// one-to-one reverse index, so detectRemoteFileMoves relocated the COPY
		// and left the real file behind as the duplicate — while the tracked
		// hash moved with it, suppressing the download of the real content.
		stateManager.setLastSyncTime(Date.now());
		stateManager.setFileState('notes/test.md', {
			path: 'notes/test.md',
			localMtime: 50,
			remoteHash: 'known-hash',
			size: 50,
			remoteModifiedTime: 100,
			oneDriveId: 'remote-id',
		});
		// A conflict copy written by an older build: same id, different path.
		stateManager.setFileState('notes/test (conflict 2026-09-01).md', {
			path: 'notes/test (conflict 2026-09-01).md',
			localMtime: 50,
			remoteHash: 'known-hash',
			size: 50,
			remoteModifiedTime: 100,
			oneDriveId: 'remote-id',
		});
		// Sanitization runs on load, so replay the state through it.
		stateManager.loadState(stateManager.prepareForSave());

		mockEventManager.getDirtyFiles.mockReturnValue([]);
		// Another device renamed the file; delta reports the same id at a new path.
		mockClient.getDelta.mockResolvedValue({
			items: [makeRemoteFile('notes/renamed.md', { id: 'remote-id' })],
			deltaLink: 'delta-link-2',
		});
		mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
			path === 'notes/renamed.md' ? null : makeTFile(path, 10, Date.now())
		);
		mockApp.vault.adapter.exists.mockImplementation(
			async (path: string) => path !== 'notes/renamed.md'
		);

		await syncEngine.performSync();

		// The ORIGINAL is what moves.
		expect(mockApp.vault.rename).toHaveBeenCalledWith(
			expect.objectContaining({ path: 'notes/test.md' }),
			'notes/renamed.md'
		);
		// The conflict copy is left alone.
		expect(mockApp.fileManager.trashFile).not.toHaveBeenCalled();
		expect(mockApp.vault.rename).not.toHaveBeenCalledWith(
			expect.objectContaining({ path: 'notes/test (conflict 2026-09-01).md' }),
			expect.anything()
		);
	});

	it('re-uploads local changes when the remote file was deleted', async () => {
		stateManager.setLastSyncTime(Date.now());
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/test.md', type: LocalChangeType.MODIFY },
		]);
		mockClient.getDelta.mockResolvedValue({
			items: [makeRemoteDelete('notes/test.md', { id: 'remote-id' })],
			deltaLink: 'delta-link-2',
		});
		mockApp.vault.getAbstractFileByPath.mockReturnValue(
			makeTFile('notes/test.md', 100, Date.now())
		);

		await syncEngine.performSync();

		expect(mockFileOps.uploadFile).toHaveBeenCalledWith(
			'/remote/root/notes/test.md',
			expect.any(ArrayBuffer),
			undefined,
			null
		);
	});

	it.each([
		{ scenario: 'changed hash', hash: 'new-hash', id: 'remote-id', restores: true },
		{ scenario: 'missing hash', hash: undefined, id: 'remote-id', restores: true },
		{ scenario: 'replacement item', hash: 'known-hash', id: 'new-id', restores: true },
		{ scenario: 'unchanged content', hash: 'known-hash', id: 'remote-id', restores: false },
	])(
		'handles a local delete when the remote file has $scenario',
		async ({ hash, id, restores }) => {
			const path = 'notes/test.md';
			stateManager.setLastSyncTime(Date.now());
			stateManager.setFileState(path, {
				path,
				localMtime: 50,
				remoteHash: 'known-hash',
				size: 10,
				remoteModifiedTime: 100,
				oneDriveId: 'remote-id',
			});
			mockEventManager.getDirtyFiles.mockReturnValue([{ path, type: LocalChangeType.DELETE }]);
			mockApp.vault.adapter.exists.mockImplementation(
				async (candidate: string) => candidate !== path
			);
			mockClient.getDelta.mockResolvedValue({
				items: [
					makeRemoteFile(path, {
						id,
						file: { mimeType: 'text/plain', hashes: { quickXorHash: hash } },
					}),
				],
				deltaLink: 'delta-link-2',
			});

			await syncEngine.performSync();

			expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
			if (restores) {
				expect(mockFileOps.deleteFile).not.toHaveBeenCalled();
				expect(mockFileOps.downloadFile).toHaveBeenCalledExactlyOnceWith(id);
				expect(mockApp.vault.adapter.writeBinary).toHaveBeenCalledExactlyOnceWith(
					path,
					expect.any(ArrayBuffer)
				);
				expect(stateManager.getFileState(path)).toMatchObject({
					oneDriveId: id,
					remoteHash: hash ?? '',
				});
			} else {
				expect(mockFileOps.deleteFile).toHaveBeenCalledExactlyOnceWith(id);
				expect(mockFileOps.downloadFile).not.toHaveBeenCalled();
			}
		}
	);

	it.each(['indexed file', 'adapter-only file', 'new destination'])(
		'preserves a local edit to an %s made while a download is queued',
		async (kind) => {
			const path = kind === 'adapter-only file' ? '.obsidian/app.json' : 'notes/test.md';
			const existing = kind !== 'new destination';
			if (kind === 'adapter-only file') {
				syncEngine = new SyncEngine(
					mockApp as any,
					mockFileOps as any,
					mockClient as any,
					stateManager,
					conflictResolver,
					mockEventManager as any,
					'.obsidian',
					{ remoteRoot: '/remote/root', shouldSyncPath: (candidate) => candidate === path }
				);
			}
			const local = makeTFile(path, 10, 1);
			const originalState = {
				path,
				localMtime: 1,
				remoteHash: 'old',
				size: 10,
				remoteModifiedTime: 1,
				oneDriveId: 'remote-id',
				remoteETag: '"v1"',
			};
			stateManager.setLastSyncTime(1);
			stateManager.setDeltaLink('before', true);
			if (existing) stateManager.setFileState(path, originalState);
			const remote = makeRemoteFile(path, { id: 'remote-id', eTag: '"v2"' });
			mockClient.getDelta.mockImplementation(
				async (_cursor?: string, _root?: string, scope?: string) => ({
					items: !!scope === (kind === 'adapter-only file') ? [remote] : [],
					deltaLink: 'after',
				})
			);
			mockApp.vault.getAbstractFileByPath.mockImplementation((candidate: string) =>
				existing && kind === 'indexed file' && candidate === path ? local : null
			);
			let diskMtime = existing ? 1 : undefined;
			mockApp.vault.adapter.stat.mockImplementation(async (candidate: string) =>
				candidate === path && diskMtime !== undefined
					? { type: 'file', size: 10, mtime: diskMtime }
					: null
			);
			mockFileOps.downloadFile.mockImplementationOnce(async () => {
				// The indexed stat is intentionally stale. The adapter sees the write.
				diskMtime = 2;
				return new ArrayBuffer(10);
			});

			await syncEngine.performSync();

			expect(mockFileOps.downloadFile).toHaveBeenCalledWith('remote-id');
			expect(mockApp.vault.adapter.writeBinary).not.toHaveBeenCalled();
			expect(stateManager.getFileState(path)).toEqual(existing ? originalState : undefined);
			expect(stateManager.getPendingRemoteItems()).toEqual([
				expect.objectContaining({ __resolvedVaultPath: path, eTag: '"v2"' }),
			]);

			if (existing) {
				// After a restart the pending remote item and changed local stat
				// are enough to re-plan even without an Obsidian edit event.
				stateManager.loadState(stateManager.prepareForSave());
				local.stat.mtime = Date.now() + 60_000;
				diskMtime = local.stat.mtime;
				if (kind === 'indexed file') {
					mockApp.vault.getFiles.mockReturnValue([local]);
				} else {
					mockApp.vault.adapter.readBinary.mockResolvedValue(new ArrayBuffer(10));
				}
				mockClient.getDelta.mockResolvedValue({ items: [], deltaLink: 'latest' });

				await syncEngine.performSync();

				expect(mockApp.vault.adapter.writeBinary).not.toHaveBeenCalled();
				expect(mockFileOps.uploadFile).toHaveBeenCalledExactlyOnceWith(
					`/remote/root/${path}`,
					expect.any(ArrayBuffer),
					undefined,
					'"v2"',
					'remote-id'
				);
				expect(stateManager.getPendingRemoteItems()).toEqual([]);
			}
		}
	);

	it('rechecks the local version before retrying a failed download write', async () => {
		const path = 'notes/test.md';
		const local = makeTFile(path, 10, 1);
		mockApp.vault.getAbstractFileByPath.mockImplementation((candidate: string) =>
			candidate === path ? local : null
		);
		mockClient.getDelta.mockResolvedValue({ items: [makeRemoteFile(path)], deltaLink: 'next' });
		mockApp.vault.adapter.writeBinary.mockImplementationOnce(async () => {
			local.stat.mtime = 2;
			throw new Error('write failed');
		});

		await syncEngine.performSync();

		expect(mockApp.vault.adapter.writeBinary).toHaveBeenCalledTimes(1);
		expect(mockEventManager.removeOwnWrite).toHaveBeenCalledWith(path);
		expect(stateManager.getPendingRemoteItems()).toEqual([
			expect.objectContaining({
				__resolvedVaultPath: path,
				localStat: { size: 10, mtime: 1 },
			}),
		]);
	});

	it.each(['Notes/café.md', 'notes/cafe\u0301.md'])(
		'upgrades a tracked file lacking an eTag when OneDrive spells its path %s',
		async (remotePath) => {
			const path = 'Notes/café.md';
			stateManager.setLastSyncTime(1);
			stateManager.setDeltaLink('before', true);
			stateManager.setFileState(path, {
				path,
				localMtime: 1,
				remoteHash: 'base-hash',
				size: 10,
				remoteModifiedTime: 1,
				oneDriveId: 'remote-id',
			});
			mockApp.vault.getAbstractFileByPath.mockImplementation((candidate: string) =>
				candidate === path ? makeTFile(path, 10, 2) : null
			);
			mockEventManager.getDirtyFiles.mockReturnValue([{ path, type: LocalChangeType.MODIFY }]);
			mockClient.getItemById.mockResolvedValue(
				makeRemoteFile(remotePath, {
					id: 'remote-id',
					eTag: '"v1"',
					file: { hashes: { quickXorHash: 'base-hash' } },
				})
			);

			await syncEngine.performSync();

			expect(mockClient.getItemById).toHaveBeenCalledExactlyOnceWith('remote-id');
			expect(mockFileOps.uploadFile).toHaveBeenCalledExactlyOnceWith(
				`/remote/root/${path}`,
				expect.any(ArrayBuffer),
				undefined,
				'"v1"',
				'remote-id'
			);
			expect(stateManager.getDeltaLink()).toBe('delta-link-1');
		}
	);

	it('re-plans a legacy upload as a conflict when the looked-up hash changed', async () => {
		const path = 'notes/test.md';
		stateManager.setLastSyncTime(1);
		stateManager.setFileState(path, {
			path,
			localMtime: 1,
			remoteHash: 'base-hash',
			size: 10,
			remoteModifiedTime: 1,
			oneDriveId: 'remote-id',
		});
		mockApp.vault.getAbstractFileByPath.mockImplementation((candidate: string) =>
			candidate === path ? makeTFile(path, 10, 2) : null
		);
		mockEventManager.getDirtyFiles.mockReturnValue([{ path, type: LocalChangeType.MODIFY }]);
		mockClient.getItemById.mockResolvedValue(
			makeRemoteFile(path, {
				id: 'remote-id',
				eTag: '"v2"',
				size: 10,
				lastModifiedDateTime: new Date(3).toISOString(),
			})
		);

		await syncEngine.performSync();

		expect(mockClient.getItemById).toHaveBeenCalledExactlyOnceWith('remote-id');
		expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
		expect(mockApp.vault.adapter.writeBinary).toHaveBeenCalledExactlyOnceWith(
			path,
			expect.any(ArrayBuffer)
		);
		expect(stateManager.getFileState(path)?.remoteETag).toBe('"v2"');
	});

	it('resets a delta once for a create-only 409 and reports a repeated rejection', async () => {
		const path = 'notes/new.md';
		stateManager.setLastSyncTime(1);
		stateManager.setDeltaLink('before', true);
		mockApp.vault.getAbstractFileByPath.mockImplementation((candidate: string) =>
			candidate === path ? makeTFile(path, 10, 2) : null
		);
		mockEventManager.getDirtyFiles.mockReturnValue([{ path, type: LocalChangeType.CREATE }]);
		mockFileOps.uploadFile.mockRejectedValue(new OneDriveError('name exists', undefined, 409));

		await seedCurrentIgnoreRules(syncEngine, stateManager);
		await syncEngine.performSync();
		expect(stateManager.getDeltaLink()).toBeUndefined();
		expect(mockFileOps.uploadFile).toHaveBeenCalledExactlyOnceWith(
			`/remote/root/${path}`,
			expect.any(ArrayBuffer),
			undefined,
			null
		);

		await syncEngine.performSync();
		expect(stateManager.getDeltaLink()).toBe('delta-link-1');
		expect(
			trackingNotice.calls.some(([message]) =>
				message.includes(`repeatedly rejected the upload for ${path}`)
			)
		).toBe(true);

		await syncEngine.performSync();
		expect(mockClient.getDelta.mock.calls.map(([cursor]) => cursor)).toEqual([
			'before',
			undefined,
			'delta-link-1',
		]);
		expect(mockFileOps.uploadFile).toHaveBeenCalledTimes(3);
	});

	it('reports three consecutive 412 responses with a known eTag', async () => {
		const path = 'notes/test.md';
		stateManager.setLastSyncTime(1);
		stateManager.setDeltaLink('before', true);
		stateManager.setFileState(path, {
			path,
			localMtime: 1,
			remoteHash: 'old',
			size: 10,
			remoteModifiedTime: 1,
			oneDriveId: 'remote-id',
			remoteETag: '"v1"',
		});
		mockApp.vault.getAbstractFileByPath.mockImplementation((candidate: string) =>
			candidate === path ? makeTFile(path, 10, 2) : null
		);
		mockEventManager.getDirtyFiles.mockReturnValue([{ path, type: LocalChangeType.MODIFY }]);
		mockFileOps.uploadFile.mockRejectedValue(
			new OneDriveError('precondition failed', undefined, 412)
		);
		const rejectionNotices = () =>
			trackingNotice.calls.filter(([message]) =>
				message.includes(`repeatedly rejected the upload for ${path}`)
			);

		await syncEngine.performSync();
		await syncEngine.performSync();
		expect(rejectionNotices()).toHaveLength(0);

		await syncEngine.performSync();
		expect(rejectionNotices()).toHaveLength(1);
		expect(stateManager.getDeltaLink()).toBe('delta-link-1');
		expect(stateManager.getFileState(path)?.remoteETag).toBe('"v1"');
		expect(mockFileOps.uploadFile).toHaveBeenCalledTimes(3);
	});

	it('queues a new conflict when a keep-local upload is rejected with 412', async () => {
		const path = 'notes/test.md';
		stateManager.setLastSyncTime(1);
		stateManager.setDeltaLink('before', true);
		stateManager.setFileState(path, {
			path,
			localMtime: 1,
			remoteHash: 'base',
			size: 10,
			remoteModifiedTime: 1,
			oneDriveId: 'remote-id',
			remoteETag: '"base"',
		});
		mockApp.vault.getAbstractFileByPath.mockImplementation((candidate: string) =>
			candidate === path ? makeTFile(path, 10, 2) : null
		);
		mockEventManager.getDirtyFiles.mockReturnValue([{ path, type: LocalChangeType.MODIFY }]);
		const queue = new ConflictQueue(
			mockApp as any,
			stateManager,
			mockEventManager as any,
			'.obsidian'
		);
		const engine = new SyncEngine(
			mockApp as any,
			mockFileOps as any,
			mockClient as any,
			stateManager,
			new ConflictResolver(ConflictResolutionStrategy.MANUAL),
			mockEventManager as any,
			'.obsidian',
			{ remoteRoot: '/remote/root', conflictQueue: queue }
		);
		const item = (version: string) =>
			makeRemoteFile(path, {
				id: 'remote-id',
				eTag: version,
				size: 10,
				file: { hashes: { quickXorHash: version } },
			});
		mockClient.getDelta
			.mockResolvedValueOnce({ items: [item('"v1"')], deltaLink: 'first' })
			.mockResolvedValueOnce({ items: [], deltaLink: 'second' })
			.mockResolvedValueOnce({ items: [item('"v2"')], deltaLink: 'third' });
		mockFileOps.uploadFile.mockRejectedValueOnce(
			new OneDriveError('precondition failed', undefined, 412)
		);

		await engine.performSync();
		await queue.resolve(queue.getAll()[0].id, ConflictResolution.ACCEPT_CURRENT);
		await engine.performSync();

		expect(mockFileOps.uploadFile).toHaveBeenCalledExactlyOnceWith(
			`/remote/root/${path}`,
			expect.any(ArrayBuffer),
			undefined,
			'"v1"',
			'remote-id'
		);
		expect(queue.count).toBe(0);

		await engine.performSync();

		expect(queue.getAll()).toEqual([expect.objectContaining({ path, remoteETag: '"v2"' })]);
		expect(mockFileOps.uploadFile).toHaveBeenCalledTimes(1);
	});

	it('guards a delete after an empty delta and waits for fresh evidence after 412', async () => {
		const path = 'notes/test.md';
		const eTag = '"remote-id,1"';
		const newerETag = '"remote-id,2"';
		stateManager.setLastSyncTime(Date.now());
		stateManager.setDeltaLink('delta-link-1', true);
		mockClient.getDelta.mockResolvedValue({
			items: [makeRemoteFile(path, { id: 'remote-id', eTag })],
			deltaLink: 'delta-link-2',
		});
		await syncEngine.performSync();
		expect(stateManager.getFileState(path)?.remoteETag).toBe(eTag);
		mockApp.vault.adapter.writeBinary.mockClear();

		mockEventManager.getDirtyFiles.mockReturnValue([{ path, type: LocalChangeType.DELETE }]);
		mockApp.vault.adapter.exists.mockImplementation(
			async (candidate: string) => candidate !== path
		);
		mockClient.getDelta.mockResolvedValue({ items: [], deltaLink: 'delta-link-3' });
		mockFileOps.deleteFile.mockImplementation(async (_id: string, ifMatch?: string) => {
			if (ifMatch === eTag) throw Object.assign(new Error('Version changed'), { statusCode: 412 });
		});

		await syncEngine.performSync();

		expect(mockFileOps.deleteFile).toHaveBeenCalledExactlyOnceWith('remote-id', eTag);
		expect(stateManager.getFileState(path)).toMatchObject({
			oneDriveId: 'remote-id',
			deleteAwaitingDelta: { rejectedETag: eTag },
		});

		expect(stateManager.getFileState(path)?.remoteETag).toBeUndefined();

		stateManager.loadState(JSON.parse(JSON.stringify(stateManager.prepareForSave())));
		mockClient.getDelta.mockResolvedValue({ items: [], deltaLink: 'delta-link-4' });
		await syncEngine.performSync();

		expect(mockFileOps.deleteFile).toHaveBeenCalledTimes(1);
		expect(mockApp.vault.adapter.writeBinary).not.toHaveBeenCalled();

		mockClient.getDelta.mockResolvedValue({
			items: [
				makeRemoteFile(path, {
					id: 'remote-id',
					eTag: newerETag,
					file: { mimeType: 'text/plain', hashes: { quickXorHash: 'new-hash' } },
				}),
			],
			deltaLink: 'delta-link-5',
		});
		await syncEngine.performSync();

		expect(mockFileOps.deleteFile).toHaveBeenCalledTimes(1);
		expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
		expect(mockApp.vault.adapter.writeBinary).toHaveBeenCalledExactlyOnceWith(
			path,
			expect.any(ArrayBuffer)
		);
		expect(stateManager.getFileState(path)).toMatchObject({
			remoteETag: newerETag,
			remoteHash: 'new-hash',
		});
		expect(stateManager.getFileState(path)?.deleteAwaitingDelta).toBeUndefined();
	});

	it('keeps the remote edit pending if the deleted file reappears during download', async () => {
		const path = 'notes/test.md';
		stateManager.setLastSyncTime(Date.now());
		stateManager.setDeltaLink('delta-link-1', true);
		stateManager.setFileState(path, {
			path,
			localMtime: 50,
			remoteHash: 'known-hash',
			size: 10,
			remoteModifiedTime: 100,
			oneDriveId: 'remote-id',
		});
		mockEventManager.getDirtyFiles.mockReturnValue([{ path, type: LocalChangeType.DELETE }]);
		let recreated = false;
		mockApp.vault.adapter.exists.mockImplementation(
			async (candidate: string) => candidate !== path || recreated
		);
		mockFileOps.downloadFile.mockImplementationOnce(async () => {
			recreated = true;
			return new ArrayBuffer(10);
		});
		mockClient.getDelta.mockResolvedValue({
			items: [makeRemoteFile(path, { id: 'remote-id' })],
			deltaLink: 'delta-link-2',
		});

		await syncEngine.performSync();

		expect(mockFileOps.deleteFile).not.toHaveBeenCalled();
		expect(mockApp.vault.adapter.writeBinary).not.toHaveBeenCalled();
		expect(stateManager.getPendingRemoteItems()).toEqual([
			expect.objectContaining({ id: 'remote-id', __resolvedVaultPath: path }),
		]);

		recreated = false;
		mockClient.getDelta.mockResolvedValue({ items: [], deltaLink: 'delta-link-3' });
		await syncEngine.performSync();

		expect(mockFileOps.deleteFile).not.toHaveBeenCalled();
		expect(mockApp.vault.adapter.writeBinary).toHaveBeenCalledExactlyOnceWith(
			path,
			expect.any(ArrayBuffer)
		);
		expect(stateManager.getPendingRemoteItems()).toEqual([]);
	});

	it('skips downloading same-size files on first sync and stores state only', async () => {
		mockClient.getDelta.mockResolvedValue({
			items: [makeRemoteFile('notes/test.md', { id: 'remote-id', size: 100 })],
			deltaLink: 'delta-link-2',
		});
		mockApp.vault.getAbstractFileByPath.mockReturnValue(
			makeTFile('notes/test.md', 100, Date.now())
		);

		await syncEngine.performSync();

		expect(mockFileOps.downloadFile).not.toHaveBeenCalled();
		expect(stateManager.getFileState('notes/test.md')).toMatchObject({
			path: 'notes/test.md',
			oneDriveId: 'remote-id',
			size: 100,
		});
	});

	it('downloads different-size files on first sync', async () => {
		mockClient.getDelta.mockResolvedValue({
			items: [makeRemoteFile('notes/test.md', { id: 'remote-id', size: 100 })],
			deltaLink: 'delta-link-2',
		});
		mockApp.vault.getAbstractFileByPath.mockReturnValue(makeTFile('notes/test.md', 50, Date.now()));

		await syncEngine.performSync();

		expect(mockFileOps.downloadFile).toHaveBeenCalledWith('remote-id');
	});

	it('skips unchanged remote files when the hash matches stored state', async () => {
		stateManager.setLastSyncTime(Date.now());
		stateManager.setFileState('notes/test.md', {
			path: 'notes/test.md',
			localMtime: 1,
			remoteHash: 'abc',
			size: 10,
			remoteModifiedTime: 2,
			oneDriveId: 'remote-id',
		});
		mockClient.getDelta.mockResolvedValue({
			items: [
				makeRemoteFile('notes/test.md', {
					id: 'remote-id',
					file: { mimeType: 'text/plain', hashes: { quickXorHash: 'abc' } },
				}),
			],
			deltaLink: 'delta-link-2',
		});

		await syncEngine.performSync();

		expect(mockFileOps.downloadFile).not.toHaveBeenCalled();
	});

	it('filters .obsidian files out of delta results', async () => {
		stateManager.setLastSyncTime(Date.now());
		mockClient.getDelta.mockResolvedValue({
			items: [
				makeRemoteItem({
					id: 'obsidian-id',
					name: 'config',
					size: 25,
					file: { mimeType: 'application/json', hashes: { quickXorHash: 'obsidian-hash' } },
					parentReference: { id: 'parent-id', path: '/drive/root:/remote/root/.obsidian' },
				}),
			],
			deltaLink: 'delta-link-2',
		});

		await syncEngine.performSync();

		expect(mockFileOps.downloadFile).not.toHaveBeenCalled();
		expect(mockApp.vault.adapter.writeBinary).not.toHaveBeenCalled();
	});

	it('uses a separate delta token stream for .obsidian scope when enabled', async () => {
		stateManager.setLastSyncTime(Date.now());
		stateManager.setDeltaLink('main-delta-old');
		stateManager.setObsidianDeltaLink('obsidian-delta-old');
		syncEngine = new SyncEngine(
			mockApp as any,
			mockFileOps as any,
			mockClient as any,
			stateManager,
			conflictResolver,
			mockEventManager as any,
			'.obsidian',
			{
				remoteRoot: '/remote/root',
				shouldSyncPath: (path) => shouldSyncVaultPath(path, true, false, '.obsidian'),
			}
		);
		mockClient.getDelta
			.mockResolvedValueOnce({
				items: [makeRemoteFile('notes/test.md', { id: 'remote-main-id' })],
				deltaLink: 'main-delta-new',
			})
			.mockResolvedValueOnce({
				items: [makeRemoteFile('.obsidian/community-plugins.json', { id: 'remote-obsidian-id' })],
				deltaLink: 'obsidian-delta-new',
			});
		mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
			makeTFile(path, 10, Date.now())
		);

		await seedCurrentIgnoreRules(syncEngine, stateManager);
		await syncEngine.performSync();

		expect(mockClient.getDelta).toHaveBeenNthCalledWith(1, 'main-delta-old', '/remote/root');
		expect(mockClient.getDelta).toHaveBeenNthCalledWith(
			2,
			'obsidian-delta-old',
			'/remote/root',
			'.obsidian'
		);
		expect(stateManager.getDeltaLink()).toBe('main-delta-new');
		expect(stateManager.getObsidianDeltaLink()).toBe('obsidian-delta-new');
	});

	it('preserves the .obsidian delta token when .obsidian scope is disabled', async () => {
		stateManager.setLastSyncTime(Date.now());
		stateManager.setObsidianDeltaLink('obsidian-delta-existing');
		mockClient.getDelta.mockResolvedValue({ items: [], deltaLink: 'main-delta-new' });

		await seedCurrentIgnoreRules(syncEngine, stateManager);
		await syncEngine.performSync();

		expect(mockClient.getDelta).toHaveBeenCalledTimes(1);
		expect(stateManager.getDeltaLink()).toBe('main-delta-new');
		expect(stateManager.getObsidianDeltaLink()).toBe('obsidian-delta-existing');
	});

	it('runs the .obsidian delta stream when only syncAppSettings is enabled', async () => {
		stateManager.setLastSyncTime(Date.now());
		syncEngine = new SyncEngine(
			mockApp as any,
			mockFileOps as any,
			mockClient as any,
			stateManager,
			conflictResolver,
			mockEventManager as any,
			'.obsidian',
			{
				remoteRoot: '/remote/root',
				// syncPluginManifests=false, syncAppSettings=true
				shouldSyncPath: (path) => shouldSyncVaultPath(path, false, true, '.obsidian'),
			}
		);
		mockClient.getDelta
			.mockResolvedValueOnce({ items: [], deltaLink: 'main-delta-new' })
			.mockResolvedValueOnce({ items: [], deltaLink: 'obsidian-delta-new' });

		await syncEngine.performSync();

		expect(mockClient.getDelta).toHaveBeenCalledTimes(2);
		expect(mockClient.getDelta).toHaveBeenNthCalledWith(2, undefined, '/remote/root', '.obsidian');
		expect(stateManager.getObsidianDeltaLink()).toBe('obsidian-delta-new');
	});

	it.each([
		['private/', 'private/secret.md', true],
		['private/', 'private/sub/secret.md', true],
		['private/', 'notes/private/secret.md', true],
		['*.tmp', 'notes/draft.tmp', true],
		['*.tmp', 'notes/draft.tmp.md', false],
		['notes/*.md', 'notes/draft.md', true],
		['notes/*.md', 'notes/sub/draft.md', false],
		['notes/**', 'notes/sub/draft.md', true],
		['./notes/[draft].md', 'notes/[draft].md', false],
		['/notes/[draft].md', 'notes/d.md', true],
		['# draft.md', 'draft.md', false],
		['!draft.md', 'draft.md', false],
	])('applies .syncIgnore pattern %s to %s (ignored: %s)', async (pattern, path, ignored) => {
		stateManager.setLastSyncTime(Date.now());
		mockApp.vault.adapter.read.mockResolvedValue(pattern);
		mockClient.getDelta.mockResolvedValue({
			items: [makeRemoteFile(path, { id: 'remote-id' })],
			deltaLink: 'delta-link-2',
		});
		mockApp.vault.getAbstractFileByPath.mockReturnValue(makeTFile(path, 10, Date.now()));

		await syncEngine.performSync();

		expect(mockApp.vault.adapter.read).toHaveBeenCalledWith('.syncIgnore');
		if (ignored) {
			expect(mockFileOps.downloadFile).not.toHaveBeenCalled();
		} else {
			expect(mockFileOps.downloadFile).toHaveBeenCalledExactlyOnceWith('remote-id');
			expect(mockApp.vault.adapter.writeBinary).toHaveBeenCalledWith(path, expect.any(ArrayBuffer));
		}
	});

	it.each([
		[
			'draft?.md',
			['draft1.md', 'notes/drafta.md'],
			['draf.md', 'draft.md', 'draft12.md', 'draft/.md'],
		],
		['draft[ab].md', ['drafta.md', 'notes/draftb.md'], ['draftc.md', 'draft[ab].md']],
		['draft[0-9].md', ['draft1.md'], ['drafta.md']],
		[
			'draft[!ab].md',
			['draftc.md', 'notes/draft1.md'],
			['drafta.md', 'notes/draftb.md', 'draft.md'],
		],
		['/draft[[:digit:]].md', ['draft1.md'], ['drafta.md', 'notes/draft1.md', 'draft12.md']],
		['draft[]].md', ['draft].md'], ['draft[.md', 'draft.md']],
		[
			'private',
			['private', 'private/a.md', 'notes/private/a.md'],
			['notes/private.md', 'private-notes/a.md'],
		],
		[
			'private/',
			['private/a.md', 'notes/private/a.md'],
			['private', 'notes/private', 'private-notes/a.md'],
		],
		['/private/', ['private/a.md'], ['private', 'notes/private/a.md']],
		['attachments/videos/', ['attachments/videos/a.md'], ['notes/attachments/videos/a.md']],
		[
			'attachments/**/scratch.md',
			['attachments/scratch.md', 'attachments/one/two/scratch.md'],
			['notes/attachments/scratch.md'],
		],
		['# comment\r\n  private/  \r\n!private/a.md', ['private/a.md'], ['notes/keep.md']],
		['./private/', ['notes/private/a.md'], ['notes/Private/a.md']],
		['*secret.md\n./!secret.md', ['notes/!secret.md'], ['notes/keep.md']],
		['notes\\private\\', ['notes/private/a.md'], ['other/notes/private/a.md']],
		['attachments\\videos\\', ['attachments/videos/a.md'], ['other/attachments/videos/a.md']],
		['# comment', ['notes/desktop.ini'], ['backup.tmp/keep.md']],
	])('filters remote paths with .syncIgnore pattern %s', async (pattern, ignored, kept) => {
		stateManager.setLastSyncTime(Date.now());
		mockApp.vault.adapter.read.mockResolvedValue(pattern);
		mockClient.getDelta.mockResolvedValue({
			items: [...ignored, ...kept].map((path) => makeRemoteFile(path, { id: path })),
			deltaLink: 'ignore-pattern-delta-link',
		});

		await syncEngine.performSync();

		expect(mockFileOps.downloadFile.mock.calls.map(([id]) => id).sort()).toEqual([...kept].sort());
	});

	it.each(['upgrade', 'removed rule', 'matcher update'] as const)(
		'compares a newly included local file and downloads a cloud-only file after %s',
		async (transition) => {
			const shared = transition === 'matcher update' ? 'drafta.md' : 'draft.md';
			const cloudOnly = transition === 'matcher update' ? 'readmea.md' : 'readme.md';
			let rules = '';
			const queue = new ConflictQueue(
				mockApp as any,
				stateManager,
				mockEventManager as any,
				'.obsidian'
			);
			conflictResolver.setStrategy(ConflictResolutionStrategy.MANUAL);
			syncEngine = new SyncEngine(
				mockApp as any,
				mockFileOps as any,
				mockClient as any,
				stateManager,
				conflictResolver,
				mockEventManager as any,
				'.obsidian',
				{ remoteRoot: '/remote/root', conflictQueue: queue }
			);

			if (transition === 'removed rule') {
				mockApp.vault.adapter.read.mockResolvedValue('draft.md\nreadme.md');
				await syncEngine.performSync();
				stateManager.loadState(JSON.parse(JSON.stringify(stateManager.prepareForSave())));
				mockApp.vault.adapter.read.mockResolvedValue('');
			} else {
				stateManager.setLastSyncTime(1_000);
				stateManager.setDeltaLink('legacy-ignore-cursor', true);
				// Before PR #276, the regex interpreted ? as optional.
				rules = 'draft?.md\nreadme?.md';
				if (transition === 'matcher update') {
					// The first library version treated ! as a literal class member.
					const previousRules = ['draft[!ab].md', 'readme[!ab].md'];
					rules = previousRules.join('\n');
					stateManager.setIgnoreRulesFingerprint(
						hashContent(
							new TextEncoder().encode(
								JSON.stringify([1, SyncEngine['DEFAULT_IGNORE_PATTERNS'], previousRules])
							)
						)
					);
				}
				mockApp.vault.adapter.read.mockResolvedValue(rules);
			}
			mockClient.getDelta.mockClear().mockImplementation(async (cursor) => ({
				items: cursor ? [] : [makeRemoteFile(shared, { size: 64 }), makeRemoteFile(cloudOnly)],
				deltaLink: 'refreshed-cursor',
			}));
			(mockApp.vault.getFiles as Mock).mockReturnValue([makeTFile(shared, 10, 2_000)]);
			mockApp.vault.getAbstractFileByPath.mockImplementation((path) =>
				path === shared ? makeTFile(shared, 10, 2_000) : null
			);

			await syncEngine.performSync();

			expect(mockClient.getDelta).toHaveBeenCalledWith(undefined, '/remote/root');
			expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
			expect(queue.getAll()).toEqual([expect.objectContaining({ path: shared })]);
			expect(mockFileOps.downloadFile).toHaveBeenCalledWith(cloudOnly + '-id');
			expect(mockApp.vault.adapter.writeBinary).toHaveBeenCalledWith(
				cloudOnly,
				expect.any(ArrayBuffer)
			);

			const lines = rules.split('\n').reverse();
			const content = [...lines, lines[0]].join('\n');
			mockApp.vault.adapter.read.mockResolvedValue('# comment\n' + content);
			stateManager.loadState(JSON.parse(JSON.stringify(stateManager.prepareForSave())));
			await syncEngine.performSync();

			expect(mockClient.getDelta).toHaveBeenLastCalledWith('refreshed-cursor', '/remote/root');
		}
	);

	it('filters deeply nested .obsidian paths from remote changes', async () => {
		const lastSyncTime = 1_000;
		stateManager.setLastSyncTime(lastSyncTime);
		// .syncIgnore is empty; .obsidian/** exclusion is built-in
		mockApp.vault.adapter.read.mockResolvedValue('');
		mockClient.getDelta.mockResolvedValue({
			items: [
				makeRemoteFile('.obsidian/plugins/foo/main.js', { id: 'plugin-id' }),
				makeRemoteFile('.obsidian/workspace.json', { id: 'workspace-id' }),
				makeRemoteFile('notes/keep.md', { id: 'keep-id' }),
			],
			deltaLink: 'delta-link-3',
		});
		mockApp.vault.getAbstractFileByPath.mockReturnValue(
			makeTFile('notes/keep.md', 10, lastSyncTime)
		);

		await syncEngine.performSync();

		expect(mockFileOps.downloadFile).toHaveBeenCalledTimes(1);
		expect(mockFileOps.downloadFile).toHaveBeenCalledWith('keep-id');
	});

	it('removes ignored local dirty paths based on .syncIgnore', async () => {
		stateManager.setLastSyncTime(Date.now());
		mockApp.vault.adapter.read.mockResolvedValue('private/');
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/private', type: LocalChangeType.FOLDER_CREATE },
			{ path: 'notes/private/local.md', type: LocalChangeType.MODIFY },
		]);

		await syncEngine.performSync();

		expect(mockEventManager.removeDirtyPaths).toHaveBeenCalledWith([
			'notes/private',
			'notes/private/local.md',
		]);
		expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
	});

	it('ignores default temporary file patterns for local changes', async () => {
		stateManager.setLastSyncTime(Date.now());
		const ignoredPaths = [
			'~$anything.docx',
			'~$foo.pptx',
			'A/B/~$foo.xlsx',
			'something.tmp',
			'A/B/something.tmp',
			'.~lock.file.odt#',
			'.DS_Store',
			'A/.DS_Store',
			'Thumbs.db',
			'A/Thumbs.db',
			'desktop.ini',
			'A/B/desktop.ini',
		];
		mockEventManager.getDirtyFiles.mockReturnValue(
			ignoredPaths.map((path) => ({ path, type: LocalChangeType.MODIFY }))
		);

		await syncEngine.performSync();

		expect(mockEventManager.removeDirtyPaths).toHaveBeenCalledWith(ignoredPaths);
		expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
	});

	it('does not ignore normal files that resemble temporary patterns', async () => {
		stateManager.setLastSyncTime(Date.now());
		const normalPaths = ['Notes.md', 'A/B/report.docx', 'photo.png', 'weird~$name.md', 'data.tmpl'];
		mockEventManager.getDirtyFiles.mockReturnValue(
			normalPaths.map((path) => ({ path, type: LocalChangeType.MODIFY }))
		);
		mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
			makeTFile(path, 100, Date.now())
		);

		await syncEngine.performSync();

		expect(mockEventManager.removeDirtyPaths).not.toHaveBeenCalled();
		expect(mockFileOps.uploadFile.mock.calls.map((call) => call[0]).sort()).toEqual(
			normalPaths.map((path) => `/remote/root/${path}`).sort()
		);
	});

	it('filters default temporary file patterns from remote changes and deletes', async () => {
		stateManager.setLastSyncTime(Date.now());
		stateManager.setFileState('Thumbs.db', {
			path: 'Thumbs.db',
			localMtime: 1,
			remoteHash: 'thumbs-hash',
			size: 10,
			remoteModifiedTime: 2,
			oneDriveId: 'thumbs-id',
		});
		mockClient.getDelta.mockResolvedValue({
			items: [
				makeRemoteFile('~$anything.docx', { id: 'office-docx-id' }),
				makeRemoteFile('~$foo.pptx', { id: 'office-pptx-id' }),
				makeRemoteFile('A/B/~$foo.xlsx', { id: 'office-xlsx-id' }),
				makeRemoteFile('something.tmp', { id: 'tmp-root-id' }),
				makeRemoteFile('A/B/something.tmp', { id: 'tmp-nested-id' }),
				makeRemoteFile('.~lock.file.odt#', { id: 'libreoffice-lock-id' }),
				makeRemoteFile('.DS_Store', { id: 'ds-store-root-id' }),
				makeRemoteFile('A/.DS_Store', { id: 'ds-store-id' }),
				makeRemoteDelete('Thumbs.db', { id: 'thumbs-id' }),
				makeRemoteFile('A/Thumbs.db', { id: 'thumbs-nested-id' }),
				makeRemoteFile('desktop.ini', { id: 'desktop-ini-root-id' }),
				makeRemoteFile('A/B/desktop.ini', { id: 'desktop-ini-id' }),
				makeRemoteFile('keep.md', { id: 'keep-id' }),
			],
			deltaLink: 'delta-link-2',
		});
		mockApp.vault.getAbstractFileByPath.mockReturnValue(makeTFile('keep.md', 10, Date.now()));

		await seedCurrentIgnoreRules(syncEngine, stateManager);
		await syncEngine.performSync();

		expect(mockFileOps.downloadFile).toHaveBeenCalledTimes(1);
		expect(mockFileOps.downloadFile).toHaveBeenCalledWith('keep-id');
		expect(mockApp.fileManager.trashFile).not.toHaveBeenCalled();
	});

	it('throws and shows an error notice when sync fails', async () => {
		mockClient.getDelta.mockRejectedValue(new Error('delta failed'));

		await expect(syncEngine.performSync()).rejects.toThrow('delta failed');
		expect(trackingNotice.calls).toContainEqual(['OneDrive sync failed: delta failed', undefined]);
	});

	it('clears dirty files after a successful sync', async () => {
		stateManager.setLastSyncTime(Date.now());
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/test.md', type: LocalChangeType.MODIFY },
		]);
		mockApp.vault.getAbstractFileByPath.mockReturnValue(
			makeTFile('notes/test.md', 100, Date.now())
		);

		await syncEngine.performSync();

		expect(mockEventManager.clearDirtyFiles).toHaveBeenCalledTimes(1);
	});

	it('continues after one generic operation failure and persists sync progress', async () => {
		stateManager.setLastSyncTime(Date.now());
		mockClient.getDelta.mockResolvedValue({ items: [], deltaLink: 'delta-link-2' });
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/fails.md', type: LocalChangeType.MODIFY },
			{ path: 'notes/succeeds.md', type: LocalChangeType.MODIFY },
		]);
		mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
			makeTFile(path, 100, Date.now())
		);
		mockFileOps.uploadFile.mockImplementation(async (remotePath: string) => {
			if (remotePath.endsWith('/notes/fails.md')) {
				throw new Error('single upload failed');
			}
			return makeRemoteItem({
				id: 'succeeds-id',
				name: 'succeeds.md',
				file: { mimeType: 'text/plain', hashes: { quickXorHash: 'succeeds-hash' } },
			});
		});

		await syncEngine.performSync();

		expect(mockFileOps.uploadFile).toHaveBeenCalledTimes(2);
		expect(stateManager.getDeltaLink()).toBe('delta-link-2');
		expect(stateManager.getLastSyncTime()).toBeGreaterThan(0);
		expect(stateManager.getFileState('notes/succeeds.md')).toMatchObject({
			oneDriveId: 'succeeds-id',
		});
		expect(stateManager.getFileState('notes/fails.md')).toBeUndefined();
		expect(mockEventManager.clearDirtyFiles).not.toHaveBeenCalled();
		expect(mockEventManager.removeDirtyPaths).toHaveBeenCalledWith(['notes/succeeds.md']);
		expect(mockEventManager.addDirtyFile).toHaveBeenCalledWith('notes/fails.md', 'modify');
	});

	it.each([423, 501])('defers HTTP %s failures without aborting the sync', async (statusCode) => {
		stateManager.setLastSyncTime(Date.now());
		mockClient.getDelta.mockResolvedValue({ items: [], deltaLink: `delta-link-${statusCode}` });
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/locked.docx', type: LocalChangeType.MODIFY },
			{ path: 'notes/ok.md', type: LocalChangeType.MODIFY },
		]);
		mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
			makeTFile(path, 100, Date.now())
		);
		mockFileOps.uploadFile.mockImplementation(async (remotePath: string) => {
			if (remotePath.endsWith('/notes/locked.docx')) {
				throw new OneDriveError(`HTTP ${statusCode}`, 'transient', statusCode);
			}
			return makeRemoteItem({
				id: 'ok-id',
				name: 'ok.md',
				file: { mimeType: 'text/plain', hashes: { quickXorHash: 'ok-hash' } },
			});
		});

		await syncEngine.performSync();

		expect(stateManager.getDeltaLink()).toBe(`delta-link-${statusCode}`);
		expect(stateManager.getFileState('notes/ok.md')).toMatchObject({ oneDriveId: 'ok-id' });
		expect(stateManager.getFileState('notes/locked.docx')).toBeUndefined();
		expect(mockEventManager.addDirtyFile).toHaveBeenCalledWith('notes/locked.docx', 'modify');
		expect(trackingNotice.calls).toContainEqual([
			'OneDrive sync: 1 file synced; 1 file will retry automatically (1 locked/deferred)',
			undefined,
		]);
	});

	it('eventually syncs a locked file on a later run after advancing the delta cursor', async () => {
		stateManager.setLastSyncTime(Date.now());
		mockClient.getDelta
			.mockResolvedValueOnce({ items: [], deltaLink: 'delta-link-after-locked' })
			.mockResolvedValueOnce({ items: [], deltaLink: 'delta-link-after-success' });
		mockEventManager.getDirtyFiles
			.mockReturnValueOnce([
				{ path: 'notes/locked.docx', type: LocalChangeType.MODIFY },
				{ path: 'notes/other.md', type: LocalChangeType.MODIFY },
			])
			.mockReturnValueOnce([{ path: 'notes/locked.docx', type: LocalChangeType.MODIFY }]);
		mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
			makeTFile(path, 100, Date.now())
		);
		mockFileOps.uploadFile.mockImplementation(async (remotePath: string) => {
			if (remotePath.endsWith('/notes/locked.docx')) {
				throw new OneDriveError('Locked', 'locked', 423);
			}
			return makeRemoteItem({
				id: 'other-id',
				name: 'other.md',
				file: { mimeType: 'text/plain', hashes: { quickXorHash: 'other-hash' } },
			});
		});

		await syncEngine.performSync();

		expect(stateManager.getDeltaLink()).toBe('delta-link-after-locked');
		expect(stateManager.getFileState('notes/locked.docx')).toBeUndefined();
		expect(mockEventManager.addDirtyFile).toHaveBeenCalledWith('notes/locked.docx', 'modify');

		mockFileOps.uploadFile.mockImplementation(async (remotePath: string) =>
			makeRemoteItem({
				id: remotePath.endsWith('/notes/locked.docx') ? 'locked-id' : 'other-id',
				name: remotePath.split('/').pop() ?? 'uploaded.md',
				file: { mimeType: 'text/plain', hashes: { quickXorHash: 'uploaded-hash' } },
			})
		);

		await syncEngine.performSync();

		expect(stateManager.getDeltaLink()).toBe('delta-link-after-success');
		expect(stateManager.getFileState('notes/locked.docx')).toMatchObject({
			oneDriveId: 'locked-id',
			remoteHash: 'uploaded-hash',
		});
		expect(mockEventManager.clearDirtyFiles).toHaveBeenCalledTimes(1);
	});

	it('collects multiple operation failures while completing the remaining operations', async () => {
		stateManager.setLastSyncTime(Date.now());
		mockClient.getDelta.mockResolvedValue({ items: [], deltaLink: 'delta-link-multi' });
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/fails-a.md', type: LocalChangeType.MODIFY },
			{ path: 'notes/ok-a.md', type: LocalChangeType.MODIFY },
			{ path: 'notes/fails-b.md', type: LocalChangeType.MODIFY },
			{ path: 'notes/ok-b.md', type: LocalChangeType.MODIFY },
		]);
		mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
			makeTFile(path, 100, Date.now())
		);
		mockFileOps.uploadFile.mockImplementation(async (remotePath: string) => {
			const name = remotePath.split('/').pop() ?? remotePath;
			if (name.startsWith('fails-')) {
				throw new Error(`${name} failed`);
			}
			return makeRemoteItem({
				id: `${name}-id`,
				name,
				file: { mimeType: 'text/plain', hashes: { quickXorHash: `${name}-hash` } },
			});
		});

		await syncEngine.performSync();

		expect(mockFileOps.uploadFile).toHaveBeenCalledTimes(4);
		expect(stateManager.getDeltaLink()).toBe('delta-link-multi');
		expect(stateManager.getFileState('notes/ok-a.md')).toBeDefined();
		expect(stateManager.getFileState('notes/ok-b.md')).toBeDefined();
		expect(stateManager.getFileState('notes/fails-a.md')).toBeUndefined();
		expect(stateManager.getFileState('notes/fails-b.md')).toBeUndefined();
		expect(mockEventManager.addDirtyFile).toHaveBeenCalledWith('notes/fails-a.md', 'modify');
		expect(mockEventManager.addDirtyFile).toHaveBeenCalledWith('notes/fails-b.md', 'modify');
		expect(trackingNotice.calls).toContainEqual([
			'OneDrive sync: 2 files synced; 2 files will retry automatically (0 locked/deferred)',
			undefined,
		]);
	});

	it('backfills missing config file hashes without generating a modify change', async () => {
		const configPath = '.obsidian/app.json';
		const content = new TextEncoder().encode('{"theme":"moonstone"}');
		const expectedHash = hashContent(content);

		stateManager.setLastSyncTime(Date.now());
		stateManager.setFileState(configPath, {
			path: configPath,
			localMtime: 100,
			remoteHash: 'remote-hash',
			size: 10,
			remoteModifiedTime: 200,
			oneDriveId: 'config-id',
			localContentHash: undefined,
		});
		syncEngine = new SyncEngine(
			mockApp as any,
			mockFileOps as any,
			mockClient as any,
			stateManager,
			conflictResolver,
			mockEventManager as any,
			'.obsidian',
			{
				remoteRoot: '/remote/root',
				shouldSyncPath: (path) => path === configPath,
			}
		);
		mockApp.vault.adapter.stat.mockImplementation(async (path: string) =>
			path === configPath ? { type: 'file', mtime: 300, size: content.byteLength, ctime: 0 } : null
		);
		mockApp.vault.adapter.readBinary.mockImplementation(async (path: string) =>
			path === configPath ? content.buffer.slice(0) : new ArrayBuffer(0)
		);

		await syncEngine.performSync();

		expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
		expect(stateManager.getFileState(configPath)).toMatchObject({
			path: configPath,
			localMtime: 300,
			size: content.byteLength,
			localContentHash: expectedHash,
		});
	});

	it('uploads config files when the stored hash differs from the current content hash', async () => {
		const configPath = '.obsidian/app.json';
		const content = new TextEncoder().encode('{"theme":"ember"}');
		const expectedHash = hashContent(content);

		stateManager.setLastSyncTime(Date.now());
		stateManager.setFileState(configPath, {
			path: configPath,
			localMtime: 100,
			remoteHash: 'remote-hash',
			size: 10,
			remoteModifiedTime: 200,
			oneDriveId: 'config-id',
			remoteETag: '"config-v1"',
			localContentHash: 'previous-hash',
		});
		syncEngine = new SyncEngine(
			mockApp as any,
			mockFileOps as any,
			mockClient as any,
			stateManager,
			conflictResolver,
			mockEventManager as any,
			'.obsidian',
			{
				remoteRoot: '/remote/root',
				shouldSyncPath: (path) => path === configPath,
			}
		);
		mockApp.vault.adapter.stat.mockImplementation(async (path: string) =>
			path === configPath ? { type: 'file', mtime: 300, size: content.byteLength, ctime: 0 } : null
		);
		mockApp.vault.adapter.readBinary.mockImplementation(async (path: string) =>
			path === configPath ? content.buffer.slice(0) : new ArrayBuffer(0)
		);

		await syncEngine.performSync();

		expect(mockFileOps.uploadFile).toHaveBeenCalledWith(
			'/remote/root/.obsidian/app.json',
			expect.any(ArrayBuffer),
			undefined,
			'"config-v1"',
			'config-id'
		);
		expect(stateManager.getFileState(configPath)).toMatchObject({
			path: configPath,
			localContentHash: expectedHash,
		});
	});

	it('updates tracked mtime without uploading when a config file hash still matches', async () => {
		const configPath = '.obsidian/app.json';
		const content = new TextEncoder().encode('{"theme":"moonstone"}');
		const expectedHash = hashContent(content);

		stateManager.setLastSyncTime(Date.now());
		stateManager.setFileState(configPath, {
			path: configPath,
			localMtime: 100,
			remoteHash: 'remote-hash',
			size: 10,
			remoteModifiedTime: 200,
			oneDriveId: 'config-id',
			localContentHash: expectedHash,
		});
		syncEngine = new SyncEngine(
			mockApp as any,
			mockFileOps as any,
			mockClient as any,
			stateManager,
			conflictResolver,
			mockEventManager as any,
			'.obsidian',
			{
				remoteRoot: '/remote/root',
				shouldSyncPath: (path) => path === configPath,
			}
		);
		mockApp.vault.adapter.stat.mockImplementation(async (path: string) =>
			path === configPath ? { type: 'file', mtime: 350, size: content.byteLength, ctime: 0 } : null
		);
		mockApp.vault.adapter.readBinary.mockImplementation(async (path: string) =>
			path === configPath ? content.buffer.slice(0) : new ArrayBuffer(0)
		);

		await syncEngine.performSync();

		expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
		expect(stateManager.getFileState(configPath)).toMatchObject({
			path: configPath,
			localMtime: 350,
			size: content.byteLength,
			localContentHash: expectedHash,
		});
	});

	it('removes downloaded paths from the dirty set', async () => {
		stateManager.setLastSyncTime(Date.now());
		mockClient.getDelta.mockResolvedValue({
			items: [makeRemoteFile('notes/test.md', { id: 'remote-id' })],
			deltaLink: 'delta-link-2',
		});
		mockApp.vault.getAbstractFileByPath.mockReturnValue(makeTFile('notes/test.md', 10, Date.now()));

		await syncEngine.performSync();

		expect(mockEventManager.removeDirtyPaths).toHaveBeenCalledWith(['notes/test.md']);
	});

	it('shows a persistent progress notice for five or more operations', async () => {
		stateManager.setLastSyncTime(Date.now());
		const changes = Array.from({ length: 5 }, (_, index) => ({
			path: `notes/file-${index}.md`,
			type: LocalChangeType.MODIFY,
		}));
		mockEventManager.getDirtyFiles.mockReturnValue(changes);
		mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
			makeTFile(path, 10, Date.now())
		);

		await syncEngine.performSync();

		expect(trackingNotice.calls).toContainEqual(['Syncing: 0/5 files...', 0]);
	});

	describe('notification level', () => {
		function makeEngineWithLevel(level: 'all' | 'errors' | 'off') {
			return new SyncEngine(
				mockApp as any,
				mockFileOps as any,
				mockClient as any,
				stateManager,
				conflictResolver,
				mockEventManager as any,
				'.obsidian',
				{ remoteRoot: '/remote/root', getNotificationLevel: () => level }
			);
		}

		function seedFiveModifies() {
			stateManager.setLastSyncTime(Date.now());
			const changes = Array.from({ length: 5 }, (_, index) => ({
				path: `notes/file-${index}.md`,
				type: LocalChangeType.MODIFY,
			}));
			mockEventManager.getDirtyFiles.mockReturnValue(changes);
			mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
				makeTFile(path, 10, Date.now())
			);
		}

		it("suppresses the happy-path progress notice at 'errors' level", async () => {
			seedFiveModifies();

			await makeEngineWithLevel('errors').performSync();

			expect(trackingNotice.calls).not.toContainEqual(['Syncing: 0/5 files...', 0]);
		});

		it("shows the progress notice at 'all' level", async () => {
			seedFiveModifies();

			await makeEngineWithLevel('all').performSync();

			expect(trackingNotice.calls).toContainEqual(['Syncing: 0/5 files...', 0]);
		});

		it("still shows the error notice at 'errors' level when sync fails", async () => {
			mockClient.getDelta.mockRejectedValue(new Error('delta failed'));

			await expect(makeEngineWithLevel('errors').performSync()).rejects.toThrow('delta failed');
			expect(trackingNotice.calls).toContainEqual([
				'OneDrive sync failed: delta failed',
				undefined,
			]);
		});

		it("suppresses even error notices at 'off' level", async () => {
			mockClient.getDelta.mockRejectedValue(new Error('delta failed'));

			await expect(makeEngineWithLevel('off').performSync()).rejects.toThrow('delta failed');
			expect(trackingNotice.calls).not.toContainEqual([
				'OneDrive sync failed: delta failed',
				undefined,
			]);
		});
	});

	it('runs multiple sync operations in parallel', async () => {
		stateManager.setLastSyncTime(Date.now());
		const changes = Array.from({ length: 3 }, (_, index) => ({
			path: `notes/file-${index}.md`,
			type: LocalChangeType.MODIFY,
		}));
		const pendingUploads = new Map<string, () => void>();
		let resolveAllUploadsStarted!: () => void;
		const allUploadsStarted = new Promise<void>((resolve, reject) => {
			const timeout = setTimeout(
				() => reject(new Error('Timed out waiting for uploads to start')),
				1000
			);
			resolveAllUploadsStarted = () => {
				clearTimeout(timeout);
				resolve();
			};
		});
		let activeUploads = 0;
		let maxActiveUploads = 0;

		mockEventManager.getDirtyFiles.mockReturnValue(changes);
		mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
			makeTFile(path, 10, Date.now())
		);
		mockFileOps.uploadFile.mockImplementation(
			(remotePath: string) =>
				new Promise((resolve) => {
					activeUploads++;
					maxActiveUploads = Math.max(maxActiveUploads, activeUploads);
					pendingUploads.set(remotePath, () => {
						activeUploads--;
						resolve(
							makeRemoteItem({
								id: `${remotePath}-id`,
								name: remotePath.split('/').pop() ?? remotePath,
								file: { mimeType: 'text/plain', hashes: { quickXorHash: `${remotePath}-hash` } },
							})
						);
					});
					if (pendingUploads.size === changes.length) {
						resolveAllUploadsStarted();
					}
				})
		);

		const syncPromise = syncEngine.performSync();

		await allUploadsStarted;
		expect(pendingUploads.size).toBe(3);
		expect(maxActiveUploads).toBeGreaterThan(1);

		for (const resolveUpload of pendingUploads.values()) {
			resolveUpload();
		}

		await syncPromise;
	});

	it('handles folder renames using atomic move API', async () => {
		stateManager.setLastSyncTime(Date.now());
		stateManager.setFolderState('old-folder-id', 'old-folder');
		stateManager.setFileState('old-folder/test.md', {
			path: 'old-folder/test.md',
			localMtime: 1,
			remoteHash: 'hash',
			size: 100,
			remoteModifiedTime: 1,
			oneDriveId: 'file-id',
		});
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'new-folder', type: LocalChangeType.FOLDER_RENAME, oldPath: 'old-folder' },
		]);
		mockFileOps.moveFile.mockResolvedValue(
			makeRemoteItem({
				id: 'old-folder-id',
				name: 'new-folder',
				folder: {},
			})
		);

		await syncEngine.performSync();

		expect(mockFileOps.moveFile).toHaveBeenCalledWith('old-folder-id', '/remote/root/new-folder');
		// Old folder state should be removed
		expect(stateManager.getFolderIdByPath('old-folder')).toBeUndefined();
		// New folder state should be set
		expect(stateManager.getFolderIdByPath('new-folder')).toBe('old-folder-id');
		// Child file state should be updated to new path
		expect(stateManager.getFileState('old-folder/test.md')).toBeUndefined();
		expect(stateManager.getFileState('new-folder/test.md')).toBeDefined();
	});

	it('creates folder at new path when folder rename has no tracked state', async () => {
		// Create fresh stateManager to ensure isolation
		const freshStateManager = new SyncStateManager();
		freshStateManager.setLastSyncTime(Date.now());

		// Reset getRoot to return empty folder tree (may be polluted by previous tests)
		const emptyRoot = { path: '', children: [] };
		mockApp.vault.getRoot.mockReturnValue(emptyRoot);

		// No folder state for 'untitled' - simulates untracked folder
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'MyFolder', type: LocalChangeType.FOLDER_RENAME, oldPath: 'Untitled' },
		]);
		// Reset and re-mock createFolder to capture the returned item
		const createFolderMock = vi.fn().mockResolvedValue(
			makeRemoteItem({
				id: 'new-folder-id',
				name: 'MyFolder',
				folder: {},
			})
		);
		const testFileOps = {
			...mockFileOps,
			createFolder: createFolderMock,
		};

		// Create a new SyncEngine with fresh state
		const freshSyncEngine = new SyncEngine(
			mockApp as any,
			testFileOps as any,
			mockClient as any,
			freshStateManager,
			conflictResolver,
			mockEventManager as any,
			'.obsidian',
			{ remoteRoot: '/remote/root' }
		);

		await freshSyncEngine.performSync();

		expect(mockFileOps.moveFile).not.toHaveBeenCalled();
		expect(createFolderMock).toHaveBeenCalledWith('/remote/root/MyFolder');
		expect(freshStateManager.getFolderIdByPath('MyFolder')).toBe('new-folder-id');
	});

	// Folder failures were log-only warnings, so a folder that could never be
	// created looked like a successful sync (#191, postmortem #195).
	describe('folder change failures', () => {
		const folderNotices = () =>
			trackingNotice.calls.filter(([message]) => message.includes('folder change(s)'));

		beforeEach(() => {
			stateManager.setLastSyncTime(Date.now());
			stateManager.setDeltaLink('prev-delta');
		});

		it('reports a failed create and skips its descendants instead of retrying the parent', async () => {
			mockEventManager.getDirtyFiles.mockReturnValue([
				{ path: 'TaskForge', type: LocalChangeType.FOLDER_CREATE },
				{ path: 'TaskForge/Settings', type: LocalChangeType.FOLDER_CREATE },
				{ path: 'TaskForge/Settings/devices', type: LocalChangeType.FOLDER_CREATE },
			]);
			mockFileOps.createFolder.mockRejectedValue(
				new Error('Failed to create folder: Invalid request')
			);

			await syncEngine.performSync();

			expect(mockFileOps.createFolder).toHaveBeenCalledTimes(1);
			expect(mockFileOps.createFolder).toHaveBeenCalledWith('/remote/root/TaskForge');
			expect(folderNotices()).toHaveLength(1);
			expect(folderNotices()[0][0]).toContain('3 folder change(s)');
		});

		it('still creates sibling folders whose ancestors succeeded', async () => {
			mockEventManager.getDirtyFiles.mockReturnValue([
				{ path: 'Broken', type: LocalChangeType.FOLDER_CREATE },
				{ path: 'Fine', type: LocalChangeType.FOLDER_CREATE },
				{ path: 'Fine/Child', type: LocalChangeType.FOLDER_CREATE },
			]);
			mockFileOps.createFolder.mockImplementation(async (remotePath: string) => {
				if (remotePath.endsWith('/Broken')) throw new Error('Invalid request');
				return makeRemoteItem({
					id: `id-${remotePath}`,
					name: remotePath.split('/').pop()!,
					folder: {},
				});
			});

			await syncEngine.performSync();

			expect(mockFileOps.createFolder).toHaveBeenCalledWith('/remote/root/Fine/Child');
			expect(stateManager.getFolderIdByPath('Fine/Child')).toBe('id-/remote/root/Fine/Child');
			expect(folderNotices()[0][0]).toContain('1 folder change(s)');
		});

		it('reports a failed delete of a tracked folder', async () => {
			stateManager.setFolderState('folder-id', 'Old');
			mockEventManager.getDirtyFiles.mockReturnValue([
				{ path: 'Old', type: LocalChangeType.FOLDER_DELETE },
			]);
			mockFileOps.deleteFile.mockRejectedValue(new Error('forbidden'));

			await syncEngine.performSync();

			expect(folderNotices()[0][0]).toContain('1 folder change(s)');
		});

		it('requeues a failed folder delete so the next sync retries it', async () => {
			stateManager.setFolderState('folder-id', 'Old');
			const deleteChange = { path: 'Old', type: LocalChangeType.FOLDER_DELETE };
			mockEventManager.getDirtyFiles.mockReturnValue([deleteChange]);
			mockFileOps.deleteFile.mockRejectedValue(new Error('network down'));

			await syncEngine.performSync();

			// Requeued after the finalize step clears the dirty queue
			expect(mockEventManager.requeueChanges).toHaveBeenCalledWith([deleteChange]);
			expect(mockEventManager.requeueChanges.mock.invocationCallOrder[0]).toBeGreaterThan(
				mockEventManager.clearDirtyFiles.mock.invocationCallOrder[0]
			);
			expect(stateManager.getFolderIdByPath('Old')).toBe('folder-id');
		});

		it('requeues a failed folder rename', async () => {
			stateManager.setFolderState('folder-id', 'Before');
			const renameChange = {
				path: 'After',
				oldPath: 'Before',
				type: LocalChangeType.FOLDER_RENAME,
			};
			mockEventManager.getDirtyFiles.mockReturnValue([renameChange]);
			mockFileOps.moveFile.mockRejectedValue(new Error('network down'));

			await syncEngine.performSync();

			expect(mockEventManager.requeueChanges).toHaveBeenCalledWith([renameChange]);
		});

		it('does not requeue failed creates, which are rediscovered every sync', async () => {
			mockEventManager.getDirtyFiles.mockReturnValue([
				{ path: 'New', type: LocalChangeType.FOLDER_CREATE },
			]);
			mockFileOps.createFolder.mockRejectedValue(new Error('Invalid request'));

			await syncEngine.performSync();

			expect(mockEventManager.requeueChanges).not.toHaveBeenCalled();
		});

		it('shows no folder notice when every folder change succeeds', async () => {
			mockEventManager.getDirtyFiles.mockReturnValue([
				{ path: 'New', type: LocalChangeType.FOLDER_CREATE },
			]);

			await syncEngine.performSync();

			expect(mockFileOps.createFolder).toHaveBeenCalledWith('/remote/root/New');
			expect(folderNotices()).toHaveLength(0);
		});
	});

	// Files changed by another app, or while Obsidian was closed, raise no
	// vault event, so a sync must find them by comparing the vault to tracked
	// state (#191).
	describe('external vault changes', () => {
		const path = 'notes/task.md';
		const original = new TextEncoder().encode('- [ ] buy milk');
		// Same length as the original: the size check alone can't see it
		const edited = new TextEncoder().encode('- [x] buy milk');

		function trackFile(
			overrides: Partial<{ localMtime: number; size: number; localContentHash: string }> = {}
		) {
			stateManager.setFileState(path, {
				path,
				localMtime: 1000,
				remoteHash: 'remote-hash',
				size: original.byteLength,
				remoteModifiedTime: 900,
				oneDriveId: 'task-id',
				remoteETag: '"task-v1"',
				localContentHash: hashContent(original),
				...overrides,
			});
		}

		function vaultHas(size: number, mtime: number, content: Uint8Array) {
			const file = makeTFile(path, size, mtime);
			mockApp.vault.getFiles.mockReturnValue([file]);
			mockApp.vault.getAbstractFileByPath.mockImplementation((p: string) =>
				p === path ? file : null
			);
			mockApp.vault.readBinary.mockResolvedValue(content.slice().buffer);
			return file;
		}

		beforeEach(() => {
			stateManager.setLastSyncTime(Date.now());
			stateManager.setDeltaLink('prev-delta');
		});

		it('uploads a tracked file whose size changed', async () => {
			trackFile();
			vaultHas(original.byteLength + 5, 2000, new TextEncoder().encode('- [ ] buy milk!!!!!'));

			await syncEngine.performSync();

			expect(mockFileOps.uploadFile).toHaveBeenCalledWith(
				'/remote/root/notes/task.md',
				expect.any(ArrayBuffer),
				undefined,
				'"task-v1"',
				'task-id'
			);
		});

		it('uploads a same-size edit whose content hash changed', async () => {
			trackFile();
			vaultHas(edited.byteLength, 2000, edited);

			await syncEngine.performSync();

			expect(mockFileOps.uploadFile).toHaveBeenCalledWith(
				'/remote/root/notes/task.md',
				expect.any(ArrayBuffer),
				undefined,
				'"task-v1"',
				'task-id'
			);
			expect(stateManager.getFileState(path)?.localContentHash).toBe(hashContent(edited));
		});

		it('records the new mtime without uploading when only the mtime changed', async () => {
			trackFile();
			vaultHas(original.byteLength, 2000, original);

			await syncEngine.performSync();

			expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
			expect(stateManager.getFileState(path)?.localMtime).toBe(2000);
		});

		it('backfills the hash without uploading when none was stored', async () => {
			trackFile({ localContentHash: undefined });
			vaultHas(original.byteLength, 2000, original);

			await syncEngine.performSync();

			expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
			expect(stateManager.getFileState(path)).toMatchObject({
				localMtime: 2000,
				localContentHash: hashContent(original),
			});
		});

		it('does not read files whose mtime and size are unchanged', async () => {
			trackFile();
			vaultHas(original.byteLength, 1000, original);

			await syncEngine.performSync();

			expect(mockApp.vault.readBinary).not.toHaveBeenCalled();
			expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
		});

		it('skips files the plugin is writing itself', async () => {
			mockEventManager.isOwnWrite.mockImplementation((p: string) => p === path);
			vaultHas(original.byteLength, 2000, original);

			await syncEngine.performSync();

			expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
		});

		it('never deletes a tracked file just because it is missing from the vault index', async () => {
			trackFile();
			mockApp.vault.getFiles.mockReturnValue([]);

			await syncEngine.performSync();

			expect(mockFileOps.deleteFile).not.toHaveBeenCalled();
			expect(stateManager.getFileState(path)).toBeDefined();
		});

		it('records the content hash for vault files on upload, so later same-size edits are caught', async () => {
			mockEventManager.getDirtyFiles.mockReturnValue([{ path, type: LocalChangeType.MODIFY }]);
			vaultHas(original.byteLength, 2000, original);

			await syncEngine.performSync();

			expect(stateManager.getFileState(path)?.localContentHash).toBe(hashContent(original));
		});
	});
});

describe('SyncEngine large-delete circuit breaker', () => {
	let stateManager: SyncStateManager;
	let conflictResolver: ConflictResolver;
	let mockFileOps: any;
	let mockClient: any;
	let mockEventManager: any;

	beforeEach(() => {
		stateManager = new SyncStateManager();
		conflictResolver = new ConflictResolver(ConflictResolutionStrategy.LAST_WRITE_WINS);
		mockFileOps = {
			uploadFile: vi.fn().mockResolvedValue({ id: 'uploaded-id', size: 100 }),
			downloadFile: vi.fn().mockResolvedValue(new ArrayBuffer(10)),
			deleteFile: vi.fn().mockResolvedValue(undefined),
			moveFile: vi.fn().mockResolvedValue({ id: 'moved-id', size: 100 }),
		};
		mockClient = {
			getDelta: vi.fn().mockResolvedValue({ items: [], deltaLink: 'delta-link-1' }),
			isSharedDrive: vi.fn().mockReturnValue(false),
		};
		mockEventManager = {
			getDirtyFiles: vi.fn().mockReturnValue([]),
			clearDirtyFiles: vi.fn(),
			addDirtyFile: vi.fn(),
			removeDirtyPaths: vi.fn(),
			markOwnWrites: vi.fn(),
			isOwnWrite: vi.fn().mockReturnValue(false),
			markInitialSyncDone: vi.fn(),
		};
	});

	function makeEngine(threshold: number, handler?: any) {
		return new SyncEngine(
			mockApp as any,
			mockFileOps,
			mockClient,
			stateManager,
			conflictResolver,
			mockEventManager,
			'.obsidian',
			{
				remoteRoot: '/remote/root',
				shouldSyncPath: () => true,
				getLargeDeleteThreshold: () => threshold,
				largeDeleteWarningHandler: handler,
			}
		);
	}

	function seedDeletes(remoteDeleteCount: number) {
		// Establish state so the engine knows the files existed; not first sync.
		stateManager.setLastSyncTime(Date.now());
		stateManager.setDeltaLink('prev-delta');
		const deletes = Array.from({ length: remoteDeleteCount }, (_, i) =>
			makeRemoteDelete(`notes/gone-${i}.md`, { id: `gone-${i}-id` })
		);
		for (let i = 0; i < remoteDeleteCount; i++) {
			const path = `notes/gone-${i}.md`;
			stateManager.setFileState(path, {
				path,
				localMtime: 1,
				remoteHash: 'h',
				size: 10,
				remoteModifiedTime: 1,
				oneDriveId: `gone-${i}-id`,
			});
			(mockApp.vault.getAbstractFileByPath as Mock).mockImplementation((p: string) =>
				p.startsWith('notes/gone-') ? makeTFile(p, 10, Date.now()) : null
			);
		}
		mockClient.getDelta.mockResolvedValue({ items: deletes, deltaLink: 'next-delta' });
	}

	it.each([
		{ label: 'old local file present', path: 'A.md', present: true },
		{ label: 'tracked file absent', path: 'A.md', present: false },
		{ label: 'tracked config file absent', path: '.obsidian/hotkeys.json', present: false },
	])('retries the failed remote download with $label (#211)', async ({ path, present }) => {
		mockApp.vault.adapter.list.mockResolvedValue({ files: [], folders: [] });
		mockApp.vault.adapter.stat.mockImplementation(async (candidate: string) =>
			present && candidate === path ? { type: 'file', size: 10, mtime: 1, ctime: 1 } : null
		);
		const handler = vi.fn().mockResolvedValue('cancel');
		const engine = makeEngine(1, handler);
		stateManager.setLastSyncTime(1);
		stateManager.setDeltaLink('prev-delta', true);
		stateManager.setFileState(path, {
			path,
			localMtime: 1,
			remoteHash: 'old-hash',
			size: 10,
			remoteModifiedTime: 1,
			oneDriveId: 'a-id',
		});
		mockApp.vault.getAbstractFileByPath.mockReturnValue(present ? makeTFile(path, 10, 1) : null);
		mockApp.vault.adapter.exists.mockImplementation(
			async (candidate: string) => present && candidate === path
		);
		mockEventManager.addDirtyFile.mockImplementation((dirtyPath, type) => {
			mockEventManager.getDirtyFiles.mockReturnValue([{ path: dirtyPath, type }]);
		});
		const item = makeRemoteFile(path, { id: 'a-id' });
		const isConfig = path.startsWith('.obsidian/');
		stateManager.setObsidianDeltaLink('prev-config-delta');
		mockClient.getDelta.mockImplementation(
			async (cursor?: string, _root?: string, subPath?: string) => ({
				items:
					isConfig === !!subPath && cursor === (subPath ? 'prev-config-delta' : 'prev-delta')
						? [item]
						: [],
				deltaLink: subPath ? 'next-config-delta' : 'next-delta',
			})
		);
		const newContent = new Uint8Array([1, 2, 3]).buffer;
		mockFileOps.downloadFile.mockRejectedValueOnce(new Error('Download unavailable'));
		mockFileOps.downloadFile.mockResolvedValue(newContent);

		await seedCurrentIgnoreRules(engine, stateManager);
		await engine.performSync();
		expect(mockFileOps.downloadFile).toHaveBeenCalledWith('a-id');
		expect(mockApp.vault.adapter.writeBinary).not.toHaveBeenCalled();
		await engine.performSync();

		expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
		expect(mockFileOps.deleteFile).not.toHaveBeenCalled();
		expect(mockApp.vault.adapter.writeBinary).toHaveBeenCalledWith(path, newContent);
		expect(mockEventManager.addDirtyFile).not.toHaveBeenCalled();
		expect(handler).not.toHaveBeenCalled();
		expect(stateManager.getDeltaLink()).toBe('next-delta');
	});

	it('checks the warning before deleting a folder remotely (#211)', async () => {
		const handler = vi.fn().mockResolvedValue('cancel');
		const engine = makeEngine(1, handler);
		stateManager.setLastSyncTime(1);
		stateManager.setFolderState('folder-id', 'Old');
		mockApp.vault.adapter.list.mockResolvedValue({ files: [], folders: [] });
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'Old', type: LocalChangeType.FOLDER_DELETE },
		]);

		await engine.performSync();

		expect(handler).toHaveBeenCalledWith(expect.objectContaining({ sampleRemoteDeletes: ['Old'] }));
		expect(mockFileOps.deleteFile).not.toHaveBeenCalled();
	});

	it('counts the files in a recursive delete rather than the parent folder (#211)', async () => {
		const handler = vi.fn().mockResolvedValue('cancel');
		const engine = makeEngine(2, handler);
		stateManager.setLastSyncTime(1);
		stateManager.setFolderState('folder-id', 'Old');
		stateManager.setFolderState('nested-id', 'Old/Nested');
		stateManager.setFileState('Old/A.md', {
			path: 'Old/A.md',
			localMtime: 1,
			remoteHash: 'hash',
			size: 10,
			remoteModifiedTime: 1,
			oneDriveId: 'id',
		});
		mockApp.vault.adapter.list.mockResolvedValue({ files: [], folders: [] });
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'Old', type: LocalChangeType.FOLDER_DELETE },
			{ path: 'Old/Nested', type: LocalChangeType.FOLDER_DELETE },
		]);

		await engine.performSync();

		expect(handler).not.toHaveBeenCalled();
		expect(mockFileOps.deleteFile).toHaveBeenCalledWith('folder-id');
	});

	it('guards config folder pruning without double-counting the file deletion (#211)', async () => {
		const handler = vi.fn().mockResolvedValue('cancel');
		const engine = makeEngine(1, handler);
		const folder = '.obsidian/plugins/example';
		const path = `${folder}/main.js`;
		stateManager.setLastSyncTime(1);
		stateManager.setFolderState('folder-id', folder);
		stateManager.setFileState(path, {
			path,
			localMtime: 1,
			remoteHash: 'hash',
			size: 10,
			remoteModifiedTime: 1,
			oneDriveId: 'main-id',
		});
		mockApp.vault.adapter.list.mockResolvedValue({ files: [], folders: [] });
		mockApp.vault.adapter.stat.mockResolvedValue(null);
		mockEventManager.getDirtyFiles.mockReturnValue([{ path, type: LocalChangeType.DELETE }]);

		await engine.performSync();

		expect(handler).toHaveBeenCalledWith(
			expect.objectContaining({
				remoteDeleteCount: 1,
				sampleRemoteDeletes: [path],
			})
		);
		expect(mockFileOps.deleteFile).not.toHaveBeenCalled();
	});

	it('does not warn when delete count is below the threshold', async () => {
		const handler = vi.fn();
		const engine = makeEngine(10, handler);
		seedDeletes(3);

		await engine.performSync();

		expect(handler).not.toHaveBeenCalled();
		expect(mockApp.fileManager.trashFile).toHaveBeenCalled();
		expect(stateManager.getDeltaLink()).toBe('next-delta');
	});

	it('does not warn when threshold is 0 (disabled)', async () => {
		const handler = vi.fn();
		const engine = makeEngine(0, handler);
		seedDeletes(50);

		await engine.performSync();

		expect(handler).not.toHaveBeenCalled();
		expect(mockApp.fileManager.trashFile).toHaveBeenCalled();
	});

	it('asks the handler when delete count meets the threshold and proceeds on "proceed"', async () => {
		const handler = vi.fn().mockResolvedValue('proceed');
		const engine = makeEngine(5, handler);
		seedDeletes(7);

		await engine.performSync();

		expect(handler).toHaveBeenCalledTimes(1);
		const info = handler.mock.calls[0][0];
		expect(info.localDeleteCount).toBe(7);
		expect(info.remoteDeleteCount).toBe(0);
		expect(info.sampleLocalDeletes).toHaveLength(7);
		expect(mockApp.fileManager.trashFile).toHaveBeenCalledTimes(7);
		expect(stateManager.getDeltaLink()).toBe('next-delta');
	});

	it('aborts without advancing the delta cursor when the user cancels', async () => {
		const handler = vi.fn().mockResolvedValue('cancel');
		const engine = makeEngine(5, handler);
		seedDeletes(7);

		await engine.performSync();

		expect(handler).toHaveBeenCalledTimes(1);
		expect(mockApp.fileManager.trashFile).not.toHaveBeenCalled();
		// Cursor still points at the pre-sync value so the user gets re-prompted next time.
		expect(stateManager.getDeltaLink()).toBe('prev-delta');
	});

	it('aborts without advancing the delta cursor when the user picks "disable"', async () => {
		const handler = vi.fn().mockResolvedValue('disable');
		const engine = makeEngine(5, handler);
		seedDeletes(7);

		await engine.performSync();

		expect(mockApp.fileManager.trashFile).not.toHaveBeenCalled();
		expect(stateManager.getDeltaLink()).toBe('prev-delta');
	});

	it('skips the warning on first sync even when many files would be touched', async () => {
		const handler = vi.fn();
		const engine = makeEngine(5, handler);
		// First sync: no prior deltaLink, no prior lastSyncTime.
		const deletes = Array.from({ length: 10 }, (_, i) =>
			makeRemoteDelete(`notes/gone-${i}.md`, { id: `gone-${i}-id` })
		);
		mockClient.getDelta.mockResolvedValue({ items: deletes, deltaLink: 'first-delta' });

		await engine.performSync();

		expect(handler).not.toHaveBeenCalled();
	});
});

describe('SyncEngine first-sync local vault enumeration', () => {
	let stateManager: SyncStateManager;
	let conflictResolver: ConflictResolver;
	let mockFileOps: any;
	let mockClient: any;
	let mockEventManager: any;

	beforeEach(() => {
		stateManager = new SyncStateManager();
		conflictResolver = new ConflictResolver(ConflictResolutionStrategy.LAST_WRITE_WINS);
		mockFileOps = {
			uploadFile: vi.fn().mockResolvedValue({ id: 'uploaded-id', size: 100 }),
			downloadFile: vi.fn().mockResolvedValue(new ArrayBuffer(10)),
			deleteFile: vi.fn().mockResolvedValue(undefined),
			moveFile: vi.fn().mockResolvedValue({ id: 'moved-id', size: 100 }),
		};
		mockClient = {
			getDelta: vi.fn().mockResolvedValue({ items: [], deltaLink: 'first-delta' }),
			isSharedDrive: vi.fn().mockReturnValue(false),
		};
		mockEventManager = {
			getDirtyFiles: vi.fn().mockReturnValue([]),
			clearDirtyFiles: vi.fn(),
			addDirtyFile: vi.fn(),
			removeDirtyPaths: vi.fn(),
			markOwnWrites: vi.fn(),
			isOwnWrite: vi.fn().mockReturnValue(false),
			markInitialSyncDone: vi.fn(),
		};
	});

	function makeEngine() {
		return new SyncEngine(
			mockApp as any,
			mockFileOps,
			mockClient,
			stateManager,
			conflictResolver,
			mockEventManager,
			'.obsidian',
			{ remoteRoot: '/remote/root' }
		);
	}

	it('uploads local-only files on first sync even when the dirty queue is empty', async () => {
		// Phone has notes that OneDrive has never seen — empty remote delta.
		const localFiles = [
			makeTFile('notes/keep.md', 10, Date.now()),
			makeTFile('Home/idea.md', 20, Date.now()),
		];
		(mockApp.vault.getFiles as Mock).mockReturnValue(localFiles);
		(mockApp.vault.getAbstractFileByPath as Mock).mockImplementation(
			(p: string) => localFiles.find((f) => f.path === p) ?? null
		);

		await makeEngine().performSync();

		const uploadedPaths = mockFileOps.uploadFile.mock.calls.map((c: any[]) => c[0]).sort();
		expect(uploadedPaths).toEqual(['/remote/root/Home/idea.md', '/remote/root/notes/keep.md']);
	});

	it('does not duplicate uploads for files already matched by remote on first sync', async () => {
		const localFiles = [
			makeTFile('notes/keep.md', 100, Date.now()), // same size as remote — should size-match
			makeTFile('notes/local-only.md', 50, Date.now()),
		];
		(mockApp.vault.getFiles as Mock).mockReturnValue(localFiles);
		(mockApp.vault.getAbstractFileByPath as Mock).mockImplementation(
			(p: string) => localFiles.find((f) => f.path === p) ?? null
		);
		mockClient.getDelta.mockResolvedValue({
			items: [makeRemoteFile('notes/keep.md', { id: 'remote-keep', size: 100 })],
			deltaLink: 'first-delta',
		});

		await makeEngine().performSync();

		const uploadedPaths = mockFileOps.uploadFile.mock.calls.map((c: any[]) => c[0]);
		expect(uploadedPaths).toEqual(['/remote/root/notes/local-only.md']);
	});

	it('ignores first-sync create events for files that already exist remotely', async () => {
		const localFiles = [makeTFile('notes/keep.md', 100, Date.now())];
		(mockApp.vault.getFiles as Mock).mockReturnValue(localFiles);
		(mockApp.vault.getAbstractFileByPath as Mock).mockImplementation(
			(p: string) => localFiles.find((f) => f.path === p) ?? null
		);
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/keep.md', type: LocalChangeType.CREATE },
		]);
		mockClient.getDelta.mockResolvedValue({
			items: [makeRemoteFile('notes/keep.md', { id: 'remote-keep', size: 100 })],
			deltaLink: 'first-delta',
		});

		await makeEngine().performSync();

		expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
		expect(mockFileOps.downloadFile).not.toHaveBeenCalled();
		expect(stateManager.getFileState('notes/keep.md')).toBeDefined();
	});

	// Sibling-case 1: remote item is deleted — the CREATE dirty entry must NOT be
	// suppressed; the file should be re-uploaded so it reappears in OneDrive.
	it('does not suppress first-sync create events when the remote item is deleted', async () => {
		const localFiles = [makeTFile('notes/revived.md', 50, Date.now())];
		(mockApp.vault.getFiles as Mock).mockReturnValue(localFiles);
		(mockApp.vault.getAbstractFileByPath as Mock).mockImplementation(
			(p: string) => localFiles.find((f) => f.path === p) ?? null
		);
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/revived.md', type: LocalChangeType.CREATE },
		]);
		// Remote has a tombstone for this path
		mockClient.getDelta.mockResolvedValue({
			items: [
				makeRemoteFile('notes/revived.md', {
					id: 'remote-revived',
					size: 50,
					deleted: { '@odata.type': '#microsoft.graph.deleted' } as any,
				}),
			],
			deltaLink: 'first-delta',
		});

		await makeEngine().performSync();

		// The file was deleted remotely — local CREATE must win and re-upload it.
		expect(mockFileOps.uploadFile).toHaveBeenCalled();
	});

	// Sibling-case 2: file exists remotely but with a different size — the CREATE
	// guard skips the local change, then the remote-pass downloads the remote version.
	it('downloads remote version when first-sync create event exists but sizes differ', async () => {
		const localFiles = [makeTFile('notes/conflict.md', 100, Date.now())];
		(mockApp.vault.getFiles as Mock).mockReturnValue(localFiles);
		(mockApp.vault.getAbstractFileByPath as Mock).mockImplementation(
			(p: string) => localFiles.find((f) => f.path === p) ?? null
		);
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/conflict.md', type: LocalChangeType.CREATE },
		]);
		// Remote has the same file but with a different size
		mockClient.getDelta.mockResolvedValue({
			items: [makeRemoteFile('notes/conflict.md', { id: 'remote-conflict', size: 200 })],
			deltaLink: 'first-delta',
		});

		await makeEngine().performSync();

		// CREATE is ignored; remote size differs → remote wins → download.
		expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
		expect(mockFileOps.downloadFile).toHaveBeenCalled();
	});

	// Sibling-case 3: on a subsequent (non-first) sync, CREATE dirty entries must
	// not be filtered — they represent genuine new local files and should upload.
	it('uploads new files via dirty-queue CREATE on a subsequent sync', async () => {
		// Establish prior sync state so isFirstSync() is false.
		stateManager.setLastSyncTime(Date.now());
		stateManager.setDeltaLink('prev-delta');
		const localFiles = [makeTFile('notes/new-file.md', 30, Date.now())];
		(mockApp.vault.getFiles as Mock).mockReturnValue(localFiles);
		(mockApp.vault.getAbstractFileByPath as Mock).mockImplementation(
			(p: string) => localFiles.find((f) => f.path === p) ?? null
		);
		// Dirty queue has a CREATE for a file that also appears remotely
		// (e.g. synced from another device).  On a subsequent sync this is
		// a genuine conflict/upload, not startup noise.
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/new-file.md', type: LocalChangeType.CREATE },
		]);
		mockClient.getDelta.mockResolvedValue({
			items: [],
			deltaLink: 'next-delta',
		});

		await makeEngine().performSync();

		// Non-first-sync: CREATE must not be suppressed.
		expect(mockFileOps.uploadFile).toHaveBeenCalled();
		const uploadedPath = mockFileOps.uploadFile.mock.calls[0][0];
		expect(uploadedPath).toContain('new-file.md');
	});

	// Sibling-case 4: first-sync CREATE for a purely local file (no remote match)
	// must still be uploaded even through the dirty queue.
	it('uploads local-only files via dirty-queue CREATE on first sync', async () => {
		const localFiles = [makeTFile('notes/brand-new.md', 40, Date.now())];
		(mockApp.vault.getFiles as Mock).mockReturnValue(localFiles);
		(mockApp.vault.getAbstractFileByPath as Mock).mockImplementation(
			(p: string) => localFiles.find((f) => f.path === p) ?? null
		);
		// Dirty queue has a CREATE but no matching remote item
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/brand-new.md', type: LocalChangeType.CREATE },
		]);
		mockClient.getDelta.mockResolvedValue({
			items: [],
			deltaLink: 'first-delta',
		});

		await makeEngine().performSync();

		// The file has no remote counterpart — must be uploaded.
		expect(mockFileOps.uploadFile).toHaveBeenCalled();
		const uploadedPath = mockFileOps.uploadFile.mock.calls[0][0];
		expect(uploadedPath).toContain('brand-new.md');
	});

	it('skips local files that should not be synced (e.g. the log folder)', async () => {
		const localFiles = [
			makeTFile('notes/keep.md', 10, Date.now()),
			makeTFile('_OneDriveSyncLogs/2026-06-04.md', 999, Date.now()),
		];
		(mockApp.vault.getFiles as Mock).mockReturnValue(localFiles);
		(mockApp.vault.getAbstractFileByPath as Mock).mockImplementation(
			(p: string) => localFiles.find((f) => f.path === p) ?? null
		);

		await makeEngine().performSync();

		const uploadedPaths = mockFileOps.uploadFile.mock.calls.map((c: any[]) => c[0]);
		expect(uploadedPaths).toEqual(['/remote/root/notes/keep.md']);
	});

	it('uploads untracked local files on subsequent syncs even without a vault event (#191)', async () => {
		// Establish prior sync state so isFirstSync() is false.
		stateManager.setLastSyncTime(Date.now());
		stateManager.setDeltaLink('prev-delta');
		// Written by another app (e.g. Taskforge on Android): Obsidian indexed
		// it, but no vault event ever reached the dirty queue.
		const localFiles = [makeTFile('notes/local-only.md', 50, Date.now())];
		(mockApp.vault.getFiles as Mock).mockReturnValue(localFiles);
		(mockApp.vault.getAbstractFileByPath as Mock).mockImplementation(
			(p: string) => localFiles.find((f) => f.path === p) ?? null
		);

		await makeEngine().performSync();

		expect(mockFileOps.uploadFile).toHaveBeenCalledTimes(1);
		expect(mockFileOps.uploadFile.mock.calls[0][0]).toBe('/remote/root/notes/local-only.md');
	});
});

describe('SyncEngine progress reporting', () => {
	let stateManager: SyncStateManager;
	let conflictResolver: ConflictResolver;
	let mockFileOps: any;
	let mockClient: any;
	let mockEventManager: any;

	beforeEach(() => {
		stateManager = new SyncStateManager();
		conflictResolver = new ConflictResolver(ConflictResolutionStrategy.LAST_WRITE_WINS);
		mockFileOps = {
			uploadFile: vi.fn().mockResolvedValue({ id: 'uploaded-id', size: 100 }),
			downloadFile: vi.fn().mockResolvedValue(new ArrayBuffer(10)),
			deleteFile: vi.fn().mockResolvedValue(undefined),
			moveFile: vi.fn().mockResolvedValue({ id: 'moved-id', size: 100 }),
		};
		mockClient = {
			getDelta: vi.fn().mockResolvedValue({ items: [], deltaLink: 'first-delta' }),
			isSharedDrive: vi.fn().mockReturnValue(false),
		};
		mockEventManager = {
			getDirtyFiles: vi.fn().mockReturnValue([]),
			clearDirtyFiles: vi.fn(),
			addDirtyFile: vi.fn(),
			removeDirtyPaths: vi.fn(),
			markOwnWrites: vi.fn(),
			isOwnWrite: vi.fn().mockReturnValue(false),
			markInitialSyncDone: vi.fn(),
		};
	});

	it('emits phase progress before any operations execute and per-file progress during execution', async () => {
		const onProgress = vi.fn();
		const localFiles = [
			makeTFile('notes/a.md', 5, Date.now()),
			makeTFile('notes/b.md', 6, Date.now()),
		];
		(mockApp.vault.getFiles as Mock).mockReturnValue(localFiles);
		(mockApp.vault.getAbstractFileByPath as Mock).mockImplementation(
			(p: string) => localFiles.find((f) => f.path === p) ?? null
		);

		const engine = new SyncEngine(
			mockApp as any,
			mockFileOps,
			mockClient,
			stateManager,
			conflictResolver,
			mockEventManager,
			'.obsidian',
			{
				remoteRoot: '/remote/root',
				shouldSyncPath: () => true,
				getLargeDeleteThreshold: () => 0,
				onProgress,
			}
		);

		await engine.performSync();

		const messages = onProgress.mock.calls.map((c: any[]) => c[0]);
		// Phase markers are emitted before per-file progress starts.
		expect(messages).toContain('starting...');
		expect(messages).toContain('fetching remote changes...');
		expect(messages).toContain('planning...');
		// Per-file progress should reach the total operation count.
		expect(messages).toContain('2/2 files');
		// Final clear so the status bar drops back to idle.
		expect(messages[messages.length - 1]).toBeUndefined();
	});

	it.each(['upload', 'download'] as const)(
		'counts failed %s operations toward progress completion',
		async (direction) => {
			const onProgress = vi.fn();
			stateManager.setDeltaLink('prev-delta');
			stateManager.setLastSyncTime(Date.now());

			if (direction === 'upload') {
				mockEventManager.getDirtyFiles.mockReturnValue([
					{ path: 'notes/test.md', type: LocalChangeType.MODIFY },
				]);
				(mockApp.vault.getAbstractFileByPath as Mock).mockReturnValue(
					makeTFile('notes/test.md', 100, Date.now())
				);
				mockFileOps.uploadFile.mockRejectedValue(new Error('Upload failed'));
			} else {
				mockClient.getDelta.mockResolvedValue({
					items: [makeRemoteFile('notes/new.md', { id: 'new-id' })],
					deltaLink: 'next-delta',
				});
				(mockApp.vault.getAbstractFileByPath as Mock).mockReturnValue(null);
				mockFileOps.downloadFile.mockRejectedValue(new Error('Download failed'));
			}

			const engine = new SyncEngine(
				mockApp as any,
				mockFileOps,
				mockClient,
				stateManager,
				conflictResolver,
				mockEventManager,
				'.obsidian',
				{
					remoteRoot: '/remote/root',
					onProgress,
				}
			);

			await expect(engine.performSync()).resolves.toBeUndefined();

			const messages = onProgress.mock.calls.map((c: any[]) => c[0]);
			expect(messages).toContain('1/1 files');
			expect(messages[messages.length - 1]).toBeUndefined();
		}
	);
});

describe('SyncEngine remote-delete via id-only delta entries', () => {
	let stateManager: SyncStateManager;
	let conflictResolver: ConflictResolver;
	let mockFileOps: any;
	let mockClient: any;
	let mockEventManager: any;

	beforeEach(() => {
		stateManager = new SyncStateManager();
		conflictResolver = new ConflictResolver(ConflictResolutionStrategy.LAST_WRITE_WINS);
		mockFileOps = {
			uploadFile: vi.fn().mockResolvedValue({ id: 'uploaded-id', size: 100 }),
			downloadFile: vi.fn().mockResolvedValue(new ArrayBuffer(10)),
			deleteFile: vi.fn().mockResolvedValue(undefined),
			moveFile: vi.fn().mockResolvedValue({ id: 'moved-id', size: 100 }),
		};
		mockClient = {
			getDelta: vi.fn(),
			isSharedDrive: vi.fn().mockReturnValue(false),
		};
		mockEventManager = {
			getDirtyFiles: vi.fn().mockReturnValue([]),
			clearDirtyFiles: vi.fn(),
			addDirtyFile: vi.fn(),
			removeDirtyPaths: vi.fn(),
			markOwnWrites: vi.fn(),
			removeOwnWrite: vi.fn(),
			isOwnWrite: vi.fn().mockReturnValue(false),
			markInitialSyncDone: vi.fn(),
		};
		(mockApp.vault.getFiles as Mock).mockReturnValue([]);
	});

	it('resolves an id-only delete entry to the tracked vault path and queues a local delete', async () => {
		const targetPath = 'notes/from-other-device.md';
		const targetId = '48043224B16FF524!sDELETEDONOTHERDEVICE';
		stateManager.setFileState(targetPath, {
			path: targetPath,
			localMtime: 1,
			remoteHash: 'h',
			size: 10,
			remoteModifiedTime: Date.now(),
			oneDriveId: targetId,
		});
		// Pretend the file exists locally so the planner queues the delete op.
		const file = makeTFile(targetPath, 10, Date.now());
		(mockApp.vault.getAbstractFileByPath as Mock).mockImplementation((p: string) =>
			p === targetPath ? file : null
		);

		// Microsoft Graph delete entry: id only, no name, no parentReference.
		mockClient.getDelta.mockResolvedValue({
			items: [{ id: targetId, deleted: { state: 'deleted' } } as any],
			deltaLink: 'next-delta',
		});
		// Set a delta link so isFirstSync is false (we don't want the first-sync
		// short-circuit, which doesn't issue deletes anyway).
		stateManager.setDeltaLink('prev-delta');
		stateManager.setLastSyncTime(1);

		const engine = new SyncEngine(
			mockApp as any,
			mockFileOps,
			mockClient,
			stateManager,
			conflictResolver,
			mockEventManager,
			'.obsidian',
			{ remoteRoot: '/remote/root' }
		);

		await engine.performSync();

		// The file should have been deleted locally via Obsidian's vault API.
		expect(mockApp.fileManager.trashFile).toHaveBeenCalledWith(file);
		// And its tracked state should be gone so future syncs don't trip on it.
		expect(stateManager.getFileState(targetPath)).toBeUndefined();
	});
});

describe('SyncEngine remote folder-delete expansion', () => {
	let stateManager: SyncStateManager;
	let conflictResolver: ConflictResolver;
	let mockFileOps: any;
	let mockClient: any;
	let mockEventManager: any;

	beforeEach(() => {
		stateManager = new SyncStateManager();
		conflictResolver = new ConflictResolver(ConflictResolutionStrategy.LAST_WRITE_WINS);
		mockFileOps = {
			uploadFile: vi.fn().mockResolvedValue({ id: 'uploaded-id', size: 100 }),
			downloadFile: vi.fn().mockResolvedValue(new ArrayBuffer(10)),
			deleteFile: vi.fn().mockResolvedValue(undefined),
			moveFile: vi.fn().mockResolvedValue({ id: 'moved-id', size: 100 }),
		};
		mockClient = {
			getDelta: vi.fn(),
			isSharedDrive: vi.fn().mockReturnValue(false),
		};
		mockEventManager = {
			getDirtyFiles: vi.fn().mockReturnValue([]),
			clearDirtyFiles: vi.fn(),
			addDirtyFile: vi.fn(),
			removeDirtyPaths: vi.fn(),
			markOwnWrites: vi.fn(),
			removeOwnWrite: vi.fn(),
			isOwnWrite: vi.fn().mockReturnValue(false),
			markInitialSyncDone: vi.fn(),
		};
		(mockApp.vault.getFiles as Mock).mockReturnValue([]);
	});

	it('expands an id-only folder delete into per-file deletes for every tracked descendant', async () => {
		const folderId = 'FOLDER-ID-DELETED-ELSEWHERE';
		const folderPath = "Jeff's Notebook/Dog";
		stateManager.setFolderState(folderId, folderPath);

		const descendants = [
			{ path: `${folderPath}/Links.md`, id: 'CHILD-1' },
			{ path: `${folderPath}/Vet/Visits.md`, id: 'CHILD-2' },
		];
		for (const d of descendants) {
			stateManager.setFileState(d.path, {
				path: d.path,
				localMtime: 1,
				remoteHash: 'h',
				size: 10,
				remoteModifiedTime: Date.now(),
				oneDriveId: d.id,
			});
		}
		// Also track a file OUTSIDE the deleted folder — it must not be touched.
		stateManager.setFileState('Notes/Other.md', {
			path: 'Notes/Other.md',
			localMtime: 1,
			remoteHash: 'h',
			size: 10,
			remoteModifiedTime: Date.now(),
			oneDriveId: 'OTHER-ID',
		});

		const localFiles = [
			makeTFile(descendants[0].path, 10, Date.now()),
			makeTFile(descendants[1].path, 10, Date.now()),
			makeTFile('Notes/Other.md', 10, Date.now()),
		];
		(mockApp.vault.getAbstractFileByPath as Mock).mockImplementation(
			(p: string) => localFiles.find((f) => f.path === p) ?? null
		);

		// Graph delta: a single folder-delete entry with id only.
		mockClient.getDelta.mockResolvedValue({
			items: [
				{
					id: folderId,
					deleted: { state: 'deleted' },
					folder: { childCount: 0 },
				} as any,
			],
			deltaLink: 'next-delta',
		});
		stateManager.setDeltaLink('prev-delta');
		stateManager.setLastSyncTime(1);

		const engine = new SyncEngine(
			mockApp as any,
			mockFileOps,
			mockClient,
			stateManager,
			conflictResolver,
			mockEventManager,
			'.obsidian',
			{ remoteRoot: '/remote/root' }
		);

		await engine.performSync();

		// Both descendant files should have been deleted locally.
		const deletedPaths = (mockApp.fileManager.trashFile as Mock).mock.calls.map(
			(c: any[]) => (c[0] as { path: string }).path
		);
		expect(deletedPaths).toContain(descendants[0].path);
		expect(deletedPaths).toContain(descendants[1].path);
		// The unrelated file outside the folder must remain.
		expect(deletedPaths).not.toContain('Notes/Other.md');
		// Tracked state for both descendants should be cleaned up.
		expect(stateManager.getFileState(descendants[0].path)).toBeUndefined();
		expect(stateManager.getFileState(descendants[1].path)).toBeUndefined();
		// Folder state for the deleted folder should be gone.
		expect(stateManager.getFolderPathById(folderId)).toBeUndefined();
	});
});

describe('SyncEngine reconcile from cloud', () => {
	let stateManager: SyncStateManager;
	let conflictResolver: ConflictResolver;
	let mockFileOps: any;
	let mockClient: any;
	let mockEventManager: any;

	beforeEach(() => {
		stateManager = new SyncStateManager();
		conflictResolver = new ConflictResolver(ConflictResolutionStrategy.LAST_WRITE_WINS);
		mockApp.vault.adapter.stat.mockReset().mockImplementation(async (path: string) => {
			const file = mockApp.vault.getAbstractFileByPath(path);
			return file instanceof TFile ? { type: 'file', ...file.stat } : null;
		});
		mockFileOps = {
			uploadFile: vi.fn().mockResolvedValue({ id: 'uploaded-id', size: 100 }),
			downloadFile: vi.fn().mockResolvedValue(new ArrayBuffer(10)),
			deleteFile: vi.fn().mockResolvedValue(undefined),
			moveFile: vi.fn().mockResolvedValue({ id: 'moved-id', size: 100 }),
		};
		mockClient = {
			listAllItems: vi.fn(),
			getDelta: vi.fn().mockResolvedValue({ items: [], deltaLink: 'fresh-delta' }),
			isSharedDrive: vi.fn().mockReturnValue(false),
		};
		mockEventManager = {
			getDirtyFiles: vi.fn().mockReturnValue([]),
			clearDirtyFiles: vi.fn(),
			addDirtyFile: vi.fn(),
			removeDirtyPaths: vi.fn(),
			markOwnWrites: vi.fn(),
			removeOwnWrite: vi.fn(),
			isOwnWrite: vi.fn().mockReturnValue(false),
			markInitialSyncDone: vi.fn(),
		};
	});

	it.each([
		{ reason: 'size mismatch', localSize: 99, sha1Hash: undefined },
		{ reason: 'same-size SHA-1 mismatch', localSize: 30, sha1Hash: '0'.repeat(40) },
	])(
		'deletes local-only files, downloads remote-only files, refreshes matching files ($reason)',
		async ({ localSize, sha1Hash }) => {
			// Cloud: A.md (matches local size), B.md (only in cloud), C.md (content mismatch)
			mockClient.listAllItems.mockResolvedValue([
				makeRemoteFile('A.md', { size: 10 }),
				makeRemoteFile('B.md', { size: 20 }),
				makeRemoteFile('C.md', {
					size: 30,
					file: { mimeType: 'text/plain', hashes: { sha1Hash } },
				}),
			]);

			// Local: A.md (size 10), C.md (content mismatch), D.md (local-only, should be deleted)
			const localFiles = [
				makeTFile('A.md', 10, Date.now()),
				makeTFile('C.md', localSize, Date.now()),
				makeTFile('D.md', 5, Date.now()),
			];
			(mockApp.vault.getFiles as Mock).mockReturnValue(localFiles);
			(mockApp.vault.getAbstractFileByPath as Mock).mockImplementation(
				(p: string) => localFiles.find((f) => f.path === p) ?? null
			);

			if (sha1Hash)
				mockApp.vault.adapter.readBinary.mockResolvedValueOnce(new ArrayBuffer(localSize));

			const confirm = vi.fn().mockResolvedValue('proceed');
			const engine = new SyncEngine(
				mockApp as any,
				mockFileOps,
				mockClient,
				stateManager,
				conflictResolver,
				mockEventManager,
				'.obsidian',
				{ remoteRoot: '/remote/root', largeDeleteWarningHandler: confirm }
			);

			await engine.reconcileFromCloud();
			expect(confirm).toHaveBeenCalledExactlyOnceWith({
				localDeleteCount: 1,
				remoteDeleteCount: 0,
				sampleLocalDeletes: ['D.md'],
				sampleRemoteDeletes: [],
				reconcile: {
					direction: 'from-cloud',
					addCount: 1,
					replaceCount: 1,
					sampleAdds: ['B.md'],
					sampleReplacements: ['C.md'],
				},
			});

			// D.md (local-only) should have been moved to the trash.
			const deletedPaths = (mockApp.fileManager.trashFile as Mock).mock.calls.map(
				(c: any[]) => (c[0] as { path: string }).path
			);

			// B.md and C.md should have been downloaded
			const downloadedIds = (mockFileOps.downloadFile as Mock).mock.calls.map((c: any[]) => c[0]);

			expect(deletedPaths).toEqual(['D.md']);
			expect(downloadedIds).toEqual(['B.md-id', 'C.md-id']);
			expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
			expect(mockFileOps.deleteFile).not.toHaveBeenCalled();

			// A.md (matching size) should have tracked state refreshed without downloading
			expect(stateManager.getFileState('A.md')).toBeDefined();

			// Delta cursor should have been advanced
			expect(mockClient.getDelta).toHaveBeenCalled();
			expect(stateManager.getDeltaLink()).toBe('fresh-delta');
		}
	);

	it('retries a failed download and local trash after reload without uploading either file', async () => {
		const stale = makeTFile('stale.md', 99);
		const localOnly = makeTFile('local-only.md', 5);
		const matching = makeTFile('matching.md', 10);
		const remote = makeRemoteFile(stale.path, { size: 10 });
		mockClient.listAllItems.mockResolvedValue([
			remote,
			makeRemoteFile(matching.path, { size: 10 }),
			makeRemoteFile('cloud-only.md', { size: 10 }),
		]);
		const localFiles = [stale, localOnly, matching];
		mockApp.vault.getFiles.mockReturnValue(localFiles);
		mockApp.vault.getAbstractFileByPath.mockImplementation(
			(path: string) => localFiles.find((file) => file.path === path) ?? null
		);
		mockFileOps.downloadFile.mockImplementation(async (id: string) => {
			if (id === remote.id) throw new Error('download blocked');
			return new ArrayBuffer(10);
		});
		mockApp.fileManager.trashFile.mockRejectedValueOnce(new Error('file locked'));
		stateManager.setDeltaLink('existing-delta', true);
		stateManager.setFileState(stale.path, {
			path: stale.path,
			oneDriveId: remote.id,
			localMtime: stale.stat.mtime,
			size: stale.stat.size,
			remoteHash: 'old-hash',
			remoteModifiedTime: 0,
		});
		const makeEngine = (state: SyncStateManager) =>
			new SyncEngine(
				mockApp as any,
				mockFileOps,
				mockClient,
				state,
				conflictResolver,
				mockEventManager,
				'.obsidian',
				{ remoteRoot: '/remote/root' }
			);

		await expect(makeEngine(stateManager).reconcileFromCloud()).rejects.toThrow('2 operation(s)');
		expect(stateManager.getDeltaLink()).toBe('existing-delta');
		expect(stateManager.getFileState('cloud-only.md')?.oneDriveId).toBe('cloud-only.md-id');

		expect(stateManager.getFileState(stale.path)?.remoteHash).toBe('old-hash');
		const reloadedState = new SyncStateManager();
		reloadedState.loadState(JSON.parse(JSON.stringify(stateManager.prepareForSave())));
		mockClient.listAllItems.mockResolvedValue([
			makeRemoteFile(stale.path, {
				id: remote.id,
				size: 10,
				file: { hashes: { quickXorHash: 'newer-cloud-hash' } },
			}),
		]);
		mockFileOps.downloadFile.mockReset().mockResolvedValue(new ArrayBuffer(10));
		mockApp.fileManager.trashFile.mockClear();
		await makeEngine(reloadedState).performSync();

		expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
		expect(mockFileOps.downloadFile.mock.calls).toEqual([[remote.id]]);
		expect(mockApp.fileManager.trashFile).toHaveBeenCalledExactlyOnceWith(localOnly);
		expect(reloadedState.getFileState(stale.path)?.remoteHash).toBe('newer-cloud-hash');
		expect(reloadedState.getFileState(localOnly.path)).toBeUndefined();
		expect(reloadedState.getPendingReconcileOperations()).toEqual([]);
	});

	it.each(['tracked', 'untracked'] as const)(
		'keeps a failed download pending when the cloud listing has no item ID (%s file)',
		async (tracking) => {
			const local = makeTFile('stale.md', 99);
			const remote = makeRemoteFile(local.path, { size: 10 });
			const incompleteRemote = { ...remote, id: '' };
			mockApp.vault.getFiles.mockReturnValue([local]);
			mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
				path === local.path ? local : null
			);
			mockClient.listAllItems.mockResolvedValue([incompleteRemote]);
			stateManager.setDeltaLink('existing-delta', true);
			if (tracking === 'tracked') {
				mockClient.listAllItems.mockResolvedValueOnce([remote]);
				mockFileOps.downloadFile.mockRejectedValueOnce(new Error('download blocked'));
				stateManager.setFileState(local.path, {
					path: local.path,
					oneDriveId: remote.id,
					localMtime: local.stat.mtime,
					size: local.stat.size,
					remoteHash: 'old-hash',
					remoteModifiedTime: 0,
				});
			}
			const makeEngine = (state: SyncStateManager) =>
				new SyncEngine(
					mockApp as any,
					mockFileOps,
					mockClient,
					state,
					conflictResolver,
					mockEventManager,
					'.obsidian',
					{ remoteRoot: '/remote/root' }
				);

			await expect(makeEngine(stateManager).reconcileFromCloud()).rejects.toThrow('1 operation(s)');
			expect(stateManager.getDeltaLink()).toBe('existing-delta');
			expect(stateManager.getFileState(local.path)?.remoteHash).toBe(
				tracking === 'tracked' ? 'old-hash' : undefined
			);
			mockFileOps.downloadFile.mockClear();
			const reloadedState = new SyncStateManager();
			reloadedState.loadState(JSON.parse(JSON.stringify(stateManager.prepareForSave())));
			const engine = makeEngine(reloadedState);

			await engine.performSync();
			expect(reloadedState.getPendingReconcileOperations()).toEqual([
				expect.objectContaining({ path: local.path, direction: SyncDirection.DOWNLOAD }),
			]);
			expect(mockFileOps.downloadFile).not.toHaveBeenCalled();

			mockClient.listAllItems.mockResolvedValue([remote]);
			await engine.performSync();
			expect(mockFileOps.downloadFile).toHaveBeenCalledExactlyOnceWith(remote.id);
			expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
			expect(mockApp.fileManager.trashFile).not.toHaveBeenCalled();
			expect(reloadedState.getFileState(local.path)?.oneDriveId).toBe(remote.id);
			expect(reloadedState.getPendingReconcileOperations()).toEqual([]);
		}
	);

	it('skips destructive deletes when user declines large-delete confirmation', async () => {
		// Cloud is empty; local has 10 files — all would be deleted.
		mockClient.listAllItems.mockResolvedValue([]);
		const localFiles = Array.from({ length: 10 }, (_, i) =>
			makeTFile(`Note${i}.md`, 10, Date.now())
		);
		(mockApp.vault.getFiles as Mock).mockReturnValue(localFiles);
		(mockApp.vault.getAbstractFileByPath as Mock).mockImplementation(
			(p: string) => localFiles.find((f) => f.path === p) ?? null
		);

		const handler = vi.fn().mockResolvedValue('cancel');

		const engine = new SyncEngine(
			mockApp as any,
			mockFileOps,
			mockClient,
			stateManager,
			conflictResolver,
			mockEventManager,
			'.obsidian',
			{
				remoteRoot: '/remote/root',
				shouldSyncPath: (p) => shouldSyncVaultPath(p, false, false, '.obsidian'),
				getLargeDeleteThreshold: () => 5, // threshold 5
				largeDeleteWarningHandler: handler,
			}
		);

		await engine.reconcileFromCloud();

		expect(handler).toHaveBeenCalledTimes(1);
		// No deletes should have happened.
		expect((mockApp.fileManager.trashFile as Mock).mock.calls.length).toBe(0);
		// Cursor should NOT have been advanced when user cancelled.
		expect(mockClient.getDelta).not.toHaveBeenCalled();
	});
});

describe('SyncEngine reconcile to cloud', () => {
	let stateManager: SyncStateManager;
	let conflictResolver: ConflictResolver;
	let mockFileOps: any;
	let mockClient: any;
	let mockEventManager: any;

	beforeEach(() => {
		stateManager = new SyncStateManager();
		conflictResolver = new ConflictResolver(ConflictResolutionStrategy.LAST_WRITE_WINS);
		mockFileOps = {
			uploadFile: vi.fn().mockResolvedValue({
				id: 'uploaded-id',
				size: 100,
				lastModifiedDateTime: new Date().toISOString(),
				file: { hashes: { quickXorHash: 'uploaded-hash' } },
			}),
			downloadFile: vi.fn().mockResolvedValue(new ArrayBuffer(10)),
			deleteFile: vi.fn().mockResolvedValue(undefined),
			moveFile: vi.fn().mockResolvedValue({ id: 'moved-id', size: 100 }),
		};
		mockClient = {
			listAllItems: vi.fn(),
			getDelta: vi.fn().mockResolvedValue({ items: [], deltaLink: 'fresh-delta' }),
			isSharedDrive: vi.fn().mockReturnValue(false),
		};
		mockEventManager = {
			getDirtyFiles: vi.fn().mockReturnValue([]),
			clearDirtyFiles: vi.fn(),
			addDirtyFile: vi.fn(),
			removeDirtyPaths: vi.fn(),
			markOwnWrites: vi.fn(),
			removeOwnWrite: vi.fn(),
			isOwnWrite: vi.fn().mockReturnValue(false),
			markInitialSyncDone: vi.fn(),
		};
	});

	it.each([
		{ reason: 'size mismatch', localSize: 99, sha1Hash: undefined },
		{ reason: 'same-size SHA-1 mismatch', localSize: 30, sha1Hash: '0'.repeat(40) },
	])(
		'uploads local-only files, deletes remote-only files, refreshes matching files ($reason)',
		async ({ localSize, sha1Hash }) => {
			// Cloud: A.md (matches local size), B.md (only in cloud, should be deleted), C.md (content mismatch)
			mockClient.listAllItems.mockResolvedValue([
				makeRemoteFile('A.md', { size: 10 }),
				makeRemoteFile('B.md', { size: 20 }),
				makeRemoteFile('C.md', {
					size: 30,
					eTag: '"cloud-c"',
					file: { mimeType: 'text/plain', hashes: { sha1Hash } },
				}),
			]);

			// Local: A.md (size 10), C.md (content mismatch), D.md (local-only, should be uploaded)
			const localFiles = [
				makeTFile('A.md', 10, Date.now()),
				makeTFile('C.md', localSize, Date.now()),
				makeTFile('D.md', 5, Date.now()),
			];
			(mockApp.vault.getFiles as Mock).mockReturnValue(localFiles);
			(mockApp.vault.getAbstractFileByPath as Mock).mockImplementation(
				(p: string) => localFiles.find((f) => f.path === p) ?? null
			);

			if (sha1Hash)
				mockApp.vault.adapter.readBinary.mockResolvedValueOnce(new ArrayBuffer(localSize));

			const confirm = vi.fn().mockResolvedValue('proceed');
			const engine = new SyncEngine(
				mockApp as any,
				mockFileOps,
				mockClient,
				stateManager,
				conflictResolver,
				mockEventManager,
				'.obsidian',
				{ remoteRoot: '/remote/root', largeDeleteWarningHandler: confirm }
			);

			await engine.reconcileToCloud();
			expect(confirm).toHaveBeenCalledExactlyOnceWith({
				localDeleteCount: 0,
				remoteDeleteCount: 1,
				sampleLocalDeletes: [],
				sampleRemoteDeletes: ['B.md'],
				reconcile: {
					direction: 'to-cloud',
					addCount: 1,
					replaceCount: 1,
					sampleAdds: ['D.md'],
					sampleReplacements: ['C.md'],
				},
			});

			// D.md (local-only) and C.md (content mismatch) should have been uploaded.
			const uploadedPaths = (mockFileOps.uploadFile as Mock).mock.calls.map((c: any[]) => c[0]);
			expect(mockFileOps.uploadFile).toHaveBeenCalledWith(
				'/remote/root/C.md',
				expect.any(ArrayBuffer),
				undefined,
				'"cloud-c"',
				'C.md-id'
			);

			expect(uploadedPaths).toEqual(['/remote/root/D.md', '/remote/root/C.md']);
			expect(mockFileOps.deleteFile.mock.calls).toEqual([['B.md-id']]);
			expect(mockFileOps.downloadFile).not.toHaveBeenCalled();
			expect(mockApp.fileManager.trashFile).not.toHaveBeenCalled();

			// A.md (matching size) should have tracked state refreshed without uploading.
			expect(stateManager.getFileState('A.md')).toBeDefined();

			// Delta cursor should have been advanced.
			expect(mockClient.getDelta).toHaveBeenCalled();
			expect(stateManager.getDeltaLink()).toBe('fresh-delta');
		}
	);

	it('keeps retrying a failed remote delete and upload alongside ordinary sync', async () => {
		const local = makeTFile('local.md', 99);
		const remoteOnly = makeRemoteFile('remote-only.md');
		const remoteLocal = makeRemoteFile(local.path, { size: 10 });
		mockClient.listAllItems.mockResolvedValue([remoteOnly, remoteLocal]);
		mockClient.getDelta.mockResolvedValueOnce({
			items: [remoteOnly, remoteLocal, makeRemoteFile('incoming.md')],
			deltaLink: 'next-delta',
		});
		mockApp.vault.getFiles.mockReturnValue([local]);
		mockApp.vault.getAbstractFileByPath.mockImplementation((path: string) =>
			path === local.path ? local : null
		);
		mockFileOps.deleteFile
			.mockRejectedValueOnce(new Error('delete blocked'))
			.mockRejectedValueOnce(new Error('still blocked'));
		mockFileOps.uploadFile.mockRejectedValueOnce(new Error('upload blocked'));
		stateManager.setDeltaLink('existing-delta', true);
		stateManager.setFileState(local.path, {
			path: local.path,
			oneDriveId: remoteLocal.id,
			localMtime: local.stat.mtime,
			size: local.stat.size,
			remoteHash: 'old-hash',
			remoteModifiedTime: 0,
		});
		const engine = new SyncEngine(
			mockApp as any,
			mockFileOps,
			mockClient,
			stateManager,
			conflictResolver,
			mockEventManager,
			'.obsidian',
			{ remoteRoot: '/remote/root' }
		);

		await expect(engine.reconcileToCloud()).rejects.toThrow('2 operation(s)');
		mockFileOps.deleteFile.mockClear();
		mockFileOps.uploadFile.mockClear();
		await engine.performSync();

		expect(mockFileOps.downloadFile.mock.calls).toEqual([['incoming.md-id']]);
		expect(mockFileOps.uploadFile).toHaveBeenCalledExactlyOnceWith(
			'/remote/root/local.md',
			expect.any(ArrayBuffer),
			undefined,
			null
		);
		expect(mockFileOps.deleteFile).toHaveBeenCalledExactlyOnceWith(remoteOnly.id);
		expect(stateManager.getDeltaLink()).toBe('next-delta');

		mockApp.vault.getFiles.mockReturnValue([]);
		mockFileOps.deleteFile.mockClear();
		await engine.performSync();
		expect(mockFileOps.deleteFile).toHaveBeenCalledExactlyOnceWith(remoteOnly.id);
		expect(stateManager.getPendingReconcileOperations()).toEqual([]);
	});

	it('skips destructive remote deletes when user declines large-delete confirmation', async () => {
		// Cloud has 10 files — all would be deleted since local is empty.
		mockClient.listAllItems.mockResolvedValue(
			Array.from({ length: 10 }, (_, i) => makeRemoteFile(`Note${i}.md`))
		);
		(mockApp.vault.getFiles as Mock).mockReturnValue([]);
		(mockApp.vault.getAbstractFileByPath as Mock).mockReturnValue(null);

		const handler = vi.fn().mockResolvedValue('cancel');

		const engine = new SyncEngine(
			mockApp as any,
			mockFileOps,
			mockClient,
			stateManager,
			conflictResolver,
			mockEventManager,
			'.obsidian',
			{
				remoteRoot: '/remote/root',
				shouldSyncPath: (p) => shouldSyncVaultPath(p, false, false, '.obsidian'),
				getLargeDeleteThreshold: () => 5, // threshold 5
				largeDeleteWarningHandler: handler,
			}
		);

		await engine.reconcileToCloud();

		expect(handler).toHaveBeenCalledTimes(1);
		// No deletes should have happened.
		expect(mockFileOps.deleteFile).not.toHaveBeenCalled();
		// Cursor should NOT have been advanced when user cancelled.
		expect(mockClient.getDelta).not.toHaveBeenCalled();
	});
});

describe('SyncEngine pull-only mode', () => {
	let stateManager: SyncStateManager;
	let conflictResolver: ConflictResolver;
	let mockFileOps: any;
	let mockClient: any;
	let mockEventManager: any;

	beforeEach(() => {
		mockApp.vault.getAbstractFileByPath.mockReset();
		mockApp.vault.readBinary.mockReset().mockResolvedValue(new ArrayBuffer(10));
		mockApp.fileManager.trashFile.mockReset().mockResolvedValue(undefined);
		mockApp.vault.adapter.exists.mockReset().mockResolvedValue(true);
		mockApp.vault.adapter.read.mockReset().mockRejectedValue(new Error('missing .syncIgnore'));
		mockApp.vault.adapter.mkdir.mockReset().mockResolvedValue(undefined);
		mockApp.vault.adapter.writeBinary.mockReset().mockResolvedValue(undefined);
		mockApp.vault.adapter.stat.mockReset().mockResolvedValue(null);
		mockApp.vault.adapter.list.mockReset().mockResolvedValue({ files: [], folders: [] });

		stateManager = new SyncStateManager();
		conflictResolver = new ConflictResolver(ConflictResolutionStrategy.LAST_WRITE_WINS);
		mockFileOps = {
			uploadFile: vi.fn().mockResolvedValue({ id: 'uploaded-id', size: 100 }),
			downloadFile: vi.fn().mockResolvedValue(new ArrayBuffer(10)),
			deleteFile: vi.fn().mockResolvedValue(undefined),
			moveFile: vi.fn().mockResolvedValue({ id: 'moved-id', size: 100 }),
		};
		mockClient = {
			getDelta: vi.fn().mockResolvedValue({ items: [], deltaLink: 'delta-link-1' }),
			isSharedDrive: vi.fn().mockReturnValue(false),
		};
		mockEventManager = {
			getDirtyFiles: vi.fn().mockReturnValue([]),
			clearDirtyFiles: vi.fn(),
			addDirtyFile: vi.fn(),
			removeDirtyPaths: vi.fn(),
			markOwnWrites: vi.fn(),
			removeOwnWrite: vi.fn(),
			isOwnWrite: vi.fn().mockReturnValue(false),
			markInitialSyncDone: vi.fn(),
		};
	});

	function makeEngine(isPullOnlyMode: () => boolean, useAtomicMoves: () => boolean = () => true) {
		return new SyncEngine(
			mockApp as any,
			mockFileOps,
			mockClient,
			stateManager,
			conflictResolver,
			mockEventManager,
			'.obsidian',
			{
				remoteRoot: '/remote/root',
				shouldSyncPath: (p) => shouldSyncVaultPath(p, false, false, '.obsidian'),
				getLargeDeleteThreshold: () => 0,
				pluginVersion: 'test',
				getMaxConcurrentOperations: () => 4,
				useAtomicMoves,
				isPullOnlyMode,
			}
		);
	}

	it('skips local changes when pull-only mode is enabled', async () => {
		stateManager.setLastSyncTime(Date.now());
		// Local dirty file would normally trigger an upload
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/test.md', type: LocalChangeType.MODIFY },
		]);
		const localFile = makeTFile('notes/test.md', 100, Date.now());
		mockApp.vault.getAbstractFileByPath.mockReturnValue(localFile);

		const engine = makeEngine(() => true); // pull-only enabled
		await engine.performSync();

		// Should NOT upload
		expect(mockFileOps.uploadFile).not.toHaveBeenCalled();
		// Delta should still be fetched and cursor advanced
		expect(mockClient.getDelta).toHaveBeenCalled();
		expect(stateManager.getDeltaLink()).toBe('delta-link-1');
	});

	it('still downloads remote changes when pull-only mode is enabled', async () => {
		stateManager.setLastSyncTime(Date.now());
		// Remote has a new file
		mockClient.getDelta.mockResolvedValue({
			items: [makeRemoteFile('cloud-file.md')],
			deltaLink: 'delta-link-2',
		});
		mockApp.vault.adapter.exists.mockResolvedValue(false);

		const engine = makeEngine(() => true); // pull-only enabled
		await engine.performSync();

		// Should download the remote file
		expect(mockFileOps.downloadFile).toHaveBeenCalled();
		expect(stateManager.getDeltaLink()).toBe('delta-link-2');
	});

	it('uploads local changes when pull-only mode is disabled', async () => {
		stateManager.setLastSyncTime(Date.now());
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/test.md', type: LocalChangeType.MODIFY },
		]);
		const localFile = makeTFile('notes/test.md', 100, Date.now());
		mockApp.vault.getAbstractFileByPath.mockReturnValue(localFile);

		const engine = makeEngine(() => false); // pull-only disabled
		await engine.performSync();

		// Should upload
		expect(mockFileOps.uploadFile).toHaveBeenCalled();
	});

	it('respects dynamic pull-only mode toggle between syncs', async () => {
		stateManager.setLastSyncTime(Date.now());
		let pullOnlyEnabled = true;
		const engine = makeEngine(() => pullOnlyEnabled);

		// First sync with pull-only enabled
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/test.md', type: LocalChangeType.MODIFY },
		]);
		const localFile = makeTFile('notes/test.md', 100, Date.now());
		mockApp.vault.getAbstractFileByPath.mockReturnValue(localFile);

		await engine.performSync();
		expect(mockFileOps.uploadFile).not.toHaveBeenCalled();

		// Disable pull-only mode
		pullOnlyEnabled = false;
		mockFileOps.uploadFile.mockClear();

		// Second sync with pull-only disabled
		await engine.performSync();
		expect(mockFileOps.uploadFile).toHaveBeenCalled();
	});

	it('respects dynamic atomic-moves toggle between syncs', async () => {
		// The setting is read per-sync, not snapshotted at construction: a user
		// who turns atomic moves off in settings gets the delete+upload path on
		// their very next sync, without reloading the plugin. Reported on #50,
		// where a control test with the toggle off silently still took the
		// atomic path and produced misleading evidence.
		stateManager.setLastSyncTime(Date.now());
		let atomicMovesEnabled = true;
		const engine = makeEngine(
			() => false,
			() => atomicMovesEnabled
		);

		const trackOldPath = () =>
			stateManager.setFileState('old.md', {
				path: 'old.md',
				localMtime: 1,
				remoteHash: 'old-hash',
				size: 10,
				remoteModifiedTime: 2,
				oneDriveId: 'old-remote-id',
			});

		trackOldPath();
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'new.md', type: LocalChangeType.RENAME, oldPath: 'old.md' },
		]);
		mockApp.vault.getAbstractFileByPath.mockReturnValue(makeTFile('new.md', 10, Date.now()));

		// First sync: atomic move (PATCH), no delete + re-upload.
		await engine.performSync();
		expect(mockFileOps.moveFile).toHaveBeenCalledWith('old-remote-id', '/remote/root/new.md');
		expect(mockFileOps.deleteFile).not.toHaveBeenCalled();
		expect(mockFileOps.uploadFile).not.toHaveBeenCalled();

		// User turns atomic moves off; no plugin reload.
		atomicMovesEnabled = false;
		mockFileOps.moveFile.mockClear();
		mockFileOps.deleteFile.mockClear();
		mockFileOps.uploadFile.mockClear();
		stateManager.removeFileState('new.md');
		trackOldPath();

		// Second sync: legacy delete-old + upload-new path.
		await engine.performSync();
		expect(mockFileOps.moveFile).not.toHaveBeenCalled();
		expect(mockFileOps.deleteFile).toHaveBeenCalled();
		expect(mockFileOps.uploadFile).toHaveBeenCalled();
	});
});

describe('SyncEngine error handling', () => {
	let stateManager: SyncStateManager;
	let conflictResolver: ConflictResolver;
	let mockFileOps: any;
	let mockClient: any;
	let mockEventManager: any;
	type TrackingNoticeClass = typeof Notice & { calls: Array<[string, number | undefined]> };
	const trackingNotice = Notice as TrackingNoticeClass;

	beforeEach(() => {
		trackingNotice.calls.length = 0;
		stateManager = new SyncStateManager();
		conflictResolver = new ConflictResolver(ConflictResolutionStrategy.LAST_WRITE_WINS);
		mockFileOps = {
			uploadFile: vi.fn().mockResolvedValue({ id: 'uploaded-id', size: 100 }),
			downloadFile: vi.fn().mockResolvedValue(new ArrayBuffer(10)),
			deleteFile: vi.fn().mockResolvedValue(undefined),
			moveFile: vi.fn().mockResolvedValue({ id: 'moved-id', size: 100 }),
		};
		mockClient = {
			getDelta: vi.fn().mockResolvedValue({ items: [], deltaLink: 'delta-link-1' }),
			isSharedDrive: vi.fn().mockReturnValue(false),
		};
		mockEventManager = {
			getDirtyFiles: vi.fn().mockReturnValue([]),
			clearDirtyFiles: vi.fn(),
			addDirtyFile: vi.fn(),
			removeDirtyPaths: vi.fn(),
			markOwnWrites: vi.fn(),
			isOwnWrite: vi.fn().mockReturnValue(false),
			markInitialSyncDone: vi.fn(),
		};
		mockApp.vault.getAbstractFileByPath.mockReset();
		mockApp.vault.readBinary.mockReset().mockResolvedValue(new ArrayBuffer(10));
		mockApp.vault.adapter.exists.mockReset().mockResolvedValue(true);
		mockApp.vault.adapter.writeBinary.mockReset().mockResolvedValue(undefined);
	});

	function makeEngine() {
		return new SyncEngine(
			mockApp as any,
			mockFileOps,
			mockClient,
			stateManager,
			conflictResolver,
			mockEventManager,
			'.obsidian',
			{ remoteRoot: '/remote/root' }
		);
	}

	it('throws and shows error notice when sync fails', async () => {
		stateManager.setLastSyncTime(Date.now());
		mockClient.getDelta.mockRejectedValue(new Error('Network error'));

		const engine = makeEngine();

		await expect(engine.performSync()).rejects.toThrow('Network error');

		const errorNotices = trackingNotice.calls.filter(
			([msg]) => msg.includes('Network error') || msg.includes('failed')
		);
		expect(errorNotices.length).toBeGreaterThan(0);
	});

	it('keeps syncing and shows retry notice when upload fails', async () => {
		stateManager.setLastSyncTime(Date.now());
		mockEventManager.getDirtyFiles.mockReturnValue([
			{ path: 'notes/test.md', type: LocalChangeType.MODIFY },
		]);
		mockApp.vault.getAbstractFileByPath.mockReturnValue(
			makeTFile('notes/test.md', 100, Date.now())
		);
		mockFileOps.uploadFile.mockRejectedValue(new Error('Upload failed'));

		const engine = makeEngine();

		await expect(engine.performSync()).resolves.toBeUndefined();
		expect(stateManager.getDeltaLink()).toBe('delta-link-1');
		expect(mockEventManager.addDirtyFile).toHaveBeenCalledWith('notes/test.md', 'modify');
		expect(trackingNotice.calls).toContainEqual([
			'OneDrive sync: 0 files synced; 1 file will retry automatically (0 locked/deferred)',
			undefined,
		]);
	});

	it('keeps syncing and shows retry notice when download fails', async () => {
		stateManager.setLastSyncTime(Date.now());
		mockClient.getDelta.mockResolvedValue({
			items: [makeRemoteFile('notes/new.md', { id: 'new-id' })],
			deltaLink: 'delta-2',
		});
		mockApp.vault.getAbstractFileByPath.mockReturnValue(null); // file doesn't exist locally
		mockFileOps.downloadFile.mockRejectedValue(new Error('Download failed'));

		const engine = makeEngine();

		await expect(engine.performSync()).resolves.toBeUndefined();
		expect(stateManager.getDeltaLink()).toBe('delta-2');
		expect(mockEventManager.addDirtyFile).not.toHaveBeenCalled();
		expect(trackingNotice.calls).toContainEqual([
			'OneDrive sync: 0 files synced; 1 file will retry automatically (0 locked/deferred)',
			undefined,
		]);
	});
});
