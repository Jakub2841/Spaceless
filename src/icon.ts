import { addIcon } from 'obsidian';

export const ICON = 'spaceless';

/** The S of Spaceless on an underscore. Drawn at 24x24 like the other icons, while addIcon() uses 100x100. */
export function addSpacelessIcon(): void {
	addIcon(
		ICON,
		`<g transform="scale(${100 / 24})" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">` +
			'<path d="M16.5 5.5C15.8 3.9 14.2 3 12 3 9.4 3 7.5 4.3 7.5 6.4c0 4.7 9 2.5 9 7.2 0 2.1-1.9 3.4-4.5 3.4-2.3 0-4-.9-4.7-2.6"/>' +
			'<path d="M5 21h14"/></g>',
	);
}
