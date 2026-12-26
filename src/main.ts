import { debounce, Plugin } from 'obsidian';
import {
	type GetDisplayName,
	redrawNames,
	showSpacesInExplorer,
	showSpacesInGraph,
	showSpacesInTabs,
	showSpacesInTitles,
} from './display';
import { NameStore } from './nameStore';
import { underscoresToSpaces } from './naming';
import { Renamer } from './renamer';
import { parseSettings, type Settings, SpacelessSettingTab } from './settings';

export default class SpacelessPlugin extends Plugin {
	settings!: Settings;
	names!: NameStore;
	renamer!: Renamer;
	/** data.json as it was loaded, so that keys we don't know are kept. */
	private loaded: Record<string, unknown> | null = null;

	async onload() {
		this.loaded = (await this.loadData()) as Record<string, unknown> | null;
		this.settings = parseSettings(this.loaded?.settings);
		// Delayed a little, because renaming a folder or many files changes many names at once.
		const onNamesChange = debounce(() => {
			void this.saveSettings();
			// Obsidian redraws a renamed file before its new name is stored.
			redrawNames(this.app);
		}, 50);
		this.names = new NameStore(this.loaded?.names, onNamesChange);
		this.register(() => void onNamesChange.run());
		this.addSettingTab(new SpacelessSettingTab(this.app, this));

		showSpacesInExplorer(this, this.getDisplayName);
		showSpacesInGraph(this, this.getDisplayName);
		showSpacesInTabs(this, this.getDisplayName);
		showSpacesInTitles(this, this.getDisplayName);
		this.renamer = new Renamer(this);
		this.renamer.start();
		this.app.workspace.onLayoutReady(() => {
			if (this.loaded?.offeredRename) return;
			this.loaded = { ...this.loaded, offeredRename: true };
			void this.saveSettings();
			void this.renamer.renameExisting(true);
		});
		this.addCommand({
			id: 'rename-existing',
			name: 'Rename existing files and folders',
			callback: () => void this.renamer.renameExisting(),
		});
		this.addCommand({
			id: 'undo-bulk-rename',
			name: 'Undo last bulk rename',
			callback: () => void this.renamer.undoLastBulk(),
		});
		this.addCommand({
			id: 'restore-all',
			name: 'Restore all original names',
			callback: () => void this.renamer.restoreAll(),
		});
	}

	/** Always writes settings and names together, so that neither overwrites the other. */
	async saveSettings() {
		await this.saveData({ ...this.loaded, settings: this.settings, names: this.names.toJSON() });
	}

	private readonly getDisplayName: GetDisplayName = (path, name) => {
		let shown = this.names.get(path);
		if (shown === undefined) {
			shown = name;
		} else {
			// The graph shows attachments with their extension.
			const file = this.app.vault.getFileByPath(path);
			if (file && name === file.name) shown += `.${file.extension}`;
		}
		return this.settings.showSpaces ? underscoresToSpaces(shown) : shown;
	};
}
