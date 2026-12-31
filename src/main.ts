import { debounce, normalizePath, Plugin } from 'obsidian';
import {
	editSpacesInExplorer,
	editSpacesInRenameWindow,
	type GetDisplayName,
	type GetEditName,
	redrawNames,
	showSpacesInExplorer,
	showSpacesInGraph,
	showSpacesInLinkSuggestions,
	showSpacesInSwitcher,
	showSpacesInTabs,
	showSpacesInTitles,
	toDisplayFolder,
} from './display';
import { addSpacelessIcon, ICON } from './icon';
import { resolveShownNames, ShownNames } from './links';
import { BatchLog, NameStore } from './nameStore';
import { underscoresToSpaces } from './naming';
import { OnboardingModal } from './onboardingModal';
import { baseName, isIncluded } from './plan';
import { Renamer } from './renamer';
import { parseSettings, type Settings, SpacelessSettingTab } from './settings';

export default class SpacelessPlugin extends Plugin {
	settings!: Settings;
	/** Whether the user has chosen their settings. Nothing is renamed before that. */
	onboarded = false;
	names!: NameStore;
	/** The bulk renames that can be undone. */
	batches!: BatchLog;
	renamer!: Renamer;
	/** data.json as it was loaded, so that keys we don't know are kept. */
	private loaded: Record<string, unknown> | null = null;
	private saving = Promise.resolve();
	private refreshLinks = () => {};

	async onload() {
		this.loaded = await this.loadSaved();
		this.settings = parseSettings(this.loaded?.settings);
		this.onboarded = this.loaded?.onboarded === true;
		// Delayed a little, because renaming a folder or many files changes many names at once.
		const onNamesChange = debounce(() => {
			void this.saveSettings();
			// Obsidian redraws a renamed file before its new name is stored.
			redrawNames(this.app);
			this.refreshLinks();
		}, 50);
		this.names = new NameStore(this.loaded?.names, onNamesChange);
		this.batches = new BatchLog(this.loaded?.batches, onNamesChange);
		this.register(() => void onNamesChange.run());
		addSpacelessIcon();
		this.addSettingTab(new SpacelessSettingTab(this.app, this));

		showSpacesInExplorer(this, this.getDisplayName);
		showSpacesInGraph(this, this.getDisplayName);
		showSpacesInTabs(this, this.getDisplayName);
		showSpacesInTitles(this, this.getDisplayName, this.getEditName);
		showSpacesInSwitcher(this, this.getDisplayName);
		showSpacesInLinkSuggestions(this, this.getDisplayName);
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
			this.refreshLinks = resolveShownNames(this, new ShownNames(this.app, this.getDisplayName, (path) => this.names.get(path) !== undefined), this.getDisplayName, (file) => this.renamer.isNew(file));
			this.refreshLinks();
			this.registerEvent(
				this.app.workspace.on('quit', (tasks) => tasks.addPromise(this.renamer.finish().then(() => this.saveSettings()))),
			);
			this.registerEvent(vault.on('create', () => this.refreshLinks()));
			this.registerEvent(vault.on('rename', () => this.refreshLinks()));
			if (!this.onboarded) void this.startOnboarding();
		});
		this.addCommand({
			id: 'rename-existing',
			name: 'Rename existing files and folders',
			icon: ICON,
			callback: () => void (this.onboarded ? this.renamer.renameExisting(true) : this.startOnboarding()),
		});
		this.addCommand({
			id: 'undo-bulk-rename',
			name: 'Undo last bulk rename',
			icon: ICON,
			callback: () => void this.renamer.undoLastBulk(),
		});
		this.addCommand({
			id: 'restore-all',
			name: 'Restore all original names',
			icon: ICON,
			callback: () => void this.renamer.restoreAll(),
		});
	}

	/** `changes` can hold choices that are not saved yet. Resolves to whether the user finished it. */
	startOnboarding(changes: Partial<Settings> = {}): Promise<boolean> {
		const modal = new OnboardingModal(this, changes);
		this.register(() => modal.close());
		return modal.ask();
	}

	/** Saves settings the user has chosen, after which Spaceless may rename files. */
	async applySettings(changes: Partial<Settings>) {
		Object.assign(this.settings, changes);
		this.settings.excludedFolders = this.settings.excludedFolders.map((path) => this.findFolder(path));
		this.onboarded = true;
		redrawNames(this.app);
		this.refreshLinks();
		await this.saveSettings();
	}

	/** People type the folder as they see it, while the settings need its path on disk. */
	private findFolder(path: string): string {
		const { vault } = this.app;
		if (vault.getFolderByPath(path)) return path;
		return vault.getAllFolders().find((folder) => toDisplayFolder(folder.path, this.getDisplayName) === path)?.path ?? path;
	}

	private get backupPath(): string {
		return normalizePath(`${this.manifest.dir}/data.backup.json`);
	}

	private async loadSaved(): Promise<Record<string, unknown> | null> {
		const saved = (await this.loadData()) as Record<string, unknown> | null | undefined;
		// null when there is no file yet, and undefined when it can't be read.
		if (saved !== undefined) return saved;
		try {
			const backup = JSON.parse(await this.app.vault.adapter.read(this.backupPath)) as Record<string, unknown>;
			// Repaired before the next save writes to the backup, so that there is always one complete file.
			await this.saveData(backup);
			return backup;
		} catch (error) {
			console.error('Spaceless: could not read the saved data or its backup', error);
			return null;
		}
	}

	/**
	 * Always writes everything together, so that nothing overwrites the rest. Closing
	 * Obsidian while it writes leaves an empty file, which would lose all original
	 * names. So a backup is written first, and never at the same time.
	 */
	saveSettings(): Promise<void> {
		const save = async () => {
			const data = this.toData();
			await this.app.vault.adapter.write(this.backupPath, JSON.stringify(data));
			await this.saveData(data);
		};
		const saved = this.saving.then(save);
		// A failed save must not block the next one.
		this.saving = saved.catch(() => {});
		return saved;
	}

	private toData(): Record<string, unknown> {
		return {
			...this.loaded,
			onboarded: this.onboarded,
			settings: this.settings,
			names: this.names.toJSON(),
			batches: this.batches.toJSON(),
		};
	}

	/** Files that Spaceless won't rename keep their disk name, or editing would put spaces in it. */
	private readonly getEditName: GetEditName = (file) =>
		isIncluded(file, this.settings) ? this.getDisplayName(file.path, baseName(file)) : baseName(file);

	readonly getDisplayName: GetDisplayName = (path, name) => {
		// The graph shows attachments with their extension.
		const file = this.app.vault.getFileByPath(path);
		const extension = file && name === file.name ? name.slice(file.basename.length) : '';
		const shown = this.names.get(path) ?? name.slice(0, name.length - extension.length);
		return (this.settings.showSpaces ? underscoresToSpaces(shown) : shown) + extension;
	};
}
