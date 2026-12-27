import {
	type App,
	type Editor,
	type EditorPosition,
	type Events,
	type FileManager,
	type MenuItem,
	type Plugin,
	prepareFuzzySearch,
	type SearchResult,
	type TAbstractFile,
	type TFile,
	type View,
	type WorkspaceLeaf,
} from 'obsidian';

// Obsidian has no API for changing displayed names, so this file relies on
// internals. When they are missing, names simply keep their underscores.

interface ExplorerView extends View {
	fileItems?: Record<string, ExplorerItem>;
	fileBeingRenamed?: TAbstractFile | null;
	startRenameFile(file: TAbstractFile): Promise<void>;
	/** The rename box. */
	rename?: { opts: { onSave?: (item: ExplorerItem, name: string) => Promise<string> } };
}

interface ExplorerItem {
	file: TAbstractFile;
	selfEl: HTMLElement;
	innerEl: HTMLElement;
	getTitle(): string;
	updateTitle(): void;
}

interface GraphNode {
	/** The vault path, for nodes that are files. */
	id: string;
	/** '' for notes, or 'focused', 'attachment', 'tag' or 'unresolved'. */
	type: string;
	/** The drawn label, once the node is on screen. */
	text: { text: string } | null;
	getDisplayText(): string;
}

interface GraphRenderer {
	nodes: GraphNode[];
	setData(data: unknown): void;
	/** Requests a redraw. */
	changed(): void;
}

interface Leaf extends WorkspaceLeaf {
	group?: string | null;
	pinned?: boolean;
	updateHeader(): void;
	getHistoryState(): { title: string };
}

interface TitledView extends View {
	file?: TFile | null;
	/** The folders before the title in the view header. */
	titleParentEl?: HTMLElement;
	/** The title in the view header. */
	titleEl?: HTMLElement;
	/** The title above a note. */
	inlineTitleEl?: HTMLElement;
}

/** Returns the name to show for the vault path, given the name Obsidian would show. */
export type GetDisplayName = (path: string, name: string) => string;

/**
 * Returns the name to show while the user edits it. Obsidian renames the file to
 * the edited text, so when that is still this name, it must get the disk name.
 */
export type GetEditName = (file: TAbstractFile) => string;

function isSameName(text: string, name: string): boolean {
	// A space typed at the end of an editable element can be a non-breaking one.
	return text.replace(/\u00a0/g, ' ').trim() === name.trim();
}

/** Replaces `target[method]`, and puts it back when the plugin unloads. */
export function patchMethod<K extends string | symbol, T extends Record<K, (...args: never[]) => unknown>>(
	plugin: Pick<Plugin, 'register'>,
	target: T,
	method: K,
	replace: (self: T, original: (...args: Parameters<T[K]>) => ReturnType<T[K]>, args: Parameters<T[K]>) => ReturnType<T[K]>,
): void {
	const original = target[method];
	let active = true;
	const replacement = function (this: T, ...args: Parameters<T[K]>) {
		const callOriginal = (...given: Parameters<T[K]>) => original.apply(this, given) as ReturnType<T[K]>;
		return active ? replace(this, callOriginal, args) : callOriginal(...args);
	} as T[K];
	target[method] = replacement;

	plugin.register(() => {
		active = false;
		// Another plugin may have wrapped ours since; then leave its wrapper in place.
		if (target[method] === replacement) target[method] = original;
	});
}

/**
 * Runs `callback` after every call to `target[method]`; what it returns becomes
 * the result. Undone when the plugin unloads. `refresh` redraws what is already
 * on screen, and runs after both patching and undoing.
 */
export function patchAfter<K extends string | symbol, T extends Record<K, (...args: never[]) => unknown>>(
	plugin: Pick<Plugin, 'register'>,
	target: T,
	method: K,
	callback: (self: T, result: ReturnType<T[K]>, args: Parameters<T[K]>) => ReturnType<T[K]>,
	refresh: () => void,
): void {
	const original = target[method];
	let active = true;
	const replacement = function (this: T, ...args: never[]) {
		const result = original.apply(this, args) as ReturnType<T[K]>;
		return active ? callback(this, result, args as Parameters<T[K]>) : result;
	} as T[K];
	target[method] = replacement;
	refresh();

	plugin.register(() => {
		active = false;
		// Another plugin may have wrapped ours since; then leave its wrapper in place.
		if (target[method] === replacement) target[method] = original;
		refresh();
	});
}

/** Tries `patch` until it succeeds, since views can be opened or loaded later. */
function patchWhenAvailable(plugin: Plugin, patch: () => boolean): void {
	const { workspace } = plugin.app;
	let patched = false;
	const attempt = () => {
		patched ||= patch();
	};
	workspace.onLayoutReady(attempt);
	plugin.registerEvent(workspace.on('layout-change', attempt));
}

function getExplorerItems(app: App): ExplorerItem[] {
	return app.workspace.getLeavesOfType('file-explorer').flatMap((leaf) => {
		const { fileItems } = leaf.view as ExplorerView;
		return Object.values(fileItems ?? {});
	});
}

function redrawExplorer(app: App): void {
	for (const item of getExplorerItems(app)) {
		// Redrawing would throw away what the user is typing.
		if (!item.selfEl.hasClass('is-being-renamed')) item.updateTitle();
	}
}

/** The class shared by file and folder items is the last one defining updateTitle. */
function findBasePrototype(item: ExplorerItem): ExplorerItem | null {
	let found: ExplorerItem | null = null;
	let proto = Object.getPrototypeOf(item) as ExplorerItem | null;
	while (proto) {
		if (Object.hasOwn(proto, 'updateTitle')) found = proto;
		proto = Object.getPrototypeOf(proto) as ExplorerItem | null;
	}
	return found;
}

/**
 * Only the drawn label changes. getTitle() must keep returning the disk name,
 * because Obsidian also uses it for sorting and renaming.
 */
export function showSpacesInExplorer(plugin: Plugin, getDisplayName: GetDisplayName): void {
	patchWhenAvailable(plugin, () => {
		const item = getExplorerItems(plugin.app)[0];
		const base = item && findBasePrototype(item);
		if (!base) return false;

		patchAfter(
			plugin,
			base,
			'updateTitle',
			({ file, innerEl }) => {
				// The root item shows the vault name, which is not ours to change.
				if (file.path !== '/') innerEl.textContent = getDisplayName(file.path, innerEl.textContent ?? '');
			},
			() => redrawExplorer(plugin.app),
		);
		return true;
	});
}

/** Fills the rename box of the file explorer with the shown name. */
export function editSpacesInExplorer(plugin: Plugin, getEditName: GetEditName): void {
	const wrapped = new WeakSet<ExplorerView>();
	/** Returns false when this Obsidian version saves in a way we don't know. */
	const wrapSave = (view: ExplorerView): boolean => {
		if (wrapped.has(view)) return true;
		const opts = view.rename?.opts;
		const original = opts?.onSave;
		if (!opts || !original) return false;
		opts.onSave = (item, name) => original.call(opts, item, isSameName(name, getEditName(item.file)) ? item.getTitle() : name);
		wrapped.add(view);
		plugin.register(() => (opts.onSave = original));
		return true;
	};

	patchWhenAvailable(plugin, () => {
		const view = plugin.app.workspace.getLeavesOfType('file-explorer')[0]?.view as ExplorerView | undefined;
		if (!view?.startRenameFile) return false;
		patchAfter(
			plugin,
			Object.getPrototypeOf(view) as ExplorerView,
			'startRenameFile',
			async (self, started) => {
				await started;
				const file = self.fileBeingRenamed;
				const item = file && self.fileItems?.[file.path];
				if (!item || !wrapSave(self)) return;
				item.innerEl.textContent = getEditName(file);
				item.innerEl.win.getSelection()?.selectAllChildren(item.innerEl);
			},
			() => {},
		);
		return true;
	});
}

/** Fills the window that asks for a new name, such as "Rename" in the menu of a tab, with the shown name. */
export function editSpacesInRenameWindow(plugin: Plugin, getEditName: GetEditName): void {
	const fileManager = plugin.app.fileManager as FileManager & { promptForFileRename?(file: TFile): Promise<void> };
	if (!fileManager.promptForFileRename) return;
	patchAfter(
		plugin,
		fileManager as FileManager & { promptForFileRename(file: TFile): Promise<void> },
		'promptForFileRename',
		(_, opened, [file]) => {
			const modalEl = [...activeDocument.querySelectorAll<HTMLElement>('.mod-file-rename')].pop();
			const input = modalEl?.querySelector('textarea');
			if (!modalEl || !input || input.value !== file.basename) return opened;
			input.value = getEditName(file);
			input.select();
			const useDiskName = () => {
				if (isSameName(input.value, getEditName(file))) input.value = file.basename;
			};
			// Capturing, to run before Obsidian reads the text.
			modalEl.addEventListener('keypress', ({ key }) => key === 'Enter' && useDiskName(), { capture: true });
			modalEl.addEventListener('click', ({ target }) => (target as HTMLElement).closest('.mod-cta') && useDiskName(), {
				capture: true,
			});
			return opened;
		},
		() => {},
	);
}

function getGraphRenderers(app: App): GraphRenderer[] {
	return ['graph', 'localgraph']
		.flatMap((type) => app.workspace.getLeavesOfType(type))
		.map((leaf) => (leaf.view as { renderer?: GraphRenderer }).renderer)
		.filter((renderer) => renderer !== undefined);
}

function redrawGraphs(app: App): void {
	for (const renderer of getGraphRenderers(app)) {
		for (const node of renderer.nodes) {
			if (node.text) node.text.text = node.getDisplayText();
		}
		renderer.changed();
	}
}

export function showSpacesInGraph(plugin: Plugin, getDisplayName: GetDisplayName): void {
	let nodesPatched = false;
	const patchNodes = () => {
		const node = getGraphRenderers(plugin.app).flatMap((renderer) => renderer.nodes)[0];
		if (nodesPatched || !node) return;
		nodesPatched = true;
		patchAfter(
			plugin,
			Object.getPrototypeOf(node) as GraphNode,
			'getDisplayText',
			// Tags and links to missing notes are not files, so they keep their text.
			({ type, id }, label) => (type === 'tag' || type === 'unresolved' ? label : getDisplayName(id, label)),
			() => redrawGraphs(plugin.app),
		);
	};

	// A graph opens empty and gets its nodes through setData, so wait for that.
	patchWhenAvailable(plugin, () => {
		const renderer = getGraphRenderers(plugin.app)[0];
		if (!renderer) return false;
		patchAfter(plugin, Object.getPrototypeOf(renderer) as GraphRenderer, 'setData', patchNodes, patchNodes);
		return true;
	});
}

function getLeaves(app: App): Leaf[] {
	const leaves: Leaf[] = [];
	app.workspace.iterateAllLeaves((leaf) => void leaves.push(leaf as Leaf));
	return leaves;
}

function getLeafFile(leaf: Leaf): TFile | null {
	if (!leaf.isDeferred) return (leaf.view as TitledView).file ?? null;
	// A background tab has no real view yet, only the saved state for it.
	const path = leaf.getViewState().state?.file;
	return typeof path === 'string' ? leaf.view.app.vault.getFileByPath(path) : null;
}

/** Changes the file name in the title of a tab or view. */
export function toDisplayTitle(leaf: Leaf, title: string, getDisplayName: GetDisplayName): string {
	const file = getLeafFile(leaf);
	if (!file) return title;
	const { path, basename } = file;
	if (title === basename) return getDisplayName(path, basename);
	// Panes linked to a file have titles like "Outline of My_Note". Others just
	// say "Outline", which could contain the file name by accident.
	return leaf.pinned || leaf.group ? title.replace(basename, () => getDisplayName(path, basename)) : title;
}

/** Also redraws the titles in the views, which follow updateHeader. */
function redrawTabs(app: App): void {
	const leaves = getLeaves(app);
	if (!leaves[0]?.updateHeader) return;
	leaves.forEach((leaf) => leaf.updateHeader());
	// Redraws the window titles.
	(app.workspace as { onLayoutChange?(): void }).onLayoutChange?.();
}

/** Tabs, the window title and the tab list. */
export function showSpacesInTabs(plugin: Plugin, getDisplayName: GetDisplayName): void {
	const { workspace } = plugin.app;

	patchWhenAvailable(plugin, () => {
		const leaf = getLeaves(plugin.app)[0];
		if (!leaf?.updateHeader) return false;
		const proto = Object.getPrototypeOf(leaf) as Leaf;

		// Obsidian finds history entries to rename by their title, so keep the disk name there.
		if ('getHistoryState' in proto) {
			patchAfter(
				plugin,
				proto,
				'getHistoryState',
				({ view }, state) => ({ ...state, title: view.getDisplayText() }),
				() => {},
			);
		}
		// Not patched on the view, because Obsidian saves that title in the workspace file.
		patchAfter(plugin, proto, 'getDisplayText', (self, title) => toDisplayTitle(self, title, getDisplayName), () =>
			redrawTabs(plugin.app),
		);
		return true;
	});

	// The tab list asks the views for their titles. Its items are added right after
	// this event, and the menu opens later, so rename them in between.
	plugin.registerEvent(
		(workspace as Events).on('tab-group-menu', (menu, tabs) => {
			queueMicrotask(() => {
				const { items = [] } = menu as { items?: (MenuItem & { section?: string })[] };
				const { children = [] } = tabs as { children?: Leaf[] };
				const tabItems = items.filter(({ section }) => section === 'tablist').slice(-children.length);
				if (tabItems.length !== children.length) return;
				tabItems.forEach((item, i) => {
					const leaf = children[i];
					if (leaf) item.setTitle(leaf.getDisplayText());
				});
			});
		}),
	);
}

/** Shows the stored names again after they changed. */
export function redrawNames(app: App): void {
	redrawExplorer(app);
	redrawGraphs(app);
	redrawTabs(app);
}

/** Keeps the text node, so that a selection made before focusing survives. */
function setTitleText(el: HTMLElement, text: string): void {
	if (el.textContent === text) return;
	if (el.firstChild) el.firstChild.nodeValue = text;
	if (el.textContent !== text) el.textContent = text;
}

/**
 * The titles in the view header and above a note, and the folders in the header.
 * Both titles are editable, and Obsidian renames the file to their text on Enter and blur.
 */
export function showSpacesInTitles(plugin: Plugin, getDisplayName: GetDisplayName, getEditName: GetEditName): void {
	const unload = new AbortController();
	const { signal } = unload;
	const guarded = new WeakSet<HTMLElement>();

	const guard = (view: TitledView, el: HTMLElement) => {
		if (guarded.has(el)) return;
		guarded.add(el);
		// Capturing, to run before Obsidian's own listener, which starts the undo history.
		el.addEventListener('focus', () => view.file && setTitleText(el, getEditName(view.file)), { capture: true, signal });
		// Also capturing, to run before Obsidian reads the text.
		const useDiskName = () => {
			const { file } = view;
			if (file && isSameName(el.textContent ?? '', getEditName(file))) setTitleText(el, file.basename);
		};
		el.addEventListener('keydown', ({ key, isComposing }) => key === 'Enter' && !isComposing && useDiskName(), {
			capture: true,
			signal,
		});
		el.addEventListener('blur', useDiskName, { capture: true, signal });
		// Delayed, because Obsidian must read the text on blur first.
		el.addEventListener('blur', () => window.setTimeout(() => drawTitles(view)), { signal });
	};

	const drawTitles = (view: TitledView) => {
		const { file, titleEl, inlineTitleEl } = view;
		if (!file) return;
		const draw = (el: HTMLElement | undefined, title: string) => {
			if (!el) return;
			if (!signal.aborted) guard(view, el);
			// Not isActiveElement(), which is false while another window is in front.
			if (el.doc.activeElement === el) return;
			setTitleText(el, signal.aborted ? title : toDisplayTitle(view.leaf as Leaf, title, getDisplayName));
		};
		draw(titleEl, view.getDisplayText());
		draw(inlineTitleEl, file.basename);
		drawFolders(view, file);
	};

	const drawFolders = ({ titleParentEl }: TitledView, file: TFile) => {
		const folders = file.parent?.path.split('/') ?? [];
		const els = titleParentEl?.querySelectorAll('.view-header-breadcrumb') ?? [];
		// Files outside the vault show their full path, which is not ours to change.
		if (els.length !== folders.length) return;
		els.forEach((el, i) => {
			const name = folders[i] ?? '';
			el.textContent = signal.aborted ? name : getDisplayName(folders.slice(0, i + 1).join('/'), name);
		});
	};

	const redrawTitles = () => getLeaves(plugin.app).forEach(({ view }) => drawTitles(view));

	patchWhenAvailable(plugin, () => {
		const leaf = getLeaves(plugin.app)[0];
		if (!leaf?.updateHeader) return false;
		// Obsidian calls this after it has set the titles for an opened or renamed file.
		patchAfter(plugin, Object.getPrototypeOf(leaf) as Leaf, 'updateHeader', ({ view }) => drawTitles(view), redrawTitles);
		return true;
	});

	plugin.register(() => {
		unload.abort();
		redrawTitles();
	});
}

/** The path of a folder the way it is shown. */
export function toDisplayFolder(path: string, getDisplayName: GetDisplayName): string {
	const parts = path.split('/');
	return parts.map((name, i) => getDisplayName(parts.slice(0, i + 1).join('/'), name)).join('/');
}

/** The vault path the way it is shown: every folder and the file with spaces, and notes without .md. */
export function toDisplayPath({ path, basename, extension }: TFile, getDisplayName: GetDisplayName): string {
	const folder = path.slice(0, Math.max(0, path.lastIndexOf('/')));
	const name = getDisplayName(path, basename);
	return (folder && `${toDisplayFolder(folder, getDisplayName)}/`) + (extension === 'md' ? name : `${name}.${extension}`);
}

function toDiskPath({ path, extension }: TFile): string {
	return extension === 'md' ? path.slice(0, -3) : path;
}

interface SwitcherItem {
	type: string;
	file?: TFile;
	match: SearchResult | null;
	/** Whether the file is in the excluded files of Obsidian. */
	downranked?: boolean;
	/** For bookmarks. */
	item?: { type: string; path?: string; title?: string };
	bookmarkPath?: string;
}

interface Switcher {
	context: string;
	shouldShowMarkdown: boolean;
	shouldShowNonAttachments: boolean;
	shouldShowImages: boolean;
	shouldShowNonImageAttachments: boolean;
	shouldShowAllTypes: boolean;
	getSuggestions(query: string): SwitcherItem[];
}

interface SwitcherRow {
	title: string;
	/** The smaller text below the title. */
	note?: string;
	matches?: SearchResult['matches'];
}

interface FileTypes {
	isExtensionRegistered(extension: string): boolean;
}

const IMAGES = ['bmp', 'png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'avif'];

/** The same choice Obsidian makes for the file types in the quick switcher. */
function isListed(app: App, switcher: Switcher, { extension }: TFile): boolean {
	if (extension === 'md') return switcher.shouldShowMarkdown;
	if (extension === 'canvas' || extension === 'base') return switcher.shouldShowNonAttachments;
	if (IMAGES.includes(extension)) return switcher.shouldShowImages;
	if (switcher.shouldShowAllTypes) return true;
	const { viewRegistry, embedRegistry } = app as unknown as { viewRegistry: FileTypes; embedRegistry: FileTypes };
	return (
		switcher.shouldShowNonImageAttachments &&
		(switcher.context === 'view' ? viewRegistry : embedRegistry).isExtensionRegistered(extension)
	);
}

/** Like Obsidian, prefers a match in the name over one in the folders. */
export function searchPath(search: (text: string) => SearchResult | null, path: string): SearchResult | null {
	const start = path.lastIndexOf('/') + 1;
	const inName = search(path.slice(start));
	if (inName) return { ...inName, matches: inName.matches.map(([from, to]) => [from + start, to + start]) };
	const inPath = search(path);
	return inPath && { ...inPath, score: inPath.score - 1 };
}

/** The quick switcher, and the windows built on it, such as "Add note" in a canvas. */
export function showSpacesInSwitcher(plugin: Plugin, getDisplayName: GetDisplayName): void {
	const { app } = plugin;
	const { internalPlugins } = app as App & {
		internalPlugins?: { plugins?: { switcher?: { instance?: { QuickSwitcherModal?: { prototype: Switcher } } } } };
	};
	const describe = (item: SwitcherItem | null, row: SwitcherRow): SwitcherRow => {
		if (item?.type === 'file' && item.file) return { ...row, title: toDisplayPath(item.file, getDisplayName) };
		if (item?.type === 'alias' && item.file) return { ...row, note: toDisplayPath(item.file, getDisplayName) };
		const file = item?.type === 'bookmark' && item.item?.type === 'file' && app.vault.getFileByPath(item.item.path ?? '');
		if (!file) return row;
		const note = row.note?.replace(toDiskPath(file), () => toDisplayPath(file, getDisplayName));
		const name = getDisplayName(file.path, file.basename);
		// Without its own title, a bookmark is called after the file.
		const start = item.item?.title || name === file.basename ? -1 : row.title.lastIndexOf(file.basename);
		if (start < 0) return { ...row, note };
		return { ...row, note, title: row.title.slice(0, start) + name + row.title.slice(start + file.basename.length), matches: [] };
	};

	// Obsidian loads its own quick switcher after the plugins.
	patchWhenAvailable(plugin, () => {
		let proto = internalPlugins?.plugins?.switcher?.instance?.QuickSwitcherModal?.prototype;
		while (proto && !Object.hasOwn(proto, 'getSuggestions')) proto = Object.getPrototypeOf(proto) as Switcher | undefined;
		if (!proto) return false;

		// Describes a row for both the list Obsidian draws and the one phones can draw themselves.
		const describeRow = Object.getOwnPropertySymbols(proto).find(({ description }) => description === 'describePromptRow');
		if (!describeRow) return true;
		patchAfter(
			plugin,
			proto as unknown as Record<symbol, (item: SwitcherItem | null) => SwitcherRow>,
			describeRow,
			(_, row, [item]) => describe(item, row),
			() => {},
		);
		patchAfter(
			plugin,
			proto,
			'getSuggestions',
			(self, items, [text]) => {
				const query = text.trim();
				// Then it lists the recent files.
				if (!query) return items;
				const search = prepareFuzzySearch(query);
				const byDiskName = new Map(items.map((item) => [item.type === 'file' ? item.file : null, item]));
				const changed = new Set<TFile>();
				const found: SwitcherItem[] = [];
				for (const file of app.vault.getFiles()) {
					const path = toDisplayPath(file, getDisplayName);
					if (path === toDiskPath(file) || !isListed(app, self, file)) continue;
					changed.add(file);
					const downranked = (app.metadataCache as { isUserIgnored?(path: string): boolean }).isUserIgnored?.(file.path);
					const match = searchPath(search, path);
					const item = byDiskName.get(file);
					if (match) found.push({ type: 'file', file, match: { ...match, score: match.score - (downranked ? 10 : 0) }, downranked });
					// Typing the name on disk works too, but there is nothing to highlight then.
					else if (item) found.push({ ...item, match: item.match && { ...item.match, matches: [] } });
				}
				return [...items.filter(({ type, file }) => type !== 'file' || !file || !changed.has(file)), ...found].sort(
					(a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0),
				);
			},
			() => {},
		);
		return true;
	});
}

interface LinkEntry {
	file: TFile | null;
	path: string;
	alias?: string;
}

interface LinkItem extends LinkEntry {
	type: string;
	matches: SearchResult['matches'] | null;
}

interface LinkSuggestManager {
	/** The files and aliases to search in, kept while the list is open. */
	fileSuggestions: LinkEntry[] | null;
	getFileSuggestions(runnable: { isCancelled(): boolean }, query: string): Promise<LinkItem[]>;
}

interface LinkSuggest {
	suggestManager?: LinkSuggestManager;
	context: { editor: Editor; start: EditorPosition; end: EditorPosition } | null;
	renderSuggestion(item: LinkItem, el: HTMLElement): void;
	selectSuggestion(item: LinkItem, event: MouseEvent | KeyboardEvent): void;
}

/** The list that opens after typing [[, in notes and in properties. */
export function showSpacesInLinkSuggestions(plugin: Plugin, getDisplayName: GetDisplayName): void {
	const { app } = plugin;
	const { editorSuggest } = app.workspace as { editorSuggest?: { suggests?: LinkSuggest[] } };
	const cache = app.metadataCache as { getLinkSuggestions?(): LinkEntry[] };
	const suggest = editorSuggest?.suggests?.find((item) => item.suggestManager && 'getFileSuggestions' in item.suggestManager);
	if (!suggest?.suggestManager || !cache.getLinkSuggestions) return;

	const toShown = <T extends LinkEntry>(entry: T): T => {
		const path = entry.file && toDisplayPath(entry.file, getDisplayName);
		// Obsidian would read what follows a # in the path of an alias as a heading.
		return !path || (entry.alias && path.includes('#')) ? entry : { ...entry, path };
	};

	const manager = Object.getPrototypeOf(suggest.suggestManager) as LinkSuggestManager;
	patchMethod(plugin, manager, 'getFileSuggestions', async (self, getFileSuggestions, [runnable, query]) => {
		// It reads the list before its first await, so the list can be changed right after.
		const searchIn = (entries: LinkEntry[]) => {
			self.fileSuggestions = entries;
			return getFileSuggestions(runnable, query);
		};
		const shown = self.fileSuggestions ?? cache.getLinkSuggestions?.().map(toShown) ?? [];
		const items = await searchIn(shown);
		// Typing the name on disk works too, but there is nothing to highlight then.
		if (!/[_-]/.test(query) || runnable.isCancelled()) return items;
		const found = new Set(items.map(({ file }) => file));
		const others = shown.flatMap(({ file, alias }) => (file && !alias && !found.has(file) ? [{ file, path: toDiskPath(file) }] : []));
		const byDiskName = searchIn(others);
		self.fileSuggestions = shown;
		return [...items, ...(await byDiskName).map((item) => ({ ...toShown(item), matches: null }))];
	});

	const proto = Object.getPrototypeOf(suggest) as LinkSuggest;
	patchAfter(
		plugin,
		proto,
		'renderSuggestion',
		(_, result, [{ type, file }, el]) => {
			// When searching headings and blocks in all notes, the note is below the result.
			const noteEl = el.querySelector<HTMLElement>('.suggestion-note');
			if ((type === 'heading' || type === 'block') && file && noteEl?.textContent?.startsWith(toDiskPath(file))) {
				noteEl.setText(toDisplayPath(file, getDisplayName) + noteEl.textContent.slice(toDiskPath(file).length));
			}
			return result;
		},
		() => {},
	);
	// A chosen note gets its shown name as the text of the link: [[My_Note|My Note]].
	patchMethod(plugin, proto, 'selectSuggestion', (_, selectSuggestion, [item, event]) => {
		const { file } = item;
		const { context } = suggest;
		const name = file && getDisplayName(file.path, file.basename);
		if (item.type !== 'file' || !context || !name || name === file.basename || file.extension !== 'md')
			return selectSuggestion(item, event);
		const line = context.editor.getLine(context.start.line);
		const isEmbed = line.charAt(context.start.ch - 3) === '!';
		const hasText = /^\s*\|/.test(line.slice(context.end.ch));
		// These keys go on to choose a heading or block.
		const goesOn = event instanceof KeyboardEvent && ['#', '^'].includes(event.key);
		if (isEmbed || hasText || goesOn) return selectSuggestion(item, event);
		return selectSuggestion({ ...item, type: 'alias', alias: name, path: toDiskPath(file) }, event);
	});
}
