import { type App, Modal, Setting } from 'obsidian';
import type { PlannedRename } from './plan';

interface PreviewOptions {
	title: string;
	description: string;
	confirmText: string;
	plan: PlannedRename[];
	/** Extra text for one file, such as that its new name is taken. */
	getNote?: (item: PlannedRename) => string;
}

/** Shows the old and new names. Nothing changes until the user confirms. */
export class PreviewModal extends Modal {
	private confirmed = false;

	constructor(
		app: App,
		private readonly options: PreviewOptions,
	) {
		super(app);
	}

	confirm(): Promise<boolean> {
		return new Promise((resolve) => {
			this.onClose = () => resolve(this.confirmed);
			this.open();
		});
	}

	onOpen(): void {
		const { contentEl } = this;
		const { title, description, confirmText, plan, getNote } = this.options;
		this.setTitle(title);
		contentEl.createEl('p', { text: description });
		const list = contentEl.createEl('ul', { cls: 'spaceless-preview' });
		for (const item of plan) {
			const { file, from, to } = item;
			const row = list.createEl('li', { text: `${file.path} → ${to}${file.name.slice(from.length)}` });
			const note = getNote?.(item);
			if (note) row.createSpan({ cls: 'spaceless-preview-note', text: ` (${note})` });
		}
		new Setting(contentEl)
			.addButton((button) =>
				button
					.setButtonText(confirmText)
					.setCta()
					.onClick(() => {
						this.confirmed = true;
						this.close();
					}),
			)
			.addButton((button) => button.setButtonText('Cancel').onClick(() => this.close()));
	}
}
