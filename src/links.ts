import { type App, debounce, type FileManager, type MetadataCache, type Plugin, type TFile } from 'obsidian';
import { type GetDisplayName, patchAfter, patchMethod, toDisplayPath } from './display';
import { escapeForTable, type FilePath, isInTable, keepText, repairText } from './linkText';

// Makes [[My Note]] find My_Note.md, and keeps the text of links readable. Obsidian has
// no API for this, so it relies on internals. When they are missing, such links simply
// stay unresolved or show the name on disk.

interface LinkCache extends MetadataCache {
	getLinkpathDest(linkpath: string, sourcePath: string): TFile[];
	queueFileForLinkResolution(file: TFile): void;
	/** Keyed by the path of the note or canvas with the links. */
	updateInternalLinks(changes: LinkChanges): Promise<void>;
	iterateAllRefs(callback: (path: string, reference: Reference) => void): void;
	onCleanCache(callback: () => void): void;
}

/** A link as Obsidian found it in a note. */
interface Reference {
	link: string;
	original: string;
	/** Links in properties don't have it. */
	position?: { start: { offset: number } };
}

interface LinkChange {
	sourcePath: string;
	reference: Reference;
	/** The new link. */
	change: string;
}

/** Obsidian uses its own kind of map, with these methods. */
type LinkChanges = Pick<Map<string, LinkChange[]>, 'keys' | 'get'>;

interface LinkUpdate {
	sourceFile: TFile;
	reference: Reference;
	resolvedFile: TFile;
	/** The files the link could mean before the rename. */
	resolvedPaths: string[];
}

interface LinkUpdater extends FileManager {
	updateAllLinks(updates: LinkUpdate[]): Promise<void>;
	runAsyncLinkUpdate(rename: (updates: LinkUpdate[]) => Promise<void>): Promise<void>;
}

const withoutMd = (path: string) => path.replace(/\.md$/, '');

/** Whether the link is written with the names on disk, given where the file was. */
export function usesDiskName(linkpath: string, path: string): boolean {
	const link = withoutMd(linkpath.toLowerCase()).replace(/^(\.{0,2}\/)+/, '');
	return `/${withoutMd(path.toLowerCase())}`.endsWith(`/${link}`);
}

/** Finds files by the names Obsidian shows. */
export class ShownNames {
	private files = new Map<string, TFile[]>();

	constructor(
		private readonly app: App,
		private readonly getDisplayName: GetDisplayName,
		private readonly isRenamed: (path: string) => boolean,
	) {}

	rebuild(): void {
		this.files = new Map();
		for (const file of this.app.vault.getFiles()) {
			const name = this.getName(file);
			const others = this.files.get(name);
			if (others) others.push(file);
			else this.files.set(name, [file]);
		}
	}

	/** Best match first, in the order Obsidian uses: files in the folder of the link, then short paths. */
	find(linkpath: string, sourcePath: string): TFile[] {
		const { vault } = this.app;
		// Links in files outside the vault can't point into it.
		if (sourcePath && !vault.getFileByPath(sourcePath)) return [];
		const folder = sourcePath.toLowerCase().split('/').slice(0, -1);
		let parts = withoutMd(linkpath.toLowerCase()).split('/');
		const isWhole = ['', '.', '..'].includes(parts[0] ?? '');
		if (isWhole) {
			const start = parts[0] === '' ? [] : folder;
			parts = parts.reduce((path, part) => (part === '..' ? path.slice(0, -1) : part === '.' || part === '' ? path : [...path, part]), start);
		}
		const inFolder = (file: TFile) => folder.every((part, i) => file.path.toLowerCase().split('/')[i] === part);
		return (this.files.get(parts[parts.length - 1] ?? '') ?? [])
			.filter((file) => vault.getFileByPath(file.path) === file && this.matches(file, parts, isWhole))
			.sort(
				(a, b) =>
					Number(inFolder(b)) - Number(inFolder(a)) ||
					// My_Note_1 that was called "My Note" goes before a My_Note that never was.
					Number(this.isRenamed(b.path)) - Number(this.isRenamed(a.path)) ||
					a.path.length - b.path.length,
			);
	}

	private getName({ path, basename, extension }: TFile): string {
		const name = this.getDisplayName(path, basename).toLowerCase();
		return extension === 'md' ? name : `${name}.${extension}`;
	}

	private matches(file: TFile, parts: string[], isWhole: boolean): boolean {
		// The list can be a little behind, so the name is checked again too.
		if (this.getName(file) !== parts[parts.length - 1]) return false;
		const folders = file.path.split('/').slice(0, -1);
		const wanted = parts.slice(0, -1);
		const skipped = folders.length - wanted.length;
		if (isWhole ? skipped !== 0 : skipped < 0) return false;
		return wanted.every((part, i) => {
			const name = folders[skipped + i] ?? '';
			const path = folders.slice(0, skipped + i + 1).join('/');
			return part === name.toLowerCase() || part === this.getDisplayName(path, name).toLowerCase();
		});
	}
}

/** Returns a function to call after names have changed. */
export function resolveShownNames(plugin: Plugin, shownNames: ShownNames, getDisplayName: GetDisplayName, isNew: (file: TFile) => boolean): () => void {
	const { app } = plugin;
	const cache = app.metadataCache as LinkCache;
	const fileManager = app.fileManager as LinkUpdater;
	// Without the second one, links would no longer be updated after a rename.
	if (!cache.getLinkpathDest || !cache.queueFileForLinkResolution || !fileManager.updateAllLinks) return () => {};

	/** Files with links that were found by their shown name. */
	const sources = new Set<string>();
	let onlyDiskNames = false;

	/** Lets Obsidian resolve the links in these files again. */
	const resolveAgain = (paths: Iterable<string>) => {
		for (const path of paths) {
			const file = app.vault.getFileByPath(path);
			if (file) cache.queueFileForLinkResolution(file);
		}
	};

	patchAfter(
		plugin,
		cache,
		'getLinkpathDest',
		(_, found, [linkpath, sourcePath]) => {
			if (onlyDiskNames || !linkpath || !found.every(isNew)) return found;
			// Other plugins can leave out the source.
			const source = (sourcePath as string | undefined) ?? '';
			// A new My Note must not take over the links to an older My_Note before it is renamed.
			const files = shownNames.find(linkpath, source).filter((file) => found.length === 0 || !isNew(file));
			if (files.length === 0) return found;
			sources.add(source);
			return files;
		},
		// Also runs when the plugin unloads, so that these links are unresolved again.
		() => resolveAgain(sources),
	);

	// After a rename, Obsidian updates the links that no longer find their file. By its
	// shown name a renamed file is still found, and then links would keep the old name.
	const texts = new LinkTexts(app, getDisplayName);
	patchMethod(plugin, fileManager, 'updateAllLinks', (_, updateAllLinks, [updates]) => {
		const needed = updates.filter(({ sourceFile, reference, resolvedFile, resolvedPaths }) => {
			const linkpath = reference.link.split('#')[0] ?? '';
			// Links typed with the shown name stay as they were typed, while they work.
			return (
				resolvedPaths.some((path) => usesDiskName(linkpath, path)) ||
				shownNames.find(linkpath, sourceFile.path)[0] !== resolvedFile
			);
		});
		onlyDiskNames = true;
		try {
			// Links are compared before its first await.
			return updateAllLinks(needed);
		} finally {
			onlyDiskNames = false;
		}
	});

	if (typeof fileManager.runAsyncLinkUpdate === 'function' && typeof cache.updateInternalLinks === 'function') {
		patchMethod(plugin, fileManager, 'runAsyncLinkUpdate', (_, runAsyncLinkUpdate, [rename]) =>
			runAsyncLinkUpdate((updates) => {
				texts.remember(updates);
				return rename(updates);
			}),
		);
		patchMethod(plugin, cache, 'updateInternalLinks', async (_, updateInternalLinks, [changes]) => {
			onlyDiskNames = true;
			try {
				texts.keep(changes);
			} finally {
				onlyDiskNames = false;
			}
			await escapeInTables(app, changes);
			return updateInternalLinks(changes);
		});
	}

	const refresh = debounce(
		() => {
			shownNames.rebuild();
			const changed = new Set(sources);
			sources.clear();
			for (const [path, links] of Object.entries(cache.unresolvedLinks)) {
				if (Object.keys(links).some((link) => shownNames.find(link, path).length > 0)) changed.add(path);
			}
			resolveAgain(changed);
		},
		100,
		true,
	);
	plugin.register(() => refresh.cancel());
	return refresh;
}

/** Keeps what links read as when Obsidian updates them after a rename. */
class LinkTexts {
	/** The paths before the rename. Notes with the same contents share their references. */
	private readonly before = new WeakMap<Reference, Map<TFile, FilePath>>();
	private readonly files = new WeakMap<FilePath, TFile>();

	constructor(
		private readonly app: App,
		private readonly getDisplayName: GetDisplayName,
	) {}

	remember(updates: LinkUpdate[]): void {
		const paths = new Map<TFile, FilePath>();
		for (const { sourceFile, reference, resolvedFile } of updates) {
			let path = paths.get(resolvedFile);
			if (!path) paths.set(resolvedFile, (path = this.getPath(resolvedFile)));
			let sources = this.before.get(reference);
			if (!sources) this.before.set(reference, (sources = new Map<TFile, FilePath>()));
			sources.set(sourceFile, path);
			this.files.set(path, resolvedFile);
		}
	}

	keep(changes: LinkChanges): void {
		const cache = this.app.metadataCache as LinkCache;
		for (const sourcePath of changes.keys()) {
			const source = this.app.vault.getFileByPath(sourcePath);
			for (const item of changes.get(sourcePath) ?? []) {
				const before = source && this.before.get(item.reference)?.get(source);
				const file = before && this.files.get(before);
				if (!file) continue;
				const findsFile = (linkpath: string) => cache.getLinkpathDest(linkpath, sourcePath)[0] === file;
				item.change = keepText(item.reference.original, item.change, before, this.getPath(file), findsFile);
			}
		}
	}

	private getPath(file: TFile): FilePath {
		return { disk: file.path, shown: toDisplayPath(file, this.getDisplayName) };
	}
}

async function escapeInTables({ vault }: App, changes: LinkChanges): Promise<void> {
	for (const path of changes.keys()) {
		const added = (changes.get(path) ?? []).filter(({ reference, change }) => reference.position && escapeForTable(change) !== change);
		const file = vault.getFileByPath(path);
		if (added.length === 0 || !file) continue;
		const contents = await vault.cachedRead(file);
		const notes = file.extension === 'canvas' ? getCanvasTexts(contents) : [contents];
		for (const item of added) {
			const { original, position } = item.reference;
			const offset = position?.start.offset ?? 0;
			if (notes.some((note) => note.startsWith(original, offset) && isInTable(note, offset))) item.change = escapeForTable(item.change);
		}
	}
}

/** The positions of links in a canvas are those in the text of their card. */
function getCanvasTexts(contents: string): string[] {
	try {
		const { nodes } = JSON.parse(contents) as { nodes?: { text?: string }[] };
		return (nodes ?? []).flatMap(({ text }) => (text ? [text] : []));
	} catch {
		return [];
	}
}

/** Finds the links that show a name on disk. `isIncluded` is asked about the notes they are in. */
export function findRepairs(app: App, getDisplayName: GetDisplayName, isIncluded: (file: TFile) => boolean): Map<string, LinkChange[]> {
	const repairs = new Map<string, LinkChange[]>();
	const cache = app.metadataCache as LinkCache;
	if (!cache.iterateAllRefs || !cache.updateInternalLinks || !cache.onCleanCache) return repairs;
	cache.iterateAllRefs((sourcePath, reference) => {
		const source = app.vault.getFileByPath(sourcePath);
		const linkpath = reference.link.split('#')[0];
		if (!source || !linkpath || !isIncluded(source)) return;
		const file = cache.getLinkpathDest(linkpath, sourcePath)[0];
		if (!file) return;
		const change = repairText(reference.original, { disk: file.path, shown: toDisplayPath(file, getDisplayName) });
		if (change === null) return;
		const others = repairs.get(sourcePath);
		if (others) others.push({ sourcePath, reference, change });
		else repairs.set(sourcePath, [{ sourcePath, reference, change }]);
	});
	return repairs;
}

/** Repairs the links that `find` returns, and returns how many there were. */
export async function repairLinks(app: App, find: () => Map<string, LinkChange[]>): Promise<number> {
	const cache = app.metadataCache as LinkCache;
	// The positions of the links must match what is in the notes now.
	await new Promise<void>((resolve) => cache.onCleanCache(resolve));
	const repairs = find();
	await cache.updateInternalLinks(repairs);
	return [...repairs.values()].reduce((count, links) => count + links.length, 0);
}
