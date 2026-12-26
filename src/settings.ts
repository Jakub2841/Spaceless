import { type App, normalizePath, PluginSettingTab, Setting } from 'obsidian';
import { redrawNames } from './display';
import type SpacelessPlugin from './main';

// The options of each dropdown, in the order they are shown.
const NAMING_STYLES = {
	'underscores': 'Underscores (My_Note)',
	'kebab-case': 'Kebab case (my-note)',
	'camelCase': 'Camel case (myNote)',
};
const APPLY_TO = {
	both: 'Files and folders',
	files: 'Files only',
	folders: 'Folders only',
};
const ON_COLLISION = {
	ask: 'Ask',
	suffix: 'Add a number',
	skip: 'Keep the old name',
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

export class SpacelessSettingTab extends PluginSettingTab {
	constructor(app: App, private readonly plugin: SpacelessPlugin) {
		super(app, plugin);
	}

	// The declarative settings API needs Obsidian 1.13; this works from minAppVersion.
	display(): void {
		const { containerEl, plugin } = this;
		const { settings } = plugin;
		containerEl.empty();

		new Setting(containerEl)
			.setName('Naming style')
			.setDesc('How names are written on disk.')
			.addDropdown((dropdown) =>
				dropdown
					.addOptions(NAMING_STYLES)
					.setValue(settings.namingStyle)
					.onChange(async (value) => {
						settings.namingStyle = value as Settings['namingStyle'];
						await plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName('Apply to')
			.setDesc('Which names to change on disk.')
			.addDropdown((dropdown) =>
				dropdown
					.addOptions(APPLY_TO)
					.setValue(settings.applyTo)
					.onChange(async (value) => {
						settings.applyTo = value as Settings['applyTo'];
						await plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName('Lowercase names')
			.setDesc('Write names on disk in lowercase.')
			.addToggle((toggle) =>
				toggle.setValue(settings.lowercase).onChange(async (value) => {
					settings.lowercase = value;
					await plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName('Clean up special characters')
			.setDesc("Also clean up ( ) & ' # and !, which need quoting in a terminal.")
			.addToggle((toggle) =>
				toggle.setValue(settings.cliSafe).onChange(async (value) => {
					settings.cliSafe = value;
					await plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName('When a name is taken')
			.setDesc('What to do when another file or folder already has the new name.')
			.addDropdown((dropdown) =>
				dropdown
					.addOptions(ON_COLLISION)
					.setValue(settings.onCollision)
					.onChange(async (value) => {
						settings.onCollision = value as Settings['onCollision'];
						await plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName('Excluded folders')
			.setDesc('Folders to leave alone. One vault path per line.')
			.addTextArea((text) =>
				text
					.setPlaceholder('Templates\nWork/Archive')
					.setValue(settings.excludedFolders.join('\n'))
					.onChange(async (value) => {
						settings.excludedFolders = parseFolders(value);
						await plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName('Show underscores as spaces')
			.setDesc('Also in names that already had underscores. This only changes what you see in Obsidian.')
			.addToggle((toggle) =>
				toggle.setValue(settings.showSpaces).onChange(async (value) => {
					settings.showSpaces = value;
					redrawNames(plugin.app);
					await plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName('Existing files and folders')
			.setDesc('Rename what is already in the vault. You see all changes before anything is renamed.')
			.addButton((button) => button.setButtonText('Rename').onClick(() => void plugin.renamer.renameExisting()));

		new Setting(containerEl)
			.setName('Original names')
			.setDesc('Put back the names from before Spaceless renamed them. Do this before you uninstall the plugin.')
			.addButton((button) => button.setButtonText('Undo last bulk rename').onClick(() => void plugin.renamer.undoLastBulk()))
			.addButton((button) => button.setButtonText('Restore all').onClick(() => void plugin.renamer.restoreAll()));
	}
}
