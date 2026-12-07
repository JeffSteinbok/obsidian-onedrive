import { LIVE_LOG_FOLDER, LIVE_LOG_HEADER, VaultLogWriter } from '../../../src/utils/logManager';

import { timerApi } from '../../../src/utils/timerApi';

const path = (name: string) => `${LIVE_LOG_FOLDER}/${name}`;

function createAdapter(initialFiles: Record<string, string> = {}) {
	const files = new Map(Object.entries(initialFiles));
	return {
		exists: vi.fn(async (file: string) => file === LIVE_LOG_FOLDER || files.has(file)),
		list: vi.fn(async () => ({ files: [...files.keys()], folders: [] })),
		mkdir: vi.fn(async () => {}),
		write: vi.fn(async (file: string, data: string) => {
			files.set(file, data);
		}),
		append: vi.fn(async (file: string, data: string) => {
			files.set(file, (files.get(file) ?? '') + data);
		}),
		remove: vi.fn(async (file: string) => {
			files.delete(file);
		}),
		rename: vi.fn(async (file: string, destination: string) => {
			files.set(destination, files.get(file)!);
			files.delete(file);
		}),
	};
}

describe('VaultLogWriter', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.spyOn(timerApi, 'setTimeout').mockImplementation((callback, delay) =>
			Number(globalThis.setTimeout(callback, delay))
		);
		vi.spyOn(timerApi, 'clearTimeout').mockImplementation((timer) =>
			globalThis.clearTimeout(timer)
		);
	});

	afterEach(() => {
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	it('flushes sparse lines after one second and appends subsequent batches without another existence check', async () => {
		const adapter = createAdapter();
		const writer = new VaultLogWriter(
			adapter,
			() => 'Version: 2.2.0',
			() => new Date(2026, 5, 4, 12)
		);
		const today = path('2026-06-04.log');

		writer.add('first');
		writer.add('second');
		await vi.advanceTimersByTimeAsync(999);
		expect(adapter.write).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(adapter.write).toHaveBeenCalledExactlyOnceWith(
			today,
			LIVE_LOG_HEADER + 'Version: 2.2.0\n\nfirst\nsecond\n'
		);

		writer.add('third');
		writer.add('fourth');
		await writer.flush();
		expect(adapter.append).toHaveBeenCalledExactlyOnceWith(today, 'third\nfourth\n');
		expect(adapter.exists.mock.calls.filter(([file]) => file === today)).toHaveLength(1);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('flushes at the line limit and serializes writes with pending batches', async () => {
		const today = path('2026-06-04.log');
		const adapter = createAdapter({ [today]: 'existing\n' });
		let finishAppend!: () => void;
		adapter.append.mockReturnValueOnce(
			new Promise<void>((resolve) => {
				finishAppend = resolve;
			})
		);
		const writer = new VaultLogWriter(
			adapter,
			() => '',
			() => new Date(2026, 5, 4)
		);
		for (let line = 1; line <= 100; line++) writer.add(String(line));
		await vi.advanceTimersByTimeAsync(0);
		expect(adapter.append).toHaveBeenCalledExactlyOnceWith(
			today,
			Array.from({ length: 100 }, (_, index) => String(index + 1)).join('\n') + '\n'
		);

		writer.add('next');
		const pending = writer.flush();
		await vi.advanceTimersByTimeAsync(0);
		expect(adapter.append).toHaveBeenCalledTimes(1);
		finishAppend();
		await pending;
		expect(adapter.append).toHaveBeenLastCalledWith(today, 'next\n');
		expect(adapter.write).not.toHaveBeenCalled();
	});

	it('uses the local date when each line is accepted across midnight', async () => {
		const adapter = createAdapter();
		let now = new Date(2026, 5, 4, 23, 59, 59);
		const writer = new VaultLogWriter(
			adapter,
			() => '',
			() => now
		);
		writer.add('before midnight');
		now = new Date(2026, 5, 5, 0, 0, 1);
		writer.add('after midnight');

		await writer.flush();
		expect(adapter.write.mock.calls).toEqual([
			[path('2026-06-04.log'), LIVE_LOG_HEADER + 'before midnight\n'],
			[path('2026-06-05.log'), LIVE_LOG_HEADER + 'after midnight\n'],
		]);
	});

	it('prunes expired daily logs on startup and migrates retained Markdown logs without overwrites', async () => {
		const adapter = createAdapter({
			[path('2026-05-22.md')]: 'expired markdown',
			[path('2026-05-22.log')]: 'expired log',
			[path('2026-05-22.legacy-1.log')]: 'expired migrated log',
			[path('2026-05-23.md')]: 'retained markdown',
			[path('2026-05-23.legacy.log')]: 'retained migrated log',
			[path('2026-06-04.log')]: 'current log',
			[path('notes.md')]: 'unrelated note',
			[path('sub/2026-05-22.md')]: 'nested note',
		});
		const writer = new VaultLogWriter(
			adapter,
			() => '',
			() => new Date(2026, 5, 5)
		);
		await writer.flush();

		expect(adapter.remove.mock.calls).toEqual([
			[path('2026-05-22.md')],
			[path('2026-05-22.log')],
			[path('2026-05-22.legacy-1.log')],
		]);
		expect(adapter.rename).toHaveBeenCalledExactlyOnceWith(
			path('2026-05-23.md'),
			path('2026-05-23.legacy-1.log')
		);
		expect(adapter.write).not.toHaveBeenCalled();
	});

	it('creates missing directories and recovers from a failed write', async () => {
		const adapter = createAdapter();
		adapter.exists
			.mockResolvedValueOnce(false)
			.mockResolvedValueOnce(false)
			.mockResolvedValueOnce(false);
		adapter.write.mockRejectedValueOnce(new Error('disk unavailable'));
		const writer = new VaultLogWriter(
			adapter,
			() => '',
			() => new Date(2026, 5, 5)
		);

		writer.add('failed');
		await writer.flush();
		writer.add('recovered');
		await writer.flush();

		expect(adapter.mkdir).toHaveBeenCalledExactlyOnceWith(LIVE_LOG_FOLDER);
		expect(adapter.write).toHaveBeenLastCalledWith(
			path('2026-06-05.log'),
			LIVE_LOG_HEADER + 'recovered\n'
		);
	});
});
