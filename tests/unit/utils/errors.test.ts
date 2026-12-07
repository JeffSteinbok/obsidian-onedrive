import { beforeEach, describe, expect, it, vi } from 'vitest';

const { requestUrlMock } = vi.hoisted(() => ({
	requestUrlMock: vi.fn(),
}));

vi.mock('obsidian', async () => {
	const actual = await vi.importActual<typeof import('obsidian')>('obsidian');
	return {
		...actual,
		requestUrl: requestUrlMock,
	};
});

import {
	getRetryDelay,
	isDeferrableError,
	isRetryableError,
	parseHttpError,
	requestOneDriveUrl,
	wrapOneDriveError,
} from '../../../src/utils/errors';
import { AuthenticationError, OneDriveError, RateLimitError } from '../../../src/types';
describe('errors utils', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	describe('parseHttpError', () => {
		it('returns AuthenticationError for 401 responses', () => {
			const error = parseHttpError(
				401,
				JSON.stringify({ error: 'invalid_grant', error_description: 'Token expired' })
			);

			expect(error).toBeInstanceOf(AuthenticationError);
			expect(error).toMatchObject({
				message: 'Token expired',
				code: 'invalid_grant',
				statusCode: 401,
			});
		});

		it('returns RateLimitError for 429 responses', () => {
			const error = parseHttpError(429, JSON.stringify({ message: 'Slow down', retry_after: 90 }));

			expect(error).toBeInstanceOf(RateLimitError);
			expect(error).toMatchObject({
				message: 'Slow down',
				retryAfter: 90,
				statusCode: 429,
			});
		});

		it.each([-5, 0, 'bad-value'])(
			'falls back to default retryAfter for invalid 429 retry_after body value (%s)',
			(retryAfterValue) => {
				const error = parseHttpError(
					429,
					JSON.stringify({ message: 'Slow down', retry_after: retryAfterValue })
				);

				expect(error).toBeInstanceOf(RateLimitError);
				expect(error).toMatchObject({
					message: 'Slow down',
					retryAfter: 60,
					statusCode: 429,
				});
			}
		);

		it('returns OneDriveError for other statuses', () => {
			const error = parseHttpError(
				500,
				JSON.stringify({ error: 'server_error', message: 'Internal failure' })
			);

			expect(error).toBeInstanceOf(OneDriveError);
			expect(error).toMatchObject({
				message: 'Internal failure',
				code: 'server_error',
				statusCode: 500,
			});
		});

		it('returns a generic OneDriveError for malformed JSON bodies', () => {
			const error = parseHttpError(502, 'not-json');

			expect(error).toBeInstanceOf(OneDriveError);
			expect(error).toMatchObject({
				message: 'HTTP 502: not-json',
				statusCode: 502,
			});
		});
	});

	describe('isRetryableError', () => {
		it('returns true for RateLimitError', () => {
			expect(isRetryableError(new RateLimitError('Too many requests', 30))).toBe(true);
		});

		it.each([408, 423, 429, 500, 501, 502, 503, 504])(
			'returns true for retryable OneDriveError status %s',
			(statusCode) => {
				expect(isRetryableError(new OneDriveError('Retry me', 'code', statusCode))).toBe(true);
			}
		);

		it.each([400, 404])('returns false for non-retryable OneDriveError status %s', (statusCode) => {
			expect(isRetryableError(new OneDriveError('Do not retry', 'code', statusCode))).toBe(false);
		});

		it('returns true for network and timeout errors', () => {
			expect(isRetryableError(new Error('network request failed'))).toBe(true);
			expect(isRetryableError(new Error('timeout while waiting for response'))).toBe(true);
		});

		it.each([408, 423, 429, 500, 501, 502, 503, 504])(
			'returns true for Graph SDK errors with retryable statusCode %s',
			(statusCode) => {
				const error = Object.assign(new Error('Graph SDK error'), {
					statusCode,
					code: 'UnknownError',
				});
				expect(isRetryableError(error)).toBe(true);
			}
		);

		it('returns true for retryable numeric-string status codes', () => {
			const oneDriveError = Object.assign(new OneDriveError('Retry me', 'code', 400), {
				statusCode: '423',
			});
			const graphError = Object.assign(new Error('Graph SDK error'), { statusCode: '423' });
			expect(isRetryableError(oneDriveError)).toBe(true);
			expect(isRetryableError(graphError)).toBe(true);
		});

		it.each([400, 404])(
			'returns false for Graph SDK errors with non-retryable statusCode %s',
			(statusCode) => {
				const error = Object.assign(new Error('Graph SDK error'), {
					statusCode,
					code: 'BadRequest',
				});
				expect(isRetryableError(error)).toBe(false);
			}
		);

		it('returns false for generic errors', () => {
			expect(isRetryableError(new Error('some other error'))).toBe(false);
		});
	});

	describe('isDeferrableError', () => {
		it.each([423, 501])('returns true for deferrable OneDriveError status %s', (statusCode) => {
			expect(isDeferrableError(new OneDriveError('Retry later', 'code', statusCode))).toBe(true);
		});

		it.each([423, 501])(
			'returns true for Graph SDK errors with deferrable statusCode %s',
			(statusCode) => {
				const error = Object.assign(new Error('Graph SDK error'), { statusCode });
				expect(isDeferrableError(error)).toBe(true);
			}
		);

		it('returns true for deferrable numeric-string status codes', () => {
			const oneDriveError = Object.assign(new OneDriveError('Retry later', 'code', 400), {
				statusCode: '423',
			});
			const graphError = Object.assign(new Error('Graph SDK error'), { statusCode: '501' });
			expect(isDeferrableError(oneDriveError)).toBe(true);
			expect(isDeferrableError(graphError)).toBe(true);
		});

		it.each([400, 404, 500])('returns false for non-deferrable status %s', (statusCode) => {
			expect(isDeferrableError(new OneDriveError('Not deferred', 'code', statusCode))).toBe(false);
		});
	});

	it('preserves Graph metadata through repeated contextual wrapping', () => {
		const original = {
			message: 'Throttled',
			code: 'tooManyRequests',
			statusCode: '429',
			retryAfter: 15,
		};
		const wrapped = wrapOneDriveError('Move failed', wrapOneDriveError('Lookup failed', original));

		expect(wrapped).toMatchObject({
			message: 'Move failed: Lookup failed: Throttled',
			code: 'tooManyRequests',
			statusCode: 429,
			retryAfter: 15,
		});
		expect(getRetryDelay(wrapped)).toBe(15000);
	});

	it.each([
		{
			rejection: { message: 'Connection reset', code: 'ECONNRESET', status: -1 },
			retryable: true,
			deferrable: false,
		},
		{
			rejection: { message: 'Locked', code: 'resourceLocked', status: 423 },
			retryable: true,
			deferrable: true,
		},
		{
			rejection: { message: 'Forbidden', code: 'accessDenied', status: 403 },
			retryable: false,
			deferrable: false,
		},
	])(
		'preserves request failure classification through contextual wrapping ($rejection.message)',
		async ({ rejection, retryable, deferrable }) => {
			requestUrlMock.mockRejectedValueOnce(rejection);
			const request = requestOneDriveUrl({ url: 'https://download.example/file', throw: false });
			await expect(request).rejects.toSatisfy((error: Error) => {
				const wrapped = wrapOneDriveError(
					'Download failed',
					wrapOneDriveError('Request failed', error)
				);
				expect(wrapped.code).toBe(rejection.code);
				expect(isRetryableError(wrapped)).toBe(retryable);
				expect(isDeferrableError(wrapped)).toBe(deferrable);
				return true;
			});
		}
	);

	it.each(['net::ERR_INTERNET_DISCONNECTED', 'net::ERR_TIMED_OUT'])(
		'retries transport errors reported by Electron (%s)',
		(message) =>
			expect(isRetryableError(Object.assign(new Error(message), { statusCode: -1 }))).toBe(true)
	);

	describe('getRetryDelay', () => {
		it('returns retryAfter in milliseconds for RateLimitError', () => {
			expect(getRetryDelay(new RateLimitError('Too many requests', 45))).toBe(45000);
		});

		it('falls back to default delay for invalid RateLimitError retryAfter values', () => {
			expect(getRetryDelay(new RateLimitError('Too many requests', -5))).toBe(60000);
			expect(getRetryDelay(new RateLimitError('Too many requests', 0))).toBe(60000);
		});

		it('returns undefined for non-rate-limit errors', () => {
			expect(getRetryDelay(new OneDriveError('API failed', 'bad_request', 400))).toBeUndefined();
			expect(getRetryDelay(new Error('boom'))).toBeUndefined();
		});
	});
});
