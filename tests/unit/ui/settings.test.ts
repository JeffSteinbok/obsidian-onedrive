vi.mock('obsidian', async (importOriginal) => ({
	...(await importOriginal<typeof import('obsidian')>()),
	// Exercise the declarative (Obsidian 1.13+) settings definitions.
	requireApiVersion: () => true,
}));

import type { Setting } from 'obsidian';
import { describe, it, expect, vi } from 'vitest';
import { OneDriveSettingTab } from '../../../src/ui/settings';
import { DEFAULT_SETTINGS, OneDriveAccessMode, type PluginSettings } from '../../../src/types';
import { t } from '../../../src/i18n';

type Definition = {
	type?: string;
	heading?: string;
	name?: string;
	visible?: () => boolean;
	control?: { disabled?: () => boolean };
	render?: (setting: Setting) => void;
	items?: Definition[];
};

const createTab = (settings: Partial<PluginSettings>, connected: boolean) => {
	const plugin = {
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
