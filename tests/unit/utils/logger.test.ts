import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type LoggerModule = typeof import('../../../src/utils/logger');

let logger: LoggerModule['logger'];
let LogLevel: LoggerModule['LogLevel'];

beforeEach(async () => {
	vi.restoreAllMocks();
	vi.clearAllMocks();
	vi.useRealTimers();
	vi.resetModules();

	vi.spyOn(console, 'log').mockImplementation(() => undefined);
	vi.spyOn(console, 'info').mockImplementation(() => undefined);
	vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	vi.spyOn(console, 'debug').mockImplementation(() => undefined);

	const module = await import('../../../src/utils/logger');
	logger = module.logger;
	LogLevel = module.LogLevel;
});

afterEach(() => {
	vi.useRealTimers();
});

describe('logger', () => {
	it('setLogLevel respects thresholds and LogLevel.OFF disables all logging', () => {
		logger.setLogLevel(LogLevel.WARN);
		logger.info('hidden info');
		logger.warn('visible warn');
		expect(console.info).not.toHaveBeenCalled();
		expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('[WRN] visible warn'));

		vi.clearAllMocks();
		logger.setLogLevel(LogLevel.OFF);
		logger.error('hidden error');
		expect(console.error).not.toHaveBeenCalled();
	});

	it('info, warn, and error log when enabled', () => {
		logger.setLogLevel(LogLevel.INFO);

		logger.info('info message');
		logger.warn('warn message');
		logger.error('error message');

		expect(console.info).toHaveBeenCalledWith(expect.stringContaining('[INF] info message'));
		expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('[WRN] warn message'));
		expect(console.error).toHaveBeenCalledWith(expect.stringContaining('[ERR] error message'));
	});

	it('getRecentLogs returns buffered lines, respects limits, and caps at 500 entries', () => {
		logger.setLogLevel(LogLevel.INFO);

		for (let i = 0; i < 505; i++) {
			logger.info(`entry ${i}`);
		}

		const allLogs = logger.getRecentLogs();
		expect(allLogs).toHaveLength(500);
		expect(allLogs[0]).toContain('entry 5');
		expect(allLogs[499]).toContain('entry 504');

		const limitedLogs = logger.getRecentLogs(2);
		expect(limitedLogs).toHaveLength(2);
		expect(limitedLogs[0]).toContain('entry 503');
		expect(limitedLogs[1]).toContain('entry 504');
	});

	it('formatMessage output includes the timestamp and abbreviated level', () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2024-01-02T03:04:05.000Z'));
		logger.setLogLevel(LogLevel.INFO);

		logger.info('formatted message');

		expect(console.info).toHaveBeenCalledWith('[2024-01-02T03:04:05.000Z] [INF] formatted message');
	});

	it('setVaultLogHook forwards log lines to the hook and null clears it', () => {
		logger.setLogLevel(LogLevel.INFO);
		const hook = vi.fn();
		logger.setVaultLogHook(hook);

		logger.info('first line');
		expect(hook).toHaveBeenCalledTimes(1);
		expect(hook).toHaveBeenCalledWith(expect.stringContaining('[INF] first line'));

		logger.setVaultLogHook(null);
		logger.info('second line');
		expect(hook).toHaveBeenCalledTimes(1);
	});
});
