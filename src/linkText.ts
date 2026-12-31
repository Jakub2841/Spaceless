// Works out what a link should read as, so that notes don't show the names on disk.

/** Where a file is, and how that path is shown. Notes have no .md in `shown`. */
export interface FilePath {
	disk: string;
	shown: string;
}

/** Start, target, separator, text and end. The separator is `\|` in a table. */
const WIKILINK = /^(!?\[\[)(.*?)(?:(\\?\|)(.*))?(]])$/;
/** Start, text, and the rest with the target. */
const MARKDOWN_LINK = /^(!?\[)(.*?)(]\(.*)$/;

const lastPart = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const withoutMd = (path: string) => path.replace(/\.md$/i, '');
const isSame = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** What Obsidian shows for a link without its own text. */
function toPlainText(target: string): string {
	return target
		.split('#')
		.filter((part) => part !== '')
		.join(' > ')
		.trim();
}

/** The same, but with the shown names in place of the names on disk. */
export function toShownText(target: string, { disk, shown }: FilePath): string {
	const [linkpath = '', ...subpath] = target.split('#');
	const typedParts = linkpath.split('/');
	const diskParts = withoutMd(disk).split('/');
	const shownParts = shown.split('/');
	const skipped = diskParts.length - typedParts.length;
	const parts = typedParts.map((typed, i) => {
		const isLast = i === typedParts.length - 1;
		const name = isLast ? withoutMd(typed) : typed;
		const shownName = shownParts[skipped + i] ?? name;
		// A name that already reads like the shown one stays as it was typed.
		if (!isSame(name, diskParts[skipped + i] ?? '') || isSame(name, shownName)) return typed;
		return shownName + typed.slice(name.length);
	});
	// Not with toPlainText(), because a shown name can have a # in it.
	return [parts.join('/'), ...subpath].filter((part) => part !== '').join(' > ').trim();
}

/** `null` when the text can't be used in a link. */
function toWikilink(target: string, separator: string, text: string): string | null {
	return /\||\[\[|]]|]$|\n/.test(text) ? null : `[[${target}${separator}${text}]]`;
}

/**
 * Improves `change`, which is what Obsidian makes of the link `original` after its
 * file went from `before` to `after`. `findsFile` tells whether a link still finds it.
 */
export function keepText(
	original: string,
	change: string,
	before: FilePath,
	after: FilePath,
	findsFile: (linkpath: string) => boolean,
): string {
	const isRead = before.shown === after.shown;
	const oldMarkdown = MARKDOWN_LINK.exec(original);
	const newMarkdown = MARKDOWN_LINK.exec(change);
	const oldLink = WIKILINK.exec(original);
	const newLink = WIKILINK.exec(change);

	/** Text that is the name of the file follows it, and other text stays. `null` leaves it to Obsidian. */
	const follow = (text: string): string | null => {
		if (isRead) return text;
		if (text === before.shown) return after.shown;
		return text === lastPart(before.shown) ? lastPart(after.shown) : null;
	};

	if (oldLink && newLink) {
		const [, start = '', oldTarget = '', separator = '|', oldText] = oldLink;
		const target = newLink[2] ?? '';
		if (start.startsWith('!')) {
			const text = oldText === undefined ? null : follow(oldText);
			return text === null ? change : `${start}${target}${separator}${text}]]`;
		}
		const wasPlain = oldText === undefined || oldText.trim() === toShownText(oldTarget, before);
		const text = !wasPlain ? follow(oldText.trim()) : isRead ? toShownText(oldTarget, before) : toShownText(target, after);
		if (text === null) return change;
		return toPlainLink(target, text, findsFile) ?? toWikilink(target, separator, text) ?? change;
	}
	if (oldMarkdown && newMarkdown) {
		const text = follow(oldMarkdown[2] ?? '');
		return text === null ? change : `${newMarkdown[1]}${text}${newMarkdown[3]}`;
	}
	return change;
}

/** The link without its own text, if it reads the same then. Undoing a rename gives such links. */
function toPlainLink(target: string, text: string, findsFile: (linkpath: string) => boolean): string | null {
	if (text === toPlainText(target)) return `[[${target}]]`;
	const linkpath = target.split('#')[0] ?? '';
	const subpath = target.slice(linkpath.length);
	const shownSubpath = subpath && ` > ${toPlainText(subpath)}`;
	if (!text.endsWith(shownSubpath)) return null;
	// The user can have typed more of the path, or other capitals, than Obsidian does.
	const typed = text.slice(0, text.length - shownSubpath.length);
	return `/${typed}`.toLowerCase().endsWith(`/${linkpath}`.toLowerCase()) && findsFile(typed) ? `[[${typed}${subpath}]]` : null;
}

/** The link with readable text, or `null` when it doesn't show a name on disk. */
export function repairText(original: string, file: FilePath): string | null {
	const diskName = lastPart(withoutMd(file.disk));
	const shownName = lastPart(file.shown);
	const link = WIKILINK.exec(original);
	if (link) {
		const [, start = '', target = '', separator = '|', text] = link;
		if (start.startsWith('!')) return null;
		if (text === undefined) {
			const shown = toShownText(target, file);
			return shown === toPlainText(target) ? null : toWikilink(target, separator, shown);
		}
		// Obsidian puts the new name in this text, but only when the link has a folder.
		return target.includes('/') && text === diskName && !isSame(diskName, shownName) ? toWikilink(target, separator, shownName) : null;
	}
	const [, start = '', text, rest = ''] = MARKDOWN_LINK.exec(original) ?? [];
	return start === '[' && text === diskName && !isSame(diskName, shownName) ? start + shownName + rest : null;
}

/** Writes the `|` of a link as `\|`, so that it doesn't start a new cell in a table. */
export function escapeForTable(link: string): string {
	return link.replace(WIKILINK, (whole, start: string, target: string, separator?: string, text?: string) =>
		separator === '|' ? `${start}${target}\\|${text}]]` : whole,
	);
}

/** Whether the link at `offset` can be in a table: there is a `|` outside the links on its line. */
export function isInTable(note: string, offset: number): boolean {
	const line = note.slice(note.lastIndexOf('\n', offset - 1) + 1).split('\n', 1)[0] ?? '';
	return line.replace(/\[\[.*?]]/g, '').includes('|');
}
