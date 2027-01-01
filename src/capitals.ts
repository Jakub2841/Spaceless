import type { DataAdapter, Plugin } from 'obsidian';
import { patchMethod } from './display';

// Android storage ignores capitals, but Obsidian doesn't know that there. It is
// not safe to tell it: renaming `Note` straight to `note` on Android deletes the file.

/** What Obsidian's storage has besides its API. */
interface Storage {
	insensitive?: boolean;
	/** Everything Obsidian lists, by path. */
	files: Record<string, unknown>;
	reconcileFile(realPath: string, path: string, now?: boolean): Promise<void>;
}

/** Helps with names that only differ in capitals, on storage that ignores them without Obsidian knowing. */
export class Capitals {
	private readonly adapter: DataAdapter & Partial<Storage>;
	/** Whether `insensitive` is only on for a check of ours. */
	private checking = false;
	private patched = false;

	constructor(private readonly plugin: Plugin) {
		this.adapter = plugin.app.vault.adapter;
	}

	/** Whether `to` only seems taken, because it is the same file as `from`. */
	async isSameFile(from: string, to: string): Promise<boolean> {
		const { adapter } = this;
		if (from.toLowerCase() !== to.toLowerCase() || (adapter.insensitive && !this.checking)) return false;
		if (!(await adapter.exists(to))) return false;
		const { files, folders } = await adapter.list(to.slice(0, Math.max(to.lastIndexOf('/'), 0)));
		// When the folder does list it, there really are two files.
		return ![...files, ...folders].includes(to);
	}

	/**
	 * After `Note` became `note`, Obsidian still hears that `Note` changed. Storage
	 * says that exists, so Obsidian would list the file twice. This makes it look at
	 * the exact name first.
	 */
	ignoreOldNames(): void {
		const { adapter } = this;
		if (this.patched || !adapter.reconcileFile || !adapter.files) return;
		this.patched = true;
		patchMethod(this.plugin, adapter as DataAdapter & Storage, 'reconcileFile', async (self, original, args) => {
			const [realPath, path, now] = args;
			if (self.files[path] || self.insensitive) return original(realPath, path, now);
			const listed = new Set(Object.keys(self.files).map((name) => name.toLowerCase()));
			const parts = path.split('/');
			// A file in `Work` is not there either when that folder is now `work`.
			for (let length = 1; length <= parts.length; length++) {
				const part = parts.slice(0, length).join('/');
				if (self.files[part] || !listed.has(part.toLowerCase())) continue;
				// Obsidian checks and renames files one at a time, so no rename can see this.
				this.checking = true;
				self.insensitive = true;
				try {
					await original(part === path ? realPath : part, part, now);
				} finally {
					self.insensitive = false;
					this.checking = false;
				}
				if (part === path || !self.files[part]) return;
			}
			return original(realPath, path, now);
		});
	}
}
