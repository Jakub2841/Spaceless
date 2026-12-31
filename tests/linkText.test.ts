import { expect, test } from 'vitest';
import { escapeForTable, type FilePath, isInTable, keepText, repairText, toShownText } from '../src/linkText';

const spaces: FilePath = { disk: 'My Work/Decision Trees.md', shown: 'My Work/Decision Trees' };
const renamed: FilePath = { disk: 'my_work/decision_trees.md', shown: 'My Work/Decision Trees' };
const image: FilePath = { disk: 'my_image.png', shown: 'My Image.png' };

/** What a link becomes when Spaceless renames its file. `found` are links that find the file afterwards. */
const rename = (original: string, change: string) => keepText(original, change, spaces, renamed, () => false);
const undo = (original: string, change: string, found: string[] = []) =>
	keepText(original, change, renamed, spaces, (link) => found.includes(link));

test('shows the names in Obsidian instead of those on disk', () => {
	expect(toShownText('decision_trees', renamed)).toBe('Decision Trees');
	expect(toShownText('Decision_Trees.md', renamed)).toBe('Decision Trees.md');
	expect(toShownText('my_work/decision_trees#Top#Sub', renamed)).toBe('My Work/Decision Trees > Top > Sub');
	expect(toShownText('../my_work/decision_trees', renamed)).toBe('../My Work/Decision Trees');
	expect(toShownText('my_image.png', image)).toBe('My Image.png');
	expect(toShownText('q_a_1', { disk: 'q_a_1.md', shown: 'Q&A #1' })).toBe('Q&A #1');
	expect(toShownText('decision trees', spaces)).toBe('decision trees');
});

test('a rename keeps what the link reads as', () => {
	expect(rename('[[Decision Trees]]', '[[decision_trees]]')).toBe('[[decision_trees|Decision Trees]]');
	expect(rename('[[decision trees]]', '[[decision_trees]]')).toBe('[[decision_trees|decision trees]]');
	expect(rename('[[Decision Trees#Pruning]]', '[[decision_trees#Pruning]]')).toBe('[[decision_trees#Pruning|Decision Trees > Pruning]]');
	expect(rename('[[My Work/Decision Trees]]', '[[my_work/decision_trees]]')).toBe('[[my_work/decision_trees|My Work/Decision Trees]]');
	expect(rename('[[Decision Trees|these models]]', '[[decision_trees|these models]]')).toBe('[[decision_trees|these models]]');
	expect(rename('[[Decision Trees\\|these]]', '[[decision_trees\\|these]]')).toBe('[[decision_trees\\|these]]');
});

test('a rename puts back text that Obsidian changed', () => {
	expect(rename('[[My Work/Decision Trees|Decision Trees]]', '[[my_work/decision_trees|decision_trees]]')).toBe(
		'[[my_work/decision_trees|Decision Trees]]',
	);
	expect(rename('[Decision Trees](Decision%20Trees.md)', '[decision_trees](decision_trees.md)')).toBe('[Decision Trees](decision_trees.md)');
	expect(rename('[here](Decision%20Trees.md "t")', '[here](decision_trees.md "t")')).toBe('[here](decision_trees.md "t")');
});

test('embeds get no text', () => {
	expect(rename('![[Decision Trees]]', '![[decision_trees]]')).toBe('![[decision_trees]]');
	expect(rename('![[My Image.png|300]]', '![[my_image.png|300]]')).toBe('![[my_image.png|300]]');
});

test('undo gives the link as it was typed', () => {
	expect(undo('[[decision_trees|Decision Trees]]', '[[Decision Trees|Decision Trees]]')).toBe('[[Decision Trees]]');
	expect(undo('[[decision_trees]]', '[[Decision Trees]]')).toBe('[[Decision Trees]]');
	expect(undo('[[decision_trees|decision trees]]', '[[Decision Trees|decision trees]]', ['decision trees'])).toBe('[[decision trees]]');
	expect(undo('[[decision_trees#A|Decision Trees > A]]', '[[Decision Trees#A|Decision Trees > A]]')).toBe('[[Decision Trees#A]]');
	const path = '[[Decision Trees|My Work/Decision Trees]]';
	expect(undo('[[decision_trees|My Work/Decision Trees]]', path, ['My Work/Decision Trees'])).toBe('[[My Work/Decision Trees]]');
	expect(undo('[[decision_trees|My Work/Decision Trees]]', path)).toBe(path);
	expect(undo('[[decision_trees|these]]', '[[Decision Trees|these]]', ['these'])).toBe('[[Decision Trees|these]]');
});

test('text that is the name follows when the user picks another name', () => {
	const other: FilePath = { disk: 'my_work/Random Forests.md', shown: 'My Work/Random Forests' };
	const pick = (original: string, change: string) => keepText(original, change, renamed, other, () => false);
	expect(pick('[[decision_trees|Decision Trees]]', '[[Random Forests|Decision Trees]]')).toBe('[[Random Forests]]');
	expect(pick('[[decision_trees#A|Decision Trees > A]]', '[[Random Forests#A|Decision Trees > A]]')).toBe('[[Random Forests#A]]');
	expect(pick('[[decision_trees|these]]', '[[Random Forests|these]]')).toBe('[[Random Forests|these]]');
	expect(pick('[Decision Trees](decision_trees.md)', '[Decision Trees](Random%20Forests.md)')).toBe('[Random Forests](Random%20Forests.md)');
	expect(pick('[these](decision_trees.md)', '[these](Random%20Forests.md)')).toBe('[these](Random%20Forests.md)');
});

test('text that would break the link is left out', () => {
	const odd = { disk: 'a_b.md', shown: 'a|b' };
	expect(keepText('[[a b]]', '[[a_b]]', { disk: 'a b.md', shown: 'a|b' }, odd, () => false)).toBe('[[a_b]]');
	expect(repairText('[[a_b]]', odd)).toBeNull();
	expect(repairText('[[a_b]]', { disk: 'a_b.md', shown: 'a [b]' })).toBeNull();
});

test('repairs only links that show a name on disk', () => {
	expect(repairText('[[decision_trees]]', renamed)).toBe('[[decision_trees|Decision Trees]]');
	expect(repairText('[[decision_trees#A]]', renamed)).toBe('[[decision_trees#A|Decision Trees > A]]');
	expect(repairText('[[my_work/decision_trees|decision_trees]]', renamed)).toBe('[[my_work/decision_trees|Decision Trees]]');
	expect(repairText('[decision_trees](decision_trees.md)', renamed)).toBe('[Decision Trees](decision_trees.md)');
	for (const link of [
		'[[Decision Trees]]',
		'[[decision_trees|Decision Trees]]',
		'[[decision_trees|decision_trees]]',
		'[[decision_trees|these]]',
		'![[decision_trees]]',
		'![decision_trees](decision_trees.md)',
		'[these](decision_trees.md)',
		'',
	]) {
		expect(repairText(link, renamed)).toBeNull();
	}
	expect(repairText('[[home]]', { disk: 'home.md', shown: 'home' })).toBeNull();
});

test('escapes the text separator in tables only', () => {
	expect(escapeForTable('[[a_b|A B]]')).toBe('[[a_b\\|A B]]');
	expect(escapeForTable('[[a_b\\|A B]]')).toBe('[[a_b\\|A B]]');
	expect(escapeForTable('[[a_b]]')).toBe('[[a_b]]');
	expect(escapeForTable('[A|B](a_b.md)')).toBe('[A|B](a_b.md)');
	const note = 'See [[A B]] and [[C|D]].\n\n| x | y |\n|---|---|\n| [[A B]] | 1 |\n';
	expect(isInTable(note, note.indexOf('[['))).toBe(false);
	expect(isInTable(note, note.lastIndexOf('[['))).toBe(true);
});
