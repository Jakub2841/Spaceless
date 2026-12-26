export interface NameEntry {
	/** The name shown in Obsidian, without the file extension. */
	displayName: string;
}

/** Keyed by vault path, such as `Projects/My_Note.md`, or `My_Projects` for a folder. */
export type NameEntries = Record<string, NameEntry>;

function baseName(path: string): string {
	return path.slice(path.lastIndexOf('/') + 1);
}

/** Remembers display names, which can't always be rebuilt from the names on disk. */
export class NameStore {
	// A Map, because on a plain object a path like `__proto__` would hit the prototype.
	private readonly names = new Map<string, string>();

	/** `saved` comes from data.json, which can be edited or damaged, so bad entries are skipped. */
	constructor(
		saved: unknown,
		private readonly onChange: () => void,
	) {
		if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) return;
		for (const [path, entry] of Object.entries(saved as Record<string, Partial<NameEntry> | null>)) {
			const displayName: unknown = entry?.displayName;
			if (typeof displayName === 'string' && displayName) this.names.set(path, displayName);
		}
	}

	get(path: string): string | undefined {
		return this.names.get(path);
	}

	set(path: string, displayName: string): void {
		if (this.names.get(path) === displayName) return;
		this.names.set(path, displayName);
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
		for (const [path, displayName] of moved) {
			// After a rename, the stored name no longer describes the item itself.
			if (path === oldPath && baseName(oldPath) !== baseName(newPath)) continue;
			this.names.set(newPath + path.slice(oldPath.length), displayName);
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
		return Object.fromEntries([...this.names].map(([path, displayName]) => [path, { displayName }]));
	}

	/** The entry of `path` itself and those of everything inside it. */
	private entriesWithin(path: string): [string, string][] {
		return [...this.names].filter(([other]) => other === path || other.startsWith(`${path}/`));
	}
}
