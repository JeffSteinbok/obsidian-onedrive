import { beforeEach, describe, expect, it, vi } from 'vitest';

const ui = vi.hoisted(() => ({
	buttons: [] as Array<{ label: string; click: () => void | Promise<void> }>,
	inputs: [] as Array<{ change: (value: string) => void }>,
	notice: vi.fn(),
}));

vi.mock('obsidian', async (importOriginal) => {
	class Element {
		onclick?: () => void;
		textContent = '';
		empty() {}
		addClass() {}
		remove() {}
		createEl() {
			return new Element();
		}
		createDiv() {
			return new Element();
		}
		createSpan() {
			return new Element();
		}
	}
	return {
		...(await importOriginal<typeof import('obsidian')>()),
		Modal: class {
			contentEl = new Element();
			close = vi.fn();
		},
		Setting: class {
			setName() {
				return this;
			}
			addText(render: (text: unknown) => void) {
				const input = {
					change: (_value: string) => {},
					setPlaceholder() {
						return this;
					},
					onChange(callback: (value: string) => void) {
						this.change = callback;
						return this;
					},
				};
				ui.inputs.push(input);
				render(input);
				return this;
			}
			addButton(render: (button: unknown) => void) {
				const button = {
					label: '',
					click: () => {},
					setButtonText(label: string) {
						this.label = label;
						return this;
					},
					setCta() {
						return this;
					},
					setDisabled() {
						return this;
					},
					onClick(callback: () => void | Promise<void>) {
						this.click = callback;
						return this;
					},
				};
				ui.buttons.push(button);
				render(button);
				return this;
			}
		},
		Notice: vi.fn(function (message: string) {
			ui.notice(message);
		}),
	};
});

import { FolderBrowserModal } from '../../../src/ui/folderBrowserModal';
import { OneDriveError } from '../../../src/types';
import { t } from '../../../src/i18n';

describe('App Folder browser creation', () => {
	beforeEach(() => {
		ui.buttons.length = 0;
		ui.inputs.length = 0;
		ui.notice.mockReset();
	});

	it.each(['', 'Parent/Nested'])(
		'creates in the currently browsed path "%s" without selecting it',
		async (path) => {
			const list = vi.fn().mockResolvedValue([]);
			const create = vi.fn().mockResolvedValue(undefined);
			const select = vi.fn();
			const modal = new FolderBrowserModal({} as never, list, select, path, {
				createFolder: create,
			});
			modal.onOpen();
			await vi.waitFor(() => expect(ui.inputs).toHaveLength(1));
			ui.inputs[0].change(' New folder ');
			await ui.buttons.find((button) => button.label === t('folderBrowser.createFolder'))!.click();

			expect(create).toHaveBeenCalledExactlyOnceWith(path, 'New folder');
			expect(list).toHaveBeenCalledTimes(2);
			expect(list).toHaveBeenLastCalledWith(path);
			expect(select).not.toHaveBeenCalled();
			expect(modal.close).not.toHaveBeenCalled();
		}
	);

	it('rejects invalid names without creating a folder', async () => {
		const create = vi.fn();
		const modal = new FolderBrowserModal({} as never, vi.fn().mockResolvedValue([]), vi.fn(), '', {
			createFolder: create,
		});
		modal.onOpen();
		await vi.waitFor(() => expect(ui.inputs).toHaveLength(1));
		const button = ui.buttons.find((item) => item.label === t('folderBrowser.createFolder'))!;
		for (const name of ['', '..', 'a/b', 'a\\b', 'a\u0000b', 'a:b', 'name.']) {
			ui.inputs[0].change(name);
			await button.click();
		}
		expect(create).not.toHaveBeenCalled();
		expect(ui.notice).toHaveBeenCalledTimes(7);
		expect(ui.notice).toHaveBeenLastCalledWith(t('folderBrowser.invalidFolderName'));
	});

	it.each([
		[new OneDriveError('conflict', 'nameAlreadyExists'), t('folderBrowser.folderExists')],
		[new Error('denied'), t('folderBrowser.createError', { message: 'denied' })],
	])('reports creation errors without selecting or refreshing', async (error, message) => {
		const list = vi.fn().mockResolvedValue([]);
		const select = vi.fn();
		const modal = new FolderBrowserModal({} as never, list, select, '', {
			createFolder: vi.fn().mockRejectedValue(error),
		});
		modal.onOpen();
		await vi.waitFor(() => expect(ui.inputs).toHaveLength(1));
		ui.inputs[0].change('New folder');
		await ui.buttons.find((button) => button.label === t('folderBrowser.createFolder'))!.click();
		expect(ui.notice).toHaveBeenCalledWith(message);
		expect(list).toHaveBeenCalledTimes(1);
		expect(select).not.toHaveBeenCalled();
	});

	it('does not offer creation without an explicit callback', async () => {
		const list = vi.fn().mockResolvedValue([]);
		new FolderBrowserModal({} as never, list, vi.fn()).onOpen();
		await vi.waitFor(() => expect(list).toHaveBeenCalledOnce());
		expect(ui.inputs).toHaveLength(0);
		expect(ui.buttons.some((button) => button.label === t('folderBrowser.createFolder'))).toBe(
			false
		);
	});
});
