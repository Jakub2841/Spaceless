import { expect, test, vi } from 'vitest';
import SpacelessPlugin from '../src/main';
import { BatchLog, NameStore } from '../src/nameStore';
import { DEFAULT_SETTINGS, parseFolders, parseSettings, type Settings } from '../src/settings';

// The obsidian package has types only, so give the imports something to load.
vi.mock('obsidian', () => ({
	Modal: class {},
	Plugin: class {},
	Notice: class {},
	PluginSettingTab: class {},
	Setting: class {},
	normalizePath: (path: string) => path.replace(/[\\/]+/g, '/').replace(/^\/|\/$/g, ''),
}));

test.each([undefined, null, 'text', 5, [], {}])('uses the defaults for %j', (saved) => {
	expect(parseSettings(saved)).toEqual(DEFAULT_SETTINGS);
});

test('keeps valid values', () => {
	const saved: Settings = {
		namingStyle: 'kebab-case',
		applyTo: 'files',
		lowercase: true,
		cliSafe: true,
		onCollision: 'suffix',
		excludedFolders: ['Templates'],
		showSpaces: false,
	};
	expect(parseSettings(saved)).toEqual(saved);
});

test.each([
	['namingStyle', 'toString'],
	['applyTo', 1],
	['lowercase', 'true'],
	['cliSafe', null],
	['onCollision', 'overwrite'],
	['excludedFolders', 'Templates'],
	['excludedFolders', ['Templates', 1]],
])('replaces only an invalid %s (%j)', (key, value) => {
	const valid = parseSettings({ namingStyle: 'camelCase', lowercase: true, excludedFolders: ['A'] });
	expect(parseSettings({ ...valid, [key]: value })).toEqual({
		...valid,
		[key]: DEFAULT_SETTINGS[key as keyof Settings],
	});
});

test('never shares the excluded folders', () => {
	parseSettings({}).excludedFolders.push('A');
	expect(parseSettings({}).excludedFolders).toEqual([]);
});

test('reads one trimmed, normalized folder per line', () => {
	expect(parseFolders('  Templates \r\n\n   \n/Work//Archive/\n')).toEqual(['Templates', 'Work/Archive']);
});

test('saving writes settings, names and batches, and keeps the rest of data.json', async () => {
	const names = { 'My_Note.md': { displayName: 'My Note', originalPath: 'My Note.md' } };
	const batches = [[{ path: 'My_Note.md', from: 'My Note' }]];
	const saveData = vi.fn();
	const plugin = Object.assign(Object.create(SpacelessPlugin.prototype) as object, {
		loaded: { settings: {}, names: {}, other: 1 },
		settings: parseSettings({ lowercase: true }),
		names: new NameStore(names, () => {}),
		batches: new BatchLog(batches, () => {}),
		saveData,
	}) as unknown as SpacelessPlugin;
	await plugin.saveSettings();
	const settings = { ...DEFAULT_SETTINGS, lowercase: true };
	expect(saveData).toHaveBeenCalledWith({ settings, names, batches, other: 1 });
});
