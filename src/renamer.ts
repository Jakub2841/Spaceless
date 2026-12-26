import { debounce, type FileManager, MarkdownView, normalizePath, Notice, type TAbstractFile } from 'obsidian';
import type SpacelessPlugin from './main';
import { baseName, deepestFirst, isTaken, isWithin, type PlannedRename, planRenames, planRestore } from './plan';
import { PreviewModal } from './previewModal';
import { TakenModal } from './takenModal';

/** Gives other code time to finish with a new file, such as inserting a link to a pasted image. */
const DELAY_MS = 500;

/** Places where Obsidian lets the user type a new name. */
const TITLE_EDITORS = '.inline-title, .view-header-title, .is-being-renamed *';

const LINKS_TEXT =
	'Links are updated too. If Obsidian asks about that, let it, or the links will break.';

/** What a rename means for the log of bulk renames. Automatic renames aren't logged. */
type RenameKind = 'automatic' | 'bulk' | 'undo' | 'restore';

/** Renames files and folders on disk, and keeps the display names up to date. */
export class Renamer {
	private readonly pending = new Set<TAbstractFile>();
	private readonly schedule = debounce(() => void this.run(), DELAY_MS, true);
	private running = false;
	private stopped = false;
	/** The rename Spaceless is doing right now. */
	private current: { item: PlannedRename; kind: RenameKind } | null = null;

	constructor(private readonly plugin: SpacelessPlugin) {}

	stop(): void {
		this.stopped = true;
		this.schedule.cancel();
	}

	onDelete(file: TAbstractFile): void {
		this.pending.delete(file);
		this.plugin.names.delete(file.path);
		this.plugin.batches.delete(file.path);
	}

	/** Renames a new file or folder automatically, after a short delay. */
	add(file: TAbstractFile): void {
		this.pending.add(file);
		this.schedule();
	}

	onRename(file: TAbstractFile, oldPath: string): void {
		const { names, batches, settings } = this.plugin;
		const current = this.current?.item.file === file ? this.current : null;
		// Read first, because moving forgets the entry of a file with a new name.
		const originalPath = names.getEntry(oldPath)?.originalPath ?? oldPath;
		names.move(oldPath, file.path);
		batches.move(oldPath, file.path, current !== null);
		// Excluded folders stay excluded when they, or a folder around them, get a new name.
		if (settings.excludedFolders.some((folder) => isWithin(folder, oldPath))) {
			settings.excludedFolders = settings.excludedFolders.map((folder) =>
				isWithin(folder, oldPath) ? file.path + folder.slice(oldPath.length) : folder,
			);
			void this.plugin.saveSettings();
		}
		if (current) {
			// Done, so another rename of this file is not ours.
			this.current = null;
			const { item, kind } = current;
			// A restored file has its original name on disk again, so there is nothing to remember.
			if (originalName(file, originalPath) !== item.to) names.set(file.path, item.displayName, originalPath);
			if (kind === 'bulk') batches.add(file.path, item.from);
			else if (kind === 'undo') batches.removeFromLast(file.path);
			else if (kind === 'restore') batches.forget(file.path);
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
			const plan = await this.resolveTaken(planRenames(files, baseName, this.plugin.settings));
			await this.rename(deepestFirst(plan), 'automatic');
		} finally {
			this.running = false;
			if (this.pending.size > 0) this.schedule();
		}
	}

	/**
	 * Renames everything that is already in the vault, after showing what will change.
	 * The first time the plugin runs in a vault, it offers this by itself.
	 */
	async renameExisting(firstRun = false): Promise<void> {
		const { app, names, batches, settings } = this.plugin;
		// Files that were renamed before start from their original name, so that they follow changed settings.
		const getDisplayName = (file: TAbstractFile) => names.get(file.path) ?? baseName(file);
		const planned = planRenames(app.vault.getAllLoadedFiles(), getDisplayName, settings);
		const plan = settings.onCollision === 'skip' ? planned.filter(({ taken }) => !taken) : planned;
		const kept = planned.length - plan.length;
		const keptText = kept > 0 ? ` ${kept} more will keep their name, because the new name is taken.` : '';
		if (plan.length === 0) {
			if (!firstRun) new Notice(`Spaceless found nothing to rename.${keptText}`);
			return;
		}

		const confirmed = await new PreviewModal(app, {
			title: 'Rename existing files and folders',
			description: `${plan.length} files and folders will be renamed.${keptText} ${LINKS_TEXT}${firstRun ? ' You can also do this later, or exclude folders first, in the settings.' : ''}`,
			confirmText: 'Rename',
			plan,
			getNote: ({ taken }) =>
				taken ? `name is taken${settings.onCollision === 'ask' ? ', you will be asked' : ''}` : '',
		}).confirm();
		if (!confirmed) return;
		await this.runBulk(async (progress) => {
			const resolved = await this.resolveTaken(plan);
			if (resolved.length > 0) batches.start();
			return this.rename(deepestFirst(resolved), 'bulk', progress);
		});
	}

	/** Undoes the last bulk rename. Running it again undoes the one before it. */
	async undoLastBulk(): Promise<void> {
		const { app, names, batches } = this.plugin;
		// In reverse, so that each step finds the vault as that rename left it.
		const files = [...batches.last()].reverse().flatMap(({ path, from }) => {
			const file = app.vault.getAbstractFileByPath(path);
			return file ? [{ file, to: from, displayName: names.get(path) ?? baseName(file) }] : [];
		});
		await this.restore('Undo last bulk rename', files.length, planRestore(files), 'undo');
	}

	/** Gives everything Spaceless renamed its original name back. */
	async restoreAll(): Promise<void> {
		const { app, names } = this.plugin;
		const files = names.entries().flatMap(([path, { displayName, originalPath }]) => {
			const file = app.vault.getAbstractFileByPath(path);
			return file ? [{ file, to: originalName(file, originalPath), displayName }] : [];
		});
		await this.restore('Restore all original names', files.length, deepestFirst(planRestore(files)), 'restore');
	}

	/** Shows the plan and carries it out. `total` also counts the files that were left out of it. */
	private async restore(title: string, total: number, plan: PlannedRename[], kind: RenameKind): Promise<void> {
		const kept = total - plan.length;
		const keptText = kept > 0 ? ` ${kept} more will keep their name, because the old name is taken.` : '';
		if (plan.length === 0) {
			new Notice(`Spaceless found nothing to restore.${keptText}`);
			return;
		}

		const confirmed = await new PreviewModal(this.plugin.app, {
			title,
			description: `${plan.length} files and folders will get their old name back.${keptText} ${LINKS_TEXT}`,
			confirmText: 'Restore',
			plan,
		}).confirm();
		if (confirmed) await this.runBulk((progress) => this.rename(plan, kind, progress));
	}

	/** Keeps bulk and automatic renames from running at the same time. */
	private async runBulk(rename: (progress: Notice) => Promise<number>): Promise<void> {
		if (this.running) {
			new Notice('Spaceless is still renaming other files. Try again in a moment.');
			return;
		}
		this.running = true;
		// One message that keeps counting, and stays until everything is done.
		const progress = new Notice('Spaceless is renaming…', 0);
		try {
			const count = await rename(progress);
			new Notice(`Spaceless renamed ${count} files and folders.`);
		} finally {
			progress.hide();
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
				const answer = await new TakenModal(plugin.app, from, to).ask();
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

	/** The new name can be taken since the plan was made. Returns null when the file keeps its name. */
	private async recheckTaken(item: PlannedRename, kind: RenameKind): Promise<PlannedRename | null> {
		const { file, from, to, displayName } = item;
		if (!isTaken(file, to + file.name.slice(from.length))) return item;
		if (kind === 'undo' || kind === 'restore') {
			new Notice(`Spaceless kept "${file.name}", because its old name is taken.`);
			return null;
		}
		const [resolved] = await this.resolveTaken(planRenames([file], () => displayName, this.plugin.settings));
		return resolved ?? null;
	}

	/** Renames in the order of the plan, and returns how many were renamed. */
	private async rename(plan: PlannedRename[], kind: RenameKind, progress?: Notice): Promise<number> {
		let count = 0;
		if (plan.length === 0) return count;
		const { app } = this.plugin;
		await this.saveOpenNotes();

		const renameAll = async () => {
			for (const [done, planned] of plan.entries()) {
				const { file, from } = planned;
				if (this.stopped) break;
				progress?.setMessage(`Spaceless is renaming: ${done} done / ${plan.length - done} left`);
				// The file can be renamed or deleted since the plan was made.
				if (app.vault.getAbstractFileByPath(file.path) !== file || baseName(file) !== from) continue;
				const item = await this.recheckTaken(planned, kind);
				if (!item) continue;
				const { to } = item;
				this.current = { item, kind };
				try {
					const extension = file.name.slice(from.length);
					// Fails when something else has this name, so it never overwrites.
					await this.renameOnDisk(file, normalizePath(`${file.parent?.path ?? ''}/${to}${extension}`));
					count++;
				} catch (error) {
					console.error(`Spaceless: could not rename ${file.path}`, error);
					new Notice(`Spaceless could not rename "${file.name}".`);
				} finally {
					this.current = null;
				}
			}
			progress?.setMessage('Spaceless is updating links…');
		};
		// What renameFile() uses itself. Called once for all files, so that Obsidian asks
		// about links and reports them once, instead of once for every file.
		const fileManager = app.fileManager as FileManager & LinkUpdater;
		// While Obsidian is moving other files, it returns before it has called renameAll().
		let markDone = () => {};
		const done = new Promise<void>((resolve) => (markDone = resolve));
		await fileManager.runAsyncLinkUpdate(() => renameAll().finally(markDone));
		await done;
		return count;
	}

	/**
	 * Windows refuses to rename a folder while a file in it is open, which happens
	 * when Obsidian is still reading the files that were just renamed. So try again.
	 */
	private async renameOnDisk(file: TAbstractFile, newPath: string): Promise<void> {
		for (let attempt = 1; ; attempt++) {
			try {
				await this.plugin.app.vault.rename(file, newPath);
				return;
			} catch (error) {
				const { code } = error as { code?: string };
				if (!['EPERM', 'EBUSY', 'EACCES'].includes(code ?? '') || attempt === 20) throw error;
				await sleep(250);
			}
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

/** The name in `originalPath` without the extension, which never changes. */
function originalName(file: TAbstractFile, originalPath: string): string {
	const extension = file.name.slice(baseName(file).length);
	return originalPath.slice(originalPath.lastIndexOf('/') + 1, originalPath.length - extension.length);
}

interface LinkUpdater {
	runAsyncLinkUpdate(callback: () => Promise<void>): Promise<void>;
}
