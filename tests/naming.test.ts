import { expect, test } from 'vitest';
import { toDiskName } from '../src/naming';

test.each([
	['My Note', 'My_Note'],
	['a b c', 'a_b_c'],
	['Two  spaces', 'Two_spaces'],
	[' Edges ', 'Edges'],
	['Non\u00a0breaking', 'Non_breaking'],
	['Café 2026-12-26', 'Café_2026-12-26'],
	['Version 1.2 notes', 'Version_1.2_notes'],
	['My_Note', 'My_Note'],
	['__init__', '__init__'],
	['ESPService', 'ESPService'],
])('turns "%s" into "%s"', (name, diskName) => {
	expect(toDiskName(name)).toBe(diskName);
});

test('converting twice changes nothing more', () => {
	const once = toDiskName('My  long Note');
	expect(toDiskName(once)).toBe(once);
});
