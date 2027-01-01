import { Modal, Notice, Setting } from 'obsidian';
import type SpacelessPlugin from './main';
import { toDiskName } from './naming';
import { SETTING_ROWS, type Settings } from './settings';

const EXAMPLE = 'My Note (draft)';

/**
 * Asks for the main settings, step by step. Until this is finished once, Spaceless
 * renames nothing. Nothing is saved when it is closed halfway.
 */
export class OnboardingModal extends Modal {
	private step = 0;
	private finished = false;
	private readonly steps = [() => this.showNaming(), () => this.showScope(), () => this.showFinish()];

	/** `changes` can hold choices that were made before but not saved yet. */
	constructor(
		private readonly plugin: SpacelessPlugin,
		private readonly changes: Partial<Settings> = {},
	) {
		super(plugin.app);
	}

	/** Resolves to whether the user finished it, once any renaming is done too. */
	ask(): Promise<boolean> {
		return new Promise((resolve) => {
			this.onClose = () => {
				if (!this.finished && !this.plugin.onboarded) {
					new Notice('Spaceless renames nothing until you finish the onboarding. You can open it again in the settings.', 10000);
				}
				if (!this.finished) resolve(false);
			};
			this.onFinish = () => resolve(true);
			this.open();
		});
	}

	onOpen(): void {
		this.modalEl.addClass('spaceless-modal');
		this.showStep();
	}

	private onFinish = () => {};

	private get draft(): Settings {
		return { ...this.plugin.settings, ...this.changes };
	}

	private showStep(): void {
		this.contentEl.empty();
		this.contentEl.createEl('p', { cls: 'spaceless-step', text: `Step ${this.step + 1} of ${this.steps.length}` });
		this.steps[this.step]?.();
	}

	private showRows(keys: (keyof Settings)[], onChange = () => {}): void {
		for (const key of keys) {
			const { name, desc, addControl } = SETTING_ROWS[key];
			addControl(new Setting(this.contentEl).setName(name).setDesc(desc), this.draft, (change) => {
				Object.assign(this.changes, change);
				onChange();
			});
		}
	}

	private showNaming(): void {
		this.setTitle('Welcome to Spaceless');
		this.contentEl.createEl('p', {
			text: 'Spaceless takes the spaces out of file and folder names on disk, so they are easy to use in a terminal. In Obsidian you still see the names with spaces. How should names look on disk?',
		});
		const example = this.contentEl.createEl('p', { cls: 'spaceless-example' });
		const showExample = () => example.setText(`${EXAMPLE}.md → ${toDiskName(EXAMPLE, this.draft)}.md`);
		showExample();
		this.showRows(['namingStyle', 'lowercase', 'cliSafe'], showExample);
		this.showButtons();
	}

	private showScope(): void {
		this.setTitle('What to rename');
		this.showRows(['applyTo', 'excludedFolders', 'onCollision', 'showSpaces']);
		this.showButtons();
	}

	private showFinish(): void {
		this.setTitle('Rename existing files?');
		this.contentEl.createEl('p', {
			text: 'New files and folders are renamed automatically from now on. Spaceless can also rename the ones that are already in this vault. You see all changes first, and you can undo them.',
		});
		this.addBack(new Setting(this.contentEl))
			.addButton((button) => button.setButtonText('Only new files').onClick(() => void this.finish(false)))
			.addButton((button) =>
				button
					.setButtonText('Show changes')
					.setCta()
					.onClick(() => void this.finish(true)),
			);
	}

	private showButtons(): void {
		this.addBack(new Setting(this.contentEl)).addButton((button) =>
			button
				.setButtonText('Next')
				.setCta()
				.onClick(() => this.goTo(this.step + 1)),
		);
	}

	private addBack(buttons: Setting): Setting {
		if (this.step > 0) buttons.addButton((button) => button.setButtonText('Back').onClick(() => this.goTo(this.step - 1)));
		return buttons;
	}

	private goTo(step: number): void {
		this.step = step;
		this.showStep();
	}

	private async finish(renameExisting: boolean): Promise<void> {
		this.finished = true;
		this.close();
		await this.plugin.applySettings(this.changes);
		if (renameExisting) await this.plugin.renamer.renameExisting(false);
		this.onFinish();
	}
}
