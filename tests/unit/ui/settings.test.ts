vi.mock('obsidian', async (importOriginal) => {
	const { SettingStub, SettingGroupStub } = await import('./settingsView');
	return {
		...(await importOriginal<typeof import('obsidian')>()),
		requireApiVersion: vi.fn(() => true),
		Setting: SettingStub,
		SettingGroup: SettingGroupStub,
		Notice: vi.fn(),
		apiVersion: '1.16.0',
		Platform: { isIosApp: true, isMacOS: true },
	};
});

import { Notice, requireApiVersion, type Setting } from 'obsidian';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { createFragment, ElementStub, SettingStub } from './settingsView';
import { OneDriveSettingTab } from '../../../src/ui/settings';
import {
	DEFAULT_EXPERIMENTAL_SETTINGS,
	DEFAULT_SETTINGS,
	OneDriveAccessMode,
	type ExperimentalSettings,
	type PluginSettings,
} from '../../../src/types';
import { t } from '../../../src/i18n';

type Definition = {
	type?: string;
	heading?: string;
	aliases?: string[];
	desc?: string | ElementStub;
	name?: string;
	visible?: () => boolean;
	control?: { key: string; disabled?: () => boolean };
	render?: (setting: Setting) => void;
	items?: Definition[];
};

const createTab = (settings: Partial<PluginSettings>, connected: boolean) => {
	const plugin = {
		manifest: { name: 'Preview plugin', version: '3.2.1-beta.4' },
		getExperimentalSetting(key: keyof ExperimentalSettings) {
			return this.settings.experimental?.[key] ?? DEFAULT_EXPERIMENTAL_SETTINGS[key];
		},
		getSyncStatusInfo: vi.fn(() => ({
			status: 'syncing',
			progressMessage: 'Uploading /private/notes.md to https://example.org?token=secret',
			lastSyncTime: 1234,
			conflictCount: 42,
		})),
		settings: { ...DEFAULT_SETTINGS, ...settings },
		isConnected: () => connected,
		saveSettings: vi.fn().mockResolvedValue(undefined),
		loadConnectedUser: vi.fn().mockResolvedValue(false),
	};
	const app = { vault: { configDir: '.obsidian' } };
	const tab = new OneDriveSettingTab(app as any, plugin as any);
	// The Obsidian mock's PluginSettingTab does not keep the app reference.
	(tab as any).app = app;
	return tab;
};

const findGroup = (definitions: Definition[], heading: string) => {
	const group = definitions.find((d) => d.type === 'group' && d.heading === heading);
	if (!group) throw new Error(`No settings group "${heading}"`);
	return group;
};

const isVisible = (definition: Definition) => definition.visible?.() ?? true;

beforeEach(() => {
	vi.stubGlobal('createFragment', createFragment);
	vi.mocked(requireApiVersion).mockReturnValue(true);
});

afterEach(() => vi.unstubAllGlobals());

describe.each(['declarative', 'fallback'])('%s settings cards', (route) => {
	const repo = 'https://github.com/JeffSteinbok/obsidian-onedrive';
	const render = (settings: Partial<PluginSettings> = {}) => {
		vi.mocked(requireApiVersion).mockReturnValue(route === 'declarative');
		const tab = createTab(settings, false);
		const root = new ElementStub();
		const refresh = vi.fn();
		Object.assign(tab, { containerEl: root, refreshDomState: refresh });
		const definitions = tab.getSettingDefinitions() as Definition[];
		if (route === 'fallback') {
			expect(definitions).toEqual([]);
			tab.display();
		} else {
			expect(definitions.length).toBeGreaterThan(0);
			for (const definition of definitions.filter(isVisible)) {
				const parent = root.createEl('group');
				for (const item of (definition.items ?? [definition]).filter(isVisible)) {
					const row = new SettingStub(parent);
					if (item.name) row.setName(item.name);
					if (item.desc) row.setDesc(item.desc);
					item.render?.(row as unknown as Setting);
				}
			}
		}
		const about = root.children[0];
		const support = root.children[root.children.length - 1];
		const copy = support.all('button')[0].click!;
		return { tab, root, definitions, refresh, about, support, copy };
	};

	it('puts the manifest first and the standalone Support actions after Experimental', () => {
		const { root, about, support } = render();
		expect(about.all('name').map((el) => el.text)).toEqual(['Preview plugin']);
		expect(about.all('desc')[0].text).toBe('Version 3.2.1-beta.4');
		expect(about.all('desc')[0].children.map((el) => el.text)).toEqual([
			'View on GitHub',
			'Unofficial plugin. Not affiliated with Microsoft or Obsidian.',
			'Made with ♥ by Jeff Steinbok',
		]);
		expect(about.all('a')[0].options.href).toBe(repo);
		expect(about.all('a')[0].all('path')).toHaveLength(1);
		expect(root.children[root.children.length - 2].all('summary')).toHaveLength(1);
		expect(support.all('name').map((el) => el.text)).toEqual(['Support']);
		expect(support.all('desc')[0].text).toBe('Find help, report a problem, or copy diagnostics.');
		expect(support.all('controls')[0].children.map((el) => [el.text, el.options.href])).toEqual([
			['Open docs', `${repo}/blob/main/docs/TROUBLESHOOTING.md`],
			['Report a bug', `${repo}/issues/new?template=bug_report.yml`],
			['Copy diagnostics', undefined],
		]);
		for (const link of root.all('a')) {
			expect(link.options.attr).toMatchObject({ target: '_blank', rel: 'noopener noreferrer' });
		}
	});

	it('keeps the heading directly inside a native summary and toggles the controls', () => {
		const { root, definitions, refresh } = render();
		const details = root.all('details')[0];
		const summary = details.children[0];
		expect(summary.tag).toBe('summary');
		expect(summary.text).toBe('Experimental');
		expect(summary.children).toEqual([]);
		expect(details.open).toBe(false);
		const experimental = definitions[definitions.length - 2]?.items;
		const controls = experimental?.slice(1);
		const experimentalNames = [
			t('settings.experimental.maxConcurrentOperations.name'),
			t('settings.experimental.pullOnlyMode.name'),
		];
		if (route === 'declarative') {
			expect(experimental?.[0].aliases).toEqual(experimentalNames);
			expect(controls?.map((item) => item.name)).toEqual(experimentalNames);
			expect(controls?.filter(isVisible)).toHaveLength(0);
		} else {
			expect(
				details
					.all('name')
					.map((el) => el.text)
					.filter(Boolean)
			).toEqual(experimentalNames);
		}
		for (const open of [true, false]) {
			details.open = open;
			details.dispatchEvent(new Event('toggle'));
			if (route === 'declarative') {
				expect(refresh).toHaveBeenCalled();
				expect(controls?.filter(isVisible)).toHaveLength(open ? 2 : 0);
			}
		}
	});

	it.each(['skipFolderChecks', 'useAtomicMoves'] as const)(
		'shows %s in Advanced, defaults on and preserves false under the existing key',
		async (key) => {
			const name = t(`settings.experimental.${key}.name`);
			const control = (settings: Partial<PluginSettings>) => {
				const { tab, definitions, root } = render(settings);
				if (route === 'declarative') {
					const advanced = findGroup(definitions, t('settings.advanced.heading'));
					const item = advanced.items!.find((row) => row.name === name)!;
					const controlKey = item.control!.key;
					expect(controlKey).toBe(`experimental.${key}`);
					expect(isVisible(item)).toBe(true);
					return {
						tab,
						value: tab.getControlValue(controlKey),
						change: (value: boolean) => tab.setControlValue(controlKey, value),
					};
				}
				const advancedIndex = root.children.findIndex(
					(row) => row.all('name')[0]?.text === t('settings.advanced.heading')
				);
				expect(advancedIndex).toBeGreaterThan(0);
				const rows = root.children.slice(advancedIndex + 1, -2);
				const row = rows.find((row) => row.all('name')[0]?.text === name)!;
				const toggle = row.all('toggle')[0];
				return { tab, value: toggle.value, change: toggle.change! };
			};
			expect(control({}).value).toBe(true);
			const experimental = {
				...DEFAULT_EXPERIMENTAL_SETTINGS,
				[key]: false,
				maxConcurrentOperations: 7,
				pullOnlyMode: true,
			};
			const { tab, value, change } = control({ experimental });
			expect(value).toBe(false);
			expect(tab.plugin.saveSettings).not.toHaveBeenCalled();
			await change(true);
			expect(tab.plugin.settings.experimental).toEqual({ ...experimental, [key]: true });
			await change(false);
			expect(tab.plugin.settings.experimental).toEqual(experimental);
			expect(tab.plugin.saveSettings).toHaveBeenCalledTimes(2);
		}
	);

	it.each([
		['personal', false, 1],
		['personal', true, 2],
		['work-school', false, 1],
	] as const)(
		'links the %s client ID help directly to the guide (override %s)',
		(accountType, useCustomClientId, count) => {
			const { root } = render({ accountType, useCustomClientId });
			const links = root
				.all('desc')
				.flatMap((desc) => desc.all('a'))
				.filter((a) => a.text === t('settings.advanced.customClientId.helpLink'));
			expect(links.map((link) => link.options.href)).toEqual(
				Array(count).fill(`${repo}/blob/main/docs/ADVANCED.md#custom-client-id`)
			);
		}
	);

	it('copies only four allowlisted values on demand and confirms success', async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		vi.stubGlobal('navigator', { clipboard: { writeText } });
		const { copy, tab } = render({
			remotePath: '/vault/path',
			customClientId: 'private-id',
			connectedUser: {
				displayName: 'Private User',
				id: 'secret-id',
				userPrincipalName: 'private@example.org',
			},
		});
		expect(writeText).not.toHaveBeenCalled();
		await copy();
		expect(writeText).toHaveBeenCalledExactlyOnceWith(
			'Plugin version: 3.2.1-beta.4\nObsidian version: 1.16.0\nPlatform: iOS\nSync state: syncing'
		);
		expect(Notice).toHaveBeenCalledExactlyOnceWith(t('settings.support.copied'));
		expect(tab.plugin.saveSettings).not.toHaveBeenCalled();
	});

	it('rejects unexpected text even in version or status fields', async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		vi.stubGlobal('navigator', { clipboard: { writeText } });
		const { copy, tab } = render();
		tab.plugin.manifest.version = '1.2.3\nsecret';
		Object.assign(tab.plugin, { getSyncStatusInfo: () => ({ status: '/private/path' }) });
		await copy();
		expect(writeText).toHaveBeenCalledExactlyOnceWith(
			'Plugin version: unknown\nObsidian version: 1.16.0\nPlatform: iOS\nSync state: unknown'
		);
	});

	it.each([undefined, { writeText: vi.fn().mockRejectedValue(new Error('private')) }])(
		'reports clipboard failure without exposing the error or claiming success (%#)',
		async (clipboard) => {
			vi.stubGlobal('navigator', { clipboard });
			await render().copy();
			expect(Notice).toHaveBeenCalledExactlyOnceWith(t('settings.support.copyFailed'));
		}
	);
});

describe('OneDriveSettingTab access mode', () => {
	it.each(['work-school', 'tenant'] as const)(
		'offers App Folder mode for %s accounts',
		(accountType) => {
			const tab = createTab({ accountType, accessMode: OneDriveAccessMode.APP_FOLDER }, false);
			const group = findGroup(
				tab.getSettingDefinitions() as Definition[],
				t('settings.auth.heading')
			);
			const accessMode = group.items?.find(
				(item) => item.name === t('settings.auth.accessMode.name')
			);
			const dropdown = {
				addOption: vi.fn().mockReturnThis(),
				setValue: vi.fn().mockReturnThis(),
				onChange: vi.fn().mockReturnThis(),
			};
			const setting = {
				setName: vi.fn().mockReturnThis(),
				setDesc: vi.fn().mockReturnThis(),
				addDropdown(render: (control: typeof dropdown) => void) {
					render(dropdown);
					return this;
				},
			};
			accessMode?.render?.(setting as unknown as Setting);

			expect(dropdown.addOption).toHaveBeenCalledWith(
				OneDriveAccessMode.APP_FOLDER,
				t('settings.auth.accessMode.appFolder')
			);
			expect(dropdown.setValue).toHaveBeenCalledWith(OneDriveAccessMode.APP_FOLDER);
		}
	);
});

describe('OneDriveSettingTab account type', () => {
	it.each(['work-school', 'tenant'] as const)(
		'displays %s as Work or school without changing saved identity',
		(accountType) => {
			const tab = createTab({ accountType, tenantId: 'example.onmicrosoft.com' }, true);
			const group = findGroup(
				tab.getSettingDefinitions() as Definition[],
				t('settings.auth.heading')
			);
			const account = group.items?.find(
				(item) => item.name === t('settings.auth.accountType.name')
			);
			const dropdown = {
				addOption: vi.fn().mockReturnThis(),
				setValue: vi.fn().mockReturnThis(),
				onChange: vi.fn().mockReturnThis(),
			};
			const setting = {
				setName: vi.fn().mockReturnThis(),
				setDesc: vi.fn().mockReturnThis(),
				addDropdown(render: (control: typeof dropdown) => void) {
					render(dropdown);
					return this;
				},
			};
			account?.render?.(setting as unknown as Setting);

			expect(dropdown.addOption).toHaveBeenCalledTimes(2);
			expect(dropdown.setValue).toHaveBeenCalledWith('work-school');
			expect(tab.plugin.settings.accountType).toBe(accountType);
		}
	);

	it('shows optional tenant configuration for custom and existing tenant registrations', () => {
		const tab = createTab({ accountType: 'work-school' }, false);
		const group = findGroup(
			tab.getSettingDefinitions() as Definition[],
			t('settings.auth.heading')
		);
		const client = group.items?.find(
			(item) => item.name === t('settings.advanced.customClientId.name')
		);
		const tenant = group.items?.find(
			(item) => item.name === t('settings.auth.accountType.tenantIdName')
		);
		expect(client && isVisible(client)).toBe(true);
		expect(tenant && isVisible(tenant)).toBe(false);
		tab.plugin.settings.customClientId = 'custom-client';
		expect(tenant && isVisible(tenant)).toBe(true);
		tab.plugin.settings.customClientId = undefined;
		tab.plugin.settings.accountType = 'tenant';
		expect(tenant && isVisible(tenant)).toBe(true);
	});

	it('updates the work authority when an optional tenant ID is added or cleared', async () => {
		const tab = createTab({ accountType: 'work-school', customClientId: 'custom-client' }, false);
		const group = findGroup(
			tab.getSettingDefinitions() as Definition[],
			t('settings.auth.heading')
		);
		const tenant = group.items?.find(
			(item) => item.name === t('settings.auth.accountType.tenantIdName')
		);
		const text = {
			setPlaceholder: vi.fn().mockReturnThis(),
			setValue: vi.fn().mockReturnThis(),
			onChange: vi.fn<(callback: (value: string) => Promise<void>) => void>(),
			inputEl: { addEventListener: vi.fn() },
		};
		const setting = {
			setName: vi.fn().mockReturnThis(),
			setDesc: vi.fn().mockReturnThis(),
			addText(render: (control: typeof text) => void) {
				render(text);
				return this;
			},
		};
		tenant?.render?.(setting as unknown as Setting);
		const change = text.onChange.mock.calls[0][0];
		await change(' example.onmicrosoft.com ');
		expect(tab.plugin.settings.accountType).toBe('tenant');
		expect(tab.plugin.settings.tenantId).toBe('example.onmicrosoft.com');
		await change('');
		expect(tab.plugin.settings.accountType).toBe('work-school');
		expect(tab.plugin.settings.tenantId).toBeUndefined();
	});
});

describe('OneDriveSettingTab device-code fallback', () => {
	it('keeps fallback off by default and saves the explicit choice', async () => {
		const tab = createTab({}, false);
		expect(tab.getControlValue('useDeviceCodeFallback')).toBe(false);
		await tab.setControlValue('useDeviceCodeFallback', true);
		expect(tab.getControlValue('useDeviceCodeFallback')).toBe(true);
		expect(tab.plugin.saveSettings).toHaveBeenCalledOnce();
	});
});

describe('OneDriveSettingTab connection state (#208)', () => {
	it('shows the App Folder sync folder picker when signed in but GET /me failed', () => {
		const tab = createTab(
			{ accessMode: OneDriveAccessMode.APP_FOLDER, connectedUser: undefined },
			true
		);

		const group = findGroup(
			tab.getSettingDefinitions() as Definition[],
			t('settings.syncFolder.heading')
		);
		const subfolder = group.items?.find(
			(item) => item.name === t('settings.syncFolder.vaultSubfolder')
		);

		expect(isVisible(group)).toBe(true);
		expect(subfolder && isVisible(subfolder)).toBe(true);
	});

	it('hides the App Folder sync folder picker when not signed in', () => {
		const tab = createTab(
			{ accessMode: OneDriveAccessMode.APP_FOLDER, connectedUser: undefined },
			false
		);

		const group = findGroup(
			tab.getSettingDefinitions() as Definition[],
			t('settings.syncFolder.heading')
		);

		expect(isVisible(group)).toBe(false);
	});

	it('shows "account name unavailable" when signed in without user info', () => {
		const tab = createTab({ connectedUser: undefined }, true);

		expect((tab as any).connectionStatusDesc()).toBe(
			t('settings.auth.connectionStatus.connectedAccountUnknown')
		);
	});

	it('shows the account when user info is loaded', () => {
		const tab = createTab(
			{ connectedUser: { id: '1', displayName: 'Test User', userPrincipalName: 'test@test.com' } },
			true
		);

		expect((tab as any).connectionStatusDesc()).toBe(
			t('settings.auth.connectionStatus.connectedAs', {
				displayName: 'Test User',
				userPrincipalName: 'test@test.com',
			})
		);
	});

	it('shows "not connected" for a stale cached user with no tokens', () => {
		const tab = createTab(
			{ connectedUser: { id: '1', displayName: 'Test User', userPrincipalName: 'test@test.com' } },
			false
		);

		expect((tab as any).connectionStatusDesc()).toBe(
			t('settings.auth.connectionStatus.notConnected')
		);
	});
});

describe('OneDriveSettingTab automatic sync interval', () => {
	it('updates the description and saves when the slider changes or is reset', async () => {
		const tab = createTab({ syncInterval: 15 }, true);
		const group = findGroup(
			tab.getSettingDefinitions() as Definition[],
			t('settings.sync.heading')
		);
		const interval = group.items?.find(
			(item) => item.name === t('settings.sync.automaticInterval.name')
		);
		const slider = {
			setLimits: vi.fn().mockReturnThis(),
			setValue: vi.fn().mockReturnThis(),
			onChange: vi.fn<(callback: (value: number) => Promise<void>) => void>(),
		};
		const resetButton = {
			setIcon: vi.fn().mockReturnThis(),
			setTooltip: vi.fn().mockReturnThis(),
			onClick: vi.fn<(callback: () => Promise<void>) => void>(),
		};
		const setting = {
			setName: vi.fn().mockReturnThis(),
			setDesc: vi.fn().mockReturnThis(),
			addSlider(render: (control: typeof slider) => void) {
				render(slider);
				return this;
			},
			addExtraButton(render: (control: typeof resetButton) => void) {
				render(resetButton);
				return this;
			},
		};
		interval?.render?.(setting as unknown as Setting);

		expect(slider.setValue).toHaveBeenCalledWith(15);
		expect(setting.setDesc).toHaveBeenLastCalledWith(
			expect.stringContaining(t('settings.sync.automaticInterval.currentValue', { minutes: 15 }))
		);
		const change = slider.onChange.mock.calls[0][0];
		await change(30);
		expect(tab.plugin.settings.syncInterval).toBe(30);
		expect(setting.setDesc).toHaveBeenLastCalledWith(
			expect.stringContaining(t('settings.sync.automaticInterval.currentValue', { minutes: 30 }))
		);
		await change(0);
		expect(tab.plugin.settings.syncInterval).toBe(0);
		expect(setting.setDesc).toHaveBeenLastCalledWith(
			expect.stringContaining(t('settings.sync.automaticInterval.currentDisabled'))
		);
		expect(tab.plugin.saveSettings).toHaveBeenCalledTimes(2);

		const update = vi.fn();
		Object.assign(tab, { update });
		await resetButton.onClick.mock.calls[0][0]();
		expect(tab.plugin.settings.syncInterval).toBe(DEFAULT_SETTINGS.syncInterval);
		expect(tab.plugin.saveSettings).toHaveBeenCalledTimes(3);
		expect(update).toHaveBeenCalledOnce();
	});
});

describe('OneDriveSettingTab sync controls', () => {
	it.each([
		['fileChangeSyncDelay', '10', 10],
		['startupSyncDelay', '0', 0],
	] as const)(
		'persists %s as a number and ignores an invalid value',
		async (key, selected, expected) => {
			const tab = createTab({}, true);
			await tab.setControlValue(key, selected);
			expect(tab.plugin.settings[key]).toBe(expected);
			expect(tab.getControlValue(key)).toBe(selected);

			await tab.setControlValue(key, 'invalid');
			expect(tab.plugin.settings[key]).toBe(expected);
			expect(tab.plugin.saveSettings).toHaveBeenCalledOnce();
		}
	);

	it('hides the file-change delay when file-change sync is turned off', async () => {
		const tab = createTab({ syncOnFileChange: true }, true);
		const update = vi.fn();
		Object.assign(tab, { update });
		const group = findGroup(
			tab.getSettingDefinitions() as Definition[],
			t('settings.sync.heading')
		);
		const delay = group.items?.find(
			(item) => item.name === t('settings.sync.fileChangeSyncDelay.name')
		);
		expect(delay?.visible?.()).toBe(true);

		await tab.setControlValue('syncOnFileChange', false);

		expect(tab.getControlValue('syncOnFileChange')).toBe(false);
		expect(delay?.visible?.()).toBe(false);
		expect(tab.plugin.saveSettings).toHaveBeenCalledOnce();
		expect(update).toHaveBeenCalledOnce();
	});

	it('disables plugin data sync until plugin manifest sync is enabled', () => {
		const tab = createTab({ syncPluginManifests: false }, true);
		const group = findGroup(
			tab.getSettingDefinitions() as Definition[],
			t('settings.sync.heading')
		);
		const data = group.items?.find((item) => item.name === t('settings.sync.pluginData.name'));
		expect(data?.control?.disabled?.()).toBe(true);

		tab.plugin.settings.syncPluginManifests = true;

		expect(data?.control?.disabled?.()).toBe(false);
	});
});
