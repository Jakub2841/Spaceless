import { expect, test, vi } from 'vitest';
import { NameStore } from '../src/nameStore';

function setup(names: Record<string, string> = {}) {
	const onChange = vi.fn();
	const saved = Object.fromEntries(Object.entries(names).map(([path, displayName]) => [path, { displayName }]));
	const store = new NameStore(saved, onChange);
	const all = () => Object.fromEntries(Object.entries(store.toJSON()).map(([path, entry]) => [path, entry.displayName]));
	return { store, onChange, all };
}

test.each([undefined, null, 'text', 42, [{ displayName: 'A' }]])('starts empty when the saved data is %j', (saved) => {
	expect(new NameStore(saved, () => {}).toJSON()).toEqual({});
});

test('skips malformed entries and unknown fields', () => {
	const saved = {
		'a.md': { displayName: 'A', originalPath: 'x.md' },
		'b.md': null,
		'c.md': 'C',
		'd.md': { displayName: 1 },
		'e.md': { displayName: '' },
		'f.md': {},
	};
	const onChange = vi.fn();
	expect(new NameStore(saved, onChange).toJSON()).toEqual({ 'a.md': { displayName: 'A' } });
	expect(onChange).not.toHaveBeenCalled();
});

test('sets names, reporting only real changes', () => {
	const { store, onChange } = setup();
	expect(store.get('My_Note.md')).toBeUndefined();
	store.set('My_Note.md', 'My Note');
	store.set('My_Note.md', 'My Note');
	expect(store.get('My_Note.md')).toBe('My Note');
	expect(onChange).toHaveBeenCalledTimes(1);
});

test('keeps the name of a file moved to another folder', () => {
	const { store, onChange, all } = setup({ 'a/My_Note.md': 'My Note' });
	store.move('a/My_Note.md', 'My_Note.md');
	expect(all()).toEqual({ 'My_Note.md': 'My Note' });
	expect(onChange).toHaveBeenCalledTimes(1);
});

test('drops the name of a renamed file', () => {
	const { store, onChange, all } = setup({ 'a/My_Note.md': 'My Note' });
	store.move('a/My_Note.md', 'a/Other.md');
	expect(all()).toEqual({});
	expect(onChange).toHaveBeenCalledTimes(1);
});

test('keeps the names inside a renamed folder', () => {
	const { store, onChange, all } = setup({ 'a/b': 'B', 'a/b/x_y.md': 'x y', 'a/b/c_d/z.md': 'Z', 'a/bc': 'BC' });
	store.move('a/b', 'a/new');
	expect(all()).toEqual({ 'a/new/x_y.md': 'x y', 'a/new/c_d/z.md': 'Z', 'a/bc': 'BC' });
	expect(onChange).toHaveBeenCalledTimes(1);
});

test('keeps all names when a folder moves', () => {
	const { store, all } = setup({ a_b: 'a b', 'a_b/x_y.md': 'x y' });
	store.move('a_b', 'c/a_b');
	expect(all()).toEqual({ 'c/a_b': 'a b', 'c/a_b/x_y.md': 'x y' });
});

test('replaces the entry at the new path', () => {
	const { store, all } = setup({ 'a/x.md': 'new', 'b/x.md': 'old', 'c.md': 'C', 'd.md': 'old' });
	store.move('a/x.md', 'b/x.md');
	store.move('c.md', 'd.md');
	expect(all()).toEqual({ 'b/x.md': 'new' });
});

// Obsidian may report a folder's rename for the folder and for each file in it.
test.each([
	['folder first', [['a', 'b'], ['a/x_y.md', 'b/x_y.md']]],
	['files first', [['a/x_y.md', 'b/x_y.md'], ['a', 'b']]],
] as [string, [string, string][]][])('keeps names when files are also moved one by one, %s', (_, moves) => {
	const { store, all } = setup({ a: 'A', 'a/x_y.md': 'x y' });
	for (const [oldPath, newPath] of moves) store.move(oldPath, newPath);
	expect(all()).toEqual({ 'b/x_y.md': 'x y' });
});

test('deletes a folder with everything inside it', () => {
	const { store, onChange, all } = setup({ 'a/b': 'B', 'a/b/x.md': 'X', 'a/b/c/y.md': 'Y', 'a/bc': 'BC' });
	store.delete('a/b');
	expect(all()).toEqual({ 'a/bc': 'BC' });
	expect(onChange).toHaveBeenCalledTimes(1);
});

test('does not report calls that change nothing', () => {
	const { store, onChange, all } = setup({ 'a/bc': 'BC' });
	store.move('a/bc', 'a/bc');
	store.move('a/b', 'x');
	store.delete('a/b');
	expect(all()).toEqual({ 'a/bc': 'BC' });
	expect(onChange).not.toHaveBeenCalled();
});

test.each(['__proto__', 'constructor'])('handles an item named %s, also after a JSON round trip', (path) => {
	const { store } = setup();
	expect(store.get(path)).toBeUndefined();
	store.set(path, 'Shown');
	const reloaded = new NameStore(JSON.parse(JSON.stringify(store)), () => {});
	expect(reloaded.get(path)).toBe('Shown');
	reloaded.move(path, `a/${path}`);
	expect(reloaded.get(`a/${path}`)).toBe('Shown');
	expect(reloaded.get(path)).toBeUndefined();
});

test('remembers bulk renames through moves and a JSON round trip', () => {
	const { store } = setup({ 'a/x.md': 'X' });
	expect(store.nextBulkId()).toBe(1);
	store.set('a/My_Note.md', 'My Note', { id: 1, from: 'My Note' });
	store.move('a', 'b');
	const reloaded = new NameStore(JSON.parse(JSON.stringify(store)), () => {});
	expect(reloaded.lastBulkId()).toBe(1);
	expect(reloaded.toJSON()['b/My_Note.md']).toEqual({ displayName: 'My Note', bulk: { id: 1, from: 'My Note' } });
});

test('ignores malformed bulk renames but keeps the name', () => {
	const store = new NameStore({ 'a.md': { displayName: 'A', bulk: { id: '1', from: 'A' } } }, () => {});
	expect(store.toJSON()).toEqual({ 'a.md': { displayName: 'A' } });
});
