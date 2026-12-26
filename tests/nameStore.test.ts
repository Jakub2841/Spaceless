import { expect, test, vi } from 'vitest';
import { BatchLog, NameStore } from '../src/nameStore';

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
		'a.md': { displayName: 'A', originalPath: 'x.md', bulk: { id: 1, from: 'A' } },
		'b.md': null,
		'c.md': 'C',
		'd.md': { displayName: 1 },
		'e.md': { displayName: '' },
		'f.md': {},
	};
	const onChange = vi.fn();
	expect(new NameStore(saved, onChange).toJSON()).toEqual({ 'a.md': { displayName: 'A', originalPath: 'x.md' } });
	expect(onChange).not.toHaveBeenCalled();
});

test('sets names, reporting only real changes', () => {
	const { store, onChange } = setup();
	expect(store.get('My_Note.md')).toBeUndefined();
	expect(store.getEntry('My_Note.md')).toBeUndefined();
	store.set('My_Note.md', 'My Note', 'My Note.md');
	store.set('My_Note.md', 'My Note', 'My Note.md');
	expect(store.get('My_Note.md')).toBe('My Note');
	expect(onChange).toHaveBeenCalledTimes(1);
	store.set('My_Note.md', 'My Note', 'a/My Note.md');
	expect(store.getEntry('My_Note.md')).toEqual({ displayName: 'My Note', originalPath: 'a/My Note.md' });
	expect(onChange).toHaveBeenCalledTimes(2);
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
	store.set(path, 'Shown', path);
	const reloaded = new NameStore(JSON.parse(JSON.stringify(store)), () => {});
	expect(reloaded.get(path)).toBe('Shown');
	reloaded.move(path, `a/${path}`);
	expect(reloaded.get(`a/${path}`)).toBe('Shown');
	expect(reloaded.get(path)).toBeUndefined();
});

test('keeps the original path through moves and a JSON round trip', () => {
	const { store } = setup();
	store.set('a/My_Note.md', 'My Note', 'a/My Note.md');
	store.move('a', 'b');
	const reloaded = new NameStore(JSON.parse(JSON.stringify(store)), () => {});
	expect(reloaded.entries()).toEqual([['b/My_Note.md', { displayName: 'My Note', originalPath: 'a/My Note.md' }]]);
});

test.each([
	['a_b/My_Note.md', 'My Note', 'a_b/My Note.md'],
	['v1.2_notes.md', 'v1.2 notes', 'v1.2 notes.md'],
	['a/My_Projects', 'My Projects', 'a/My Projects'],
	['a/v1.2_notes', 'v1.2 notes', 'a/v1.2 notes'],
	['a.b/v1.2-notes-1', 'v1.2 Notes', 'a.b/v1.2 Notes'],
])('works out the original path of %s when it is missing or invalid', (path, displayName, originalPath) => {
	for (const saved of [{ displayName }, { displayName, originalPath: 1 }, { displayName, originalPath: '' }]) {
		expect(new NameStore({ [path]: saved }, () => {}).getEntry(path)).toEqual({ displayName, originalPath });
	}
});

function setupLog(...batches: Record<string, string>[]) {
	const onChange = vi.fn();
	const saved = batches.map((batch) => Object.entries(batch).map(([path, from]) => ({ path, from })));
	const log = new BatchLog(saved, onChange);
	const all = () => log.toJSON().map((batch) => Object.fromEntries(batch.map(({ path, from }) => [path, from])));
	return { log, onChange, all };
}

test.each([undefined, null, 'text', 42, {}])('starts with an empty log when the saved data is %j', (saved) => {
	const log = new BatchLog(saved, () => {});
	expect(log.toJSON()).toEqual([]);
	expect(log.last()).toEqual([]);
});

test('skips malformed batches and renames', () => {
	const good = { path: 'a_b.md', from: 'a b' };
	const bad = [null, 1, {}, { path: 'c.md' }, { path: 1, from: 'c' }, { path: 'c.md', from: '' }];
	const onChange = vi.fn();
	const log = new BatchLog([null, 'x', {}, [good, ...bad], bad], onChange);
	expect(log.toJSON()).toEqual([[good]]);
	expect(log.last()).toEqual([good]);
	expect(onChange).not.toHaveBeenCalled();
});

test('logs batches in order, also after a JSON round trip', () => {
	const { log, onChange } = setupLog();
	log.add('x_y.md', 'x y');
	log.start();
	log.start();
	log.add('a_b/c_d.md', 'c d');
	log.add('a_b', 'a b');
	log.start();
	expect(onChange).toHaveBeenCalledTimes(3);
	const second = [{ path: 'a_b/c_d.md', from: 'c d' }, { path: 'a_b', from: 'a b' }];
	expect(log.last()).toEqual(second);
	const reloaded = new BatchLog(JSON.parse(JSON.stringify(log)), () => {});
	expect(reloaded.toJSON()).toEqual([[{ path: 'x_y.md', from: 'x y' }], second]);
});

test('follows a moved folder in all batches', () => {
	const { log, onChange, all } = setupLog({ 'a/x_y.md': 'x y', 'ab/z.md': 'z' }, { a: 'A', 'a/b/c.md': 'C' });
	log.move('a', 'n/a', false);
	expect(all()).toEqual([{ 'n/a/x_y.md': 'x y', 'ab/z.md': 'z' }, { 'n/a': 'A', 'n/a/b/c.md': 'C' }]);
	expect(onChange).toHaveBeenCalledTimes(1);
});

test('follows its own renames, but drops what the user renamed', () => {
	const batches: Record<string, string>[] = [{ a_b: 'a b', 'a_b/x.md': 'X' }, { a_b: 'a  b' }];
	const own = setupLog(...batches);
	own.log.move('a_b', 'a-b', true);
	expect(own.all()).toEqual([{ 'a-b': 'a b', 'a-b/x.md': 'X' }, { 'a-b': 'a  b' }]);
	const user = setupLog(...batches);
	user.log.move('a_b', 'other', false);
	expect(user.all()).toEqual([{ 'other/x.md': 'X' }]);
	expect(user.onChange).toHaveBeenCalledTimes(1);
});

test('undoing a second batch on the same file brings back the first', () => {
	const { log, all } = setupLog({ 'My_Note.md': 'My Note' });
	log.start();
	log.move('My_Note.md', 'my-note.md', true);
	log.add('my-note.md', 'My_Note');
	expect(log.last()).toEqual([{ path: 'my-note.md', from: 'My_Note' }]);

	log.move('my-note.md', 'My_Note.md', true);
	log.removeFromLast('My_Note.md');
	expect(log.last()).toEqual([{ path: 'My_Note.md', from: 'My Note' }]);
	log.removeFromLast('My_Note.md');
	expect(all()).toEqual([]);
});

test('forgets a folder without its contents, and deletes it with them', () => {
	const { log, all } = setupLog({ a: 'A', 'a/x.md': 'X' }, { a: 'A2', ab: 'AB' });
	log.forget('a');
	expect(all()).toEqual([{ 'a/x.md': 'X' }, { ab: 'AB' }]);
	log.delete('a');
	expect(all()).toEqual([{ ab: 'AB' }]);
});

test('does not report log calls that change nothing', () => {
	const { log, onChange } = setupLog({ 'a.md': 'A' }, { 'b.md': 'B' });
	log.start();
	log.move('a.md', 'a.md', false);
	log.move('c', 'd', true);
	log.removeFromLast('a.md');
	log.forget('c');
	log.delete('c');
	expect(onChange).not.toHaveBeenCalled();
});
