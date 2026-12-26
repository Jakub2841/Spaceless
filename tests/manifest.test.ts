import { expect, test } from 'vitest';
import manifest from '../manifest.json';
import pkg from '../package.json';
import versions from '../versions.json';

test('release metadata agrees on the version', () => {
	expect(pkg.version).toBe(manifest.version);
	expect(versions).toHaveProperty([manifest.version], manifest.minAppVersion);
});
