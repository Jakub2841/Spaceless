import { type App, debounce, type FileManager, type MetadataCache, type Plugin, type TFile } from 'obsidian';
import { type GetDisplayName, patchAfter, patchMethod } from './display';

// Makes [[My Note]] find My_Note.md. Obsidian has no API for this, so it relies on
// internals. When they are missing, such links simply stay unresolved.

interface LinkCache extends MetadataCache {
	getLinkpathDest(linkpath: string, sourcePath: string): TFile[];
	queueFileForLinkResolution(file: TFile): void;
}

interface LinkUpdate {
	sourceFile: TFile;
	reference: { link: string };
	resolvedFile: TFile;
	/** The files the link could mean before the rename. */
	resolvedPaths: string[];
}

interface LinkUpdater extends FileManager {
	updateAllLinks(updates: LinkUpdate[]): Promise<void>;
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
export function resolveShownNames(plugin: Plugin, shownNames: ShownNames, isNew: (file: TFile) => boolean): () => void {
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
