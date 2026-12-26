/**
 * Turns the name a user typed into the name used on disk. Expects a file name
 * without its extension, or a folder name.
 */
export function toDiskName(name: string): string {
	return name.trim().replace(/\s+/g, '_');
}
