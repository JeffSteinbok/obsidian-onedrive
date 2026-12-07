/**
 * Structured logging utility
 * Respects debug mode settings and provides consistent log formatting
 *
 * This file is the console abstraction layer — all other code must use
 * logger.* instead of console.* directly.
 */

export enum LogLevel {
	DEBUG = 0,
	INFO = 1,
	WARN = 2,
	ERROR = 3,
	OFF = 4,
}

type ConsoleMethod = (...args: unknown[]) => void;

class Logger {
	private minLevel = LogLevel.OFF;
	private recentLogs: string[] = [];
	private vaultLogHook: ((line: string) => void) | null = null;
	private static readonly MAX_RECENT_LOGS = 500;

	setLogLevel(level: LogLevel) {
		this.minLevel = level;
	}

	/**
	 * Register (or clear) a sink that receives every formatted log line.
	 * Used by the plugin to mirror logs into a vault-root note for in-app /
	 * mobile inspection. Pass null to detach.
	 */
	setVaultLogHook(hook: ((line: string) => void) | null): void {
		this.vaultLogHook = hook;
	}

	private shouldLog(level: LogLevel): boolean {
		return level >= this.minLevel;
	}

	private static readonly LEVEL_ABBREV: Record<string, string> = {
		DEBUG: 'DBG',
		INFO: 'INF',
		WARN: 'WRN',
		ERROR: 'ERR',
	};

	private formatMessage(level: string, message: string, ..._args: unknown[]): string {
		const timestamp = new Date().toISOString();
		const abbrev = Logger.LEVEL_ABBREV[level] ?? level;
		return `[${timestamp}] [${abbrev}] ${message}`;
	}

	private formatExtraArgs(args: unknown[]): string {
		if (args.length === 0) return '';
		return (
			' ' +
			args
				.map((a) => {
					if (a instanceof Error) {
						const obj: Record<string, unknown> = {};
						// Merge any enumerable own properties (e.g. code, statusCode on OneDriveError) first,
						// then overwrite with the non-enumerable Error properties so they always take precedence.
						Object.assign(obj, a);
						obj.name = a.name;
						obj.message = a.message;
						if (a.stack) obj.stack = a.stack;
						try {
							return JSON.stringify(obj);
						} catch {
							return String(a);
						}
					}
					try {
						return typeof a === 'string' ? a : JSON.stringify(a);
					} catch {
						return String(a);
					}
				})
				.join(' ')
		);
	}

	private addToBuffer(line: string): void {
		this.recentLogs.push(line);
		if (this.recentLogs.length > Logger.MAX_RECENT_LOGS) {
			this.recentLogs.shift();
		}
		if (this.vaultLogHook) {
			try {
				this.vaultLogHook(line);
			} catch {
				// Never let a sink failure break logging
			}
		}
	}

	private getConsoleMethod(level: LogLevel): ConsoleMethod | null {
		if (typeof window === 'undefined') {
			return null;
		}

		const consoleApi = window.console;

		switch (level) {
			case LogLevel.DEBUG:
				return (...args: unknown[]) => consoleApi.debug(...args);
			case LogLevel.INFO:
				return (...args: unknown[]) => consoleApi.info(...args);
			case LogLevel.WARN:
				return (...args: unknown[]) => consoleApi.warn(...args);
			case LogLevel.ERROR:
				return (...args: unknown[]) => consoleApi.error(...args);
			default:
				return null;
		}
	}

	getRecentLogs(limit = Logger.MAX_RECENT_LOGS): string[] {
		if (limit <= 0) return [];
		const boundedLimit = Math.min(limit, this.recentLogs.length);
		if (boundedLimit === 0) return [];
		return this.recentLogs.slice(-boundedLimit);
	}

	debug(message: string, ...args: unknown[]) {
		if (this.shouldLog(LogLevel.DEBUG)) {
			const formatted = this.formatMessage('DEBUG', message);
			const line = formatted + this.formatExtraArgs(args);
			this.getConsoleMethod(LogLevel.DEBUG)?.(formatted, ...args);
			this.addToBuffer(line);
		}
	}

	info(message: string, ...args: unknown[]) {
		if (this.shouldLog(LogLevel.INFO)) {
			const formatted = this.formatMessage('INFO', message);
			const line = formatted + this.formatExtraArgs(args);
			this.getConsoleMethod(LogLevel.INFO)?.(formatted, ...args);
			this.addToBuffer(line);
		}
	}

	warn(message: string, ...args: unknown[]) {
		if (this.shouldLog(LogLevel.WARN)) {
			const formatted = this.formatMessage('WARN', message);
			const line = formatted + this.formatExtraArgs(args);
			this.getConsoleMethod(LogLevel.WARN)?.(formatted, ...args);
			this.addToBuffer(line);
		}
	}

	error(message: string, ...args: unknown[]) {
		if (this.shouldLog(LogLevel.ERROR)) {
			const formatted = this.formatMessage('ERROR', message);
			const line = formatted + this.formatExtraArgs(args);
			this.getConsoleMethod(LogLevel.ERROR)?.(formatted, ...args);
			this.addToBuffer(line);
		}
	}
}

// Export singleton instance
export const logger = new Logger();
