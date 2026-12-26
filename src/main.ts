import { debounce, Plugin } from 'obsidian';
import {
	editSpacesInExplorer,
	editSpacesInRenameWindow,
	type GetDisplayName,
	type GetEditName,
	redrawNames,
	showSpacesInExplorer,
	showSpacesInGraph,
	showSpacesInTabs,
	showSpacesInTitles,
} from './display';
import { BatchLog, NameStore } from './nameStore';
import { underscoresToSpaces } from './naming';
import { baseName, isIncluded } from './plan';
import { Renamer } from './renamer';
import { parseSettings, type Settings, SpacelessSettingTab } from './settings';

export default class SpacelessPlugin extends Plugin {
	settings!: Settings;
	names!: NameStore;
	/** The bulk renames that can be undone. */
	batches!: BatchLog;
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
		this.batches = new BatchLog(this.loaded?.batches, onNamesChange);
		this.register(() => void onNamesChange.run());
		this.addSettingTab(new SpacelessSettingTab(this.app, this));

		showSpacesInExplorer(this, this.getDisplayName);
		showSpacesInGraph(this, this.getDisplayName);
		showSpacesInTabs(this, this.getDisplayName);
		showSpacesInTitles(this, this.getDisplayName, this.getEditName);
		editSpacesInExplorer(this, this.getEditName);
		editSpacesInRenameWindow(this, this.getEditName);
		this.renamer = new Renamer(this);
		this.register(() => this.renamer.stop());
		// Before this point, `create` also fires for every file that already exists.
		this.app.workspace.onLayoutReady(() => {
			const { vault } = this.app;
			this.registerEvent(vault.on('create', (file) => this.renamer.add(file)));
			this.registerEvent(vault.on('rename', (file, oldPath) => this.renamer.onRename(file, oldPath)));
			this.registerEvent(vault.on('delete', (file) => this.renamer.onDelete(file)));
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

	/** Always writes everything together, so that nothing overwrites the rest. */
	async saveSettings() {
		await this.saveData({
			...this.loaded,
			settings: this.settings,
			names: this.names.toJSON(),
			batches: this.batches.toJSON(),
		});
	}

	/** Files that Spaceless won't rename keep their disk name, or editing would put spaces in it. */
	private readonly getEditName: GetEditName = (file) =>
		isIncluded(file, this.settings) ? this.getDisplayName(file.path, baseName(file)) : baseName(file);

	private readonly getDisplayName: GetDisplayName = (path, name) => {
		// The graph shows attachments with their extension.
		const file = this.app.vault.getFileByPath(path);
		const extension = file && name === file.name ? name.slice(file.basename.length) : '';
		const shown = this.names.get(path) ?? name.slice(0, name.length - extension.length);
		return (this.settings.showSpaces ? underscoresToSpaces(shown) : shown) + extension;
	};
}
