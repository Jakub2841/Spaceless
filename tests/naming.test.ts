import { describe, expect, test } from 'vitest';
import { toDiskName } from '../src/naming';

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
	expect(toDiskName(name, { namingStyle: 'underscores' })).toBe(diskName);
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
	expect(toDiskName(name, { namingStyle: 'kebab-case' })).toBe(diskName);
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
	expect(toDiskName(name, { namingStyle: 'camelCase' })).toBe(diskName);
});

describe.each(NAMING_STYLES)('%s', (namingStyle) => {
	test.each(['MyNote', 'ESPService', 'my_script', '__init__', 'my-self-hosted-app', 'a--b', 'Café'])('leaves "%s" alone', (name) => {
		expect(toDiskName(name, { namingStyle })).toBe(name);
	});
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

test.each(NAMING_STYLES)('%s: converting twice changes nothing more', (namingStyle) => {
	for (const name of VARIED_NAMES) {
		const once = toDiskName(name, { namingStyle });
		expect(once).not.toBe('');
		expect(toDiskName(once, { namingStyle })).toBe(once);
	}
});
