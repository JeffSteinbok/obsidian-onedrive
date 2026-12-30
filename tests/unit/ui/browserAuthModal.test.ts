import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ui = vi.hoisted(() => ({
	buttons: [] as Array<{
		setButtonText: ReturnType<typeof vi.fn>;
		setCta: ReturnType<typeof vi.fn>;
		onClick: ReturnType<typeof vi.fn>;
	}>,
	notice: vi.fn(),
}));

vi.mock('obsidian', async (importOriginal) => ({
	...(await importOriginal<typeof import('obsidian')>()),
	Modal: class {
		contentEl = { empty: vi.fn(), createEl: vi.fn() };
		close = vi.fn();
	},
	Setting: class {
		addButton(render: (button: (typeof ui.buttons)[number]) => void) {
			const button = {
				setButtonText: vi.fn().mockReturnThis(),
				setCta: vi.fn().mockReturnThis(),
				onClick: vi.fn().mockReturnThis(),
			};
			ui.buttons.push(button);
			render(button);
			return this;
		}
	},
	Notice: vi.fn(function (message: string) {
		ui.notice(message);
	}),
}));

import { BrowserAuthModal } from '../../../src/ui/browserAuthModal';
import { t } from '../../../src/i18n';

describe('BrowserAuthModal', () => {
	beforeEach(() => {
		ui.buttons.length = 0;
		ui.notice.mockReset();
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('copies the authorization URL when requested', async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		vi.stubGlobal('navigator', { clipboard: { writeText } });
		const modal = new BrowserAuthModal({} as never, 'https://example.com/authorize', vi.fn());
		modal.onOpen();

		const copyButton = ui.buttons[1];
		await copyButton.onClick.mock.calls[0][0]();

		expect(writeText).toHaveBeenCalledWith('https://example.com/authorize');
		expect(copyButton.setButtonText).toHaveBeenLastCalledWith(t('authModal.copied'));
		modal.onClose();
	});

	it('reports a clipboard failure without claiming success', async () => {
		vi.stubGlobal('navigator', {
			clipboard: { writeText: vi.fn().mockRejectedValue(new Error()) },
		});
		const modal = new BrowserAuthModal({} as never, 'https://example.com/authorize', vi.fn());
		modal.onOpen();

		const copyButton = ui.buttons[1];
		await copyButton.onClick.mock.calls[0][0]();

		expect(ui.notice).toHaveBeenCalledWith(t('authModal.copyFailed'));
		expect(copyButton.setButtonText).not.toHaveBeenCalledWith(t('authModal.copied'));
	});
});
