import type { App, TFile } from 'obsidian';
import { expect, test, vi } from 'vitest';
import { ShownNames, usesDiskName } from '../src/links';

vi.mock('obsidian', () => ({ prepareFuzzySearch: vi.fn(), renderMatches: vi.fn(), debounce: vi.fn() }));

function setup(paths: string[], stored: Record<string, string> = {}) {
	const files = paths.map((path) => {
		const name = path.slice(path.lastIndexOf('/') + 1);
		const dot = name.lastIndexOf('.');
		return { path, name, basename: name.slice(0, dot), extension: name.slice(dot + 1) } as TFile;
	});
	const vault = { getFiles: () => files, getFileByPath: (path: string) => files.find((file) => file.path === path) ?? null };
	const names = new ShownNames(
		{ vault } as unknown as App,
		(path, name) => stored[path] ?? name.replace(/_/g, ' '),
		(path) => path in stored,
	);
	names.rebuild();
	return { files, find: (link: string, source = '') => names.find(link, source).map(({ path }) => path) };
}

test('finds files by the shown name, in any case and with or without .md', () => {
	const { find } = setup(['Work/My_Note.md', 'My_Image.png']);
	expect(find('my note')).toEqual(['Work/My_Note.md']);
	expect(find('My Note.md')).toEqual(['Work/My_Note.md']);
	expect(find('My Image.png')).toEqual(['My_Image.png']);
	expect(find('My Image')).toEqual([]);
	expect(find('Other Note')).toEqual([]);
});

test('finds folders by their shown name or the one on disk', () => {
	const { find } = setup(['My_Work/Side_Job/Plan.md', 'Else/Plan.md']);
	expect(find('My Work/Side Job/Plan')).toEqual(['My_Work/Side_Job/Plan.md']);
	expect(find('Side_Job/Plan')).toEqual(['My_Work/Side_Job/Plan.md']);
	expect(find('/Side Job/Plan')).toEqual([]);
	expect(find('/My Work/Side Job/Plan')).toEqual(['My_Work/Side_Job/Plan.md']);
});

test('follows relative links from the folder of the note', () => {
	const { find } = setup(['My_Work/Home.md', 'My_Work/My_Note.md', 'Top_Note.md']);
	expect(find('./My Note', 'My_Work/Home.md')).toEqual(['My_Work/My_Note.md']);
	expect(find('../Top Note', 'My_Work/Home.md')).toEqual(['Top_Note.md']);
	expect(find('../My Note', 'My_Work/Home.md')).toEqual([]);
});

test('prefers the folder of the link, then the file that was called this', () => {
	const { find } = setup(['My_Note.md', 'My_Note_1.md', 'Work/My_Note.md', 'Work/Home.md'], { 'My_Note_1.md': 'My Note' });
	expect(find('My Note')).toEqual(['My_Note_1.md', 'My_Note.md', 'Work/My_Note.md']);
	expect(find('My Note', 'Work/Home.md')[0]).toBe('Work/My_Note.md');
});

test('leaves out files that were renamed since, and links from outside the vault', () => {
	const { files, find } = setup(['My_Note.md']);
	expect(find('My Note', 'C:/Elsewhere/Home.md')).toEqual([]);
	Object.assign(files[0] ?? {}, { path: 'Other.md', basename: 'Other' });
	expect(find('My Note')).toEqual([]);
});

test('knows whether a link was written with the name on disk', () => {
	expect(usesDiskName('My Note', 'Work/My Note.md')).toBe(true);
	expect(usesDiskName('../work/my note.md', 'Work/My Note.md')).toBe(true);
	expect(usesDiskName('My Note', 'Work/My_Note.md')).toBe(false);
	expect(usesDiskName('Note', 'My Note.md')).toBe(false);
});
