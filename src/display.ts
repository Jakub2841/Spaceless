import type { App, Plugin } from 'obsidian';

// Obsidian has no API for changing displayed names, so this file relies on
// internals. When they are missing, names simply keep their underscores.

interface ExplorerItem {
	file: { path: string };
	innerEl: HTMLElement;
	updateTitle(): void;
}

/**
 * Prototype rule: a single underscore between other characters becomes a space.
 * To be replaced by the display name store (SL-5), which knows the real names.
 */
export function toDisplayName(name: string): string {
	return name.replace(/(?<=[^_])_(?=[^_])/g, ' ');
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
	const { workspace } = plugin.app;
	let patched = false;

	const refresh = () => getExplorerItems(plugin.app).forEach((item) => item.updateTitle());

	const patch = () => {
		if (patched) return;
		// The explorer can load later, for example when its sidebar was collapsed.
		const item = getExplorerItems(plugin.app)[0];
		const base = item && findBasePrototype(item);
		if (!base) return;

		patched = true;
		let active = true;
		// eslint-disable-next-line @typescript-eslint/unbound-method -- called with the right `this` below
		const original = base.updateTitle;
		const replacement = function (this: ExplorerItem) {
			original.call(this);
			// The root item shows the vault name, which is not ours to change.
			if (active && this.file.path !== '/') {
				this.innerEl.textContent = toDisplayName(this.innerEl.textContent ?? '');
			}
		};
		base.updateTitle = replacement;
		refresh();

		plugin.register(() => {
			active = false;
			// Another plugin may have wrapped ours since; then leave its wrapper in place.
			if (base.updateTitle === replacement) base.updateTitle = original;
			refresh();
		});
	};

	workspace.onLayoutReady(patch);
	plugin.registerEvent(workspace.on('layout-change', patch));
}
