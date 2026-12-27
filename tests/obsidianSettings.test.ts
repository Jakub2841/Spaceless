import { expect, test, vi } from 'vitest';
import { followPath, followSubfolder, matchesDateFormat } from '../src/obsidianSettings';

vi.mock('obsidian', async () => ({
	moment: (await import('moment')).default,
	normalizePath: (path: string) => path.replace(/^\/+|\/+$/g, '') || '/',
	TFile: class {},
}));

test('follows a renamed folder or template in a setting', () => {
	expect(followPath('Daily Notes', 'Daily Notes', 'Daily_Notes')).toBe('Daily_Notes');
	expect(followPath('Work Dir/My Files', 'Work Dir', 'Work_Dir')).toBe('Work_Dir/My Files');
	expect(followPath('Tpl/My Day', 'Tpl/My Day.md', 'Tpl/My_Day.md')).toBe('Tpl/My_Day');
	expect(followPath('Tpl/My Day.md', 'Tpl/My Day.md', 'Tpl/My_Day.md')).toBe('Tpl/My_Day.md');
	expect(followPath('Daily Notes 2', 'Daily Notes', 'Daily_Notes')).toBe('Daily Notes 2');
	expect(followPath('/', 'Daily Notes', 'Daily_Notes')).toBe('/');
});

test('follows a subfolder that every note has', () => {
	expect(followSubfolder('./My Files', 'Work/My Files', 'Work/My_Files')).toBe('./My_Files');
	expect(followSubfolder('./My Files', 'My Files', 'My_Files')).toBe('./My_Files');
	expect(followSubfolder('./My Files/In Here', 'Work/My Files/In Here', 'Work/My Files/In_Here')).toBe('./My Files/In_Here');
	expect(followSubfolder('./My Files', 'Work/Other Files', 'Work/Other_Files')).toBe('./My Files');
	expect(followSubfolder('./', 'Work Dir', 'Work_Dir')).toBe('./');
});

test('recognizes daily notes and the folders in their format', () => {
	expect(matchesDateFormat('2026-12-27 Sunday', 'YYYY-MM-DD dddd')).toBe(true);
	expect(matchesDateFormat('Meeting notes', 'YYYY-MM-DD dddd')).toBe(false);
	expect(matchesDateFormat('2026/12 December', 'YYYY/MM MMMM/YYYY-MM-DD dddd')).toBe(true);
	expect(matchesDateFormat('2026/12 December/2026-12-27 Sunday', 'YYYY/MM MMMM/YYYY-MM-DD dddd')).toBe(true);
	expect(matchesDateFormat('2026/12 December/2026-12-27 Sunday/More', 'YYYY/MM MMMM/YYYY-MM-DD dddd')).toBe(false);
});
