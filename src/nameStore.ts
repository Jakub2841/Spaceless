export interface NameEntry {
	/** The name shown in Obsidian, without the file extension. */
	displayName: string;
	/** The vault path before Spaceless renamed the file, with extension. Doesn't change when the file moves. */
	originalPath: string;
}

export interface LoggedRename {
	/** The current vault path. */
	path: string;
	/** The name before the bulk rename, without folder or extension. */
	from: string;
}

/** Keyed by vault path, such as `Projects/My_Note.md`, or `My_Projects` for a folder. */
export type NameEntries = Record<string, NameEntry>;

function baseName(path: string): string {
	return path.slice(path.lastIndexOf('/') + 1);
}

/** Whether `path` is `folder` itself or something inside it. */
function isWithin(path: string, folder: string): boolean {
	return path === folder || path.startsWith(`${folder}/`);
}

function isFilled(value: unknown): value is string {
	return typeof value === 'string' && value !== '';
}

/** For names saved by a version that didn't store the original path yet. */
function guessOriginalPath(path: string, displayName: string): string {
	const name = baseName(path);
	// Display names keep their dots, so only a file has one more on disk: that of its extension.
	const isFile = name.split('.').length > displayName.split('.').length;
	const extension = isFile ? name.slice(name.lastIndexOf('.')) : '';
	return path.slice(0, path.length - name.length) + displayName + extension;
}

/** Remembers display names, which can't always be rebuilt from the names on disk. */
export class NameStore {
	// A Map, because on a plain object a path like `__proto__` would hit the prototype.
	private readonly names = new Map<string, NameEntry>();

	/** `saved` comes from data.json, which can be edited or damaged, so bad entries are skipped. */
	constructor(
		saved: unknown,
		private readonly onChange: () => void,
	) {
		if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) return;
		for (const [path, entry] of Object.entries(saved as Record<string, Partial<NameEntry> | null>)) {
			const displayName: unknown = entry?.displayName;
			if (!isFilled(displayName)) continue;
			const originalPath: unknown = entry?.originalPath;
			this.names.set(path, {
				displayName,
				originalPath: isFilled(originalPath) ? originalPath : guessOriginalPath(path, displayName),
			});
		}
	}

	get(path: string): string | undefined {
		return this.names.get(path)?.displayName;
	}

	getEntry(path: string): NameEntry | undefined {
		return this.names.get(path);
	}

	entries(): [string, NameEntry][] {
		return [...this.names];
	}

	set(path: string, displayName: string, originalPath: string): void {
		const entry = this.names.get(path);
		if (entry?.displayName === displayName && entry.originalPath === originalPath) return;
		this.names.set(path, { displayName, originalPath });
		this.onChange();
	}

	/** Follows a renamed or moved file or folder, including everything inside a folder. */
	move(oldPath: string, newPath: string): void {
		if (oldPath === newPath) return;
		const moved = this.entriesWithin(oldPath);
		// The new path may already be up to date, if its folder was moved first. Leave it alone then.
		if (moved.length === 0) return;

		for (const [path] of moved) this.names.delete(path);
		this.names.delete(newPath);
		for (const [path, entry] of moved) {
			// After a rename, the stored name no longer describes the item itself.
			if (path === oldPath && baseName(oldPath) !== baseName(newPath)) continue;
			this.names.set(newPath + path.slice(oldPath.length), entry);
		}
		this.onChange();
	}

	/** Forgets a file or folder, including everything inside a folder. */
	delete(path: string): void {
		const removed = this.entriesWithin(path);
		if (removed.length === 0) return;
		for (const [removedPath] of removed) this.names.delete(removedPath);
		this.onChange();
	}

	toJSON(): NameEntries {
		return Object.fromEntries(this.names);
	}

	/** The entry of `path` itself and those of everything inside it. */
	private entriesWithin(path: string): [string, NameEntry][] {
		return [...this.names].filter(([other]) => isWithin(other, path));
	}
}

/** Remembers what each bulk rename did, so that they can be undone one by one, newest first. */
export class BatchLog {
	/** Oldest first. Batches are replaced, never modified, so what `last()` returned stays as it was. */
	private batches: LoggedRename[][] = [];

	/** `saved` comes from data.json, just like the names. */
	constructor(
		saved: unknown,
		private readonly onChange: () => void,
	) {
		if (!Array.isArray(saved)) return;
		for (const batch of saved as unknown[]) {
			if (!Array.isArray(batch)) continue;
			this.batches.push(
				(batch as (Partial<LoggedRename> | null)[]).flatMap((item) => {
					const path: unknown = item?.path;
					const from: unknown = item?.from;
					return isFilled(path) && isFilled(from) ? [{ path, from }] : [];
				}),
			);
		}
	}

	/** Begins a new batch. It is only saved once something is added. */
	start(): void {
		this.batches.push([]);
	}

	/** Adds a rename to the newest batch. */
	add(path: string, from: string): void {
		const newest = this.batches.pop() ?? [];
		this.batches.push([...newest, { path, from }]);
		this.onChange();
	}

	/** The newest batch that isn't empty, in the order the renames were done. */
	last(): readonly LoggedRename[] {
		return this.batches[this.lastIndex()] ?? [];
	}

	/** Forgets a rename that was undone. */
	removeFromLast(path: string): void {
		const last = this.lastIndex();
		this.update((item, batch) => (batch === last && item.path === path ? null : item));
	}

	/** Forgets a file or folder, but not what is inside the folder. */
	forget(path: string): void {
		this.update((item) => (item.path === path ? null : item));
	}

	/**
	 * Follows a renamed or moved file or folder, including everything inside a folder.
	 * `own` is whether Spaceless did it.
	 */
	move(oldPath: string, newPath: string, own: boolean): void {
		if (oldPath === newPath) return;
		// The user chose a new name, so undoing a bulk rename should leave it alone.
		const dropItself = !own && baseName(oldPath) !== baseName(newPath);
		this.update((item) => {
			if (!isWithin(item.path, oldPath)) return item;
			if (dropItself && item.path === oldPath) return null;
			return { ...item, path: newPath + item.path.slice(oldPath.length) };
		});
	}

	/** Forgets a file or folder, including everything inside a folder. */
	delete(path: string): void {
		this.update((item) => (isWithin(item.path, path) ? null : item));
	}

	toJSON(): LoggedRename[][] {
		return this.batches.filter((batch) => batch.length > 0);
	}

	/** -1 when all batches are empty. */
	private lastIndex(): number {
		return this.batches.reduce((last, batch, index) => (batch.length > 0 ? index : last), -1);
	}

	/** Replaces every item by what `change` returns, or removes it for null. */
	private update(change: (item: LoggedRename, batch: number) => LoggedRename | null): void {
		let changed = false;
		this.batches = this.batches.map((batch, index) =>
			batch.flatMap((item) => {
				const result = change(item, index);
				if (result !== item) changed = true;
				return result ? [result] : [];
			}),
		);
		if (changed) this.onChange();
	}
}
