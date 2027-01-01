import { type App, Modal, Setting } from 'obsidian';
import type { PlannedRename } from './plan';

interface PreviewOptions {
	title: string;
	description: string;
	confirmText: string;
	plan: PlannedRename[];
	/** Links that will get readable text, which the user can turn off when there is also something to rename. */
	links?: { path: string; from: string; to: string }[];
	/** Extra text for one file, such as that its new name is taken. */
	getNote?: (item: PlannedRename) => string;
}

export function countLinks(count: number): string {
	return count === 1 ? '1 link' : `${count} links`;
}

/** Shows the old and new names. Nothing changes until the user confirms. */
export class PreviewModal extends Modal {
	private confirmed = false;
	/** Whether the links should be changed too. */
	withLinks = true;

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
		const { title, description, confirmText, plan, links = [], getNote } = this.options;
		this.modalEl.addClass('spaceless-modal');
		this.setTitle(title);
		contentEl.createEl('p', { text: description });
		const list = contentEl.createEl('ul', { cls: 'spaceless-preview' });
		for (const item of plan) {
			const { file, from, to } = item;
			const row = list.createEl('li', { text: `${file.path} → ${to}${file.name.slice(from.length)}` });
			const note = getNote?.(item);
			if (note) row.createSpan({ cls: 'spaceless-preview-note', text: ` (${note})` });
		}
		if (links.length > 0) {
			const setting = new Setting(contentEl)
				.setName(`Repair ${countLinks(links.length)}`)
				.setDesc('These links show a name on disk. They will read like the names you see in Obsidian. This edits your notes, and undo can only take it back for files that Spaceless renamed.');
			const linkList = contentEl.createEl('ul', { cls: 'spaceless-preview' });
			for (const { path, from, to } of links) linkList.createEl('li', { text: `${path}: ${from} → ${to}` });
			if (plan.length > 0) {
				setting.addToggle((toggle) =>
					toggle.setValue(true).onChange((value) => {
						this.withLinks = value;
						linkList.toggle(value);
					}),
				);
			}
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
