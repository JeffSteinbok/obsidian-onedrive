import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockRequestUrl } from '../../setup';
import { PkceAuthClient, PKCE_REDIRECT_URI } from '../../../src/auth/pkceFlow';
import { resolveOAuthEndpoints } from '../../../src/constants';

const tokens = {
	access_token: 'access',
	refresh_token: 'refresh',
	expires_in: 3600,
	token_type: 'Bearer',
	scope: 'User.Read',
};

async function start(client: PkceAuthClient) {
	let receiveUrl!: (url: string) => void;
	const urlReady = new Promise<string>((resolve) => {
		receiveUrl = resolve;
	});
	const result = client.authenticate(receiveUrl);
	return { result, url: new URL(await urlReady) };
}

describe('PkceAuthClient', () => {
	beforeEach(() => mockRequestUrl.mockReset());

	it('validates state and exchanges a code with the verifier for its S256 challenge', async () => {
		const client = new PkceAuthClient(
			resolveOAuthEndpoints('work-school', undefined),
			['User.Read', 'Files.ReadWrite.AppFolder', 'offline_access'],
			'client-id'
		);
		const { result, url } = await start(client);
		expect(url.origin + url.pathname).toBe(
			'https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize'
		);
		expect(url.searchParams.get('redirect_uri')).toBe(PKCE_REDIRECT_URI);
		expect(url.searchParams.get('code_challenge_method')).toBe('S256');
		await client.handleCallback({ state: 'wrong', code: 'code' });
		expect(mockRequestUrl).not.toHaveBeenCalled();

		mockRequestUrl.mockResolvedValue({ status: 200, json: tokens });
		await client.handleCallback({ state: url.searchParams.get('state')!, code: 'code' });
		await expect(result).resolves.toEqual(tokens);
		const request = mockRequestUrl.mock.calls[0][0] as { body: string; url: string };
		const body = new URLSearchParams(request.body);
		expect(request.url).toBe('https://login.microsoftonline.com/organizations/oauth2/v2.0/token');
		expect(body.get('redirect_uri')).toBe(PKCE_REDIRECT_URI);
		expect(body.get('code')).toBe('code');
		const digest = await crypto.subtle.digest(
			'SHA-256',
			new TextEncoder().encode(body.get('code_verifier')!)
		);
		const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
			.replace(/\+/g, '-')
			.replace(/\//g, '_')
			.replace(/=+$/, '');
		expect(url.searchParams.get('code_challenge')).toBe(challenge);
		await client.handleCallback({ state: url.searchParams.get('state')!, code: 'code' });
		expect(mockRequestUrl).toHaveBeenCalledTimes(1);
	});

	it('surfaces a rejected login without exchanging a code', async () => {
		const client = new PkceAuthClient(
			resolveOAuthEndpoints('personal', undefined),
			[],
			'client-id'
		);
		const { result, url } = await start(client);
		const rejection = expect(result).rejects.toThrow();
		await client.handleCallback({ state: url.searchParams.get('state')!, error: 'access_denied' });
		await rejection;
		expect(mockRequestUrl).not.toHaveBeenCalled();
	});

	it('discards a token response that arrives after cancellation', async () => {
		const client = new PkceAuthClient(
			resolveOAuthEndpoints('personal', undefined),
			[],
			'client-id'
		);
		const { result, url } = await start(client);
		let resolveRequest!: (response: unknown) => void;
		mockRequestUrl.mockReturnValue(new Promise((resolve) => (resolveRequest = resolve)));
		const callback = client.handleCallback({ state: url.searchParams.get('state')!, code: 'code' });
		const rejection = expect(result).rejects.toThrow(/cancelled/i);
		client.cancel();
		resolveRequest({ status: 200, json: tokens });
		await callback;
		await rejection;
	});

	it('expires an unfinished browser sign-in', async () => {
		let expire!: () => void;
		const timer = vi.spyOn(window, 'setTimeout').mockImplementation((handler) => {
			expire = handler as () => void;
			return 123;
		});
		const clear = vi.spyOn(window, 'clearTimeout').mockImplementation(() => {});
		try {
			const client = new PkceAuthClient(
				resolveOAuthEndpoints('personal', undefined),
				[],
				'client-id'
			);
			const { result } = await start(client);
			const rejection = expect(result).rejects.toThrow(/timed out/i);
			expire();
			await rejection;
		} finally {
			timer.mockRestore();
			clear.mockRestore();
		}
	});
});
