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
	const taken = new TakenNames();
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

		let to = wanted;
		for (let number = 1; taken.has(file, to + extension); number++) to = addNumber(wanted, number, settings.namingStyle);
		if (to === from) continue;
		taken.add(file, to + extension);
		plan.push({ file, from, to, displayName, taken: to !== wanted });
	}
	return plan;
}

/** So that a folder is renamed after everything inside it. */
export function deepestFirst(plan: PlannedRename[]): PlannedRename[] {
	const depth = ({ file }: PlannedRename) => file.path.split('/').length;
	return [...plan].sort((a, b) => depth(b) - depth(a));
}

/** Leaves out files whose old name is taken by now. They keep their current name. */
export function planRestore(files: Pick<PlannedRename, 'file' | 'to' | 'displayName'>[]): PlannedRename[] {
	const taken = new TakenNames();
	const plan: PlannedRename[] = [];
	for (const { file, to, displayName } of files) {
		const from = baseName(file);
		const name = to + file.name.slice(from.length);
		if (to === from || taken.has(file, name)) continue;
		taken.add(file, name);
		plan.push({ file, from, to, displayName, taken: false });
	}
	return plan;
}

/** Whether something else in the same folder has this name right now. */
export function isTaken(file: TAbstractFile, name: string): boolean {
	return new TakenNames().has(file, name);
}

/** The names in use in each folder, including those given out by the plan so far. */
class TakenNames {
	private readonly byFolder = new Map<TFolder | null, Set<string>>();

	/** Whether something else in the folder of `file` has this name. */
	has(file: TAbstractFile, name: string): boolean {
		const key = name.toLowerCase();
		return key !== file.name.toLowerCase() && this.namesNextTo(file).has(key);
	}

	add(file: TAbstractFile, name: string): void {
		this.namesNextTo(file).add(name.toLowerCase());
	}

	/** Lowercase, because Windows and macOS usually see My_Note and my_note as the same file. */
	private namesNextTo({ parent }: TAbstractFile): Set<string> {
		let names = this.byFolder.get(parent);
		if (!names) {
			names = new Set(parent?.children.map(({ name }) => name.toLowerCase()));
			this.byFolder.set(parent, names);
		}
		return names;
	}
}

/** Whether the settings allow renaming this file or folder. */
export function isIncluded(file: TAbstractFile, settings: Settings): boolean {
	const { applyTo } = settings;
	return !isExcluded(file, settings) && (applyTo === 'both' || (applyTo === 'files') === file instanceof TFile);
}

export function isExcluded(file: TAbstractFile, { excludedFolders }: Pick<Settings, 'excludedFolders'>): boolean {
	return excludedFolders.some((folder) => isWithin(file.path, folder));
}

/** Whether `path` is `folder` itself or something inside it. */
export function isWithin(path: string, folder: string): boolean {
	return path === folder || path.startsWith(`${folder}/`);
}

function addNumber(name: string, number: number, namingStyle: Settings['namingStyle']): string {
	const separator = { 'underscores': '_', 'kebab-case': '-', 'camelCase': '' }[namingStyle];
	return `${name}${separator}${number}`;
}
