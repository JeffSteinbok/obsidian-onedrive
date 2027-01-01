/**
 * Modal for browsing and selecting OneDrive folders
 */

import { App, Modal, Notice, Setting } from 'obsidian';
import { OneDriveError, OneDriveItem } from '../types';
import { RootFolderWarningModal } from './modals';
import { t } from '../i18n';

export interface FolderSelection {
	path: string;
	name: string;
	isShared: boolean;
	driveId?: string;
	itemId?: string;
	relativePathInShared?: string;
}

type FolderListFn = (
	path: string,
	sharedDriveId?: string,
	sharedItemId?: string,
	relativePathInShared?: string
) => Promise<OneDriveItem[]>;

export interface FolderBrowserOptions {
	/** Label for the root breadcrumb (default: "OneDrive") */
	rootLabel?: string;
	/** Show a confirmation warning when the drive root is selected (default: false) */
	warnOnRootSelect?: boolean;
	/** Allow creating a child in the currently browsed folder. */
	createFolder?: (parentPath: string, name: string) => Promise<void>;
}

/**
 * Modal that lets the user browse OneDrive folders and select one
 */
export class FolderBrowserModal extends Modal {
	private currentPath: string[] = [];
	private onSelect: (selection: FolderSelection) => void;
	private listFolders: FolderListFn;
	private contentEl_body: HTMLElement;
	private loading = false;
	private rootLabel: string;
	private warnOnRootSelect: boolean;
	private createFolder?: FolderBrowserOptions['createFolder'];
	private creating = false;
	private isOpen = false;

	// Track the shared folder info if the user navigated into one
	private sharedDriveId?: string;
	private sharedItemId?: string;
	private sharedAtDepth?: number; // depth at which the shared folder was entered

	constructor(
		app: App,
		listFolders: FolderListFn,
		onSelect: (selection: FolderSelection) => void,
		initialPath?: string,
		options?: FolderBrowserOptions
	) {
		super(app);
		this.listFolders = listFolders;
		this.onSelect = onSelect;
		this.rootLabel = options?.rootLabel ?? 'OneDrive';
		this.warnOnRootSelect = options?.warnOnRootSelect ?? false;
		this.createFolder = options?.createFolder;

		if (initialPath) {
			this.currentPath = initialPath.split('/').filter((s) => s.length > 0);
		}
	}

	onOpen() {
		this.isOpen = true;
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass('onedrive-folder-browser');

		contentEl.createEl('h3', { text: t('folderBrowser.title') });

		this.contentEl_body = contentEl.createDiv({
			cls: 'folder-browser-body onedrive-sync-folder-browser-body',
		});

		void this.loadFolder();
	}

	onClose() {
		this.isOpen = false;
		this.contentEl.empty();
	}

	private async createSubfolder(rawName: string): Promise<void> {
		if (!this.createFolder || this.creating || this.loading) return;
		const name = rawName.trim();
		if (
			!name ||
			name === '.' ||
			name === '..' ||
			/[\\/:*?"<>|]/.test(name) ||
			name.endsWith('.') ||
			Array.from(name).some((char) => char.charCodeAt(0) < 32)
		) {
			new Notice(t('folderBrowser.invalidFolderName'));
			return;
		}

		const parentPath = this.currentPathStr;
		this.creating = true;
		try {
			await this.createFolder(parentPath, name);
		} catch (error) {
			new Notice(
				(error instanceof OneDriveError && error.code === 'nameAlreadyExists') ||
					(error instanceof Error && error.message.includes('nameAlreadyExists'))
					? t('folderBrowser.folderExists')
					: t('folderBrowser.createError', {
							message: error instanceof Error ? error.message : t('folderBrowser.unknownError'),
						})
			);
			return;
		} finally {
			this.creating = false;
		}

		if (this.isOpen && this.currentPathStr === parentPath) {
			await this.loadFolder();
		}
	}

	private get currentPathStr(): string {
		return this.currentPath.length > 0 ? this.currentPath.join('/') : '';
	}

	/**
	 * Get the relative path within the shared folder (segments after sharedAtDepth + 1)
	 */
	private get relativePathInShared(): string {
		if (this.sharedAtDepth === undefined) return '';
		const segments = this.currentPath.slice(this.sharedAtDepth + 1);
		return segments.join('/');
	}

	private async loadFolder() {
		if (this.loading) return;
		this.loading = true;

		const body = this.contentEl_body;
		body.empty();

		// Breadcrumb
		const breadcrumb = body.createDiv({
			cls: 'folder-breadcrumb onedrive-sync-folder-breadcrumb',
		});

		// Root link
		const rootLink = breadcrumb.createSpan({
			text: `📁 ${this.rootLabel}`,
			cls: 'onedrive-sync-folder-breadcrumb-link',
		});
		rootLink.onclick = () => {
			if (this.loading || this.creating) return;
			this.currentPath = [];
			this.sharedDriveId = undefined;
			this.sharedItemId = undefined;
			this.sharedAtDepth = undefined;
			void this.loadFolder();
		};

		for (let i = 0; i < this.currentPath.length; i++) {
			breadcrumb.createSpan({ text: ' / ' });
			const seg = breadcrumb.createSpan({ text: this.currentPath[i] });
			if (i < this.currentPath.length - 1) {
				seg.addClass('onedrive-sync-folder-breadcrumb-link');
				const depth = i;
				seg.onclick = () => {
					if (this.loading || this.creating) return;
					this.currentPath = this.currentPath.slice(0, depth + 1);
					if (this.sharedAtDepth !== undefined && depth < this.sharedAtDepth) {
						this.sharedDriveId = undefined;
						this.sharedItemId = undefined;
						this.sharedAtDepth = undefined;
					}
					void this.loadFolder();
				};
			}
		}

		// Select button for the current folder. This is also shown at the drive
		// root (empty path) so the user can sync their entire OneDrive if desired.
		// The root can only ever be the user's own drive — shared folders are
		// always entered at depth >= 1 — so root selection is never "shared".
		{
			const isRoot = this.currentPath.length === 0;
			const selectRow = body.createDiv({ cls: 'onedrive-sync-folder-browser-select-row' });
			new Setting(selectRow)
				.setName(
					isRoot
						? t('folderBrowser.selectRoot', { label: this.rootLabel })
						: t('folderBrowser.selectCurrent', { path: this.currentPath.join('/') })
				)
				.addButton((btn) =>
					btn
						.setButtonText(t('folderBrowser.useThisFolder'))
						.setCta()
						.onClick(() => {
							if (this.loading || this.creating) return;
							const isShared = !!(this.sharedDriveId && this.sharedItemId);
							const commit = () => {
								this.onSelect({
									path: `/${this.currentPath.join('/')}`,
									name: isRoot
										? this.rootLabel
										: this.currentPath[this.sharedAtDepth ?? this.currentPath.length - 1],
									isShared,
									driveId: this.sharedDriveId,
									itemId: this.sharedItemId,
									relativePathInShared: isShared ? this.relativePathInShared : undefined,
								});
								this.close();
							};

							// Syncing the whole drive root is a footgun — confirm first
							// when the caller opted in (full-drive picker only).
							if (isRoot && this.warnOnRootSelect) {
								new RootFolderWarningModal(this.app, commit).open();
							} else {
								commit();
							}
						})
				);
		}

		// Loading indicator
		const loadingEl = body.createDiv({
			text: t('folderBrowser.loading'),
			cls: 'onedrive-sync-folder-browser-note',
		});

		try {
			let folders: OneDriveItem[];

			if (this.sharedDriveId && this.sharedItemId) {
				// Inside a shared folder — use remote drive API
				folders = await this.listFolders(
					this.currentPathStr,
					this.sharedDriveId,
					this.sharedItemId,
					this.relativePathInShared
				);
			} else {
				// User's own drive
				folders = await this.listFolders(this.currentPathStr);
			}

			loadingEl.remove();

			if (this.createFolder) {
				let name = '';
				new Setting(body)
					.setName(t('folderBrowser.newFolder'))
					.addText((text) =>
						text.setPlaceholder(t('folderBrowser.folderName')).onChange((value) => {
							name = value;
						})
					)
					.addButton((button) =>
						button.setButtonText(t('folderBrowser.createFolder')).onClick(async () => {
							button.setDisabled(true);
							try {
								await this.createSubfolder(name);
							} finally {
								button.setDisabled(false);
							}
						})
					);
			}

			if (folders.length === 0) {
				body.createDiv({
					text: t('folderBrowser.noSubfolders'),
					cls: 'onedrive-sync-folder-browser-note onedrive-sync-folder-browser-empty',
				});
			}

			for (const folder of folders) {
				const isShared = !!folder.remoteItem;
				const name = folder.name;
				const childCount = folder.folder?.childCount ?? folder.remoteItem?.folder?.childCount ?? 0;

				const row = body.createDiv({
					cls: 'folder-row onedrive-sync-folder-row',
				});

				const icon = isShared ? '🔗' : '📁';
				row.createSpan({ text: `${icon} ${name}` });

				const meta = row.createSpan({ cls: 'onedrive-sync-folder-row-meta' });
				const parts: string[] = [];
				if (isShared) parts.push(t('folderBrowser.shared'));
				if (childCount > 0) {
					parts.push(
						t(childCount === 1 ? 'folderBrowser.item' : 'folderBrowser.items', {
							count: childCount,
						})
					);
				}
				meta.textContent = parts.join(' · ');

				row.onclick = () => {
					if (this.loading || this.creating) return;
					// If this is a shared/remote item, capture its drive info
					if (isShared && folder.remoteItem) {
						this.sharedDriveId = folder.remoteItem.parentReference.driveId;
						this.sharedItemId = folder.remoteItem.id;
						this.sharedAtDepth = this.currentPath.length;
					}
					this.currentPath.push(name);
					void this.loadFolder();
				};
			}
		} catch (error) {
			loadingEl.remove();
			body.createDiv({
				text: t('folderBrowser.loadError', {
					message: error instanceof Error ? error.message : t('folderBrowser.unknownError'),
				}),
				cls: 'onedrive-sync-folder-browser-error',
			});
		}

		this.loading = false;
	}
}
