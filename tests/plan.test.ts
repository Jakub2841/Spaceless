import type { TAbstractFile } from 'obsidian';
import { expect, test, vi } from 'vitest';
import { baseName, deepestFirst, type PlannedRename, planRenames, planRestore } from '../src/plan';
import { DEFAULT_SETTINGS, type Settings } from '../src/settings';

const { TFile } = vi.hoisted(() => ({
	TFile: class {
		constructor(
			readonly name: string,
			readonly parent: unknown,
		) {}
		get path() {
			return this.name;
		}
		get basename() {
			return this.name.replace(/\.[^.]*$/, '');
		}
	},
}));
vi.mock('obsidian', () => ({ TFile, PluginSettingTab: class {}, Setting: class {} }));

/** Names with a dot are files, the others folders. */
function plan(names: string[], settings: Partial<Settings> = {}, displayNames: Record<string, string> = {}) {
	const folder = { children: [] as unknown[] };
	folder.children = names.map((name) => (name.includes('.') ? new TFile(name, folder) : { name, path: name, parent: folder }));
	const files = folder.children as TAbstractFile[];
	return planRenames(files, (file) => displayNames[file.name] ?? baseName(file), { ...DEFAULT_SETTINGS, ...settings }).map(
		({ file, to, taken }) => `${file.name} -> ${to}${taken ? ' (taken)' : ''}`,
	);
}

test('leaves out names that stay the same', () => {
	expect(plan(['My Note.md', 'my_script.md', '__init__.md'])).toEqual(['My Note.md -> My_Note']);
});

test('adds the first free number to a taken name', () => {
	expect(plan(['My Note.md', 'My_Note.md', 'My_Note_1.md'])).toEqual(['My Note.md -> My_Note_2 (taken)']);
	expect(plan(['My Note.md', 'my-note.md'], { namingStyle: 'kebab-case' })).toEqual(['My Note.md -> my-note-1 (taken)']);
	expect(plan(['My Note.md', 'myNote.md'], { namingStyle: 'camelCase' })).toEqual(['My Note.md -> myNote1 (taken)']);
});

test('ignores case when looking for taken names', () => {
	expect(plan(['My Note.md', 'MY_NOTE.md'])).toEqual(['My Note.md -> My_Note_1 (taken)']);
});

test('sees names that were given out earlier in the plan', () => {
	expect(plan(['A B.md', 'A  B.md'])).toEqual(['A B.md -> A_B', 'A  B.md -> A_B_1 (taken)']);
});

test('a different extension or a folder is a different name', () => {
	expect(plan(['My Note.md', 'My_Note.canvas', 'My_Note'])).toEqual(['My Note.md -> My_Note']);
});

test('can change only the case', () => {
	expect(plan(['Note.md'], { lowercase: true })).toEqual(['Note.md -> note']);
});

test('keeps the number of a file that already has one', () => {
	expect(plan(['My_Note.md', 'My_Note_1.md'], {}, { 'My_Note.md': 'My Note', 'My_Note_1.md': 'My Note' })).toEqual([]);
});

test('never hides a file', () => {
	expect(plan(['(.hidden).md'], { cliSafe: true })).toEqual([]);
});

test('renames only files or only folders', () => {
	expect(plan(['My Note.md', 'My Folder'], { applyTo: 'files' })).toEqual(['My Note.md -> My_Note']);
	expect(plan(['My Note.md', 'My Folder'], { applyTo: 'folders' })).toEqual(['My Folder -> My_Folder']);
});

test('leaves excluded folders and everything in them alone', () => {
	const paths = ['My Work/A B', 'My Work/Sub/C D', 'My Work', 'My Works'];
	const files = paths.map((path) => ({ path, name: path.split('/').pop(), parent: { path: path.split('/').slice(0, -1).join('/'), children: [] } }));
	const settings = { ...DEFAULT_SETTINGS, excludedFolders: ['My Work'] };
	const planned = planRenames(files as unknown as TAbstractFile[], baseName, settings);
	expect(planned.map(({ file }) => file.path)).toEqual(['My Works']);
});

test('skips the vault itself', () => {
	expect(planRenames([{ name: 'My Vault', parent: null } as TAbstractFile], baseName, DEFAULT_SETTINGS)).toEqual([]);
});

test('restores old names, except those that are taken by now', () => {
	const folder = { children: [] as unknown[] };
	folder.children = ['A_B.md', 'C_D.md', 'c d.md', 'E_F.md', 'E_F_1.md'].map((name) => new TFile(name, folder));
	const restore = (index: number, to: string) => ({ file: folder.children[index] as TAbstractFile, to, displayName: to });
	const planned = planRestore([restore(0, 'A B'), restore(1, 'C D'), restore(3, 'E F'), restore(4, 'E F')]);
	expect(planned.map(({ from, to }) => `${from} -> ${to}`)).toEqual(['A_B -> A B', 'E_F -> E F']);
});

test('puts everything inside a folder before the folder', () => {
	const plan = ['A B', 'A B/C D', 'A B/C D/E F.md', 'G H.md'].map((path) => ({ file: { path } }) as PlannedRename);
	expect(deepestFirst(plan).map(({ file }) => file.path)).toEqual(['A B/C D/E F.md', 'A B/C D', 'A B', 'G H.md']);
	expect(plan[0]?.file.path).toBe('A B');
});
