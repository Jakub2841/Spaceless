import type { App, Plugin } from 'obsidian';

// Obsidian has no API for changing displayed names, so this file relies on
// internals. When they are missing, names simply keep their underscores.

interface ExplorerItem {
	file: { path: string };
	innerEl: HTMLElement;
	updateTitle(): void;
}

interface GraphNode {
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

/**
 * Prototype rule: a single underscore between other characters becomes a space.
 * To be replaced by the display name store (SL-5), which knows the real names.
 */
export function toDisplayName(name: string): string {
	return name.replace(/(?<=[^_])_(?=[^_])/g, ' ');
}

/**
 * Runs `callback` after every call to `target[method]`; what it returns becomes
 * the result. Undone when the plugin unloads. `refresh` redraws what is already
 * on screen, and runs after both patching and undoing.
 */
export function patchAfter<K extends string, T extends Record<K, (...args: never[]) => unknown>>(
	plugin: Pick<Plugin, 'register'>,
	target: T,
	method: K,
	callback: (self: T, result: ReturnType<T[K]>) => ReturnType<T[K]>,
	refresh: () => void,
): void {
	const original = target[method];
	let active = true;
	const replacement = function (this: T, ...args: never[]) {
		const result = original.apply(this, args) as ReturnType<T[K]>;
		return active ? callback(this, result) : result;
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
		const { fileItems } = leaf.view as { fileItems?: Record<string, ExplorerItem> };
		return Object.values(fileItems ?? {});
	});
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
 * because Obsidian fills the rename box with it and saves that on blur.
 */
export function showSpacesInExplorer(plugin: Plugin): void {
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
				if (file.path !== '/') innerEl.textContent = toDisplayName(innerEl.textContent ?? '');
			},
			() => getExplorerItems(plugin.app).forEach((item) => item.updateTitle()),
		);
		return true;
	});
}

function getGraphRenderers(app: App): GraphRenderer[] {
	return ['graph', 'localgraph']
		.flatMap((type) => app.workspace.getLeavesOfType(type))
		.map((leaf) => (leaf.view as { renderer?: GraphRenderer }).renderer)
		.filter((renderer) => renderer !== undefined);
}

export function showSpacesInGraph(plugin: Plugin): void {
	const redrawLabels = () => {
		for (const renderer of getGraphRenderers(plugin.app)) {
			for (const node of renderer.nodes) {
				if (node.text) node.text.text = node.getDisplayText();
			}
			renderer.changed();
		}
	};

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
			({ type }, label) => (type === 'tag' || type === 'unresolved' ? label : toDisplayName(label)),
			redrawLabels,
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
