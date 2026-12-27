import { expect, test, vi } from 'vitest';
import { searchPath, toDisplayPath, toDisplayTitle } from '../src/display';

vi.mock('obsidian', () => ({ prepareFuzzySearch: vi.fn(), renderMatches: vi.fn(), debounce: vi.fn() }));

type Leaf = Parameters<typeof toDisplayTitle>[0];

const file = { path: 'Work_Stuff/My_Note.md', basename: 'My_Note' };
const show = (leaf: unknown, title: string) =>
	toDisplayTitle(leaf as Leaf, title, (path, name) => `${name.replace('_', ' ')} (${path})`);

test('passes the vault path and the shown name to the lookup', () => {
	expect(show({ view: { file } }, 'My_Note')).toBe('My Note (Work_Stuff/My_Note.md)');
});

test('changes only the file name in the title of a linked pane', () => {
	expect(show({ view: { file }, group: 'a' }, 'My_Outline of My_Note')).toBe('My_Outline of My Note (Work_Stuff/My_Note.md)');
	expect(show({ view: { file } }, 'Outline')).toBe('Outline');
});

test('keeps titles of views without a file', () => {
	expect(show({ view: {} }, 'My_View')).toBe('My_View');
});

test('finds the file of a background tab in its saved state', () => {
	const leaf = {
		isDeferred: true,
		view: { app: { vault: { getFileByPath: (path: string) => (path === file.path ? file : null) } } },
		getViewState: () => ({ type: 'markdown', state: { file: file.path } }),
	};
	expect(show(leaf, 'My_Note')).toBe('My Note (Work_Stuff/My_Note.md)');
});

test('shows every folder of a path, and only the extension of notes is left out', () => {
	const spaces = (_: string, name: string) => name.replace(/_/g, ' ');
	const path = (path: string, basename: string, extension: string) =>
		toDisplayPath({ path, basename, extension } as Parameters<typeof toDisplayPath>[0], spaces);
	expect(path('My_Work/Side_Job/My_Note.md', 'My_Note', 'md')).toBe('My Work/Side Job/My Note');
	expect(path('My_Image.png', 'My_Image', 'png')).toBe('My Image.png');
});

test('highlights a match in the name before one in the folders', () => {
	const search = (text: string) => {
		const at = text.indexOf('no');
		return at < 0 ? null : { score: 0, matches: [[at, at + 2] as [number, number]] };
	};
	expect(searchPath(search, 'no/note')).toEqual({ score: 0, matches: [[3, 5]] });
	expect(searchPath(search, 'no/plan')).toEqual({ score: -1, matches: [[0, 2]] });
	expect(searchPath(search, 'a/plan')).toBeNull();
});
