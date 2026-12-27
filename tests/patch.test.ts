import { expect, test, vi } from 'vitest';
import { patchAfter } from '../src/display';

vi.mock('obsidian', () => ({ prepareFuzzySearch: vi.fn(), renderMatches: vi.fn(), debounce: vi.fn() }));

function setup() {
	const undo: (() => unknown)[] = [];
	const plugin = { register: (callback: () => unknown) => void undo.push(callback) };
	const target = { greet: (name: string) => `hi ${name}` };
	return { plugin, target, unload: () => undo.forEach((callback) => callback()) };
}

test('changes the result and restores the original on unload', () => {
	const { plugin, target, unload } = setup();
	const original = target.greet;
	const refresh = vi.fn();
	patchAfter(plugin, target, 'greet', (_, result) => result.toUpperCase(), refresh);
	expect(target.greet('bob')).toBe('HI BOB');

	unload();
	expect(target.greet).toBe(original);
	expect(refresh).toHaveBeenCalledTimes(2);
});

test("keeps another plugin's wrapper on unload, without our change", () => {
	const { plugin, target, unload } = setup();
	patchAfter(plugin, target, 'greet', (_, result) => result.toUpperCase(), () => {});
	const ours = target.greet;
	target.greet = (name) => `[${ours(name)}]`;

	unload();
	expect(target.greet('bob')).toBe('[hi bob]');
});
