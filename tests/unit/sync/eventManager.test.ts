import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mockApp, makeTFile, makeTFolder } from '../../setup';

vi.mock('../../../src/utils/logger', () => ({
	logger: {
		debug: vi.fn(),
		info: vi.fn(),
		warn: vi.fn(),
		error: vi.fn(),
	},
}));

vi.mock('../../../src/constants', () => ({
	SYNC_CONFIG: { EVENT_THROTTLE_MS: 100 },
}));

import { EventManager } from '../../../src/sync/eventManager';
import { SyncStateManager } from '../../../src/sync/syncState';
import { LocalChangeType, type FileState } from '../../../src/types';
import { shouldSyncVaultPath } from '../../../src/utils/pathUtils';

function makeFileState(path: string): FileState {
	return {
		path,
		localMtime: Date.now(),
		remoteHash: `hash-${path}`,
		size: 100,
		remoteModifiedTime: Date.now(),
	};
}

function createDeferred() {
	let resolve!: () => void;
	const promise = new Promise<void>((res) => {
		resolve = res;
	});

	return { promise, resolve };
}

describe('EventManager', () => {
	let eventManager: EventManager;
	let stateManager: SyncStateManager;
	let onSyncTriggered: ReturnType<typeof vi.fn> & (() => Promise<void>);
	let eventCallbacks: Record<string, Function>;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubGlobal('window', {
			setTimeout: globalThis.setTimeout,
			clearTimeout: globalThis.clearTimeout,
			setInterval: globalThis.setInterval,
			clearInterval: globalThis.clearInterval,
		});

		eventCallbacks = {};
		mockApp.vault.on.mockImplementation((event: string, callback: Function) => {
			eventCallbacks[event] = callback;
			return { id: `ref-${event}` };
		});

		stateManager = new SyncStateManager();
		onSyncTriggered = vi.fn().mockResolvedValue(undefined);
		eventManager = new EventManager(mockApp as any, onSyncTriggered, stateManager);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	describe('dirty file tracking', () => {
		it.each([
			'file:/Users/example/outside.md',
			'file:///Users/example/outside.md',
			'/Users/example/outside.md',
			'C:/Users/example/outside.md',
			'../outside.md',
		])('ignores external events and retries for %s', async (path) => {
			eventManager.startListening();
			const file = makeTFile(path, 100);
			eventCallbacks.create(file);
			eventCallbacks.modify(file);
			eventCallbacks.delete(file);
			eventCallbacks.rename(file, 'inside.md');
			eventCallbacks.rename(makeTFile('inside.md', 100), path);
			eventManager.addDirtyFile(path, 'modify');
			eventManager.requeueChanges([
				{ path, type: LocalChangeType.MODIFY },
				{ path: 'inside.md', oldPath: path, type: LocalChangeType.RENAME },
			]);

			await vi.runOnlyPendingTimersAsync();

			expect(eventManager.getDirtyFiles()).toEqual([]);
			expect(onSyncTriggered).not.toHaveBeenCalled();
		});

		it('adds modify events to dirty files', () => {
			eventManager.startListening();
			const file = makeTFile('test.md', 100);

			eventCallbacks.modify(file);

			expect(eventManager.getDirtyFiles()).toEqual([
				{ path: 'test.md', type: LocalChangeType.MODIFY },
			]);
		});

		it('adds create events to dirty files', () => {
			eventManager.startListening();
			const file = makeTFile('created.md', 100);

			eventCallbacks.create(file);

			expect(eventManager.getDirtyFiles()).toEqual([
				{ path: 'created.md', type: LocalChangeType.CREATE },
			]);
		});

		it('adds delete events to dirty files', () => {
			eventManager.startListening();
			const file = makeTFile('deleted.md', 100);

			eventCallbacks.delete(file);

			expect(eventManager.getDirtyFiles()).toEqual([
				{ path: 'deleted.md', type: LocalChangeType.DELETE },
			]);
		});

		it('adds rename events and removes the old path', () => {
			eventManager.startListening();
			const oldFile = makeTFile('old.md', 100);
			const renamedFile = makeTFile('new.md', 100);

			eventCallbacks.modify(oldFile);
			eventCallbacks.rename(renamedFile, 'old.md');

			expect(eventManager.getDirtyFiles()).toEqual([
				{ path: 'new.md', type: LocalChangeType.RENAME, oldPath: 'old.md' },
			]);
		});

		it('clears all dirty files', () => {
			eventManager.startListening();
			eventCallbacks.modify(makeTFile('first.md', 100));
			eventCallbacks.create(makeTFile('second.md', 100));

			eventManager.clearDirtyFiles();

			expect(eventManager.getDirtyFiles()).toEqual([]);
		});

		it('removes only specified dirty paths', () => {
			eventManager.startListening();
			eventCallbacks.modify(makeTFile('keep.md', 100));
			eventCallbacks.modify(makeTFile('remove.md', 100));

			eventManager.removeDirtyPaths(['remove.md']);

			expect(eventManager.getDirtyFiles()).toEqual([
				{ path: 'keep.md', type: LocalChangeType.MODIFY },
			]);
		});
	});

	describe('event filtering', () => {
		it('ignores files in .obsidian paths', () => {
			eventManager.startListening();
			eventCallbacks.modify(makeTFile('.obsidian/config', 100));

			expect(eventManager.getDirtyFiles()).toEqual([]);
		});

		it('allows selected plugin manifest files when opted in', () => {
			eventManager = new EventManager(mockApp as any, onSyncTriggered, stateManager, (path) =>
				shouldSyncVaultPath(path, true, false, mockApp.vault.configDir)
			);
			eventManager.startListening();

			eventCallbacks.modify(makeTFile('.obsidian/community-plugins.json', 100));

			expect(eventManager.getDirtyFiles()).toEqual([
				{ path: '.obsidian/community-plugins.json', type: LocalChangeType.MODIFY },
			]);
		});

		it('allows installed plugin manifest files when opted in', () => {
			eventManager = new EventManager(mockApp as any, onSyncTriggered, stateManager, (path) =>
				shouldSyncVaultPath(path, true, false, mockApp.vault.configDir)
			);
			eventManager.startListening();

			eventCallbacks.modify(makeTFile('.obsidian/plugins/calendar/manifest.json', 100));

			expect(eventManager.getDirtyFiles()).toEqual([
				{ path: '.obsidian/plugins/calendar/manifest.json', type: LocalChangeType.MODIFY },
			]);
		});

		it('syncs plugin binaries when plugin sync is opted in', () => {
			eventManager = new EventManager(mockApp as any, onSyncTriggered, stateManager, (path) =>
				shouldSyncVaultPath(path, true, false, mockApp.vault.configDir)
			);
			eventManager.startListening();

			eventCallbacks.modify(makeTFile('.obsidian/plugins/calendar/main.js', 100));

			expect(eventManager.getDirtyFiles()).toEqual([
				{ path: '.obsidian/plugins/calendar/main.js', type: LocalChangeType.MODIFY },
			]);
		});

		it('keeps plugin data files excluded when plugin sync is opted in', () => {
			eventManager = new EventManager(mockApp as any, onSyncTriggered, stateManager, (path) =>
				shouldSyncVaultPath(path, true, false, mockApp.vault.configDir)
			);
			eventManager.startListening();

			eventCallbacks.modify(makeTFile('.obsidian/plugins/calendar/data.json', 100));

			expect(eventManager.getDirtyFiles()).toEqual([]);
		});

		it('queues plugin data files when plugin data sync is opted in', () => {
			eventManager = new EventManager(mockApp as any, onSyncTriggered, stateManager, (path) =>
				shouldSyncVaultPath(path, true, false, mockApp.vault.configDir, false, false, true)
			);
			eventManager.startListening();

			eventCallbacks.modify(makeTFile('.obsidian/plugins/calendar/data.json', 100));

			expect(eventManager.getDirtyFiles()).toEqual([
				{ path: '.obsidian/plugins/calendar/data.json', type: LocalChangeType.MODIFY },
			]);
		});

		it('suppresses the first own-write event and allows the next one', () => {
			eventManager.startListening();
			const file = makeTFile('test.md', 100);

			eventManager.markOwnWrites(['test.md']);
			eventCallbacks.modify(file);
			expect(eventManager.getDirtyFiles()).toEqual([]);

			eventCallbacks.modify(file);
			expect(eventManager.getDirtyFiles()).toEqual([
				{ path: 'test.md', type: LocalChangeType.MODIFY },
			]);
		});

		it('removes own-write suppression when requested', () => {
			eventManager.startListening();
			eventManager.markOwnWrites(['test.md']);
			eventManager.removeOwnWrite('test.md');

			eventCallbacks.modify(makeTFile('test.md', 100));

			expect(eventManager.getDirtyFiles()).toEqual([
				{ path: 'test.md', type: LocalChangeType.MODIFY },
			]);
		});

		it('suppresses startup create events for known files', () => {
			eventManager.startListening();
			stateManager.setFileState('existing.md', makeFileState('existing.md'));

			eventCallbacks.create(makeTFile('existing.md', 100));

			expect(eventManager.getDirtyFiles()).toEqual([]);
		});

		it('does not suppress create events for new files', () => {
			eventManager.startListening();

			eventCallbacks.create(makeTFile('brand-new.md', 100));

			expect(eventManager.getDirtyFiles()).toEqual([
				{ path: 'brand-new.md', type: LocalChangeType.CREATE },
			]);
		});

		it('queues delete for tracked config files removed by raw events', async () => {
			const configPath = '.obsidian/app.json';
			eventManager = new EventManager(
				mockApp as any,
				onSyncTriggered,
				stateManager,
				(path) => path === configPath
			);
			eventManager.startListening();
			eventManager.markInitialSyncDone();
			stateManager.setFileState(configPath, makeFileState(configPath));
			mockApp.vault.adapter.stat.mockResolvedValue(null);

			eventCallbacks.raw(configPath);
			await Promise.resolve();
			await vi.advanceTimersByTimeAsync(100);

			expect(eventManager.getDirtyFiles()).toEqual([
				{ path: configPath, type: LocalChangeType.DELETE },
			]);
			expect(onSyncTriggered).toHaveBeenCalledTimes(1);
		});

		it('ignores raw deletes for untracked config files that are already gone', async () => {
			const configPath = '.obsidian/app.json';
			eventManager = new EventManager(
				mockApp as any,
				onSyncTriggered,
				stateManager,
				(path) => path === configPath
			);
			eventManager.startListening();
			eventManager.markInitialSyncDone();
			mockApp.vault.adapter.stat.mockResolvedValue(null);

			eventCallbacks.raw(configPath);
			await Promise.resolve();
			await vi.advanceTimersByTimeAsync(100);

			expect(eventManager.getDirtyFiles()).toEqual([]);
			expect(onSyncTriggered).not.toHaveBeenCalled();
		});

		it('queues modify for tracked config files changed by raw events', async () => {
			const configPath = '.obsidian/app.json';
			eventManager = new EventManager(
				mockApp as any,
				onSyncTriggered,
				stateManager,
				(path) => path === configPath
			);
			eventManager.startListening();
			eventManager.markInitialSyncDone();
			stateManager.setFileState(configPath, {
				...makeFileState(configPath),
				localMtime: 100,
				size: 10,
			});
			mockApp.vault.adapter.stat.mockResolvedValue({
				type: 'file',
				mtime: 200,
				size: 12,
				ctime: 0,
			});

			eventCallbacks.raw(configPath);
			await Promise.resolve();
			await vi.advanceTimersByTimeAsync(100);

			expect(eventManager.getDirtyFiles()).toEqual([
				{ path: configPath, type: LocalChangeType.MODIFY },
			]);
			expect(onSyncTriggered).toHaveBeenCalledTimes(1);
		});

		it('ignores non-TFile/TFolder events', async () => {
			eventManager.startListening();

			eventCallbacks.modify({ path: 'folder' });
			eventCallbacks.create({ path: 'folder' });
			eventCallbacks.delete({ path: 'folder' });
			eventCallbacks.rename({ path: 'folder' }, 'old-folder');
			await vi.advanceTimersByTimeAsync(1000);

			expect(eventManager.getDirtyFiles()).toEqual([]);
			expect(onSyncTriggered).not.toHaveBeenCalled();
		});
	});

	describe('pull-only mode', () => {
		it('ignores modify events when pull-only mode is enabled', () => {
			eventManager.setPullOnlyModeCheck(() => true);
			eventManager.startListening();
			const file = makeTFile('test.md', 100);

			eventCallbacks.modify(file);

			expect(eventManager.getDirtyFiles()).toEqual([]);
		});

		it('ignores create events when pull-only mode is enabled', () => {
			eventManager.setPullOnlyModeCheck(() => true);
			eventManager.startListening();
			const file = makeTFile('new.md', 100);

			eventCallbacks.create(file);

			expect(eventManager.getDirtyFiles()).toEqual([]);
		});

		it('ignores delete events when pull-only mode is enabled', () => {
			eventManager.setPullOnlyModeCheck(() => true);
			eventManager.startListening();
			const file = makeTFile('deleted.md', 100);

			eventCallbacks.delete(file);

			expect(eventManager.getDirtyFiles()).toEqual([]);
		});

		it('ignores rename events when pull-only mode is enabled', () => {
			eventManager.setPullOnlyModeCheck(() => true);
			eventManager.startListening();
			const file = makeTFile('renamed.md', 100);

			eventCallbacks.rename(file, 'old.md');

			expect(eventManager.getDirtyFiles()).toEqual([]);
		});

		it('tracks changes normally when pull-only mode is disabled', () => {
			eventManager.setPullOnlyModeCheck(() => false);
			eventManager.startListening();
			const file = makeTFile('test.md', 100);

			eventCallbacks.modify(file);

			expect(eventManager.getDirtyFiles()).toEqual([
				{ path: 'test.md', type: LocalChangeType.MODIFY },
			]);
		});

		it('respects dynamic pull-only mode toggle', () => {
			let pullOnlyEnabled = false;
			eventManager.setPullOnlyModeCheck(() => pullOnlyEnabled);
			eventManager.startListening();

			// First change tracked (pull-only off)
			eventCallbacks.modify(makeTFile('first.md', 100));
			expect(eventManager.getDirtyFiles()).toHaveLength(1);

			eventManager.clearDirtyFiles();

			// Enable pull-only mode
			pullOnlyEnabled = true;

			// Second change ignored (pull-only on)
			eventCallbacks.modify(makeTFile('second.md', 100));
			expect(eventManager.getDirtyFiles()).toEqual([]);
		});
	});

	describe('TFolder events', () => {
		it('adds folder delete events to dirty files', () => {
			eventManager.startListening();
			const folder = makeTFolder('my-folder');

			eventCallbacks.delete(folder);

			expect(eventManager.getDirtyFiles()).toEqual([
				{ path: 'my-folder', type: LocalChangeType.FOLDER_DELETE },
			]);
		});

		it('adds folder create events after initial sync is done', () => {
			eventManager.startListening();
			eventManager.markInitialSyncDone();
			const folder = makeTFolder('new-folder');

			eventCallbacks.create(folder);

			expect(eventManager.getDirtyFiles()).toEqual([
				{ path: 'new-folder', type: LocalChangeType.FOLDER_CREATE },
			]);
		});

		it('suppresses folder create events before initial sync completes', () => {
			eventManager.startListening();
			const folder = makeTFolder('startup-folder');

			eventCallbacks.create(folder);

			expect(eventManager.getDirtyFiles()).toEqual([]);
		});

		it('suppresses folder create events for already-tracked folders', () => {
			eventManager.startListening();
			eventManager.markInitialSyncDone();
			stateManager.setFolderState('some-id', 'existing-folder');
			const folder = makeTFolder('existing-folder');

			eventCallbacks.create(folder);

			expect(eventManager.getDirtyFiles()).toEqual([]);
		});

		it('updates folder create path on rename (Untitled → real name)', () => {
			eventManager.startListening();
			eventManager.markInitialSyncDone();
			const untitled = makeTFolder('Untitled');
			eventCallbacks.create(untitled);

			const renamed = makeTFolder('MyFolder');
			eventCallbacks.rename(renamed, 'Untitled');

			const dirty = eventManager.getDirtyFiles();
			expect(dirty).toEqual([{ path: 'MyFolder', type: LocalChangeType.FOLDER_CREATE }]);
		});

		it('emits FOLDER_RENAME for a tracked folder rename', () => {
			eventManager.startListening();
			eventManager.markInitialSyncDone();
			// Pre-populate the folder state so it's tracked
			stateManager.setFolderState('folder-id-123', 'old-folder');

			const renamed = makeTFolder('new-folder');
			eventCallbacks.rename(renamed, 'old-folder');

			const dirty = eventManager.getDirtyFiles();
			expect(dirty).toEqual([
				{ path: 'new-folder', type: LocalChangeType.FOLDER_RENAME, oldPath: 'old-folder' },
			]);
		});

		it('emits FOLDER_CREATE for an untracked folder rename', () => {
			eventManager.startListening();
			eventManager.markInitialSyncDone();
			// No folder state for old-folder — simulates a new folder being renamed

			const renamed = makeTFolder('MyFolder');
			eventCallbacks.rename(renamed, 'Untitled');

			const dirty = eventManager.getDirtyFiles();
			expect(dirty).toEqual([{ path: 'MyFolder', type: LocalChangeType.FOLDER_CREATE }]);
		});

		it('schedules sync on folder delete', async () => {
			eventManager.startListening();
			eventCallbacks.delete(makeTFolder('deleted-folder'));

			await vi.advanceTimersByTimeAsync(100);

			expect(onSyncTriggered).toHaveBeenCalledTimes(1);
		});

		it('schedules sync on folder create after initial sync', async () => {
			eventManager.startListening();
			eventManager.markInitialSyncDone();
			eventCallbacks.create(makeTFolder('new-folder'));

			await vi.advanceTimersByTimeAsync(100);

			expect(onSyncTriggered).toHaveBeenCalledTimes(1);
		});
	});

	describe('sync scheduling', () => {
		it('triggers a debounced sync after a modify event', async () => {
			eventManager.startListening();
			eventCallbacks.modify(makeTFile('test.md', 100));

			await vi.advanceTimersByTimeAsync(100);

			expect(onSyncTriggered).toHaveBeenCalledTimes(1);
		});

		it('coalesces rapid events into a single sync call', async () => {
			eventManager.startListening();

			eventCallbacks.modify(makeTFile('one.md', 100));
			eventCallbacks.modify(makeTFile('two.md', 100));
			eventCallbacks.modify(makeTFile('three.md', 100));

			await vi.advanceTimersByTimeAsync(100);

			expect(onSyncTriggered).toHaveBeenCalledTimes(1);
		});

		it('defers a sync requested during a running sync until it completes', async () => {
			const deferred = createDeferred();
			onSyncTriggered = vi.fn().mockImplementation(() => deferred.promise);
			eventManager = new EventManager(mockApp as any, onSyncTriggered, stateManager);
			eventManager.startListening();

			eventCallbacks.modify(makeTFile('first.md', 100));
			await vi.advanceTimersByTimeAsync(100);
			expect(onSyncTriggered).toHaveBeenCalledTimes(1);
			expect(eventManager.isSyncInProgress()).toBe(true);

			eventCallbacks.modify(makeTFile('second.md', 100));
			await vi.advanceTimersByTimeAsync(500);

			// No overlapping sync while one is still running
			expect(onSyncTriggered).toHaveBeenCalledTimes(1);

			deferred.resolve();
			await Promise.resolve();
			await vi.advanceTimersByTimeAsync(200);

			// The change that arrived mid-sync schedules a follow-up sync
			expect(onSyncTriggered).toHaveBeenCalledTimes(2);
		});

		it('drops a queued follow-up sync when stopped during a running sync', async () => {
			const deferred = createDeferred();
			onSyncTriggered.mockReturnValueOnce(deferred.promise);
			eventManager.startListening();
			const runningSync = eventManager.triggerManualSync();
			eventCallbacks.modify(makeTFile('changed.md', 100));

			eventManager.stopListening();
			deferred.resolve();
			await runningSync;
			await vi.runOnlyPendingTimersAsync();

			expect(onSyncTriggered).toHaveBeenCalledOnce();
		});

		it('still tracks dirty files but does not schedule sync when syncOnFileChange is disabled', async () => {
			eventManager.startListening();
			eventManager.setSyncOnFileChange(false);
			const file = makeTFile('test.md', 100);

			eventCallbacks.modify(file);

			await vi.advanceTimersByTimeAsync(100);

			expect(eventManager.getDirtyFiles()).toEqual([
				{ path: 'test.md', type: LocalChangeType.MODIFY },
			]);
			expect(onSyncTriggered).not.toHaveBeenCalled();
		});

		it('cancels a pending auto-sync when disabled and keeps the dirty file', async () => {
			eventManager.startListening();
			eventManager.setFileChangeSyncDelay(1000);
			eventCallbacks.modify(makeTFile('test.md', 100));

			eventManager.setSyncOnFileChange(false);
			await vi.advanceTimersByTimeAsync(1000);

			expect(onSyncTriggered).not.toHaveBeenCalled();
			expect(eventManager.getDirtyFiles()).toEqual([
				{ path: 'test.md', type: LocalChangeType.MODIFY },
			]);
		});

		it('schedules sync after re-enabling syncOnFileChange', async () => {
			eventManager.startListening();
			eventManager.setSyncOnFileChange(false);
			eventCallbacks.modify(makeTFile('test.md', 100));
			await vi.advanceTimersByTimeAsync(100);
			expect(onSyncTriggered).not.toHaveBeenCalled();

			eventManager.setSyncOnFileChange(true);
			eventCallbacks.modify(makeTFile('test.md', 100));
			await vi.advanceTimersByTimeAsync(100);

			expect(onSyncTriggered).toHaveBeenCalledTimes(1);
		});

		// Regression tests: the constructor syncOnFileChange parameter must be applied
		// *before* startListening() — callers must not rely on a separate post-construction
		// setSyncOnFileChange() call that is easy to forget (the bug fixed in PR #100).
		describe('constructor syncOnFileChange parameter', () => {
			it('does not auto-sync on modify when constructed with syncOnFileChange=false', async () => {
				const em = new EventManager(
					mockApp as any,
					onSyncTriggered,
					stateManager,
					undefined,
					false
				);
				em.startListening();
				eventCallbacks.modify(makeTFile('test.md', 100));
				await vi.advanceTimersByTimeAsync(200);
				expect(onSyncTriggered).not.toHaveBeenCalled();
				// dirty file is still tracked
				expect(em.getDirtyFiles()).toEqual([{ path: 'test.md', type: LocalChangeType.MODIFY }]);
			});

			it('does not auto-sync on create when constructed with syncOnFileChange=false', async () => {
				const em = new EventManager(
					mockApp as any,
					onSyncTriggered,
					stateManager,
					undefined,
					false
				);
				em.startListening();
				eventCallbacks.create(makeTFile('new.md', 100));
				await vi.advanceTimersByTimeAsync(200);
				expect(onSyncTriggered).not.toHaveBeenCalled();
				expect(em.getDirtyFiles()).toEqual([{ path: 'new.md', type: LocalChangeType.CREATE }]);
			});

			it('does not auto-sync on delete when constructed with syncOnFileChange=false', async () => {
				const em = new EventManager(
					mockApp as any,
					onSyncTriggered,
					stateManager,
					undefined,
					false
				);
				em.startListening();
				eventCallbacks.delete(makeTFile('gone.md', 100));
				await vi.advanceTimersByTimeAsync(200);
				expect(onSyncTriggered).not.toHaveBeenCalled();
				expect(em.getDirtyFiles()).toEqual([{ path: 'gone.md', type: LocalChangeType.DELETE }]);
			});

			it('does not auto-sync on rename when constructed with syncOnFileChange=false', async () => {
				const em = new EventManager(
					mockApp as any,
					onSyncTriggered,
					stateManager,
					undefined,
					false
				);
				em.startListening();
				eventCallbacks.rename(makeTFile('renamed.md', 100), 'old.md');
				await vi.advanceTimersByTimeAsync(200);
				expect(onSyncTriggered).not.toHaveBeenCalled();
				expect(em.getDirtyFiles()).toEqual([
					{ path: 'renamed.md', type: LocalChangeType.RENAME, oldPath: 'old.md' },
				]);
			});

			it('auto-syncs normally when constructed with default (syncOnFileChange=true)', async () => {
				// Default constructor — no 5th argument — must preserve auto-sync behaviour
				const em = new EventManager(mockApp as any, onSyncTriggered, stateManager);
				em.startListening();
				eventCallbacks.modify(makeTFile('test.md', 100));
				await vi.advanceTimersByTimeAsync(200);
				expect(onSyncTriggered).toHaveBeenCalledTimes(1);
			});
		});

		describe('requeueChanges', () => {
			it('puts failed changes back on the dirty queue', () => {
				const change = { path: 'Old', type: LocalChangeType.FOLDER_DELETE };
				eventManager.requeueChanges([change]);
				expect(eventManager.getDirtyFiles()).toEqual([change]);
			});

			it('keeps a newer event already queued for the same path', () => {
				eventManager.addDirtyFile('Old', 'create');
				eventManager.requeueChanges([{ path: 'Old', type: LocalChangeType.FOLDER_DELETE }]);
				expect(eventManager.getDirtyFiles()).toEqual([
					{ path: 'Old', type: LocalChangeType.CREATE },
				]);
			});
		});

		describe('file change sync delay', () => {
			it('waits for the delay passed to the constructor before syncing', async () => {
				const em = new EventManager(
					mockApp as any,
					onSyncTriggered,
					stateManager,
					undefined,
					true,
					5000
				);
				em.startListening();
				eventCallbacks.modify(makeTFile('test.md', 100));

				await vi.advanceTimersByTimeAsync(4999);
				expect(onSyncTriggered).not.toHaveBeenCalled();

				await vi.advanceTimersByTimeAsync(1);
				expect(onSyncTriggered).toHaveBeenCalledTimes(1);
			});

			it('batches continuous edits into one sync once they pause for the delay', async () => {
				eventManager.startListening();
				eventManager.setFileChangeSyncDelay(1000);

				// Edits 800ms apart never leave a full second of quiet
				for (let i = 0; i < 5; i++) {
					eventCallbacks.modify(makeTFile('test.md', 100 + i));
					await vi.advanceTimersByTimeAsync(800);
				}
				expect(onSyncTriggered).not.toHaveBeenCalled();

				await vi.advanceTimersByTimeAsync(200);
				expect(onSyncTriggered).toHaveBeenCalledTimes(1);
			});

			it.each([2000, 8000])(
				'applies a new delay of %i ms to an already pending sync',
				async (delay) => {
					eventManager.startListening();
					eventManager.setFileChangeSyncDelay(5000);
					eventCallbacks.modify(makeTFile('test.md', 100));
					await vi.advanceTimersByTimeAsync(1000);

					eventManager.setFileChangeSyncDelay(delay);
					await vi.advanceTimersByTimeAsync(delay - 1001);
					expect(onSyncTriggered).not.toHaveBeenCalled();

					eventManager.setFileChangeSyncDelay(delay); // An unrelated save reapplies the same value.
					await vi.advanceTimersByTimeAsync(1);
					expect(onSyncTriggered).toHaveBeenCalledTimes(1);

					eventManager.setFileChangeSyncDelay(1000);
					await vi.advanceTimersByTimeAsync(10000);
					expect(onSyncTriggered).toHaveBeenCalledTimes(1);
				}
			);

			it('applies a delay changed at runtime to the next scheduled sync', async () => {
				eventManager.startListening();
				eventManager.setFileChangeSyncDelay(2000);
				eventCallbacks.modify(makeTFile('test.md', 100));

				await vi.advanceTimersByTimeAsync(1999);
				expect(onSyncTriggered).not.toHaveBeenCalled();

				await vi.advanceTimersByTimeAsync(1);
				expect(onSyncTriggered).toHaveBeenCalledTimes(1);
			});
		});
	}); // end describe('sync scheduling')

	describe('periodic sync', () => {
		it('starts periodic sync at the requested interval', async () => {
			eventManager.startPeriodicSync(1);

			await vi.advanceTimersByTimeAsync(60000);

			expect(onSyncTriggered).toHaveBeenCalledTimes(1);
		});

		it('stops periodic sync when requested', async () => {
			eventManager.startPeriodicSync(1);
			eventManager.stopPeriodicSync();

			await vi.advanceTimersByTimeAsync(60000);

			expect(onSyncTriggered).not.toHaveBeenCalled();
		});

		it('does not start periodic sync when disabled', async () => {
			eventManager.startPeriodicSync(0);

			await vi.advanceTimersByTimeAsync(180000);

			expect(onSyncTriggered).not.toHaveBeenCalled();
		});
	});

	describe('manual sync', () => {
		it('triggers sync immediately', async () => {
			await eventManager.triggerManualSync();

			expect(onSyncTriggered).toHaveBeenCalledTimes(1);
		});

		it('skips manual sync when a sync is already in progress', async () => {
			const deferred = createDeferred();
			onSyncTriggered = vi.fn().mockImplementation(() => deferred.promise);
			eventManager = new EventManager(mockApp as any, onSyncTriggered, stateManager);

			const firstSync = eventManager.triggerManualSync();
			expect(eventManager.isSyncInProgress()).toBe(true);

			await eventManager.triggerManualSync();

			expect(onSyncTriggered).toHaveBeenCalledTimes(1);

			deferred.resolve();
			await firstSync;
		});
	});

	describe('lifecycle', () => {
		it('registers all vault event handlers when listening starts', () => {
			eventManager.startListening();

			expect(mockApp.vault.on).toHaveBeenCalledTimes(5);
			expect(mockApp.vault.on).toHaveBeenNthCalledWith(1, 'modify', expect.any(Function));
			expect(mockApp.vault.on).toHaveBeenNthCalledWith(2, 'create', expect.any(Function));
			expect(mockApp.vault.on).toHaveBeenNthCalledWith(3, 'delete', expect.any(Function));
			expect(mockApp.vault.on).toHaveBeenNthCalledWith(4, 'rename', expect.any(Function));
			expect(mockApp.vault.on).toHaveBeenNthCalledWith(5, 'raw', expect.any(Function));
		});

		it('unregisters all event refs when listening stops', () => {
			eventManager.startListening();
			eventManager.stopListening();

			expect(mockApp.vault.offref).toHaveBeenCalledTimes(5);
			expect(mockApp.vault.offref).toHaveBeenNthCalledWith(1, { id: 'ref-modify' });
			expect(mockApp.vault.offref).toHaveBeenNthCalledWith(2, { id: 'ref-create' });
			expect(mockApp.vault.offref).toHaveBeenNthCalledWith(3, { id: 'ref-delete' });
			expect(mockApp.vault.offref).toHaveBeenNthCalledWith(4, { id: 'ref-rename' });
			expect(mockApp.vault.offref).toHaveBeenNthCalledWith(5, { id: 'ref-raw' });
		});

		it('reports whether a sync is in progress', async () => {
			const deferred = createDeferred();
			onSyncTriggered = vi.fn().mockImplementation(() => deferred.promise);
			eventManager = new EventManager(mockApp as any, onSyncTriggered, stateManager);

			expect(eventManager.isSyncInProgress()).toBe(false);

			const syncPromise = eventManager.triggerManualSync();
			expect(eventManager.isSyncInProgress()).toBe(true);

			deferred.resolve();
			await syncPromise;

			expect(eventManager.isSyncInProgress()).toBe(false);
		});
	});
});
