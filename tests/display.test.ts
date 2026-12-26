import { expect, test } from 'vitest';
import { toDisplayName } from '../src/display';

test.each([
	['My_Note', 'My Note'],
	['a_b_c', 'a b c'],
	['My Note', 'My Note'],
	['__init__', '__init__'],
	['_private', '_private'],
	['snake__case', 'snake__case'],
])('shows %s as %s', (diskName, displayName) => {
	expect(toDisplayName(diskName)).toBe(displayName);
});
