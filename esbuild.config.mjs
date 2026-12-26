import esbuild from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';
import { builtinModules } from 'node:module';
import { join } from 'node:path';

const production = process.argv[2] === 'production';
const pluginDir = process.env.SPACELESS_PLUGIN_DIR;

const copyToVault = {
	name: 'copy-to-vault',
	setup(build) {
		build.onEnd(async ({ errors }) => {
			if (!pluginDir || errors.length > 0) return;
			await mkdir(pluginDir, { recursive: true });
			await Promise.all(
				['main.js', 'manifest.json', 'styles.css'].map((file) => copyFile(file, join(pluginDir, file))),
			);
		});
	},
};

const context = await esbuild.context({
	entryPoints: ['src/main.ts'],
	bundle: true,
	// Provided by Obsidian at runtime.
	external: ['obsidian', 'electron', '@codemirror/*', '@lezer/*', ...builtinModules],
	format: 'cjs',
	target: 'es2021',
	logLevel: 'info',
	sourcemap: production ? false : 'inline',
	minify: production,
	outfile: 'main.js',
	plugins: [copyToVault],
});

if (production) {
	await context.rebuild();
	await context.dispose();
} else {
	await context.watch();
}
