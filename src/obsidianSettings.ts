import { type App, moment, normalizePath, TFile, type TAbstractFile } from 'obsidian';
import { isWithin } from './plan';

// Obsidian finds the folders and templates in its settings by their exact name on disk,
// and doesn't update them after a rename. These settings are not part of the official API.

interface CorePlugin {
	enabled?: boolean;
	instance?: { options?: Record<string, unknown> };
	saveData?(options: unknown): Promise<void>;
}

interface Internals {
	vault: { getConfig?(key: string): unknown; setConfig?(key: string, value: unknown): void };
	internalPlugins?: { plugins?: Record<string, CorePlugin> };
}

/** Settings of daily notes, templates, unique notes, the note composer and canvas. */
const CORE_PLUGIN_PATHS = ['folder', 'template', 'newFileFolderPath'];

/** Returns the setting after a rename. Paths of templates can be saved without .md. */
export function followPath(value: string, oldPath: string, newPath: string): string {
	const path = normalizePath(value);
	if (isWithin(path, oldPath)) return newPath + path.slice(oldPath.length);
	return `${path}.md` === oldPath ? newPath.replace(/\.md$/, '') : value;
}

/** For "./My Files", which means a folder with that name next to every note. */
export function followSubfolder(value: string, oldPath: string, newPath: string): string {
	const parts = value.slice(2).split('/');
	const index = parts.findIndex((_, i) => `/${oldPath}`.endsWith(`/${parts.slice(0, i + 1).join('/')}`));
	if (index < 0) return value;
	parts[index] = newPath.slice(newPath.lastIndexOf('/') + 1);
	return `./${parts.join('/')}`;
}

/** Keeps the settings of Obsidian pointing to a file or folder that Spaceless renamed. */
export function followInObsidianSettings(app: App, oldPath: string, newPath: string, gotNumber: boolean): void {
	const { vault, internalPlugins } = app as unknown as Internals;
	const update = (key: string, follow: (value: string) => string) => {
		const value = vault.getConfig?.(key);
		if (typeof value !== 'string' || !value) return;
		const followed = follow(value);
		if (followed !== value) vault.setConfig?.(key, followed);
	};
	update('newFileFolderPath', (value) => followPath(value, oldPath, newPath));
	update('newFileTemplate', (value) => followPath(value, oldPath, newPath));
	update('attachmentFolderPath', (value) => {
		if (!value.startsWith('./')) return followPath(value, oldPath, newPath);
		// My_Files_1 is an exception, and not the name for the next ones.
		return gotNumber ? value : followSubfolder(value, oldPath, newPath);
	});

	const ignored = vault.getConfig?.('userIgnoreFilters');
	if (Array.isArray(ignored)) {
		// Folders end with a slash here, and /…/ is a regular expression.
		const followed = (ignored as string[]).map((filter) => {
			const path = filter.replace(/\/$/, '');
			return !filter.startsWith('/') && isWithin(path, oldPath) ? newPath + filter.slice(oldPath.length) : filter;
		});
		if (followed.some((filter, i) => filter !== ignored[i])) vault.setConfig?.('userIgnoreFilters', followed);
	}

	for (const plugin of Object.values(internalPlugins?.plugins ?? {})) {
		const options = plugin.instance?.options;
		if (!options || !plugin.saveData) continue;
		let changed = false;
		for (const key of CORE_PLUGIN_PATHS) {
			const value = options[key];
			if (typeof value !== 'string' || !value) continue;
			const followed = followPath(value, oldPath, newPath);
			if (followed === value) continue;
			options[key] = followed;
			changed = true;
		}
		if (changed) void plugin.saveData(options);
	}
}

/** Whether the path matches the format, such as "2026/2026-12-27 Sunday", or is one of its folders. */
export function matchesDateFormat(path: string, format: string): boolean {
	const parts = path.split('/');
	const formats = format.split('/');
	if (parts.length > formats.length) return false;
	// The type that Obsidian gives moment can't be called.
	const parseDate = moment as unknown as (text: string, format: string, strict: boolean) => { isValid(): boolean };
	return parseDate(path, formats.slice(0, parts.length).join('/'), true).isValid();
}

/**
 * Whether Obsidian looks for this file or folder by its date. With another name on
 * disk, it would make a new daily note every time the user opens today's note.
 */
export function isDailyNote(app: App, file: TAbstractFile): boolean {
	const plugin = (app as unknown as Internals).internalPlugins?.plugins?.['daily-notes'];
	if (!plugin?.enabled) return false;
	const { folder, format } = plugin.instance?.options ?? {};
	// Without one, notes are called 2026-12-27, which Spaceless doesn't change.
	if (typeof format !== 'string' || !format) return false;
	const path = file instanceof TFile ? file.path.slice(0, -file.extension.length - 1) : file.path;
	const root = typeof folder === 'string' && folder ? normalizePath(folder) : '/';
	if (root === '/') return matchesDateFormat(path, format);
	return path !== root && isWithin(path, root) && matchesDateFormat(path.slice(root.length + 1), format);
}
