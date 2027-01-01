import { requestUrl } from 'obsidian';
import type { OAuthEndpointSet } from '../constants';
import { AuthenticationError, type TokenResponse } from '../types';
import { mapEntraAuthError } from './entraErrors';
import { parseHttpError } from '../utils/errors';
import { timerApi } from '../utils/timerApi';

export const PKCE_REDIRECT_URI = 'obsidian://onedrive-sync-auth';

interface PendingAuthentication {
	state: string;
	verifier: string;
	processing: boolean;
	timeout: number;
	resolve: (tokens: TokenResponse) => void;
	reject: (error: Error) => void;
}

function base64Url(bytes: Uint8Array): string {
	return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/, '');
}

function randomValue(): string {
	return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export class PkceAuthClient {
	private pending?: PendingAuthentication;
	private generation = 0;

	constructor(
		private endpoints: OAuthEndpointSet,
		private scopes: string[],
		private clientId: string
	) {}

	async authenticate(openAuthorization: (url: string) => void): Promise<TokenResponse> {
		this.cancel();
		const generation = this.generation;
		if (typeof crypto === 'undefined' || !crypto.subtle) {
			throw new AuthenticationError('Secure browser cryptography is unavailable on this device.');
		}
		const verifier = randomValue();
		const state = randomValue();
		const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
		if (generation !== this.generation) {
			throw new AuthenticationError('Authentication cancelled.');
		}
		const query = new URLSearchParams({
			client_id: this.clientId,
			response_type: 'code',
			redirect_uri: PKCE_REDIRECT_URI,
			response_mode: 'query',
			scope: this.scopes.join(' '),
			state,
			code_challenge: base64Url(new Uint8Array(digest)),
			code_challenge_method: 'S256',
		});
		return new Promise((resolve, reject) => {
			const timeout = timerApi.setTimeout(
				() => this.cancel('Authentication timed out. Please try again.'),
				10 * 60 * 1000
			);
			this.pending = { state, verifier, processing: false, timeout, resolve, reject };
			try {
				openAuthorization(`${this.endpoints.AUTHORIZE}?${query}`);
			} catch (error) {
				this.cancel(error instanceof Error ? error.message : 'Could not open authentication.');
			}
		});
	}

	cancel(message = 'Authentication cancelled.'): void {
		this.generation++;
		const pending = this.pending;
		if (!pending) return;
		this.pending = undefined;
		timerApi.clearTimeout(pending.timeout);
		pending.reject(new AuthenticationError(message));
	}

	async handleCallback(params: Record<string, string>): Promise<void> {
		const pending = this.pending;
		if (!pending || pending.processing || params.state !== pending.state) return;
		pending.processing = true;
		try {
			if (params.error) {
				throw new AuthenticationError(
					mapEntraAuthError(params.error, params.error_description) ||
						`Authentication failed: ${params.error}`,
					params.error
				);
			}
			if (!params.code) throw new AuthenticationError('Authentication response is missing a code.');
			const response = await requestUrl({
				url: this.endpoints.TOKEN,
				method: 'POST',
				headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
				body: new URLSearchParams({
					client_id: this.clientId,
					grant_type: 'authorization_code',
					code: params.code,
					redirect_uri: PKCE_REDIRECT_URI,
					code_verifier: pending.verifier,
				}).toString(),
				throw: false,
			});
			if (response.status !== 200) {
				throw parseHttpError(response.status, response.text, response.headers);
			}
			if (this.pending !== pending) return;
			this.pending = undefined;
			timerApi.clearTimeout(pending.timeout);
			pending.resolve(response.json as TokenResponse);
		} catch (error) {
			if (this.pending !== pending) return;
			this.pending = undefined;
			timerApi.clearTimeout(pending.timeout);
			pending.reject(
				error instanceof Error ? error : new AuthenticationError('Authentication failed.')
			);
		}
	}
}
