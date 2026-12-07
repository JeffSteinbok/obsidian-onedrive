import { describe, expect, it, vi } from 'vitest';
import { OneDriveAuthProvider } from '../../../src/auth/authProvider';
import type { DeviceCodeFlowClient } from '../../../src/auth/deviceCodeFlow';
import type { TokenStorage } from '../../../src/auth/tokenStorage';

describe('OneDriveAuthProvider', () => {
	it('discards refreshed credentials when the authentication scope changes during the request', async () => {
		const tokenStorage = {
			hasTokens: () => true,
			isAccessTokenExpired: () => true,
			getRefreshToken: () => 'old-refresh-token',
			setTokens: vi.fn(),
		};
		const deviceCodeClient = {
			refreshToken: vi.fn().mockResolvedValue({
				access_token: 'old-scope-access-token',
				refresh_token: 'old-scope-refresh-token',
				expires_in: 3600,
			}),
		};
		let isCurrent = true;
		const provider = new OneDriveAuthProvider(
			tokenStorage as unknown as TokenStorage,
			deviceCodeClient as unknown as DeviceCodeFlowClient,
			undefined,
			() => isCurrent
		);

		const refresh = provider.getAccessToken();
		isCurrent = false;

		await expect(refresh).rejects.toThrow();
		expect(deviceCodeClient.refreshToken).toHaveBeenCalledWith('old-refresh-token');
		expect(tokenStorage.setTokens).not.toHaveBeenCalled();
	});
});
