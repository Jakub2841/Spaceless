import type { Settings } from './settings';

/**
 * Turns the name a user typed into the name used on disk. Expects a file name
 * without its extension, or a folder name.
 */
export function toDiskName(name: string, options: Pick<Settings, 'namingStyle' | 'cliSafe' | 'lowercase'>): string {
	const diskName = replaceCharacters(name, options);
	return options.lowercase ? diskName.toLowerCase() : diskName;
}

/** Shows single underscores between other characters as spaces, so `__init__` stays as it is. */
export function underscoresToSpaces(name: string): string {
	// Without a lookbehind, because iOS before 16.4 doesn't support those.
	return name.replace(/([^_])_(?=[^_])/g, '$1 ');
}

function replaceCharacters(name: string, { namingStyle, cliSafe }: Pick<Settings, 'namingStyle' | 'cliSafe'>): string {
	// Apostrophes are removed instead of split on, so that "Don't" stays one word.
	const cleaned = cliSafe ? name.replace(/['’]/g, '').replace(/[()&#!]/g, ' ') : name;
	// Names with nothing to replace are left alone, so converting a result again changes nothing.
	if (cleaned === name && !/\s/.test(name)) return name;

	// Kebab-case also splits on hyphens, so that "A - B" doesn't become "a---b".
	const separators = namingStyle === 'kebab-case' ? /[\s-]+/ : /\s+/;
	const words = cleaned.split(separators).filter((word) => word !== '');
	// A name made only of separators would become empty.
	return joinWords(words, namingStyle) || name;
}

function joinWords(words: string[], namingStyle: Settings['namingStyle']): string {
	switch (namingStyle) {
		case 'underscores':
			return words.join('_');
		case 'kebab-case':
			return words.join('-').toLowerCase();
		case 'camelCase':
			return words
				.map((word) => word.toLowerCase())
				.map((word, index) => (index === 0 ? word : word.charAt(0).toUpperCase() + word.slice(1)))
				.join('');
	}
}
