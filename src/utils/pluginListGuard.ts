/**
 * Community plugins list self-heal utilities.
 */

import { logger } from './logger';
import { normalizePath } from './pathUtils';

export function getCommunityPluginsListPath(configDir: string): string {
	const normalizedConfigDir = normalizePath(configDir).replace(/\/+$/g, '');
	return `${normalizedConfigDir}/community-plugins.json`;
}

export interface CommunityPluginsAdapter {
	exists(path: string): Promise<boolean>;
	read(path: string): Promise<string>;
	write(path: string, data: string): Promise<void>;
}

export async function ensureSelfInCommunityPluginsList(
	adapter: CommunityPluginsAdapter,
	pluginId: string,
	configDir: string,
	log: Pick<typeof logger, 'warn' | 'info'> = logger
): Promise<void> {
	if (!pluginId) {
		return;
	}

	const communityPluginsListPath = getCommunityPluginsListPath(configDir);

	try {
		const list: unknown = (await adapter.exists(communityPluginsListPath))
			? JSON.parse(await adapter.read(communityPluginsListPath))
			: [];

		// Self-heal may append our ID only if every existing entry can be preserved.
		if (
			!Array.isArray(list) ||
			!list.every((item: unknown): item is string => typeof item === 'string')
		) {
			throw new TypeError('Expected community-plugins.json to contain an array of strings');
		}

		if (list.includes(pluginId)) {
			return;
		}

		list.push(pluginId);
		await adapter.write(communityPluginsListPath, JSON.stringify(list, null, 2));
		log.info(`Self-healed: added ${pluginId} back to community-plugins.json`);
	} catch (error) {
		log.warn('Failed to self-heal community-plugins.json:', error);
	}
}
