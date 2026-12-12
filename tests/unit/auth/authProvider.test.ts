import { describe, expect, it, vi } from 'vitest';
import { OneDriveAuthProvider } from '../../../src/auth/authProvider';
import { mockRequestUrl } from '../../setup';
import { DeviceCodeFlowClient } from '../../../src/auth/deviceCodeFlow';
import { AuthenticationError, OneDriveError } from '../../../src/types';
import type { TokenStorage } from '../../../src/auth/tokenStorage';

const createProvider = (isCurrent?: () => boolean) => {
	let accessToken = 'old-access-token';
	const tokenStorage = {
		hasTokens: vi.fn().mockReturnValue(true),
		isAccessTokenExpired: vi.fn().mockReturnValue(true),
		getAccessToken: vi.fn(() => accessToken),
		getRefreshToken: vi.fn().mockReturnValue('old-refresh-token'),
		setTokens: vi.fn((token: string) => {
			accessToken = token;
		}),
	};
	const deviceCodeClient = {
		refreshToken: vi.fn<DeviceCodeFlowClient['refreshToken']>(),
	};
	const onAuthRequired = vi.fn().mockResolvedValue(undefined);
	const provider = new OneDriveAuthProvider(
		tokenStorage as unknown as TokenStorage,
		deviceCodeClient as unknown as DeviceCodeFlowClient,
		onAuthRequired,
		isCurrent
	);
	return { provider, tokenStorage, deviceCodeClient, onAuthRequired };
};

const refreshedTokens = {
	access_token: 'fresh-access-token',
	refresh_token: 'rotated-refresh-token',
	expires_in: 3600,
	token_type: 'Bearer',
	scope: 'Files.ReadWrite',
};

describe('OneDriveAuthProvider', () => {
	it('returns the stored token without refreshing when it is still valid', async () => {
		const { provider, tokenStorage, deviceCodeClient } = createProvider();
		tokenStorage.isAccessTokenExpired.mockReturnValue(false);

		await expect(provider.getAccessToken()).resolves.toBe('old-access-token');
		expect(deviceCodeClient.refreshToken).not.toHaveBeenCalled();
	});

	it('requires a signed-in account before attempting refresh', async () => {
		const { provider, tokenStorage, deviceCodeClient } = createProvider();
		tokenStorage.hasTokens.mockReturnValue(false);

		await expect(provider.getAccessToken()).rejects.toThrow('Not authenticated');
		expect(deviceCodeClient.refreshToken).not.toHaveBeenCalled();
	});

	it('requires a refresh token if the access token expires', async () => {
		const { provider, tokenStorage, deviceCodeClient } = createProvider();
		tokenStorage.getRefreshToken.mockReturnValue(undefined);

		await expect(provider.getAccessToken()).rejects.toThrow('No refresh token available');
		expect(deviceCodeClient.refreshToken).not.toHaveBeenCalled();
	});

	it('rejects when storage has no usable access token after the expiry check', async () => {
		const { provider, tokenStorage } = createProvider();
		tokenStorage.isAccessTokenExpired.mockReturnValue(false);
		tokenStorage.getAccessToken.mockReturnValue('');

		await expect(provider.getAccessToken()).rejects.toThrow('Failed to get access token');
	});

	it.each([undefined, 'rotated-refresh-token'])(
		'stores refreshed credentials with returned refresh token %s',
		async (refreshToken) => {
			const { provider, tokenStorage, deviceCodeClient, onAuthRequired } = createProvider();
			deviceCodeClient.refreshToken.mockResolvedValue({
				...refreshedTokens,
				refresh_token: refreshToken,
			});

			await expect(provider.getAccessToken()).resolves.toBe('fresh-access-token');
			expect(deviceCodeClient.refreshToken).toHaveBeenCalledExactlyOnceWith('old-refresh-token');
			expect(tokenStorage.setTokens).toHaveBeenCalledExactlyOnceWith(
				'fresh-access-token',
				refreshToken ?? 'old-refresh-token',
				3600
			);
			expect(onAuthRequired).not.toHaveBeenCalled();
		}
	);

	it('shares one refresh and one credential write across concurrent callers', async () => {
		const { provider, tokenStorage, deviceCodeClient } = createProvider();
		let completeRefresh!: (tokens: typeof refreshedTokens) => void;
		deviceCodeClient.refreshToken.mockReturnValue(
			new Promise((resolve) => {
				completeRefresh = resolve;
			})
		);

		const first = provider.getAccessToken();
		const second = provider.getAccessToken();
		expect(deviceCodeClient.refreshToken).toHaveBeenCalledExactlyOnceWith('old-refresh-token');

		completeRefresh(refreshedTokens);
		await expect(Promise.all([first, second])).resolves.toEqual([
			'fresh-access-token',
			'fresh-access-token',
		]);
		expect(tokenStorage.setTokens).toHaveBeenCalledOnce();
	});

	it.each([
		{ status: 400, body: { error_description: 'invalid_grant' }, prompts: 0 },
		{ status: 401, body: { error: '', error_description: 'interaction_required' }, prompts: 0 },
		{ status: 401, body: { error: 'invalid_grant' }, prompts: 1 },
		{ status: 429, body: { error: 'invalid_grant' }, prompts: 0 },
	])('prompts $prompts times for HTTP $status with $body', async ({ status, body, prompts }) => {
		const { provider, deviceCodeClient, onAuthRequired } = createProvider();
		const client = new DeviceCodeFlowClient();
		deviceCodeClient.refreshToken.mockImplementation(client.refreshToken.bind(client));
		mockRequestUrl.mockResolvedValueOnce({ status, text: JSON.stringify(body) });

		await Promise.all([
			expect(provider.getAccessToken()).rejects.toBeInstanceOf(OneDriveError),
			expect(provider.getAccessToken()).rejects.toBeInstanceOf(OneDriveError),
		]);
		expect(mockRequestUrl).toHaveBeenCalledOnce();
		expect(onAuthRequired).toHaveBeenCalledTimes(prompts);
	});

	it.each([
		new Error('net::ERR_TIMED_OUT'),
		new OneDriveError('server unavailable', 'invalid_grant', 503),
		new OneDriveError('throttled', 'rate_limit', 429),
		new OneDriveError('misconfigured', 'invalid_client', 400),
	])('keeps tokens and retries without prompting after $message', async (error) => {
		const { provider, tokenStorage, deviceCodeClient, onAuthRequired } = createProvider();
		deviceCodeClient.refreshToken
			.mockRejectedValueOnce(error)
			.mockResolvedValueOnce(refreshedTokens);

		await expect(provider.getAccessToken()).rejects.toBe(error);
		expect(onAuthRequired).not.toHaveBeenCalled();
		expect(tokenStorage.setTokens).not.toHaveBeenCalled();
		expect(tokenStorage.getAccessToken()).toBe('old-access-token');

		await expect(provider.getAccessToken()).resolves.toBe('fresh-access-token');
		expect(deviceCodeClient.refreshToken).toHaveBeenNthCalledWith(2, 'old-refresh-token');
	});

	it.each(['invalid_grant', 'interaction_required', 'expired_token', 'token_expired'])(
		'requests sign-in once for concurrent callers after %s',
		async (code) => {
			const { provider, tokenStorage, deviceCodeClient, onAuthRequired } = createProvider();
			deviceCodeClient.refreshToken.mockRejectedValue(
				new OneDriveError('refresh rejected', code, 400)
			);

			await Promise.all([
				expect(provider.getAccessToken()).rejects.toBeInstanceOf(AuthenticationError),
				expect(provider.getAccessToken()).rejects.toBeInstanceOf(AuthenticationError),
			]);
			expect(deviceCodeClient.refreshToken).toHaveBeenCalledOnce();
			expect(onAuthRequired).toHaveBeenCalledOnce();
			expect(tokenStorage.setTokens).not.toHaveBeenCalled();
		}
	);

	it('discards refreshed credentials when the authentication scope changes during the request', async () => {
		let isCurrent = true;
		const { provider, tokenStorage, deviceCodeClient } = createProvider(() => isCurrent);
		deviceCodeClient.refreshToken.mockResolvedValue(refreshedTokens);

		const refresh = provider.getAccessToken();
		isCurrent = false;

		await expect(refresh).rejects.toBeInstanceOf(AuthenticationError);
		expect(deviceCodeClient.refreshToken).toHaveBeenCalledWith('old-refresh-token');
		expect(tokenStorage.setTokens).not.toHaveBeenCalled();
	});
});
