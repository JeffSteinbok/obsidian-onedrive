import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getLanguage } from 'obsidian';
import { mockRequestUrl } from '../../setup';
import { DeviceCodeFlowClient } from '../../../src/auth/deviceCodeFlow';
import { resolveOAuthEndpoints } from '../../../src/constants';
import { AuthenticationError } from '../../../src/types';

vi.mock('obsidian', async (importOriginal) => ({
	...(await importOriginal<typeof import('obsidian')>()),
	getLanguage: vi.fn(),
}));

const jsonResponse = (status: number, json: unknown) => ({
	status,
	json,
	text: JSON.stringify(json),
});

describe('DeviceCodeFlowClient', () => {
	beforeEach(() => {
		mockRequestUrl.mockReset();
		vi.mocked(getLanguage).mockReturnValue('en');
	});

	it('requests a device code from the injected endpoint using the injected scopes and client ID', async () => {
		const endpoints = resolveOAuthEndpoints('tenant', 'my-tenant-id');
		const scopes = ['User.Read', 'Files.ReadWrite', 'offline_access'];
		mockRequestUrl.mockResolvedValue(
			jsonResponse(200, {
				device_code: 'dc',
				user_code: 'ABCD-EFGH',
				verification_uri: 'https://microsoft.com/devicelogin',
				expires_in: 900,
				interval: 5,
			})
		);

		const client = new DeviceCodeFlowClient(endpoints, scopes, 'custom-client-id');
		await client.requestDeviceCode();

		expect(mockRequestUrl).toHaveBeenCalledWith(
			expect.objectContaining({
				url: 'https://login.microsoftonline.com/my-tenant-id/oauth2/v2.0/devicecode',
				body: expect.stringContaining('client_id=custom-client-id'),
			})
		);
		const call = mockRequestUrl.mock.calls[0][0] as { body: string };
		expect(call.body).toContain('scope=User.Read+Files.ReadWrite+offline_access');
	});

	it('polls the injected token endpoint and returns tokens on success', async () => {
		const endpoints = resolveOAuthEndpoints('work-school', undefined);
		mockRequestUrl.mockResolvedValue(
			jsonResponse(200, {
				access_token: 'at',
				refresh_token: 'rt',
				expires_in: 3600,
				token_type: 'Bearer',
				scope: 'x',
			})
		);

		const client = new DeviceCodeFlowClient(endpoints, ['User.Read'], 'client-id');
		const result = await client.pollForToken('device-code', 1, 60);

		expect(result.access_token).toBe('at');
		expect(mockRequestUrl).toHaveBeenCalledWith(
			expect.objectContaining({
				url: 'https://login.microsoftonline.com/organizations/oauth2/v2.0/token',
			})
		);
	});

	it('maps a Conditional Access rejection to a plain-language message and stops polling', async () => {
		const endpoints = resolveOAuthEndpoints('tenant', 'tenant-id');
		mockRequestUrl.mockResolvedValue(
			jsonResponse(400, {
				error: 'invalid_grant',
				error_description: 'AADSTS53003: Access has been blocked by Conditional Access policies.',
			})
		);

		const client = new DeviceCodeFlowClient(endpoints, ['User.Read'], 'client-id');

		await expect(client.pollForToken('device-code', 1, 60)).rejects.toMatchObject({
			message: expect.stringMatching(/organization/i),
		});
		expect(mockRequestUrl).toHaveBeenCalledTimes(1);
	});

	it('maps an unapproved application rejection to an administrator-approval message', async () => {
		const endpoints = resolveOAuthEndpoints('tenant', 'tenant-id');
		mockRequestUrl.mockResolvedValue(
			jsonResponse(400, {
				error: 'unauthorized_client',
				error_description: 'AADSTS700016: Application not found in directory.',
			})
		);

		const client = new DeviceCodeFlowClient(endpoints, ['User.Read'], 'client-id');

		await expect(client.pollForToken('device-code', 1, 60)).rejects.toMatchObject({
			message: expect.stringMatching(/administrator/i),
		});
	});

	it('maps an account-type mismatch rejection to a message naming the mismatch', async () => {
		const endpoints = resolveOAuthEndpoints('tenant', 'tenant-id');
		mockRequestUrl.mockResolvedValue(
			jsonResponse(400, {
				error: 'invalid_grant',
				error_description:
					'AADSTS50020: User account from identity provider does not exist in tenant.',
			})
		);

		const client = new DeviceCodeFlowClient(endpoints, ['User.Read'], 'client-id');

		await expect(client.pollForToken('device-code', 1, 60)).rejects.toMatchObject({
			message: expect.stringMatching(/does not match/i),
		});
	});

	it('still handles authorization_pending without treating it as a fatal error', async () => {
		const endpoints = resolveOAuthEndpoints('personal', undefined);
		mockRequestUrl
			.mockResolvedValueOnce(jsonResponse(400, { error: 'authorization_pending' }))
			.mockResolvedValueOnce(
				jsonResponse(200, {
					access_token: 'at',
					refresh_token: 'rt',
					expires_in: 3600,
					token_type: 'Bearer',
					scope: 'x',
				})
			);

		const client = new DeviceCodeFlowClient(endpoints, ['User.Read'], 'client-id');
		const onPending = vi.fn();
		const result = await client.pollForToken('device-code', 0, 60, onPending);

		expect(result.access_token).toBe('at');
		expect(onPending).toHaveBeenCalled();
	});

	it('cancels authentication while the device code request is outstanding', async () => {
		let respond!: (response: ReturnType<typeof jsonResponse>) => void;
		mockRequestUrl.mockReturnValueOnce(
			new Promise((resolve) => {
				respond = resolve;
			})
		);
		const client = new DeviceCodeFlowClient();
		const onDeviceCode = vi.fn();
		const auth = client.authenticate(onDeviceCode);
		client.cancelPolling();
		respond(jsonResponse(200, { device_code: 'dc', expires_in: 900, interval: 5 }));

		await expect(auth).rejects.toThrow('Authentication cancelled');
		expect(onDeviceCode).not.toHaveBeenCalled();
		expect(mockRequestUrl).toHaveBeenCalledTimes(1);
	});

	it('clears the polling timer immediately on cancellation', async () => {
		const setTimeout = vi.spyOn(window, 'setTimeout');
		const clearTimeout = vi.spyOn(window, 'clearTimeout');
		try {
			mockRequestUrl.mockResolvedValue(jsonResponse(400, { error: 'authorization_pending' }));
			const client = new DeviceCodeFlowClient();
			const poll = client.pollForToken('dc', 60, 900);
			await Promise.resolve();
			expect(setTimeout).toHaveBeenCalledWith(expect.any(Function), 60_000);

			client.cancelPolling();

			await expect(poll).rejects.toThrow('Authentication cancelled');
			expect(clearTimeout).toHaveBeenCalledWith(setTimeout.mock.results[0].value);
			expect(mockRequestUrl).toHaveBeenCalledTimes(1);
		} finally {
			setTimeout.mockRestore();
			clearTimeout.mockRestore();
		}
	});

	it('discards a successful response from a cancelled token request', async () => {
		let respond!: (response: ReturnType<typeof jsonResponse>) => void;
		mockRequestUrl.mockReturnValueOnce(
			new Promise((resolve) => {
				respond = resolve;
			})
		);
		const client = new DeviceCodeFlowClient();
		const poll = client.pollForToken('dc', 5, 900);
		client.cancelPolling();
		respond(jsonResponse(200, { access_token: 'at', refresh_token: 'rt', expires_in: 3600 }));

		await expect(poll).rejects.toThrow('Authentication cancelled');
		expect(mockRequestUrl).toHaveBeenCalledTimes(1);
	});

	it('refreshes a token using the injected token endpoint', async () => {
		const endpoints = resolveOAuthEndpoints('personal', undefined);
		mockRequestUrl.mockResolvedValue(
			jsonResponse(200, {
				access_token: 'new-at',
				expires_in: 3600,
				token_type: 'Bearer',
				scope: 'x',
			})
		);

		const client = new DeviceCodeFlowClient(endpoints, ['User.Read'], 'client-id');
		const result = await client.refreshToken('old-rt');

		expect(result.access_token).toBe('new-at');
		expect(mockRequestUrl).toHaveBeenCalledWith(
			expect.objectContaining({
				url: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token',
			})
		);
	});

	it('honors slow_down before polling again', async () => {
		const tokens = { access_token: 'at', expires_in: 3600 };
		mockRequestUrl
			.mockResolvedValueOnce(jsonResponse(400, { error: 'slow_down' }))
			.mockResolvedValueOnce(jsonResponse(200, tokens));
		const schedule = vi.spyOn(window, 'setTimeout').mockReturnValue(42);
		try {
			const poll = new DeviceCodeFlowClient().pollForToken('dc', 2, 60);
			await Promise.resolve();

			expect(mockRequestUrl).toHaveBeenCalledOnce();
			expect(schedule).toHaveBeenCalledExactlyOnceWith(expect.any(Function), 7000);
			const [nextPoll] = schedule.mock.calls[0];
			if (typeof nextPoll !== 'function') throw new Error('Expected a scheduled poll');
			nextPoll();
			await expect(poll).resolves.toEqual(tokens);
			expect(mockRequestUrl).toHaveBeenCalledTimes(2);
		} finally {
			schedule.mockRestore();
		}
	});

	it('stops polling after five consecutive network failures', async () => {
		mockRequestUrl.mockRejectedValue(new Error('offline'));
		const onPending = vi.fn();

		await expect(new DeviceCodeFlowClient().pollForToken('dc', 0, 60, onPending)).rejects.toThrow(
			'Repeated network errors'
		);
		expect(mockRequestUrl).toHaveBeenCalledTimes(5);
		expect(onPending).toHaveBeenCalledTimes(4);
	});

	it('localizes rejected authorization in the active locale', async () => {
		vi.mocked(getLanguage).mockReturnValue('fr');
		mockRequestUrl.mockResolvedValue(jsonResponse(400, { error: 'access_denied' }));

		await expect(new DeviceCodeFlowClient().pollForToken('dc', 5, 60)).rejects.toThrow(
			'L’autorisation a été refusée'
		);
	});

	it('includes the transport detail in the localized device code request error', async () => {
		vi.mocked(getLanguage).mockReturnValue('es');
		mockRequestUrl.mockRejectedValue(new Error('connection lost'));

		await expect(new DeviceCodeFlowClient().requestDeviceCode()).rejects.toThrow(
			'No se pudo solicitar el código de dispositivo: connection lost'
		);
	});

	it('stops polling after the device code has expired', async () => {
		await expect(new DeviceCodeFlowClient().pollForToken('dc', 5, 0)).rejects.toThrow(
			'Device code expired'
		);
		expect(mockRequestUrl).not.toHaveBeenCalled();
	});

	it('preserves OAuth error metadata from a rejected refresh', async () => {
		mockRequestUrl.mockResolvedValue(
			jsonResponse(400, {
				error: 'invalid_grant',
				error_description: 'Refresh token revoked',
			})
		);

		await expect(new DeviceCodeFlowClient().refreshToken('old-rt')).rejects.toMatchObject({
			code: 'invalid_grant',
			statusCode: 400,
			message: 'Refresh token revoked',
		});
	});

	it('reports a transport failure during refresh', async () => {
		mockRequestUrl.mockRejectedValue(new Error('connection lost'));

		await expect(new DeviceCodeFlowClient().refreshToken('old-rt')).rejects.toMatchObject({
			name: 'AuthenticationError',
			message: 'Failed to refresh token: connection lost',
		});
	});

	it('maps an Entra rejection from the device code request itself', async () => {
		const endpoints = resolveOAuthEndpoints('tenant', 'tenant-id');
		mockRequestUrl.mockResolvedValue(
			jsonResponse(400, {
				error: 'unauthorized_client',
				error_description: 'AADSTS700016: Application not found in directory.',
			})
		);

		const client = new DeviceCodeFlowClient(endpoints, ['User.Read'], 'client-id');

		await expect(client.requestDeviceCode()).rejects.toMatchObject({
			message: expect.stringMatching(/administrator/i),
		});
		// The mapped message must not be buried behind the generic prefix
		await expect(client.requestDeviceCode()).rejects.toMatchObject({
			message: expect.not.stringContaining('Failed to request device code'),
		});
		expect(mockRequestUrl).toHaveBeenCalledWith(expect.objectContaining({ throw: false }));
	});

	it('does not misclassify a longer AADSTS code that shares a prefix', async () => {
		const endpoints = resolveOAuthEndpoints('tenant', 'tenant-id');
		mockRequestUrl.mockResolvedValue(
			jsonResponse(400, {
				error: 'invalid_grant',
				error_description: 'AADSTS530032: Something unrelated to Conditional Access device policy.',
			})
		);

		const client = new DeviceCodeFlowClient(endpoints, ['User.Read'], 'client-id');

		await expect(client.pollForToken('device-code', 1, 60)).rejects.toMatchObject({
			message: expect.stringContaining('AADSTS530032'),
		});
	});

	it('throws AuthenticationError instances from pollForToken rejections', async () => {
		const endpoints = resolveOAuthEndpoints('personal', undefined);
		mockRequestUrl.mockResolvedValue(jsonResponse(400, { error: 'access_denied' }));

		const client = new DeviceCodeFlowClient(endpoints, ['User.Read'], 'client-id');
		await expect(client.pollForToken('device-code', 1, 60)).rejects.toBeInstanceOf(
			AuthenticationError
		);
	});
});
