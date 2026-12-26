import { expect, test } from 'vitest';
import { toDisplayName, toDisplayTitle } from '../src/display';

type Leaf = Parameters<typeof toDisplayTitle>[0];

const file = { path: 'Work_Stuff/My_Note.md', basename: 'My_Note' };
const show = (leaf: unknown, title: string) =>
	toDisplayTitle(leaf as Leaf, title, (path, name) => `${toDisplayName(name)} (${path})`);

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
