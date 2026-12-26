import { type TAbstractFile, TFile, type TFolder } from 'obsidian';
import { toDiskName } from './naming';
import type { Settings } from './settings';

export interface PlannedRename {
	file: TAbstractFile;
	/** The current name on disk. This and the names below have no extension. */
	from: string;
	/** The new name on disk. */
	to: string;
	/** The name to show in Obsidian. */
	displayName: string;
	/** Whether `to` got a number because the name itself is taken. */
	taken: boolean;
}

/** The name without its extension. Folders have none, even when there is a dot in the name. */
export function baseName(file: TAbstractFile): string {
	return file instanceof TFile ? file.basename : file.name;
}

/** Works out the new names. Files that keep their name are left out. */
export function planRenames(
	files: TAbstractFile[],
	getDisplayName: (file: TAbstractFile) => string,
	settings: Settings,
): PlannedRename[] {
	const namesByFolder = new Map<TFolder, Set<string>>();
	const plan: PlannedRename[] = [];
	for (const file of files) {
		// Only the vault itself has no parent.
		if (!file.parent || !isIncluded(file, settings)) continue;
		const from = baseName(file);
		const extension = file.name.slice(from.length);
		const displayName = getDisplayName(file);
		const wanted = toDiskName(displayName, settings);
		// "(.a)" can become ".a", which Obsidian would hide.
		if (wanted.startsWith('.') && !from.startsWith('.')) continue;

		// Lowercase, because Windows and macOS usually see My_Note and my_note as the same file.
		const names = namesByFolder.get(file.parent) ?? new Set(file.parent.children.map(({ name }) => name.toLowerCase()));
		namesByFolder.set(file.parent, names);
		const ownName = file.name.toLowerCase();
		const isTaken = (name: string) => {
			const key = (name + extension).toLowerCase();
			return key !== ownName && names.has(key);
		};

		let to = wanted;
		for (let number = 1; isTaken(to); number++) to = addNumber(wanted, number, settings.namingStyle);
		if (to === from) continue;
		names.add((to + extension).toLowerCase());
		plan.push({ file, from, to, displayName, taken: to !== wanted });
	}
	return plan;
}

/** Whether the settings allow renaming this file or folder. */
function isIncluded(file: TAbstractFile, { applyTo, excludedFolders }: Settings): boolean {
	if (excludedFolders.some((folder) => isWithin(file.path, folder))) return false;
	return applyTo === 'both' || (applyTo === 'files') === file instanceof TFile;
}

/** Whether `path` is `folder` itself or something inside it. */
export function isWithin(path: string, folder: string): boolean {
	return path === folder || path.startsWith(`${folder}/`);
}

function addNumber(name: string, number: number, namingStyle: Settings['namingStyle']): string {
	const separator = { 'underscores': '_', 'kebab-case': '-', 'camelCase': '' }[namingStyle];
	return `${name}${separator}${number}`;
}
