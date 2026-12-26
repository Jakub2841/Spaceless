import { describe, expect, test } from 'vitest';
import { toDiskName, underscoresToSpaces } from '../src/naming';

const NAMING_STYLES = ['underscores', 'kebab-case', 'camelCase'] as const;

test.each([
	['My Note', 'My_Note'],
	['a b c', 'a_b_c'],
	['Two  spaces', 'Two_spaces'],
	[' Edges ', 'Edges'],
	['Non\u00a0breaking', 'Non_breaking'],
	['Café 2026-12-26', 'Café_2026-12-26'],
	['Version 1.2 notes', 'Version_1.2_notes'],
	['_My Note', '_My_Note'],
	['.My Note', '.My_Note'],
])('underscores: turns "%s" into "%s"', (name, diskName) => {
	expect(toDiskName(name, { namingStyle: 'underscores', cliSafe: false, lowercase: false })).toBe(diskName);
});

test.each([
	['My Note', 'my-note'],
	[' Two  spaces ', 'two-spaces'],
	['A - B', 'a-b'],
	['Self-hosted app', 'self-hosted-app'],
	['Élan Über 日本 語', 'élan-über-日本-語'],
	['_My Note', '_my-note'],
	['.My Note', '.my-note'],
	// Only separators: kept, because the name must not become empty.
	['- -', '- -'],
])('kebab-case: turns "%s" into "%s"', (name, diskName) => {
	expect(toDiskName(name, { namingStyle: 'kebab-case', cliSafe: false, lowercase: false })).toBe(diskName);
});

test.each([
	['My Note', 'myNote'],
	['ESP service notes', 'espServiceNotes'],
	['My ESP notes', 'myEspNotes'],
	[' Two  spaces ', 'twoSpaces'],
	['Über élan', 'überÉlan'],
	['_My Note', '_myNote'],
	['.My Note', '.myNote'],
])('camelCase: turns "%s" into "%s"', (name, diskName) => {
	expect(toDiskName(name, { namingStyle: 'camelCase', cliSafe: false, lowercase: false })).toBe(diskName);
});

describe.each(NAMING_STYLES)('%s', (namingStyle) => {
	test.each(['MyNote', 'ESPService', 'my_script', '__init__', 'my-self-hosted-app', 'a--b', 'Café'])('leaves "%s" alone', (name) => {
		expect(toDiskName(name, { namingStyle, cliSafe: false, lowercase: false })).toBe(name);
		expect(toDiskName(name, { namingStyle, cliSafe: true, lowercase: false })).toBe(name);
	});
});

test.each([
	["Don't stop", 'Dont_stop', 'dont-stop', 'dontStop'],
	['It’s Fine', 'Its_Fine', 'its-fine', 'itsFine'],
	['Q&A (draft) #1', 'Q_A_draft_1', 'q-a-draft-1', 'qADraft1'],
	['Hello World!', 'Hello_World', 'hello-world', 'helloWorld'],
	['C#', 'C', 'c', 'c'],
	// Only special characters: kept, because the name must not become empty.
	["(&'#!)", "(&'#!)", "(&'#!)", "(&'#!)"],
	["'", "'", "'", "'"],
])('cliSafe: cleans up "%s"', (name, underscores, kebabCase, camelCase) => {
	expect(toDiskName(name, { namingStyle: 'underscores', cliSafe: true, lowercase: false })).toBe(underscores);
	expect(toDiskName(name, { namingStyle: 'kebab-case', cliSafe: true, lowercase: false })).toBe(kebabCase);
	expect(toDiskName(name, { namingStyle: 'camelCase', cliSafe: true, lowercase: false })).toBe(camelCase);
});

test('keeps special characters when cliSafe is off', () => {
	expect(toDiskName("Don't (Q&A) #1!", { namingStyle: 'underscores', cliSafe: false, lowercase: false })).toBe("Don't_(Q&A)_#1!");
	expect(toDiskName('Q&A', { namingStyle: 'kebab-case', cliSafe: false, lowercase: false })).toBe('Q&A');
});

test.each([
	['My Note', 'my_note', 'my-note', 'mynote'],
	['MyNote', 'mynote', 'mynote', 'mynote'],
	['Élan ÜBER', 'élan_über', 'élan-über', 'élanüber'],
])('lowercase: turns "%s" into lowercase in every style', (name, underscores, kebabCase, camelCase) => {
	expect(toDiskName(name, { namingStyle: 'underscores', cliSafe: false, lowercase: true })).toBe(underscores);
	expect(toDiskName(name, { namingStyle: 'kebab-case', cliSafe: false, lowercase: true })).toBe(kebabCase);
	expect(toDiskName(name, { namingStyle: 'camelCase', cliSafe: false, lowercase: true })).toBe(camelCase);
});

// The plugin sees its own renames, so a second conversion must not cause another one.
const VARIED_NAMES = [
	'My  long Note',
	' Edges ',
	'A - B',
	'- Draft -',
	'- -',
	' ',
	'MyNote',
	'ESP service notes',
	'my_script v2',
	'__init__',
	'_ Private note',
	'.hidden Note',
	'Version 1.2 notes',
	'Non\u00a0breaking',
	'Élan ÜBER İstanbul',
	'ΟΔΟΣ ΑΒΓ',
	'日本 語',
	'Notes 🎉 party',
	"Don't stop",
	'It’s Fine',
	'Q&A (draft) #1',
	'Hello World!',
	'(MyNote)',
	"(&'#!)",
	'( ) - !',
];

const ALL_OPTIONS = NAMING_STYLES.flatMap((namingStyle) =>
	[true, false].flatMap((cliSafe) => [true, false].map((lowercase) => ({ namingStyle, cliSafe, lowercase }))),
);

test.each(ALL_OPTIONS)('converting twice changes nothing more: %o', (options) => {
	for (const name of VARIED_NAMES) {
		const once = toDiskName(name, options);
		expect(once).not.toBe('');
		expect(toDiskName(once, options)).toBe(once);
	}
});

test.each([
	['My_Note', 'My Note'],
	['a_b_c', 'a b c'],
	['My_Image.svg', 'My Image.svg'],
	['__init__', '__init__'],
	['_private', '_private'],
])('shows %s as %s', (name, shown) => {
	expect(underscoresToSpaces(name)).toBe(shown);
});
