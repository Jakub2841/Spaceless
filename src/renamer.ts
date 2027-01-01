import { debounce, type FileManager, MarkdownView, normalizePath, Notice, type TAbstractFile } from 'obsidian';
import { Capitals } from './capitals';
import { findRepairs, repairLinks } from './links';
import type SpacelessPlugin from './main';
import { followInObsidianSettings, isDailyNote } from './obsidianSettings';
import { baseName, deepestFirst, isExcluded, isTaken, isWithin, type PlannedRename, planRenames, planRestore } from './plan';
import { countLinks, PreviewModal } from './previewModal';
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
	/** The new files that are being renamed right now. */
	private renamingNew: TAbstractFile[] = [];
	private readonly schedule = debounce(() => void this.run(), DELAY_MS, true);
	private running = false;
	private stopped = false;
	private work: Promise<unknown> = Promise.resolve();
	/** The rename Spaceless is doing right now. */
	private current: { item: PlannedRename; kind: RenameKind; detour?: Detour } | null = null;
	private readonly capitals: Capitals;

	constructor(private readonly plugin: SpacelessPlugin) {
		this.capitals = new Capitals(plugin);
	}

	stop(): void {
		this.stopped = true;
		this.schedule.cancel();
	}

	/** For when Obsidian closes: finishes the current file and the links. */
	async finish(): Promise<void> {
		this.stop();
		// Obsidian can be waiting for an answer about links, so don't wait forever.
		await Promise.race([this.work, sleep(10_000)]);
	}

	/** Whether this file still has a name with spaces only because it is about to be renamed. */
	isNew(file: TAbstractFile): boolean {
		return this.pending.has(file) || this.renamingNew.includes(file);
	}

	onDelete(file: TAbstractFile): void {
		this.pending.delete(file);
		this.plugin.names.delete(file.path);
		this.plugin.batches.delete(file.path);
	}

	/** Renames a new file or folder automatically, after a short delay. */
	add(file: TAbstractFile): void {
		if (!this.plugin.onboarded) return;
		this.pending.add(file);
		this.schedule();
	}

	onRename(file: TAbstractFile, oldPath: string): void {
		const { names, batches, settings } = this.plugin;
		const current = this.current?.item.file === file ? this.current : null;
		if (current?.detour) {
			const { from, via } = current.detour;
			// Not at its new name yet, or back at the old one.
			if (file.path === via || file.path === from) return;
			oldPath = from;
		}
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
			followInObsidianSettings(this.plugin.app, oldPath, file.path, item.taken);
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
			const files = [...this.pending].filter((file) => !isDailyNote(this.plugin.app, file));
			this.renamingNew = files;
			this.pending.clear();
			const plan = await this.resolveTaken(planRenames(files, baseName, this.plugin.settings));
			await this.rename(deepestFirst(plan), 'automatic');
		} finally {
			this.renamingNew = [];
			this.running = false;
			if (this.pending.size > 0) this.schedule();
		}
	}

	/**
	 * Renames everything that is already in the vault, after showing what will change.
	 * `repair` also offers to change links that show a name on disk.
	 */
	async renameExisting(repair: boolean): Promise<void> {
		const { app, names, batches, settings } = this.plugin;
		// Files that were renamed before start from their original name, so that they follow changed settings.
		const getDisplayName = (file: TAbstractFile) => names.get(file.path) ?? baseName(file);
		const files = app.vault.getAllLoadedFiles().filter((file) => !isDailyNote(app, file));
		const planned = planRenames(files, getDisplayName, settings);
		const plan = settings.onCollision === 'skip' ? planned.filter(({ taken }) => !taken) : planned;
		const kept = planned.length - plan.length;
		const keptText = kept > 0 ? ` ${kept} more will keep their name, because the new name is taken.` : '';
		const findLinks = () => findRepairs(app, this.plugin.getDisplayName, (file) => !isExcluded(file, settings));
		const links = repair ? [...findLinks().values()].flat() : [];
		if (plan.length === 0 && links.length === 0) {
			new Notice(`Spaceless found nothing to rename.${keptText}`);
			return;
		}

		const modal = new PreviewModal(app, {
			title: plan.length > 0 ? 'Rename files and folders' : 'Repair links',
			description:
				plan.length > 0
					? `${plan.length} files and folders will be renamed.${keptText} ${LINKS_TEXT}`
					: `All files and folders already have the right name.${keptText}`,
			confirmText: plan.length > 0 ? 'Rename' : 'Repair links',
			plan,
			links: links.map(({ sourcePath, reference, change }) => ({ path: sourcePath, from: reference.original, to: change })),
			getNote: ({ taken }) =>
				taken ? `name is taken${settings.onCollision === 'ask' ? ', you will be asked' : ''}` : '',
		});
		if (!(await modal.confirm())) return;
		await this.runBulk(async (progress) => {
			// Before the renames, so that it does what the preview showed.
			if (links.length > 0 && modal.withLinks) {
				progress.setMessage('Spaceless is repairing links…');
				await this.saveOpenNotes();
				const count = await repairLinks(app, findLinks);
				new Notice(`Spaceless repaired ${countLinks(count)}.`);
			}
			if (plan.length === 0) return null;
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

	/** Keeps bulk and automatic renames from running at the same time. `rename` returns `null` when there was nothing to rename. */
	private async runBulk(rename: (progress: Notice) => Promise<number | null>): Promise<void> {
		if (this.running) {
			new Notice('Spaceless is still renaming other files. Try again in a moment.');
			return;
		}
		this.running = true;
		// One message that keeps counting, and stays until everything is done.
		const progress = new Notice('Spaceless is renaming…', 0);
		try {
			const count = await rename(progress);
			if (count !== null) new Notice(`Spaceless renamed ${count} files and folders.`);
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
	private rename(plan: PlannedRename[], kind: RenameKind, progress?: Notice): Promise<number> {
		const work = this.renameInOrder(plan, kind, progress);
		this.work = work.catch(() => {});
		return work;
	}

	private async renameInOrder(plan: PlannedRename[], kind: RenameKind, progress?: Notice): Promise<number> {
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
					await this.renameOrDetour(file, normalizePath(`${file.parent?.path ?? ''}/${to}${extension}`));
					count++;
				} catch (error) {
					console.error(`Spaceless: could not rename ${file.path}`, error);
					if (!this.stopped) new Notice(`Spaceless could not rename "${file.name}".`);
				} finally {
					this.current = null;
				}
			}
			progress?.setMessage('Spaceless is updating links…');
		};
		// What renameFile() uses itself. Called once for all files, so that Obsidian asks
		// about links and reports them once, instead of once for every file.
		const fileManager = app.fileManager as FileManager & Partial<LinkUpdater>;
		if (!fileManager.runAsyncLinkUpdate) {
			// Renaming without it would break links.
			new Notice('Spaceless can\'t rename files in this version of Obsidian. Please check for an update of Spaceless.');
			return 0;
		}
		// While Obsidian is moving other files, it returns before it has called renameAll().
		let markDone = () => {};
		const done = new Promise<void>((resolve) => (markDone = resolve));
		let started: Promise<void> | null = null;
		const start = () => (started ??= renameAll().finally(markDone));
		await fileManager.runAsyncLinkUpdate(start);
		// It forgets what is waiting when moving the other files fails, so ask again.
		while (!started) {
			await Promise.race([done, sleep(5000)]);
			if (!started) await fileManager.runAsyncLinkUpdate(start);
		}
		await done;
		return count;
	}

	/** When storage ignores capitals, `Note` can only become `note` through a temporary name. */
	private async renameOrDetour(file: TAbstractFile, newPath: string): Promise<void> {
		const from = file.path;
		if (!this.current || !(await this.capitals.isSameFile(from, newPath))) {
			await this.renameOnDisk(file, newPath);
			return;
		}
		const via = await this.freePath(file, newPath);
		this.current.detour = { from, via };
		this.capitals.ignoreOldNames();
		await this.renameOnDisk(file, via);
		try {
			await this.renameOnDisk(file, newPath);
		} catch (error) {
			await this.renameOnDisk(file, from);
			throw error;
		}
	}

	/** A path next to `path` that nothing uses, with the same extension. */
	private async freePath(file: TAbstractFile, path: string): Promise<string> {
		const extension = file.name.slice(baseName(file).length);
		const start = path.slice(0, path.length - extension.length);
		for (let number = 1; ; number++) {
			const free = `${start}_renaming_${number}${extension}`;
			if (!(await this.plugin.app.vault.adapter.exists(free))) return free;
		}
	}

	/**
	 * Windows refuses to rename a folder while a file in it is open, which happens
	 * when Obsidian is still reading the files that were just renamed. So try again.
	 */
	private async renameOnDisk(file: TAbstractFile, newPath: string): Promise<void> {
		const oldPath = file.path;
		for (let attempt = 1; ; attempt++) {
			try {
				await this.plugin.app.vault.rename(file, newPath);
				// Once the plugin is off, it no longer hears about renames.
				if (this.stopped && this.current?.item.file === file) this.onRename(file, oldPath);
				return;
			} catch (error) {
				const { code } = error as { code?: string };
				if (!['EPERM', 'EBUSY', 'EACCES'].includes(code ?? '') || attempt === 20 || this.stopped) throw error;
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

/** A rename that goes through the temporary path `via`. */
interface Detour {
	from: string;
	via: string;
}

interface LinkUpdater {
	runAsyncLinkUpdate(callback: () => Promise<void>): Promise<void>;
}
