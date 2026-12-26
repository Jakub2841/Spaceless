import { debounce, MarkdownView, normalizePath, Notice, type TAbstractFile, TFile } from 'obsidian';
import type SpacelessPlugin from './main';
import { toDiskName } from './naming';

/** Gives other code time to finish with a new file, such as inserting a link to a pasted image. */
const DELAY_MS = 500;

/** Places where Obsidian lets the user type a new name. */
const TITLE_EDITORS = '.inline-title, .view-header-title, .is-being-renamed *';

/** Renames new files and folders on disk, and keeps the display names up to date. */
export class Renamer {
	private readonly pending = new Set<TAbstractFile>();
	private readonly schedule = debounce(() => void this.run(), DELAY_MS, true);
	private running = false;
	/** The rename Spaceless is doing right now. */
	private current: { file: TAbstractFile; displayName: string } | null = null;

	constructor(private readonly plugin: SpacelessPlugin) {}

	start(): void {
		const { plugin } = this;
		const { vault, workspace } = plugin.app;
		plugin.register(() => {
			this.pending.clear();
			this.schedule.cancel();
		});
		// Before this point, `create` also fires for every file that already exists.
		workspace.onLayoutReady(() => {
			plugin.registerEvent(vault.on('create', (file) => this.add(file)));
			plugin.registerEvent(vault.on('rename', (file, oldPath) => this.onRename(file, oldPath)));
			plugin.registerEvent(
				vault.on('delete', (file) => {
					this.pending.delete(file);
					plugin.names.delete(file.path);
				}),
			);
		});
	}

	private add(file: TAbstractFile): void {
		this.pending.add(file);
		this.schedule();
	}

	private onRename(file: TAbstractFile, oldPath: string): void {
		const { names } = this.plugin;
		names.move(oldPath, file.path);
		if (this.current?.file === file) {
			names.set(file.path, this.current.displayName);
		} else if (oldPath.slice(oldPath.lastIndexOf('/') + 1) !== file.name) {
			// Moving a file, or renaming its folder, is no reason to rename the file.
			this.add(file);
		}
	}

	private async run(): Promise<void> {
		if (this.running || this.pending.size === 0) return;
		// Renaming now would disturb what the user is typing.
		if (activeDocument.activeElement?.matches(TITLE_EDITORS)) {
			this.schedule();
			return;
		}

		this.running = true;
		for (const file of [...this.pending]) {
			// No longer pending when it was deleted, or when the plugin was disabled.
			if (!this.pending.delete(file)) continue;
			try {
				await this.rename(file);
			} catch (error) {
				console.error(`Spaceless: could not rename ${file.path}`, error);
				new Notice(`Spaceless could not rename "${file.name}".`);
			}
		}
		this.running = false;
		if (this.pending.size > 0) this.schedule();
	}

	private async rename(file: TAbstractFile): Promise<void> {
		const { app, settings } = this.plugin;
		const oldPath = file.path;
		const displayName = file instanceof TFile ? file.basename : file.name;
		const diskName = toDiskName(displayName, settings);
		if (diskName === displayName) return;
		// "(.a)" can become ".a", which Obsidian would hide.
		if (diskName.startsWith('.') && !displayName.startsWith('.')) return;

		const extension = file.name.slice(displayName.length);
		const newPath = normalizePath(`${file.parent?.path ?? ''}/${diskName}${extension}`);
		// Never overwrite. What to do instead is SL-7. On Windows and macOS this ignores case.
		if (await app.vault.adapter.exists(newPath)) return;

		await this.saveOpenNotes();
		// The file can be renamed or deleted by now.
		if (app.vault.getAbstractFileByPath(oldPath) !== file) return;

		this.current = { file, displayName };
		try {
			await app.fileManager.renameFile(file, newPath);
		} finally {
			this.current = null;
		}
	}

	/** Obsidian only updates links that are saved, so a link typed just now would break. */
	private async saveOpenNotes(): Promise<void> {
		const saves: Promise<void>[] = [];
		this.plugin.app.workspace.iterateAllLeaves(({ view }) => {
			if (view instanceof MarkdownView && view.file) saves.push(view.save());
		});
		await Promise.all(saves);
	}
}
