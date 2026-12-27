import { type App, type ButtonComponent, normalizePath, Notice, PluginSettingTab, Setting } from 'obsidian';
import { ICON } from './icon';
import type SpacelessPlugin from './main';

// The options of each dropdown, in the order they are shown.
const NAMING_STYLES = {
	'underscores': 'Underscores (My_Note)',
	'kebab-case': 'Kebab-case (my-note)',
	'camelCase': 'camelCase (myNote)',
};
const APPLY_TO = {
	both: 'Files and folders',
	files: 'Only files',
	folders: 'Only folders',
};
const ON_COLLISION = {
	ask: 'Ask',
	suffix: 'Add suffix',
	skip: 'Skip',
};

export interface Settings {
	namingStyle: keyof typeof NAMING_STYLES;
	applyTo: keyof typeof APPLY_TO;
	lowercase: boolean;
	/** Also clean up ( ) & ' # ! */
	cliSafe: boolean;
	onCollision: keyof typeof ON_COLLISION;
	/** Normalized vault paths. */
	excludedFolders: string[];
	/** Also in names that Spaceless didn't change. Only affects what Obsidian shows. */
	showSpaces: boolean;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = {
	namingStyle: 'underscores',
	applyTo: 'both',
	lowercase: false,
	cliSafe: false,
	onCollision: 'ask',
	excludedFolders: [],
	showSpaces: true,
};

/** Reads saved settings, using the default for each missing or invalid value. */
export function parseSettings(saved: unknown): Settings {
	const values = (saved ?? {}) as Partial<Record<keyof Settings, unknown>>;
	const { excludedFolders } = values;
	return {
		namingStyle: parseOption(NAMING_STYLES, values.namingStyle, DEFAULT_SETTINGS.namingStyle),
		applyTo: parseOption(APPLY_TO, values.applyTo, DEFAULT_SETTINGS.applyTo),
		lowercase: typeof values.lowercase === 'boolean' ? values.lowercase : DEFAULT_SETTINGS.lowercase,
		cliSafe: typeof values.cliSafe === 'boolean' ? values.cliSafe : DEFAULT_SETTINGS.cliSafe,
		showSpaces: typeof values.showSpaces === 'boolean' ? values.showSpaces : DEFAULT_SETTINGS.showSpaces,
		onCollision: parseOption(ON_COLLISION, values.onCollision, DEFAULT_SETTINGS.onCollision),
		// Copied, so that changing one result never changes the defaults.
		excludedFolders: [...(isStringArray(excludedFolders) ? excludedFolders : DEFAULT_SETTINGS.excludedFolders)],
	};
}

function parseOption<T extends string>(options: Record<T, string>, value: unknown, fallback: T): T {
	return typeof value === 'string' && Object.hasOwn(options, value) ? (value as T) : fallback;
}

function isStringArray(value: unknown): value is string[] {
	return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/** Reads the excluded folders text area, which has one path per line. */
export function parseFolders(text: string): string[] {
	return text
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line !== '')
		.map((line) => normalizePath(line));
}

type AddRow = (containerEl: HTMLElement, settings: Settings, change: (changes: Partial<Settings>) => void) => void;

/** One row for each setting, in the order of the settings page. The onboarding uses them too. */
export const SETTING_ROWS: Record<keyof Settings, AddRow> = {
	namingStyle: (containerEl, settings, change) => {
		new Setting(containerEl)
			.setName('Naming style')
			.setDesc('How names are written on disk.')
			.addDropdown((dropdown) =>
				dropdown
					.addOptions(NAMING_STYLES)
					.setValue(settings.namingStyle)
					.onChange((value) => change({ namingStyle: value as Settings['namingStyle'] })),
			);
	},
	applyTo: (containerEl, settings, change) => {
		new Setting(containerEl)
			.setName('Apply to')
			.setDesc('Which names to change on disk.')
			.addDropdown((dropdown) =>
				dropdown
					.addOptions(APPLY_TO)
					.setValue(settings.applyTo)
					.onChange((value) => change({ applyTo: value as Settings['applyTo'] })),
			);
	},
	lowercase: (containerEl, settings, change) => {
		new Setting(containerEl)
			.setName('Lowercase')
			.setDesc('Write names on disk in lowercase.')
			.addToggle((toggle) =>
				toggle.setValue(settings.lowercase).onChange((value) => change({ lowercase: value })),
			);
	},
	cliSafe: (containerEl, settings, change) => {
		new Setting(containerEl)
			.setName('CLI-safe cleanup')
			.setDesc("Also clean up ( ) & ' # and !, which need quoting in a terminal.")
			.addToggle((toggle) =>
				toggle.setValue(settings.cliSafe).onChange((value) => change({ cliSafe: value })),
			);
	},
	onCollision: (containerEl, settings, change) => {
		new Setting(containerEl)
			.setName('On collision')
			.setDesc('What to do when another file or folder already has the new name.')
			.addDropdown((dropdown) =>
				dropdown
					.addOptions(ON_COLLISION)
					.setValue(settings.onCollision)
					.onChange((value) => change({ onCollision: value as Settings['onCollision'] })),
			);
	},
	excludedFolders: (containerEl, settings, change) => {
		new Setting(containerEl)
			.setName('Excluded folders')
			.setDesc('Folders to leave alone. One vault path per line.')
			.addTextArea((text) =>
				text
					.setPlaceholder('Templates\nWork/Archive')
					.setValue(settings.excludedFolders.join('\n'))
					.onChange((value) => change({ excludedFolders: parseFolders(value) })),
			);
	},
	showSpaces: (containerEl, settings, change) => {
		new Setting(containerEl)
			.setName('Show underscores as spaces')
			.setDesc('Also in names that already had underscores. This only changes what you see in Obsidian.')
			.addToggle((toggle) =>
				toggle.setValue(settings.showSpaces).onChange((value) => change({ showSpaces: value })),
			);
	},
};

export class SpacelessSettingTab extends PluginSettingTab {
	/** Not saved yet. Holds only what the user changed, because renaming can change settings too. */
	private changes: Partial<Settings> = {};
	private saveButton: ButtonComponent | null = null;
	icon = ICON;

	constructor(app: App, private readonly plugin: SpacelessPlugin) {
		super(app, plugin);
	}

	private change(changes: Partial<Settings>): void {
		Object.assign(this.changes, changes);
		this.saveButton?.setDisabled(false);
	}

	private async save(): Promise<void> {
		const { changes } = this;
		this.changes = {};
		this.saveButton?.setDisabled(true);
		await this.plugin.applySettings(changes);
	}

	private async runAgain(): Promise<void> {
		await this.save();
		await this.plugin.renamer.renameExisting();
		// The rename can change settings, such as with "Do not show again".
		if (this.containerEl.isShown() && Object.keys(this.changes).length === 0) this.display();
	}

	private async startOnboarding(): Promise<void> {
		const finished = await this.plugin.startOnboarding({ ...this.changes });
		if (finished && this.containerEl.isShown()) this.display();
	}

	hide(): void {
		if (Object.keys(this.changes).length > 0) new Notice('Your changes to the Spaceless settings were not saved.');
		this.changes = {};
		super.hide();
	}

	// Not the declarative settings API of Obsidian 1.13, because its rows save right away, without a Save button.
	display(): void {
		const { containerEl, plugin } = this;
		const { settings } = plugin;
		containerEl.empty();
		this.changes = {};

		new Setting(containerEl)
			.setName('Onboarding')
			.setDesc('Go through these settings step by step.')
			.addButton((button) => button.setButtonText('Onboarding').onClick(() => void this.startOnboarding()));

		for (const addRow of Object.values(SETTING_ROWS)) addRow(containerEl, settings, (changes) => this.change(changes));

		new Setting(containerEl)
			.setName('Save and run')
			.setDesc(
				'New files use the saved settings. Run Spaceless again to save and also rename the files and folders you already have. You see all changes before anything is renamed.',
			)
			.addButton((button) => button.setButtonText('Run Spaceless again').onClick(() => void this.runAgain()))
			.addButton((button) => {
				this.saveButton = button.setButtonText('Save').setCta().setDisabled(true);
				button.onClick(() => void this.save());
			});

		new Setting(containerEl)
			.setName('Original names')
			.setDesc('Put back the names from before Spaceless renamed them. Do this before you uninstall the plugin.')
			.addButton((button) => button.setButtonText('Undo last bulk rename').onClick(() => void plugin.renamer.undoLastBulk()))
			.addButton((button) => button.setButtonText('Restore all').onClick(() => void plugin.renamer.restoreAll()));
	}
}
