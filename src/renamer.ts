import { debounce, type FileManager, MarkdownView, normalizePath, Notice, type TAbstractFile } from 'obsidian';
import type SpacelessPlugin from './main';
import { baseName, isWithin, type PlannedRename, planRenames } from './plan';
import { TakenModal } from './takenModal';

/** Gives other code time to finish with a new file, such as inserting a link to a pasted image. */
const DELAY_MS = 500;

/** Places where Obsidian lets the user type a new name. */
const TITLE_EDITORS = '.inline-title, .view-header-title, .is-being-renamed *';

/** Renames files and folders on disk, and keeps the display names up to date. */
export class Renamer {
	private readonly pending = new Set<TAbstractFile>();
	private readonly schedule = debounce(() => void this.run(), DELAY_MS, true);
	private running = false;
	private stopped = false;
	/** The rename Spaceless is doing right now. */
	private current: PlannedRename | null = null;

	constructor(private readonly plugin: SpacelessPlugin) {}

	start(): void {
		const { plugin } = this;
		const { vault, workspace } = plugin.app;
		plugin.register(() => {
			this.stopped = true;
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
		const { names, settings } = this.plugin;
		names.move(oldPath, file.path);
		// Excluded folders stay excluded when they, or a folder around them, get a new name.
		if (settings.excludedFolders.some((folder) => isWithin(folder, oldPath))) {
			settings.excludedFolders = settings.excludedFolders.map((folder) =>
				isWithin(folder, oldPath) ? file.path + folder.slice(oldPath.length) : folder,
			);
			void this.plugin.saveSettings();
		}
		if (this.current?.file === file) {
			names.set(file.path, this.current.displayName);
		} else if (oldPath.slice(oldPath.lastIndexOf('/') + 1) !== file.name) {
			// Moving a file, or renaming its folder, is no reason to rename the file.
			this.add(file);
		}
	}

	private async run(): Promise<void> {
		if (this.running || this.stopped || this.pending.size === 0) return;
		// Renaming now would disturb what the user is typing.
		if (activeDocument.activeElement?.matches(TITLE_EDITORS)) {
			this.schedule();
			return;
		}

		this.running = true;
		try {
			const files = [...this.pending];
			this.pending.clear();
			await this.rename(await this.resolveTaken(planRenames(files, baseName, this.plugin.settings)));
		} finally {
			this.running = false;
			if (this.pending.size > 0) this.schedule();
		}
	}

	/** Decides what happens to files whose new name is taken. */
	private async resolveTaken(plan: PlannedRename[]): Promise<PlannedRename[]> {
		const { plugin } = this;
		const resolved: PlannedRename[] = [];
		let yesToAll = false;
		for (const item of plan) {
			const { file, from, to, taken } = item;
			// Read every time, because "Do not show again" changes it.
			const { onCollision } = plugin.settings;
			if (!taken || yesToAll || onCollision === 'suffix') {
				resolved.push(item);
			} else if (onCollision === 'skip') {
				new Notice(`Spaceless kept "${file.name}", because its new name is taken.`);
			} else {
				const answer = await new TakenModal(plugin.app, file.name, to + file.name.slice(from.length)).ask();
				if (answer.rename) resolved.push(item);
				yesToAll = answer.forAll;
				if (answer.remember) {
					plugin.settings.onCollision = answer.rename ? 'suffix' : 'skip';
					await plugin.saveSettings();
				}
			}
		}
		return resolved;
	}

	private async rename(plan: PlannedRename[]): Promise<void> {
		if (plan.length === 0) return;
		const { app } = this.plugin;
		await this.saveOpenNotes();

		const renameAll = async () => {
			// Deepest first, so that a folder is renamed after everything inside it.
			const depth = ({ file }: PlannedRename) => file.path.split('/').length;
			for (const item of [...plan].sort((a, b) => depth(b) - depth(a))) {
				const { file, from, to } = item;
				if (this.stopped) return;
				// The file can be renamed or deleted since the plan was made.
				if (app.vault.getAbstractFileByPath(file.path) !== file || baseName(file) !== from) continue;
				this.current = item;
				try {
					const extension = file.name.slice(from.length);
					// Fails when something else has this name, so it never overwrites.
					await app.vault.rename(file, normalizePath(`${file.parent?.path ?? ''}/${to}${extension}`));
				} catch (error) {
					console.error(`Spaceless: could not rename ${file.path}`, error);
					new Notice(`Spaceless could not rename "${file.name}".`);
				} finally {
					this.current = null;
				}
			}
		};

		// What renameFile() uses. It updates the links of all renames at once, so that
		// Obsidian asks about them only once.
		await (app.fileManager as FileManager & LinkUpdater).runAsyncLinkUpdate(renameAll);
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

interface LinkUpdater {
	runAsyncLinkUpdate(callback: () => Promise<void>): Promise<void>;
}
