import type { DataAdapter } from 'obsidian';
import { timerApi } from './timerApi';

export const LIVE_LOG_FOLDER = '_OneDriveSyncLogs';
export const LIVE_LOG_HEADER = `OneDrive sync debug log
This folder is excluded from sync. Each device keeps its own logs.

`;

const FLUSH_DELAY_MS = 1000;
const MAX_BATCH_LINES = 100;
const RETENTION_DAYS = 14;
const DAILY_LOG = /^_OneDriveSyncLogs\/(\d{4}-\d{2}-\d{2})(\.md|\.log|\.legacy(?:-\d+)?\.log)$/;

type VaultLogAdapter = Pick<
	DataAdapter,
	'exists' | 'mkdir' | 'write' | 'append' | 'list' | 'remove' | 'rename'
>;

function dateKey(date: Date): string {
	const year = date.getFullYear();
	const month = String(date.getMonth() + 1).padStart(2, '0');
	const day = String(date.getDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
}

export class VaultLogWriter {
	private timer?: number;
	private batches = new Map<string, string[]>();
	private pendingLines = 0;
	private inFlight: Promise<void>;
	private lastWrittenPath?: string;

	constructor(
		private readonly adapter: VaultLogAdapter,
		private readonly stamp: () => string,
		private readonly now = () => new Date()
	) {
		this.inFlight = this.maintainLogs().catch(() => {
			// A maintenance failure must not stop new logs from being written.
		});
	}

	add(line: string): void {
		const path = `${LIVE_LOG_FOLDER}/${dateKey(this.now())}.log`;
		const batch = this.batches.get(path) ?? [];
		batch.push(line);
		this.batches.set(path, batch);
		this.pendingLines++;

		if (this.pendingLines >= MAX_BATCH_LINES) {
			void this.flush();
		} else {
			this.timer ??= timerApi.setTimeout(() => void this.flush(), FLUSH_DELAY_MS);
		}
	}

	flush(): Promise<void> {
		if (this.timer !== undefined) {
			timerApi.clearTimeout(this.timer);
			this.timer = undefined;
		}
		const batches = this.batches;
		this.batches = new Map();
		this.pendingLines = 0;

		for (const [path, lines] of batches) {
			this.inFlight = this.inFlight.then(async () => {
				try {
					const data = lines.join('\n') + '\n';
					if (path === this.lastWrittenPath || (await this.adapter.exists(path))) {
						await this.adapter.append(path, data);
					} else {
						if (!(await this.adapter.exists(LIVE_LOG_FOLDER))) {
							await this.adapter.mkdir(LIVE_LOG_FOLDER);
						}
						const stamp = this.stamp().trimEnd();
						await this.adapter.write(path, LIVE_LOG_HEADER + (stamp ? stamp + '\n\n' : '') + data);
					}
					this.lastWrittenPath = path;
				} catch {
					// Recheck the file on the next batch after a failed write.
					this.lastWrittenPath = undefined;
				}
			});
		}
		return this.inFlight;
	}

	private async maintainLogs(): Promise<void> {
		const now = this.now();
		const cutoff = dateKey(
			new Date(now.getFullYear(), now.getMonth(), now.getDate() - (RETENTION_DAYS - 1))
		);
		if (!(await this.adapter.exists(LIVE_LOG_FOLDER))) return;

		const { files } = await this.adapter.list(LIVE_LOG_FOLDER);
		const paths = new Set(files);
		for (const path of files) {
			const match = DAILY_LOG.exec(path);
			if (!match) continue;

			try {
				if (match[1] < cutoff) {
					await this.adapter.remove(path);
				} else if (match[2] === '.md') {
					const base = path.slice(0, -3);
					let destination = base + '.legacy.log';
					for (let suffix = 1; paths.has(destination); suffix++) {
						destination = `${base}.legacy-${suffix}.log`;
					}
					await this.adapter.rename(path, destination);
				}
			} catch {
				// Continue maintenance on other daily files.
			}
		}
	}
}
