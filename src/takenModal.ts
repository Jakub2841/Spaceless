import { type App, Modal, Setting } from 'obsidian';

export interface TakenAnswer {
	rename: boolean;
	/** Use this answer for the other files of the batch too. */
	forAll: boolean;
	/** Save this answer in the settings. */
	remember: boolean;
}

/** Asks whether to rename a file with a suffix, because its new name is taken. */
export class TakenModal extends Modal {
	private answer: TakenAnswer = { rename: false, forAll: false, remember: false };
	private remember = false;

	constructor(
		app: App,
		private readonly oldName: string,
		private readonly newName: string,
	) {
		super(app);
	}

	/** Closing the window without choosing a button means no. */
	ask(): Promise<TakenAnswer> {
		return new Promise((resolve) => {
			this.onClose = () => resolve(this.answer);
			this.open();
		});
	}

	onOpen(): void {
		const { contentEl } = this;
		this.modalEl.addClass('spaceless-modal');
		this.setTitle('This name is already taken');
		contentEl.createEl('p', { text: 'Rename it with a suffix instead?' });
		contentEl.createEl('p', { text: `${this.oldName} → ${this.newName}` });
		const label = contentEl.createEl('label');
		const checkbox = label.createEl('input', { type: 'checkbox' });
		checkbox.addEventListener('change', () => (this.remember = checkbox.checked));
		label.appendText('Do not show again');
		new Setting(contentEl)
			.addButton((button) => button.setButtonText('Yes').setCta().onClick(() => this.choose(true, false)))
			.addButton((button) => button.setButtonText('Yes to all').onClick(() => this.choose(true, true)))
			.addButton((button) => button.setButtonText('No').onClick(() => this.choose(false, false)));
	}

	private choose(rename: boolean, forAll: boolean): void {
		this.answer = { rename, forAll, remember: this.remember };
		this.close();
	}
}
