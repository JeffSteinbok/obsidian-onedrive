import { App, Modal, Notice, Setting } from 'obsidian';
import { t } from '../i18n';
import { timerApi } from '../utils/timerApi';

export class BrowserAuthModal extends Modal {
	private copyResetTimer?: number;

	constructor(
		app: App,
		private authorizationUrl: string,
		private cancelAuthentication: () => void
	) {
		super(app);
	}

	onOpen(): void {
		this.contentEl.empty();
		this.contentEl.createEl('h2', { text: t('authModal.title') });
		this.contentEl.createEl('p', { text: t('authModal.browserInstructions') });
		new Setting(this.contentEl)
			.addButton((button) =>
				button
					.setButtonText(t('authModal.openInBrowser'))
					.setCta()
					.onClick(() => window.open(this.authorizationUrl, '_blank'))
			)
			.addButton((button) =>
				button.setButtonText(t('authModal.copyUrl')).onClick(async () => {
					try {
						await navigator.clipboard.writeText(this.authorizationUrl);
						button.setButtonText(t('authModal.copied'));
						timerApi.clearTimeout(this.copyResetTimer);
						this.copyResetTimer = timerApi.setTimeout(() => {
							button.setButtonText(t('authModal.copyUrl'));
						}, 2000);
					} catch {
						new Notice(t('authModal.copyFailed'));
					}
				})
			);
		new Setting(this.contentEl).addButton((button) =>
			button.setButtonText(t('authModal.cancel')).onClick(() => this.close())
		);
	}

	onClose(): void {
		timerApi.clearTimeout(this.copyResetTimer);
		this.cancelAuthentication();
		this.contentEl.empty();
	}
}
